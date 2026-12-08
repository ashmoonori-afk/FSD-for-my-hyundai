# legacy-reality-view

A design for putting a Tesla-Reality-View-style **generated drone view** — and, in the second tier, a
**driver assistant** — into a legacy car. Two tiers, one boundary: T0 adds compute only and cannot
move the car; T1 adds cameras, lidar, GNSS/IMU, wheel odometry and steering/brake interfaces, and is a
closed-course research bench, not a product.

The work starts from what Tesla shipped in FSD v15 in November 2026 and asks the two questions that
matter if you are not Tesla: *what is actually disclosed*, and *what breaks when you try to do it on
a car that was never wired for it*. The design itself is ours: every number is arithmetic on a config
(`tools/budget.mjs`), every algorithm comes from a permissively-licensed open-source repository
(`research/open-source.md`), and the one book named for this project is background, never evidence.

## Docs

| read this | for |
|---|---|
| [00 — scope](docs/00-scope.md) | what compute-only means, and the three assumptions |
| [01 — research](docs/01-research.md) | what Tesla disclosed, and how we size it ourselves |
| [02 — limits](docs/02-limits.md) | 17 limits, their causes, and the three mitigations that carry the design |
| [03 — architecture](docs/03-architecture.md) | blocks, interfaces, latency and compute budgets |
| [04 — BOM](docs/04-bom.md) | what to buy and how to verify it before it goes in the car |
| [05 — software](docs/05-software-pipeline.md) | processes, time base, the data bootstrap loop, evaluation |
| [06 — safety and law](docs/06-safety-legal.md) | hazards, controls, Korean road law, privacy |
| [07 — roadmap](docs/07-roadmap-and-experiments.md) | ten experiments and five ways the design dies |
| [08 — fusion](docs/08-fusion.md) | the EKF, its measurement set, and what it actually buys |
| [09 — control](docs/09-control.md) | Stanley, longitudinal PID, AEB/FCW/LDW equations, head-unit UI |
| [10 — actuation safety](docs/10-actuation-safety.md) | the safety case for a retrofit that can steer |
| [11 — connectivity](docs/11-connectivity.md) | on-board vs cloud control, and the 2K compute projection |
| [12 — FSD readiness](docs/12-fsd-readiness.md) | is this a base for a real FSD? a verdict and the gap list |
| [13 — sensor limits](docs/13-sensor-limits.md) | the 1.5° heading budget, the lane filter, and E6's covariance-scheduled control |
| [paper](paper/lrv.md) | the whole system as a working paper |
| [claims](research/claims.md) | every claim with a status and a source id |
| [sources](research/sources.md) | S1-S15 with snapshots |

![Architecture](diagrams/architecture.svg)

## What is in here

The figures below are reproduced from `evidence/budget-*.txt`; every other number in this repository carries a source id.

- **Research** (`docs/01-research.md`, `research/`): the disclosed pipeline — a shared UVE feature
  trunk, a ~3B action head, a forked ~1B conditional MeanFlow display generator, 18 Hz features,
  8-frame chunks at 36 fps, half a TRIP engine — with every claim tagged `public`, `inferred` or
  `unverified`, and a snapshot of every source.
- **Limits** (`docs/02-limits.md`): 17 named limits with cause, evidence, mitigation and confidence.
  One of them is `blocked`: actuation is not available to a compute-only retrofit.
- **Architecture** (`docs/03-architecture.md`): capture, time base, encoder, hybrid renderer,
  compositor, display, power, thermal, read-only CAN, supervisor and a five-step degradation ladder.
- **Budget** (`tools/budget.mjs`): a transparent roofline model with one measured anchor. It prints
  its assumptions and a per-hardware PASS/FAIL, and it is what the architecture's numbers come from.
- **BOM, pipeline, safety, experiments** (`docs/04`-`07`).

## Quick start

