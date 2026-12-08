# Open-source ledger

Every algorithm this design uses comes from a repository here. Each row records the licence and the
commit that was current on 2026-12-08, so a build can pin exactly what was reviewed. A row that says
`unpinned` was read at a moving branch; pin it before building on it.

| id | what we take | repository | licence | pinned commit | how it is used |
|----|--------------|------------|---------|---------------|----------------|
| O1 | MeanFlow / iMF: the average-velocity objective and one-step sampling | https://github.com/Lyy-iiis/imeanflow (official iMF) | MIT | bf60cd7 | the training objective and the sampler in `docs/05` §4 |
| O2 | MeanFlow in PyTorch, for the port we would actually run | https://github.com/haidog-yaqub/MeanFlow | MIT | 787c240 | reference implementation to port; not vendored |
| O3 | DINOv2: self-supervised ViT features (the UVE substitute) | https://github.com/facebookresearch/dinov2 | Apache-2.0 | 7764ea0 | frozen encoder; weights fetched at build time |
| O4 | SigLIP 2 / big_vision: the second encoder candidate | https://github.com/google-research/big_vision | Apache-2.0 | 7f662ce | benchmark against O3, not shipped by default |
| O5 | TAESD: tiny autoencoder decoder | https://github.com/madebyollin/taesd | MIT | fdbae2d | the decoder stage in `docs/03` §3 |
| O6 | gsplat: CUDA Gaussian-splat rasteriser | https://github.com/nerfstudio-project/gsplat | Apache-2.0 | 512d366 | the baked static layer in `docs/03` §5 |
| O7 | nuScenes devkit: evaluation data and calibration tooling | https://github.com/nutonomy/nuscenes-devkit | **NOASSERTION** (dataset terms are non-commercial) | b40adc4 | evaluation only; never shipped, never used to train a product |
| O8 | ONNX Runtime: the deployment runtime for the quantised graph | https://github.com/microsoft/onnxruntime | MIT | 103bddc | inference on the module |
| O9 | openpilot: Kalman localisation, lateral/longitudinal control, lane-departure logic | https://github.com/commaai/openpilot | MIT | unpinned (master, read 2026-12-08) | the architecture of `docs/08` and `docs/09`; no code copied |
| O10 | OpenRocket: simulation architecture and validation habit | https://github.com/openrocket/openrocket | **GPL-3.0** | unpinned (unstable, read 2026-12-08) | reference only — GPL is incompatible with this MIT repo; no code taken |
| O11 | baksmali/smali: Android DEX analysis | https://github.com/JesusFreke/smali | NOASSERTION (see repo) | unpinned | offline analysis of a head unit, never a build step |
| O12 | panda: the hardware safety layer | https://github.com/commaai/panda | MIT | unpinned (master, read 2026-12-08) | the safety-gate pattern in `docs/10` |
| O13 | opendbc: per-car CAN definitions | https://github.com/commaai/opendbc | MIT | unpinned (master, read 2026-12-08) | the shape of the car interface; our car still needs its own DBC |
| O14 | JEPA: joint-embedding predictive architectures | https://github.com/facebookresearch/jepa | NOASSERTION (see repo) | 51c59d5 | evaluated as a perception upgrade; not adopted (docs/13 §3) |
| O15 | OpenVLA: an open vision-language-action policy | https://github.com/openvla/openvla | MIT | c8f03f4 | named as the policy alternative to Stanley; not adopted |
| O16 | LIO-SAM: lidar-inertial odometry and mapping | https://github.com/TixiaoShan/LIO-SAM | BSD-3-Clause | 0be1fbe | the GNSS-denied fallback in docs/13 §2 |
| O18 | Autoware Universe: full-stack ADAS/AD reference | https://github.com/autowarefoundation/autoware_universe | Apache-2.0 | 0c00557 | compared in research/open-source-driving.md §2; no code taken |
| O19 | Apollo: full-stack AD reference | https://github.com/ApolloAuto/apollo | Apache-2.0 | d53aa3d | map-ROI and sparse-pillar patterns, research/open-source-driving.md §2 |
| O20 | torchao: quantisation for PyTorch | https://github.com/pytorch/ao | BSD-3-Clause | 5832496 | INT4/FP8 savings cited in research/open-source-driving.md §3 |
| O21 | ToMe: token merging | https://github.com/facebookresearch/ToMe | CC BY-NC 4.0 | af95e4b | NOT usable in a commercial retrofit; the MIT reimplementation `tomesd` is |
| O22 | tomesd: token merging for diffusion | https://github.com/dbolya/tomesd | MIT | 27a14a3 | the licence-clean token-merging path |
| O23 | Sana: few-step diffusion | https://github.com/NVlabs/Sana | Apache-2.0 | f348d41 | the distillation target shape |
| O24 | NVIDIA Model Optimizer: pruning and quantisation | https://github.com/NVIDIA/Model-Optimizer | Apache-2.0 | aed25ca | the pruning ceiling cited in §3 |
| O17 | TypeSafe "System One" models (Jev): calibrated, typed decisions — adapter only; the model is a hosted service described at https://typesafe.ai/blog/introducing-system-one-models-and-jev | https://github.com/typesafe-ai/system-one-adapter-python | MIT | e1d4cc9 | evaluated as a judgment layer, not a perception or control component (docs/13 §3) |

## Licences that constrain what this project may become

- **O7 is evaluation-only.** The nuScenes devkit is not OSI-licensed and the dataset carries
  non-commercial terms. Any model trained on it stays a research artefact. The design therefore
  treats public datasets as an *evaluation* set, and the training set as data the owner collects.
- **The original 3D Gaussian Splatting repository** (`graphdeco-inria/gaussian-splatting`) is
  research-only (NOASSERTION, non-commercial). This project uses **gsplat (O6, Apache-2.0)** instead,
  which matters if the work ever leaves the driveway.
- **PyTorch** (`pytorch/pytorch`) reports NOASSERTION on GitHub; its licence is BSD-3-Clause-style.
  Read `LICENSE` in the pin before shipping.
- NVIDIA TensorRT and CUDA are free to use but proprietary; the deployment path here is ONNX
  Runtime (O8) so the design does not depend on them.

## What is *not* from open source, and is therefore ours to justify

- the architecture (which stages exist, their interfaces, the degradation ladder);
- the hybrid rendering split (baked static layer + generated dynamic layer + analytic overlay);
- every number in `tools/budget.mjs`, which is arithmetic on the config;
- the safety argument and the legal reading in `docs/06`.

Those are design decisions, and the documents say so where they appear. They are not cited to a
paper or a book, because there is nothing to cite: they are this project's proposal.
