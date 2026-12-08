#!/usr/bin/env node
/**
 * Three scenarios, deliberately separated so a failure names the component:
 *
 *   estimator  the truth follows the road exactly; noisy GNSS / wheel / gyro / vision feed the EKF.
 *              Measures whether the filter beats the sensor it is given.
 *   tracking   the controller sees the TRUE pose (no filter in the loop); the plant is a kinematic
 *              bicycle with a tyre-limited steering clamp and a 0.15 s actuator lag. Measures
 *              whether Stanley converges and holds.
 *   aeb        a 20 m/s approach to a lead that brakes to a stop. Measures when the brake request
 *              fires and how much room is left.
 *
 * The combined loop (filter + controller) is an experiment, not a claim: `docs/07` E5.
 * Deterministic: a seeded PRNG.
 *
 * Usage: node tools/sim.mjs [--json]
 */

import { EKF, wrap as wrapAngle } from "./ekf.mjs";
import { stanley, longitudinal, aeb, ldw, DEFAULT_PARAMS, bicycleStep } from "./control.mjs";

const P = { ...DEFAULT_PARAMS };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  const u = Math.max(r(), 1e-9), v = Math.max(r(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** 200 m straight, a 90° left bend of radius R, then 200 m straight. Sampled every metre. */
export function roadPath(straight = 200, radius = 300, tail = 600) {
  const pts = [];
  for (let x = 0; x <= straight; x += 1) pts.push({ x, y: 0 });
  for (let i = 1; i <= 90; i++) {
    const th = (i * Math.PI) / 180;
    pts.push({ x: straight + radius * Math.sin(th), y: radius - radius * Math.cos(th) });
  }
  const end = pts[pts.length - 1];
  for (let d = 1; d <= tail; d++) pts.push({ x: end.x, y: end.y + d });
  return resample(pts, 1.0);
}

/**
 * Resample a polyline at a uniform arc-length step. Without this, an index is not a distance: the
 * bend was sampled every 1°, which is 5.2 m per point at a 300 m radius, and treating it as 1 m
 * teleports the truth (and every sensor with it).
 */
export function resample(points, step) {
  const out = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    let d = step - carry;
    while (d <= seg) {
      const t = d / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      d += step;
    }
    carry = seg - (d - step);
  }
  return out;
}

/** Drive the truth along the path exactly, feeding every sensor to the filter. */
export function runEstimator({ seed = 7, v = 15, seconds = 40, dt = 0.02, outliersAt = [10, 20, 30], trace = false, gyroBias = 0.02, visionDeg = 3 } = {}) {
  const r = rng(seed);
  const path = roadPath();
  let s = 0;                       // arc length along the sampled path
  let truth = { x: 0, y: 0, yaw: 0, v };
  const ekf = new EKF({
    x0: [0, 0, 0, 0, 0, 0, 0],
    p0: [50, 50, (30 * Math.PI) / 180, 20, 0.5, 0.2, 1].map((x) => x * x),
    // Process noise is model error, not sensor error: heading and yaw rate get more of it because
    // a MEMS gyro's bias is the largest unmodelled term (docs/08-fusion.md §2).
    q: [0.02 ** 2, 0.02 ** 2, ((0.1 * Math.PI) / 180) ** 2, 0.1 ** 2, ((0.02 * Math.PI) / 180) ** 2, 0.0005 ** 2, 0.05 ** 2],
  });

  let gpsSq = 0, gpsN = 0, ekfSq = 0, nees = 0, neesN = 0;
  let initialised = false;
  let rejects = 0, injected = 0;
  let accelPrev = 0;
  let yawPrev = null;

  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    // truth advances along the path by v·dt
    s = Math.min(path.length - 2, s + (v * dt) / 1.0);
    const i = Math.floor(s);
    const frac = s - i;
    const a = path[i], b = path[Math.min(path.length - 1, i + 1)];
    truth = {
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      yaw: Math.atan2(b.y - a.y, b.x - a.x),
      v,
    };
    const accel = 0;
    const yawRateTruth = yawPrev === null ? 0 : wrapAngle(truth.yaw - yawPrev) / dt;
    yawPrev = truth.yaw;
    void accelPrev;

    // sensors
    if (k % 50 === 0) {
      let jump = 0;
      if (injected < outliersAt.length && t >= outliersAt[injected]) { jump = 40; injected += 1; }
      const zx = truth.x + gauss(r) * 1.5 + jump;
      const zy = truth.y + gauss(r) * 1.5 - jump;
      let res;
      if (!initialised) {
        // Start the filter from its first fix instead of from (0,0): a filter that starts 4 m off
        // and then gates out every correction is a filter that never arrives.
        ekf.x[0] = zx; ekf.x[1] = zy; initialised = true;
        res = { accepted: true, d2: 0 };
      } else {
        res = ekf.gps(zx, zy, 1.5);
      }
      if (!res.accepted) rejects += 1;
      if (jump === 0) { gpsSq += (zx - truth.x) ** 2 + (zy - truth.y) ** 2; gpsN += 1; }
    }
    if (k % 1 === 0) { const res = ekf.wheelSpeed(truth.v + gauss(r) * 0.15, 0.15); if (!res.accepted) rejects += 1; }
    if (k % 2 === 0) { const res = ekf.gyro(yawRateTruth + gyroBias + gauss(r) * ((0.5 * Math.PI) / 180), (0.5 * Math.PI) / 180); if (!res.accepted) rejects += 1; }
    if (k % 3 === 0) { const res = ekf.visionHeading(truth.yaw + gauss(r) * ((visionDeg * Math.PI) / 180), (visionDeg * Math.PI) / 180); if (!res.accepted) rejects += 1; }

    ekf.predict(dt, accel + gauss(r) * 0.2);

    if (trace && k % 100 === 0) console.log(`t=${t.toFixed(1)} truth(${truth.x.toFixed(1)},${truth.y.toFixed(1)}) est(${ekf.x[0].toFixed(1)},${ekf.x[1].toFixed(1)}) v=${ekf.x[3].toFixed(1)} yaw=${(ekf.x[2]*180/Math.PI).toFixed(1)} rej=${ekf.rejected} P00=${ekf.P[0][0].toFixed(2)}`);
    const dx = ekf.x[0] - truth.x, dy = ekf.x[1] - truth.y;
    if (injected === 0) ekfSq += dx * dx + dy * dy;   // RMSE is measured before the first outlier

    if (t > 2) {
      const S = [[ekf.P[0][0], ekf.P[0][1]], [ekf.P[1][0], ekf.P[1][1]]];
      const det = S[0][0] * S[1][1] - S[0][1] * S[1][0];
      const e = (S[1][1] * dx * dx - 2 * S[0][1] * dx * dy + S[0][0] * dy * dy) / Math.max(det, 1e-9);
      nees += e; neesN += 1;
    }
  }

  const rmse = (sum, n) => Math.sqrt(sum / Math.max(n, 1));
  return {
    scenario: "estimator",
    seconds, speed: v,
    gnssRmse: round(rmse(gpsSq, gpsN), 3),
    fusedRmse: round(rmse(ekfSq, steps), 3),
    improvement: round(rmse(gpsSq, gpsN) / rmse(ekfSq, steps), 2),
    outliersInjected: injected,
    rejected: rejects,
    neesMean: round(nees / Math.max(neesN, 1), 2),
  };
}

