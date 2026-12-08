<!-- excerpt: https://locsic.com/thinking/fsd-v15-reality-view/
     fetched: 2026-12-08 (KST)
     note: short quotations of the passages this project relies on. Full text is not redistributed; fetch the URL.
     copyright remains with the publisher. -->

Musk’s account, per this teardown: the recent feature sequence of the Universal Vision Encoder (UVE) feeds two paths — one into a roughly 3-billion-parameter driving-action model, the other into a roughly 1-billion-parameter display-generation model.

"The generator uses conditional mean flow to denoise a previous rendering": the previous Reality View frame is noised and becomes the next chunk's seed, conditioned on recent UVE features.

Musk gives three numbers: UVE features update at 18 Hz; about half an AI4 TRIP spreads each generation across four UVE cycles; each produces 8 frames played at 36 fps. 4/18 s and 8/36 s are both about 222 ms.

SemiAnalysis, quoted by the teardown: AI4's per-SoC memory bandwidth is about 224 GB/s, roughly 3.3x the previous generation, and the bandwidth, not the TOPS, is what bounds a bigger model.

The article estimates one TRIP at roughly 20 TOPS INT8 from the published MAC count and clock, and notes that halving it gives the Reality View budget — a hardware scale, not a measured model cost.
