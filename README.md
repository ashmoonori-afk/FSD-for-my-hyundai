# FSD for my Hyundai

The repository was renamed from `legacy-reality-view` on 2026-12-08; the Git history, the paper file
name (`paper/legacy-reality-view.pdf`) and the internal IDs are unchanged, because they are names of
artefacts, not of the remote.

A design study for a generated overhead ("drone view") display in a car that was never built for one,
with a compute-budget calculator and small, deterministic driving simulations to test parts of the idea.

The proposed display (tier **T0**) composites a baked 3D map, a small generated layer for moving
objects, and a drawn overlay; it adds compute only and cannot move the car. A proposed driver
assistant (tier **T1**) adds sensors, steering and brake interfaces and a separate safety gate. Both
are designs. What runs today is:

- `tools/budget.mjs` — a cost model: is a given generator, resolution and module inside the frame
  rate, latency, memory, bandwidth, thermal and 12 V power limits?
- `tools/sim.mjs` — seven text scenarios: a position estimator (EKF), path tracking (Stanley),
  emergency braking (AEB), a closed loop of estimator plus tracking, dual-channel failover, a
  temporal lane filter (`tools/lanemodel.mjs`), and E6, lane pursuit whose authority is scheduled on
  the lane estimate's covariance.
- three document gates (`tools/verify.mjs`, `tools/linkcheck.mjs`, `tools/limits-check.cjs`) and
  `tools/test.mjs`.

## Who it is for

Researchers and engineers who want to compare display-compute assumptions for an embedded module, or
study small reproducible estimation and control simulations. It is **not** software to install in a
car: there are no trained weights, no renderer, no rendered demo, no hardware benchmarks, no vehicle
drivers and no head-unit app.

## Status and limits

- **Nothing has been run on hardware or a vehicle.** The ten experiments E1-E10 in
  [docs/07](docs/07-roadmap-and-experiments.md) are proposed, not a test history.
- **Budget numbers are model results.** Every time is config arithmetic divided by an assumed model
  FLOPs utilisation (MFU 0.15), swept ±2×. There is no measured anchor. A modelled `PASS` is not a
  purchasing recommendation, and a verdict marked "flips in MFU band" is not settled.
- **The safety mechanisms in [docs/10](docs/10-actuation-safety.md) are proposed, not implemented
  or tested**: no gate firmware, no driver-override input, no supervisory state machine, no connected
  sensor.
- **Simulator results are one seeded run each.** In the closed-loop scene every heading source from 3°
  to 0.2° ends within 0.4 m of the path, and the dual-channel monitor alarms 3 s after its GNSS cut
  and keeps the surviving channel ([paper §7](paper/legacy-reality-view.pdf)). An earlier filter, with
  the yaw-rate process noise 30x too small, showed the opposite (the car left the road, the monitor
  alarmed before the cut); the paper keeps that result marked as superseded. The AEB scene avoids contact for 15 s but ends with the car still
  moving, so it does not show a complete stop.
- No public-road or physical safety validation of any kind. Korean road law restricts video the
  driver can see while driving ([docs/06](docs/06-safety-legal.md)).

## Quick start

Requires Node.js 22 or newer. No `npm install`, build step, GPU, model download, credentials or
vehicle connection.

```bash
git clone https://github.com/ashmoonori-afk/FSD-for-my-hyundai.git
cd FSD-for-my-hyundai
node --version                                         # v22 or newer
node tools/sim.mjs                                     # seven text scenarios
node tools/test.mjs                                    # assertions; a FAIL line names what broke
node tools/budget.mjs --config configs/legacy-base.json
node tools/check.mjs                                   # everything below in one command
```

`node tools/sim.mjs --json` and `node tools/budget.mjs --config <file> --json` print the same results as
JSON. The simulator is seeded, so the numbers reproduce exactly; saved output is in
[evidence/](evidence/).

The expected failure is kept out of the happy path:

```bash
node tools/budget.mjs --config configs/bad.json        # exits 2: budget: INVALID_VALUE ...
```

## Reading the output

- **Budget.** Each hardware row prints the generator chunk time, the sustained `fps` (encoder,
  generator and decoder run back to back on one module), the generator-only rate, pipeline latency,
  bandwidth needed at the requested frame rate against usable bandwidth, memory, the thermal
  resistance needed, and the 12 V rail draw against the config's ceiling. A row that says `FAIL` is a
  model result and the command still exits 0; only a malformed config exits 2.
- **Latency is not age.** The pipeline column is camera frame to photons for the newest frame of a
  chunk. With per-frame conditioning a frame also waits in its chunk, printed as "contract chunk age";
  [docs/03](docs/03-architecture.md) §3 explains both.
- **Simulator.** Each line names its window: e.g. the jump scenario is scored over the 10 s before
  the first injected jump, and the AEB line says whether the run ended by stopping or by its time limit.

## Configuration

Budget inputs are JSON files in `configs/`. Every value in them is a design parameter or a vendor
figure, not a measurement. Copy a valid one and edit it:

