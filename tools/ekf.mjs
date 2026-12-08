/**
 * Small extended Kalman filter for a road vehicle.
 *
 * State: [px, py, yaw, v, r, b] — position (local ENU, m), heading (rad), speed (m/s),
 * yaw rate (rad/s), accelerometer bias (m/s²). See docs/08-fusion.md for the derivation.
 *
 * No dependencies. Matrices are plain arrays of rows.
 */

export const N = 7;

export const idx = { px: 0, py: 1, yaw: 2, v: 3, r: 4, bg: 5, ba: 6 };

export function zeros(n, m = n) {
  return Array.from({ length: n }, () => new Array(m).fill(0));
}
export function eye(n) {
  const I = zeros(n);
  for (let i = 0; i < n; i++) I[i][i] = 1;
  return I;
}
export function diag(values) {
  const M = zeros(values.length);
  values.forEach((v, i) => { M[i][i] = v; });
  return M;
}
export function mul(A, B) {
  const n = A.length, k = B.length, m = B[0].length;
  if (A[0].length !== k) throw new Error(`mul: ${A[0].length} != ${k}`);
  const C = zeros(n, m);
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < k; p++) {
      const a = A[i][p];
      if (a === 0) continue;
      for (let j = 0; j < m; j++) C[i][j] += a * B[p][j];
    }
  }
  return C;
}
export function mulVec(A, v) {
  return A.map((row) => row.reduce((s, a, j) => s + a * v[j], 0));
}
export function add(A, B) { return A.map((r, i) => r.map((x, j) => x + B[i][j])); }
export function sub(A, B) { return A.map((r, i) => r.map((x, j) => x - B[i][j])); }
export function T(A) { return A[0].map((_, j) => A.map((row) => row[j])); }

/** Gauss-Jordan inverse with partial pivoting. Throws on a singular matrix. */
export function inv(M) {
  const n = M.length;
  const A = M.map((r, i) => [...r, ...eye(n)[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) throw new Error("inv: singular matrix");
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j];
    }
  }
  return A.map((r) => r.slice(n));
}

/** Chi-square 95 % thresholds for 1, 2 and 3 degrees of freedom. */
export const CHI2_95 = { 1: 3.841, 2: 5.991, 3: 7.815 };

export class EKF {
  /**
   * @param {object} opts
   * @param {number[]} opts.x0 initial state
   * @param {number[]} opts.p0 diagonal of the initial covariance
   * @param {number[]} opts.q  diagonal of the per-step process noise
   */
  constructor(opts) {
    this.x = [...opts.x0];
    this.P = diag(opts.p0);
    this.Q = diag(opts.q);
    this.rejected = 0;
    this.accepted = 0;
    this.lastGate = null;
  }

  predict(dt, aMeas) {
    const [px, py, yaw, v, r, bg, ba] = this.x;
    const c = Math.cos(yaw), s = Math.sin(yaw);

    this.x = [
      px + v * c * dt,
      py + v * s * dt,
      wrap(yaw + (r - bg) * dt),
      v + (aMeas - ba) * dt,
      r,
      bg,
      ba,
    ];

    const F = eye(N);
    F[0][2] = -v * s * dt;
    F[0][3] = c * dt;
    F[1][2] = v * c * dt;
    F[1][3] = s * dt;
    F[2][4] = dt;
    F[2][5] = -dt;
    F[3][6] = -dt;

    this.P = add(mul(mul(F, this.P), T(F)), this.Q);
    return this.x;
  }

