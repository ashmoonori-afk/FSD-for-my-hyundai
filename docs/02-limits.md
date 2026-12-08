# 02 — Limits, causes, and what can actually be done

The retrofit assumption is strict: **compute is added, nothing in the car's drivetrain, steering,
braking or factory sensors is replaced.** Tapping an existing camera line or the OBD-II port is
allowed read-only. That assumption is what makes the limit list below honest — most of what breaks
is not the GPU.

`status` values: `mitigated` (workable with the named measure), `partial` (works degraded),
`accepted` (a documented consequence of the scope), `blocked` (cannot be fixed inside compute-only).

| id | limit | cause | evidence | mitigation | confidence | status |
|----|-------|-------|----------|------------|------------|--------|
| L1 | No 8-camera surround rig | the car predates ADAS cameras; Tesla's UVE eats 8 views | S1 S5 (8 cameras), S12 (background: 6-camera substitute) | use whatever the car has (rear, front dashcam, OEM 360 if present) and design for 1-4 views; hybrid renderer tolerates sparse views better than pure NVS | high | partial |
| L2 | Camera geometry is wrong for the job | a reversing camera is typically ~0.3 MP at 60-120° H FOV and is mounted to look down and back, not up; the exact figures are not published for a factory unit | S1 S2 (cameras look outward from about a metre), measure the unit | model conditioned on *your* camera set; accept a rear-quarter drone view rather than a full orbit | medium | partial |
| L3 | No common time base | analog NTSC/composite capture, no PTP, unknown frame phase | S1 (18 Hz feature clock), S10 (background: 222 ms cadence arithmetic) | per-frame capture timestamps at the capture card + GPS PPS discipline; treat inter-camera skew as a known error term, not zero | high | partial |
| L4 | No factory extrinsics | factory calibration is not published and the camera was not mounted for this purpose | measure the unit; no public extrinsic for a factory camera | self-calibration: checkerboard once, then online refinement from driving (feature tracks + vehicle motion); 0.5° error is ~17 cm at 20 m | medium | mitigated |
| L5 | Weak ego motion | no wheel-level IMU access on many legacy cars | S5 (camera placement reconstruction) | OBD-II wheel speed + yaw rate at 10-20 Hz, fused with visual odometry; low-speed parking needs the visual term | medium | partial |
| L6 | Compute ceiling | the display model alone is estimated at a few-to-tens of TOPS INT8 on AI4 | S3; C13 (background) | pick the SoC class from the budget tool, not from the peak TOPS number; plan for 640x360 not 1080p | high | mitigated |
| L7 | Memory bandwidth | Musk names bandwidth, not TOPS, as the constraint; AI4 ~224 GB/s | C14, S3 | keep the model in LPDDR-resident quantised form, keep the chunk in cache, avoid per-frame host copies | high | mitigated |
| L8 | Pixel scaling | cost tracks output pixels x frames and attention tracks tokens squared; 1080p needs ~84x the per-chunk compute of 512x288 (172 vs 2.05 TFLOP) | `evidence/budget-panel-native.txt` | render at 480x270-640x360 and upscale; render static geometry once, generate only dynamic regions | high | mitigated |
| L9 | Latency and chunk buffering | under per-frame conditioning a chunk finishes only after its last input, so its first frame is already (N−1)/fps old — an assumption of this design, not a Tesla statement | S10 (background: raises buffering only as a possibility), C09 | 4-frame chunks at 24 fps, two-chunk pipeline, predict ego motion forward, interleave fresher features (Tesla's own 35% idea) | medium | partial |
| L10 | Drift and hallucination | autoregressive seeding + no ground truth for unseen surfaces | design inference; see `03-architecture.md` §5 | hybrid render (baked geometry anchors), confidence mask, rollout training (Self-Forcing), hard reset from a reconstructed frame every N chunks | medium | partial |
| L11 | No drone-view ground truth | no camera ever filmed your car from above | design inference; S11 (background), S15 (background) | bootstrap: drive, reconstruct with 3DGS, render the drone view, train on that pair; mix CARLA sim GT for geometry | medium | mitigated |
| L12 | 12 V power budget | one battery, one alternator, no HV tap on a legacy car | not a cited figure: measured at the battery terminal per `04-bom.md` acceptance test | 12 V->19 V 200 W DC-DC, ignition sense, low-voltage cut at 11.8 V, <0.5 W standby | high | mitigated |
| L13 | Thermal | a sealed cabin in summer reaches 60-70 °C, which is a measurement on the vehicle, not a published figure; no coolant loop exists for a retrofit box | S8 (130 W module), measure cabin ambient | trunk-mount near the OEM amplifier with a ducted blower; derate above 70 °C ambient; throttle render before throttling clocks | medium | partial |
| L14 | Display legality and distraction | road law restricts video visible to the driver while driving; the retrofit has no type approval | see `06-safety-legal.md`, jurisdiction list | rear-seat or passenger display; parked-only demo mode; driver view requires legal review and a lockout | high | partial |
| L15 | No actuation | steering, braking and throttle are on the car's own network and are not writable by a retrofit | scope definition | display and advisory only; the product statement says so; closed loop is a different project on a car with an open by-wire interface | high | blocked |
| L16 | Attack surface | a network-connected box on the CAN bus is a safety-relevant computer | UN R155/R156 in `06-safety-legal.md` | read-only CAN transceiver (hardware, no TX pin), no OTA of the renderer without signature, separate power domain | high | mitigated |
| L17 | Liability | a generated picture that a driver trusts is a product claim | S1 (trust discussion) | "observed vs inferred" overlay, evidence meter, no safety claim in README or UI | medium | accepted |

## The three mitigations that carry the design

### M1 — Hybrid rendering instead of pure generation

Generate only what cannot be cheaply known. The static world (kerbs, buildings, lane paint) is
reconstructed once from your own drives with 3DGS and rendered analytically at high resolution for
almost nothing. The generator handles dynamic actors and disocclusions — the small, hard part.
The intent overlay (path ribbon, chevrons, target box) is drawn analytically with the same virtual
camera pose and depth-tested against the baked geometry.

Why it works: it moves most pixels off the expensive path, and it gives the generator an anchor, so
a drifting seed cannot repaint the street. It is also the only route that survives the L8 pixel wall.

Cost: the baked layer needs rebuilding per route (minutes per km on a desktop, cached offline), and
it is stale where the world changed. Staleness is detected by comparing the render against the
camera's own features and falling back to generation for the changed tile.

### M2 — Make "invented" visible

Compute a per-tile support score from how many camera rays actually saw that tile, and render
unsupported regions desaturated or hatched. This is a cheap, honest answer to the trust problem:
the driver can tell a measured kerb from an invented one. It also gives the fallback policy a
trigger — if more than X% of the frame is invented, drop to the vector view.

### M3 — The degradation ladder

Every stage reports a health signal (camera alive, P95 latency, temperature, invented-pixel ratio).
The supervisor steps down a fixed ladder: full generation → half-rate generation with upscale →
baked 3DGS plus overlay → vector view (2020 style) → off with a plain message. The display never
trades away correctness for frames, because the thing on screen is the only thing the driver has.

## What is deliberately out of scope

- Level 2/3 driving assistance of any kind. The retrofit cannot steer, and pretending otherwise is
  the one failure mode that hurts people.
- Homologation. A public repository can document a design; it cannot type-approve a product.
- Real-time performance claims on unseen hardware. Every number in this repo is either cited or
  produced by `tools/budget.mjs` from a stated model, and the model is printed with the result.
