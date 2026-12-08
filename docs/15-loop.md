# 15 — The self-improvement loop: ideal state, checklist, gap

A self-improvement loop is the most dangerous thing in this repository, because it is the component
that can make the system *confidently worse* and still report a win. So it is specified the same way
as the logger: the ideal state is written first, every line has a machine check, and the engine is
graded against the checklist rather than defining its own success.

## 1. What "ideal" means here

The loop is an **offline, deterministic, safety-gated search** over a declared parameter space. It
proposes a configuration; it never edits the code that uses one; it never trains on what it is graded
on; and it can prove after the fact that every decision it recorded is the decision its own rules
would make again.

Five properties, in priority order:

1. **Sound before fast.** A candidate that collides, or leaves the lane by more than the declared
   limit, is rejected regardless of how good its average looks.
2. **No leakage.** Tuning sees the train scenes; acceptance is decided on scenes tuning never saw.
3. **Deterministic.** Same corpus and same seed produce the same search, the same winner and the same
   ledger bytes.
4. **Auditable.** Every accepted and every rejected candidate is written with its metrics, its
   failing check, and the hashes of the corpus and the config that produced it.
5. **Fail closed.** A corrupt corpus, an out-of-range parameter, or a tampered ledger stops the run
   with a non-zero exit and no partial write.

## 2. The checklist

| id | requirement | decided by |
|---|---|---|
| G1 | the corpus is a declared file: scene ids, parameters, and a fixed train/test split | `loop` refuses a corpus without a `split` |
| G2 | evaluation is deterministic: the same corpus + config yields identical metrics | test runs it twice and compares |
| G3 | every metric is declared in the corpus, with its direction | undeclared metric is an error |
| G4 | a candidate with a collision or `maxCrossTrack > gate` is rejected outright; the peak covers every step of a scene, and an unmeasured metric fails | a deliberately bad candidate is rejected with `gate` named |
| G5 | tuning never evaluates the test split | the engine asserts the split it used |
| G6 | acceptance is judged on the test split, not the tuned score | a candidate that wins on train and loses on test is rejected |
| G7 | every rejected candidate is recorded with the metric that failed | ledger has a `rejections` array |
| G8 | the ledger is written whole after a successful run and carries corpus and config hashes; an existing ledger or proposal is never overwritten without `--replace` | a failed run leaves the old ledger byte for byte |
| G9 | `verify` replays the corpus and compares the whole ledger row for row, and the proposal byte for byte when given | `loop verify` exits 0 on its own ledger, 1 with a row removed or a score altered |
| G10 | parameters are bounded; a value outside its range, a brake threshold at or above the warning threshold, or a grid above 256 candidates is an error | tests for each |
| G11 | the grid is finite and printed | `loop` prints the grid size and every axis |
| G12 | ties break deterministically: on equal metrics the first candidate in grid order stays | equal scores on distinct parameters keep the first |
| G13 | the engine never writes into the source tree except the ledger and the proposal | `git status` after a run shows only those |
| G14 | the proposal is a valid controller config (schema-checked) | `loop` validates before writing |
| G15 | rounds are bounded (default 2, at most 3) | a corpus that keeps improving stops at the bound |
| G16 | each round records the winner and the delta against the previous round | ledger `rounds[]` |
| G17 | a corrupt corpus fails closed | test with a malformed JSON |
| G18 | ordering is deterministic (scene id, then parameter order) | the printed evaluation order is repeated |

## 3. Gap analysis

| id | before | gap |
|---|---|---|
| G1-G3 | nothing | no corpus, no metric declaration |
| G4 | `tools/sim.mjs` measures collisions and cross-track per scene, but nothing gates on them | gate missing |
| G5-G6 | no split anywhere in the repo | leakage would be invisible |
| G7-G9 | no ledger | no audit trail, no reproduction |
| G10-G12 | controller parameters are constants in `tools/control.mjs` | not a declared space |
| G13 | — | an engine that edits source is unreviewable |
| G14 | `configs/*.json` are budget configs, not controller configs | no schema |
| G15-G16 | — | unbounded search |
| G17-G18 | — | non-deterministic failure modes |

