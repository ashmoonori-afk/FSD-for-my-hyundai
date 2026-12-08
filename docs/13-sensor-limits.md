# 13 — Beating the heading limit: sensors, models, and what the numbers say

E5 ended with a specific complaint: with a 3° heading source the closed loop holds a 2 m offset, and
with 1.5° it converges to centimetres. Both observations later turned out to be filter defects (§1).
This document turns the complaint into a budget, then ranks the ways to meet it.

## 1. The budget

Cross-track drift from a heading error `θ` over time `T` at speed `v`:

```
Δy ≈ v · θ · T
```

To hold a lane centre within 0.2 m over a 10 s gap between absolute fixes at 15 m/s:

```
θ ≤ 0.2 / (15 · 10) = 1.33e-3 rad = 0.076°
```

No camera-only lane estimate reaches that. It does not have to: the filter does not integrate
heading blindly for 10 s, because vision heading arrives at 16 Hz and GNSS at 1 Hz. What the filter
needs is a heading source whose **noise** is small relative to the drift it is correcting, and the
simulation says where the knee is:

| vision heading σ | gyro bias | final cross-track now | rate + bias, old q_r | Joseph form only | neither fix |
|---|---|---|---|---|---|
| 3° | 0.02 rad/s | **0.33 m** | 0.32 m | 0.37 m | 1.77 m |
| 1.5° | 0.005 rad/s | **0.37 m** | 9.85 m | 0.19 m | 0.01 m |
| 0.5° | 0.002 rad/s | **0.34 m** | 25.65 m | 0.24 m | 0.19 m |
| 0.2° | 0.001 rad/s | **0.33 m** | 16.66 m | 0.24 m | — |

`evidence/heading-sweep.txt` (seed 4, closed loop at 10 m/s). "Now" is the filter with the full
Joseph covariance update, the gyro read as rate plus bias, and the yaw-rate process noise matched to
the plant (`tools/sim.mjs` `Q`); the three right-hand columns are the earlier versions, kept for
comparison.

**None of the earlier conclusions holds.** The first version concluded that a ~1.5° heading source
was mandatory; the second, after the Joseph-form fix, that every regime converges; the third, after
the gyro-sign fix, that a better heading source makes the loop worse because the health guard keeps
assist off. All three rested on filter defects: a covariance missing `K·R·Kᵀ`, a gyro bias with the
wrong sign, and a yaw-rate process noise of `(0.02°)²` per step, 30x below how fast the simulated
car's yaw rate changed in those runs (0.009-0.012 rad/s per step RMS). That last one made the filter book steering
as gyro bias; the heading drifted, the gate then refused the vision heading, and the position sigma
grew past the 1.5 m guard. With all three corrected, every heading source ends within 0.4 m and assist
is off only for the first 3 s while the filter converges.

What survives: heading quality is still the largest single term in cross-track drift.
The guard threshold, the GNSS rate and the behaviour while assist is off remain open decisions; one
seed per row does not settle them.

## 2. Ways to reach 1.5°, ranked by cost per degree (design estimate)

| option | heading accuracy | rate | cost | verdict |
|---|---|---|---|---|
| better lane model (temporal lane fit, two-line sanity, curvature continuity) | **0.75° measured** (raw frame 4.5°) | 16 Hz | software only | **first** — pure algorithm, no hardware |
| dual-antenna GNSS with moving baseline | 0.1-0.3° per metre of baseline | 5-10 Hz | two receivers, one board | **second** — a true heading measurement, fixes the bias outright |
| RTK GNSS (fixed ambiguity) | 0.05-0.1° with a base station | 5-20 Hz | base station or NTRIP service | third: coverage-dependent |
| wheel speed + steering angle kinematics (single-track) | 0.5-2° while moving | 50 Hz | already have the bus | free, but needs steering-angle calibration |
| lidar scan matching against a baked map | 0.2-0.5° | 10 Hz | lidar + map | the GNSS-denied fallback |
| wider-baseline stereo camera | 0.3-0.8° | 30 Hz | second camera + rigid mount | good, but the calibration is the work |
| higher-rate GNSS (10 Hz instead of 1 Hz) | unchanged per fix | 10 Hz | receiver swap | helps the filter, not the heading error |

