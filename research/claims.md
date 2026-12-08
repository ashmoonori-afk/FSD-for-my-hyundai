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
| C29 | Jetson Orin NX 16GB is rated 100 TOPS with 102.4 GB/s at 10-40 W; AGX Orin 64GB is rated 275 TOPS with 204.8 GB/s at 15-60 W | public | [S7] |
| C30 | Jetson Thor T5000 is rated 2070 FP4 TFLOPS sparse with 128 GB at 273 GB/s and 40-130 W | public | [S8] |
| C32 | openpilot fuses GPS, gyro, wheel speed, camera odometry and lane points in a Kalman filter over a single-track model | public | [O9] |
| C33 | openpilot converts a desired curvature to a steering angle and closes the loop with a PID plus torque feed-forward | public | [O9] |
| C34 | openpilot's lane-departure warning is a threshold function (31 mph, 1.08 m, 0.1 probability, 5 s blinker cooldown) | public | [O9] |
| C35 | OpenRocket is GPL-3.0, so its code cannot enter this MIT repository | public | [O10] |
| C36 | With a Joseph-form covariance update, a 3° heading source holds 0.37 m of closed-loop cross-track; the earlier 1.77 m failure was a filter defect, not a sensor limit | public | [O9] |
| C37 | Heading quality still dominates cross-track drift, but it is not a threshold the system must clear before control works | inferred | [O9][O16] |
| C38 | Jev-class System One models return typed, calibrated decisions in 70-500 ms of cloud round trip and take structured state as input, not images | public | [O17] |
| C39 | Scheduling control authority on the estimator's covariance keeps cross-track RMS under 1 m in both a 3° and an 8° heading-noise regime, with zero steering saturation, where a fixed gain oscillates at ~6 m | public | [O9] |
| C31 | "STF" is not a Tesla term; this project uses it only as the request's shorthand for the shared spatial-temporal feature trunk (UVE plus its two heads) | inferred | [S1][S2] |

## How to read the numbered figures

- **No design number comes from the reference book.** `wikidocs.net/book/22323` was read as
  background (S9-S15) and contributes no figure, no measurement and no target. Those rows exist only
  so a reader can find what was read; `tools/verify.mjs` fails if a document cites them as evidence.
- **Tesla's figures are context, not inputs.** S1-S5 report what Tesla and Elon Musk said. They
  describe the system being designed *against*; they do not size it. The sizing is in
  `tools/budget.mjs`, which is arithmetic on the config.
- A peak TOPS number from a vendor (C29, C30) is not a throughput for a specific model, which is why
  the budget prints its assumed MFU with a sensitivity band.
- Anything `unverified` is excluded from the budget tool's inputs.

## Reference material — read, not used

| id | what it is | why it is not evidence |
|----|-----------|------------------------|
| S9-S15 | 테슬라 리얼리티뷰 따라하기, a self-published book | a secondary description with its own narrow experiments; no number from it appears in this design |