/** Stanley on the true pose, against a tyre-limited kinematic plant. */
export function runTracking({ seed = 3, vTarget = 15, seconds = 35, dt = 0.02, offset = 2.0 } = {}) {
  const path = roadPath();
  let truth = { x: 0, y: offset, yaw: 0, v: vTarget };
  let deltaApplied = 0;
  let aCmd = 0;
  let maxAfter5 = 0, maxAll = 0, satSteps = 0, integral = 0, aPrev = 0;

  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    const lat = stanley(truth, path, P);
    if (lat.saturated) satSteps += 1;
    if (t > 5) maxAfter5 = Math.max(maxAfter5, Math.abs(lat.crossTrack));
    maxAll = Math.max(maxAll, Math.abs(lat.crossTrack));

    const lon = longitudinal({ v: truth.v, vDes: vTarget, aPrev, integral, override: false, brakeTempC: 0 }, { leadSpeed: null, range: null }, P, dt);
    integral = lon.integral;
    aCmd = Math.max(-1, Math.min(1, lon.aCmd));
    aPrev = aCmd;

    deltaApplied += ((lat.delta - deltaApplied) * dt) / 0.15;
    truth = bicycleStep(truth, deltaApplied, aCmd, dt, P);
  }
  return {
    scenario: "tracking",
    seconds, initialOffset: offset,
    maxCrossTrackM: round(maxAll, 3),
    maxCrossTrackAfter5sM: round(maxAfter5, 3),
    saturationRatio: round(satSteps / steps, 3),
    finalCrossTrackM: round(stanley(truth, path, P).crossTrack, 3),
  };
}

