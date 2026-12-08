# 08 — Sensor fusion: the Kalman filter that refines vision

The display tier could survive a 300 ms lie. The assistant tier cannot: a steering command computed
from a 300 ms-old lateral position is a command to a place the car has left. This document defines the
estimator that everything in `09` and `10` consumes.

It is a small extended Kalman filter, written from the standard equations, with the observation set
that openpilot uses (O9) plus lidar landmarks, which openpilot does not have (design decision).

## 1. State

```
x = [ px, py, yaw, v, r, bg, ba ]ᵀ
```

| symbol | meaning | unit |
|---|---|---|
| px, py | position in a local ENU frame, origin fixed at startup | m |
| yaw | heading, clockwise from east | rad |
| v | longitudinal speed at the rear axle | m/s |
| r | yaw rate | rad/s |
| bg | gyro bias | rad/s |
| ba | accelerometer bias along the body x axis | m/s² |

Seven states. Six would be enough if the IMU were calibrated; it is not, and an unmodelled gyro bias
is indistinguishable from a real yaw rate once it is inside `r`. The seventh state separates them.
Position for the map and the display, heading for lateral control, speed for longitudinal control,
yaw rate to fuse the gyro, one bias per inertial axis because that is what a cheap IMU actually has.

## 2. Motion model (predict) — design parameters

Kinematic bicycle at the rear axle, forward Euler at the filter rate (50 Hz):

```
px'  = px + v·cos(yaw)·dt
py'  = py + v·sin(yaw)·dt
yaw' = yaw + r·dt
v'   = v + (a_meas − b)·dt
r'   = r
b'   = b
```

`a_meas` is the longitudinal acceleration from the IMU, or from a differentiated wheel speed when the
IMU is unavailable.

Jacobian `F = ∂f/∂x`:

```
F = [ 1  0  −v·sin(yaw)·dt  cos(yaw)·dt  0   0   0 ]
    [ 0  1   v·cos(yaw)·dt  sin(yaw)·dt  0   0   0 ]
    [ 0  0        1              0       dt −dt  0 ]
    [ 0  0        0              1       0   0  −dt ]
    [ 0  0        0              0       1   0   0 ]
    [ 0  0        0              0       0   1   0 ]
    [ 0  0        0              0       0   0   1 ]
```

Process noise `Q` is diagonal: position `0.02²`, heading `(0.05°)²`, speed `0.05²`, yaw rate
`(0.2°)²`, bias `0.01²` per step. These are initial values, not truths; they are what makes the filter
trust the model between measurements, and `tools/test.mjs` checks that the choice converges.

## 3. Measurement models (update) — design parameters

| source | z | h(x) | R (initial) | when it is refused |
|---|---|---|---|---|
| GNSS position | `[px, py]` | `[px, py]` | `1.5 m` σ each | speed < 0.5 m/s or fix quality < 2 |
| wheel speed | `v_wheel` | `v` | `0.15 m/s` | any wheel reports slip, or brake pressure > 20 bar |
| gyro | `r_gyro` | `r` | `0.5°/s` | |accel| > 0.5 g (vibration) |
| vision heading | `yaw + δ_vis` | `yaw` | `3°` | lane confidence < 0.5, or two lines disagree > 4° |
| lidar landmark | `[range, bearing]` | `sqrt((mx−px)²+(my−py)²)`, `atan2(...) − yaw` | `0.3 m`, `0.5°` | descriptor match distance > threshold |

Every update is gated: the normalised innovation squared

```
d² = νᵀ · S⁻¹ · ν,      S = H·P·Hᵀ + R
```

is compared with the χ² threshold for the measurement's dimension (5.99 for 2-DoF at 95 %). A
measurement beyond the gate is **rejected and counted**, not clamped. Vision outliers are the reason:
a single bad lane fit that is averaged in will drag the state for ten seconds.

### Lever arm

The motion model is written at the rear axle, but the GNSS antenna and the lidar sit somewhere else.
A rotation of the vehicle moves those sensors by `ω × l_sensor`, so the observation model needs

```
p_sensor = p_rear + R(yaw)·l_sensor
v_sensor = v_rear + R(yaw)·(ω × l_sensor)
```

Without it, every turn injects a heading-correlated position error of `|l|·ω` per second — for a 1 m
lever arm at 0.1 rad/s that is 0.1 m/s, which looks exactly like a scale error in the wheel speed.
`tools/ekf.mjs` currently ignores it; the term is in the model here so the next version has to
decide, not discover.

## 4. Why one filter and not five

The alternative — run each sensor through its own filter and blend the outputs — fails for a specific
reason: cross-covariances. GPS position and vision heading are not independent after a turn, and a
blend that assumes they are will chase its own error. One filter, one covariance, one answer about how
much it trusts itself.

This is also how openpilot does it: a single `CarKalman` with an observation table (`O9`), not a
stack of per-sensor filters.

## 5. What the filter cannot fix — evidence/sim.mjs

- **A biased IMU with no GNSS** (a tunnel): bias and speed become unobservable in the same direction,
  and the covariance grows honestly. The design freezes steering assist when `trace(P_pos) > (3 m)²`
  rather than pretending.
- **Wheel radius change** (wear, pressure, load): the wheel-speed update slowly pulls `v` wrong by up
  to 1.5 %. The fix is a periodic calibration against GNSS on a straight, not a better filter.
- **A camera that is mis-calibrated**: no filter recovers geometry it never had. The vision heading
  measurement is only used when the two lane lines agree.

## 6. What the implementation actually does — evidence/sim.mjs

`tools/ekf.mjs` is the filter above, and `tools/sim.mjs` runs it against a 490 m road with a 90°
bend, 1 Hz GNSS at 1.5 m σ, 50 Hz wheel speed, 50 Hz gyro with a 0.02 rad/s bias, and 16 Hz vision
heading at 3°. `node tools/sim.mjs` prints:

| run | position RMSE |
|---|---|
| raw GNSS | 2.19 m |
| fused, raw IMU (0.02 rad/s bias) and 3° heading | 2.52 m |
| fused, calibrated IMU (0.005 rad/s) and 1.5° heading | 1.94 m |
| fused, three 56 m GNSS jumps injected | 1.14 m on the clean stretch, all jumps gated |

**The honest reading: at 1 Hz GNSS the filter does not beat the position sensor, and it is not
supposed to.** The binding error is heading, not position noise; a 1.5° heading error at 15 m/s is
0.4 m of lateral drift per second, which is larger than what averaging GPS can recover. What the
filter buys is different and still essential:

- a **50 Hz state** where GNSS gives 1 Hz — the controller cannot run on a 1 s-old position;
- **outlier rejection** that a raw sensor has no defence against (three 56 m jumps, all refused);
- **a covariance the safety logic can read** — `03-architecture.md` §6 inhibits assist on
  `trace(P_pos) > (3 m)²`, which only exists because the filter produces P.

`tools/test.mjs` asserts exactly that, and names each failure: RMSE within 1.5× of raw GNSS,
the three jumps gated, the clean stretch under 1.5 m.

### The tuning lesson that cost the most

Two bugs made the first version diverge, and both are worth writing down because they are the two
ways a gated filter dies:

1. **A tight prior plus a gate rejects reality.** The initial covariance must be wide enough that the
   first fix is believable, and the state should be initialised from that fix.
2. **A gate that is too tight locks the filter out of its own corrections.** When the kinematic model
   is an approximation, healthy innovations exceed the textbook χ² threshold; the gate is therefore
   three times the 95 % value, and a rejection inflates P slightly so the next measurement can get in.
   A 56 m outlier still fails by two orders of magnitude.
