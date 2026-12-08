# 01 — Research: what Tesla's Reality View is, and what we build instead

Scope: Tesla FSD (Supervised) v15, first pushed on 2026-11-21, and its Reality View display [S1][S5].
Tesla has published no paper and no specification. The first half of this document records what Tesla
said; the second half is **our own sizing**, computed from the model shape in `configs/` and printed by
`tools/budget.mjs`. Nothing here is copied from a secondary write-up, and no design number comes from
one.

> **On the name "STF".** STF is not a Tesla term. This project uses it as shorthand for the shared
> spatial-temporal feature trunk: the UVE encoder and the two heads that read its recent feature
> sequence (claim C31). If you meant something else, that is the one assumption to correct first.

## 1. What changed on the screen — [S2]

Before v15 the centre screen drew what perception output: lane points, boxes, a path, painted by a
renderer from an explicit list. If the network did not output a thing, the thing was not on screen.
That list was the honesty of the old display and also the reason it looked like a diagram.

v15 removes the list. The release notes describe a "real-time generative driving visualization that
continuously streams a view from an arbitrary virtual camera situated above your vehicle", and
Ashok Elluswamy summarises it as "produced end-to-end, pixels in, pixels out" [S1][S5]. Every pixel of
the world on that screen comes out of a neural network; speed, gear and media cards remain ordinary
2D UI composited on top.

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

- The encoder is shared on purpose [S1][S2]. The visualisation is not a separate perception stack;
  it is a second reader of the same features the car steers from.
- The display branch is a **conditional mean-flow** model. Each chunk starts from the previous
  generated frame with added noise and is denoised against the latest UVE features [S2][S5].
- 8 frames at 36 fps is 222 ms of playback; four UVE cycles at 18 Hz is also 222 ms [S1][S4].
- The budget is half of one TRIP engine, out of three on SoC B — what was left after a small decoder
  moved into SRAM [S2][S3]. TRIP is effectively INT8 only and emulates softmax in 28 steps [S2].
  Musk: "the latency is a bit high due to compute constraints" [S2][S5].

Three numbers that people mix up, and should not:

| quantity | value | what it is not |
|---|---|---|
| playback rate | 36 fps | not reaction time; not the rate the model runs |
| encoder rate | 18 Hz (56 ms) | the condition clock, not the render clock |
| glass-to-glass latency | undisclosed; Musk calls it high [S2][S3] | not derivable from 8/36 |

## 3. Why it can run in a car at all — [S6]

MeanFlow learns the *average* velocity over an interval instead of the instantaneous velocity, so
generation can jump in one or two network evaluations instead of integrating dozens (C10). The paper
reports FID 3.43 at 1-NFE on ImageNet 256×256 trained from scratch, without distillation (C11). The
cost moves from inference to training: the method itself needs no teacher, but it does need training
data that pairs inputs with the target picture.

Three things are separate here (design inference): the published method [S6], which trains without a
teacher; the source of paired targets this retrofit would use, which is its own reconstructed drives
(`05-software-pipeline.md`); and Tesla's training recipe, which is not public. A retrofit cannot copy
Tesla's result because Tesla's model, data and recipe are unavailable, not because the method requires
a teacher.

## 4. What the display is and is not — [S2]

Two readings of the same observation, both defensible:

- The encoder carries geometry (where things are, how big, how they move) because the car steers from
  it; the generator carries appearance (what a car roof looks like, what wet asphalt does under a
  sodium lamp). Positions right, everything else plausible.
- No camera ever filmed the car from a drone, so the model was trained on simulated and reconstructed
  targets, and it therefore invents surfaces no camera saw.

So the picture is a second opinion about the scene, rendered convincingly (design inference). It is
not evidence, and every design decision below follows from that sentence.

## 5. The alternatives, from open source — [O1]-[O6]

