# A compute-and-sensor retrofit for a legacy car: generated display, fused localisation, and a driver assistant

*Working paper, v0.2 — 2026-12-08. Everything numeric in this paper is either arithmetic on a config
(`tools/budget.mjs`), a closed-form control law evaluated in `tools/sim.mjs`, or an open-source
component cited by pin. No figure is taken from a secondary write-up.*

## Abstract (our result; numbers from evidence/sim.mjs)

Modern driver displays have moved from drawing what perception outputs to generating pixels from a
learned feature trunk. We ask what it takes to put such a display — and, above it, a driver assistant —
into a car that was never wired for either. The retrofit adds compute, cameras, GNSS/IMU, wheel
odometry, lidar, a display and (for the assistant tier) steering and brake interfaces; it keeps the
car's mechanicals. We contribute: (1) a two-tier scope that separates a display-only retrofit from an
assistant retrofit and states which one can be made safe; (2) a first-principles cost model for the
generative display, which shows that cost scales with output pixels and with the square of latent
token count, making 1080p generation infeasible on a 60 W module; (3) a hybrid renderer that bakes the
static world and generates only the dynamic layer; (4) an extended Kalman filter over a kinematic
bicycle fusing GNSS, wheel speed, a gyro, vision heading and lidar landmarks, with an honest result —
at 1 Hz GNSS the filter does not beat the position sensor, but it produces the 50 Hz state, outlier
rejection and covariance the assistant requires; and (5) a controller set — Stanley with tyre-limited
feed-forward, longitudinal PID, and an AEB law that retires the ego's kinetic energy — validated in
simulation. We state the result we did not get and why, and we refuse the claim a retrofit cannot
support: public-road autonomy.

## 1. Introduction

Two things are true at once. The display in a modern car is now an inference result, and a car
without that stack is cheap and numerous. The interesting engineering question is not "can we copy
the display" but "what is the smallest system that is honest about what it can see and do".

The paper is organised around three claims, each with its own evidence:

- **Contribution 1 — the display is a cost problem, not a model problem.** A 48M-parameter conditional generator
  fits a 60 W module at 512×288; the same model at 1080p needs ~70× the compute.
- **Contribution 2 — the assistant needs a filter, but the filter's value is not position accuracy.** It is rate,
  outlier rejection and covariance.
- **Contribution 3 — actuation is the line that cannot be crossed by a retrofit.** The architecture makes that
  line structural, not a policy.

## 2. Background and related work

**Tesla's Reality View** (FSD v15, Nov 2026) is disclosed in public statements only: a shared vision
encoder at 18 Hz feeding a ~3B driving head and a forked ~1B conditional mean-flow display model that
emits 8-frame chunks at 36 fps within half of one accelerator [S1][S2][S3]. We use these statements as
*context* — what the target looks like — and as nothing else.

**MeanFlow** [S6] learns the average velocity over an interval, allowing one- to two-step sampling;
this is the reason a small model can render at video rates. We take the objective, not any weights.

**openpilot** [O9] is the closest open architecture: a Kalman filter over a single-track model with
GNSS, gyro, wheel speed, camera odometry and lane points; curvature-to-steering-angle control with a
PID and torque feed-forward; a longitudinal state machine; a threshold lane-departure warning; and a
separate safety microcontroller [O12]. We adopt the shape and cite the specific parameters we reuse
(31 mph, 5 s blinker cooldown, 1.08 m lane threshold).

**3D Gaussian splatting** [O6] renders a reconstructed scene cheaply; **TAESD** [O5] decodes latents
cheaply; **DINOv2** [O3] provides frozen features. These are the components of the hybrid renderer.

**OpenRocket** [O10] is a model-rocketry simulator. It is relevant only in method: a separated model /
integrator / result structure, and the discipline of validating an integrator against a known
trajectory. It is GPL-3.0, so no code is taken.

## 3. System (design decision)

Two tiers, one boundary.

```
T0  display only            T1  assistant
cameras (existing)          + forward + surround cameras, lidar
compute box                 + GNSS/IMU, wheel odometry tap
panel                       + steering / brake interface, alarms
no actuator path            hardware safety gate
```

