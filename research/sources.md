# Sources

Every claim in `claims.md` and every number in `docs/` resolves to an id here.
`research/snapshots/` holds a **short excerpt** of each source — the passages this project relies on,
with the fetch date and the reason the full text is not redistributed (copyright stays with the
publisher). This describes the current tree only: earlier commits in this repository's history still
contain fuller page captures. Standards and law are in `research/standards.md` as ids `R1`-`R9`.

| id | source | url | snapshot | what it supports |
|----|--------|-----|----------|------------------|
| S1 | Locsic, "Tesla FSD v15 Reality View: A Technical Breakdown" (EN), 2026-11-24 | https://locsic.com/thinking/fsd-v15-reality-view/ | `snapshots/S1-locsic-en.md` | full teardown: UVE split, 3B/1B, 8 frames, 36 fps, 18 Hz, half TRIP, cadence arithmetic, cross-industry comparison |
| S2 | Ran Cheng, "No Game Engine: Taking Apart Tesla's Reality View" | https://rancheng.github.io/no-game-engine/ | `snapshots/S2-rancheng-no-game-engine.md` | Musk's two posts quoted in full; MeanFlow math; the "encoder carries geometry, generator carries appearance" reading; open problems |
| S3 | Electrek, "Tesla FSD v15 is AI4's last shot as Musk reveals how little compute is left", 2026-11-23 | https://electrek.co/2026/11/23/tesla-fsd-v15-ai4-last-shot-compute-limit/ | `snapshots/S3-electrek-compute-limit.md` | AI4 ~100-150 TOPS estimate, AI4.5 24 GB LPDDR5X, bandwidth as the stated constraint, redundancy question |
| S4 | Wccftech, "Tesla Is Running A 1-Billion-Parameter AI Model Inside Its Cars ... 36 FPS" | https://wccftech.com/tesla-is-running-a-1-billion-parameter-ai-model-inside-its-cars-to-generate-real-time-visuals-at-36-fps/ | `snapshots/S4-wccftech-1b-model.md` | second independent report of the 1B / 8-frame / 36 fps / 4-cycle numbers |
| S5 | Not a Tesla App, "How Tesla's FSD V15 Reality View Actually Works" | https://www.notateslaapp.com/news/5068/how-teslas-fsd-v15-reality-view-actually-works-video | `snapshots/S5-notateslaapp-how-it-works.md` | last frame reused as next input; half a TRIP; latency admission; camera placement reconstruction |
| S6 | Geng, Deng, Bai, Kolter, He, "Mean Flows for One-step Generative Modeling", arXiv:2505.13447 | https://arxiv.org/abs/2505.13447 | `snapshots/S6-arxiv-2505.13447.md` | average-velocity formulation; 1-NFE FID 3.43 on ImageNet 256x256 |
| S7 | NVIDIA, Jetson AGX Orin series specifications | https://www.nvidia.com/en-us/autonomous-machines/embedded-systems/jetson-orin/ | `snapshots/S7-nvidia-jetson-orin.md` | Orin NX 16GB 100 TOPS / 102.4 GB/s / 10-40 W; AGX Orin 64GB 275 TOPS / 204.8 GB/s / 15-60 W |
| S8 | NVIDIA, Jetson Thor series specifications | https://www.nvidia.com/en-us/autonomous-machines/embedded-systems/jetson-thor/ | `snapshots/S8-nvidia-jetson-thor.md` | T5000 2070 FP4 TFLOPS (sparse) / 128 GB / 273 GB/s / 40-130 W; CAN and camera I/O |
| S9 | 테슬라 리얼리티뷰 따라하기 (WikiDocs book 22323), table of contents | https://wikidocs.net/book/22323 | `snapshots/S9-wikidocs-toc.md` | the book's structure: three reproduction tracks, measurement chapters, gap analysis |
| S10 | 테슬라 리얼리티뷰 따라하기, 01-2 UVE · MeanFlow · autoregressive chunks | https://wikidocs.net/498612 | `snapshots/S10-wikidocs-01-2.md` | the 4-cycle / 222 ms arithmetic, exposure bias, the "a few to tens of TOPS" conversion and its caveat |
| S11 | 테슬라 리얼리티뷰 따라하기, 01-4 open-source plan, three tracks | https://wikidocs.net/498614 | `snapshots/S11-wikidocs-01-4.md` | functional vs structural reproduction, chunk-time formula, CARLA vs 3DGS pseudo-GT |
| S12 | 테슬라 리얼리티뷰 따라하기, 05-3 vision encoder substitution | https://wikidocs.net/498635 | `snapshots/S12-wikidocs-05-3.md` | DINOv2-S 9.5 ms for 6 cameras on RTX 3090; 2,688 condition tokens vs 144 render tokens |
| S13 | 테슬라 리얼리티뷰 따라하기, 05-5 MeanFlow lab | https://wikidocs.net/498637 | `snapshots/S13-wikidocs-05-5.md` | NFE 2 vs NFE 4 parity; 20 s rollout results |
| S14 | 테슬라 리얼리티뷰 따라하기, 07-1 RTX 3090 inference optimization | https://wikidocs.net/498643 | `snapshots/S14-wikidocs-07-1.md` | 101.7 ms -> 26.4 ms per chunk; CUDA graphs 8.2x; TensorRT 12.7x; INT8 no gain at this size; TAESD 40 -> 5.6 ms |
| S15 | 테슬라 리얼리티뷰 따라하기, 08-2 final comparison and gaps | https://wikidocs.net/498647 | `snapshots/S15-wikidocs-08-2.md` | RQ answers; 22x smaller model; 3.6x lower temporal resolution; long-horizon instability; generalization failure |

## Notes on source quality

- S1, S2 and S4 are independent write-ups of the same two Musk posts. S2 and S1 quote the posts in full, which is why the figures are reproducible across them. Tesla has published no paper and no specification.
- Only the claim-bearing passages are reproduced, not the articles. That is deliberate: this is a public
  repository and a quotation for review is not a redistribution licence.
- S3 is a news analysis. Its TOPS figure for AI4 is explicitly an estimate ("roughly 100 to 150 TOPS across both chips") and must be read as such.
- S10-S15 are a living, self-published book. It marks its own numbers as "실측" (measured on one RTX 3090) or "[참고]" (still a plan). Both kinds are kept separate in `claims.md`.
- S7 and S8 are vendor specification pages. TOPS figures from vendors are peak numbers for a precision the vendor chooses; they are not a measured throughput for any particular model.
