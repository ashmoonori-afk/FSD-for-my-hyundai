# 01 — Research: what Tesla's Reality View actually is

Scope: Tesla FSD (Supervised) v15, first pushed on 2026-11-21, and its Reality View display [S1][S5].
Tesla has published no paper and no specification [S10]. Everything below is either quoted from Tesla
people, measured by a public source, or labelled `inferred` / `unverified` and traced to
`research/claims.md`.

> **On the name "STF".** STF is not a Tesla term. This project uses it as shorthand for the
> *shared spatial-temporal feature trunk*: the UVE encoder and the two heads that read its recent
> feature sequence (the driving-action head and the display generator). Claim C31.
> If you meant something else by STF, that is the one assumption in this repository to correct first.

## 1. What changed on the screen — [S2]

Before v15 the centre screen drew what perception output: lane points, boxes, a path, painted by a
renderer from an explicit list [S2]. If the network did not output a thing, the thing was not on screen.
That list *was* the honesty of the old display, and it is also the thing that made it look like a
diagram.

v15 removes the list. The release notes describe [S1] a "real-time generative driving visualization
that continuously streams a view from an arbitrary virtual camera situated above your vehicle";
Ashok Elluswamy summarises it as "produced end-to-end, pixels in, pixels out" (C01, S1/S2/S5).
Every pixel of the world on that screen comes out of a neural network. Speed, gear and media cards
remain ordinary 2D UI composited on top.

## 2. The pipeline, as disclosed — [S1]

```
8 surround cameras
      |
      v
[ UVE — Universal Vision Encoder ]   18 Hz, recent feature sequence
      |                    \
      |                     \____ fork ____
      v                                   v
[ driving-action model ~3B ]     [ display generator ~1B ]
      |                          conditional mean-flow
      v                          in: previous frame + noise,
 steering / throttle             out: 8 frames @ UI resolution,
                                      36 fps, spread over 4 cycles
```

- The encoder is shared on purpose. The visualisation is *not* a separate perception stack; it is a
  second reader of the same features the car steers from (C02). That is why it costs so little, and
  also why it cannot be treated as an auditable perception output.
- The display branch is a **conditional mean-flow** model. Each chunk starts from the *previous
  generated frame with added noise*, not from pure noise, and is denoised against the latest UVE
  features (C04). This is autoregressive generation at the chunk level.
- 8 frames at 36 fps is 222 ms of playback. Four UVE cycles at 18 Hz is also 222 ms. The cadence
  adds up by construction (C05, C06).
- The budget is **half of one TRIP engine**, out of three on SoC B, and that half is what was *left*
  after a small decoder moved into SRAM (C07). TRIP is effectively INT8 only and emulates softmax
  in 28 steps (C08). Musk: "the latency is a bit high due to compute constraints" (C09).

Three numbers that people mix up, and should not:

| quantity | value | what it is not |
|---|---|---|
| playback rate | 36 fps | not reaction time; not the rate the model runs |
| encoder rate | 18 Hz (56 ms) | the condition clock, not the render clock |
| glass-to-glass latency | undisclosed; testers report about 1 s | not derivable from 8/36 |

The book raises buffering as a *possible* contributor to the reported ~1 s but does not establish a
per-frame contract ([S10], "일부일 수 있습니다"). Under the contract this project adopts — each generated
frame is conditioned on the features at its own display time — a chunk cannot finish before its last
frame's input arrives, so a first frame is at least (N−1)/fps old when it appears (194 ms for 8
frames at 36 fps). **That is this design's assumption, not a Tesla disclosure**, and the budget tool
prints it as `chunkAgeMs` so it can be argued with rather than inherited. On top of that sit exposure,
transport, compute and scan-out.

## 3. Why it can run in a car at all — [S6][S10]

Two ideas, both published independently of Tesla:

1. **MeanFlow** learns the *average* velocity over a whole interval instead of the instantaneous
   velocity, so generation jumps in one or two network evaluations instead of integrating dozens
   (C10). The paper reports FID 3.43 at 1-NFE on ImageNet 256×256, from scratch (C11).
2. **Autoregressive chunking.** Starting from the previous frame plus noise shortens the path the
   model has to travel, so a small model suffices, and the scene stays continuous.

The consequence is that the *cost moved from inference to training* (design inference): a good mean-flow model needs a
teacher and a lot of paired data. That single sentence is the whole retrofit budget problem (§6).

## 4. What the display is and is not — [S2][S15]

Two readings of the same observation, both defensible:

- The encoder carries geometry (where things are, how big, how they move) because the car steers
  from it. The generator carries appearance (what a car roof looks like, what wet asphalt does under
  a sodium lamp). Together: positions right, everything else plausible (S2).
- Because no camera ever filmed the car from a drone, the model was trained on simulated and
  reconstructed targets. It therefore *invents* surfaces no camera saw (C22-S15).

So: the picture is a second opinion about the scene, rendered convincingly (design inference). It is
not evidence.
Any design that puts it in front of a driver has to make "observed" and "invented" separable.

## 5. The alternatives, and why Tesla's route is not automatically yours — [S14][S15]

