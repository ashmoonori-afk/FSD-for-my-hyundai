# Claim ledger

One row per claim that appears in `docs/`. `status` is one of:

- `public` — said by Tesla/Elon Musk/Ashok Elluswamy or measured in a public source.
- `inferred` — arithmetic or reasoning on top of public facts; the reasoning is named in the claim.
- `unverified` — asserted somewhere but with no public baseline, or never disclosed; must not be used as a design input.

`tools/verify.mjs` fails the build when a source id is missing from `sources.md`, when a row has no
valid status, or when a claim row has no source.

| id | claim | status | sources |
|----|-------|--------|---------|
| C01 | Reality View replaces the explicit visualisation signal path (objects and lanes drawn by a renderer) with a generated display produced end to end | public | [S1][S2][S5] |
| C02 | UVE is a shared vision encoder whose recent feature sequence feeds both the driving-action model and the display generator | public | [S1][S2][S4] |
| C03 | The driving-action branch is about 3B parameters and the display branch is a separate about 1B parameter diffusion model | public | [S1][S2][S3] |
| C04 | The in-car display model is a conditional mean-flow model, seeded from the previous generated frame with added noise | public | [S2][S5] |
| C05 | Output is a chunk of 8 frames at 36 fps at UI resolution, and UVE features update at 18 Hz | public | [S1][S4][S5] |
| C06 | The work is spread over 4 UVE cycles, so 8 frames at 36 fps (222 ms) matches 4 cycles of 18 Hz (222 ms) | public | [S1][S10] |
| C07 | Reality View is allocated half of one TRIP engine of the three on SoC B, after a small decoder was moved into SRAM | public | [S2][S3][S5] |
| C08 | TRIP is effectively INT8 only and runs softmax in a 28-step emulation | public | [S2][S3][S10] |
| C09 | Musk states the display latency is high under compute constraints and proposes interleaving newer UVE features along DiT layers for about a 35 percent cut | public | [S2][S5] |
| C10 | MeanFlow learns an average velocity over an interval so that generation can jump in one or two network evaluations | public | [S2][S6][S10] |
| C11 | MeanFlow reports FID 3.43 at 1-NFE on ImageNet 256x256, trained from scratch | public | [S6][S10] |
| C12 | AI4 carries two SoCs with three TRIP engines each and is estimated at roughly 100 to 150 TOPS across both chips | inferred | [S3][S10] |
| C13 | Applying the 0.5-of-6-TRIP allocation to a single-chip estimate puts the Reality View budget in the few-to-tens of TOPS INT8 range | inferred | [S10] |
| C14 | AI4 memory bandwidth is about 224 GB/s, about 3.3x the previous generation, and Musk names bandwidth as the binding constraint | inferred | [S1][S3] |
| C15 | AI4.5 moves to 24 GB LPDDR5X and is described as a small performance step, not a compute step | public | [S3] |
| C16 | Tesla has not disclosed the number of function evaluations the in-car display model runs | unverified | [S2][S10] |
| C17 | Tesla has not disclosed whether the display model denoises in pixel space or latent space | unverified | [S2][S10] |
| C18 | Tesla has not disclosed a failover budget on AI4; how a single SoC brings the car to a safe stop is unpublished | unverified | [S3] |
| C19 | The "25x better handling of safety critical cases" figure has no published baseline, sample or interval | unverified | [S1][S3] |
| C20 | The "10x model size" claim repeated for v14 and v15 is not visible in the disclosed 3B action model | unverified | [S3] |
| C21 | Hands-on testers report a latency around one second under v15 | public | [S10] |
| C22 | An independent reproduction trains a 45.6M parameter conditional video DiT at 256x144 with 4-frame chunks and 10 Hz data | public | [S14][S15] |
| C23 | That reproduction reaches 26.4 ms per 4-frame chunk after TensorRT, CUDA graphs and a TAESD decoder, 151.7 fps at 256x144, maximum 0.85 GiB | public | [S14] |
| C24 | In that reproduction INT8 gave no speed gain at this model size, because kernel launch cost dominated rather than matrix throughput | public | [S14] |
| C25 | DINOv2-S encodes 6 cameras at 224x392 in FP16 in 9.5 ms on an RTX 3090, producing 2,688 tokens against 144 render tokens | public | [S12] |
| C26 | The reproduction's 20-second rollout loses detail, and plain flow matching collapses within about 4 seconds | public | [S15] |
| C27 | A model trained on one CARLA map fails to generalise to a held-out map, scoring below a last-frame copy on PSNR | public | [S15] |
| C28 | MeanFlow at NFE 2 matches flow matching at NFE 4 on chunk PSNR while halving the steps | public | [S13][S15] |
| C29 | Jetson Orin NX 16GB is rated 100 TOPS with 102.4 GB/s at 10-40 W; AGX Orin 64GB is rated 275 TOPS with 204.8 GB/s at 15-60 W | public | [S7] |
| C30 | Jetson Thor T5000 is rated 2070 FP4 TFLOPS sparse with 128 GB at 273 GB/s and 40-130 W | public | [S8] |
| C31 | "STF" is not a Tesla term; this project uses it only as the request's shorthand for the shared spatial-temporal feature trunk (UVE plus its two heads) | inferred | [S1][S2] |
| C32 | The reference book is a self-published, living text, not a peer-reviewed study; it says so itself and marks which chapters are still plans | public | [S9][S11] |
| C33 | The book's own Tensor figures were assembled from press coverage because the original X posts were not directly accessible to its author | public | [S10] |
| C34 | Its Track C experiments cover one 45.6M model at 256x144 with 10 Hz data, trained on a single CARLA map, on one RTX 3090; this is a narrow condition set, not a benchmark of the method | public | [S14][S15] |
| C35 | On its own held-out real-ish scenes the trained generator scored below a last-frame copy on PSNR (20.69 vs 22.02 dB), so the reproduction does not demonstrate a general working generator | public | [S15] |
| C36 | Across maps the same model degrades to a blurred scene, and a 20-second rollout loses object detail; long-horizon quality is unproven | public | [S15] |
| C37 | Hallucination was not measured directly; the book records only a draft detection method, so no source in this ledger quantifies invented content | unverified | [S15] |

