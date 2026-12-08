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
 *   closed loop  the controller sees only the EKF estimate (runClosedLoop). It is a simulation, not
 *              one of the E1-E10 bench experiments in docs/07, and not a claim.
 * Deterministic: a seeded PRNG.
 *
 * Usage: node tools/sim.mjs [--json]
 */

import { EKF, wrap as wrapAngle } from "./ekf.mjs";
import { LaneTracker, laneFrame } from "./lanemodel.mjs";
import { stanley, longitudinal, aeb, pathSample, lanePursuit, DEFAULT_PARAMS, bicycleStep } from "./control.mjs";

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

/**
 * Process noise per step, shared by every scene. It is model error, not sensor error. The yaw rate r
 * is a random walk, so its sigma must cover how fast the plant's yaw rate really changes: 0.02 rad/s
 * per step is about the 99th percentile of the per-step change in the closed-loop scenes (0.015-0.026;
 * RMS 0.005). A sigma at the RMS (0.005-0.01) still books the larger steering steps as bias (44-63 deg
 * heading drift in scene 5). At (0.02 deg/s)^2 - a sigma 57.3x smaller than this one and ~30x below the
 * plant's per-step change then observed (9-12 mrad/s RMS) - every steering change was booked as
 * gyro bias, the heading drifted by up to 40 deg and the chi-square gate then locked vision heading out.
 */
export const Q = [0.02 ** 2, 0.02 ** 2, ((0.1 * Math.PI) / 180) ** 2, 0.1 ** 2, 0.02 ** 2, 0.0005 ** 2, 0.05 ** 2];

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
export function runEstimator({ seed = 7, v = 15, seconds = 40, dt = 0.02, outliersAt = [10, 20, 30], trace = false, gyroBias = 0.02, visionDeg = 3, onStep = null } = {}) {
  const r = rng(seed);
  const path = roadPath();
  let s = 0;                       // arc length along the sampled path
  let truth = { x: 0, y: 0, yaw: 0, v };
  const ekf = new EKF({
    x0: [0, 0, 0, 0, 0, 0, 0],
    p0: [50, 50, (30 * Math.PI) / 180, 20, 0.5, 0.2, 1].map((x) => x * x),
    q: Q,
  });

  // Both RMSEs are scored over the same window: every step before the first injected jump.
  let gpsSq = 0, gpsN = 0, ekfSq = 0, ekfN = 0, nees = 0, neesN = 0;
  let initialised = false;
  let rejects = 0, injected = 0;
  const jumps = [];
  let yawPrev = null;
  let fix = null;

  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    fix = null;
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

    // sensors
    if (k % 50 === 0) {
      let jump = 0;
      if (injected < outliersAt.length && t >= outliersAt[injected]) { jump = 40; injected += 1; }
      const zx = truth.x + gauss(r) * 1.5 + jump;
      const zy = truth.y + gauss(r) * 1.5 - jump;
      fix = { x: zx, y: zy, jump: jump !== 0 };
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
      if (jump !== 0) jumps.push({ t: round(t, 2), accepted: res.accepted, nextFixAccepted: null });
      else if (jumps.length > 0 && jumps.at(-1).nextFixAccepted === null) jumps.at(-1).nextFixAccepted = res.accepted;
      if (injected === 0) { gpsSq += (zx - truth.x) ** 2 + (zy - truth.y) ** 2; gpsN += 1; }
    }
    if (k % 1 === 0) { const res = ekf.wheelSpeed(truth.v + gauss(r) * 0.15, 0.15); if (!res.accepted) rejects += 1; }
    if (k % 2 === 0) { const res = ekf.gyro(yawRateTruth + gyroBias + gauss(r) * ((0.5 * Math.PI) / 180), (0.5 * Math.PI) / 180); if (!res.accepted) rejects += 1; }
    if (k % 3 === 0) { const res = ekf.visionHeading(truth.yaw + gauss(r) * ((visionDeg * Math.PI) / 180), (visionDeg * Math.PI) / 180); if (!res.accepted) rejects += 1; }

    if (trace && k % 100 === 0) console.log(`t=${t.toFixed(1)} truth(${truth.x.toFixed(1)},${truth.y.toFixed(1)}) est(${ekf.x[0].toFixed(1)},${ekf.x[1].toFixed(1)}) v=${ekf.x[3].toFixed(1)} yaw=${(ekf.x[2]*180/Math.PI).toFixed(1)} rej=${ekf.rejected} P00=${ekf.P[0][0].toFixed(2)}`);
    // Score the estimate at time t against the truth at time t, before predicting to t + dt.
    const dx = ekf.x[0] - truth.x, dy = ekf.x[1] - truth.y;
    if (injected === 0) { ekfSq += dx * dx + dy * dy; ekfN += 1; }
    onStep?.({ t, truth, est: { x: ekf.x[0], y: ekf.x[1] }, fix, sigma: ekf.positionSigma() });

    if (t > 2) {
      const S = [[ekf.P[0][0], ekf.P[0][1]], [ekf.P[1][0], ekf.P[1][1]]];
      const det = S[0][0] * S[1][1] - S[0][1] * S[1][0];
      const e = (S[1][1] * dx * dx - 2 * S[0][1] * dx * dy + S[0][0] * dy * dy) / Math.max(det, 1e-9);
      nees += e; neesN += 1;
    }

    ekf.predict(dt, accel + gauss(r) * 0.2);
  }

  const rmse = (sum, n) => Math.sqrt(sum / Math.max(n, 1));
  return {
    scenario: "estimator",
    seconds, speed: v,
    scoredSeconds: round(ekfN * dt, 2),
    gnssRmse: round(rmse(gpsSq, gpsN), 3),
    fusedRmse: round(rmse(ekfSq, ekfN), 3),
    improvement: round(rmse(gpsSq, gpsN) / rmse(ekfSq, ekfN), 2),
    outliersInjected: injected,
    jumps,
    rejected: rejects,
    neesMean: round(nees / Math.max(neesN, 1), 2),
  };
}

