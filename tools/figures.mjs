#!/usr/bin/env node
/**
 * Generates every number, table and plot series in paper/paper.tex from the simulator and the budget
 * model at the current tree. Nothing in the paper is typed by hand: paper.tex reads paper/numbers.tex
 * through \val{key} and pgfplots reads paper/data/*.csv. tools/paper-check.mjs regenerates and diffs.
 *
 * Usage: node tools/figures.mjs [--out paper]
 */

import { mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { runEstimator, runTracking, runAeb, runClosedLoop, runDualChannel, runLaneFilter, runE6, roadPath } from "./sim.mjs";

const outArg = process.argv.indexOf("--out");
const OUT = outArg > 0 ? process.argv[outArg + 1] : "paper";
const DATA = join(OUT, "data");
mkdirSync(DATA, { recursive: true });

const f3 = (x) => (x === null || x === undefined ? "nan" : (Math.round(x * 1000) / 1000).toString());
function csv(name, header, rows) {
  writeFileSync(join(DATA, name), [header.join(","), ...rows.map((r) => r.map(f3).join(","))].join("\n") + "\n");
}
/** Keep one sample every `every` seconds of a series with a `t` field. */
const sampler = (every) => {
  const rows = [];
  let next = 0;
  return { rows, take: (t, row) => { if (t + 1e-9 >= next) { rows.push(row); next += every; } } };
};

const vals = {};
const put = (key, v) => { vals[key] = v; };

// ---- source hash: exactly the files the numbers are computed from. texhash binds the typeset PDF to
// its prose and image; tools/paper-check.mjs requires both in the PDF, so a prose edit needs a rebuild.
const budgetConfigs = ["legacy-base", "legacy-thor", "panel-native", "analysis-2k", "analysis-2k-coarse", "generation-2k"];
const digest = (files) => {
  const h = createHash("sha256");
  for (const f of files) h.update(f).update("\0").update(readFileSync(f)).update("\0");
  return h.digest("hex").slice(0, 16);
};
put("srchash", digest(["tools/figures.mjs", "tools/sim.mjs", "tools/ekf.mjs", "tools/control.mjs", "tools/lanemodel.mjs", "tools/budget.mjs",
  ...budgetConfigs.map((c) => `configs/${c}.json`), "evidence/kr-cam/SOURCE.md"]));
put("texhash", digest(["paper/paper.tex", "evidence/kr-cam/frame-60-keep.png"]));

// ---- scene 1: estimator, error over time and the first 40 s trajectory
for (const [tag, opts] of [["clean", { outliersAt: [] }], ["dirty", { outliersAt: [10, 20, 30] }], ["cal", { outliersAt: [], gyroBias: 0.005, visionDeg: 1.5 }]]) {
  const s = sampler(0.5);
  const fixes = [];
  const res = runEstimator({ ...opts, onStep: ({ t, truth, est, fix, sigma }) => {
    if (fix) fixes.push([t, Math.hypot(fix.x - truth.x, fix.y - truth.y), fix.jump ? 1 : 0]);
    s.take(t, [t, Math.hypot(est.x - truth.x, est.y - truth.y), sigma, truth.x, truth.y, est.x, est.y]);
  } });
  if (tag !== "cal") {
    csv(`est-${tag}.csv`, ["t", "err", "sigma", "tx", "ty", "ex", "ey"], s.rows);
    csv(`est-${tag}-gnss.csv`, ["t", "err", "jump"], fixes);
  }
  put(`est.${tag}.gnss`, res.gnssRmse);
  put(`est.${tag}.fused`, res.fusedRmse);
  put(`est.${tag}.gain`, res.improvement);
  put(`est.${tag}.scored`, res.scoredSeconds);
  put(`est.${tag}.rejected`, res.rejected);
  put(`est.${tag}.nees`, res.neesMean);
  if (tag === "dirty") {
    put("est.dirty.jumpsrejected", res.jumps.filter((j) => !j.accepted).length);
    put("est.dirty.nextaccepted", res.jumps.filter((j) => j.nextFixAccepted).length);
    put("est.jumpm", Math.round(Math.hypot(40, 40) * 10) / 10);
  }
}

// ---- scene 2 and 3
const trk = runTracking();
put("trk.offset", trk.initialOffset);
put("trk.maxafter5cm", Math.round(trk.maxCrossTrackAfter5sM * 1000) / 10);
put("trk.finalcm", Math.round(Math.abs(trk.finalCrossTrackM) * 1000) / 10);
put("trk.satpct", Math.round(trk.saturationRatio * 1000) / 10);
const aebRun = runAeb();
put("aeb.brakeat", aebRun.brakeAtS);
put("aeb.mingap", aebRun.minGapM);
put("aeb.collisions", aebRun.collisions);
put("aeb.egofinal", Math.round(aebRun.egoFinalMs * 100) / 100);
put("aeb.elapsed", aebRun.elapsedS);
put("aeb.reason", aebRun.reason);

// ---- scenes 4 and the heading sweep: cross-track over time with the health guard
const loops = [
  ["raw5", { seed: 5 }],
  ["cal6", { seed: 6, gyroBias: 0.005, visionDeg: 1.5 }],
  ["s4h30", { seed: 4, visionDeg: 3, gyroBias: 0.02 }],
  ["s4h15", { seed: 4, visionDeg: 1.5, gyroBias: 0.005 }],
  ["s4h05", { seed: 4, visionDeg: 0.5, gyroBias: 0.002 }],
  ["s4h02", { seed: 4, visionDeg: 0.2, gyroBias: 0.001 }],
];
const series = {};
const sweep = [];
for (const [tag, opts] of loops) {
  const s = sampler(0.4);
  const res = runClosedLoop({ ...opts, onStep: ({ t, truth, crossTrack, sigma, healthy }) => s.take(t, [t, crossTrack, sigma, healthy ? 1 : 0, truth.x, truth.y]) });
  series[tag] = s.rows;
  put(`loop.${tag}.final`, res.finalCrossTrackM);
  put(`loop.${tag}.absfinal`, Math.abs(res.finalCrossTrackM));
  put(`loop.${tag}.maxafter5`, res.maxCrossTrackAfter5sM);
  put(`loop.${tag}.inhibpct`, Math.round(res.inhibitedRatio * 1000) / 10);
  put(`loop.${tag}.finalsigma`, res.finalSigma);
  if (tag.startsWith("s4")) sweep.push([opts.visionDeg, opts.gyroBias, Math.abs(res.finalCrossTrackM), res.maxCrossTrackAfter5sM, res.inhibitedRatio * 100]);
}
const n = Math.min(...Object.values(series).map((r) => r.length));
const loopHeader = ["t"];
for (const [tag] of loops) loopHeader.push(`${tag}_e`, `${tag}_sig`, `${tag}_ok`, `${tag}_x`, `${tag}_y`);
csv("loops.csv", loopHeader, Array.from({ length: n }, (_, i) => [series.raw5[i][0], ...loops.flatMap(([tag]) => series[tag][i].slice(1))]));
csv("sweep.csv", ["deg", "bias", "absfinal", "maxafter5", "inhibpct"], sweep);
csv("road.csv", ["x", "y"], roadPath().filter((_, i) => i % 20 === 0).map((p) => [p.x, p.y]));

// ---- scene 5: the dual-channel monitor around the GNSS cut
const ticks = [];
const errs = sampler(0.4);
let maxYawA = 0, maxYawB = 0;
const dual = runDualChannel({ onStep: (e) => {
  if (!e.monitor && e.t < 15) { maxYawA = Math.max(maxYawA, Math.abs(e.yawErrA)); maxYawB = Math.max(maxYawB, Math.abs(e.yawErrB)); }
  if (e.monitor) ticks.push([e.t, e.monitor.dpos, (e.monitor.dyaw * 180) / Math.PI, e.monitor.stale ? 1 : 0, e.monitor.count]);
  else errs.take(e.t, [e.t, e.errA, e.errB, e.sigmaA, e.sigmaB, (e.yawErrA * 180) / Math.PI, (e.yawErrB * 180) / Math.PI]);
} });
csv("dual-monitor.csv", ["t", "dpos", "dyawdeg", "stale", "count"], ticks);
csv("dual-err.csv", ["t", "errA", "errB", "sigA", "sigB", "yawA", "yawB"], errs.rows);
put("dual.cut", dual.gnssOutAtS);
put("dual.alarm", dual.detectedAtS);
put("dual.lead", Math.abs(dual.detectionLagS));
put("dual.kept", dual.selected);
put("dual.maxsep", dual.maxSeparationM);
put("dual.errA", dual.finalErrorAM);
put("dual.errB", dual.finalErrorBM);
put("dual.inhibticks", dual.inhibitedChecks);
put("dual.maxyawA", Math.round((maxYawA * 1800) / Math.PI) / 10);
put("dual.maxyawB", Math.round((maxYawB * 1800) / Math.PI) / 10);
const firstBad = ticks.find((r) => r[1] > 3.0 || r[2] > (0.08 * 180) / Math.PI);
put("dual.firstbad", firstBad ? firstBad[0] : "none");
put("dual.firstbaddyaw", firstBad ? Math.round(firstBad[2] * 100) / 100 : "none");
put("dual.firstbaddpos", firstBad ? Math.round(firstBad[1] * 100) / 100 : "none");

// ---- scenes 6 and 7
const lane = runLaneFilter();
put("lane.raw", lane.rawHeadingRmseDeg);
put("lane.filt", lane.filteredHeadingRmseDeg);
put("lane.gain", lane.improvement);
put("lane.rejpct", Math.round((lane.rejected / (lane.accepted + lane.rejected)) * 1000) / 10);
put("lane.sigma", lane.outputSigmaDeg);
for (const [tag, lat, psi] of [["day", 0.04, 3], ["dusk", 0.25, 8]]) {
  for (const scheduled of [false, true]) {
    const r = runE6({ scheduled, sigmaLat: lat, sigmaPsiDeg: psi });
    const k = `e6.${tag}.${scheduled ? "sch" : "fix"}`;
    put(`${k}.rms`, r.crossTrackRmsAfter15sM);
    put(`${k}.sat`, Math.round(r.saturationRatio * 1000) / 10);
    put(`${k}.chatter`, r.chatterDegPerStep);
    put(`${k}.final`, r.finalCrossTrackM);
  }
}

// ---- budget: per config and module, encoder / generator / decoder time and sustained fps
const budgetRows = [];
for (const cfg of budgetConfigs) {
  const r = spawnSync(process.execPath, ["tools/budget.mjs", "--config", `configs/${cfg}.json`, "--json"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`budget ${cfg} exited ${r.status}: ${r.stderr}`);
  const b = JSON.parse(r.stdout);
  put(`bud.${cfg}.tflop`, b.assumptions.totalTflop);
  put(`bud.${cfg}.tokens`, b.assumptions.tokens);
  if (b.assumptions.attentionTflop !== undefined) put(`bud.${cfg}.attn`, b.assumptions.attentionTflop);
  if (b.assumptions.linearTflop !== undefined) put(`bud.${cfg}.lin`, b.assumptions.linearTflop);
  for (const row of b.rows) {
    const key = `bud.${cfg}.${row.id}`;
    put(`${key}.chunk`, row.chunkMs);
    put(`${key}.enc`, row.encoderMs);
    put(`${key}.dec`, row.decoderMs);
    put(`${key}.pipe`, row.pipelineMs);
    put(`${key}.fps`, row.fpsCapable);
    put(`${key}.verdict`, row.fail.length === 0 ? "PASS" : `FAIL (${row.fail.join(", ")})`);
    if (cfg === "legacy-base") budgetRows.push([["orin-nx-16", "agx-orin-64", "thor-t5000"].indexOf(row.id), row.encoderMs, row.chunkMs, row.decoderMs, row.pipelineMs, row.fpsCapable]);
  }
}
csv("budget-base.csv", ["module", "enc", "gen", "dec", "pipe", "fps"], budgetRows);

// ---- Korean footage: the measurement table recorded in evidence/kr-cam/SOURCE.md
const kr = readFileSync("evidence/kr-cam/SOURCE.md", "utf8").split("\n")
  .map((l) => l.match(/^\| t = (\d+) s \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|$/)).filter(Boolean)
  .map((m) => m.slice(1).map(Number));
if (kr.length !== 5) throw new Error(`expected 5 footage rows in SOURCE.md, found ${kr.length}`);
csv("krcam.csv", ["t", "lum", "contrast", "g50", "g95"], kr);
put("kr.frames", kr.length);
put("kr.g95max", Math.max(...kr.map((r) => r[4])));
put("kr.lummin", Math.min(...kr.map((r) => r[1])));
put("kr.lummax", Math.max(...kr.map((r) => r[1])));

// ---- numbers.tex
const esc = (v) => String(v).replace(/-/g, "\\textminus{}");
const lines = ["% Generated by tools/figures.mjs. Do not edit; run node tools/figures.mjs.",
  ...Object.keys(vals).sort().map((k) => `\\lrvset{${k}}{${esc(vals[k])}}`)];
writeFileSync(join(OUT, "numbers.tex"), lines.join("\n") + "\n");
console.log(`figures: ${Object.keys(vals).length} values, ${readdirSync(DATA).length} data files in ${DATA}`);
