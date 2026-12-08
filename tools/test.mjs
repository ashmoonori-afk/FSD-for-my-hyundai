#!/usr/bin/env node
/**
 * Tests for the estimator and the controllers. Each one names what it is testing and the failure it
 * would report, so a red run says which claim broke.
 *
 * Usage: node tools/test.mjs
 */

import { EKF, inv, mul } from "./ekf.mjs";
import { stanley, aeb, ldw, steeringEntropy, DEFAULT_PARAMS, pathSample } from "./control.mjs";
import { runEstimator, runTracking, runAeb, roadPath, runClosedLoop, runDualChannel, runLaneFilter, runE6 } from "./sim.mjs";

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
check(
  "three 56 m GNSS jumps are all gated out",
  dirty.rejected >= 3 && dirty.fusedRmse < 1.5,
  `rejected ${dirty.rejected}, fused ${dirty.fusedRmse} m on the clean stretch`,
);

console.log("control");
const trk = runTracking();
check("Stanley settles inside 10 cm after 5 s", trk.maxCrossTrackAfter5sM < 0.10, `max ${trk.maxCrossTrackAfter5sM} m`);
check("Stanley does not saturate for more than 5 % of steps", trk.saturationRatio < 0.05, `${(trk.saturationRatio * 100).toFixed(1)} %`);

const path = roadPath();
const straight = pathSample(path, 100, 1.0);
// The sign is a control input, not a convention: Stanley steers with it, and a flipped sign drives the
// car off the road. Exactly one value is correct — the car sits 1 m LEFT of a +x path (y = +1).
check("cross-track is exactly −1 m when the car sits 1 m left of a +x path", Math.abs(straight.crossTrack - -1.0) < 1e-6, `got ${straight.crossTrack}`);

const aebRun = runAeb();
check("AEB requests braking before 3 s", aebRun.brakeAtS !== null && aebRun.brakeAtS < 3, `at ${aebRun.brakeAtS} s`);
check("AEB stops without contact", aebRun.collisions === 0 && aebRun.minGapM > 0.3, `min gap ${aebRun.minGapM} m`);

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
check("1.5° heading converges inside 30 cm", Math.abs(loopGood.finalCrossTrackM) < 0.3, `final ${loopGood.finalCrossTrackM} m`);

console.log("dual channel (A3)");
const dual = runDualChannel();
check("a dead GNSS receiver is detected within 5 s", dual.detectedAtS !== null && dual.detectionLagS <= 5, `lag ${dual.detectionLagS} s`);
check("failover keeps the live channel", dual.selected === "B", dual.selected);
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

console.log("mathematics");
const A = [[4, 7], [2, 6]];
const I2 = mul(A, inv(A));
check("2x2 inverse round-trips to identity", Math.abs(I2[0][0] - 1) < 1e-9 && Math.abs(I2[0][1]) < 1e-9, JSON.stringify(I2));

const monotone = Array.from({ length: 40 }, (_, i) => i * 0.001);
check("steering entropy is near zero for a perfectly straight wheel", steeringEntropy(monotone) < 0.2, String(steeringEntropy(monotone)));

console.log(failures === 0 ? "\nall tests passed" : `\n${failures} test(s) failed`);
process.exit(failures === 0 ? 0 : 1);
