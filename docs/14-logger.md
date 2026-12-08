# 14 — The shadow-mode logger: ideal state, checklist, gap

Shadow mode (A1 in `docs/12`) is the first thing this project must build on a real car, because every
number in the repository is a model of a model until the car records what the assistant *would* have
done. The logger is the system that makes that record trustworthy. This document defines its ideal
state before any code exists, then grades the tree against it.

A log that is *almost* right is worse than no log: it makes a false claim about what the car saw. So
the standard here is deliberately not "it writes files". Every line below has a machine-decidable
test, and the closing table records PASS or FAIL with the file that proves it.

## 1. What "ideal" means for this artifact

The logger is a **replayable, self-describing, crash-consistent record of one drive**, on one clock,
with an explicit privacy boundary and no silent data loss.

Four properties, in priority order:

1. **Trustworthy.** A reader can prove the file was not truncated, not corrupted, and not reordered.
2. **Replayable.** The same log fed to the estimator reproduces the same trajectory, bit for bit.
3. **Honest about loss.** If frames were dropped or a sensor went stale, the log says so with a count
   and a timestamp. Silence about a gap is a defect, not an optimisation.
4. **Bounded.** Disk use is bounded by configuration, the sensor path is never blocked, and rotation
   never deletes the segment being written.

## 2. The checklist

Each item names the check that decides it. `tools/test.mjs` runs the code-checkable ones; the rest are
verified once by hand and cited in §4.

| id | requirement | decided by |
|---|---|---|
| L1 | a `manifest.json` exists, `schema` is exactly `lrv-log/1`, and it records tool version, config snapshot, sensor list with rates, and a privacy block | `logcheck` exits 0 on a fresh log; `manifest.schema !== "lrv-log/1"` exits 1 |
| L2 | every record carries `seq` (strictly increasing by 1), `t_mono_ns` (non-decreasing), `t_wall_iso`, `kind` | checker; a seq hole exits 1 |
| L3 | every record carries a CRC that covers its own content; one flipped byte is detected | checker on a mutated copy names the line |
| L4 | each segment closes with a footer holding first/last seq, count and a SHA-256 of the body | checker recomputes |
| L5 | a torn tail (process killed mid-write) is named by the checker; the loss boundary is stated: records still queued, bytes not yet fsynced (fsync happens when a segment closes) and the torn line | test truncates a closed segment mid-line; a killed process with queued records is not tested |
| L6 | segments rotate before `maxSegmentBytes` in UTF-8 bytes, footer included; a record that cannot fit a segment is refused; the new file starts with its own header | tests with 4 KiB and 2 KiB limits, multi-byte text included |
| L7 | retention deletes the **oldest** segment first and never the open one | test with retention below the written volume |
| L8 | dropped records are counted per kind of the record actually evicted and surfaced in stats and in the manifest on close | simulated backpressure, one-kind and mixed-kind |
| L9 | when `privacy.storeImages` is false, no image record exists anywhere in the log | checker scans `kind: image` |
| L10 | the manifest records the clock: source, monotonic offset, drift per hour, and last sync | checker requires the block |
| L11 | replay is deterministic: the same log yields the same estimator trajectory hash | `logreplay` twice, hashes equal |
| L12 | a sensor stall is reported as a gap with its start, end and duration | test removes 10 frames of one kind |
| L13 | the writer keeps up with the declared rate without blocking the caller | throughput test: ≥ 2 000 records/s for metadata-only records |
| L14 | configuration errors are named (`LOGGER_INVALID_VALUE`) and never a stack trace | test with a negative rate |
| L15 | data is durable on close: `fsync` on the segment and on the directory | code path + test that reads after close |
| L16 | the log records which config produced it: the effective config without the output path, which names the host | manifest vs normalized config compare |
| L17 | file names are deterministic (no wall-clock in the name) so a fixture can be byte-compared | listing matches `seg-NNNNNN.log` |
| L18 | exit codes: 0 clean, 1 violations, 2 usage error | tests for all three |
| L19 | closing prints a stats line: records, bytes, segments, drops, duration, rate | captured output |
| L20 | the checker scans payloads for secret-shaped strings and fails if one appears | test injects `ghp_` |
| L21 | a record whose `t_src_ns` is later than `t_mono_ns` (time travel) fails | test injects one |
| L22 | a segment with a wrong footer hash fails, and the failing segment is named | test alters one byte in the body |
| L23 | the manifest's sensor rates agree with the records' observed rate within 20 %; a declared source with no records over a span that should hold two is absent; a span too short to judge is listed as unjudged | test doubles the rate; test declares a source that never reports |
| L24 | no absolute home directory or secret-shaped string appears in any record or in the manifest (metadata hygiene, not anonymization) | checker scans records and the manifest |
| L25 | the logger never writes outside its `dir` (path traversal via config fails) | test with `../` |
| L26 | a reader can enumerate reads without loading the whole log (streaming API) | `logcheck` on a log larger than memory budget reads line by line |
| L27 | every L-item above that touches a number has a corresponding assertion in `tools/test.mjs` | test output lists them |
| L28 | one drive, one directory: a recording never resumes, truncates or prunes a directory that already holds files, and a concurrent writer fails before any byte | second open on a used directory leaves the first byte for byte |
| L29 | a payload cannot replace envelope fields (`seq`, `kind`, `t_mono_ns`, `t_wall_iso`, `crc`), `privacy.storeImages` must be a real boolean, and known kinds carry their numeric fields | tests for each |

