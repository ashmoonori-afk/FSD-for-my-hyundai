#!/usr/bin/env node
/**
 * Tests for the estimator, the controllers, the budget model and the document gates. Each one names what it is testing and the failure it
 * would report, so a red run says which claim broke.
 *
 * Usage: node tools/test.mjs
 */

import { EKF, inv, mul } from "./ekf.mjs";
import { stanley, aeb, ldw, longitudinal, steeringEntropy, DEFAULT_PARAMS, pathSample } from "./control.mjs";
import { runEstimator, runTracking, runAeb, roadPath, runClosedLoop, runDualChannel, runLaneFilter, runE6 } from "./sim.mjs";
import { loadConfig, workOf, evaluate } from "./budget.mjs";
import { runLoggerTests } from "./test-logger.mjs";
import { runLoopTests } from "./test-loop.mjs";
import { runLogCorpusTests } from "./test-logcorpus.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let failures = 0;
function check(name, condition, detail) {
  if (condition) { console.log(`  ok   ${name}`); return; }
  failures += 1;
  console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
}

console.log("estimator");
const clean = runEstimator({ outliersAt: [] });
const dirty = runEstimator({ outliersAt: [10, 20, 30] });
check(
  "position RMSE stays within 1.5x of raw GNSS (parity, not magic)",
  clean.fusedRmse <= clean.gnssRmse * 1.5,
  `fused ${clean.fusedRmse} m vs GNSS ${clean.gnssRmse} m`,
);
const prefix = runEstimator({ seconds: 10, outliersAt: [] });
check(
  "the dirty run's pre-jump score equals a clean 10 s run (same samples, same window)",
  dirty.fusedRmse === prefix.fusedRmse && dirty.gnssRmse === prefix.gnssRmse,
  `dirty ${dirty.fusedRmse}/${dirty.gnssRmse} m vs 10 s clean ${prefix.fusedRmse}/${prefix.gnssRmse} m`,
);
check("fused RMSE before the first jump stays under 1.5 m", dirty.fusedRmse < 1.5, `${dirty.fusedRmse} m over ${dirty.scoredSeconds} s`);
check(
  "each of the three injected GNSS jumps is itself rejected",
  dirty.jumps?.length === 3 && dirty.jumps.every((j) => j.accepted === false),
  JSON.stringify(dirty.jumps),
);
check(
  "the next ordinary GNSS fix after each jump is accepted again",
  dirty.jumps?.length === 3 && dirty.jumps.every((j) => j.nextFixAccepted === true),
  JSON.stringify(dirty.jumps),
);

const one = new EKF({ x0: [0, 0, 0, 0, 0, 0, 0], p0: [1, 1, 1, 1, 1, 1, 1], q: [0, 0, 0, 0, 0, 0, 0] });
one.wheelSpeed(0, 1);
check("posterior variance of a unit prior and unit noise is 0.5 (Joseph form keeps K·R·K')", Math.abs(one.P[3][3] - 0.5) < 1e-12, `got ${one.P[3][3]}`);
one.gps(0.3, -0.2, 1);
check("covariance stays symmetric after an update", one.P.every((row, i) => row.every((x, j) => Math.abs(x - one.P[j][i]) < 1e-12)));


const still = new EKF({ x0: [0, 0, 0, 10, 0, 0.02, 0], p0: [1, 1, 1, 1, 1, 1, 1], q: [0, 0, 0, 0, 0, 0, 0] });
for (let i = 0; i < 50; i++) still.predict(0.02, 0);
check("a known gyro bias does not turn a car that is driving straight", Math.abs(still.x[2]) < 1e-12, `yaw ${still.x[2]} rad after 1 s`);
const g = still.gyro(0.02, 0.01);
check("the gyro reads true rate plus bias", g.accepted && Math.abs(still.x[4]) < 1e-9 && Math.abs(still.x[5] - 0.02) < 1e-9, `r ${still.x[4]}, bg ${still.x[5]}`);
const atCar = new EKF({ x0: [0, 0, 0, 0, 0, 0, 0], p0: [0.01, 0.01, 0.0001, 1, 1, 1, 1], q: [0, 0, 0, 0, 0, 0, 0] });
const before = [...atCar.x];
const onTop = atCar.landmark(0, 0, atCar.x[0], atCar.x[1], 0.1, 0.01);
check("a landmark at zero range is refused without moving the state", onTop.accepted === false && atCar.x.every((x, i) => x === before[i]));

