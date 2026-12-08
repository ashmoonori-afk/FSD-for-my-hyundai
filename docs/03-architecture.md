# 03 — System architecture

Design target: a legacy car (pre-software-defined, no ADAS compute) gains a **display** that
generates a drone-view of its surroundings from the cameras it already has, plus an analytic
intent overlay. Nothing on the car's steering, braking, powertrain or factory ECUs is written to.

Everything numeric here comes from `tools/budget.mjs`, whose output is checked in under
`evidence/budget-*.txt`. The model is printed with the result and is a first-order estimate, not
a measurement. There is no borrowed benchmark in it: every number is computed from the model shape in
`configs/`, with the assumed MFU printed beside the result and swept ±2× (`01-research.md` §6). A
verdict that flips inside that band is reported as a band, not a verdict.

## 1. Block diagram

Every rate and budget shown below is either a design parameter or a value printed by `evidence/budget-legacy-base.txt`.

![Architecture](../diagrams/architecture.svg)

```
                        ┌────────────── 12 V ──────────────┐
                        │  B+ fused 15 A   ACC sense        │
                        │  DC-DC 12→19 V 200 W, ISO 7637-2  │
                        └───────────────┬──────────────────┘
                                        │
  car cameras (existing)                │
  rear CVBS ─┐                          ▼
  front UVC ─┤   ┌─────────────────────────────────────────────────┐
  mirror×2 ──┴──▶│  CAPTURE  4ch, hw timestamps, ring buffer 1 s   │
                 │     │                                           │
  GPS PPS ──────▶│  TIME BASE  pps-disciplined monotonic clock     │
  CAN (read) ───▶│  VEHICLE    wheel speed, yaw rate, gear, brake  │
                 └─────┬───────────────────────────────────────────┘
                       ▼
        ┌──────────────┴───────────────┐
        │  ENCODER  DINOv2-S, 15 Hz    │  2,688 tokens → compressed to 256
        └──────────────┬───────────────┘
                       ▼
        ┌──────────────┴───────────────┐      ┌──────────────────────────┐
        │  GENERATOR  conditional      │◀─────│  BAKED SCENE  3DGS tiles │
        │  MeanFlow DiT, 48M, NFE 2    │      │  per route, offline      │
        │  chunk 8 @ 512×288           │      │  rebuilt on drift        │
        └──────────────┬───────────────┘      └──────────┬───────────────┘
                       ▼                                 ▼
        ┌──────────────┴─────────────────────────────────┴───────────┐
        │  COMPOSITOR  virtual camera pose, depth test, upscale,     │
        │  path ribbon / chevrons / target box, observed-vs-inferred │
        └──────────────┬─────────────────────────────────────────────┘
                       ▼
        ┌──────────────┴───────────────┐
        │  DISPLAY  1280×720 panel     │
        │  HDMI 2.0 / MIPI-DSI         │
        └──────────────────────────────┘

        SUPERVISOR (always on): health, thermal, latency P95, invented-pixel
        ratio → degradation ladder (L0..L4, §6)
```

## 2. Interfaces

| interface | physical | protocol | rate (design parameter unless noted) | contract |
|---|---|---|---|---|
| camera in | CVBS ×4 or USB3 UVC ×2 | NTSC/PAL or UVC | 30 fps | each frame carries a capture timestamp taken in the capture driver, not at the consumer |
| time | GPS module with PPS (**optional**) | UART + 1PPS | 1 Hz discipline | with GPS: monotonic clock error < 1 ms after 60 s lock. Without it: OBD wheel speed + visual odometry only, clock error grows at the crystal's drift (~50 ppm, about 3 s/day) and every frame carries that uncertainty |
| vehicle | OBD-II port | ISO 15765-4 CAN 500 kbps | 10-20 Hz | **read-only**: transceiver with TX disabled; whitelist of PIDs only |
| display | HDMI 2.0 or MIPI-DSI | — | 60 Hz panel, 24-30 Hz content | compositor always outputs a frame; stale frames are marked, never blanked silently |
| power | 12 V B+ and ACC | — | — | 15 A blade fuse, reverse-polarity MOSFET, load-dump clamp, low-voltage cut at 11.8 V |
| storage | NVMe | PCIe | 1 TB | ring buffer for the last 10 min at 4 cameras, 720p, H.264 |
| network | optional LTE/Wi-Fi | — | best effort | map/tile fetch only; no inbound control channel |

