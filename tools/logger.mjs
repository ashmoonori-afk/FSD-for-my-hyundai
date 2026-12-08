/**
 * Shadow-mode logger.
 *
 * One drive, one clock, one directory. A log is a manifest plus numbered segments; each segment is a
 * header line, one JSON record per line, and a footer that carries the body's SHA-256. Every record
 * carries its own CRC, so a flipped byte is found exactly, and a torn tail costs at most the record
 * that was being written. See docs/14-logger.md for the checklist this exists to satisfy.
 *
 * Design choices that are deliberate, not incidental:
 *   - text over binary: a JSONL record survives a partial write, is diffable, and a reader needs no
 *     schema compiler. The cost is bytes, and bytes are not the scarce resource in a car.
 *   - the writer is synchronous at flush: the sensor path calls enqueue(), the runtime calls flush().
 *     There is no promise chain between a frame and its record.
 *   - the manifest is written last on close, atomically, so a log that closed is a log that is whole.
 */

import { createHash } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";

export const SCHEMA = "lrv-log/1";
export const VERSION = "0.1.0";

export class LoggerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "LoggerError";
    this.code = code;
  }
}

const DEFAULTS = {
  maxSegmentBytes: 8 * 1024 * 1024,
  maxSegments: 6,
  maxQueue: 2048,
  privacy: { storeImages: false },
  clock: { source: "cpu-monotonic" },
};

function positive(v, where) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new LoggerError("LOGGER_INVALID_VALUE", `${where} must be a positive number, got ${JSON.stringify(v)}`);
  return n;
}

export function normalizeConfig(raw) {
  if (!raw || typeof raw !== "object") throw new LoggerError("LOGGER_INVALID_CONFIG", "config must be an object");
  const dir = raw.dir;
  if (typeof dir !== "string" || !dir.trim()) throw new LoggerError("LOGGER_INVALID_CONFIG", "config.dir is required");
  if (dir.includes("..")) throw new LoggerError("LOGGER_UNSAFE_PATH", `config.dir must not contain "..": ${dir}`);

  const sensors = raw.sensors ?? [];
  if (!Array.isArray(sensors) || sensors.length === 0) throw new LoggerError("LOGGER_INVALID_CONFIG", "config.sensors must be a non-empty array");
  const seen = new Set();
  for (const s of sensors) {
    if (!s || typeof s.id !== "string" || !s.id) throw new LoggerError("LOGGER_INVALID_CONFIG", "each sensor needs an id");
    if (seen.has(s.id)) throw new LoggerError("LOGGER_INVALID_CONFIG", `duplicate sensor id ${s.id}`);
    seen.add(s.id);
    positive(s.hz, `sensors.${s.id}.hz`);
  }

  const clock = { ...DEFAULTS.clock, ...(raw.clock ?? {}) };
  if (typeof clock.source !== "string" || !clock.source) throw new LoggerError("LOGGER_INVALID_CONFIG", "clock.source must be a string");
  if (clock.driftPpm !== undefined && !Number.isFinite(Number(clock.driftPpm))) throw new LoggerError("LOGGER_INVALID_VALUE", "clock.driftPpm must be a number");

  return {
    dir,
    maxSegmentBytes: positive(raw.maxSegmentBytes ?? DEFAULTS.maxSegmentBytes, "maxSegmentBytes"),
    maxSegments: Math.floor(positive(raw.maxSegments ?? DEFAULTS.maxSegments, "maxSegments")),
    maxQueue: Math.floor(positive(raw.maxQueue ?? DEFAULTS.maxQueue, "maxQueue")),
    privacy: { storeImages: Boolean((raw.privacy ?? DEFAULTS.privacy).storeImages) },
    clock,
    sensors: sensors.map((s) => ({ id: s.id, hz: Number(s.hz) })),
  };
}

/* ---------------------------------------------------------------- crc32 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(str) {
  let c = 0xffffffff;
  for (let i = 0; i < str.length; i++) c = CRC_TABLE[(c ^ str.charCodeAt(i)) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The CRC covers the record's canonical form without the crc field itself. */
