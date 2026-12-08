/**
 * Logs as loop scenes (docs/16-log-corpus.md).
 *
 * A log is a distribution of recorded *conditions*, not of outcomes. For each sampled lane record we
 * replay the same kinematic plant the simulator uses, with the candidate policy, and record the
 * excursion it would predict. The metric is therefore `predictedCrossTrackRms`, and the name matters:
 * a log cannot tell you what the car would have done.
 *
 * Integrity is a precondition: a log that fails `tools/logcheck.mjs` is not a scene.
 */

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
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

  const verdict = check(root);
  if (!verdict.ok) throw new LogSceneError("LOGSCENE_UNHEALTHY", `${opts.id}: logcheck refused ${root}: ${verdict.problems[0]}`);

  const records = readRecords(root);
  const lanes = records.filter((r) => r.kind === "lane");
  const controls = records.filter((r) => r.kind === "control");
  if (lanes.length === 0) throw new LogSceneError("LOGSCENE_NO_LANE", `${opts.id}: no lane records; a log without conditions is not a scene`);
  if (controls.length === 0) throw new LogSceneError("LOGSCENE_NO_CONTROL", `${opts.id}: no control records; brake agreement needs them`);

  const stride = opts.stride ?? 40;
  const maxConditions = opts.maxConditions ?? 40;
  const horizonS = opts.horizonS ?? 3;
  const sampled = [];
  for (let i = 0; i < lanes.length && sampled.length < maxConditions; i += stride) sampled.push(lanes[i]);
  if (sampled.length === 0) throw new LogSceneError("LOGSCENE_EMPTY_SAMPLE", `${opts.id}: stride ${stride} sampled nothing`);

  const hash = logHash(root);
  const before = statSync(join(root, "manifest.json")).mtimeMs;

  return {
    id: opts.id,
    split: opts.split,
    kind: "log",
    dir: root,
    hash,
    conditions: sampled.length,
    stride,
    evaluate(params = {}) {
      const P = { ...DEFAULT_PARAMS, ...params };
      let sum = 0;
      let worst = 0;
      let saturations = 0;
      const dt = 0.02;
      const steps = Math.round(horizonS / dt);
      for (const lane of sampled) {
        let s = {
          x: 0,
          y: -(lane.cross_track_m ?? 0),   // the plant is local: y is the signed offset from the lane
          yaw: -(lane.heading_rad ?? 0),
          v: 12,
        };
        let delta = 0;
        let localWorst = 0;
        for (let k = 0; k < steps; k++) {
          const e = -s.y;
          const out = lanePursuit(e, s.v, 0.04, 0.03, P);
          if (Math.abs(out.delta) >= P.maxSteerRad - 1e-9) saturations += 1;
          delta += ((out.delta - delta) * dt) / 0.15;
          s = bicycleStep(s, delta, 0, dt, P);
          localWorst = Math.max(localWorst, Math.abs(-s.y));
        }
        const rms = Math.sqrt((localWorst * localWorst) / 2);
        sum += rms * rms;
        worst = Math.max(worst, localWorst);
      }
      const after = statSync(join(root, "manifest.json")).mtimeMs;
      if (after !== before) throw new LogSceneError("LOGSCENE_MUTATED", `${opts.id}: the log changed during evaluation`);
      return {
        predictedCrossTrackRms: Math.sqrt(sum / sampled.length),
        maxCrossTrack: worst,
        collisions: 0,
        saturations,
        conditions: sampled.length,
      };
    },
  };
}

/** The loop's `evaluate` needs one shape; this adapts a log scene to it. */
export function logMetric(sceneResult) {
  return {
    crossTrackRms: sceneResult.predictedCrossTrackRms,
    maxCrossTrack: sceneResult.maxCrossTrack,
    collisions: sceneResult.collisions,
    minGap: null,
  };
}
