# 12 — Is this a base for a real FSD? A verdict, and the gap list

The question deserves a straight answer before the roadmap pretends otherwise.

**Verdict: no, not as it stands — and not because of the code.** What exists here is a research
platform: a cost model that is arithmetic, a filter that is honest about what it buys, a controller
that works in simulation, a display design that fits a real power budget, and a safety argument that
knows its own limits. An FSD system is those things *plus* a data engine, redundancy, validation at
scale and a safety case that a third party signs. The gap is measurable, and this document measures
it.

## 1. What "FSD-class" means in engineering terms

| capability | FSD-class requirement | this repository | gap |
|---|---|---|---|
| perception | learned, fleet-trained, multi-camera, 3D | open ViT encoder + a 2K analyser budget | a trained perception stack and its labels |
| localisation | cm-decimetre, map-anchored, GNSS-denied capable | EKF at 2 Hz-50 Hz, 0.9 m RMSE at 1 Hz GNSS in one seeded simulation (`evidence/sim.txt`) | map matching, visual-inertial odometry, HD map |
| planning | behaviour over seconds, rule + learned | single-lane path from a polyline | prediction, intersections, unprotected turns |
| control | 100 Hz, actuator-aware, validated | Stanley + PID at 50 Hz | actuator characterisation, system identification |
| redundancy | dual compute, dual power, fail-operational | one box, one IMU | a second channel and a failover policy |
| data engine | millions of clips, auto-labelled, curated | a 10-minute ring buffer and a manual export | the whole pipeline |
| validation | billions of km, disengagement metrics, simulation at scale | 40 s deterministic scenarios | a simulator fleet and a metric definition |
| safety case | ISO 26262 + SOTIF, independent assessment | hazard analysis and structural controls | the process, the evidence, the assessor |
| operations | OTA, fleet health, incident response | none | the entire operational layer |

Five of the nine rows are missing outright; three are partially there; one (control) is validated
only in simulation.

## 2. What is genuinely base-quality

- **The cost model.** It survived every re-derivation and it kills ideas early, which is what a base
  needs. A team that cannot do this arithmetic builds a 1080p renderer and discovers the wall at
  integration.
- **The estimator's honesty.** The filter's value is stated as rate, gating and covariance — not
  accuracy. That is the correct claim, and it is the one a safety argument can use.
- **The tier boundary.** T0 and T1 are separated by a hardware property. Almost every retrofit
  project fails by blurring that line.
- **The test harness.** Fifteen assertions that name their failure, and a deterministic simulator.

## 3. What must be added, in order

Each item is sized by what it unlocks, not by effort.

| # | addition | why it is the gate | unlocks |
|---|---|---|---|
| A1 | **Shadow mode**: run the assistant without actuating, log its command against the driver's | you cannot validate what you never recorded | the dataset that everything else needs |
| A2 | **Auto-labelling from the car's own drives** (3DGS reconstruction → labels) | labels are the cost centre | a trained perception stack |
| A3 | **Second compute channel + watchdog**, sharing sensors | one box is a single point of failure | fail-operational behaviour |
| A4 | **Actuator identification** (steering torque↔angle, brake pressure↔decel, per car) | controller gains are meaningless without it | a controller that generalises to a second car |
| A5 | **HIL rig** replaying fleet logs through the real compute | simulation lies; hardware-in-the-loop lies less | regression testing before every change |
| A6 | **Map-anchored localisation** (tile + lane graph) | GNSS alone cannot place a car in a lane | lane-level planning |
| A7 | **Behaviour planner** (yield, merge, unprotected turn) | the assistant currently follows one path | anything beyond lane keeping |
| A8 | **Safety case skeleton** (item definition, hazard analysis, ASIL assignment, SOTIF argument) | without it, T1 stays off public roads forever | the only path to a legal product |

A1-A3 are the ones that change the *kind* of project: without shadow mode and a second channel, this
is a demo; with them, it is a research programme that could produce evidence.

## 4. What would falsify the "base" claim — design parameters

- If A1 runs for 10,000 km and the assistant's proposed command differs from the driver's by more than
  a lane width once every 50 km, the perception or the estimator is not ready for A3.
- If A4 shows the steering response varies by more than 20 % between two cars of the same model, the
  controller cannot be shared and every car needs its own identification — a different product.
- If A5 cannot reproduce a field failure, the test rig is decorative.

## 5. The honest sentence for a README

> This is a base for building a driver-assistance research platform on a specific car. It is not a
> base for an FSD product: that needs a data engine, redundancy, validation at scale and a safety
> case, and the roadmap names them.