export function crcOf(record) {
  const { crc, ...rest } = record;
  void crc;
  return crc32(JSON.stringify(rest));
}

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

/* --------------------------------------------------------------- logger */

export function openLogger(rawConfig, now = () => process.hrtime.bigint()) {
  const cfg = normalizeConfig(rawConfig);
  const dir = resolve(cfg.dir);
  mkdirSync(dir, { recursive: true });

  const startedWall = new Date();
  const t0 = now();
  let seq = 0;
  let segIndex = 0;
  let segFd = null;
  let segBody = "";
  let segFirstSeq = null;
  let segLastSeq = null;
  let segCount = 0;
  const queue = [];
  const drops = {};
  const counts = {};
  const lastT = {};
  const segments = [];
  let droppedSegments = 0;

  const stats = { records: 0, bytes: 0, segments: 0, dropped: 0, started: startedWall.toISOString() };

  function segPath(i) {
    return join(dir, `seg-${String(i).padStart(6, "0")}.log`);
  }

  function openSegment() {
    segIndex += 1;
    segFd = openSync(segPath(segIndex), "w");
    const header = { header: true, schema: SCHEMA, seg: segIndex, opened_iso: new Date().toISOString() };
    segBody = JSON.stringify(header) + "\n";
    segFirstSeq = null;
    segLastSeq = null;
    segCount = 0;
    writeSync(segFd, segBody);
  }

  function closeSegment() {
    if (segFd === null) return;
    const footer = { footer: true, seg: segIndex, first_seq: segFirstSeq, last_seq: segLastSeq, count: segCount, sha256: sha256(segBody) };
    const footerText = JSON.stringify(footer) + "\n";
    writeSync(segFd, footerText);
    fsyncSync(segFd);
    closeSync(segFd);
    segments.push({ seg: segIndex, count: segCount, bytes: segBody.length + footerText.length, first: segFirstSeq, last: segLastSeq });
    stats.bytes += segBody.length + footerText.length;
    segFd = null;
    segBody = "";
    enforceRetention();
  }

  function enforceRetention() {
    // Only closed segments are candidates; the open one is never deleted.
    const closed = readdirSync(dir).filter((f) => /^seg-\d{6}\.log$/.test(f)).sort();
    while (closed.length > cfg.maxSegments) {
      const victim = closed.shift();
      try { unlinkSync(join(dir, victim)); droppedSegments += 1; } catch { /* already gone */ }
    }
  }

  openSegment();

  function record(kind, payload = {}) {
    const tMono = now();
    const tSrc = payload.t_src_ns ?? Number(tMono - t0);
    const rec = {
      seq: seq,
      kind,
      t_mono_ns: Number(tMono - t0),
      t_wall_iso: new Date().toISOString(),
      t_src_ns: Number(tSrc),
      ...payload,
    };
    rec.crc = crcOf(rec);
    seq += 1;
    counts[kind] = (counts[kind] ?? 0) + 1;
    return JSON.stringify(rec) + "\n";
  }

  function enqueue(kind, payload = {}) {
    if (segFd === null) throw new LoggerError("LOGGER_CLOSED", "enqueue after close");
    if (!cfg.privacy.storeImages && (kind === "image" || payload.image)) {
      throw new LoggerError("LOGGER_PRIVACY", "image records are disabled by privacy.storeImages=false");
    }
    const line = record(kind, payload);
    if (queue.length >= cfg.maxQueue) {
      // The sensor path must never block. Drop the oldest queued record and say so.
      queue.shift();
      drops[kind] = (drops[kind] ?? 0) + 1;
      stats.dropped += 1;
    }
    queue.push(line);
    return true;
  }

  function flush() {
    if (segFd === null) return;
    if (queue.length === 0) return;
    // Account per record, in write order: a record is counted in the segment it actually lands in.
    // (Counting the whole queue first and rotating afterwards put records in the footer of a segment
    // they were never written to — a footer that lied about its own body.)
    let chunk = "";
    let segLen = segBody.length;
    for (const line of queue) {
      if (segLen + chunk.length + line.length > cfg.maxSegmentBytes && segBody.length + chunk.length > 0) {
        writeSync(segFd, chunk);
        segBody += chunk;
        chunk = "";
        closeSegment();
        openSegment();
        segLen = segBody.length;
      }
      const rec = JSON.parse(line);
      if (segFirstSeq === null) segFirstSeq = rec.seq;
      segLastSeq = rec.seq;
      segCount += 1;
      stats.records += 1;
      lastT[rec.kind] = rec.t_mono_ns;
      chunk += line;
    }
    queue.length = 0;
    writeSync(segFd, chunk);
    segBody += chunk;
  }

  function close() {
    flush();
    if (segFd !== null) closeSegment();
    const manifest = {
      schema: SCHEMA,
      version: VERSION,
      started_iso: stats.started,
      closed_iso: new Date().toISOString(),
      duration_ms: Number(now() - t0) / 1e6,
      config: cfg,
      sensors: cfg.sensors,
      privacy: cfg.privacy,
      clock: {
        ...cfg.clock,
        t0_mono_ns: Number(t0),
        offset_unix_ns: Number(BigInt(startedWall.getTime()) * 1_000_000n - t0),
        drift_ppm: cfg.clock.driftPpm ?? 0,
      },
      segments: segments.map(({ seg, count, bytes, first, last }) => ({ seg, count, bytes, first_seq: first, last_seq: last })),
      window: survivingWindow(dir),
      stats: { ...stats, segments: segments.length, records_on_disk: survivingCount(dir), dropped_segments: droppedSegments, counts, drops },
    };
    const tmp = join(dir, ".manifest.tmp");
    const fd = openSync(tmp, "w");
    writeSync(fd, JSON.stringify(manifest, null, 2));
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, join(dir, "manifest.json"));
    // Durability of the rename itself. POSIX lets you fsync a directory; Windows refuses (EPERM) and
    // NTFS journals the rename anyway, so the call is attempted and its failure is not fatal. The
    // *file* fsync above is unconditional and is the one that matters for the manifest's contents.
    try {
      const dfd = openSync(dir, "r");
      try { fsyncSync(dfd); } finally { closeSync(dfd); }
    } catch { /* platform without directory fsync */ }
    return manifest;
  }

  return { enqueue, flush, close, stats, get seq() { return seq; }, get drops() { return { ...drops }; } };
}

