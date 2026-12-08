# What the open-source driving stacks adopt, what they refuse, and what compaction buys

Before building shadow mode, the useful question is not "what do they do" but "what did they decide
not to do, and what does that cost or save". This reads the shipping code of the projects this design
borrows from, pinned to a commit, and turns each finding into arithmetic on our own config.

Sources are repositories, not blog posts. Pins are in `research/open-source.md`.

## 1. openpilot (MIT) — what it actually does

Pinned at `8201ea4` (2026-12-08).

- **One driving model over camera input.** `driving_supercombo.onnx`, compiled to a tinygrad runtime
  pickle by `selfdrive/modeld/SConscript`. Input resolution of the small model is **512×256**;
  `RELEASES.md` states the newer separate "big model" is **880M parameters** at **1024×512**. The
  parameter count of supercombo itself is **not stated** in the sources checked.
- **Outputs are parsed explicitly**: planned position/velocity/acceleration/orientation, four lane
  lines with probabilities, two road edges, lead trajectories, desire, engagement
  (`parse_model_outputs.py`). This matters: the model is not a black box feeding a planner; it is a
  fixed output contract.
- **Runtime is FP16-on-Qualcomm with a captured graph.** The Qualcomm build sets `FLOAT16=1` and
  `DEV=QCOM` (`SConscript`); the device is Snapdragon 845-class (`hardware.py`); the model daemon
  uses tinygrad's captured JIT and reuses input/output buffers (`modeld.py`).
- **Rate is a design choice, not a limit.** `constants.py` sets `MODEL_RUN_FREQ = 20`.
- **Two frames are batched into the input** (`--frames 2` in `SConscript`) — a temporal window, not a
  single frame.
- **It is L2 and says so.** `SAFETY.md`: "openpilot is not an autonomous driving system"; it includes
  driver monitoring and requires an attentive driver.

### What it does not adopt — stated precisely

Two claims that circulate are **not supported by the code we read**:

- **"openpilot refuses lidar."** No file states an exclusion. The driving model consumes cameras; the
  car interface has a radar path. What is true: no lidar appears in the driving model's inputs.
- **"openpilot refuses HD maps."** No file states an exclusion either. What is true: nothing in the
  model's output contract needs one.

The honest summary is narrower and more useful: **openpilot's driving output is a camera model plus
vehicle data; everything else is optional.** That is a statement about the contract, not a refusal.

What *is* explicit: it is not autonomous, it requires a driver, and it monitors that driver.

## 2. Autoware and Apollo (Apache-2.0) — the full-stack alternative — [O18][O19]

Pinned: Autoware Universe `0c005576`, Apollo `d53aa3da` (Apollo's named hardware comes from its 3.0
guide, so treat it as a documented reference, not a current minimum).

| | Autoware | Apollo |
|---|---|---|
| sensors | no single kit; reference designs vary (LiDAR + cameras + GNSS/IMU); 8 cores / 16 GB, GPU optional except for NN LiDAR and traffic-light detection | Apollo 3.0 guide: Neousys Nuvo-6108GC, GTX 1080, 32 GB, Velodyne VLS-128, cameras, radar |
| map | Lanelet2 vector map for routing/lane following; an off-road design exists with **no map** | HD map is a planning input and the LiDAR ROI source |
| perception | CenterPoint (PointPillars-family) and BEVFusion, TensorRT; YOLOX camera detection, FP16 for CenterPoint, an **INT8 recommendation** for one YOLOX model | CenterPoint, MaskPillars, PointPillars, CNNSEG; PETR for camera 3D; ONNX→TensorRT with FP16 when the GPU supports it |
| extra compute vs camera-only | LiDAR preprocessing, 3D detection/segmentation (Point Transformer V3), tracking, prediction, planning | LiDAR ROI, segmentation, fusion, prediction, rule planning |
| published savings | smaller CenterPoint variants, FP16, INT8 for one detector | point-cloud downsampling, HD-map ROI filter that drops everything outside drivable area |

Two patterns are worth stealing, and neither is a model:

1. **The ROI is a map lookup, not a learned gate.** Apollo removes every lidar point outside the
   mapped drivable area before segmentation, and restores the unfiltered cloud if the filter fails —
   an optimisation with a conservative fallback.
2. **Sparse structure instead of dense tensors.** Point-pillar preprocessing computes features only
   for occupied cells.

Neither stack publishes a comparable total compute budget or a per-module share, so their numbers
cannot be used to size ours; what transfers is the *structure* of the savings.

## 3. Compaction: four techniques, modelled as knobs (evidence/compact.txt)

Each is now a parameter of `tools/budget.mjs` (`render.keep`, `render.depth`, `render.nfe`), so its
value is arithmetic rather than a slogan.

| technique | what it changes | model | who ships it |
|---|---|---|---|
| lower perception rate | fewer inferences per second | `display.fps` / encoder Hz | openpilot: `MODEL_RUN_FREQ = 20` |
| temporal batching | one inference covers several frames | `chunk_frames` | openpilot: `--frames 2` |
| ROI / sparsity | process only what the map or tracker says can matter | token `keep` | Apollo: map ROI, sparse pillars |
| early exit | fewer layers executed | `depth` | cascade classifiers (general) |
| INT8 / INT4 | cheaper MACs | vendor peak is INT8; INT4 is **not** modelled | — |

Modelled (not measured) on `configs/`, AGX Orin, 512×288, 8-frame chunk, NFE 2, regenerated with the
current `tools/budget.mjs` (`evidence/compact.txt`). *Chunk* is generator time per chunk, *capacity*
the sustained end-to-end compute rate with encoder and decoder, *pipeline* camera frame to photons:

