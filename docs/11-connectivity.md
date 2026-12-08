# 11 — On-board compute or cloud control, and what 2K analysis really costs

Two questions that are usually answered with opinions. This document answers them with arithmetic.

## 1. The two architectures

```
edge (this project)                     cloud-controlled
-------------------                     ----------------
camera -> compute -> actuator           camera -> encoder -> uplink -> server
         (all on the car)                        ^                   |
                                                  |    command        |
                                                  +-------------------+
                                        (a round trip is in every control loop)
```

The hybrid is the third option, and the only one this project recommends: **control on the car, data
and training in the cloud**. The table below is why.

## 2. Latency is distance (our result)

A control loop that closes over a network is blind for one round trip. Distance travelled while blind:

```
blind_distance = v · T_rtt
```

| speed | 20 ms | 40 ms | 100 ms | 200 ms |
|---|---|---|---|---|
| 10 m/s (36 km/h) | 0.20 m | 0.40 m | 1.00 m | 2.00 m |
| 15 m/s (54 km/h) | 0.30 m | 0.60 m | 1.50 m | 3.00 m |
| 25 m/s (90 km/h) | 0.50 m | 1.00 m | 2.50 m | 5.00 m |

A lane is 3.5 m wide and the car is 1.8 m, so the margin is ±0.85 m. At 15 m/s a 100 ms tail alone
consumes the whole margin twice over. A controller can dead-reckon through a gap — that is what the
EKF is for — but dead reckoning is exactly what `docs/08` shows degrades: 1.5° of heading error is
0.4 m/s of drift, so a 200 ms gap at 15 m/s lands the estimate 0.08 m off, and a 2 s gap 0.8 m off.

**Consequence:** any function that moves the wheel must close its loop on the car. The cloud may
*suggest* a path, at 10-20 Hz, with the local controller refusing anything that violates its own
limits.

## 3. Bandwidth: what a 2K stream costs (our result)

| form | per frame | at 30 fps | note |
|---|---|---|---|
| raw RGB 2560×1440 | 11.06 MB | 331.8 MB/s (2.65 Gbps) | not a cellular uplink |
| H.265, 20 Mbps | — | 2.5 MB/s | 132:1 compression, 20-40 ms encode |
| H.265, 8 Mbps | — | 1.0 MB/s | usable for perception review, not for control |

One 2K camera at 20 Mbps saturates a typical vehicle uplink once telemetry and a second camera are
added. Four surround cameras at that rate do not fit at all. This is the hard wall behind "just send
it to the cloud": the uplink, not the GPU, is the scarce resource.

## 4. The comparison, stated plainly (design decision)

| dimension | on-board compute | cloud control | verdict |
|---|---|---|---|
| control latency | 50-150 ms pipeline, no network | +20-200 ms per round trip | edge |
| availability | works in a tunnel | stops when the link does | edge |
| bandwidth | none | 1-3 MB/s per 2K camera | edge |
| compute ceiling | 100-500 TOPS, 60-130 W | effectively unbounded | cloud |
| model updates | reflash per car | instant, fleet-wide | cloud |
| data collection | must upload samples | every frame already there | cloud |
| privacy | footage stays in the car | footage leaves the car | edge |
| cost | capex per car, fixed | opex per car-month, variable | depends on fleet size |
| failure mode | one box fails, one car stops | a regional outage stops a fleet | edge |

**Verdict:** edge for anything in the control loop; cloud for training, map maintenance, fleet
analytics and non-real-time perception. The hybrid is not a compromise, it is the only split where
each side does what it is good at.

## 5. What 2K analysis actually costs

The budget tool, with the analyser modelled as a vision transformer over one 2K frame per step
(sustained fps, encoder and decoder included):

| configuration | tokens | TFLOP/frame | Orin NX | AGX Orin | Thor |
|---|---|---|---|---|---|
| 2560×1440, patch 16 | 14,400 | 10.72 | 1.4 fps | 3.8 fps | 7.2 fps |
| 2560×1440, patch 32 | 3,600 | 1.68 | 8.9 fps | 24.5 fps | 46.1 fps |

`evidence/budget-analysis-2k.txt`, `evidence/budget-analysis-2k-coarse.txt`

The finding is not "2K needs a bigger chip". It is that **token count decides, and resolution only
sets the token count through the patch size**. A detector that looks at a 2K image at patch 32 sees
the same pixels as one at patch 16 with a quarter of the tokens — and reaches 24.5 fps on a 60 W
module, short of 30 fps at the assumed MFU and passing at the optimistic end of the band, where the
fine-patch version does not come close. For a retrofit, that is the whole design lever:
choose the patch size for the task (lane geometry, lead vehicles, signs), not for the sensor's spec
sheet.

Generation at 2K is out of reach on every candidate: 69 TFLOP per 4-frame chunk, 1-5 fps
(`evidence/budget-generation-2k.txt`). The display stays at 512×288-640×360 and is upscaled; that is
what `docs/03` §5 buys.

## 6. What the cloud is genuinely for

1. **Training and distillation** — the teacher world model checkpoints live there.
2. **Fleet data** — shadow mode clips, incident clips, disengagement labels.
3. **Map and tile maintenance** — the baked 3DGS layer is rebuilt offline.
4. **Validation** — replaying fleet logs against a candidate model before it ships.

None of those are in the control loop, and all of them are where a one-person project can borrow
scale it does not have on the car.
