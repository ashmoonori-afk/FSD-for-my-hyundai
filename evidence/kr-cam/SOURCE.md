# Korean onboard footage used for calibration

- **File**: `2020-04-16 원주시 도로주행.webm` (Wonju, Republic of Korea, 2020-04-16)
- **Source**: Wikimedia Commons, `https://commons.wikimedia.org/wiki/File:2020-04-16_원주시_도로주행.webm`
- **Licence**: CC0 (public domain dedication), verified through the Commons API on 2026-12-08
- **What is kept**: one frame (`frame-60-keep.png`, 854×480, t = 60 s) and the measurements below.
  The 22 MB video is not committed.
- **Why**: the simulator's lane-detection noise regimes should be anchored to a real Korean road
  scene rather than invented. The frame is dusk, in traffic, with a car ahead — i.e. the degraded
  case, which is the one that decides whether the controller is stable.

| frame | mean luminance | contrast (σ) | gradient p50 | gradient p95 |
|---|---|---|---|---|
| t = 5 s | 111.3 | 63.6 | 0.50 | 16.0 |
| t = 30 s | 121.4 | 58.5 | 0.71 | 14.0 |
| t = 60 s | 119.7 | 68.8 | 1.41 | 27.3 |
| t = 90 s | 126.4 | 69.1 | 1.00 | 18.6 |
| t = 120 s | 135.7 | 70.8 | 1.41 | 27.3 |

A clear midday road gives gradient p95 well above 40 in the lower-centre band; this clip peaks at 27,
which is why it is labelled the degraded regime.