export function runAeb({ seed = 11, vEgo = 20, vLead = 12, gap = 45, leadBrakeAt = 2, dt = 0.02, seconds = 15 } = {}) {
  const r = rng(seed);
  let ego = vEgo, lead = vLead, range = gap;
  let brakeAt = null, minGap = Infinity, collisions = 0;

  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    const leadAccel = t >= leadBrakeAt ? -3.0 : 0;
    lead = Math.max(0, lead + leadAccel * dt);
    range = Math.max(0, range + (lead - ego) * dt);
    if (range <= 0.05) collisions += 1;

    const zRange = Math.max(0.1, range + gauss(r) * 0.3);
    const decision = aeb(zRange, ego, Math.max(0, lead + gauss(r) * 0.2), P);
    if (decision.state === "brake" && brakeAt === null) brakeAt = t;
    const a = decision.state === "brake" ? decision.aCmd : 0;
    ego = Math.max(0, ego + a * dt);
    minGap = Math.min(minGap, range);
    if (ego === 0 && lead === 0) break;
  }
  return {
    scenario: "aeb",
    initialGap: gap,
    brakeAtS: brakeAt === null ? null : round(brakeAt, 2),
    minGapM: round(minGap, 2),
    finalGapM: round(range, 2),
    collisions,
  };
}

/**
 * E5 — the closed loop: sensors -> EKF -> Stanley -> plant. This is the experiment the paper says it
 * does not have. The controller runs on the fused state only; if the filter is unhealthy
 * (sigma_pos > 1.5 m) the assist drops to zero rather than steering on a guess.
 */
export function runClosedLoop({ seed = 5, vTarget = 10, seconds = 40, dt = 0.02, offset = 1.0, k = 0.5, gyroBias = 0.02, visionDeg = 3 } = {}) {
  const r = rng(seed);
  const path = roadPath();
  let truth = { x: 0, y: offset, yaw: 0, v: vTarget };
  let deltaApplied = 0, aPrev = 0, yawPrev = null, yawRate = 0;
  const ekf = new EKF({
    x0: [0, offset, 0, 0, 0, 0, 0],
    p0: [50, 50, (30 * Math.PI) / 180, 20, 0.5, 0.2, 1].map((x) => x * x),
    q: [0.02 ** 2, 0.02 ** 2, ((0.1 * Math.PI) / 180) ** 2, 0.1 ** 2, ((0.02 * Math.PI) / 180) ** 2, 0.0005 ** 2, 0.05 ** 2],
  });
  let maxAfter5 = 0, maxAll = 0, assists = 0, inhibited = 0, initialised = false;
  const steps = Math.round(seconds / dt);

  for (let k2 = 0; k2 < steps; k2++) {
    const t = k2 * dt;
    if (k2 % 50 === 0) {
      const zx = truth.x + gauss(r) * 1.5, zy = truth.y + gauss(r) * 1.5;
      if (!initialised) { ekf.x[0] = zx; ekf.x[1] = zy; initialised = true; }
      else ekf.gps(zx, zy, 1.5);
    }
    ekf.wheelSpeed(truth.v + gauss(r) * 0.15, 0.15);
    if (k2 % 2 === 0) ekf.gyro(yawRate + gyroBias + gauss(r) * ((0.5 * Math.PI) / 180), (0.5 * Math.PI) / 180);
    if (k2 % 3 === 0) ekf.visionHeading(truth.yaw + gauss(r) * ((visionDeg * Math.PI) / 180), (visionDeg * Math.PI) / 180);
    ekf.predict(dt, 0);

    const est = { x: ekf.x[0], y: ekf.x[1], yaw: ekf.x[2], v: ekf.x[3] };
    const healthy = ekf.positionSigma() < 1.5;
    const lat = healthy
      ? stanley(est, path, { ...P, stanleyK: k })
      : { delta: 0, crossTrack: stanley(est, path, P).crossTrack };
    if (healthy) assists += 1; else inhibited += 1;

    const trueCross = stanley(truth, path, P).crossTrack;
    if (t > 5) maxAfter5 = Math.max(maxAfter5, Math.abs(trueCross));
    maxAll = Math.max(maxAll, Math.abs(trueCross));

    deltaApplied += ((lat.delta - deltaApplied) * dt) / 0.15;
    const prevYaw = truth.yaw;
    truth = bicycleStep(truth, deltaApplied, 0, dt, P);
    yawRate = wrapAngle(truth.yaw - prevYaw) / dt;
    void aPrev; void yawPrev;
    if (!Number.isFinite(truth.x)) break;
  }
  return {
    scenario: "closed-loop",
    speed: vTarget,
    maxCrossTrackM: round(maxAll, 3),
    maxCrossTrackAfter5sM: round(maxAfter5, 3),
    finalCrossTrackM: round(stanley(truth, path, P).crossTrack, 3),
    assistedRatio: round(assists / steps, 3),
    inhibitedRatio: round(inhibited / steps, 3),
    finalSigma: round(ekf.positionSigma(), 3),
  };
}

