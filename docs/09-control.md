# 09 — Control: steering, speed and the alarm equations

Everything here consumes the estimator in `08`. The equations are the ones implemented in
`tools/control.mjs`, and the numbers in the tables are `DEFAULT_PARAMS` in `tools/control.mjs`.

## 1. Lateral: Stanley, with curvature feed-forward

The path arrives as a sequence of points with a heading. At each step:

```
e        = cross-track error   (signed distance from the rear axle to the path)
ψ_e      = yaw_path − yaw      (heading error, wrapped to ±π)
δ_stanley = ψ_e + atan( k · e / (v + v_eps) )
δ_ff      = atan( L · κ )       (Ackermann feed-forward from path curvature κ, wheelbase L)
δ         = δ_stanley + δ_ff
δ_cmd     = clamp(δ, ±δ_max)
```

with `k = 0.8`, `v_eps = 1.0 m/s`, `δ_max = 35°`, and a **tyre-limit clamp**
that is not optional:

```
|v² · tan δ / L| ≤ a_lat_max      (a_lat_max = 4.0 m/s² here)
```

Without the clamp a kinematic model commanded 20° of wheel angle at 15 m/s for a 7 m error, which is
a 7 m turning radius — the model spins. The clamp is the friction circle written as a steering limit,
and `tools/test.mjs` checks that the controller does not sit on it (0.9 % of steps).

Why Stanley and not pure pursuit: Stanley keeps heading error in the law, so it recovers from a lateral
disturbance without needing a look-ahead that changes with speed. Pure pursuit is easier to tune and
worse in a crosswind; both are in the literature and the choice is ours (design decision).

The feed-forward is not optional. At 20 m/s on a 200 m radius bend, `δ_ff ≈ 1.15°` of wheel angle per
metre of wheelbase — small, but a controller that has to integrate it in from zero is always behind.

Steering wheel command:

```
θ_sw = δ_cmd · steer_ratio,     steer_ratio ≈ 15.6:1 for the reference car
torque ≈ k_t · θ_sw  (a steer-by-wire harness accepts θ; a torque harness accepts the torque)
```

## 1a. When the estimate is bad, the controller takes less authority — evidence/sim.txt scene 7

A fixed gain cannot know that its input got worse. E6 found that it oscillates at ~6 m when the lane
estimate is noisy, and that the fix is a controller whose bandwidth is a function of the estimator's
own covariance (`docs/13` §2a):

```
rms       = hypot(σ_lat/0.3 m, σ_ψ/2°) / √2
authority = min(0.7, 1/(1 + rms²))
L_d       = max(12, 2·v) · (1 + rms)
δ         = clamp( atan(L·2·sin(atan2(e, L_d))/L_d) · authority )
```

The 0.7 cap is empirical: full-authority pursuit oscillates against the 0.15 s actuator in the
simulated plant. Measured over 40 s: 0.92 m RMS in daylight noise and 0.53 m at dusk, with zero
saturation, against 6.43 m and 48 % saturation for the fixed gain.

## 2. Longitudinal: PID around a feed-forward — design parameters

```
a_ff   = (v_lead + (d − d0)/T_h − v) / T_h      (headway feed-forward; 0 without a lead)
e_v    = v_des − v
a_cmd  = a_ff + kp·e_v + ki·∫e_v dt + kd·de_v/dt
a_cmd  = clamp(a_cmd, −4.0, +2.0)     m/s²
jerk   = clamp((a_cmd − a_prev)/dt, ±3.0) m/s³
```

The integral term is frozen when the driver is braking, when the brakes are hot (a modelled pad
temperature above 400 °C), or when `a_cmd` is saturated for more than 0.5 s — the same reasoning
openpilot applies to its steering integrator (O9).

## 3. Where the assistant is allowed to act — design parameters

| state | lateral | longitudinal |
|---|---|---|
| `OFF` | no command | no command |
| `READY` | estimator healthy, driver hands on | lead tracked |
| `ACTIVE` | speed > 5 m/s, lane confidence > 0.5 | cruise set, no override |
| `OVERRIDE` | driver torque > 2 N·m → command **zeroed in ≤ 20 ms (one frame)** | brake pressed → immediate |
| `FAULT` | command zeroed in one frame | command zeroed, hazard request |

Note: this table is a proposed state machine; none of it is implemented (no driver-torque input, no
supervisor).