The two that matter: **a better lane model is free and gets most of the way**, and **dual-antenna GNSS
is the only cheap way to measure heading directly**. Everything else is a fallback for when one of
those is unavailable.

## 2a. The lane model, measured

`tools/lanemodel.mjs` is a two-state filter (heading offset and its rate) over per-frame lane fits,
with a 3σ innovation gate, a confidence weight and a 0.3 s lead term. On a 40 s drive where the truth
follows the road exactly, with 3° of per-frame noise and a 5 % bad-fit rate:

| | heading error |
|---|---|
| raw frame | 4.49° |
| filtered | **0.75°** |
| output σ | 0.93° |
| frames | 621 accepted, 46 rejected (6.9 %) |

`evidence/sim.txt` scene 6. That is the 1.5° threshold from §1 cleared with software alone, which is
why it is ranked first.

### The noise regimes come from a real Korean road

`evidence/kr-cam/` holds one frame of CC0 onboard footage from Wonju (Wikimedia Commons,
`File:2020-04-16 원주시 도로주행.webm`) and the measurements taken from five of its frames. It is dusk,
in traffic, with a lead vehicle — the degraded case, which is the one that decides stability.

| what was measured | value |
|---|---|
| mean luminance | 111-136 of 255 |
| contrast (σ) | 58-71 |
| gradient p95 in the lower-centre band | 14-27 |

A clear midday road gives p95 well above 40 in that band. The clip is therefore used to label the
**degraded regime** (lane σ 0.25 m, heading σ 8°); the daylight regime (0.04 m, 3°) is a design
parameter for the case the clip does not show. That mapping is an assumption, and it is the reason
the two regimes are reported side by side rather than as one number.

### E6: the controller that survives the estimate

The first closed-loop attempts oscillated because a fixed-gain controller has no way to know that its
input got worse. The fix is not a smaller gain — it is a controller whose **authority is a function of
the estimator's own covariance**:

```
rms       = hypot(σ_lat/0.3 m, σ_ψ/2°) / √2
authority = min(0.7, 1 / (1 + rms²))
L_d       = max(12, 2·v) · (1 + rms)
δ         = clamp(atan(L · 2·sin(atan2(e, L_d))/L_d) · authority)
```

When the lane estimate is noisy the look-ahead grows and the applied steering shrinks, so a bad frame
becomes a smaller command instead of a wrong one. Measured over 40 s, cross-track RMS after the
transient (15 s):

| regime | fixed gain | scheduled authority |
|---|---|---|
| daylight (0.04 m / 3°) | 6.43 m, 48 % saturated | **0.92 m, 0 % saturated** |
| dusk (0.25 m / 8°, the Wonju clip) | 5.89 m, 46 % saturated | **0.53 m, 0 % saturated** |

`evidence/sim.txt` scene 7 (seed 21, scored after 15 s of 40 s). These are two complete
configurations, not a covariance ablation: the fixed controller uses a look-ahead of `max(8, 1.2·v)`
and full authority, the scheduled one `max(12, 2·v)·(1 + rms)` and a capped authority, so the gap
cannot be attributed to the schedule alone. A matched-look-ahead, single-variable ablation has not
been run. E6 also reads only the lane tracker's sigma, and its curvature feed-forward comes from the
true path, not from the tracker.

**What is still not claimed:** the residual is 0.5-0.9 m, which is not lane-level for a production
system. It is, however, stable at both noise levels with zero saturation, which is what the previous
two attempts could not achieve.

## 3. Image analysis: what a better model can and cannot do

A learned lane/road model is the obvious upgrade, and it is bounded by the same physics: it estimates
heading from the same pixels. It can remove *bias* (a systematic lane-offset error) and reduce noise
by temporal filtering; it cannot create information the camera did not capture in a curve at night in
rain. In the table above it sits at 0.8-1.5°, which is exactly the knee.

