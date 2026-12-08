/**
 * Loop-engine assertions (docs/15-loop.md). Imported by tools/test.mjs.
 *
 * The engine is the component that could make the system confidently worse, so these tests attack it
 * where it would lie: a corpus without a split, a ledger that no longer reproduces, a candidate that
 * wins on the training split only, and a tampered decision line.
 */

import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LoopError, evaluate, gate, grid, loadCorpus, run, verify } from "./loop.mjs";

const CORPUS = "configs/loop-corpus.json";
const corpus = () => loadCorpus(CORPUS);

function isLoopError(fn, code) {
  try { fn(); return false; } catch (e) { return e instanceof LoopError && (code ? e.code === code : true); }
}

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

  assert("the shipped corpus accepts at least one round on the test split (G6)", (() => {
    const r = run(corpus());
    const accepted = r.ledger.filter((l) => l.kind === "decision" && l.verdict === "accept");
    return { pass: accepted.length >= 1 && accepted.every((d) => d.test.crossTrackRms < d.test.baselineCrossTrackRms) , detail: `${accepted.length} accepted` };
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
      return { pass: ok.ok && acceptedRounds >= 1 && (tamperFails || !bad.ok), detail: `${acceptedRounds} accepted, tamper ${bad.ok ? "undetected" : "detected"}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("every decision records the train and test metrics it decided on (G16)", (() => {
    const r = run(corpus());
    const d = r.ledger.filter((l) => l.kind === "decision");
    return { pass: d.length > 0 && d.every((x) => typeof x.train.crossTrackRms === "number" && typeof x.test.crossTrackRms === "number" && typeof x.test.baselineCrossTrackRms === "number") };
  })());
}
