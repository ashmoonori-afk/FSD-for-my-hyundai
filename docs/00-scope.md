# 00 — Scope and assumptions

This repository is a **design**, not a product and not a build log. It answers one question:

> Given a legacy car whose cameras and wiring already exist, what compute, power, cooling, display
> and software would let it show a Tesla-Reality-View-style generated drone view — and where does
> that break?

## Two tiers

| tier | adds | can it move the car | where it may run |
|---|---|---|---|
| **T0 — display** | compute, power, cooling, panel, read-only taps | no | passenger or parked use |
| **T1 — assistant** | forward and surround cameras, lidar, GNSS/IMU, wheel odometry, steering and brake interfaces, alarms | yes, through a hardware gate | bench and closed course only |

Everything in T1 is in addition to T0; the display is not thrown away, it becomes the assistant's
HMI. `docs/10-actuation-safety.md` is the safety case, and it is the reason the tiers are separate.

## What "compute only" means here

Allowed, because it does not change how the car drives:

- a compute module, its storage, its power conversion, its cooling and the thermal probes inside
  that enclosure (they measure the computer, not the car);
- a display and its mount;
- **read-only** taps: the camera feeds the car already has, the OBD-II port, and (optionally) a GPS
  receiver for a time base. GPS is the one part that is a new sensor rather than a new computer; the
  design keeps it optional and names its fallback, so the compute-only claim does not depend on it.
- software.

Not allowed, and the reason the design stops where it stops:

- steering, braking, throttle, gear — no write path of any kind;
- replacing or adding surround cameras (that is a sensor project, not a compute project);
- any modification to factory ECUs or the factory loom.

If you add cameras, you are not doing this project any more; `02-limits.md` L1 explains what that
would change.

## Where the evidence comes from

Two sources only:

1. **arithmetic** — `tools/budget.mjs` computes every performance number from the model shape and the
   assumed MFU it prints, so a reader can redo it by hand;
2. **open-source code** — each algorithm is pinned to a repository, a licence and a commit in
   `research/open-source.md`.

Tesla's public statements appear as context for what is being designed against, and one secondary book
was read as background. Neither supplies a number used here, and the citation gate fails the build if a
document cites them as evidence.

## The three assumptions this design rests on

1. The car has at least one camera and an OBD-II port. Without both, there is no input and no ego
   motion, and the design reduces to a map-based picture.
2. The owner accepts that the picture is partly invented and that the display is not a safety
   feature. `06-safety-legal.md` is the contract for that.
3. The car's 12 V system can spare 150 W while running and less than 0.5 W at rest. `04-bom.md`
   includes the measurement that proves it on a specific car.

## Naming

"STF" in the request is read as the shared spatial-temporal feature trunk — UVE plus its two heads.
It is not a Tesla term (claim C31). Everything else uses Tesla's own disclosed names, and marks
what is inferred.

## How to read this repository

| you want | read |
|---|---|
| what Tesla disclosed and what is not known | [01 — research](01-research.md), [claims](../research/claims.md) |
| why a retrofit is hard | [02 — limits](02-limits.md) |
| the architecture and its numbers | [03 — architecture](03-architecture.md) |
| what to buy | [04 — BOM](04-bom.md) |
| the software and the data loop | [05 — software](05-software-pipeline.md) |
| safety, law, privacy | [06 — safety and law](06-safety-legal.md) |
| what to test first | [07 — roadmap](07-roadmap-and-experiments.md) |
| the receipts | [sources](../research/sources.md), [`../evidence/`](../evidence/) |
