# 10 — Actuation and the safety case for a retrofit that can steer

T0 could hurt someone by distraction. T1 can hurt someone by moving the wheel. This document is the
change of argument that buys, and the reasons the answer is still "no, not on a public road, not
without a manufacturer".

## 1. What changed

| | T0 display | T1 assistant |
|---|---|---|
| actuators | none | steering torque/angle, brake request, throttle request |
| sensor set | whatever the car had | + forward camera, surround cameras, GNSS+IMU, wheel odometry, lidar |
| failure that hurts | a driver trusting a wrong picture | a controller commanding a wrong action |
| standard of proof | "show your limits" | "prove the absence of unreasonable risk" |

T1 is a safety-related function. That sentence is not a formality: it means ISO 26262 applies, and a
retrofit assembled by one person cannot satisfy it. The honest framing is:

- **bench and closed-course work**: in scope as design work; this repository contains no hardware,
  firmware or vehicle interface for it;
- **public road**: out of scope until a manufacturer or an approved modifier owns the safety case.

## 2. Proposed safety properties — design decision, not implemented

Four properties are proposed for T1. **None of them is implemented or tested here.** There is no gate
firmware, no driver-override input, no supervisory state machine and no connected sensor; the
simulator gives the tracking controller the true pose and gives AEB a single simulated range
(`tools/sim.mjs`). The list is a requirement for future work, not a description of this code:

1. **A hardware gate, not an application gate.** The steering and brake commands leave the computer
   through a separate microcontroller that applies per-car limits and a watchdog, in the pattern
   openpilot uses (O12). If the main process hangs, the gate stops issuing, it does not wait for a
   message saying so.
2. **The estimator refuses before the controller asks.** Steering assist is inhibited when
   `trace(P_pos) > (3 m)²`, when the vision support is invented, or when two lane lines disagree by
   more than 4° (`08-fusion.md` §3, §5). A controller that never receives a bad state cannot emit a
   bad command.
3. **The driver always wins, in one frame.** Torque above 2 N·m on the wheel, or any brake press,
   takes the command to zero within 20 ms. Not "fades", not "asks": zero. `09-control.md` §3 uses
   the same contract; neither is implemented.
4. **Every command is bounded twice** — once by the controller's own clamp, once by the gate's
   per-car table. A software bug has to defeat both to move the car wrongly.

## 3. What the retrofit still cannot establish

| requirement | why a one-person retrofit cannot meet it | consequence |
|---|---|---|
| ISO 26262 ASIL assignment and evidence | needs a safety manager, a process, and years of records | no safety claim may be made |
| Actuator characterisation (steering torque vs angle, brake pressure vs decel) | needs a test rig per vehicle model | gains must be conservative and re-measured |
| Fail-operational redundancy | one compute box, one IMU | any single fault ends the function |
| Field data at scale | one car | no statistical argument about rare events |
| Type approval / EMC / cybersecurity certificate (R155, R156) | not available to an individual | public-road use is unlawful for the drive-by-wire part |

That table is the reason the README says T1 is a **research bench**, not a product.

## 4. The fault tree this design proposes to address — design decision, not implemented

```
loss of steering assist ─┬─ estimator invalid ─────────► inhibit (trace P, support mask)
                         ├─ controller saturated ──────► ramp to zero over 0.3 s
                         ├─ compute hang ──────────────► gate watchdog, 100 ms
                         └─ sensor dropout ────────────► downgrade to T0 display
loss of braking ─────────┬─ AEB false positive ───────► two-source confirmation (lidar + camera)
                         ├─ AEB false negative ───────► TTC on fused range, not on camera alone
                         └─ driver override ──────────► immediate, and logged
```

The "two-source confirmation" line is the one that would matter in practice: a brake request would be
issued only when the lidar range and the camera's lead-vehicle range agree within 1.5 m. That is a
requirement; the simulated AEB scene uses one range and does not test it. A hallucinated lead
in the generated picture cannot brake the car, because the generated picture is not an input to the
assistant at all — it is an output.

## 5. The alarm contract

- Every alarm is **latched for 3 s** so it is noticed, and re-armed only after the condition clears.
- Every alarm has a **silence control** that does not disable the underlying function (silence the
  chime, keep the braking).
- Every alarm logs `{ t, kind, values }` to the same ring buffer as the video, so a complaint about a
  false alarm can be checked against the data that produced it.

## 6. Legal position, restated for T1

The Korean road-traffic provision quoted in `06-safety-legal.md` (R1) constrains what the driver may
*see* while driving. T1 adds a second question — what the driver may *delegate* — and the answer in
every jurisdiction this project can check is: nothing, on a vehicle that has not been approved for it.
The design therefore treats every T1 actuator command as an **assist that the driver must be able to
override by reflex**, and restricts operation to a closed course until an owner other than this
repository takes the safety case.