/** The time window the surviving segments cover: retention is allowed to cut the beginning. */
function survivingWindow(dir) {
  let first = null, last = null;
  for (const f of readdirSync(dir)) {
    if (!/^seg-\d{6}\.log$/.test(f)) continue;
    for (const line of readFileSync(join(dir, f), "utf8").split("\n")) {
      if (!line) continue;
      let rec; try { rec = JSON.parse(line); } catch { continue; }
      if (rec.header || rec.footer || typeof rec.t_mono_ns !== "number") continue;
      if (first === null || rec.t_mono_ns < first) first = rec.t_mono_ns;
      if (last === null || rec.t_mono_ns > last) last = rec.t_mono_ns;
    }
  }
  return first === null ? null : { first_t_ns: first, last_t_ns: last };
}

/** Sum the footer counts of the segments that survived retention. */
function survivingCount(dir) {
  let n = 0;
  for (const f of readdirSync(dir)) {
    if (!/^seg-\d{6}\.log$/.test(f)) continue;
    const lines = readFileSync(join(dir, f), "utf8").trimEnd().split("\n");
    try {
      const footer = JSON.parse(lines[lines.length - 1]);
      if (footer.footer) n += footer.count;
    } catch { /* a torn last segment contributes what its records say, checked by logcheck */ }
  }
  return n;
}

export function dirBytes(dir) {
  return readdirSync(dir).filter((f) => /^seg-\d{6}\.log$/.test(f)).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
}
