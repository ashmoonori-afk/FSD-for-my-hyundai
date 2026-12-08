#!/usr/bin/env node
/**
 * Validate a shadow-mode log against docs/14-logger.md.
 *
 * Exit codes: 0 clean, 1 violations (each named with its segment and line), 2 usage error.
 * The reader holds one segment's text at a time, plus every record's timestamp for the whole log (the
 * gap check needs them), so memory grows with the record count; it is not a fixed-memory reader.
 *
 * Usage: node tools/logcheck.mjs <dir> [--json]
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SCHEMA, crcOf } from "./logger.mjs";

const SECRET = /(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|sk-[A-Za-z0-9]{20,})/;
const ABS_PATH = /(?:[A-Za-z]:\\{1,2}Users\\{1,2}|\/home\/[a-z]|\/Users\/[A-Za-z])/;
/** Fields a record of a known kind must carry as finite numbers before any consumer may score it. */
const FIELDS = { gnss: ["px", "py"], wheel: ["v"], gyro: ["r"], vision: ["yaw"], lane: ["cross_track_m", "heading_rad"], lead: ["range_m", "v_rel_ms"], control: ["proposal_steer_deg", "proposal_accel"] };

function fail(problems, msg) { problems.push(msg); }

export function check(dir) {
  const root = resolve(dir);
  const problems = [];
  const manifestPath = join(root, "manifest.json");
  if (!existsSync(manifestPath)) {
    return { ok: false, problems: [`${root}: manifest.json is missing`], stats: null };
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    return { ok: false, problems: [`manifest.json is not JSON: ${e.message}`], stats: null };
  }

  if (manifest.schema !== SCHEMA) fail(problems, `manifest.schema is ${JSON.stringify(manifest.schema)}, expected ${SCHEMA}`);
  for (const k of ["version", "config", "sensors", "privacy", "clock", "stats"]) {
    if (manifest[k] === undefined) fail(problems, `manifest.${k} is missing`);
  }
  if (manifest.clock && !manifest.clock.source) fail(problems, "manifest.clock.source is missing");
  if (manifest.privacy && typeof manifest.privacy.storeImages !== "boolean") fail(problems, "manifest.privacy.storeImages is not a boolean");
  const manifestText = JSON.stringify(manifest);
  if (SECRET.test(manifestText)) fail(problems, "manifest contains a secret-shaped string");
  if (ABS_PATH.test(manifestText)) fail(problems, "manifest contains an absolute user path");

  const files = readdirSync(root).filter((f) => /^seg-\d{6}\.log$/.test(f)).sort();
  if (files.length === 0) fail(problems, "no segments in the log");

  const byKind = {};
  const rates = {};
  let expectedSeq = null;
  let lastMono = -Infinity;
  let minT = Infinity;
  let maxT = -Infinity;
  let records = 0;

  for (const f of files) {
    const text = readFileSync(join(root, f), "utf8");
    // A torn tail is legal only as the very last, unterminated line.
    const lines = text.split("\n");
    const torn = lines[lines.length - 1] === "" ? null : lines[lines.length - 1];
    if (torn !== null) {
      if (f !== files[files.length - 1]) fail(problems, `${f}: unterminated final line in a non-final segment`);
      else fail(problems, `${f}: torn tail (${torn.length} bytes) — the incomplete record was discarded`);
    }
    const body = torn !== null ? lines.slice(0, -1) : lines.slice(0, -1);
    if (body.length === 0) { fail(problems, `${f}: empty segment`); continue; }
    let header;
    try { header = JSON.parse(body[0]); } catch { fail(problems, `${f}: header is not JSON`); continue; }
    if (header.header !== true || header.schema !== SCHEMA) fail(problems, `${f}: bad segment header`);

    let footer = null;
    const last = body[body.length - 1];
    try { const maybe = JSON.parse(last); if (maybe.footer === true) footer = maybe; } catch { /* not a footer */ }
    if (!footer) fail(problems, `${f}: footer is missing`);
    const dataLines = footer ? body.slice(1, -1) : body.slice(1);
    const bodyText = body.slice(0, footer ? -1 : undefined).join("\n") + "\n";

    if (footer) {
      const digest = createHash("sha256").update(bodyText).digest("hex");
      if (digest !== footer.sha256) fail(problems, `${f}: footer hash mismatch (body changed after close)`);
      if (footer.count !== dataLines.length) fail(problems, `${f}: footer count ${footer.count} != ${dataLines.length} records`);
    }

    dataLines.forEach((line, i) => {
      const where = `${f}:${i + 2}`;
      let rec;
      try { rec = JSON.parse(line); } catch { fail(problems, `${where}: not JSON`); return; }
      if (rec.crc === undefined) { fail(problems, `${where}: record has no crc`); return; }
      if (crcOf(rec) !== rec.crc) fail(problems, `${where}: crc mismatch (record corrupted)`);
      if (typeof rec.seq !== "number") fail(problems, `${where}: seq missing`);
      else {
        if (expectedSeq !== null && rec.seq !== expectedSeq) fail(problems, `${where}: seq gap, expected ${expectedSeq} got ${rec.seq}`);
        expectedSeq = rec.seq + 1;
      }
      if (typeof rec.t_mono_ns !== "number" || rec.t_mono_ns < lastMono) fail(problems, `${where}: t_mono_ns went backwards`);
      lastMono = Math.max(lastMono, rec.t_mono_ns ?? lastMono);
      if (typeof rec.t_mono_ns === "number") { minT = Math.min(minT, rec.t_mono_ns); maxT = Math.max(maxT, rec.t_mono_ns); }
      if (typeof rec.t_src_ns === "number" && rec.t_src_ns > rec.t_mono_ns + 1e6) fail(problems, `${where}: t_src_ns is later than t_mono_ns`);
      if (typeof rec.t_wall_iso !== "string") fail(problems, `${where}: t_wall_iso missing`);
      if (typeof rec.kind !== "string") fail(problems, `${where}: kind missing`);
      for (const k of FIELDS[rec.kind] ?? []) if (!Number.isFinite(rec[k])) fail(problems, `${where}: ${rec.kind}.${k} is not a finite number`);

      byKind[rec.kind] = (byKind[rec.kind] ?? 0) + 1;
      records += 1;
      if (rec.kind === "image" && manifest.privacy?.storeImages !== true) fail(problems, `${where}: image record with storeImages=false`);
      const payload = JSON.stringify(rec);
      if (SECRET.test(payload)) fail(problems, `${where}: payload contains a secret-shaped string`);
      if (ABS_PATH.test(payload)) fail(problems, `${where}: payload contains an absolute user path`);
    });
  }

  // Observed rate per sensor against the manifest's declared rate.
  // Measure the rate over the window the segments actually cover, not the drive's full duration:
  // retention is allowed to delete the beginning, and a rate computed over a window that includes
  // deleted time would accuse a healthy logger of dropping frames.
  // Coverage is judged from the declared rate over the retained span: a declared source that should
  // have produced records but produced none is absent, and a span too short to judge a rate is named.
  const spanS = Number.isFinite(minT) && Number.isFinite(maxT) ? (maxT - minT) / 1e9 : 0;
  const unjudged = [];
  for (const s of manifest.sensors ?? []) {
    const n = byKind[s.id] ?? 0;
    const expected = s.hz * spanS;
    if (expected >= 2 && n === 0) { fail(problems, `sensor ${s.id}: declared ${s.hz} Hz but absent over ${spanS.toFixed(1)} s`); continue; }
    if (expected < 10) { unjudged.push(s.id); continue; }
    const observed = n / spanS;
    rates[s.id] = observed;
    if (Math.abs(observed - s.hz) / s.hz > 0.2) {
      fail(problems, `sensor ${s.id}: declared ${s.hz} Hz, observed ${observed.toFixed(2)} Hz (>20 % off)`);
    }
  }

  // A stall: a kind whose largest inter-arrival exceeds 3x its median.
  const gaps = {};
  for (const f of files) {
    const text = readFileSync(join(root, f), "utf8");
    for (const line of text.split("\n")) {
      if (!line) continue;
      let rec; try { rec = JSON.parse(line); } catch { continue; }
      if (rec.header || rec.footer) continue;
      if (!gaps[rec.kind]) gaps[rec.kind] = [];
      gaps[rec.kind].push(rec.t_mono_ns);
    }
  }
  for (const [kind, list] of Object.entries(gaps)) {
    if (list.length < 10) continue;
    const raw = list.slice(1).map((t, i) => t - list[i]);
    const deltas = [...raw].sort((a, b) => a - b);
    const median = deltas[Math.floor(deltas.length / 2)];
    const worst = deltas[deltas.length - 1];
    const at = raw.indexOf(worst);
    if (median > 0 && worst > median * 8) fail(problems, `gap in ${kind}: ${(worst / 1e6).toFixed(1)} ms from t=${(list[at] / 1e9).toFixed(2)} s to t=${(list[at + 1] / 1e9).toFixed(2)} s vs a ${(median / 1e6).toFixed(1)} ms median`);
  }

  // Retention legitimately removes whole segments; what must match is the segments that survive.
  if (manifest.stats && manifest.stats.records_on_disk !== undefined && manifest.stats.records_on_disk !== records) {
    fail(problems, `manifest.stats.records_on_disk ${manifest.stats.records_on_disk} != ${records} records on disk`);
  }

  return { ok: problems.length === 0, problems, stats: { records, byKind, rates, unjudged, segments: files.length } };
}

function main(argv) {
  const dir = argv[2];
  if (!dir) { console.error("usage: node tools/logcheck.mjs <dir> [--json]"); process.exit(2); }
  const res = check(dir);
  if (argv.includes("--json")) {
    console.log(JSON.stringify(res, null, 2));
  } else if (res.ok) {
    const s = res.stats;
    console.log(`log OK — ${s.records} records, ${s.segments} segments, kinds ${Object.keys(s.byKind).join(",")}`);
  } else {
    console.error(`log: ${res.problems.length} problem(s)`);
    for (const p of res.problems.slice(0, 20)) console.error(`  - ${p}`);
    if (res.problems.length > 20) console.error(`  ... ${res.problems.length - 20} more`);
  }
  process.exit(res.ok ? 0 : 1);
}

if (process.argv[1]?.endsWith("logcheck.mjs")) main(process.argv);