console.log("control");
const trk = runTracking();
check("Stanley settles inside 10 cm after 5 s", trk.maxCrossTrackAfter5sM < 0.10, `max ${trk.maxCrossTrackAfter5sM} m`);
check("Stanley does not saturate for more than 5 % of steps", trk.saturationRatio < 0.05, `${(trk.saturationRatio * 100).toFixed(1)} %`);

const path = roadPath();
const straight = pathSample(path, 100, 1.0);
// The sign is a control input, not a convention: Stanley steers with it, and a flipped sign drives the
// car off the road. Exactly one value is correct — the car sits 1 m LEFT of a +x path (y = +1).
check("cross-track is exactly −1 m when the car sits 1 m left of a +x path", Math.abs(straight.crossTrack - -1.0) < 1e-6, `got ${straight.crossTrack}`);
const right = pathSample(path, 100, -1.0);
check("cross-track is +1 m when the car sits 1 m right of a +x path", Math.abs(right.crossTrack - 1.0) < 1e-6, `got ${right.crossTrack}`);

const cruise = longitudinal({ v: 12, vDes: 12 }, null, DEFAULT_PARAMS);
check("a zero command at target speed is not saturated", cruise.aCmd === 0 && cruise.saturated === false, JSON.stringify(cruise));
const floor = longitudinal({ v: 30, vDes: 0, aPrev: DEFAULT_PARAMS.accelMin }, null, DEFAULT_PARAMS);
check("a command clipped at accelMin is saturated", floor.aCmd === DEFAULT_PARAMS.accelMin && floor.saturated === true, JSON.stringify(floor));
const ceil = longitudinal({ v: 0, vDes: 30, aPrev: DEFAULT_PARAMS.accelMax }, null, DEFAULT_PARAMS);
check("a command clipped at accelMax is saturated", ceil.aCmd === DEFAULT_PARAMS.accelMax && ceil.saturated === true, JSON.stringify(ceil));
// dt = 1 s keeps the jerk limit out of the way so the derivative term is visible.
const step = longitudinal({ v: 12, vDes: 12.1, lastEv: 0 }, null, DEFAULT_PARAMS, 1);
check("a changing target reaches the derivative term through lastEv", step.aCmd > longitudinal({ v: 12, vDes: 12.1 }, null, DEFAULT_PARAMS, 1).aCmd, JSON.stringify(step));

const aebRun = runAeb();
check("AEB requests braking before 3 s", aebRun.brakeAtS !== null && aebRun.brakeAtS < 3, `at ${aebRun.brakeAtS} s`);
check("AEB: no contact over 15 s", aebRun.collisions === 0 && aebRun.minGapM > 0.3, `min gap ${aebRun.minGapM} m`);
check("AEB reports how the run ended and the terminal speeds", ["stopped", "timeout"].includes(aebRun.reason) && Number.isFinite(aebRun.egoFinalMs) && Number.isFinite(aebRun.elapsedS), JSON.stringify(aebRun));
const shortRun = runAeb({ seconds: 3 });
check("a horizon too short to stop is reported as a timeout, not a stop", shortRun.reason === "timeout" && shortRun.egoFinalMs > 0, JSON.stringify(shortRun));

const clear = aeb(60, 20, 19, DEFAULT_PARAMS);
check("no brake when the lead is nearly as fast and far away", clear.state === "clear", clear.state);
const late = aeb(8, 20, 0, DEFAULT_PARAMS);
check("brake when a stopped lead is 8 m ahead at 20 m/s", late.state === "brake", late.state);

check("LDW is silent below 31 mph", ldw(3.0, 3.5, 10, 99) === false);
check("LDW fires beyond the margin above 31 mph", ldw(3.45, 3.5, 20, 99) === true);
check("LDW is suppressed for 5 s after a blinker", ldw(3.45, 3.5, 20, 1) === false);