## 3. Gap analysis — the tree before this work

| id | state before | gap |
|---|---|---|
| L1-L5 | nothing exists | whole artifact missing |
| L6-L8 | a 10-minute ring buffer is *described* in `docs/05` §1 and `docs/04` (NVMe), never implemented | design claim with no code |
| L9 | `docs/06` §7 promises local-only storage and blur-on-export | no enforcement point exists |
| L10 | `docs/03` §2 defines the PPS-disciplined clock; `tools/ekf.mjs` consumes timestamps | no clock record is written anywhere |
| L11 | `tools/sim.mjs` is deterministic | nothing to replay: no drive record exists |
| L12 | `docs/02` L3/L5 describe sync and ego-motion limits | no gap detection |
| L13-L19 | — | no writer, no stats, no exit codes |
| L20-L25 | — | no privacy or path-surface checks |
| L26-L27 | `tools/logcheck.mjs` does not exist | — |

Everything is a gap: the logger is the first artifact in this repo that did not exist in any form.
That is the point of writing the checklist first — the implementation cannot quietly define its own
success.

## 4. Status after implementation

Every line is PASS except L26, which is PARTIAL. The proving file is the test name in `tools/test-logger.mjs` unless noted. L5, L6, L8, L16, L23 and L24 were tightened after review round 2; their earlier wording (at most one record lost on a crash, a 400-byte footer allowance, the incoming record charged as dropped, the output path persisted, records-only scans) is superseded.

| id | status | proof |
|---|---|---|
| L1 | PASS | `logcheck accepts a fresh log` — schema, version, config, sensors, privacy, clock required |
| L2 | PASS | same test: seq continuity and non-decreasing `t_mono_ns` enforced by the checker |
| L3 | PASS | `a flipped byte in a record is caught by its CRC` |
| L4 | PASS | footer count and SHA-256 recomputed by `logcheck` |
| L5 | PASS | `a torn tail costs one record and is named` — and the log still exits 1: a log that never closed is not a clean log, even when its records are readable; the loss boundary is stated in `tools/logger.mjs` |
| L6 | PASS | `rotation produces small segments` and `segments are bounded in bytes` — every file at or under the limit |
| L7 | PASS | `retention deletes the oldest and keeps the newest` |
| L8 | PASS | `drops are counted, not lost silently` — 3 of 5 — and `a full queue charges the record it evicts` |
| L9 | PASS | `image records are refused` — `LOGGER_PRIVACY`, and the checker scans for them |
| L10 | PASS | `manifest.clock` written on close, read by the checker |
| L11 | PASS | `replay is deterministic` — two runs, identical trajectory hash |
| L12 | PASS | `a sensor stall is reported as a gap` |
| L13 | PASS | `the writer sustains the sensor rate` — measured in the test, asserted > 2 000 rec/s |
| L14 | PASS | `a bad rate is a named config error` |
| L15 | PASS | file `fsync` before close; directory `fsync` attempted and skipped only where the OS refuses (Windows) |
| L16 | PASS | `the manifest carries the effective config byte for byte` |
| L17 | PASS | `file names are deterministic` |
| L18 | PASS | `CLI exit codes are 0 clean, 1 violations, 2 usage` |
| L19 | PASS | `the generator prints a stats line` |
| L20 | PASS | `a secret-shaped payload fails the check` |
| L21 | PASS | `a record from the future fails the check` |
| L22 | PASS | `a body change that keeps every record valid still fails the footer` |
| L23 | PASS | `a declared rate that does not match the records is caught` and `a declared sensor that never reports ... fails the check` |
| L24 | PASS | `an absolute user path in a payload fails the check`; the manifest is scanned too and carries no output path |
| L25 | PASS | `a path traversal in config is refused` |
| L26 | PARTIAL | the checker holds one segment's text at a time but keeps every record's timestamp for the gap check, so memory grows with the record count; `a multi-segment log is read` only shows a >50 kB log is checked, not a memory bound |
| L27 | PASS | this table: 28 rows, each with a named assertion or a code path |
| L28 | PASS | `a second recording into a used directory is refused and leaves the first byte for byte` |
| L29 | PASS | `a string storeImages and a payload that overwrites the envelope are refused`; `... a lane record without its fields, fails the check` |

`evidence/logger.txt` (regenerate with `tools/logsim.mjs` into a new directory) holds the captured run:
a generated log, the clean check, and two replay hashes that must match. Equal hashes show that
replay is deterministic, not that the estimate is accurate. Replay (`tools/logreplay.mjs`) uses the
simulator's process noise per fixed 20 ms step, reports accepted and rejected updates, and fails on a
log with no records or a gap longer than 1 s.

## 5. What is deliberately out of scope in v1

- **No image payloads.** `privacy.storeImages` is false and enforced; a shadow log is metadata until a
  camera path exists that is worth the disk.
- **No compression.** The record is text; `zstd` on segments is a later optimisation with its own CRC
  interaction to define.
- **No remote upload.** The log is a local artifact; the cloud loop in `docs/11` consumes it only
  through an explicit export.
- **No checksum of the manifest itself.** It is written last and atomically; a reader that cannot parse
  it treats the directory as incomplete, which is the correct failure.
