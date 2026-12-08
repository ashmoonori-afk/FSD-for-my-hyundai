/**
 * Temporal lane model.
 *
 * A single frame's lane fit is noisy: 2-4° of heading error is normal, and a bad fit happens every
 * few dozen frames. Feeding that straight into the estimator is what made E5 stall at ~2 m. This
 * module filters the *lane* measurement over time before it becomes a heading observation.
 *
 * Model: heading relative to the lane is a random walk in rate.
 *   state  [ψ, ψ̇]      heading offset from the lane centre direction, and its rate
 *   predict ψ += ψ̇·dt
 *   update  z = ψ + noise, gated at 3σ, with a soft weight for low-confidence frames
 *
 * The output is ψ with a covariance, which is exactly what `EKF.visionHeading` wants.
 */

export class LaneTracker {
  /**
   * @param {object} opts
   * @param {number} opts.psi0        initial heading offset (rad)
   * @param {number} opts.sigma0      initial standard deviation (rad)
   * @param {number} opts.qPsi        heading process noise per second (rad²/s)
   * @param {number} opts.qRate       rate process noise per second (rad²/s³)
   * @param {number} opts.sigmaMeas   per-frame measurement σ (rad)
   * @param {number} opts.gate        innovation gate in σ (3 is a sane default)
   */
  constructor(opts = {}) {
    this.psi = opts.psi0 ?? 0;
    this.rate = 0;
    this.P = [
      [(opts.sigma0 ?? 0.05) ** 2, 0],
      [0, ((opts.rate0 ?? 0.05)) ** 2],
    ];
    this.qPsi = opts.qPsi ?? (0.02 * Math.PI / 180) ** 2;
    this.qRate = opts.qRate ?? (0.5 * Math.PI / 180) ** 2;
    this.sigmaMeas = opts.sigmaMeas ?? (3 * Math.PI / 180);
    this.gate = opts.gate ?? 3;
    this.rejected = 0;
    this.accepted = 0;
  }

  predict(dt) {
    this.psi += this.rate * dt;
    // F = [[1, dt], [0, 1]]
    const a = this.P[0][0] + dt * (this.P[1][0] + this.P[0][1]) + dt * dt * this.P[1][1];
    const b = this.P[0][1] + dt * this.P[1][1];
    const d = this.P[1][1];
    this.P[0][0] = a + this.qPsi * dt;
    this.P[0][1] = b;
    this.P[1][0] = b;
    this.P[1][1] = d + this.qRate * dt;
    return this.psi;
  }

  /**
   * @param {number} z measurement of the heading offset (rad)
   * @param {number} confidence 0..1; below 0.3 the frame is ignored
   */
  update(z, confidence = 1) {
    if (confidence < 0.3) { this.rejected += 1; return { accepted: false, reason: "low-confidence" }; }
    const r = (this.sigmaMeas / Math.max(confidence, 0.3)) ** 2;
    const S = this.P[0][0] + r;
    const nu = z - this.psi;
    if (Math.abs(nu) > this.gate * Math.sqrt(S)) {
      this.rejected += 1;
      return { accepted: false, reason: "gate", innovation: nu };
    }
    const k0 = this.P[0][0] / S;
    const k1 = this.P[1][0] / S;
    this.psi += k0 * nu;
    this.rate += k1 * nu;
    const p00 = (1 - k0) * this.P[0][0];
    const p01 = (1 - k0) * this.P[0][1];
    const p11 = this.P[1][1] - k1 * this.P[0][1];
    this.P[0][0] = p00;
    this.P[0][1] = p01;
    this.P[1][0] = p01;
    this.P[1][1] = p11;
    this.accepted += 1;
    return { accepted: true, innovation: nu };
  }

  /** Filtered heading and its standard deviation, in radians. */
  get measurement() {
    return { psi: this.psi, sigma: Math.sqrt(Math.max(this.P[0][0], 1e-12)) };
  }
}

/**
 * A synthetic lane detector: takes the true heading offset and returns a noisy per-frame fit with a
 * confidence and the occasional bad frame. Used by the tests and the simulator so the lane model is
 * exercised the way a camera would exercise it.
 */
export function laneFrame(truePsi, rnd, { sigma = (3 * Math.PI) / 180, outlierRate = 0.05 } = {}) {
  const u = Math.max(rnd(), 1e-9), v = Math.max(rnd(), 1e-9);
  const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  const outlier = rnd() < outlierRate;
  const z = truePsi + g * sigma + (outlier ? (rnd() < 0.5 ? -1 : 1) * (12 * Math.PI) / 180 : 0);
  const confidence = outlier ? 0.2 : 0.6 + 0.4 * rnd();
  return { z, confidence };
}
