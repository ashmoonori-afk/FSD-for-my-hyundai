# 13 — Beating the heading limit: sensors, models, and what the numbers say

E5 ended with a specific complaint: with a 3° heading source the closed loop holds a 2 m offset, and
with 1.5° it converges to centimetres. This document turns that complaint into a budget, then ranks
the ways to meet it.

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

| vision heading σ | gyro bias | closed-loop final cross-track |
|---|---|---|
| 3° | 0.02 rad/s | **1.77 m** (fails) |
| 1.5° | 0.005 rad/s | **0.01 m** (converges) |
| 0.5° | 0.002 rad/s | 0.19 m (no better) |
| 0.2° | 0.001 rad/s | 0.22 m (no better) |

`evidence/heading-sweep.txt`

**The requirement is about 1.5°, and nothing better buys anything.** Below that, the residual is GNSS
noise and the controller, not heading. That single number decides which upgrades are worth their cost.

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

**What is not claimed:** closing the loop on this estimate did not stabilise the current controller.
The first attempt oscillated (the filter's lag around an aggressive gain), and the second traded
steady-state error for chatter. That is experiment E6 in `docs/07`, and until it passes, the lane
model is a measured *measurement* improvement, not a working lane-keeping system.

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
| one GNSS receiver dies or is spoofed | second receiver + freshness timeout (`tools/sim.mjs` scene 5) |
| GNSS denied (tunnel, urban canyon) | lidar map matching + wheel/steering kinematics |
| camera blinded (sun, rain, dirt) | the other channels continue; vision heading is dropped, not faked |

`tools/sim.mjs` scene 5 shows the freshness rule working: with GNSS lost at 15 s, the monitor flags
the fault at 18 s (a 2.5 s staleness timeout plus the 0.5 s poll), keeps the second receiver, and
that channel ends 1.6 m from truth while the failed one is 5 m out.

## 5. The upgrade order this produces

1. **Lane model with a temporal fit** — free, targets 1.5°, and E5 already shows 1.5° is enough.
2. **Steering-angle calibration** — free, makes the kinematic heading term usable.
3. **Dual-antenna GNSS** — the only direct heading measurement at retrofit cost.
4. **Lidar map matching** — the GNSS-denied fallback, and the map it needs is the same one the baked
   display layer uses.
5. **A learned perception upgrade (JEPA-class or a modern detector)** — only after 1-4, because it
   moves the same 1.5° number and costs a training programme.
