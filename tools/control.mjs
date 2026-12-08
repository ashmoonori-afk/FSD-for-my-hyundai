/**
 * Driving-assistant control: lateral (Stanley + curvature feed-forward), longitudinal (PID with
 * feed-forward), and the alarm thresholds. Equations are written out in docs/09-control.md.
 *
 * Everything is pure functions over plain objects so the simulator and the vehicle build share it.
 */

import { wrap } from "./ekf.mjs";

export const DEFAULT_PARAMS = {
  wheelbase: 2.70,          // m
  steerRatio: 15.6,
  maxSteerRad: (35 * Math.PI) / 180,
  stanleyK: 0.8,
  stanleyVeps: 1.0,
  minAssistSpeed: 5.0,      // m/s
  aLatMax: 4.0,             // m/s² tyre-limited lateral acceleration
  kp: 0.9, ki: 0.12, kd: 0.05,
  accelMin: -4.0, accelMax: 2.0,
  jerkMax: 3.0,
  headwayTime: 1.2,         // s, longitudinal feed-forward horizon
  laneCap: 0.7,             // max authority of the covariance-scheduled pursuit (docs/09 §1a)
  laneRefLat: 0.3,          // m, the lateral σ at which authority halves
  laneRefPsi: (2 * Math.PI) / 180,  // rad, the heading σ at which authority halves
  ttcWarn: 2.5,             // s
  ttcBrake: 1.6,            // s
  standstillGap: 2.0,       // m
  reactionTime: 1.0,        // s
  aBrakeRef: 6.0,           // m/s²
  ldwMinSpeed: 13.9,        // m/s (31 mph, openpilot's floor)
  ldwMargin: 0.15,          // m
  blinkerCooldown: 5.0,     // s
  attentionWindow: 30,      // s
  attentionBins: 9,
  attentionThreshold: 0.15,
};

/** Nearest point on a polyline: returns cross-track error, path heading and curvature. */
export function pathSample(points, x, y) {
  if (points.length < 2) throw new Error("pathSample: need at least two points");
  let best = { d2: Infinity, i: 0, t: 0 };
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1e-9;
    let t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + t * dx, py = a.y + t * dy;
    const d2 = (x - px) ** 2 + (y - py) ** 2;
    if (d2 < best.d2) best = { d2, i, t, px, py };
  }
  const a = points[best.i], b = points[best.i + 1];
  const heading = Math.atan2(b.y - a.y, b.x - a.x);
  const px = best.px ?? a.x, py = best.py ?? a.y;
  // signed cross-track, positive when the vehicle sits to the RIGHT of the path — the sign that
  // makes the Stanley correction steer left. (docs/09-control.md §1)
  const crossTrack = (x - px) * Math.sin(heading) - (y - py) * Math.cos(heading);

  // At the first segment p0 and p1 collapse onto the same point, which makes the Menger curvature
  // zero for a road that is actually turning. Take the first three distinct points instead.
  const i1 = best.i;
  const p0 = points[Math.max(0, i1 - 1)];
  const p1 = points[i1];
  const p2 = points[Math.min(points.length - 1, i1 + 2)];
  const same = p0.x === p1.x && p0.y === p1.y;
  const use0 = same ? points[0] : p0;
  const use1 = same ? points[1] : p1;
  const use2 = same ? points[Math.min(points.length - 1, 2)] : p2;
  const kappa = curvature(use0, use1, use2);

  return { crossTrack, heading, curvature: kappa, s: best.i + best.t, point: { x: px, y: py } };
}

/** Menger curvature of three points, signed by the turn direction. */
export function curvature(p0, p1, p2) {
  const a = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const b = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const c = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  if (a < 1e-6 || b < 1e-6 || c < 1e-6) return 0;
  const area2 = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
  return (2 * area2) / (a * b * c);
}

/** Stanley law with Ackermann feed-forward. Returns a wheel angle in radians. */
export function stanley(pose, path, params = DEFAULT_PARAMS) {
  const s = pathSample(path, pose.x, pose.y);
  const headingError = wrap(s.heading - pose.yaw);
  const deltaStanley = headingError + Math.atan((params.stanleyK * s.crossTrack) / (Math.abs(pose.v) + params.stanleyVeps));
  const deltaFf = Math.atan(params.wheelbase * s.curvature);
  // A kinematic bicycle has no tyres; without this clamp a 7 m error at 15 m/s commands 20° of
  // wheel angle and spins the model. The clamp is the friction circle written as a steering limit:
  // |v²·tan δ / L| ≤ a_lat_max.
  const aLatCap = Math.atan((params.aLatMax * params.wheelbase) / Math.max(pose.v * pose.v, 1e-3));
  const delta = deltaStanley + deltaFf;
  const cap = Math.min(params.maxSteerRad, Math.abs(aLatCap));
  const limited = Math.max(-cap, Math.min(cap, delta));
  return {
    delta: limited,
    saturated: limited !== delta,
    crossTrack: s.crossTrack,
    headingError,
    curvature: s.curvature,
    deltaFf,
  };
}

/**
 * Longitudinal PID with headway feed-forward. The integrator freezes on override, saturation or
 * hot brakes, and the acceleration is clamped before the jerk limit is applied.
 */