/** Stanley on the true pose, against a tyre-limited kinematic plant. */
export function runTracking({ vTarget = 15, seconds = 35, dt = 0.02, offset = 2.0 } = {}) {
  const path = roadPath();
  let truth = { x: 0, y: offset, yaw: 0, v: vTarget };
  let deltaApplied = 0;
  let aCmd = 0;
  let maxAfter5 = 0, maxAll = 0, satSteps = 0, integral = 0, aPrev = 0, lastEv, saturatedFor = 0;

  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    const lat = stanley(truth, path, P);
    if (lat.saturated) satSteps += 1;
    if (t > 5) maxAfter5 = Math.max(maxAfter5, Math.abs(lat.crossTrack));
    maxAll = Math.max(maxAll, Math.abs(lat.crossTrack));

    const lon = longitudinal({ v: truth.v, vDes: vTarget, aPrev, integral, lastEv, saturatedFor, override: false, brakeTempC: 0 }, { leadSpeed: null, range: null }, P, dt);
    integral = lon.integral;
    lastEv = lon.lastEv;
    saturatedFor = lon.saturated ? saturatedFor + dt : 0;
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

export function runAeb({ seed = 11, vEgo = 20, vLead = 12, gap = 45, leadBrakeAt = 2, dt = 0.02, seconds = 15, params = null } = {}) {
  const PP = params ? { ...P, ...params } : P;
  const r = rng(seed);
  let ego = vEgo, lead = vLead, range = gap;
  let brakeAt = null, minGap = Infinity, collisions = 0, reason = "timeout", elapsed = 0;

  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    elapsed = t + dt;
    const leadAccel = t >= leadBrakeAt ? -3.0 : 0;
    lead = Math.max(0, lead + leadAccel * dt);
    range = Math.max(0, range + (lead - ego) * dt);
    if (range <= 0.05) collisions += 1;

    const zRange = Math.max(0.1, range + gauss(r) * 0.3);
    const decision = aeb(zRange, ego, Math.max(0, lead + gauss(r) * 0.2), PP);
    if (decision.state === "brake" && brakeAt === null) brakeAt = t;
    const a = decision.state === "brake" ? decision.aCmd : 0;
    ego = Math.max(0, ego + a * dt);
    minGap = Math.min(minGap, range);
    if (ego === 0 && lead === 0) { reason = "stopped"; break; }
  }
  // "stopped" only when both cars reached zero speed; otherwise the horizon ran out first.
  return {
    scenario: "aeb",
    initialGap: gap,
    brakeAtS: brakeAt === null ? null : round(brakeAt, 2),
    minGapM: round(minGap, 2),
    finalGapM: round(range, 2),
    collisions,
    reason,
    elapsedS: round(elapsed, 2),
    egoFinalMs: round(ego, 5),
    leadFinalMs: round(lead, 5),
  };
}