| route | what we would take from it | licence | honest limit |
|---|---|---|---|
| conditional video DiT + MeanFlow (O1, O2) | the training objective and a 1-2 step sampler | MIT | needs a teacher and paired data; hallucinates |
| 3D Gaussian splatting (O6) | a fast rasteriser for the static world | Apache-2.0 | per-scene build; stale where the world changes |
| frozen ViT features (O3, O4) | the encoder substitute for UVE | Apache-2.0 | not trained for this; geometry is weaker |
| tiny autoencoder decoder (O5) | a cheap decoder from latent to RGB | MIT | loses fine detail at high resolution |
| public driving data (O7) | an evaluation set with calibration | non-commercial | cannot train a product on it |

The original 3DGS repository is research-only and is deliberately not used; gsplat (O6) is the
Apache-2.0 path (design decision). The full ledger, with pinned commits, is `research/open-source.md`.

## 6. Our sizing — no borrowed measurement (`evidence/budget-*.txt`)

`tools/budget.mjs` computes the cost of a chunk from the model shape alone:

```
F = 2·P·T·NFE  +  4·L·d·T²        (linear layers + self-attention)
B = P·2·NFE    +  T·d·2·2         (weights streamed per step + activations)
t = max( F / (MFU · peak), B / (0.6 · bandwidth) )
```

with T = (W⁄16)·(H⁄16)·frames tokens, P a parameter count we choose, and MFU an assumption we print.
Its verdicts at MFU 0.15 (band 0.075-0.3) are in `evidence/budget-*.txt`:

- **512×288, 8-frame chunk, NFE 2, 48M parameters:** 2.05 TFLOP per chunk (`evidence/budget-legacy-base.txt`).
  Generator chunk 40 ms on AGX Orin and 111 ms on Orin NX; with encoder and decoder counted both
  sustain more than 24 fps (161 and 59 fps). Orin NX's latency verdict flips at the pessimistic end of
  the MFU band. Thor fails the thermal check (it needs a 0.18 °C/W sink at 130 W) and the 150 W rail.
- **1920×1080:** the same model needs 12.5 TFLOP of linear work *plus* 157 TFLOP of attention over
  two evaluations, because attention grows with the square of the token count. Every candidate fails,
  including a 575 W desktop card at 15 fps.

That is the design's central finding, and it is arithmetic, not a citation (`evidence/budget-panel-native.txt`): a 60 W module can render a
small generated layer, and cannot render a panel. Everything downstream follows from it.

## 7. What a compute-only retrofit does not get — [O3] (design inference)

1. **UVE.** A fleet-trained encoder jointly optimised with a driving policy. The open substitutes
   (O3, O4) work, but they were not trained for this.
2. **The teacher world model.** The thing that manufactures training pairs. Without it you reconstruct
   your own drives instead (O6) or simulate them.
3. **Fleet data at fleet scale.**
4. **The car itself as a sensor rig.** Eight synchronised, calibrated cameras at known extrinsics.
   This is the limit a compute-only retrofit cannot buy its way out of (§2 of `02-limits.md`).

What a retrofit does get (design inference): published methods under permissive licences, a mature
quantisation and runtime stack (O8), and the car's own drives as a data source.

## 8. What this means for the design (design decision)

1. **Do not reproduce the driving stack.** With compute only, the actuators are not yours. Build the
   display, and make the boundary explicit.
2. **Spend pixels, not parameters.** Cost tracks output pixels and the square of token count; that is
   why the generated layer is small and the static world is baked.
3. **Hybrid rendering is the only route to a large, stable picture.** Baked geometry plus generation
   for dynamic actors plus an analytic overlay. Each part is cheap; the generated part is the
   expensive and unreliable one.
4. **Ship the degradation ladder, not just the demo.**

## 9. Reference material, named and not used (background)

`wikidocs.net/book/22323` (「테슬라 리얼리티뷰 따라하기」) was named for this project and was read as
background. It is a self-published secondary description with its own small experiments; it
contributes no number, target or measurement here, and `tools/verify.mjs` fails if a document cites it
as evidence. The two primary things it helped with are a reading order and the list of open-source
substitutes, both of which are re-derived from the repositories in `research/open-source.md`.

Continue with `02-limits.md`.