The T0 build is the one in `docs/03`. The T1 build adds the estimator (`§4`), the controllers
(`§5`) and the safety gate (`§5.4`). The boundary is a hardware property: T0 has no write path to the
car's network at all.

### 3.1 The display cost model

For a chunk of `T = (W/16)(H/16)·F` latent tokens, an `L`-layer transformer of width `d` and `P`
parameters:

```
F_work = 2·P·T·NFE + 4·L·d·T²
B      = 2·P·NFE + 2·T·d·2
t      = max( F_work / (MFU·peak),  B / (0.6·bandwidth) )
```

with MFU an assumption we print and sweep. At 48M parameters, 512×288, 8 frames, NFE 2, MFU 0.15:
1.77 TFLOP per chunk, 31 ms on AGX Orin. At 1920×1080 the same model needs 12.5 TFLOP of linear work
and **81 TFLOP of attention**; every embedded candidate and even a 575 W desktop card fail.

### 3.2 Hybrid rendering

The static world is baked (3DGS, [O6]) at panel resolution; the generator renders a 512×288 dynamic
layer that is composited over it; the intent overlay is drawn analytically with the same camera pose.
This is what makes a large, stable picture affordable, and it anchors the generator so its failure
modes do not repaint the street.

## 4. Localisation (evidence/sim.mjs)

### 4.1 Model

State `x = [px, py, yaw, v, r, b_g, b_a]`. Motion is a kinematic bicycle with gyro and accelerometer
biases; measurements are GNSS position, wheel speed, gyro, vision heading (lane-based) and lidar
landmarks in range/bearing. The EKF uses analytic Jacobians and a χ² innovation gate; a rejected
update inflates the covariance slightly so a period of model error cannot lock the filter out of its
own corrections.

### 4.2 Result

490 m road with a 90° bend, 15 m/s, 1 Hz GNSS at 1.5 m σ, 50 Hz wheel, 50 Hz gyro with 0.02 rad/s
bias, 16 Hz vision heading at 3°:

| configuration | position RMSE |
|---|---|
| raw GNSS | 2.19 m |
| fused, raw sensors | 2.52 m |
| fused, calibrated IMU and 1.5° heading | 1.94 m |
| fused, three 56 m GNSS jumps | 1.14 m on the clean stretch; all jumps gated |

The filter does not beat the position sensor, and we say so. The binding error is heading; 1.5° at
15 m/s is 0.4 m/s of lateral drift, which averaging GPS cannot recover. What the filter provides is
the 50 Hz state, the outlier gate, and the covariance that the safety logic reads.

## 5. Control (evidence/sim.mjs)

### 5.1 Lateral

```
δ = ψ_e + atan(k·e/(v+ε)) + atan(L·κ),   |v²·tan δ / L| ≤ a_lat_max
```

with `k = 0.8`. The tyre clamp is essential in a kinematic plant: without it a 7 m error at 15 m/s
commands a 7 m radius and the model spins. With it, a 2 m initial offset converges to **3.3 cm** of
cross-track within 5 s, holding **1.2 cm**, with the steering on its limit for 0.9 % of steps.

### 5.2 Longitudinal

PID on speed error plus a headway feed-forward, clamped to `[−4, +2] m/s²` and `3 m/s³`, integrator
frozen on override, long saturation or hot brakes.

### 5.3 Emergency braking

```
d_req = d0 + v·t_react + v²/(2a) − v_lead·t_react
BRAKE if d < d_req or TTC < 1.6 s
a_cmd = −min(a, v²/(2·max(d−d0, 0.1)))
```

Two formulations failed before this one: using closing speed for the stopping distance braked too
late and hit the lead; scaling the request by closing speed produced a gentle request that never
escalated. The published form brakes at **0.18 s** and stops with a **1.4 m** gap.

### 5.4 The safety gate

Steering and brake commands leave through a microcontroller that enforces per-car limits and a
watchdog, in the pattern of [O12]. The application cannot bypass it, and the estimator can inhibit
the controller before it asks (`trace(P_pos) > (3 m)²`, invented-support fraction, lane disagreement).

## 6. Closing the loop, and what 2K costs (evidence/sim.mjs)

### 6.1 E5 — filter and controller together