The 5 m/s floor is openpilot's (`latcontrol_pid.py` freezes its integrator below 5), reused because the
reason is physical: at parking speed the wheel angle says almost nothing about curvature.

## 4. The alarm equations

All three are threshold functions on the fused state, and all three are testable.

**Forward collision warning / automatic emergency braking.** With lead range `d`, closing speed
`v_rel = v − v_lead`, and a standstill gap `d0 = 2.0 m`:

```
TTC   = d / max(v_rel, 0.1)                 when v_rel > 0
d_req = d0 + v·t_react + v²/(2·a_brake)     t_react = 1.0 s, a_brake = 6.0 m/s²
WARN  if TTC < 2.5 s  or  d < d_req + 8 m
BRAKE if TTC < 1.6 s  or  d < d_req
```

Two details decide whether this brakes in time or merely announces the crash.

- **The stopping distance uses the ego's own speed**, minus what the lead travels during the reaction
  second. Using only the closing speed under-estimates the distance; in simulation that version
  braked at 2.8 s and still hit the lead.
- **The brake request retires the ego's kinetic energy in the room that is left**:
  `a_cmd = −min(a_brake, v²/(2·max(d−d0, 0.1)))`. Scaling by closing speed produced a gentle
  0.7 m/s² request at 45 m that never escalated.

With both fixed, the simulated approach (20 m/s toward a 12 m/s lead, 45 m gap, lead braking at
3 m/s²) requests braking at **0.18 s** and has **no contact over the 15 s run**, with a 1.4 m minimum
gap. The run ends on its time limit with the ego still moving at 0.03 m/s, so it does not show a
complete stop (`evidence/sim.txt`). The AEB law gets one simulated range; there is no sensor fusion
or second source in the loop.

**Lane departure warning.** Distance from the lane centre `y_l`, half-width `w_l`:

```
LDW if v > 13.9 m/s  and  |y_l| > w_l − 0.15 m  and  no blinker in the last 5 s
```

The speed and the blinker cooldown are openpilot's (31 mph, 5 s, O9); the 0.15 m margin is ours,
because a retrofit's lane estimate is noisier than a factory camera's.

**Driver-attention alarm.** Steering-entropy over a 30 s window (a standard drowsiness proxy):

```
H = −Σ p_i·log p_i  over 9 steering-angle bins, normalised by log 9
ATTENTION if H < 0.15 for 10 s while v > 15 m/s
```

This one is advisory only and never touches an actuator.

## 5. How the assistant uses the Reality View display

The display is not decoration here. Three couplings make it part of the loop:

1. **Intent is drawn before it is executed.** The path the controller is about to follow is the same
   ribbon the compositor draws, from the same pose, so the driver sees the command as a plan.
2. **The alarm state is drawn, not just sounded.** A brake request paints the lead actor and the
   stopping distance into the scene; a lane departure paints the crossed line.
3. **The invented-vs-observed mask covers the assistant too.** If the lead vehicle the AEB is
   tracking came from a region with no camera support, that is a fault, not a detection
   (`03-architecture.md` §5). The estimator drops measurements whose support is invented.

That third coupling is the reason the display work was not wasted: the same support mask that keeps
the picture honest also keeps the assistant from braking for a hallucination.

## 6. Head-unit UI: the Smali path

Smali (O11) is the assembly form of Android bytecode, and it is the cheapest way to put a **simple
UI** on a legacy Android head unit: build a small APK that draws the assistant's own screen, and use
baksmali to read what the OEM launcher does when you need to match its layout, intents or activity
names. The display does not need the full pipeline — a speed/limit/alarm card plus the generated view
in a window is a legitimate first product.

| path | what it is | effort | risk |
|---|---|---|---|
| our own panel over HDMI/DSI | a second screen, no OEM software | low | mounting and power only |
| **small Smali-built APK on the head unit** | our UI as an ordinary app on the existing screen | low-medium | the unit must allow side-loading; no OEM binary is modified |
| projection (Android Auto / CarPlay) | our box as a source | medium | the unit must support it |
| patching the OEM APK | refused | — | breaks the signature chain, may brick the unit, outside every security approval |

The Smali route is "easy UI", not "hack the car": the APK is ours, signed by us, and installed the way
any other app is. Reading the OEM's bytecode is for compatibility, and modifying it is out of scope.