The CAN interface deserves its own rule: the transceiver is populated without its transmit path,
so a software bug cannot put a frame on the bus. This is a hardware guarantee, not a policy.

The GPS receiver is the only added sensor, and it is optional. Without it the time base falls back
to the CPU's monotonic clock plus OBD wheel speed, which is enough for single-camera rendering and
not enough for multi-camera triangulation. The design says which mode it is in on the supervisor
line, so a degraded time base is never mistaken for a good one.

## 3. Latency budget

Model output (not a measurement) for the base configuration (512×288 generated layer, 8-frame chunks,
NFE 2, AGX Orin 64 GB), from `evidence/budget-legacy-base.txt`:

Every stage is computed from its own parameters by `tools/budget.mjs`; the only borrowed number in
the table is the exposure period, which comes from the camera's own frame rate.

| stage | ms | how it is computed |
|---|---|---|
| exposure + frame wait | 33.3 | 1000 / 30 fps |
| capture + transport | 8.0 | design parameter |
| preprocess (undistort, resize) | 4.0 | design parameter |
| encoder (ViT-S, 2 cameras at 15 Hz) | 4.8 | 2·P·T / (MFU · peak) |
| condition + token compression | 2.0 | design parameter |
| generator chunk (linear + attention) | 40.4 | (2·P·T + 4·L·d·T²)·NFE / (MFU · peak) |
| decoder (conv upsampler) | 4.4 | 2·P·latent cells·touches / (MFU · peak) |
| overlay composite | 4.0 | design parameter |
| scan-out + panel | 20.0 | design parameter |
| **total** | **121** | target < 250 ms — PASS at MFU 0.15 (band 0.075-0.3 → 96-171 ms) |

Two numbers, not one:

- **Pipeline latency 121 ms** (this table) — the time from the newest camera frame used to the photons for the
  newest frame of the chunk.
- **Information age ~300 ms mean, ~450 ms worst** — because with per-frame conditioning a frame
  waits in a chunk until the chunk is played. That contract is an assumption of this design, not a
  Tesla disclosure (`01-research.md` §2); the tool prints the resulting `chunkAgeMs` = `(chunk_frames − 1) / fps`
  = 292 ms at 24 fps. This is the number that matters when a driver taps the screen.

For comparison, hands-on reviews of Tesla's own implementation report about one second (C21 (background), a press report rather than a measurement). The
retrofit wins on latency by rendering a *smaller, less complete* picture — that is the trade the
pixel wall forces.

## 4. Compute budget and the pixel wall

**Peak convention.** NVIDIA publishes "AI TOPS" with sparsity, and every candidate here uses that
convention. There is no measured anchor: every time is the config's arithmetic divided by an assumed
MFU. `--dense` halves every peak; that is a different absolute assumption and it changes verdicts —
in `evidence/budget-dense.txt` Orin NX fails latency at 347 ms. The tool also re-runs every check at
both ends of the MFU band and prints any verdict that flips. A candidate whose vendor publishes no INT8
figure (Thor) is marked `*` in the table and carries its derivation in the config note.

"fps" below is the sustained rate with encoder, generator and decoder run back to back on one module;
"rail" is module plus peripherals after DC-DC loss, checked against the 150 W ceiling in `00-scope.md`.

`evidence/budget-legacy-base.txt`, generated layer 512×288 @ 24 fps, 8-frame chunks, NFE 2:

| hardware | chunk | fps | pipeline | rail | verdict |
|---|---|---|---|---|---|
| Orin NX 16 GB | 111 ms | 59 | 208 ms | 42 W | PASS; latency flips inside the MFU band |
| AGX Orin 64 GB | 40 ms | 161 | 121 ms | 82 W | PASS |
| Thor T5000 | 22 ms | 303 | 98 ms | 161 W | FAIL thermal (needs 0.18 °C/W at 130 W), FAIL power |

`evidence/budget-legacy-thor.txt`, four cameras, 640×360 @ 30 fps, 4-frame chunks, NFE 1: AGX Orin
15 ms chunk and 89 ms pipeline, PASS; Thor 8 ms and 79 ms, FAIL power (166 W on the rail).

`evidence/budget-panel-native.txt`, the naive design — generate 1920×1080 @ 30 fps directly:

| hardware | chunk | fps | pipeline | verdict |
|---|---|---|---|---|
| AGX Orin 64 GB | 4112 ms | 1.9 | 4249 ms | FAIL fps, latency |
| Thor T5000 | 2187 ms | 3.6 | 2293 ms | FAIL fps, latency, thermal, power |
| RTX 5090 (bench only) | 540 ms | 15 | 620 ms | FAIL fps, latency, thermal, power (667 W) |

The wall is arithmetic and it bites twice. Cost grows with output pixels × frames, and the attention
term grows with the square of the token count: at 512×288×8 the generator is 1.67 TFLOP per chunk,
while at 1920×1080×8 the same model needs 12.5 TFLOP of linear work plus **157 TFLOP of attention**
for 65,280 tokens over two evaluations. On AGX Orin one chunk takes 4.1 s against the 267 ms that 8
frames at 30 fps allow (about 15× over), and even a 575 W desktop card only reaches 15 fps.
The conclusion is not "buy a bigger GPU" — it is "do not generate pixels you can compute".

## 5. Hybrid renderer — the design that fits the budget

Three layers, composited in one virtual camera:

1. **Baked static world (cheap, high-res).** 3D Gaussian splats reconstructed offline from your own
   drives, tiled by GPS cell, rendered at panel resolution. Cost is fill-rate, not parameters.
   Rebuilt when the camera disagrees with the render beyond a threshold (new building, roadworks).
2. **Generated dynamic layer (expensive, low-res).** The MeanFlow DiT at 512×288, upscaled with a
   cheap edge-aware upscaler. Only actors and disocclusions that the baked layer cannot supply are
   used from this layer; where the baked layer is confident, it wins.
3. **Analytic intent overlay.** Path ribbon, chevrons, target box, subject boxes — drawn by the
   compositor with the same virtual pose and a depth test against the baked depth. Sharp at native
   resolution, and honest: it is the plan, not the world.

Why this is the right trade: the generator's failure modes (drift, invented texture) live in the
static world, and the baked layer is exactly the static world. The generated layer only has to be
right about things that move, which is where the camera features are strongest.

Cost accounting (design estimate, measured in E5): layer 1 is ~0.5-2 ms per frame on the module's
GPU at 720p (fill-rate bound); layer 2 is the 40 ms chunk from `evidence/budget-legacy-base.txt`; layer 3 is
under 2 ms.

## 6. Degradation ladder

The supervisor owns five states and moves between them on named triggers, never on a hunch. The
220 ms and 30 % thresholds are design parameters chosen to sit below the 250 ms budget and above the
frame where a quarter of the picture is invented.

| state | what is shown | enters when |
|---|---|---|
| L0 | hybrid, generated + baked, 24-30 fps | nominal |
| L1 | generated at half rate, upscaled, baked at full rate | pipeline P95 > 220 ms or chunk capacity < display fps |
| L2 | baked 3DGS + analytic overlay only | invented-pixel ratio > 30% or generator fault |
| L3 | vector view (objects, lanes, path) | baked layer stale for > 50 m or camera fault |
| L4 | "display unavailable" card | thermal limit, watchdog, or two consecutive faults |

Every transition is logged with the trigger value and shown once in the corner of the screen, so
the driver can tell a degraded picture from a confident one.

## 7. What the supervisor measures

- per-camera frame age and dropout
- inter-camera skew (measured, not assumed)
- encoder → generator queue depth
- chunk render time P50/P95
- invented-pixel ratio (fraction of the frame with no camera support)
- module temperature and the derated clock
- CAN freshness (wheel speed age)

These are the inputs to the ladder, and they are also the experiment log for `07-roadmap.md`.

## 8. Deployment shape

The module is a sealed box in the boot, near the factory amplifier, with:

- 12 V feed through a 15 A fuse and an ignition-sense relay
- a ducted 92 mm blower pulling cabin air, exhausted to the boot
- the panel on HDMI 2.0, dash-mounted only for a passenger or parked use (`06-safety-legal.md`) [R1]
- a service USB-C port behind a trim panel, never exposed while driving

Weight budget: module ~1.2 kg, heatsink 0.8 kg, wiring 0.5 kg, panel 0.6 kg — under 5 kg, which
matters because a legacy car's payload and mounting points were never designed for it.
