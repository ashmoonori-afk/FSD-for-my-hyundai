/**
 * Logs as loop scenes (docs/16-log-corpus.md).
 *
 * A log is a distribution of recorded *conditions*, not of outcomes. For each sampled lane record we
 * replay the same kinematic plant the simulator uses, with the candidate policy, and record the
 * excursion it would predict. The metric is therefore `predictedCrossTrackRms`, and the name matters:
 * a log cannot tell you what the car would have done.
 *
 * It is a lateral-only proxy: speed is fixed at 12 m/s, the road is straight, the estimate sigmas are
 * fixed, and lead, wheel, brake and the recorded proposal do not drive the rollout. Longitudinal
 * metrics (collisions, gap) are therefore not evaluated and are reported as null.
 *
 * Integrity is a precondition: a log that fails `tools/logcheck.mjs` is not a scene.
 */

import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { check } from "./logcheck.mjs";
import { DEFAULT_PARAMS, lanePursuit, bicycleStep } from "./control.mjs";

export class LogSceneError extends Error {
  constructor(code, message) { super(message); this.name = "LogSceneError"; this.code = code; }
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Hash of every byte of a log: segments plus manifest, order-independent by name. */
export function logHash(dir) {
  const root = resolve(dir);
  const files = readdirSync(root).filter((f) => f.endsWith(".log") || f === "manifest.json").sort();
  if (files.length === 0) throw new LogSceneError("LOGSCENE_EMPTY", `${root} has no log files`);
  const h = createHash("sha256");
  for (const f of files) h.update(f).update("\0").update(sha256File(join(root, f))).update("\0");
  return h.digest("hex");
}

function readRecords(dir) {
  const root = resolve(dir);
  const out = [];
  for (const f of readdirSync(root).filter((x) => /^seg-\d{6}\.log$/.test(x)).sort()) {
    for (const line of readFileSync(join(root, f), "utf8").split("\n")) {
      if (!line) continue;
      let rec; try { rec = JSON.parse(line); } catch { continue; }
      if (rec.header || rec.footer) continue;
      out.push(rec);
    }
  }
  out.sort((a, b) => a.t_mono_ns - b.t_mono_ns);
  return out;
}

/**
 * @param {string} dir       log directory
 * @param {object} opts      { id, split, stride = 40, maxConditions = 40, horizonS = 3 }
 */
export function logScene(dir, opts = {}) {
  const root = resolve(dir);
  if (!opts.id) throw new LogSceneError("LOGSCENE_INVALID", "scene id is required");
  if (opts.split !== "train" && opts.split !== "test") throw new LogSceneError("LOGSCENE_INVALID", `scene ${opts.id}: split must be train or test`);
  const stride = opts.stride ?? 40;
  const maxConditions = opts.maxConditions ?? 40;
  const horizonS = opts.horizonS ?? 3;
  for (const [k, v] of [["stride", stride], ["maxConditions", maxConditions]]) {
    if (!Number.isInteger(v) || v < 1) throw new LogSceneError("LOGSCENE_INVALID", `scene ${opts.id}: ${k} must be a positive integer, got ${v}`);
  }
  if (!Number.isFinite(horizonS) || horizonS < 0.02 || horizonS > 30) throw new LogSceneError("LOGSCENE_INVALID", `scene ${opts.id}: horizonS must be 0.02..30 s, got ${horizonS}`);

  const verdict = check(root);
  if (!verdict.ok) throw new LogSceneError("LOGSCENE_UNHEALTHY", `${opts.id}: logcheck refused ${root}: ${verdict.problems[0]}`);

  const records = readRecords(root);
  const lanes = records.filter((r) => r.kind === "lane");
  const controls = records.filter((r) => r.kind === "control");
  if (lanes.length === 0) throw new LogSceneError("LOGSCENE_NO_LANE", `${opts.id}: no lane records; a log without conditions is not a scene`);
  if (controls.length === 0) throw new LogSceneError("LOGSCENE_NO_CONTROL", `${opts.id}: no control records; a shadow log pairs its conditions with control records`);

  const sampled = [];
  for (let i = 0; i < lanes.length && sampled.length < maxConditions; i += stride) sampled.push(lanes[i]);
  if (sampled.length === 0) throw new LogSceneError("LOGSCENE_EMPTY_SAMPLE", `${opts.id}: stride ${stride} sampled nothing`);

  const hash = logHash(root);

  // The sampled conditions are held in memory and bound to the bytes by `hash`; evaluation reads no file.
  return {
    id: opts.id,
    split: opts.split,
    kind: "log",
    dir: root,
    hash,
    conditions: sampled.length,
    stride,
    evaluate(params = {}) {
      return { ...predict(sampled, { ...DEFAULT_PARAMS, ...params }, horizonS), collisions: null, minGap: null, conditions: sampled.length };
    },
  };
}

/**
 * Roll each condition forward for horizonS seconds. The RMS is over every step of every rollout
 * (the initial state included); the peak is kept separately.
 */
export function predict(conditions, P, horizonS) {
  const dt = 0.02;
  const steps = Math.round(horizonS / dt);
  let sumSq = 0, n = 0, peak = 0, saturations = 0;
  for (const lane of conditions) {
    // The plant is local: y is the signed offset from the lane.
    let s = { x: 0, y: -lane.cross_track_m, yaw: -lane.heading_rad, v: 12 };
    let delta = 0;
    for (let k = 0; k <= steps; k++) {
      const e = -s.y;
      sumSq += e * e; n += 1; peak = Math.max(peak, Math.abs(e));
      if (k === steps) break;
      const out = lanePursuit(e, s.v, 0.04, 0.03, P);
      if (Math.abs(out.delta) >= P.maxSteerRad - 1e-9) saturations += 1;
      delta += ((out.delta - delta) * dt) / 0.15;
      s = bicycleStep(s, delta, 0, dt, P);
    }
  }
  return { predictedCrossTrackRms: Math.sqrt(sumSq / n), maxCrossTrack: peak, saturations };
}