function main() {
  const clean = runEstimator({ outliersAt: [] });
  const dirty = runEstimator({ outliersAt: [10, 20, 30] });
  const calibrated = runEstimator({ outliersAt: [], gyroBias: 0.005, visionDeg: 1.5 });
  const trk = runTracking();
  const aebRun = runAeb();
  const loop = runClosedLoop();
  const loopCal = runClosedLoop({ gyroBias: 0.005, visionDeg: 1.5, seed: 6 });
  if (process.argv.includes("--json")) { console.log(JSON.stringify({ clean, dirty, calibrated, trk, aeb: aebRun, loop, loopCal }, null, 2)); return; }

  console.log("scene 1 — estimator: truth on the road, noisy sensors");
  console.log(`  clean run: GNSS-only RMSE ${clean.gnssRmse} m -> fused ${clean.fusedRmse} m (${clean.improvement}x)`);
  console.log(`  with 3 x 56 m GNSS jumps: ${dirty.outliersInjected} injected, ${dirty.rejected} updates rejected, fused RMSE on the clean stretch ${dirty.fusedRmse} m`);
  console.log(`  calibrated IMU (0.005 rad/s) + 1.5° heading: fused RMSE ${calibrated.fusedRmse} m (${calibrated.improvement}x GNSS), ${calibrated.rejected} rejected`);
  console.log("");
  console.log("scene 2 — tracking: Stanley on the true pose, tyre-limited plant");
  console.log(`  start ${trk.initialOffset} m off the path`);
  console.log(`  max cross-track after 5 s ${trk.maxCrossTrackAfter5sM} m, final ${trk.finalCrossTrackM} m`);
  console.log(`  steering saturated ${(trk.saturationRatio * 100).toFixed(1)} % of steps`);
  console.log("");
  console.log("scene 3 — AEB: 20 m/s toward a lead at 12 m/s, 45 m gap, lead brakes at 3 m/s² after 2 s");
  console.log(`  brake request at ${aebRun.brakeAtS ?? "never"} s, minimum gap ${aebRun.minGapM} m, collisions ${aebRun.collisions}`);
  console.log("");
  console.log("scene 4 — E5 closed loop: EKF -> Stanley, 10 m/s");
  console.log(`  max cross-track after 5 s ${loop.maxCrossTrackAfter5sM} m, final ${loop.finalCrossTrackM} m`);
  console.log(`  assist active ${(loop.assistedRatio * 100).toFixed(1)} % of steps, inhibited ${(loop.inhibitedRatio * 100).toFixed(1)} %, final sigma ${loop.finalSigma} m`);
  console.log(`  calibrated sensors (0.005 rad/s, 1.5°): max after 5 s ${loopCal.maxCrossTrackAfter5sM} m, final ${loopCal.finalCrossTrackM} m`);
}

if (process.argv[1]?.endsWith("sim.mjs")) main();