Three model families are worth naming because they are often proposed as a fix for everything.

**Jev / System One models (O17).** TypeSafe's Jev returns *typed, calibrated decisions* rather than
text: structured state in, probabilities out, 70-500 ms end to end, no string generation and therefore
no type error. The vendor's own demo note is the important part — it runs "on structured state as a
data structure with text, not on images (yet…)". For this project that means:

| could it help here | verdict |
|---|---|
| decide "inhibit assist / keep going" from fused features | plausible, and calibrated confidence is exactly what the safety gate wants |
| replace the estimator's heading | no — it consumes state, it does not measure the world |
| sit in a 10 Hz lateral control loop | no — 70-500 ms plus a cloud round trip is the same latency wall as §4 of `11` |
| triage fleet clips, label incidents, score scenarios | yes, and that is where a one-person project needs leverage |

The honest reading: a System One model is a **judgment head for an already-built feature vector**, so
it belongs on the supervisor line (A3) or in the cloud data loop, not in perception and not in
control. Its calibrated uncertainty is the genuinely new part, and it maps directly onto the
`trace(P_pos)` style inhibit rules this project already uses.

- **JEPA-style joint-embedding predictive models** (O14) learn to predict in representation space
  rather than pixels. Their value here is perception robustness and cheap world-model style
  prediction; they do not measure heading better than the sensor that feeds them. Adopting one is a
  perception-project decision, not a fix for `docs/13` §1.
- **VLA / policy models** (O15) map observations to actions. They are a *policy* alternative to
  Stanley, not an estimator; used without a filter they inherit the same heading error and add
  latency.
- **Small on-device VLMs** are useful for scene understanding and driver-facing explanation, at a
  cost that competes directly with the renderer's budget (`docs/03` §4).

The conclusion is uncomfortable but clear: **models improve perception; only a better measurement
improves heading.** That is why the roadmap puts the sensor before the model.

## 4. What this means for A3 and the tiers

A3 (two estimator channels) is worth having only if the two channels fail *differently*. A second
GNSS receiver protects against one receiver dying; it does not protect against a tunnel. The three
failures that matter and the channel that covers each:

| failure | covered by |
|---|---|
| one GNSS receiver dies | second receiver + freshness timeout (`tools/sim.mjs` scene 5 cuts receiver A once; spoofing is not simulated) |
| GNSS denied (tunnel, urban canyon) | lidar map matching + wheel/steering kinematics |
| camera blinded (sun, rain, dirt) | the other channels continue; vision heading is dropped, not faked |

`tools/sim.mjs` scene 5 shows the freshness rule working. With GNSS lost at 15 s, no tick crosses
the disagreement gates (3 m, 0.08 rad) before the loss; the monitor alarms at 18 s, 3 s after it,
when channel A's last fix is stale, and keeps channel B. A ends 0.32 m from truth and B 0.07 m
(`evidence/sim.txt`). After the alarm steering is inhibited and no channel steers, so the scene
shows "one receiver lost, steering inhibited", not fail-operational driving; the longitudinal
controller is not inhibited in any scene, and each channel samples its own wheel, gyro and vision
noise rather than sharing one stream. The earlier result, an alarm 5.5 s *before* the loss that kept channel A, came
from the yaw-rate process-noise defect in §1, not from the monitor.

## 5. The upgrade order this produces

1. **Lane model with a temporal fit** — free and targets 1.5°; §1 shows the loop closing at every
   tested heading quality once the filter is corrected.
2. **Steering-angle calibration** — free, makes the kinematic heading term usable.
3. **Dual-antenna GNSS** — the only direct heading measurement at retrofit cost.
4. **Lidar map matching** — the GNSS-denied fallback, and the map it needs is the same one the baked
   display layer uses.
5. **A learned perception upgrade (JEPA-class or a modern detector)** — only after 1-4, because it
   moves the same 1.5° number and costs a training programme.