console.log("closed loop (E5)");
const loopGood = runClosedLoop({ gyroBias: 0.005, visionDeg: 1.5, seed: 4 });
const loopRaw = runClosedLoop({ gyroBias: 0.02, visionDeg: 3, seed: 4 });
// Before the Joseph-form fix this case settled at 1.77 m and we published "3° does not converge".
// The cause was the filter, not the sensor: a covariance missing K·R·Kᵀ became over-confident and
// gated out the corrections that would have fixed the heading. Both cases converge now.
check("3° heading converges the closed loop inside 60 cm", Math.abs(loopRaw.finalCrossTrackM) < 0.6, `final ${loopRaw.finalCrossTrackM} m`);
// After review F6 this case ended 9.848 m off and a better heading source made it worse (0.5° ended
// 25.7 m off). The cause was the yaw-rate process noise, ~30x below how fast the plant's yaw rate
// really changes, so every steering change was booked as gyro bias and the heading drifted.
check("1.5° heading (seed 4) converges the closed loop inside 60 cm", Math.abs(loopGood.finalCrossTrackM) < 0.6, `final ${loopGood.finalCrossTrackM} m`);
const sweep = [[3, 0.02], [1.5, 0.005], [0.5, 0.002], [0.2, 0.001]].map(([visionDeg, gyroBias]) => runClosedLoop({ seed: 4, visionDeg, gyroBias }).finalCrossTrackM);
check("every heading source in the seed-4 sweep (3° to 0.2°) ends inside 60 cm", sweep.every((e) => Math.abs(e) < 0.6), `final ${sweep.join(", ")} m`);

console.log("dual channel (A3)");
let maxYawA = 0, maxYawB = 0;
const dual = runDualChannel({ onStep: (e) => {
  if (e.yawErrA !== undefined && e.t < 15) { maxYawA = Math.max(maxYawA, Math.abs(e.yawErrA)); maxYawB = Math.max(maxYawB, Math.abs(e.yawErrB)); }
} });
// Bound: two sigmas of the 3° vision heading both channels fuse. Before the q_r fix A reached 40.5°.
const deg = (rad) => (rad * 180) / Math.PI;
check("both channels' heading error stays inside 6° before the GNSS cut", deg(maxYawA) < 6 && deg(maxYawB) < 6, `A ${deg(maxYawA).toFixed(1)}°, B ${deg(maxYawB).toFixed(1)}°`);
check("the monitor does not alarm before the 15 s GNSS cut, and keeps channel B", dual.detectedAtS >= 15 && dual.selected === "B", JSON.stringify([dual.detectedAtS, dual.detectionLagS, dual.selected]));
check("the kept channel is closer to truth than the failed one", dual.finalErrorBM < dual.finalErrorAM, `B ${dual.finalErrorBM} vs A ${dual.finalErrorAM}`);

console.log("lane model");
const lane = runLaneFilter();
check("temporal lane filter cuts heading noise by at least 3x", lane.improvement >= 3, `${lane.improvement}x`);
check("filtered heading is inside 1.5° (the E5 threshold)", lane.filteredHeadingRmseDeg < 1.5, `${lane.filteredHeadingRmseDeg}°`);
check("bad fits are rejected, not averaged in", lane.rejected > 0, `${lane.rejected} rejected`);

console.log("E6 scheduled authority");
const e6Day = runE6({ scheduled: true, sigmaLat: 0.04, sigmaPsiDeg: 3 });
const e6Dusk = runE6({ scheduled: true, sigmaLat: 0.25, sigmaPsiDeg: 8 });
const e6Fixed = runE6({ scheduled: false, sigmaLat: 0.04, sigmaPsiDeg: 3 });
check("scheduled controller holds inside 1.2 m in daylight", e6Day.crossTrackRmsAfter15sM < 1.2, `${e6Day.crossTrackRmsAfter15sM} m`);
check("scheduled controller holds inside 1.2 m at dusk", e6Dusk.crossTrackRmsAfter15sM < 1.2, `${e6Dusk.crossTrackRmsAfter15sM} m`);
check("scheduled controller never saturates", e6Day.saturationRatio === 0 && e6Dusk.saturationRatio === 0, `${e6Day.saturationRatio}/${e6Dusk.saturationRatio}`);
check("the fixed-gain controller is the one that fails (regression on the finding)", e6Fixed.crossTrackRmsAfter15sM > 3, `${e6Fixed.crossTrackRmsAfter15sM} m`);