| config | chunk | capacity | pipeline | vs base chunk |
|---|---|---|---|---|
| `legacy-base` | 40.4 ms | 161.3 fps | 120.9 ms | — |
| `compact-keep60` | 19.7 ms | 277.2 fps | 100.2 ms | −51 % |
| `compact-exit70` | 28.3 ms | 213.6 fps | 108.8 ms | −30 % |
| `compact-both` | 13.8 ms | 348.5 fps | 94.3 ms | −66 % |

On Orin NX the base already models 58.7 fps (111.2 ms chunk); both knobs take it to 126.7 fps (37.9 ms).
The 24 fps target is therefore met without compaction in this model. The model has no image-quality
term, so it says nothing about what pruning costs in picture fidelity. An earlier version of this
table (31 ms / 259 fps / 114 ms base, and "the cheap module cannot hold 24 fps" on Orin NX) came from
an older budget model and is superseded.

### What the tooling itself reports

Our numbers are arithmetic on a model we invented; these are the same knobs measured by the projects
that ship them, with the licence that decides whether a retrofit may use them at all:

| tool | licence | stated saving | usable here? |
|---|---|---|---|
| torchao (pytorch/ao) | BSD-3 | INT4 1.73× inference, 65 % less memory (Gemma 3 12B, H100); diffusion FP8 1.54× (Flux.1-Dev) | yes, but our kernels are INT8 — an INT4 claim would need a new kernel |
| ToMe (facebookresearch/ToMe) | **CC BY-NC 4.0** | 2-3× faster ViT evaluation | **no** for anything sold — non-commercial licence |
| ToMeSD (dbolya/tomesd) | MIT | 1.21-2.03× faster, 1.14-5.68× less memory on SD 1.5 @ 512² | yes; the licence that ToMe lacks |
| Sana (NVlabs/Sana) | Apache-2.0 | two-step 1024×1024 in 0.24 s (1.6B) | yes, as the distillation target shape |
| NVIDIA Model Optimizer pruning | Apache-2.0 | about one-third parameter reduction recoverable; above 50 % "difficult to recover" | yes — this is the honest ceiling for keep/depth |
| AWQ (mit-han-lab/llm-awq) | MIT | 2.7× decoding on RTX 4090, 2.9× on Jetson Orin (LLaMA 3 8B) | not for vision; listed because the Orin number is the closest published edge datapoint |
| Hailo-8 / RK3588 model zoos | MIT / Apache-2.0 | 26 TOPS / 6 TOPS hardware rating; no saving vs GPU stated | possible second NPU; operator coverage is the constraint |

The pruning ceiling is the important one: keep 0.6 plus depth 0.7 is roughly a one-third reduction
of executed work, which is exactly the range the tooling vendors call recoverable after distillation.
Whether a pruned model still draws a usable picture is not modelled here.

## 4. Delay inside the control loop (evidence/sim.txt scene 8)

A delay inside a feedback loop costs precision. `tools/sim.mjs` scene 8 is a **manual delay sweep**:
it injects hard-coded lateral-offset delays (rounded to 20 ms ticks; curvature stays contemporaneous)
into E6. The delays are not the output of a budget run, and the display pipeline above is a separate
path from the lane estimate that E6 steers on:

| injected delay | fixed-gain RMS | scheduled-authority RMS |
|---|---|---|
| 0 ms | 6.43 m | 0.92 m |
| 31 ms | 9.04 m | 1.04 m |
| 85 ms | 11.29 m | 1.21 m |
| 150 ms | 15.24 m | 1.60 m |

The scheduled controller degrades gracefully in this sweep; the fixed one does not. An earlier version
labelled 31 ms and 85 ms as AGX Orin and Orin NX latencies and drew a per-module precision and
purchasing conclusion from it; that coupling was never modelled and is withdrawn.

## 5. Adopt, refuse, and why

| decision | verdict | reason |
|---|---|---|
| captured graph + fixed power envelope (tinygrad `AM_POWER_LIMIT`) | **adopt** | power is the retrofit's real constraint, not frame rate |
| an explicit output contract for the driving model | **adopt** | it is what makes the estimator and controller testable offline |
| single-track Kalman localisation | **adopt** | already in `tools/ekf.mjs`, 7-state |
| lower perception rate + temporal batching | **adopt** | measured above; both are knobs now |
| camera-only range | **refuse** | a retrofit's monocular range is the weakest input; lidar is cheap and direct |
| no-map driving | **keep as fallback** | add lane-level map matching (A6) rather than arguing about it |
| learned planner / VLA policy | **defer** | behaviour is the failure mode and we have no data |
| INT4 | **refuse for now** | our kernels are INT8; modelling INT4 would be a lie |
| one model for driving and display | **refuse** | the display must not be able to influence the drive (`docs/03` §5) |

## 6. What this changes in the plan (evidence/compact.txt)

1. **Shadow mode still comes first** (A1). Every number above is a model of a model until the car
   records what the assistant *would* have done.
2. **Compaction becomes a build target**: the cheapest path to a stable 24 fps loop on Orin NX is
   `keep 0.6`, `depth 0.7`, NFE 1 — and the delay table says that is worth ~0.4 m of cross-track at
   85 ms versus 150 ms.
3. **Map matching (A6)** is the one addition that changes the *kind* of error: it turns heading from
   an integrated quantity into a measured one, which is what §2 of `docs/13` used to argue for with
   the wrong evidence.
