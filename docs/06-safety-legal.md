# 06 — Safety, legality and privacy

This document is an engineering argument, not legal advice (advice). Every legal statement below is a
pointer to a rule to verify in the current text of the jurisdiction you are in, before anything is
installed in a car that drives on public roads.

## 1. The safety claim, stated narrowly (project fact)

The retrofit is a **display**. It has no path to steering, braking or throttle (project fact). Its hazard is not
"the car does the wrong thing"; it is:

- **H1 — distraction**: a moving picture where the driver can see it.
- **H2 — misplaced trust**: the driver believes the generated picture is what the car's sensors see.
- **H3 — false reassurance**: the picture looks complete where the cameras saw nothing.

Because there is no control path, ISO 26262 (functional safety) does not apply to the retrofit as a
safety function. The relevant frameworks are ISO 21448 (SOTIF — intended function under
reasonably foreseeable misuse) for H2/H3 [R4], and driver-distraction guidance for H1 [R9].

## 2. Controls, mapped to hazards (design decision)

The 30 % invented-pixel threshold below is a design parameter, set in `03-architecture.md` §6.

| hazard | control | where it lives |
|---|---|---|
| H1 | mount and route the panel so the driver's eye box cannot see it while driving; parked-only demo mode; screen lock while the vehicle is in motion unless in passenger mode | `04-bom.md` mount, `03-architecture.md` §6 |
| H2 | observed-vs-inferred rendering: invented regions are visually marked; a one-line legend stays on screen | `05-software-pipeline.md` §4 |
| H2 | no wording anywhere in the product that calls the picture a sensor view, a safety feature or autonomy | `README.md` |
| H3 | invented-pixel ratio drives the degradation ladder; above 30 % the generated layer is dropped | `03-architecture.md` §6 |
| all | the display never becomes an input to any control decision, by construction: nothing on the CAN bus is written | `03-architecture.md` §2, `04-bom.md` |

## 3. Driver distraction — [R9][R3]

The published guidance worth designing to:

- **NHTSA driver-distraction guidance** for visual-manual interfaces: a glance should not take more
  than about 2 seconds, and a task should not take more than about 12 seconds in total. Those numbers
  are the widely repeated version of the guidance and are **not verified here** — the NHTSA page cited
  as [R9] returned 404 on 2026-12-08. The design consequence does not depend on the exact figures: a
  continuously changing 3D scene invites glances, so the driver must not see it.
- **ISO 15008** for legibility of in-vehicle visual presentation: contrast, font size and glare, at
  the actual mounting distance [R3]. The standard is paywalled; only its scope is used.

Practical rule used by this design (design decision): if the driver's eye box intersects the panel, the feature is
off while the vehicle is in motion, and the only exception is a passenger-mode switch that the car
cannot reach while moving (physical, not software-only).

## 4. Korean road law and type approval — [R1]

- Korean road traffic law restricts video visible to the driver while driving. The act, as fetched on
  2026-12-08, requires that "운전 중에는 … 운전자가 운전 중 볼 수 있는 위치에 영상이 표시되지 아니하도록"
  (while driving, video must not be shown in a position the driver can see), with exceptions for a
  stopped vehicle and for navigation-type imagery [R1]. **Re-verify the current text before installing
  anything visible from the driver's seat**; the design assumes the strict reading.
- A retrofit like this has no type approval (project fact). It is a personal, non-commercial project;
  presenting it as a product for sale would pull in vehicle-safety and EMC approval regimes (advice).
- Insurance: disclose the installation (advice). An undeclared electrical modification is a good way
  to lose a claim.

## 5. Cybersecurity (if the box ever talks to a network) — [R5][R6]

UN R155 (cybersecurity management) and UN R156 (software update management) apply to vehicles [R5][R6],
and a retrofit that updates over the air inherits their intent even if it is not certified:

- signed model and firmware images only; no unsigned OTA;
- no inbound control channel; outbound map/tile fetch only;
- the CAN interface is read-only in hardware, not by software policy;
- the service port is behind a trim panel and disabled while the vehicle is moving;
- a rebuild of the box must not require trusting a vendor cloud.

## 6. Electrical and environmental — [R7][R8]

- **ISO 7637-2** transients (load dump) [R7] and **ISO 16750-2** electrical loads [R8] for anything
  wired to the 12 V rail. A laptop DC-DC that survives a bench is not proof.
- Fuse at the battery end, not at the device end.
- Reverse-polarity protection and a low-voltage cut that protects cranking.
- The enclosure must not become a projectile in a crash; mounts are rated, and nothing is placed
  in the airbag deployment volume.

## 7. Privacy — [R2]

The car records public roads, which means people, faces and plates.

- **Local by default.** The ring buffer lives on the car's SSD, encrypted at rest, and is
  overwritten every 10 minutes unless a clip is explicitly saved.
- **No upload without an explicit action.** Training data leaves the car only when a human selects
  the clip, and the selection is logged.
- **Blur before sharing.** Faces and plates are blurred in any export; the blur runs on the exported
  copy, not the source.
- Under Korea's 개인정보 보호법 [R2], footage of identifiable people is personal data even in public; if
  a clip is ever published, it is either de-identified or released with consent.
- Public datasets used for training (nuScenes, Waymo, PandaSet, Argoverse 2) carry their own
  licences; `research/` notes which dataset a model was trained on, because that licence travels
  with the weights in most cases.

## 8. What this project refuses to claim (project fact)

- It is not a driving aid, ADAS, or autonomy feature.
- It does not make the car safer.
- It has not been type-approved, EMC-tested or crash-tested as a product.
- Its pictures are generated; parts of them are invented; the overlay says so.