Everything is a gap. The engine is new; that is why the checklist comes first.

## 4. What the loop tunes, and what it refuses to tune (design decision)

Tunable: `laneCap`, `laneRefLat`, `laneRefPsi`, `ttcWarn`, `ttcBrake` — the five constants that change
behaviour without changing structure. The shipped grid varies only `laneCap` and `laneRefLat`. TTC
values can be searched only when the corpus has an AEB scene that measures them. The search domains in
`tools/loop.mjs` are offline sanity bounds for a simulation, not an agreed vehicle envelope; widening
them, or treating a proposal as deployable, is the owner's decision.

The decision rule: rank passing candidates by lower train cross-track RMS, then larger minimum gap; on
an exact tie the first in grid order stays. The winner is accepted only if it passes the gate on the
held-out split, improves the held-out RMS by **more than 1 %**, and loses no more than 0.2 m of
minimum simulated gap where that metric exists. The held-out split is a validation split used for
acceptance, not an independent test set. Every round enumerates the same full grid; a second round
that re-evaluates the same candidates is a stopping check, not further learning.

Refused: the estimator's process noise (that is a modelling claim, not a preference), the safety gate
itself, the queues' limits, and anything in `tools/ekf.mjs`. A loop that can widen its own safety
gate is not a safety loop.

The gate is deliberately 2.0 m, not 1.5 m: the measured worst case at 8° heading noise and 85 ms of
pipeline delay is 1.72 m, and a gate set exactly at today's worst case is a ratchet that rejects every
candidate including the baseline. The gate's job is to stop a *regression dressed as an average win*;
the corpus's job is to be winnable. Both are stated in `configs/loop-corpus.json` so that changing
either changes the corpus hash and invalidates every old ledger.

## 5. Status

| id | status | proof |
|---|---|---|
| G1 | PASS | `the corpus loads with a declared split` / `a corpus with no split is refused` |
| G2 | PASS | `two runs produce the same decisions` |
| G3 | PASS | metrics declared in the corpus; a missing metric is a `LOOP_CORPUS_INVALID` error |
| G4 | PASS | `the gate rejects a collision outright`, `an early lane departure fails the gate`, `invalid search inputs and unmeasured metrics fail closed` |
| G5 | PASS | `evaluation on train never touches a test scene` |
| G6 | PASS | `every accepted round beat its test baseline by more than 1 %` (it does not require a win; `evidence/loop.txt`) and `a round that cannot beat the test baseline is rejected` |
| G7 | PASS | rejections carry `reason`; both the gate and the test-baseline reasons appear in the ledger |
| G8 | PASS | `the ledger carries both hashes`; `a run refuses to overwrite, and a failed evaluation leaves the old ledger untouched` |
| G9 | PASS | `verify rejects a ledger with a candidate removed or a score altered`; `tools/check.mjs` replays both shipped ledgers and proposals |
| G10 | PASS | `an unknown parameter is refused`; `invalid search inputs ... fail closed` |
| G11 | PASS | `the grid is finite, ordered and stable` |
| G12 | PASS | `an exact tie keeps the first candidate in grid order` |
| G13 | PASS | the engine writes only the `--ledger` and `--proposal` paths it is given, through a temp file and a rename |
| G14 | PASS | `proposalFor` merges defaults and validates every parameter before anything is written |
| G15 | PASS | `rounds above three are refused` |
| G16 | PASS | `every decision records the train and test metrics` |
| G17 | PASS | `malformed JSON fails closed` |
| G18 | PASS | `the grid is finite, ordered and stable` — order is a function of the declared key order |

## 6. What the first accepted round actually did

Round 1 accepted `laneCap 0.4` with the held-out cross-track falling from **1.017 m to 0.752 m** and the
held-out minimum gap unchanged at **1.44 m**; round 2 re-evaluated the same grid, found nothing further
and stopped. That is one synthetic comparison on one held-out E6 scene and one AEB scene, not evidence
of vehicle safety or of independent effectiveness. The largest contributor was not a controller gain but the
**authority cap** — the same knob E6 introduced — which is the honest result: the loop's first win is
"steer less when the estimate is noisy", not "steer better".