| route | what it gives | what it costs | honest limit |
|---|---|---|---|
| 3D Gaussian Splatting (per-scene) | accurate in observed regions, cheap to *render* | minutes-to-an-hour of optimisation per scene, no online update | not real time from a moving car without pre-build |
| Feed-forward 3DGS | one pass, no per-scene training | blurry where unobserved; heavy backbone | measured 42% blank pixels in the reproduction (S15) |
| NeRF / general NVS | good offline novel views | far too slow for 36 fps on embedded silicon | research tier |
| Video world model (Cosmos, Vista, GAIA-2) | controllable, plausible futures | data-centre scale | simulation and data generation, not in-car display |
| Conditional video diffusion (Tesla's route) | plausible, coherent, online | needs teacher + paired data; hallucinates | what this project designs around |

The reproduction in the reference book is worth reading as a caution [S14][S15]: with a 45.6M parameter model
at 256×144 and 10 Hz data, it reaches **26.4 ms per 4-frame chunk** on an RTX 3090 after TensorRT
and CUDA graphs (C23) — but over a 20-second rollout it loses detail, and plain flow matching
collapses within about four seconds (C26). It also fails to generalise from one CARLA map to another,
scoring below a last-frame copy (C27). Throughput was never the hard part; *being right over time*
was.

## 6. How much the reference book is worth — [S9]

`wikidocs.net/book/22323` (「테슬라 리얼리티뷰 따라하기」) was the reference named for this project [S9]. It is
useful and it is not an authority, and the difference matters for anything built on top of it.

What it is good for:

- a clean map of the disclosed Tesla structure, with the uncertainty labelled in the text itself;
- a list of concrete open substitutes (DINOv2/SigLIP for the encoder, MeanFlow/iMF for the sampler,
  TAESD for the decoder, CARLA + 3DGS for the targets);
- one measured throughput anchor that this project's budget model is calibrated on.

What it cannot support:

- **It is not peer reviewed.** It is a self-published living book that marks its own unfinished
  chapters (C32), and its Tesla figures are press-derived because the original posts were not
  directly accessible to its author (C33).
- **Its experiment is narrow.** One 45.6M model, 256×144, 10 Hz data, one CARLA map, one RTX 3090
  (C34). The Tesla model it is compared to is roughly 1B, 22× larger, at a resolution nobody has
  published.
- **Its results are modest, and it says so.** On its own held-out scenes the generator scored
  *below a last-frame copy* on PSNR (20.69 vs 22.02 dB, C35); across maps it degraded to a blur; a
  20-second rollout lost object detail (C36). A method that cannot beat copying the previous frame
  is a structure demonstration, not a working renderer.
- **Hallucination is not measured.** The book records a draft detection method and no quantified
  result, so this ledger has no number for invented content (C37).

Consequence for this design (design decision): the book contributes a *shape* and one *cost anchor*,
nothing else.
Its 26.4 ms/chunk is used as a lower-bound calibration on the most optimistic hardware available
(a desktop 3090), which is why the budget model's output is presented as a band and why the
roadmap's first experiment is to re-measure on the actual module. Where the book and the design
disagree, the design trusts the arithmetic, not the book.

## 7. The four things a compute-only retrofit does not get — [S9][S11] (design inference)

1. **UVE.** A fleet-trained encoder jointly optimised with a driving policy. The public substitutes
   (DINOv2, SigLIP 2) work: DINOv2-S encodes six cameras in 9.5 ms on a 3090 (C25). But they were
   not trained for this, and the reproduction finds the model leans more on the previous frame than
   on the camera tokens.
2. **The teacher world model.** Tesla's "pixel-perfect world model" that manufactures synthetic
   training pairs. Without it you need 3DGS pseudo-GT or a simulator (S11).
3. **Fleet data at fleet scale.** Millions of drives with known camera geometry.
4. **The car itself as a sensor rig.** Eight synchronised, calibrated, dirt-shedding cameras at
   known extrinsics. This is the limit that a compute-only retrofit cannot buy its way out of — §2
   of `02-limits.md` is entirely about it.

What a retrofit *does* get (design inference): an enormous amount of published method, a mature optimisation stack
(CUDA graphs and TensorRT gave 12.7× in the reproduction, C23/C24), and one thing Tesla also had to
build — the car's own drives as a data source, via 3DGS reconstruction of routes you actually drive.

## 8. What this means for the design (design decision)

The research supports four design decisions, which the rest of `docs/` implements:

1. **Do not reproduce the driving stack.** With compute only, the car's actuators are not yours.
   Build the display, and make the boundary explicit.
2. **Spend pixels, not parameters.** Cost tracks output pixels × frames × NFE. At 1080p the
   reproduction's 256×144 number scales by ~56×; that is the wall (§3 of `03-architecture.md`).
3. **Hybrid rendering is the only way to a large, stable picture.** Baked static geometry (3DGS from
   your own drives) plus generation for dynamic actors and disocclusions, plus an analytic overlay
   for intent. Each part is cheap; the generated part is the expensive and unreliable one.
4. **Ship the degradation ladder, not just the demo.** A display that cannot say "I am guessing"
   or fall back to a vector view is not finished.

Continue with `02-limits.md` for the register of what breaks, and why.
