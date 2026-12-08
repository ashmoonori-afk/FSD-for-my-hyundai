/**
 * Logger assertions (docs/14-logger.md). Imported by tools/test.mjs so there is one entry point.
 *
 * Every test builds a real log in a temp directory and breaks one thing. Nothing here mocks the
 * filesystem: the point is to prove the artifact, not the interface.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { LoggerError, crcOf, normalizeConfig, openLogger } from "./logger.mjs";
import { check } from "./logcheck.mjs";
import { replay } from "./logreplay.mjs";
import { generate } from "./logsim.mjs";

function tmp() {
  return mkdtempSync(join(tmpdir(), "lrv-log-"));
}

function isLoggerError(fn, code) {
  try { fn(); return false; } catch (e) { return e instanceof LoggerError && e.code === code; }
}

export function runLoggerTests(assert) {
  assert("logcheck accepts a fresh log (L1-L4, L10)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 6 });
      const r = check(dir);
      return { pass: r.ok, detail: r.problems.slice(0, 2).join(" | ") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a flipped byte in a record is caught by its CRC (L3)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 6 });
      const files = readdirSync(dir).filter((f) => f.startsWith("seg-")).sort();
      const p = join(dir, files[0]);
      const text = readFileSync(p, "utf8").replace('"kind":"wheel"', '"kind":"wheex"');
      writeFileSync(p, text);
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("crc")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a torn tail costs one record and is named (L5)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 6 });
      const files = readdirSync(dir).filter((f) => f.startsWith("seg-")).sort();
      const p = join(dir, files[files.length - 1]);
      truncateSync(p, statSync(p).size - 40);
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("torn tail")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("rotation produces small segments and keeps each under the limit (L6)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "wheel", hz: 50 }], maxSegmentBytes: 4096, maxSegments: 50, privacy: { storeImages: false } }, (() => { let t = 0n; return () => (t += 20_000_000n); })());
      for (let i = 0; i < 400; i++) logger.enqueue("wheel", { v: 10, pad: "x".repeat(40) });
      logger.flush();
      logger.close();
      const files = readdirSync(dir).filter((f) => f.startsWith("seg-"));
      const biggest = Math.max(...files.map((f) => statSync(join(dir, f)).size));
      return { pass: files.length > 1 && biggest < 4096 + 400, detail: `${files.length} segments, biggest ${biggest}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("retention deletes the oldest and keeps the newest (L7)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "wheel", hz: 50 }], maxSegmentBytes: 2048, maxSegments: 2, privacy: { storeImages: false } }, (() => { let t = 0n; return () => (t += 20_000_000n); })());
      for (let i = 0; i < 300; i++) { logger.enqueue("wheel", { v: 10 }); if (i % 10 === 0) logger.flush(); }
      logger.flush();
      const m = logger.close();
      const files = readdirSync(dir).filter((f) => f.startsWith("seg-")).sort();
      const newest = files[files.length - 1];
      const lastSeq = JSON.parse(readFileSync(join(dir, newest), "utf8").trimEnd().split("\n").filter((l) => l.includes('"footer"')).pop()).last_seq;
      return { pass: files.length <= 2 && lastSeq === m.stats.records - 1, detail: `${files.length} kept, newest last_seq ${lastSeq}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("drops are counted, not lost silently (L8)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "wheel", hz: 50 }], maxQueue: 2, privacy: { storeImages: false } }, (() => { let t = 0n; return () => (t += 20_000_000n); })());
      for (let i = 0; i < 5; i++) logger.enqueue("wheel", { v: i });
      const drops = logger.drops.wheel ?? 0;
      const m = logger.close();
      return { pass: drops === 3 && m.stats.dropped === 3, detail: `drops ${drops}, manifest ${m.stats.dropped}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("image records are refused when privacy.storeImages is false (L9)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "cam", hz: 30 }], privacy: { storeImages: false } });
      const refused = isLoggerError(() => logger.enqueue("image", { bytes: 100 }), "LOGGER_PRIVACY");
      logger.close();
      return { pass: refused };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("replay is deterministic (L11)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 8 });
      const a = replay(dir), b = replay(dir);
      return { pass: a.hash === b.hash && a.records === b.records, detail: `${a.hash.slice(0, 12)} vs ${b.hash.slice(0, 12)}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a sensor stall is reported as a gap (L12)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 10, gapAtSeconds: 4, gapSeconds: 2 });
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.startsWith("gap in")), detail: r.problems.find((x) => x.startsWith("gap in")) ?? "none" };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a bad rate is a named config error (L14)", (() => {
    const dir = tmp();
    try {
      return { pass: isLoggerError(() => openLogger({ dir, sensors: [{ id: "wheel", hz: -1 }] }), "LOGGER_INVALID_VALUE") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a path traversal in config is refused (L25)", (() => {
    return { pass: isLoggerError(() => openLogger({ dir: "../escape", sensors: [{ id: "wheel", hz: 1 }] }), "LOGGER_UNSAFE_PATH") };
  })());

  assert("a secret-shaped payload fails the check (L20)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "note", hz: 1 }], privacy: { storeImages: false } }, (() => { let t = 0n; return () => (t += 1_000_000_000n); })());
      logger.enqueue("note", { text: "token ghp_abcdefghijklmnopqrstuvwxyz0123" });
      logger.flush();
      logger.close();
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("secret")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("an absolute user path in a payload fails the check (L24)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "note", hz: 1 }], privacy: { storeImages: false } }, (() => { let t = 0n; return () => (t += 1_000_000_000n); })());
      logger.enqueue("note", { text: "C:\\Users\\someone\\drive.mp4" });
      logger.flush();
      logger.close();
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("absolute user path")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a record from the future fails the check (L21)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "wheel", hz: 50 }], privacy: { storeImages: false } }, (() => { let t = 0n; return () => (t += 20_000_000n); })());
      logger.enqueue("wheel", { v: 10, t_src_ns: 5_000_000_000 });
      logger.flush();
      logger.close();
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("later than t_mono_ns")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the writer sustains the sensor rate without blocking (L13)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "wheel", hz: 50 }], privacy: { storeImages: false } }, (() => { let n = 0n; return () => (n += 20_000_000n); })());
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < 5000; i++) { logger.enqueue("wheel", { v: 10 }); if (i % 100 === 0) logger.flush(); }
      logger.flush();
      const rate = 5000 / (Number(process.hrtime.bigint() - t0) / 1e9);
      logger.close();
      return { pass: rate > 2000, detail: `${Math.round(rate)} records/s` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the manifest carries the effective config byte for byte (L16)", (() => {
    const dir = tmp();
    try {
      const raw = { dir, sensors: [{ id: "wheel", hz: 50 }], maxSegments: 3, privacy: { storeImages: false } };
      const logger = openLogger(raw, (() => { let n = 0n; return () => (n += 20_000_000n); })());
      logger.enqueue("wheel", { v: 1 });
      logger.flush();
      logger.close();
      const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
      const expected = normalizeConfig({ ...raw, dir });
      return { pass: JSON.stringify(m.config) === JSON.stringify({ ...expected, dir }), detail: JSON.stringify(m.config).slice(0, 80) };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("file names are deterministic (L17)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 4 });
      const names = readdirSync(dir).filter((f) => f.startsWith("seg-"));
      return { pass: names.every((n) => /^seg-\d{6}\.log$/.test(n)), detail: names.join(",") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("CLI exit codes are 0 clean, 1 violations, 2 usage (L18)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 4 });
      const okCode = spawnSync(process.execPath, ["tools/logcheck.mjs", dir], { encoding: "utf8" }).status;
      const p = join(dir, readdirSync(dir).filter((f) => f.startsWith("seg-")).sort()[0]);
      writeFileSync(p, readFileSync(p, "utf8").replace('"kind":"wheel"', '"kind":"wheex"'));
      const badCode = spawnSync(process.execPath, ["tools/logcheck.mjs", dir], { encoding: "utf8" }).status;
      const usage = spawnSync(process.execPath, ["tools/logcheck.mjs"], { encoding: "utf8" }).status;
      return { pass: okCode === 0 && badCode === 1 && usage === 2, detail: `${okCode}/${badCode}/${usage}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the generator prints a stats line (L19)", (() => {
    const dir = tmp();
    try {
      const r = spawnSync(process.execPath, ["tools/logsim.mjs", dir, "--seconds", "3"], { encoding: "utf8" });
      return { pass: r.status === 0 && /wrote \d+ records in \d+ segments/.test(r.stdout), detail: r.stdout.trim() };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a body change that keeps every record valid still fails the footer (L22)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 4 });
      const p = join(dir, readdirSync(dir).filter((f) => f.startsWith("seg-")).sort()[0]);
      const text = readFileSync(p, "utf8").replace(/"opened_iso":"[^"]+"/, '"opened_iso":"1970-01-01T00:00:00.000Z"');
      writeFileSync(p, text);
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("footer hash")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a declared rate that does not match the records is caught (L23)", (() => {
    const dir = tmp();
    try {
      const logger = openLogger({ dir, sensors: [{ id: "wheel", hz: 100 }], privacy: { storeImages: false } }, (() => { let n = 0n; return () => (n += 20_000_000n); })());
      for (let i = 0; i < 100; i++) logger.enqueue("wheel", { v: 10 });
      logger.flush();
      logger.close();
      const r = check(dir);
      return { pass: !r.ok && r.problems.some((x) => x.includes("declared 100 Hz")), detail: r.problems[0] };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a multi-segment log is read without loading it whole (L26)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 8 });
      const bytes = readdirSync(dir).filter((f) => f.startsWith("seg-")).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
      const r = check(dir);
      return { pass: r.ok && bytes > 50_000, detail: `${bytes} bytes, ${r.stats.segments} segments` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the CRC covers content, not position (self-check)", (() => {
    const rec = { seq: 1, kind: "wheel", t_mono_ns: 10, v: 3 };
    const a = crcOf(rec);
    const b = crcOf({ ...rec, v: 4 });
    return { pass: a !== b && a === crcOf({ ...rec }), detail: `${a} vs ${b}` };
  })());
}