export function longitudinal(state, target, params = DEFAULT_PARAMS, dt = 0.02) {
  const { v, vDes, aPrev = 0, integral = 0, override = false, brakeTempC = 0, saturatedFor = 0 } = state;
  const useHeadway = target?.leadSpeed != null && target?.range != null;
  const aFf = useHeadway
    ? (target.leadSpeed + (target.range - params.standstillGap) / params.headwayTime - v) / params.headwayTime
    : 0;

  const eV = vDes - v;
  const freeze = override || brakeTempC > 400 || saturatedFor > 0.5;
  const integralNext = freeze ? integral : integral + eV * dt;
  const derivative = (eV - (state.lastEv ?? eV)) / dt;

  const aRaw = aFf + params.kp * eV + params.ki * integralNext + params.kd * derivative;
  const aCmd = Math.max(params.accelMin, Math.min(params.accelMax, aRaw));

  const jerkLimited = Math.max(aPrev - params.jerkMax * dt, Math.min(aPrev + params.jerkMax * dt, aCmd));
  // Saturated means a limit actually changed the command: the clamp or the jerk limit.
  const saturated = aCmd !== aRaw || aCmd !== jerkLimited;

  return {
    aCmd: jerkLimited,
    integral: integralNext,
    lastEv: eV,
    saturated,
    freeze,
    feedforward: aFf,
  };
}

/**
 * Forward-collision warning and automatic emergency braking.
 * Returns state 'clear' | 'warn' | 'brake', the TTC and the required distance.
 */
export function aeb(range, vEgo, vLead, params = DEFAULT_PARAMS) {
  const vRel = Math.max(vEgo - vLead, 0);
  const ttc = vRel > 0.1 ? range / vRel : Infinity;
  // The ego has to stop from its own speed, minus what the lead travels while the driver reacts.
  // Using the closing speed alone under-estimates the distance badly at high ego speed.
  const dReq = params.standstillGap + vEgo * params.reactionTime + (vEgo * vEgo) / (2 * params.aBrakeRef) - vLead * params.reactionTime;
  if (ttc < params.ttcBrake || range < dReq) {
    // Stop *at* the gap: the deceleration that retires the ego's own kinetic energy in the room
    // that is left. Scaling by closing speed instead lets a fast ego brake gently into a crash.
    const room = Math.max(range - params.standstillGap, 0.1);
    const aCmd = -Math.min(params.aBrakeRef, (vEgo * vEgo) / (2 * room));
    return { state: "brake", ttc, dReq, aCmd };
  }
  if (ttc < params.ttcWarn || range < dReq + 8) return { state: "warn", ttc, dReq, aCmd: 0 };
  return { state: "clear", ttc, dReq, aCmd: 0 };
}

/** Lane-departure warning: a threshold function, not a model. */
export function ldw(yLateral, laneHalfWidth, v, blinkerAge, params = DEFAULT_PARAMS) {
  if (v <= params.ldwMinSpeed) return false;
  if (blinkerAge < params.blinkerCooldown) return false;
  return Math.abs(yLateral) > laneHalfWidth - params.ldwMargin;
}

/** Normalised steering entropy over a window of wheel angles (drowsiness proxy). */
export function steeringEntropy(angles, params = DEFAULT_PARAMS) {
  if (angles.length < 3) return 1;
  const bins = new Array(params.attentionBins).fill(0);
  for (let i = 1; i < angles.length; i++) {
    const d = angles[i] - angles[i - 1];
    const k = Math.min(params.attentionBins - 1, Math.max(0, Math.round(((d + 0.1) / 0.2) * (params.attentionBins - 1))));
    bins[k] += 1;
  }
  const total = bins.reduce((a, b) => a + b, 0) || 1;
  let H = 0;
  for (const c of bins) {
    if (c === 0) continue;
    const p = c / total;
    H -= p * Math.log(p);
  }
  return H / Math.log(params.attentionBins);
}

/**
 * Covariance-scheduled pursuit.
 *
 * The controller takes its own authority from the estimator's confidence: when the lane estimate is
 * noisy the look-ahead grows and the applied steering shrinks, so a bad frame is a smaller command
 * rather than a wrong one. A fixed-gain controller cannot do this — it has no quantity to schedule on.
 *
 * @param {number} e        cross-track error (m), positive = car to the right of the path
 * @param {number} v        speed (m/s)
 * @param {number} sigmaLat lateral estimate σ (m)
 * @param {number} sigmaPsi heading estimate σ (rad)
 */
export function lanePursuit(e, v, sigmaLat, sigmaPsi, params = DEFAULT_PARAMS) {
  const refLat = params.laneRefLat ?? 0.3;
  const refPsi = params.laneRefPsi ?? (2 * Math.PI) / 180;
  const rms = Math.hypot(sigmaLat / refLat, sigmaPsi / refPsi) / Math.SQRT2;
  // Cap the authority below 1: full-authority pursuit oscillates against a 0.15 s actuator in this
  // plant, and a controller that is stable only on a perfect estimate is not a controller.
  const authority = Math.min(params.laneCap ?? 0.7, 1 / (1 + rms * rms));
  const ld = Math.max(12, 2.0 * v) * (1 + rms);
  const alpha = Math.atan2(e, ld);
  const kappa = (2 * Math.sin(alpha)) / ld;
  const deltaFull = Math.atan(params.wheelbase * kappa);
  const delta = Math.max(-params.maxSteerRad, Math.min(params.maxSteerRad, deltaFull * authority));
  return { delta, authority, ld, rms };
}

/** Kinematic bicycle step for the simulator (not part of the shipped controller). */
export function bicycleStep(state, delta, a, dt, params = DEFAULT_PARAMS) {
  const { x, y, yaw, v } = state;
  const vNext = Math.max(0, v + a * dt);
  const yawNext = wrap(yaw + (vNext / params.wheelbase) * Math.tan(delta) * dt);
  return {
    x: x + vNext * Math.cos(yawNext) * dt,
    y: y + vNext * Math.sin(yawNext) * dt,
    yaw: yawNext,
    v: vNext,
  };
}
