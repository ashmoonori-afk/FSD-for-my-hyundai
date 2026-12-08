/**
 * Loop-engine assertions (docs/15-loop.md). Imported by tools/test.mjs.
 *
 * The engine is the component that could make the system confidently worse, so these tests attack it
 * where it would lie: a corpus without a split, a ledger that no longer reproduces, a candidate that
 * wins on the training split only, and a tampered decision line.
 */

import { appendFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { LoopError, better, checkParams, evaluate, gate, grid, loadCorpus, proposalFor, publish, run, verify } from "./loop.mjs";
import { runE6 } from "./sim.mjs";
import { generate } from "./logsim.mjs";

const CORPUS = "configs/loop-corpus.json";
const corpus = () => loadCorpus(CORPUS);

function isLoopError(fn, code) {
  try { fn(); return false; } catch (e) { return e instanceof LoopError && (code ? e.code === code : true); }
}

/** Run fn(dir, write) in a temp dir; write(name, mutate) stores a mutated copy of the shipped corpus. */
function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lrv-loop-"));
  const write = (name, mutate, base = CORPUS) => {
    const raw = JSON.parse(readFileSync(base, "utf8"));
    mutate(raw);
    const p = join(dir, name);
    writeFileSync(p, JSON.stringify(raw));
    return p;
  };
  try { return fn(dir, write); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A log-only corpus over two recordings in `dir`. */
const logCorpus = (a, b) => (raw) => {
  raw.scenes = [
    { id: "a", kind: "log", split: "train", dir: a, args: { stride: 20, maxConditions: 5 } },
    { id: "b", kind: "log", split: "test", dir: b, args: { stride: 20, maxConditions: 5 } },
  ];
  raw.space = { laneCap: [0.4, 0.7] };
};

export function runLoopTests(assert) {
  assert("the corpus loads with a declared split and metrics (G1, G3)", (() => {
    const c = corpus();
    const train = c.scenes.filter((s) => s.split === "train").length;
    const test = c.scenes.filter((s) => s.split === "test").length;
    return { pass: train > 0 && test > 0 && c.metrics.length >= 4, detail: `${train} train / ${test} test` };
  })());

  assert("a corpus with no split is refused (G1)", (() => {
    const dir = mkdtempSync(join(tmpdir(), "lrv-loop-"));
    try {
      const raw = JSON.parse(readFileSync(CORPUS, "utf8"));
      delete raw.scenes[0].split;
      const p = join(dir, "c.json");
      writeFileSync(p, JSON.stringify(raw));
      return { pass: isLoopError(() => loadCorpus(p), "LOOP_CORPUS_INVALID") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("malformed JSON fails closed (G17)", (() => {
    const dir = mkdtempSync(join(tmpdir(), "lrv-loop-"));
    try {
      const p = join(dir, "c.json");
      writeFileSync(p, "{not json");
      return { pass: isLoopError(() => loadCorpus(p), "LOOP_CORPUS_UNREADABLE") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("an unknown parameter is refused (G10)", (() => {
    const dir = mkdtempSync(join(tmpdir(), "lrv-loop-"));
    try {
      const raw = JSON.parse(readFileSync(CORPUS, "utf8"));
      raw.space.bogus = [1];
      const p = join(dir, "c.json");
      writeFileSync(p, JSON.stringify(raw));
      return { pass: isLoopError(() => loadCorpus(p), "LOOP_SPACE_INVALID") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("rounds above three are refused (G15)", (() => {
    const dir = mkdtempSync(join(tmpdir(), "lrv-loop-"));
    try {
      const raw = JSON.parse(readFileSync(CORPUS, "utf8"));
      raw.rounds = 9;
      const p = join(dir, "c.json");
      writeFileSync(p, JSON.stringify(raw));
      return { pass: isLoopError(() => loadCorpus(p), "LOOP_CORPUS_INVALID") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the grid is finite, ordered and stable (G11, G18)", (() => {
    const c = corpus();
    const a = grid(c.space), b = grid(c.space);
    const size = Object.values(c.space).reduce((n, v) => n * v.length, 1);
    return { pass: a.length === size && JSON.stringify(a) === JSON.stringify(b), detail: `${a.length} candidates` };
  })());

  assert("evaluation on train never touches a test scene (G5)", (() => {
    const c = corpus();
    const trainIds = new Set(c.scenes.filter((s) => s.split === "train").map((s) => s.id));
    const m = evaluate(c, {}, "train");
    return { pass: m.scenes.every((s) => trainIds.has(s.id)), detail: m.scenes.map((s) => s.id).join(",") };
  })());

  assert("the gate rejects a collision outright (G4)", (() => {
    const c = corpus();
    return { pass: gate(c, { collisions: 1, maxCrossTrack: 0 }) === "collisions=1" && gate(c, { collisions: 0, maxCrossTrack: 99 }) !== null && gate(c, { collisions: 0, maxCrossTrack: 0 }) === null };
  })());

  assert("two runs produce the same decisions and the same final config (G2, G12)", (() => {
    const a = run(corpus());
    const b = run(corpus());
    return { pass: JSON.stringify(a.ledger) === JSON.stringify(b.ledger), detail: `${a.ledger.length} entries` };
  })());

  assert("every accepted round beat its test baseline by more than 1 %, whatever the count (G6)", (() => {
    const r = run(corpus());
    const accepted = r.ledger.filter((l) => l.kind === "decision" && l.verdict === "accept");
    return { pass: accepted.every((d) => d.test.crossTrackRms < d.test.baselineCrossTrackRms * 0.99), detail: `${accepted.length} accepted` };
  })());

  assert("an early lane departure fails the gate even if it recovers before the scored window (review G1)", (() => {
    const e = runE6({ offset: 3, seconds: 20 });
    return { pass: e.maxCrossTrackM >= 3 && gate(corpus(), { collisions: 0, maxCrossTrack: e.maxCrossTrackM }) !== null, detail: `peak ${e.maxCrossTrackM.toFixed(3)} m` };
  })());

  assert("a scene with no scored samples is unavailable, not zero (review G1)", inTemp((dir, write) => {
    const p = write("short.json", (raw) => { raw.scenes[0].args.seconds = 10; });
    const e = runE6({ seconds: 10 });
    return { pass: e.crossTrackRmsAfter15sM === null && isLoopError(() => evaluate(loadCorpus(p), {}, "train"), "LOOP_METRIC_UNAVAILABLE") };
  }));

  assert("verify rejects a ledger with a candidate removed or a score altered (review G2)", inTemp((dir) => {
    const c = corpus();
    const { ledger } = run(c);
    const save = (name, rows) => { const p = join(dir, name); writeFileSync(p, rows.map((l) => JSON.stringify(l)).join("\n") + "\n"); return p; };
    const i = ledger.findIndex((l) => l.kind === "candidate");
    const missing = save("missing.jsonl", ledger.filter((_, k) => k !== i));
    const altered = save("altered.jsonl", ledger.map((l, k) => (k === i ? { ...l, train: { ...l.train, crossTrackRms: l.train.crossTrackRms + 0.001 } } : l)));
    const honest = save("honest.jsonl", ledger);
    return { pass: verify(c, honest).ok && !verify(c, missing).ok && !verify(c, altered).ok };
  }));

  assert("the corpus identity covers the recordings' bytes, and one recording cannot sit in both splits (review G3)", inTemp((dir, write) => {
    const a = join(dir, "a"), b = join(dir, "b");
    generate(a, { seconds: 6, seed: 1 });
    generate(b, { seconds: 6, seed: 2 });
    const p = write("logs.json", logCorpus(a, b), "configs/loop-corpus-logs.json");
    const before = loadCorpus(p).corpusHash;
    appendFileSync(join(a, "manifest.json"), " ");
    const after = loadCorpus(p).corpusHash;
    const alias = write("alias.json", logCorpus(a, a + "/."), "configs/loop-corpus-logs.json");
    return { pass: before !== after && isLoopError(() => loadCorpus(alias), "LOOP_CORPUS_INVALID"), detail: `${before.slice(0, 8)} -> ${after.slice(0, 8)}` };
  }));

  assert("invalid search inputs and unmeasured metrics fail closed (review G7)", inTemp((dir, write) => {
    const negative = write("neg.json", (raw) => { raw.space.laneCap = [-1]; });
    const order = write("order.json", (raw) => { raw.space.ttcBrake = [3]; });
    const huge = write("huge.json", (raw) => { raw.space.laneCap = Array.from({ length: 20 }, (_, i) => 0.1 + i * 0.04); raw.space.laneRefLat = Array.from({ length: 20 }, (_, i) => 0.1 + i * 0.04); });
    const arg = write("arg.json", (raw) => { raw.scenes[0].args.sigmaLatt = 1; });
    const c = corpus();
    return { pass: isLoopError(() => loadCorpus(negative), "LOOP_SPACE_INVALID") && isLoopError(() => loadCorpus(order), "LOOP_SPACE_INVALID")
      && isLoopError(() => loadCorpus(huge), "LOOP_SPACE_INVALID") && isLoopError(() => loadCorpus(arg), "LOOP_CORPUS_INVALID")
      && gate(c, { collisions: 0, maxCrossTrack: NaN }) !== null && gate(c, { collisions: undefined, maxCrossTrack: 0 }) !== null
      && isLoopError(() => proposalFor({ ttcWarn: 1, ttcBrake: 2 }), "LOOP_SPACE_INVALID") && isLoopError(() => checkParams({ laneCap: 0 }), "LOOP_SPACE_INVALID") };
  }));

  assert("a run refuses to overwrite, and a failed evaluation leaves the old ledger untouched (review G8)", inTemp((dir, write) => {
    const ledger = join(dir, "ledger.jsonl"), proposal = join(dir, "proposal.json");
    writeFileSync(ledger, "old ledger\n");
    const refused = isLoopError(() => publish(corpus(), ledger, proposal), "LOOP_OUTPUT_EXISTS");
    const failing = write("short.json", (raw) => { raw.scenes[0].args.seconds = 10; });
    const r = spawnSync(process.execPath, ["tools/loop.mjs", "run", "--corpus", failing, "--ledger", ledger, "--proposal", proposal, "--replace"], { encoding: "utf8" });
    return { pass: refused && r.status === 2 && readFileSync(ledger, "utf8") === "old ledger\n" && readdirSync(dir).filter((f) => f.startsWith("proposal")).length === 0, detail: `exit ${r.status}` };
  }));

  assert("a log-only corpus reports longitudinal metrics as not evaluated and cannot tune TTC (review G9)", inTemp((dir, write) => {
    const a = join(dir, "a"), b = join(dir, "b");
    generate(a, { seconds: 6, seed: 1 });
    generate(b, { seconds: 6, seed: 2 });
    const p = write("logs.json", logCorpus(a, b), "configs/loop-corpus-logs.json");
    const m = evaluate(loadCorpus(p), {}, "train");
    const ttc = write("ttc.json", (raw) => { logCorpus(a, b)(raw); raw.space.ttcWarn = [2.5]; }, "configs/loop-corpus-logs.json");
    return { pass: m.collisions === null && m.minGap === null && isLoopError(() => loadCorpus(ttc), "LOOP_SPACE_INVALID") };
  }));

  assert("an exact tie keeps the first candidate in grid order (review G19)", (() => {
    const m = { crossTrackRms: 0.5, minGap: 1 };
    return { pass: better({ ...m }, m) === false && better({ ...m, crossTrackRms: 0.4 }, m) === true };
  })());

  assert("a round that cannot beat the test baseline is rejected, not rounded up (G6, G7)", (() => {
    const r = run(corpus());
    const rejected = r.ledger.filter((l) => l.kind === "decision" && l.verdict === "reject");
    return { pass: rejected.length >= 1 && rejected.every((d) => typeof d.reason === "string" && d.reason.length > 0), detail: rejected.map((d) => d.reason).join(",") };
  })());

  assert("the ledger carries both hashes and reproduces itself (G8, G9, G16)", (() => {
    const dir = mkdtempSync(join(tmpdir(), "lrv-loop-"));
    try {
      const c = corpus();
      const { ledger, acceptedRounds } = run(c);
      const p = join(dir, "ledger.jsonl");
      writeFileSync(p, ledger.map((l) => JSON.stringify(l)).join("\n") + "\n");
      const ok = verify(c, p);
      const tampered = ledger.map((l) => (l.kind === "decision" ? { ...l, verdict: l.verdict === "accept" ? "reject" : "accept" } : l));
      const p2 = join(dir, "tampered.jsonl");
      writeFileSync(p2, tampered.map((l) => JSON.stringify(l)).join("\n") + "\n");
      let tamperFails = false;
      try { verify(c, p2); } catch { tamperFails = true; }
      const bad = verify(c, p2);
      return { pass: ok.ok && (tamperFails || !bad.ok), detail: `${acceptedRounds} accepted, tamper ${bad.ok ? "undetected" : "detected"}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("every decision records the train and test metrics it decided on (G16)", (() => {
    const r = run(corpus());
    const d = r.ledger.filter((l) => l.kind === "decision");
    return { pass: d.length > 0 && d.every((x) => typeof x.train.crossTrackRms === "number" && typeof x.test.crossTrackRms === "number" && typeof x.test.baselineCrossTrackRms === "number") };
  })());
}