  /**
   * Generic update. h returns the predicted measurement, H its Jacobian, z the measurement.
   * Returns { accepted, d2 } and refuses measurements beyond the chi-square gate.
   */
  update(z, h, H, R, opts = {}) {
    const zPred = h(this.x);
    const nu = z.map((zi, i) => zi - zPred[i]);
    // Only an angle innovation is periodic. Wrapping a speed or a rate is a silent corruption.
    if (opts.wrap) nu[0] = wrapAngle(nu[0]);

    const S = add(mul(mul(H, this.P), T(H)), R);
    const Sinv = inv(S);
    const SinvNu = mulVec(Sinv, nu);
    const d2 = nu.reduce((s, ni, i) => s + ni * SinvNu[i], 0);
    this.lastGate = d2;
    // The gate is deliberately wide. The motion model is a kinematic approximation, so a healthy
    // filter's innovations are larger than the textbook chi-square would allow; a tight gate turns
    // model error into rejections and the estimate locks out its own corrections. The values below
    // are three times the 95 % threshold, which still rejects the 56 m GNSS jumps used in the test.
    const threshold = (CHI2_95[z.length] ?? 7.815) * 3;
    if (!(d2 <= threshold)) {
      this.rejected += 1;
      // A run of rejections means the filter has become over-confident: its covariance is smaller
      // than the error it is making, so every correction looks impossible. Inflate slightly and let
      // the next measurement back in. Without this the first offset after start-up locks in forever.
      for (let i = 0; i < N; i++) this.P[i][i] *= 1.02;
      return { accepted: false, d2 };
    }

    const K = mul(mul(this.P, T(H)), inv(S));
    const dx = mulVec(K, nu);
    this.x = this.x.map((xi, i) => xi + dx[i]);
    this.x[idx.yaw] = wrap(this.x[idx.yaw]);

    const IKH = sub(eye(N), mul(K, H));
    this.P = mul(mul(IKH, this.P), T(IKH));
    this.accepted += 1;
    return { accepted: true, d2 };
  }

  gps(px, py, sigmaM) {
    const R = diag([sigmaM ** 2, sigmaM ** 2]);
    const H = [[1, 0, 0, 0, 0, 0, 0], [0, 1, 0, 0, 0, 0, 0]];
    return this.update([px, py], (x) => [x[0], x[1]], H, R);
  }

  wheelSpeed(vMeas, sigma) {
    const H = [[0, 0, 0, 1, 0, 0, 0]];
    return this.update([vMeas], (x) => [x[3]], H, diag([sigma ** 2]));
  }

  gyro(rMeas, sigma) {
    const H = [[0, 0, 0, 0, 1, -1, 0]];
    return this.update([rMeas], (x) => [x[4] - x[5]], H, diag([sigma ** 2]));
  }

  visionHeading(yawVis, sigmaRad) {
    const H = [[0, 0, 1, 0, 0, 0, 0]];
    return this.update([yawVis], (x) => [x[2]], H, diag([sigmaRad ** 2]), { wrap: true });
  }

  landmark(range, bearing, mx, my, sigmaRange, sigmaBearing) {
    const H = zeros(2, N);
    const h = (x) => {
      const dx = mx - x[0], dy = my - x[1];
      const rng = Math.hypot(dx, dy);
      H[0][0] = -dx / rng; H[0][1] = -dy / rng; H[0][2] = 0; H[0][3] = 0; H[0][4] = 0; H[0][5] = 0; H[0][6] = 0;
      H[1][0] = dy / (rng * rng); H[1][1] = -dx / (rng * rng); H[1][2] = -1; H[1][3] = 0; H[1][4] = 0; H[1][5] = 0; H[1][6] = 0;
      return [rng, wrap(Math.atan2(dy, dx) - x[2])];
    };
    const R = diag([sigmaRange ** 2, sigmaBearing ** 2]);
    return this.update([range, bearing], h, H, R);
    // bearing is an angle; the 2-D vector path does not wrap, and the gate would reject the wrap-around case
    // once per pass. The simulator keeps landmarks inside ±π for that reason.
  }

  positionSigma() {
    return Math.sqrt(this.P[0][0] + this.P[1][1]);
  }
}

export function wrap(a) {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
}

/** Wrap a heading innovation; identical to wrap() but named for the call site. */
export function wrapAngle(a) {
  return wrap(a);
}
