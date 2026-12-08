/**
 * Small extended Kalman filter for a road vehicle.
 *
 * State: [px, py, yaw, v, r, bg, ba] — position (local ENU, m), heading (rad, counter-clockwise
 * from east), speed (m/s), physical yaw rate (rad/s), gyro bias (rad/s), accelerometer bias (m/s²).
 * The gyro reads r + bg. See docs/08-fusion.md for the derivation.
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

export function wrap(a) {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
}

/** Wrap a heading innovation; kept as a name because the call sites read better with it. */
export function wrapAngle(a) {
  return wrap(a);
}

export class EKF {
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
      wrap(yaw + r * dt),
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
    F[3][6] = -dt;

    this.P = add(mul(mul(F, this.P), T(F)), this.Q);
    return this.x;
  }

  /**
   * Generic update.
   *
   * @param z      measurement vector
   * @param h      h(x) → predicted measurement
   * @param H      Jacobian of h at x
   * @param R      measurement covariance
   * @param opts   { wrapIndices: number[] } — indices of z that are angles. An angle innovation
   *               must be wrapped before it is gated; a range or a rate must not be.
   */
  update(z, h, H, R, opts = {}) {
    const zPred = h(this.x);
    const nu = z.map((zi, i) => zi - zPred[i]);
    const angles = opts.wrapIndices ?? (opts.wrap ? [0] : []);
    for (const i of angles) nu[i] = wrapAngle(nu[i]);

    const S = add(mul(mul(H, this.P), T(H)), R);
    const Sinv = inv(S);
    const SinvNu = mulVec(Sinv, nu);
    const d2 = nu.reduce((s, ni, i) => s + ni * SinvNu[i], 0);
    this.lastGate = d2;

    // Wide gate: the motion model is a kinematic approximation, so healthy innovations exceed the
    // textbook threshold. A tight gate turns model error into rejections and locks the filter out
    // of its own corrections; 56 m GNSS jumps still fail by two orders of magnitude.
    const threshold = (CHI2_95[z.length] ?? 7.815) * 3;
    if (!(d2 <= threshold)) {
      this.rejected += 1;
      for (let i = 0; i < N; i++) this.P[i][i] *= 1.02;
      return { accepted: false, d2 };
    }

    const K = mul(mul(this.P, T(H)), Sinv);
    const dx = mulVec(K, nu);
    this.x = this.x.map((xi, i) => xi + dx[i]);
    this.x[idx.yaw] = wrap(this.x[idx.yaw]);

    // Joseph form: P = (I−KH)P(I−KH)ᵀ + K R Kᵀ. The K R Kᵀ term is what keeps the covariance
    // positive semi-definite over a long run; without it P slowly loses the measurement noise and
    // the filter becomes over-confident on exactly the axes it is being corrected on.
    const IKH = sub(eye(N), mul(K, H));
    const Pn = add(mul(mul(IKH, this.P), T(IKH)), mul(mul(K, R), T(K)));

    // Symmetrise. Floating point drift alone breaks symmetry, and a non-symmetric P quietly breaks
    // the inverse in the next gate.
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const m = 0.5 * (Pn[i][j] + Pn[j][i]);
        Pn[i][j] = m;
        Pn[j][i] = m;
      }
    }
    this.P = Pn;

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
    const H = [[0, 0, 0, 0, 1, 1, 0]];
    return this.update([rMeas], (x) => [x[4] + x[5]], H, diag([sigma ** 2]));
  }

  visionHeading(yawVis, sigmaRad) {
    const H = [[0, 0, 1, 0, 0, 0, 0]];
    return this.update([yawVis], (x) => [x[2]], H, diag([sigmaRad ** 2]), { wrapIndices: [0] });
  }

  landmark(range, bearing, mx, my, sigmaRange, sigmaBearing) {
    // At zero range the bearing is undefined; refuse instead of feeding NaN to the gate.
    if (Math.hypot(mx - this.x[0], my - this.x[1]) < 1e-6) return { accepted: false, d2: NaN };
    const H = zeros(2, N);
    const h = (x) => {
      const dx = mx - x[0], dy = my - x[1];
      const rng = Math.hypot(dx, dy);
      H[0][0] = -dx / rng; H[0][1] = -dy / rng; H[0][2] = 0; H[0][3] = 0; H[0][4] = 0; H[0][5] = 0; H[0][6] = 0;
      H[1][0] = dy / (rng * rng); H[1][1] = -dx / (rng * rng); H[1][2] = -1; H[1][3] = 0; H[1][4] = 0; H[1][5] = 0; H[1][6] = 0;
      return [rng, wrap(Math.atan2(dy, dx) - x[2])];
    };
    const R = diag([sigmaRange ** 2, sigmaBearing ** 2]);
    // Index 1 is an angle: at the ±π seam an unwrapped innovation of ~2π would be gated out even
    // though the landmark is exactly where the car thinks it is.
    return this.update([range, bearing], h, H, R, { wrapIndices: [1] });
  }

  positionSigma() {
    return Math.sqrt(this.P[0][0] + this.P[1][1]);
  }
}
