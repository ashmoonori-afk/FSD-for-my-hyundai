# 07 — Roadmap and experiments

Ordered so that every step can kill the design cheaply. Each experiment names the number that
decides it and the artifact it leaves behind.

| # | question | method | pass criterion | would leave behind (none of these has been run) |
|---|---|---|---|---|
| E1 | Is the budget model within 2× on the real module? | run a dummy 12-layer DiT at 512×288, NFE 2, TensorRT, on the module at its configured power | measured chunk time inside the printed efficiency band | evidence/e1-module-chunk.txt (planned) |
| E2 | How bad is the time base? | flash an LED in all cameras, log `t_capture`, compare across 30 min and against PPS | skew stable and < 17 ms after calibration; clock drift < 1 ms/min | evidence/e2-timesync.txt (planned) |
| E3 | Is the encoder cheap enough on the module? | DINOv2-S on 2 cameras at 224×392, FP16 | < 10 ms per encode | evidence/e3-encoder.txt (planned) |
| E4 | Can a route be baked offline? | 10 km drive, 3DGS reconstruction, render the fixed drone pose at 720p | reconstruction < 30 min per km on a desktop; baked render ≥ 24 fps on the module | evidence/e4-bake.txt (planned) + a sample frame |
| E5 | Does the hybrid composite look right? | static bake + generated layer + analytic overlay, same pose | no visible seam at the layer boundary; overlay depth-tested correctly | screenshot pair |
| E6 | Does the lane model close the loop? | covariance-scheduled pursuit on the filtered lane estimate, two noise regimes | cross-track RMS < 1.2 m and zero saturation in both regimes | `evidence/sim.txt` scene 7 |
| E7 | Does it survive 60 s? | rollout, measure drift and actor disappearance | no collapse inside 60 s; invented ratio stable | evidence/e7-rollout.json (planned) |
| E8 | Is the invented mask honest? | occlude a known object, check the mask covers it | mask covers ≥ 90 % of the occluded region, false-mark ≤ 10 % | evidence/e8-mask.txt (planned) |
| E9 | Does it survive a hot car? | 30 min at max power in a 45 °C box | junction below the derate threshold; no throttle below 70 °C ambient | evidence/e9-thermal.txt (planned) |
| E10 | Does the ladder work under fault? | pull a camera, stall the renderer, overheat | every transition fires on its named trigger and is logged | evidence/e10-ladder.txt (planned) |

## Order and cost

1. **E1-E3** are a day of bench work and they decide whether the module choice is real.
2. **E4-E5** are the first visible result and the point at which the hybrid claim is testable.
3. **E6-E8** are the research core; they are the only steps that can show the generated layer is
   worth its cost.
4. **E9-E10** are the difference between a demo and something you would put in a car.

## What would falsify this design

The multipliers and time limits here are design parameters: they are the points at which the design stops being worth its cost.

Written down before the experiments so the result cannot be rationalised afterwards:

- **F1** If E1 lands more than 2× outside the band in the slow direction, the 60 W class is out and
  the design moves to Thor with its cooling problem (`02-limits.md` L13).
- **F2** If E7 cannot beat the last-frame copy once pseudo-GT is added, the generated layer is not
  earning its budget; the product becomes baked geometry + overlay, and generation is dropped.
- **F3** If E7 collapses before 30 s, the autoregressive seed needs a hard reset from a reconstructed
  frame, and the chunk length drops.
- **F4** If E8 shows the mask is not honest, the "observed vs inferred" control fails, and the only
  remaining legal placement is a parked demo.
- **F5** If E2 shows skew cannot be bounded, multi-camera geometry is abandoned and the design is a
  single rear camera plus ego motion, with a narrower field of view.

## Beyond this version

- Free camera orbit, once the training set contains the poses.
- A learned support mask to replace the geometric one.
- On-device fine-tuning from the car's own drives, with the same evaluation bar.
- An open by-wire vehicle, where the same stack could be closed-loop — a different project with a
  different safety case, out of scope here.
