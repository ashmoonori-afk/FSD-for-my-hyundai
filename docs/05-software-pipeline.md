# 05 — Software pipeline

The software is a set of small processes with explicit contracts, not one monolith, because the
failure that matters is a stage going stale while the picture keeps flowing. Every stage publishes
a health record; the supervisor reads them.

## 1. Process table

| process | input | output | rate | budget (base config) |
|---|---|---|---|---|
| `capture` | 2-4 camera feeds | frames + `t_capture` | 30 fps per camera | 8 ms transport |
| `timesync` | GPS PPS, monotonic clock | clock offset estimate | 1 Hz | < 1 ms error |
| `vehicle` | CAN frames (read-only) | ego state: speed, yaw rate, gear, brake | 10-20 Hz | 50 ms max age |
| `preprocess` | frames | undistorted, resized tiles | 15 Hz | 4 ms |
| `encode` | tiles | 2,688 tokens → 256 compressed tokens | 15 Hz | 3.3 ms |
| `plan` | ego state, map, driver tap | target pose and path (proposal only) | 10 Hz | 5 ms |
| `render` | tokens, previous frame, pose | 8-frame chunk at 512×288 | 24 fps equivalent | 31 ms per chunk (base config; the 77 ms figure predates splitting the decoder out of the chunk) |
| `decode` | latent chunk | RGB chunk | 24 fps | 5.8 ms |
| `compose` | chunk, baked tiles, overlay | 1280×720 frame | 24-60 Hz | 4-6 ms |
| `supervise` | health records | ladder state | 5 Hz | < 1 ms |
| `log` | all of the above | ring buffer + event log | continuous | — |

Rates marked "budget" are the *base* configuration from `evidence/budget-legacy-base.txt`; the Thor
configuration raises them (`evidence/budget-legacy-thor.txt`). Every other rate is a design parameter.

## 2. Time is the first design problem

Nothing downstream is trustworthy if the timestamps are guesses. The rules (design decisions, not sourced facts):

1. A frame's timestamp is taken where the frame lands (`t_capture`), never where it is consumed.
2. The monotonic clock is disciplined to GPS PPS; the offset and its drift are published, so every
   other stage can convert to a common time base.
3. Inter-camera skew is **measured** (a flashing LED in view of all cameras at install) and stored;
   it is not assumed to be zero.
4. Every downstream record carries `t_capture` of the oldest input it used, so latency can be
   reconstructed after the fact instead of argued about.

The base car has no PTP and no camera sync line. That is limit L3 and it is mitigated, not solved:
a 33 ms skew between two views at 60 km/h is 55 cm of displacement, which is enough to break
triangulation. The design therefore treats a single camera plus ego motion as the *primary* geometry
source and uses the second camera only where its timestamp is within one frame.

## 3. Condition path

Token counts and rates here are design parameters; the encode cost is measured in E3.

```
frames ─▶ frozen DINOv2-S ─▶ 2,688 tokens ─▶ cross-attention compress ─▶ 256 tokens
                                                    │
ego motion (CAN + visual) ─────────────────────────┤
virtual camera pose ───────────────────────────────┤
previous chunk (last frame + noise) ───────────────┘
```

- The encoder is frozen. Fine-tuning a 22M-parameter ViT on one car's data would overfit, and the
  budget shows the encoder is 18 % of the chunk cost — not where the money is (design decision,
  `evidence/budget-legacy-base.txt`).
- The compressor exists because 2,688 condition tokens against 144-4,608 render tokens would
  dominate attention cost. 256 tokens is the design point; it is a swept parameter.
- The virtual camera pose for the first version is **fixed**: 6 m behind, 4 m above, looking
  forward-down. A free orbit is a later experiment, because the training data has to contain the
  poses you ask for.

## 4. Render + compose

The renderer is a conditional video DiT with a MeanFlow objective:

- latent space via a small VAE, 4 channels (design parameter);
- 8-frame chunks, seeded from the previous chunk's last frame with noise;
- NFE 2 in the base config, NFE 1 in the Thor config (the budget shows NFE 1 is what makes
  640×360 fit in a 60 W module);
- the compositor upscales to the panel, draws the analytic overlay, and applies the
  observed-vs-inferred treatment.

**Observed vs inferred.** For every output tile, count how many camera rays actually saw it. Where
the count is zero, the content is invented by definition. Three uses:

1. render those regions desaturated or hatched;
2. feed the ratio to the supervisor as the `invented` health metric;
3. include it in evaluation as a first-class number, next to PSNR.

This is the answer to the trust problem in `02-limits.md` M2, and it is deliberately cheap: it is a
visibility test against the capture geometry, not a second network.

## 5. Learning system: how a car with no drone gets ground truth

The bootstrap loop (design decision), run offline on a desktop GPU:

```
drive with the retrofit logging enabled
        │
        ▼
3DGS reconstruction of the route (per scene, minutes)
        │
        ▼
render the fixed drone pose from the reconstruction   ← pseudo ground truth
        │
        ▼
train / fine-tune the generator on (cameras → drone view) pairs
        │
        ▼
deploy, drive, collect the failures, repeat
```

Two data sources, kept separate by name because they have different trust:

- **sim GT** (CARLA): geometry is exact, appearance is not the real street;
- **pseudo-GT** (3DGS): appearance is real, unseen surfaces are guesses.

A simulator-only model is known to overfit to the simulator's look; the evaluation protocol below
includes a last-frame-copy baseline precisely so that result cannot be mistaken for progress. That
baseline is the bar: a generated frame has to beat copying the previous one before anything else
about it matters (design decision).

## 6. Evaluation protocol

Two protocols, never mixed:

- **offline**: the model may use future frames (best case, useful for training curves);
- **causal**: only current and past frames (the only one that describes a car).

Metrics per run:

| metric | what it answers |
|---|---|
| chunk PSNR / LPIPS vs pseudo-GT | is the picture close |
| last-frame-copy baseline | is the model better than doing nothing |
| actor first-visible → first-on-screen latency | how late is a new object |
| invented-pixel ratio | how much of the frame has no evidence |
| 20 s rollout drift | does it stay coherent |
| P50 / P95 chunk time, max VRAM | does it fit the module |

A run that beats last-frame copy on PSNR but loses on actor latency is not a win; report both.

## 7. What is deliberately not built yet

- A learned hallucination detector. The observed-vs-inferred mask is geometric and cheap; a learned
  one is a research task (`07-roadmap.md`).
- Free camera orbit. One fixed pose first.
- Any actuation path. It does not exist in this repository by design.