| file | what it models |
|---|---|
| `legacy-base.json` | two tapped cameras, 512×288 generated layer at 24 fps, three modules |
| `legacy-thor.json` | four cameras, 640×360 at 30 fps |
| `panel-native.json` | the naive design: generate the full 1920×1080 panel |
| `analysis-2k.json`, `analysis-2k-coarse.json`, `generation-2k.json` | 2K analysis at patch 16 / 32, and 2K generation |
| `bad.json` | deliberately invalid (display fps 0); must exit 2 |

Key fields: `display.w/h/fps` is the **generated layer**, not the panel (the compositor upscales);
`cameras` sets the camera count; `render.chunk_frames`, `params_m`, `dim`, `layers` describe the
generator, `render.nfe` is the number of model evaluations per chunk, `render.patch` the latent patch
(default 16), and `render.mfu` the assumed fraction of peak compute; `encoder.hz` is how often each
camera is encoded; `hardware[].tops_int8` and `bw_gbs` are vendor peaks (sparse INT8); `power.rail_max_w`
is the 12 V budget (150 W, from [docs/00](docs/00-scope.md)), `power_w` and `peripherals_w` are watts;
`thermal` is in °C and °C/W. Every value must be a JSON number. `--dense` halves every peak, which is a
different assumption and can change verdicts.

The controllers read `DEFAULT_PARAMS` in `tools/control.mjs`, not a JSON file.

## Running the checks

```bash
node tools/check.mjs
```

Runs `node --check` on every tool, the tests, the simulator, the three document gates, every budget
config, the `--dense` variant, and confirms `configs/bad.json` exits 2. It exits non-zero if any step
does. The individual gates: `node tools/verify.mjs` (citations and source ledger), `node
tools/linkcheck.mjs .` (relative links and code-span paths), `node tools/limits-check.cjs` (the limits
register). There is no hosted CI.

## Project layout

```
docs/        00 scope ... 12 FSD readiness: the design, one topic per file
paper/       legacy-reality-view.pdf (the paper), paper.tex + data/ + numbers.tex (generated by tools/figures.mjs), lrv.md (superseded working paper)
research/    claims.md (claim ledger), sources.md (S1-S15), standards.md (R1-R9),
             open-source.md (O1-O17), driving-assistant.md, snapshots/
configs/     budget inputs (see Configuration)
tools/       budget.mjs, ekf.mjs, control.mjs, lanemodel.mjs, sim.mjs, test.mjs, check.mjs and the three gates
evidence/    saved output of every command the docs quote, plus kr-cam/ (the footage measurement)
diagrams/    architecture.svg
```

## Documents

| read this | for |
|---|---|
| [00 — scope](docs/00-scope.md) | what compute-only means, and the three assumptions |
| [01 — research](docs/01-research.md) | what Tesla disclosed, and how we size it ourselves |
| [02 — limits](docs/02-limits.md) | 17 limits, their causes, and the mitigations |
| [03 — architecture](docs/03-architecture.md) | blocks, interfaces, latency and compute budgets |
| [04 — BOM](docs/04-bom.md) | what would be bought, and how to verify it |
| [05 — software](docs/05-software-pipeline.md) | processes, time base, the data bootstrap loop |
| [06 — safety and law](docs/06-safety-legal.md) | hazards, controls, Korean road law, privacy |
| [07 — roadmap](docs/07-roadmap-and-experiments.md) | ten proposed experiments and how the design could fail |
| [08 — fusion](docs/08-fusion.md) | the EKF, its measurements, and its simulated result |
| [09 — control](docs/09-control.md) | Stanley, longitudinal PID, AEB/FCW/LDW equations |
| [10 — actuation safety](docs/10-actuation-safety.md) | the proposed safety case for a retrofit that can steer |
| [11 — connectivity](docs/11-connectivity.md) | on-board vs cloud, and the 2K compute projection |
| [12 — FSD readiness](docs/12-fsd-readiness.md) | is this a base for a real FSD? a verdict and the gap list |
| [16 — log corpus](docs/16-log-corpus.md) | recorded logs as loop scenes, with the metric caveat stated |
| [15 — loop](docs/15-loop.md) | the self-improvement engine and its 18-point checklist |
| [14 — logger](docs/14-logger.md) | the shadow-mode log spec and its 27-point checklist |
| [13 — sensor limits](docs/13-sensor-limits.md) | the heading budget, the lane filter, and E6's covariance-scheduled control |
| [paper (PDF)](paper/legacy-reality-view.pdf) | the whole system as a paper: architecture, EKF equations, results with generated figures, limitations; source `paper/paper.tex`, rebuilt by `sh paper/build.sh` |
| [working paper](paper/lrv.md) | the earlier markdown draft, superseded by the PDF |
| [open-source driving](research/open-source-driving.md) | what openpilot/Apollo adopt and refuse, and what compaction buys |
| [claims](research/claims.md), [sources](research/sources.md) | every claim with a status and a source id |

For numbers, use the saved output in [evidence/](evidence/) rather than figures copied into prose.

## License

MIT. The excerpts in `research/snapshots/` remain the property of their authors and are kept for
review, not redistribution. That describes the current tree: earlier commits in this repository's
history contain fuller page captures.
