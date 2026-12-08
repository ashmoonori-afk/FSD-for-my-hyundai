# Standards and law references

Claims about law, safety standards and electrical standards cite an id here. Most standards are
paywalled: the row records the catalogue page and states what this project takes from the standard
*without* quoting it, so a reader can check the scope and buy the text.

| id | reference | body | url | what this project takes from it | status |
|----|-----------|------|-----|--------------------------------|--------|
| R1 | 도로교통법 제49조 (safe-driving duty and in-vehicle video display) | 국가법령정보센터 | https://www.law.go.kr/법령/도로교통법 | quoted: while driving, a driver must not have video shown in a position the driver can see, except when the vehicle is stopped or the display shows navigation-type information | verified |
| R2 | 개인정보 보호법 (Personal Information Protection Act) | 국가법령정보센터 | https://www.law.go.kr/법령/개인정보보호법 | footage of identifiable people is personal data, whether or not it was filmed in public | verified |
| R3 | ISO 15008, road vehicles — ergonomic aspects of information and control systems — visual presentation | ISO | https://www.iso.org/standard/59912.html | the topic is legibility of in-vehicle visual presentation (contrast, size, glance time); the text is paywalled and is not quoted | catalogue-only |
| R4 | ISO 21448, road vehicles — safety of the intended functionality (SOTIF) | ISO | https://www.iso.org/standard/77490.html | the hazard class for foreseeable misuse of a function whose output is not safety-critical by construction | catalogue-only |
| R5 | UN Regulation No. 155, cyber security and cyber security management system | UNECE | https://unece.org/transport/documents/2021/03/standards/un-regulation-no-155 | the requirement shape for a networked computer in a vehicle | catalogue-only |
| R6 | UN Regulation No. 156, software update and software update management system | UNECE | https://unece.org/transport/documents/2021/03/standards/un-regulation-no-156 | signed updates, update management, and the reason a retrofit should not trust a vendor cloud | catalogue-only |
| R7 | ISO 7637-2, electrical transient conduction along supply lines | ISO | https://www.iso.org/standard/70492.html | the load-dump and transient classes a 12 V-connected box must survive | catalogue-only |
| R8 | ISO 16750-2, environmental conditions and testing — electrical loads | ISO | https://www.iso.org/standard/70529.html | the electrical-load test classes for equipment mounted in a vehicle | catalogue-only |
| R9 | NHTSA driver-distraction guidance (visual-manual interface) | NHTSA | https://www.nhtsa.gov/equipment/driver-distraction | the 2-second glance / 12-second task guidance this design cites. **This URL returned 404 on 2026-12-08**; the figures are widely repeated but are not verified here | unverified |

## What "status" means

- `verified` — fetched and read on 2026-12-08; the quoted text is in this repository.
- `catalogue-only` — the catalogue page exists; the standard's text is paywalled, so only its scope
  is used, never a clause number or a limit value.
- `unverified` — asserted somewhere but not confirmed here. The document using it says so.
