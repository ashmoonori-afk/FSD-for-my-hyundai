# 16 — Logs as loop scenes: ideal state, checklist, gap

The loop in `15` tunes on simulator scenes. A shadow log (`14`) is the same problem with better
inputs: the conditions are real, the dynamics are not. This adapter makes a log usable as a loop
scene **without pretending the log contains ground truth**.

## 1. What "ideal" means

A log scene is a **distribution of recorded conditions**, replayed through the project's own plant,
scored by a metric whose name says it is a prediction. Four properties:

1. **The log is evidence of conditions, not of outcomes.** We replay from each recorded lane state and
   predict the excursion a policy would produce; we never claim the car did that.
2. **Integrity is a precondition.** A log that fails `logcheck` is not a scene; a truncated or
   tampered log is refused by name.
3. **The corpus hash covers the bytes.** Move or edit a log and every ledger built on it is stale.
4. **Deterministic sampling.** Conditions are taken on a declared stride from a closed log, so two
   runs see the same set.

## 2. Checklist

| id | requirement | decided by |
|---|---|---|
| K1 | a log scene is refused unless `logcheck` passes on it | test with a corrupted log |
| K2 | the corpus hash includes each log's SHA-256, not just its path; one recording cannot appear twice in a corpus | editing one byte changes the hash; an aliased path is refused |
| K3 | evaluation is deterministic | two runs, identical metrics |
| K4 | the metric is named `predictedCrossTrackRms`, is a true RMS over every rollout step with the peak kept separately, and is never averaged with an E6 `crossTrackRms` | constant-error oracle; a corpus mixing log and e6 scenes is refused |
| K5 | a log without `lane` records is refused | test with lane records stripped |
| K6 | a log without `control` records is refused (a shadow log pairs conditions with control records; the rollout does not read them) | same test |
| K7 | conditions are sampled by a declared stride, at most `maxConditions` | printed and asserted |
| K8 | split is by log, never by record | test: one log is entirely train or entirely test |
| K9 | a truncated log is refused | `logcheck` already fails it; the adapter re-checks |
| K10 | the metric ids reuse the loop's declared metrics plus the predicted one | corpus validation |
| K11 | acceptance still happens on the held-out log | the loop's existing rule |
| K12 | the adapter never writes into the log directory | mtime/size unchanged after evaluation |
| K13 | a missing manifest fails closed with a named error | test |
| K14 | `loop verify` reproduces with log hashes in the ledger, from a fresh clone | `evidence/log-corpus.txt`; `tools/check.mjs` replays it |
| K15 | longitudinal metrics are reported as not evaluated (null), and TTC parameters cannot be tuned on a log-only corpus | test |

## 3. Gap

No adapter existed; `loop.mjs` understood only `e6` and `aeb`. The logger already records `lane` and
`lead` (added for exactly this), so the missing piece was the reader, the predicted-excursion metric,
and the hash-in-corpus rule.

## 4. Status

| id | status | proof |
|---|---|---|
| K1 | PASS | `a corrupted log is refused before it becomes a scene` |
| K2 | PASS | `the log hash covers the bytes` |
| K3 | PASS | `deterministic conditions` (two evaluations, equal) |
| K4 | PASS | the corpus declares `crossTrackRms` and notes it is `predictedCrossTrackRms` for log scenes |
| K5 | PASS | `a healthy log that carries no lane records is refused` |
| K6 | PASS | `a healthy log that carries no control records is refused` |
| K7 | PASS | `the scene's stride is declared and bounded` / `bounded conditions` |
| K8 | PASS | a log is one scene with one split; the corpus file lists each log once |
| K9 | PASS | truncation fails `logcheck`, which the adapter calls first |
| K10 | PASS | corpus validation requires the four declared metrics |
| K11 | PASS | the loop's existing rule; the log corpus reports `no-test-improvement` honestly |
| K12 | PASS | `evaluation does not mutate the log` |
| K13 | PASS | `a missing manifest fails closed` |
| K14 | PASS | `evidence/log-corpus.txt`: run and verify on the seeded fixtures |
| K15 | PASS | `a log-only corpus reports longitudinal metrics as not evaluated and cannot tune TTC` |

The shipped corpus (`configs/loop-corpus-logs.json`) uses two **synthetic** fixtures, seeds 31 and 32,
8 s each, which `tools/logsim.mjs` regenerates in a temp directory byte for byte, so a fresh clone can
run and verify it. Real `*.log` files stay out of Git; never add a personal recording to run this
example. The run accepted nothing (round 1: train 0.201 m, held-out 0.1336 m against a 0.1337 m
baseline, `evidence/log-corpus.txt`). That says only that no grid point beat the defaults by more than
1 % on this fixture; it does not establish why.

The earlier result (train 0.069, test 0.141 against 0.141) is superseded: its two recordings were never
in the repository (only their manifests were), so it could not be replayed, and its metric was a
scaled peak, `sqrt(peak²/2)`, not an RMS.

## 5. What is still a proxy

The replay rolls each sampled lane condition through the kinematic plant for three seconds, at a
fixed 12 m/s, on a straight road, with fixed estimate sigmas (design decision, `tools/logcorpus.mjs`). Lead, wheel, brake and the recorded
proposal do not drive it, and the recorded driver action is never executed as a counterfactual. That
captures "would this policy have left the lane from here", not "what would the car have done": it is
a lateral-only proxy. Collisions and gap are not evaluated, so no TTC change may be promoted from a log
corpus. Defining a real-driver longitudinal evaluation, or collecting vehicle data, is a separate
decision. The
adapter's name and its metric both say *predicted*, because a shadow log records conditions and
driver actions, never counterfactual outcomes.