## How to read the numbered figures

- **The reference book is a reference, not an authority.** The user of this repository asked for it that
  way, and its own limitations justify it (C32-C37). It is used for three things only: a structure to
  compare against, published substitute choices (DINOv2/SigLIP, MeanFlow/iMF, TAESD), and one measured
  throughput anchor. It is not used as evidence that the method works.
- A peak TOPS number from a vendor (C29, C30) is not a throughput for a specific model. The only
  measured throughput in this ledger is C23, on one desktop GPU at 256x144.
- C12 and C13 are labelled `inferred` for the same reason: they multiply an estimate by an
  allocation, and the estimate itself is a reporter's.
- Anything `unverified` is excluded from the budget tool's inputs. Where the design needs one of
  those numbers (for example the NFE count), the design carries it as a swept parameter, not a fact.

## What this gate does not cover

`tools/verify.mjs` enforces three things:

1. every row here has a status and a source id that resolves to a file in `snapshots/`;
2. every section of every document that states a measured quantity carries a source id, an evidence
   path, or an explicit `(design parameter)` / `(requirement)` marker;
3. every paragraph of the two fact-heavy documents (`docs/01-research.md`, `docs/06-safety-legal.md`)
   carries a source id, a claim id, an evidence path, or an explicit marker.

It does **not** footnotes every sentence of design prose in `docs/00`, `02`-`05`, `07` and the README.
Those documents state what this project will do, and a sentence such as "the supervisor owns five
states" is a decision, not a claim about the world. A reader who wants to check a number will find it
in `evidence/` or in a ledger row; a reader who wants to check a design decision will find the
reasoning in the document. Calling that "every claim cited" would be overstating the gate, so this
note exists instead.
