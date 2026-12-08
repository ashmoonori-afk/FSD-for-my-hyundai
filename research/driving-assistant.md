# Driving-assistant research (T1)

The display tier (T0) needed one question answered: can a car computer paint a picture. The
assistant tier (T1) needs a different one: can a retrofit *know where it is, what is ahead, and what
to command*, with sensors that were not designed together. This document records what the open-source
projects answer, and what this project takes or refuses.

## openpilot (MIT, commaai) — the reference architecture

Read at `master` on 2026-12-08 (O9). What it actually does, from its own source:

- **Localisation is a Kalman filter over a single-track vehicle model**, not a dead-reckoning chain.
  `selfdrive/locationd/models/car_kf.py` keeps a state of `[stiffness, steer_ratio, angle_offset,
  angle_offset_fast, vx, vy, yaw_rate, steer_angle, road_roll]` and drives it with the linearised
  single-track lateral-dynamics equations from Guiggiani, *The Science of Vehicle Dynamics*.
  Observations include GPS in NED, odometric speed, gyro, GPS velocity, ECEF position and velocity,
  camera-odometry translation and rotation, lane points and IMU euler angles.
- **Lateral control converts a desired curvature into a steering angle, then a PID with torque
  feed-forward** closes the loop (`latcontrol_pid.py`): `angle_des = degrees(steer_from_curvature(...))`,
  `error = angle_des - steeringAngleDeg`, `output = pid(error, feedforward=ff)`. The integrator is
  frozen when the driver touches the wheel, when speed is under 5 m/s, or when the safety layer
  limits steering.
- **Longitudinal control is a state machine (off / stopping / pid) around a PID on acceleration**
  (`longcontrol.py`), with the actuator limits supplied by the car interface.
- **Lane departure is a threshold function, not a model**: warning only above 31 mph, when a lane
  line is within 1.08 m of the camera centreline, when the lane-change probability exceeds 0.1, and
  never within 5 s of a blinker (`ldw.py`).
- **Actuation is gated by a separate safety microcontroller** (`panda`, MIT, O12) that enforces
  per-car limits and can cut the bus, independent of the main computer.

What this project takes: the *shape* — filter, then controller, then a hardware safety gate — and
the specific lessons that a filter beats dead reckoning, that feed-forward carries most of the
lateral signal, and that the safety layer must not be the application.

What it does not take: the per-car parameter tables (opendbc, MIT — usable, but they are for the cars
its community ported, not for ours), and the camera-only sensor set. openpilot has no lidar.

## OpenRocket (GPL-3.0) — a simulation reference, and a licence wall

OpenRocket is a model-rocketry aerodynamics and trajectory simulator: a Java/Swing application with a
6-DOF flight integrator, validated against published rocket data (O10).

- **Relevant**: its structure — separate *model*, *integrator*, *result* and *report* — is a good
  template for `tools/sim.mjs`, and its insistence on validating an integrator against a known
  trajectory is the habit this project copies in `tools/test.mjs`.
- **Not relevant**: the physics. A rocket has no tyres, no road, no lead vehicle. Nothing transfers.
- **Licence wall**: OpenRocket is GPL-3.0. This repository is MIT. No OpenRocket code may be copied
  here, and none is. If a future version wanted its integrator, the whole repository would have to
  become GPL-3.0-compatible — a decision this project declines.

Being honest about this one: it was named in the request as a reference, and the useful part of it is
methodological, not technical.

## Smali (baksmali/smali) — the easy-UI path for an Android head unit

Smali is the assembly language of Android's DEX bytecode; baksmali disassembles an APK and smali
reassembles it (O11). For a legacy car whose centre screen runs an old Android head unit, this is how
you would inspect what the OEM app draws, and how a modified build could be produced.

The useful role is **UI, not surgery**. A small APK of our own — a speed/alarm/limit card, the
generated view in a window, a settings page — can be side-loaded on an Android head unit far more
cheaply than fabricating a second panel, and baksmali is how you read the OEM launcher when you need
its layout, its activity names or the broadcasts it already listens for.

| use | verdict |
|---|---|
| write our own APK, draw our own UI | recommended |
| read OEM bytecode to match layout/intents | acceptable |
| patch and re-sign an OEM APK to draw into its screen | refused — breaks the signature chain, may brick the unit, outside every security approval |
| fabricate a second panel over HDMI/DSI | the fallback when the unit will not side-load |

Smali therefore appears in this repository as an *analysis* tool for the HMI integration note
(`docs/09-control.md` §6), never as a build step.

## Sensors this tier adds (and what each contributes)

| sensor | rate | what it fixes | failure mode it brings |
|---|---|---|---|
| forward camera (stereo or mono + lidar) | 30 Hz | lane geometry, lead-vehicle class | glare, rain, occlusion |
| surround cameras (4-8) | 30 Hz | the display tier and cut-in detection | sync skew, calibration drift |
| GNSS + IMU (O9's observation set) | 1 Hz / 100 Hz | absolute position, heading rate | multipath, tunnel, bias drift |
| wheel odometry (rear ABS rings via CAN) | 50 Hz | speed, distance in GNSS gaps | tyre radius change, slip |
| lidar (16-32 ch) | 10 Hz | range to leads, free-space, landmarks | rain/fog returns, cost, mounting |

The filter in `docs/08-fusion.md` fuses the middle three tightly and treats the camera and lidar as
measurement sources with their own noise, which is the same split openpilot uses (it just has no
lidar row).
