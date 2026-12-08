#!/usr/bin/env node
/**
 * Deterministic replay: read a log, feed its sensor records through the estimator, hash the
 * trajectory. Two runs over the same log must produce the same hash — that is what makes a drive
 * re-examinable, and it is L11 in docs/14-logger.md.
 *
 * Usage: node tools/logreplay.mjs <dir>
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EKF } from "./ekf.mjs";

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
    q: [0.02 ** 2, 0.02 ** 2, ((0.1 * Math.PI) / 180) ** 2, 0.1 ** 2, ((0.02 * Math.PI) / 180) ** 2, 0.0005 ** 2, 0.05 ** 2],
  });

  let last = 0;
  let updates = 0;
  const h = createHash("sha256");
  for (const rec of records) {
    const dt = Math.min(0.2, Math.max(0, (rec.t_mono_ns - last) / 1e9));
    last = rec.t_mono_ns;
    if (dt > 0) ekf.predict(dt, rec.a_meas ?? 0);
    if (rec.kind === "gnss") { ekf.gps(rec.px, rec.py, rec.sigma ?? 1.5); updates += 1; }
    else if (rec.kind === "wheel") { ekf.wheelSpeed(rec.v, rec.sigma ?? 0.15); updates += 1; }
    else if (rec.kind === "gyro") { ekf.gyro(rec.r, rec.sigma ?? 0.01); updates += 1; }
    else if (rec.kind === "vision") { ekf.visionHeading(rec.yaw, rec.sigma ?? 0.05); updates += 1; }
    h.update(ekf.x.map((v) => v.toFixed(9)).join(","));
  }

  return { records: records.length, updates, hash: h.digest("hex") };
}

function main(argv) {
  const dir = argv[2];
  if (!dir) { console.error("usage: node tools/logreplay.mjs <dir>"); process.exit(2); }
  const r = replay(dir);
  console.log(`replay — ${r.records} records, ${r.updates} updates, trajectory ${r.hash.slice(0, 16)}`);
  console.log(r.hash);
}

if (process.argv[1]?.endsWith("logreplay.mjs")) main(process.argv);
