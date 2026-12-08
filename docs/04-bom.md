# 04 — Bill of materials

No prices are quoted. Retail prices for compute modules move weekly and differ by market, and a
number without a dated source would be a fabricated fact. Each line names a **class** instead
(`A` = must buy, `B` = choose one of the options, `C` = optional), what it must satisfy, and how to
verify the part before it goes in the car.

## Compute

| item | class | requirement | candidates | verify before install |
|---|---|---|---|---|
| compute module | A | ≥ 275 INT8 TOPS, ≥ 200 GB/s, 25-60 W, 2× CAN, ≥ 4 camera inputs | Jetson AGX Orin 64 GB; Jetson Thor T5000 | run `tools/budget.mjs` with the module's real numbers, then measure a dummy chunk on the module |
| carrier / dev kit | A | 12 V input, NVMe slot, HDMI, 2× CAN header, fan header | vendor dev kit | thermal soak at 60 W for 30 min in a 45 °C box |
| NVMe SSD | A | ≥ 1 TB, ≥ 1 DWPD endurance, 0-70 °C rated | any reputable OEM | write the 10-minute ring buffer continuously for 24 h |
| active cooler | A | ≥ 60 W dissipation at ≤ 0.35 °C/W, dust-filtered | 92 mm blower + duct | measure junction temperature at max ambient |

Do not select on peak TOPS alone: `evidence/budget-legacy-base.txt` shows Orin NX passing at the
assumed MFU while its latency verdict flips at the pessimistic end of the band (208 ms nominal, up to
347 ms), and Thor failing the 150 W rail. Pick on the pipeline column and its band.

## Sensing and vehicle taps (read-only)

Every number in this section is a requirement (a minimum or a limit to test against), not a measurement.

| item | class | requirement | candidates | verify |
|---|---|---|---|---|
| camera capture | B | 4× CVBS (NTSC/PAL) with per-frame hardware timestamps, or 2× USB3 UVC | 4-channel decoder bridge; UVC capture | drive 10 km and compare frame timestamps against GPS PPS drift |
| GPS + PPS | C | optional; 1PPS output, ≥ 5 Hz fix, cold start < 35 s | u-blox NEO-M9N class module | clock error < 1 ms after 60 s lock; without it, record the fallback mode and its drift |
| CAN interface | A | ISO 15765-4, **transmit path not populated** | MCP2515 + transceiver with TX pin lifted; or a read-only OBD dongle | bus-off test: inject a malformed write and confirm nothing leaves the box |
| camera harness | A | shielded coax, OEM connector pigtails, no cutting of factory loom | vehicle-specific | continuity and shield-to-ground test |

## Power

Requirements, not measurements; the acceptance test below is where the measurements happen.

| item | class | requirement | verify |
|---|---|---|---|
| DC-DC | A | 12 V → 19 V (or module-native), ≥ 200 W continuous, ≥ 90 % efficient, wide input 9-16 V | load test at 80 % for 1 h in a 60 °C chamber |
| fuse and holder | A | 15 A blade, ignition-switched | pull 20 A and confirm the fuse opens first |
| reverse-polarity and load-dump protection | A | ISO 7637-2 pulse 5a/5b survival | bench pulse test or a documented module rating |
| low-voltage cut | A | disconnect at 11.8 V, re-connect at 12.4 V, **with a 3-5 s debounce or a hold-up capacitor**: cranking drops to 8-9 V for a few hundred ms in winter, and an undebounced cut would power-cycle the box and corrupt the NVMe ring buffer at every start | simulate a weak battery and confirm the boot sequence |
| standby path | A | < 0.5 W at rest | measure at the battery terminal with a clamp meter |

## Display

| item | class | requirement | verify |
|---|---|---|---|
| panel | B | 1280×720 or better, HDMI 2.0 or MIPI-DSI, ≥ 700 cd/m², matte | sunlight readability at noon |
| mount | A | passenger or parked viewing only, no driver sightline | photograph the driver's eye box (`06-safety-legal.md`) |
| HDMI/DSI cable | A | locking connector, ≥ 1 m, shielded | vibration test on a rough road |

## Enclosure and installation

Requirements, not measurements.

| item | class | requirement |
|---|---|---|
| enclosure | A | IP54, aluminium or steel, serviceable lid, cable glands |
| vibration mounts | A | rubber isolators rated for 5-200 Hz |
| wiring | A | 2.5 mm² minimum for the 15 A feed, fused at the battery end |
| temperature sensors | A | two NTC probes: intake and heatsink |

## What is explicitly not in the BOM

- No new cameras. The design is compute-only; adding a surround rig changes the project
  (`02-limits.md` L1).
- No steering, braking or throttle interface of any kind.
- No cellular router unless map/tile prefetch is implemented; the network is never a control path.

## Acceptance test before the first drive

Each step is a requirement with its own pass condition.

1. `node tools/budget.mjs --config configs/legacy-base.json` with the real module numbers.
2. 30-minute thermal soak at the module's configured power in a 45 °C enclosure.
3. Camera timestamp drift against PPS over 30 minutes.
4. CAN read-only proof: TX disabled, bus-off test passed.
5. Low-voltage cut and ignition-off shutdown observed at the battery terminal.
6. Degradation ladder walked by hand: L0 → L4 → L0, with each trigger logged.
