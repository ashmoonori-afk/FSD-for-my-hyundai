#!/usr/bin/env node
/**
 * Deterministic replay: read a log, feed its sensor records through the estimator, hash the
 * trajectory. Two runs over the same log must produce the same hash — that is what makes a drive
 * re-examinable, and it is L11 in docs/14-logger.md. Equal hashes show determinism, not accuracy.
 *
 * The filter is the simulator's: the same process noise Q (tools/sim.mjs), applied per fixed 20 ms
 * prediction step, because EKF.predict adds Q once per call. A time gap is propagated in steps of
 * about 20 ms; a gap longer than MAX_GAP_S cannot be replayed honestly and fails the replay.
 *
 * Exit codes: 0 replayed, 1 nothing to replay or an unreplayable gap, 2 usage.
 * Usage: node tools/logreplay.mjs <dir>
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EKF } from "./ekf.mjs";
import { Q } from "./sim.mjs";

const STEP_S = 0.02;
const MAX_GAP_S = 1;

export function replay(dir) {
  const root = resolve(dir);
  if (!existsSync(join(root, "manifest.json"))) throw new Error(`${root} has no manifest.json`);
  const files = readdirSync(root).filter((f) => /^seg-\d{6}\.log$/.test(f)).sort();

  const records = [];
  for (const f of files) {
    for (const line of readFileSync(join(root, f), "utf8").split("\n")) {
      if (!line) continue;
      let rec;
      try { rec = JSON.parse(line); } catch { continue; } // a torn tail line is not a record
      if (rec.header || rec.footer) continue;
      records.push(rec);
    }
  }
  records.sort((a, b) => a.t_mono_ns - b.t_mono_ns);

  const ekf = new EKF({
    x0: [0, 0, 0, 0, 0, 0, 0],
    p0: [50, 50, (30 * Math.PI) / 180, 20, 0.5, 0.2, 1].map((x) => x * x),
    q: Q,
  });

  let last = records.length ? records[0].t_mono_ns : 0;
  let accepted = 0, rejected = 0;
  const gaps = [];
  const h = createHash("sha256");
  for (const rec of records) {
    const dt = (rec.t_mono_ns - last) / 1e9;
    if (dt > MAX_GAP_S) gaps.push({ fromS: last / 1e9, toS: rec.t_mono_ns / 1e9 });
    if (dt > 0) {
      const n = Math.max(1, Math.round(dt / STEP_S));
      for (let i = 0; i < n; i++) ekf.predict(dt / n, rec.a_meas ?? 0);
    }
    last = rec.t_mono_ns;
    let r = null;
    if (rec.kind === "gnss") r = ekf.gps(rec.px, rec.py, rec.sigma ?? 1.5);
    else if (rec.kind === "wheel") r = ekf.wheelSpeed(rec.v, rec.sigma ?? 0.15);
    else if (rec.kind === "gyro") r = ekf.gyro(rec.r, rec.sigma ?? 0.01);
    else if (rec.kind === "vision") r = ekf.visionHeading(rec.yaw, rec.sigma ?? 0.05);
    if (r) r.accepted ? (accepted += 1) : (rejected += 1);
    h.update(ekf.x.map((v) => v.toFixed(9)).join(","));
  }

  const ok = records.length > 0 && accepted > 0 && gaps.length === 0;
  return { ok, records: records.length, accepted, rejected, gaps, state: [...ekf.x], hash: h.digest("hex") };
}

function main(argv) {
  const dir = argv[2];
  if (!dir) { console.error("usage: node tools/logreplay.mjs <dir>"); process.exit(2); }
  const r = replay(dir);
  console.log(`replay — ${r.records} records, ${r.accepted} updates accepted, ${r.rejected} rejected, trajectory ${r.hash.slice(0, 16)}`);
  for (const g of r.gaps) console.log(`  unreplayable gap ${g.fromS.toFixed(2)}-${g.toS.toFixed(2)} s`);
  if (!r.ok) { console.error(r.records === 0 ? "replay: no records to replay" : "replay: not a complete replay"); process.exit(1); }
  console.log(r.hash);
}

if (process.argv[1]?.endsWith("logreplay.mjs")) main(process.argv);