Running Stanley on the fused state (10 m/s, 1 m initial offset) converges in every sensor regime we
tested: **0.37 m** final cross-track on the raw set (0.02 rad/s gyro bias, 3° heading), 0.19 m on a
calibrated one. An earlier draft reported 1.77 m at 3° and concluded that the loop was limited by
heading quality. That was wrong, and the cause is instructive: the filter's covariance update was
missing the `K·R·Kᵀ` term, so P shrank faster than the error, the innovation gate rejected the
corrections that would have fixed the heading, and the loop was blamed for the filter's defect.

The corrected lesson is smaller and more useful: **a covariance that lies is worse than a sensor that
is noisy**, because the gate built on it systematically refuses the fix. It is also why every number
in this repository carries the test that can change it — this one did.

### 6.1b E6 — authority scheduled on the estimate

The fix that worked is not a better gain but a controller that knows how good its input is. A
two-state lane filter (heading offset and rate, 3σ gate, confidence weight) cuts a 4.49° raw frame to
**0.75°** and rejects 6.9 % of frames. The controller then takes its authority from that covariance:

```
authority = min(0.7, 1/(1 + rms²)),   rms = hypot(σ_lat/0.3 m, σ_ψ/2°)/√2
L_d       = max(12, 2v)(1 + rms)
```

| regime | fixed gain | scheduled |
|---|---|---|
| daylight, 3° | 6.43 m RMS, 48 % saturated | **0.92 m, 0 %** |
| dusk (measured on CC0 Korean footage), 8° | 5.89 m, 46 % | **0.53 m, 0 %** |

The scheduled controller is *better under heavier noise*, because it trades response for stability.
That property — a controller whose bandwidth is a function of its estimator's covariance — is the
part of this system that is not standard lane-keeping, and it is the one worth taking further.

### 6.2 2K

For analysis, token count decides and resolution only sets it through the patch size:

| analyser | tokens | TFLOP/frame | AGX Orin | Thor |
|---|---|---|---|---|
| 2K, patch 16 | 14,400 | 10.74 | 4 fps | 8 fps |
| 2K, patch 32 | 3,600 | 1.70 | 38 fps | 70 fps |

For generation, 2K is out of reach on every candidate (69 TFLOP per 4-frame chunk, 1-5 fps). The
display therefore stays at 512×288-640×360 and is upscaled.

## 7. Coupling the display to the assistant

Three couplings, and one refusal:

1. the path the controller will follow is the ribbon the compositor draws, from the same pose;
2. alarm state is drawn into the scene, not only sounded;
3. the observed-vs-inferred mask covers the assistant's inputs — a lead vehicle detected only in an
   invented region is a fault, not a target.

The refusal: the generated picture is never an input to the assistant. It is an output. That single
rule is what makes a system with a hallucinating renderer safe to put next to a braking function.

## 8. What we did not get (our result)

- **No gain in position accuracy.** Stated in §4.2. The lever is heading quality, not the filter.
- **No closed loop that beats the calibrated case.** E5 converges with a calibrated heading source and
  stalls at 1.95 m with the raw one; the fix is a sensor, not a gain.
- **No public-road claim.** ISO 26262, actuator characterisation, redundancy and type approval are all
  out of reach for a retrofit; §5.4 and `docs/10` say which faults are covered and which are not.
- **No photorealistic display at panel resolution.** The budget says a 60 W module renders a small
  generated layer; the hybrid renderer is the workaround, not a solution.

## 9. Conclusion (design decision)

A legacy car can carry a generated display and a driver assistant if the design separates what it can
know from what it can do. The display is a cost problem solved by baking and generating less. The
assistant is a filtering problem whose value is rate and robustness, not accuracy. Actuation is the
line a retrofit cannot cross, and making that line a hardware property — rather than a promise in a
README — is the part worth developing.

## References

Sources `[S#]`, standards `[R#]` and open-source pins `[O#]` resolve in `research/sources.md`,
`research/standards.md` and `research/open-source.md`. Code: `tools/budget.mjs`, `tools/ekf.mjs`,
`tools/control.mjs`, `tools/sim.mjs`, `tools/test.mjs`. Evidence: `evidence/`.