/**
 * The closed loop: sensors -> EKF -> Stanley -> plant. The controller runs on the fused state only;
 * if the filter is unhealthy (sigma_pos >= 1.5 m) the assist drops to zero rather than steering on a
 * guess, and the simulated car then coasts with the wheel straight (there is no driver model).
 */
export function runClosedLoop({ seed = 5, vTarget = 10, seconds = 40, dt = 0.02, offset = 1.0, k = 0.5, gyroBias = 0.02, visionDeg = 3, onStep = null } = {}) {
  const r = rng(seed);
  const path = roadPath();
  let truth = { x: 0, y: offset, yaw: 0, v: vTarget };
  let deltaApplied = 0, yawRate = 0;
  const ekf = new EKF({
    x0: [0, offset, 0, 0, 0, 0, 0],
    p0: [50, 50, (30 * Math.PI) / 180, 20, 0.5, 0.2, 1].map((x) => x * x),
    q: Q,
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
    onStep?.({ t, truth, crossTrack: trueCross, sigma: ekf.positionSigma(), healthy });

    deltaApplied += ((lat.delta - deltaApplied) * dt) / 0.15;
    const prevYaw = truth.yaw;
    truth = bicycleStep(truth, deltaApplied, 0, dt, P);
    yawRate = wrapAngle(truth.yaw - prevYaw) / dt;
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

/**
 * A3 — two estimation channels and a disagreement monitor.
 *
 *   A  GNSS + IMU + vision heading        (absolute, fails in a tunnel or with a bad fix)
 *   B  wheel speed + gyro + lidar marks   (relative, drifts slowly, survives a GNSS outage)
 *
 * The monitor compares the two every 0.5 s. A disagreement beyond the gate for three consecutive
 * checks is a fault: the assist is inhibited, the channel with the smaller sigma is kept, and the
 * event is stamped. Fault injection: channel A loses GNSS at t = 15 s.
 */
export function runDualChannel({ seed = 9, v = 12, seconds = 30, dt = 0.02, gnssOutAt = 15, offset = 1.5, onStep = null } = {}) {
  const r = rng(seed);
  const path = roadPath();
  let truth = { x: 0, y: offset, yaw: 0, v };
  let yawPrev = null, yawRate = 0, deltaApplied = 0;
  const mk = () => new EKF({
    x0: [0, offset, 0, v, 0, 0, 0],
    p0: [50, 50, (30 * Math.PI) / 180, 10, 0.5, 0.2, 1].map((x) => x * x),
    q: Q,
  });
  const A = mk(), B = mk();
  let initialisedA = false, initialisedB = false;
  let disagreement = 0, faultAt = null, inhibited = 0, used = "A", lastFixA = 0;
  let maxSep = 0;
  const steps = Math.round(seconds / dt);

  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    // ---- channel A sensors
    if (k % 50 === 0 && t < gnssOutAt) {
      const zx = truth.x + gauss(r) * 1.5, zy = truth.y + gauss(r) * 1.5;
      if (!initialisedA) { A.x[0] = zx; A.x[1] = zy; A.x[3] = truth.v; initialisedA = true; }
      else A.gps(zx, zy, 1.5);
      lastFixA = t;
    }
    // ---- channel B: a second, independent GNSS receiver plus the same wheel and gyro.
    // Redundancy against one receiver failing — not against a tunnel, which is common-mode.
    if (k % 10 === 0) {
      const zx = truth.x + gauss(r) * 2.5, zy = truth.y + gauss(r) * 2.5;
      if (!initialisedB) { B.x[0] = zx; B.x[1] = zy; B.x[3] = truth.v; initialisedB = true; }
      else B.gps(zx, zy, 2.5);
    }
    // ---- shared sensors
    for (const e of [A, B]) {
      e.wheelSpeed(truth.v + gauss(r) * 0.12, 0.12);
      if (k % 2 === 0) e.gyro(yawRate + 0.02 + gauss(r) * ((0.3 * Math.PI) / 180), (0.3 * Math.PI) / 180);
      if (k % 3 === 0) e.visionHeading(truth.yaw + gauss(r) * ((3 * Math.PI) / 180), (3 * Math.PI) / 180);
      e.predict(dt, 0);
    }

    // ---- monitor every 0.5 s
    if (k % 25 === 0 && t > 8) {
      const dpos = Math.hypot(A.x[0] - B.x[0], A.x[1] - B.x[1]);
      const dyaw = Math.abs(wrapAngle(A.x[2] - B.x[2]));
      maxSep = Math.max(maxSep, dpos);
      // Two different failures, two different checks: a channel that has stopped receiving its
      // absolute source is faulty even before it has drifted far enough to disagree, and a channel
      // that agrees in position but not in heading is faulty too.
      const stale = t - lastFixA > 2.5 && truth.v > 1;
      const bad = stale || dpos > 3.0 || dyaw > 0.08;
      disagreement = bad ? disagreement + 1 : 0;
      if (disagreement >= 3 && faultAt === null) {
        faultAt = t;
        // Keep the channel whose absolute source is still alive: a covariance that has not yet
        // grown is not evidence that a channel is healthy.
        used = t - lastFixA > 2 ? "B" : "A";
      }
      if (faultAt !== null) inhibited += 1;
      onStep?.({ t, monitor: { dpos, dyaw, stale, bad, count: disagreement, faultAt } });
    }
    onStep?.({ t, errA: Math.hypot(A.x[0] - truth.x, A.x[1] - truth.y), errB: Math.hypot(B.x[0] - truth.x, B.x[1] - truth.y), sigmaA: A.positionSigma(), sigmaB: B.positionSigma(), yawErrA: wrapAngle(A.x[2] - truth.yaw), yawErrB: wrapAngle(B.x[2] - truth.yaw) });

    // ---- control from the selected channel (or none while disagreeing)
    const src = faultAt === null ? A : (used === "A" ? A : B);
    const est = { x: src.x[0], y: src.x[1], yaw: src.x[2], v: src.x[3] };
    const lat = faultAt === null ? stanley(est, path, { ...P, stanleyK: 0.5 }) : { delta: 0 };
    deltaApplied += ((lat.delta - deltaApplied) * dt) / 0.15;
    const prevYaw = truth.yaw;
    truth = bicycleStep(truth, deltaApplied, 0, dt, P);
    yawRate = wrapAngle(truth.yaw - prevYaw) / dt;
    void yawPrev;
    if (!Number.isFinite(truth.x)) break;
  }

  const errA = Math.hypot(A.x[0] - truth.x, A.x[1] - truth.y);
  const errB = Math.hypot(B.x[0] - truth.x, B.x[1] - truth.y);
  return {
    scenario: "dual-channel",
    gnssOutAtS: gnssOutAt,
    detectedAtS: faultAt === null ? null : round(faultAt, 2),
    detectionLagS: faultAt === null ? null : round(faultAt - gnssOutAt, 2),
    selected: used,
    maxSeparationM: round(maxSep, 2),
    finalErrorAM: round(errA, 2),
    finalErrorBM: round(errB, 2),
    inhibitedChecks: inhibited,
  };
}

/**
 * Scene 6 — the temporal lane model as the heading source.
 *
 * Per frame the lane detector gives a heading with ~3° of noise and a bad fit 5 % of the time.
 * Two runs: raw frames straight into the estimator, and the filtered lane heading into it. The
 * measure is the heading RMSE and whether the closed loop converges.
 */
/**
 * Scene 6 — the temporal lane model, measured on its own.
 *
 * The truth follows the road exactly and the lane detector sees it through 3° of noise with a bad
 * fit 5 % of the time. Two numbers: the heading error of a raw frame, and of the filtered estimate.
 * The closed-loop integration of this estimate is experiment E6 (docs/07) and is *not* claimed here:
 * the first attempt destabilised the loop, and shipping a controller that only works with a perfect
 * truth would be the kind of result this repository is written against.
 */
export function runLaneFilter({ seed = 12, v = 12, seconds = 40, dt = 0.02 } = {}) {
  const r = rng(seed);
  const path = roadPath();
  const tracker = new LaneTracker({ sigmaMeas: (3 * Math.PI) / 180 });
  let sArc = 0;
  let rawSq = 0, filtSq = 0, n = 0;
  const steps = Math.round(seconds / dt);

  for (let k = 0; k < steps; k++) {
    sArc = Math.min(path.length - 2, sArc + v * dt);
    const i = Math.floor(sArc), frac = sArc - i;
    const a = path[i], b = path[Math.min(path.length - 1, i + 1)];
    const yaw = Math.atan2(b.y - a.y, b.x - a.x);
    const truePsi = wrapAngle(yaw - pathSample(path, a.x + (b.x - a.x) * frac, a.y + (b.y - a.y) * frac).heading);

    if (k % 3 === 0) {
      const frame = laneFrame(truePsi, r);
      tracker.predict(0.06);
      const before = tracker.measurement.psi;
      void before;
      tracker.update(frame.z, frame.confidence);
      rawSq += (frame.z - truePsi) ** 2;
      filtSq += (tracker.measurement.psi - truePsi) ** 2;
      n += 1;
    }
  }
  const deg = (rad) => (rad * 180) / Math.PI;
  return {
    scenario: "lane-filter",
    rawHeadingRmseDeg: round(deg(Math.sqrt(rawSq / Math.max(n, 1))), 2),
    filteredHeadingRmseDeg: round(deg(Math.sqrt(filtSq / Math.max(n, 1))), 2),
    improvement: round(Math.sqrt(rawSq / filtSq), 2),
    accepted: tracker.accepted,
    rejected: tracker.rejected,
    outputSigmaDeg: round(deg(tracker.measurement.sigma), 2),
  };
}

/**
 * E6 — closing the loop on the lane estimate, with authority scheduled on its covariance.
 *
 * Two noise regimes (daylight and degraded) and two controllers: a fixed-gain pursuit and the
 * covariance-scheduled one. Measures cross-track RMS after 5 s, steering chatter, and saturation.
 */
export function runE6({ seed = 21, v = 12, seconds = 40, dt = 0.02, offset = 1.0, sigmaLat = 0.04, sigmaPsiDeg = 3, scheduled = true, delayMs = 0, params = null } = {}) {
  const PP = params ? { ...P, ...params } : P;
  const r = rng(seed);
  const path = roadPath();
  let truth = { x: 0, y: offset, yaw: 0, v };
  const tracker = new LaneTracker({ sigmaMeas: (sigmaPsiDeg * Math.PI) / 180 });
  let deltaApplied = 0, deltaPrev = 0, eSq = 0, eN = 0, chatter = 0, sat = 0, maxE = 0;
  const lagLine = [];
  const steps = Math.round(seconds / dt);

  for (let k = 0; k < steps; k++) {
    const t = k * dt;
    const sample = pathSample(path, truth.x, truth.y);
    const truePsi = wrapAngle(truth.yaw - sample.heading);
    // Pipeline delay: the controller sees the lane geometry from delayMs ago. This is what ties the
    // compute budget to control stability — a faster model is not a smaller number, it is a shorter
    // delay in a feedback loop.
    const eNow = sample.crossTrack + gauss(r) * sigmaLat;
    lagLine.push(eNow);
    const lagFrames = Math.max(0, Math.round(delayMs / 1000 / dt));
    const eMeas = lagFrames === 0 ? eNow : (lagLine[Math.max(0, lagLine.length - 1 - lagFrames)] ?? eNow);
    if (lagLine.length > lagFrames + 5) lagLine.shift();

    if (k % 3 === 0) {
      const frame = laneFrame(truePsi, r, { sigma: (sigmaPsiDeg * Math.PI) / 180 });
      tracker.predict(0.06);
      tracker.update(frame.z, frame.confidence);
    }
    const m = delayMs > 0 ? { sigma: tracker.measurement.sigma } : tracker.measurement;
    let delta;
    if (scheduled) {
      const out = lanePursuit(eMeas, truth.v, sigmaLat, m.sigma, PP);
      delta = out.delta + Math.atan(PP.wheelbase * sample.curvature);
    } else {
      const ld = Math.max(8, 1.2 * truth.v);
      delta = Math.atan(PP.wheelbase * ((2 * Math.sin(Math.atan2(eMeas, ld))) / ld)) + Math.atan(PP.wheelbase * sample.curvature);
    }
    const cap = Math.min(PP.maxSteerRad, Math.abs(Math.atan((PP.aLatMax * PP.wheelbase) / Math.max(truth.v * truth.v, 1e-3))));
    if (Math.abs(delta) > cap) sat += 1;
    delta = Math.max(-cap, Math.min(cap, delta));

    const e = sample.crossTrack;
    maxE = Math.max(maxE, Math.abs(e)); // the safety peak covers every step, the transient included
    if (t > 15) { eSq += e * e; eN += 1; chatter += (delta - deltaPrev) ** 2; }
    deltaPrev = delta;

    deltaApplied += ((delta - deltaApplied) * dt) / 0.15;
    truth = bicycleStep(truth, deltaApplied, 0, dt, P);
  }
  maxE = Math.max(maxE, Math.abs(pathSample(path, truth.x, truth.y).crossTrack));
  const deg = (rad) => (rad * 180) / Math.PI;
  return {
    scenario: scheduled ? "e6-scheduled" : "e6-fixed",
    delayMs,
    noiseLatM: sigmaLat,
    noisePsiDeg: sigmaPsiDeg,
    crossTrackRmsAfter15sM: eN ? round(Math.sqrt(eSq / eN), 3) : null, // no scored sample is unavailable, not zero
    maxCrossTrackM: maxE,
    chatterDegPerStep: round(deg(Math.sqrt(chatter / Math.max(eN, 1))), 3),
    saturationRatio: round(sat / steps, 3),
    finalCrossTrackM: round(stanley(truth, path, P).crossTrack, 3),
  };
}

function main() {
  const clean = runEstimator({ outliersAt: [] });
  const dirty = runEstimator({ outliersAt: [10, 20, 30] });
  const calibrated = runEstimator({ outliersAt: [], gyroBias: 0.005, visionDeg: 1.5 });
  const trk = runTracking();
  const aebRun = runAeb();
  const loop = runClosedLoop();
  const dual = runDualChannel();
  const lane = runLaneFilter();
  const delay = [0, 31, 85, 150].map((d) => ({
    delayMs: d,
    fixed: runE6({ scheduled: false, delayMs: d }).crossTrackRmsAfter15sM,
    scheduled: runE6({ scheduled: true, delayMs: d }).crossTrackRmsAfter15sM,
  }));
  const e6 = [
    runE6({ scheduled: false, sigmaLat: 0.04, sigmaPsiDeg: 3 }),
    runE6({ scheduled: true, sigmaLat: 0.04, sigmaPsiDeg: 3 }),
    runE6({ scheduled: false, sigmaLat: 0.25, sigmaPsiDeg: 8 }),
    runE6({ scheduled: true, sigmaLat: 0.25, sigmaPsiDeg: 8 }),
  ];
  const loopCal = runClosedLoop({ gyroBias: 0.005, visionDeg: 1.5, seed: 6 });
  if (process.argv.includes("--json")) { console.log(JSON.stringify({ clean, dirty, calibrated, trk, aeb: aebRun, loop, loopCal, dual, lane, e6, delay }, null, 2)); return; }

  console.log("scene 1 — estimator: truth on the road, noisy sensors");
  console.log(`  clean run (${clean.scoredSeconds} s scored): GNSS-only RMSE ${clean.gnssRmse} m -> fused ${clean.fusedRmse} m (${clean.improvement}x), ${clean.rejected} updates rejected with no jump injected`);
  console.log(`  with 3 x 56 m GNSS jumps: each jump rejected [${dirty.jumps.map((j) => !j.accepted).join(", ")}], next fix accepted [${dirty.jumps.map((j) => j.nextFixAccepted).join(", ")}]`);
  console.log(`  before the first jump (${dirty.scoredSeconds} s scored): GNSS-only RMSE ${dirty.gnssRmse} m -> fused ${dirty.fusedRmse} m`);
  console.log(`  calibrated IMU (0.005 rad/s) + 1.5° heading: fused RMSE ${calibrated.fusedRmse} m (${calibrated.improvement}x GNSS), ${calibrated.rejected} rejected`);
  console.log("");
  console.log("scene 2 — tracking: Stanley on the true pose, tyre-limited plant");
  console.log(`  start ${trk.initialOffset} m off the path`);
  console.log(`  max cross-track after 5 s ${trk.maxCrossTrackAfter5sM} m, final ${trk.finalCrossTrackM} m`);
  console.log(`  steering saturated ${(trk.saturationRatio * 100).toFixed(1)} % of steps`);
  console.log("");
  console.log("scene 3 — AEB: 20 m/s toward a lead at 12 m/s, 45 m gap, lead brakes at 3 m/s² after 2 s");
  console.log(`  brake request at ${aebRun.brakeAtS ?? "never"} s, minimum gap ${aebRun.minGapM} m, collisions ${aebRun.collisions}`);
  console.log(`  run ended by ${aebRun.reason} at ${aebRun.elapsedS} s: ego ${aebRun.egoFinalMs} m/s, lead ${aebRun.leadFinalMs} m/s`);
  console.log("");
  console.log("scene 4 — closed loop: EKF -> Stanley, 10 m/s (assist off while position sigma >= 1.5 m)");
  console.log(`  max cross-track after 5 s ${loop.maxCrossTrackAfter5sM} m, final ${loop.finalCrossTrackM} m`);
  console.log(`  assist active ${(loop.assistedRatio * 100).toFixed(1)} % of steps, inhibited ${(loop.inhibitedRatio * 100).toFixed(1)} %, final sigma ${loop.finalSigma} m`);
  console.log(`  calibrated sensors (0.005 rad/s, 1.5°): max after 5 s ${loopCal.maxCrossTrackAfter5sM} m, final ${loopCal.finalCrossTrackM} m`);
  console.log("");
  console.log("scene 5 — A3 dual channel, GNSS lost at 15 s");
  console.log(`  detected ${dual.detectedAtS} s (lag ${dual.detectionLagS} s), kept channel ${dual.selected}, max separation ${dual.maxSeparationM} m`);
  console.log(`  final error A ${dual.finalErrorAM} m, B ${dual.finalErrorBM} m, assist inhibited on ${dual.inhibitedChecks} monitor ticks`);
  console.log("");
  console.log("scene 6 — temporal lane model, open loop");
  console.log(`  raw frame heading error ${lane.rawHeadingRmseDeg}° -> filtered ${lane.filteredHeadingRmseDeg}° (${lane.improvement}x), output sigma ${lane.outputSigmaDeg}°`);
  console.log(`  ${lane.accepted} frames accepted, ${lane.rejected} rejected as bad fits`);
  console.log("");
  console.log("");
  console.log("scene 8 — pipeline delay into the control loop (compute becomes precision)");
  for (const r of delay) console.log(`  ${String(r.delayMs).padStart(3)} ms  fixed ${r.fixed} m   scheduled ${r.scheduled} m`);
  console.log("scene 7 — E6 closed loop: fixed gain vs covariance-scheduled authority");
  for (const row of e6) {
    console.log(`  ${row.scenario.padEnd(14)} noise ${row.noiseLatM} m / ${row.noisePsiDeg}°  ->  RMS ${row.crossTrackRmsAfter15sM} m, final ${row.finalCrossTrackM} m, chatter ${row.chatterDegPerStep}°/step, sat ${(row.saturationRatio*100).toFixed(1)}%`);
  }
}

if (process.argv[1]?.endsWith("sim.mjs")) main();