console.log("filter integrity (P0)");
const sym = new EKF({ x0: [0, 0, 0, 10, 0, 0, 0], p0: [4, 4, 0.01, 1, 0.01, 0.01, 0.01], q: [1e-4, 1e-4, 1e-6, 1e-4, 1e-6, 1e-6, 1e-6] });
sym.gps(1, 1, 1.5);
sym.gyro(0.02, 0.01);
sym.visionHeading(0.01, 0.05);
let asym = 0;
for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) asym = Math.max(asym, Math.abs(sym.P[i][j] - sym.P[j][i]));
check("the covariance stays symmetric after updates", asym < 1e-15, String(asym));
const eig = sym.P.map((r) => r[0]);
check("the covariance diagonal stays non-negative", eig.every((v) => v >= 0), JSON.stringify(eig));

const seam = new EKF({ x0: [0, 0, 0, 5, 0, 0, 0], p0: [4, 4, 0.01, 1, 0.01, 0.01, 0.01], q: [1e-4, 1e-4, 1e-6, 1e-4, 1e-6, 1e-6, 1e-6] });
seam.x[2] = Math.PI - 0.01;
const lm = seam.landmark(10, -Math.PI + 0.01, 10, 0, 0.3, 0.02);
check("a landmark across the ±π bearing seam is accepted, not gated", lm.accepted === true, JSON.stringify(lm));

console.log("budget");
const base = () => loadConfig("configs/legacy-base.json");
const withNfe = (n) => { const c = base(); c.render.nfe = n; return workOf(c); };
check("a second generator evaluation doubles attention as well as linear work", Math.abs(withNfe(2).genFlops / withNfe(1).genFlops - 2) < 1e-12, `${withNfe(2).genFlops / withNfe(1).genFlops}`);
const encPerSecond = (hz) => { const c = base(); c.encoder.hz = hz; return workOf(c).encoderFlops * c.display.fps / c.render.chunk_frames; };
check("encoder work per second follows encoder.hz", Math.abs(encPerSecond(15) / encPerSecond(1) - 15) < 1e-9, `${encPerSecond(15) / encPerSecond(1)}`);
const slowDecoder = base(); slowDecoder.decoder.params_m = 35; slowDecoder.display.fps = 90;
const agxSlow = evaluate(slowDecoder).rows.find((r) => r.id === "agx-orin-64");
check("the frame-rate check counts encoder and decoder time, not the generator alone", agxSlow.checks.fps === false && agxSlow.fpsCapable < 90, JSON.stringify({ fps: agxSlow.fpsCapable, gen: agxSlow.generatorFps }));
const nx = evaluate(base()).rows.find((r) => r.id === "orin-nx-16");
check("a verdict that flips inside the MFU band is flagged", nx.fail.length === 0 && nx.unstable?.includes("latency"), JSON.stringify({ fail: nx.fail, unstable: nx.unstable }));
const thorRows = evaluate(loadConfig("configs/legacy-thor.json")).rows;
check("a module over the 150 W rail ceiling fails the power check", thorRows.find((r) => r.id.startsWith("thor")).fail.includes("power"), JSON.stringify(thorRows.map((r) => [r.id, r.railW, r.fail])));
const cli = (mutate) => {
  const c = JSON.parse(readFileSync("configs/legacy-base.json", "utf8")); mutate(c);
  const p = spawnSync(process.execPath, ["tools/budget.mjs", "--config", "/dev/stdin"], { input: JSON.stringify(c), encoding: "utf8" });
  return { status: p.status, err: p.stderr.trim().split("\n")[0] };
};
for (const [name, mutate] of [
  ["a string power figure", (c) => { c.power.peripherals_w = "12"; }],
  ["a missing junction limit", (c) => { delete c.thermal.junction_max_c; }],
  ["a null camera", (c) => { c.cameras[0] = null; }],
  ["a fractional chunk length", (c) => { c.render.chunk_frames = 7.5; }],
]) {
  const r = cli(mutate);
  check(`${name} is a named config error (exit 2)`, r.status === 2 && r.err.startsWith("budget: "), JSON.stringify(r));
}

