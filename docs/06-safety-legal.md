# 06 — Safety, legality and privacy

This document is an engineering argument, not legal advice. Every legal statement below is a
pointer to a rule to verify in the current text of the jurisdiction you are in, before anything is
installed in a car that drives on public roads.

## 1. The safety claim, stated narrowly

The retrofit is a **display**. It has no path to steering, braking or throttle. Its hazard is not
"the car does the wrong thing"; it is:

- **H1 — distraction**: a moving picture where the driver can see it.
- **H2 — misplaced trust**: the driver believes the generated picture is what the car's sensors see.
- **H3 — false reassurance**: the picture looks complete where the cameras saw nothing.

Because there is no control path, ISO 26262 (functional safety) does not apply to the retrofit as a
safety function. The relevant frameworks are ISO 21448 (SOTIF — intended function under
reasonably foreseeable misuse) for H2/H3, and driver-distraction guidance for H1.

## 2. Controls, mapped to hazards

| hazard | control | where it lives |
|---|---|---|
| H1 | mount and route the panel so the driver's eye box cannot see it while driving; parked-only demo mode; screen lock while the vehicle is in motion unless in passenger mode | `04-bom.md` mount, `03-architecture.md` §6 |
| H2 | observed-vs-inferred rendering: invented regions are visually marked; a one-line legend stays on screen | `05-software-pipeline.md` §4 |
| H2 | no wording anywhere in the product that calls the picture a sensor view, a safety feature or autonomy | `README.md` |
| H3 | invented-pixel ratio drives the degradation ladder; above 30 % the generated layer is dropped | `03-architecture.md` §6 |
| all | the display never becomes an input to any control decision, by construction: nothing on the CAN bus is written | `03-architecture.md` §2, `04-bom.md` |

## 3. Driver distraction

The published guidance worth designing to:

- **NHTSA driver-distraction guidelines** for visual-manual interfaces: a glance should not take
  more than about 2 seconds, and a task should not take more than about 12 seconds in total. A
  continuously changing 3D scene is not a task, but it invites glances; that is why the driver must
  not see it.
- **ISO 15008** for legibility of in-vehicle visual presentation: contrast, font size and glare, at
  the actual mounting distance.

Practical rule used by this design: if the driver's eye box intersects the panel, the feature is
off while the vehicle is in motion, and the only exception is a passenger-mode switch that the car
cannot reach while moving (physical, not software-only).

## 4. Korean road law and type approval

- Korean road traffic law restricts watching a video display while driving and imposes a general
  safe-driving duty (도로교통법 제49조 and the provisions around 영상표시장치). **Verify the current
  article text and the enforcement practice before installing anything visible from the driver's
  seat**; the safe assumption is that the driver may not watch it while driving.
- A retrofit like this has no type approval. It is a personal, non-commercial project; presenting
  it as a product for sale would pull in vehicle-safety and EMC approval regimes.
- Insurance: disclose the installation. An undeclared electrical modification is a good way to lose
  a claim.

## 5. Cybersecurity (if the box ever talks to a network)

UN R155 (cybersecurity management) and UN R156 (software update management) apply to vehicles, and
a retrofit that updates over the air inherits their intent even if it is not certified:

- signed model and firmware images only; no unsigned OTA;
- no inbound control channel; outbound map/tile fetch only;
- the CAN interface is read-only in hardware, not by software policy;
- the service port is behind a trim panel and disabled while the vehicle is moving;
- a rebuild of the box must not require trusting a vendor cloud.

## 6. Electrical and environmental

- **ISO 7637-2** transients (load dump) and **ISO 16750** environmental classes for anything wired
  to the 12 V rail. A laptop DC-DC that survives a bench is not proof.
- Fuse at the battery end, not at the device end.
- Reverse-polarity protection and a low-voltage cut that protects cranking.
- The enclosure must not become a projectile in a crash; mounts are rated, and nothing is placed
  in the airbag deployment volume.

## 7. Privacy

The car records public roads, which means people, faces and plates.

- **Local by default.** The ring buffer lives on the car's SSD, encrypted at rest, and is
  overwritten every 10 minutes unless a clip is explicitly saved.
- **No upload without an explicit action.** Training data leaves the car only when a human selects
  the clip, and the selection is logged.
- **Blur before sharing.** Faces and plates are blurred in any export; the blur runs on the exported
  copy, not the source.
- Under Korea's 개인정보보호법, footage of identifiable people is personal data even in public; if a
  clip is ever published, it is either de-identified or released with consent.
- Public datasets used for training (nuScenes, Waymo, PandaSet, Argoverse 2) carry their own
  licences; `research/` notes which dataset a model was trained on, because that licence travels
  with the weights in most cases.

## 8. What this project refuses to claim

- It is not a driving aid, ADAS, or autonomy feature.
- It does not make the car safer.
- It has not been type-approved, EMC-tested or crash-tested as a product.
- Its pictures are generated; parts of them are invented; the overlay says so.