```bash
node tools/sim.mjs                                           # estimator, tracking, AEB scenarios
node tools/test.mjs                                          # 15 assertions; a red line names the failure
node tools/budget.mjs --config configs/legacy-base.json     # base car, AGX Orin class
node tools/budget.mjs --config configs/legacy-thor.json     # 4 cameras, Thor class
node tools/budget.mjs --config configs/panel-native.json    # the naive 1080p design
node tools/budget.mjs --config configs/analysis-2k-coarse.json  # 2K analysis at patch 32
node tools/budget.mjs --config configs/bad.json             # must fail with a named error
node tools/verify.mjs                                       # citation gate
node tools/linkcheck.mjs .                                  # relative link gate
```

No dependencies. Node 22 or newer. The simulator is deterministic, so the printed numbers reproduce.

## The short version of the result

Source: `evidence/budget-legacy-base.txt`, `evidence/budget-legacy-thor.txt`, `evidence/budget-panel-native.txt`.

| generated layer | module | chunk | pipeline | verdict |
|---|---|---|---|---|
| 512×288 @ 24 fps | AGX Orin 64 GB | 31 ms | 114 ms | fits |
| 512×288 @ 24 fps | Orin NX 16 GB | 85 ms | 192 ms | fits |
| 640×360 @ 30 fps | AGX Orin 64 GB | 26 ms | 101 ms | fits |
| 1920×1080 @ 30 fps | AGX Orin 64 GB | 2208 ms | 2348 ms | misses by 70× |

The pixel wall is the whole story: cost tracks output pixels × frames, and attention tracks the square
of the token count. At 1080p the same model needs 81 TFLOP of attention per chunk — 70× the budget —
which is why the design generates a small dynamic layer and composites it over a baked 3DGS static
layer instead of asking a 60 W module to paint 1080p thirty times a second.

## What this is not

Read this list before anything else in the repository:

1. **Not a Tesla reproduction.** "STF" is not a Tesla term; it is the request's shorthand for the
   shared feature trunk. Tesla's model weights, UVE, teacher world model and data are not public and
   are not approximated here as if they were.
2. **Not a driving feature.** There is no write path to steering, braking or throttle. The display
   cannot make the car do anything, and the design says so in every document.
3. **Not a complete camera rig.** A legacy car does not have eight synchronised, calibrated cameras.
   This design works from one to four existing feeds and states the cost (limits L1-L5).
4. **Not legal for the driver to watch while driving.** Korean road law restricts video visible to
   the driver, and this retrofit has no type approval. Passenger or parked use only, until a lawyer
   says otherwise (`docs/06-safety-legal.md`).
5. **Not a benchmark.** Every budget number is arithmetic on a config with an assumed MFU, printed
   with a ±2× band. The first experiment (E1 in `docs/07-roadmap-and-experiments.md`) exists to
   replace the assumption with a measurement on the real module.
6. **Not finished.** This is the design, the budget, an estimator and a controller — not a working
   renderer and not a tested vehicle. The roadmap names what would falsify it.
7. **T1 does not make the car autonomous.** It is a bench and closed-course system: the steering and
   brake path exists, the safety case for a public road does not.

## Layout

```
docs/            00 scope      01 research   02 limits     03 architecture   04 BOM
                 05 software   06 safety     07 roadmap    08 fusion         09 control
                 10 actuation  11 connectivity  12 FSD readiness  13 sensor limits
paper/           lrv.md — the system as a working paper
research/        claims.md, sources.md (S1-S15), standards.md (R1-R9),
                 open-source.md (O1-O17), driving-assistant.md, snapshots/
configs/         legacy-base.json, legacy-thor.json, panel-native.json,
                 generation-2k.json, analysis-2k.json, analysis-2k-coarse.json, bad.json
tools/           budget.mjs, ekf.mjs, control.mjs, lanemodel.mjs, sim.mjs, test.mjs,
                 check.mjs, verify.mjs, linkcheck.mjs, limits-check.cjs
evidence/        captured output of every command quoted in docs/, plus kr-cam/
diagrams/        architecture and latency SVGs
```
## License

MIT. The sources in `research/snapshots/` remain the property of their authors; they are stored
for review, not redistribution.