console.log("gates");
// Each gate runs on a temporary copy of the documents with one deliberate break; the clean copy must pass.
const gate = (script, edit) => {
  const dir = mkdtempSync(join(tmpdir(), "lrv-gate-"));
  try {
    for (const p of ["docs", "research", "paper", "README.md", "tools", "evidence", "configs", "diagrams"]) cpSync(p, join(dir, p), { recursive: true });
    if (edit) {
      const f = join(dir, edit.file);
      const text = readFileSync(f, "utf8");
      const next = edit.change(text);
      if (next === text) throw new Error(`fixture edit did not apply to ${edit.file}`);
      writeFileSync(f, next);
    }
    return spawnSync(process.execPath, [join(dir, "tools", script), dir], { cwd: dir, encoding: "utf8" }).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
for (const script of ["verify.mjs", "linkcheck.mjs", "limits-check.cjs"]) check(`${script} passes the unmodified documents`, gate(script) === 0);
check("verify rejects a bare reference-only source used as evidence", gate("verify.mjs", { file: "docs/02-limits.md", change: (t) => t.replace("| S1 S5 (8 cameras)", "| S11 S5 (8 cameras)") }) === 1);
check("verify rejects a claim that rests only on a reference-only source", gate("verify.mjs", { file: "docs/03-architecture.md", change: (t) => t.replace(/C21 \(background[^)]*\)/, "C21") }) === 1);
check("verify rejects a moving branch name as a pin", gate("verify.mjs", { file: "research/open-source.md", change: (t) => t.replace("| bf60cd7 |", "| master 2026-12-08 |") }) === 1);
check("linkcheck rejects a code-span path that does not exist", gate("linkcheck.mjs", { file: "docs/09-control.md", change: (t) => t.replace("`tools/control.mjs`", "`configs/control.json`") }) === 1);
check("limits gate rejects swapping L15's blocked status with another row", gate("limits-check.cjs", { file: "docs/02-limits.md", change: (t) => t.replace(/(\| L14 .*\| )partial \|/, "$1blocked |").replace(/(\| L15 .*\| )blocked \|/, "$1partial |") }) === 1);
check("limits gate rejects an empty confidence cell", gate("limits-check.cjs", { file: "docs/02-limits.md", change: (t) => t.replace(/(\| L4 .*\| )medium (\| mitigated \|)/, "$1 $2") }) === 1);

console.log("delay into the loop");
const d85s = runE6({ scheduled: true, delayMs: 85 });
const d85f = runE6({ scheduled: false, delayMs: 85 });
check("85 ms of pipeline delay keeps the scheduled loop under 1.5 m", d85s.crossTrackRmsAfter15sM < 1.5, `${d85s.crossTrackRmsAfter15sM} m`);
check("the same delay is worse for the fixed gain", d85f.crossTrackRmsAfter15sM > d85s.crossTrackRmsAfter15sM * 3, `fixed ${d85f.crossTrackRmsAfter15sM} vs scheduled ${d85s.crossTrackRmsAfter15sM}`);

console.log("logger (docs/14)");
runLoggerTests((name, res) => check(name, res.pass, res.detail));

console.log("self-improvement loop (docs/15)");
runLoopTests((name, res) => check(name, res.pass, res.detail));

console.log("logs as loop scenes (docs/16)");
runLogCorpusTests((name, res) => check(name, res.pass, res.detail));

console.log("mathematics");
const A = [[4, 7], [2, 6]];
const I2 = mul(A, inv(A));
check("2x2 inverse round-trips to identity", Math.abs(I2[0][0] - 1) < 1e-9 && Math.abs(I2[0][1]) < 1e-9, JSON.stringify(I2));

const monotone = Array.from({ length: 40 }, (_, i) => i * 0.001);
check("steering entropy is near zero for a perfectly straight wheel", steeringEntropy(monotone) < 0.2, String(steeringEntropy(monotone)));

console.log(failures === 0 ? "\nall tests passed" : `\n${failures} test(s) failed`);
process.exit(failures === 0 ? 0 : 1);
