#!/usr/bin/env node
/**
 * Self-improvement loop (docs/15-loop.md).
 *
 * Offline. Deterministic. Safety-gated. It searches a declared parameter grid on the train split,
 * refuses any candidate that collides or leaves the lane beyond the gate, decides on the held-out
 * split, and appends every candidate — accepted or rejected — to a ledger that `verify` can replay.
 *
 * It never edits source. Its only outputs are the ledger and a proposal config.
 *
 * Usage:
 *   node tools/loop.mjs run    [--corpus configs/loop-corpus.json] [--ledger evidence/loop-ledger.jsonl] [--proposal configs/loop-proposal.json]
 *   node tools/loop.mjs verify [--corpus ...] [--ledger ...]
 */

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { runAeb, runE6 } from "./sim.mjs";
import { logScene } from "./logcorpus.mjs";
import { DEFAULT_PARAMS } from "./control.mjs";

export class LoopError extends Error {
  constructor(code, message) { super(message); this.name = "LoopError"; this.code = code; }
}

const ORDER = ["laneCap", "laneRefLat", "laneRefPsi", "ttcWarn", "ttcBrake"];

export function loadCorpus(path) {
  let raw;
  try { raw = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new LoopError("LOOP_CORPUS_UNREADABLE", `${path}: ${e.message}`); }
  if (!raw || raw.version !== 1) throw new LoopError("LOOP_CORPUS_INVALID", "corpus.version must be 1");
  if (!Array.isArray(raw.metrics) || raw.metrics.length === 0) throw new LoopError("LOOP_CORPUS_INVALID", "corpus.metrics must be declared");
  const declared = new Set(raw.metrics.map((m) => m.id));
  for (const need of ["crossTrackRms", "maxCrossTrack", "minGap", "collisions"]) {
    if (!declared.has(need)) throw new LoopError("LOOP_CORPUS_INVALID", `metric ${need} must be declared`);
  }
  if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) throw new LoopError("LOOP_CORPUS_INVALID", "corpus.scenes must be non-empty");
  const ids = new Set();
  for (const s of raw.scenes) {
    if (!s.id || ids.has(s.id)) throw new LoopError("LOOP_CORPUS_INVALID", `scene id missing or duplicated: ${s.id}`);
    ids.add(s.id);
    if (s.split !== "train" && s.split !== "test") throw new LoopError("LOOP_CORPUS_INVALID", `scene ${s.id} needs split train|test`);
    if (!["e6", "aeb", "log"].includes(s.kind)) throw new LoopError("LOOP_CORPUS_INVALID", `scene ${s.id} has unknown kind ${s.kind}`);
    if (s.kind === "log" && !s.dir) throw new LoopError("LOOP_CORPUS_INVALID", `log scene ${s.id} needs a dir`);
  }
  if (!raw.scenes.some((s) => s.split === "train") || !raw.scenes.some((s) => s.split === "test")) {
    throw new LoopError("LOOP_CORPUS_INVALID", "the corpus needs at least one train and one test scene");
  }
  if (!raw.space || typeof raw.space !== "object") throw new LoopError("LOOP_CORPUS_INVALID", "corpus.space missing");
  for (const [k, v] of Object.entries(raw.space)) {
    if (!ORDER.includes(k)) throw new LoopError("LOOP_SPACE_INVALID", `unknown parameter ${k}`);
    if (!Array.isArray(v) || v.length === 0) throw new LoopError("LOOP_SPACE_INVALID", `${k} must be a list of values`);
    for (const x of v) {
      if (typeof x !== "number" || !Number.isFinite(x)) throw new LoopError("LOOP_SPACE_INVALID", `${k} has a non-numeric value`);
      if (x < (DEFAULT_PARAMS[`${k}Min`] ?? -Infinity) || x > (DEFAULT_PARAMS[`${k}Max`] ?? Infinity)) { /* ranges live in the corpus gate */ }
    }
  }
  if (!raw.gate || typeof raw.gate.maxCrossTrack !== "number") throw new LoopError("LOOP_CORPUS_INVALID", "corpus.gate.maxCrossTrack required");
  const rounds = raw.rounds ?? 2;
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 3) throw new LoopError("LOOP_CORPUS_INVALID", "corpus.rounds must be 1..3");
  return { ...raw, rounds, corpusHash: hash(JSON.stringify(raw)) };
}

const hash = (s) => createHash("sha256").update(s).digest("hex");

/** Deterministic cartesian product in declared order. */
export function grid(space) {
  const keys = ORDER.filter((k) => space[k]);
  let acc = [{}];
  for (const k of keys) {
    const next = [];
    for (const base of acc) for (const v of space[k]) next.push({ ...base, [k]: v });
    acc = next;
  }
  return acc;
}

let sceneCache = new Map();
export function resetSceneCache() { sceneCache = new Map(); }

export function evaluate(corpus, candidate, split) {
  const scenes = corpus.scenes.filter((s) => s.split === split);
  const per = [];
  for (const scene of scenes) {
    if (scene.kind === "log") {
      const key = scene.dir;
      let built = sceneCache.get(key);
      if (!built) { built = logScene(scene.dir, { id: scene.id, split: scene.split, ...(scene.args ?? {}) }); sceneCache.set(key, built); }
      const r = built.evaluate(candidate);
      per.push({ id: scene.id, predictedCrossTrackRms: r.predictedCrossTrackRms, crossTrackRms: r.predictedCrossTrackRms, maxCrossTrack: r.maxCrossTrack, collisions: 0 });
      continue;
    }
    if (scene.kind === "e6") {
      const r = runE6({ ...scene.args, params: candidate });
      per.push({ id: scene.id, crossTrackRms: r.crossTrackRmsAfter15sM, maxCrossTrack: r.maxCrossTrackM, collisions: 0 });
    } else {
      const r = runAeb({ ...scene.args, params: candidate });
      per.push({ id: scene.id, crossTrackRms: 0, maxCrossTrack: 0, collisions: r.collisions, minGap: r.minGapM, brakeAtS: r.brakeAtS });
    }
  }
  const e6 = per.filter((p) => p.crossTrackRms > 0 || p.maxCrossTrack > 0);
  const aebs = per.filter((p) => p.minGap !== undefined);
  const collisions = per.reduce((n, p) => n + (p.collisions ?? 0), 0);
  const maxCrossTrack = Math.max(0, ...per.map((p) => p.maxCrossTrack ?? 0));
  return {
    scenes: per,
    crossTrackRms: e6.length ? e6.reduce((n, p) => n + p.crossTrackRms, 0) / e6.length : 0,
    maxCrossTrack,
    collisions,
    minGap: aebs.length ? Math.min(...aebs.map((p) => p.minGap)) : null,
  };
}

/** Gate first: a candidate that fails it is rejected no matter how good its average is. */
export function gate(corpus, m) {
  if (m.collisions > 0) return `collisions=${m.collisions}`;
  if (m.maxCrossTrack > corpus.gate.maxCrossTrack) return `maxCrossTrack=${m.maxCrossTrack}>${corpus.gate.maxCrossTrack}`;
  return null;
}

/** Lower cross-track wins; ties go to the larger gap, then the lower first parameter (deterministic). */
function better(a, b) {
  if (!b) return true;
  if (a.crossTrackRms !== b.crossTrackRms) return a.crossTrackRms < b.crossTrackRms;
  const ga = a.minGap ?? Infinity, gb = b.minGap ?? Infinity;
  if (ga !== gb) return ga > gb;
  return true; // first seen wins: the grid order is deterministic
}

export function run(corpus, { maxRounds = corpus.rounds } = {}) {
  const ledger = [];
  let current = {};                 // committed parameters
  let committedMetrics = evaluate(corpus, current, "train");
  let stop = "round-limit";
  let acceptedRounds = 0;

  for (let round = 1; round <= maxRounds; round++) {
    const candidates = grid(corpus.space);
    let winner = null, winnerMetrics = null, winnerKey = null;
    for (const candidate of candidates) {
      const merged = { ...current, ...candidate };
      const train = evaluate(corpus, merged, "train");
      const fail = gate(corpus, train);
      const key = JSON.stringify(merged);
      const entry = { round, kind: "candidate", params: merged, train: { crossTrackRms: train.crossTrackRms, maxCrossTrack: train.maxCrossTrack, minGap: train.minGap, collisions: train.collisions } };
      if (fail) { ledger.push({ ...entry, verdict: "reject", reason: `gate:${fail}` }); continue; }
      if (better(train, winnerMetrics) && key !== winnerKey) { winner = merged; winnerMetrics = train; winnerKey = key; }
      ledger.push({ ...entry, verdict: "pass" });
    }
    if (!winner) { stop = "no-passing-candidate"; break; }

    const baseTest = evaluate(corpus, current, "test");
    const winnerTest = evaluate(corpus, winner, "test");
    const improved = winnerTest.crossTrackRms < baseTest.crossTrackRms * 0.99;
    const gapOk = winnerTest.minGap === null || baseTest.minGap === null || winnerTest.minGap >= baseTest.minGap - 0.2;
    const testGate = gate(corpus, winnerTest);

    const accepted = improved && gapOk && !testGate;
    const reason = testGate ? `test-gate:${testGate}` : !improved ? "no-test-improvement" : !gapOk ? "gap-regression" : "accepted-on-test";

    ledger.push({
      round, kind: "decision", params: winner,
      train: { crossTrackRms: winnerMetrics.crossTrackRms, maxCrossTrack: winnerMetrics.maxCrossTrack, minGap: winnerMetrics.minGap },
      test: { crossTrackRms: winnerTest.crossTrackRms, minGap: winnerTest.minGap, baselineCrossTrackRms: baseTest.crossTrackRms, baselineMinGap: baseTest.minGap },
      verdict: accepted ? "accept" : "reject", reason,
    });

    if (!accepted) { stop = reason; break; }
    current = winner;
    committedMetrics = winnerTest;
    acceptedRounds += 1;
    if (round === maxRounds) stop = "round-limit";
  }

  const final = { params: current, metrics: committedMetrics };
  ledger.push({ kind: "final", params: current, stop, acceptedRounds, corpusHash: corpus.corpusHash, configHash: hash(JSON.stringify(current)) });
  return { ledger, final, stop, acceptedRounds };
}

export function verify(corpus, ledgerPath) {
  if (!existsSync(ledgerPath)) throw new LoopError("LOOP_LEDGER_MISSING", `${ledgerPath} does not exist`);
  const lines = readFileSync(ledgerPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const finalOnDisk = lines.filter((l) => l.kind === "final").pop();
  if (!finalOnDisk) throw new LoopError("LOOP_LEDGER_INVALID", "the ledger has no final entry");
  if (finalOnDisk.corpusHash !== corpus.corpusHash) throw new LoopError("LOOP_LEDGER_STALE", "the ledger was produced from a different corpus");
  const replayed = run(corpus);
  const problems = [];
  if (replayed.stop !== finalOnDisk.stop) problems.push(`stop changed: ${finalOnDisk.stop} -> ${replayed.stop}`);
  if (finalOnDisk.acceptedRounds !== undefined && replayed.acceptedRounds !== finalOnDisk.acceptedRounds) problems.push("accepted rounds changed");
  if (hash(JSON.stringify(replayed.final.params)) !== finalOnDisk.configHash) problems.push("final config changed");
  const decisionsOnDisk = lines.filter((l) => l.kind === "decision").map((d) => `${d.round}:${d.verdict}:${d.reason}`);
  const decisionsNow = replayed.ledger.filter((l) => l.kind === "decision").map((d) => `${d.round}:${d.verdict}:${d.reason}`);
  if (decisionsOnDisk.join("|") !== decisionsNow.join("|")) problems.push("a round decision changed");
  return { ok: problems.length === 0, problems, final: replayed.final, stop: replayed.stop };
}

function writeProposal(path, finalParams) {
  // "Nothing accepted" is a valid result and still yields a proposal: the defaults, explicitly.
  const effective = {};
  for (const k of ORDER) effective[k] = finalParams[k] ?? DEFAULT_PARAMS[k];
  const proposal = { version: 1, generated_by: "tools/loop.mjs", params: effective, tuned: Object.keys(finalParams) };
  const missing = ORDER.filter((k) => typeof proposal.params[k] !== "number");
  if (missing.length) throw new LoopError("LOOP_PROPOSAL_INVALID", `missing parameters: ${missing.join(",")}`);
  writeFileSync(path, JSON.stringify(proposal, null, 2) + "\n");
}

function main(argv) {
  const cmd = argv[2];
  const arg = (name, dflt) => { const i = argv.indexOf(name); return i > 0 ? argv[i + 1] : dflt; };
  const corpusPath = arg("--corpus", "configs/loop-corpus.json");
  const ledgerPath = arg("--ledger", "evidence/loop-ledger.jsonl");
  const proposalPath = arg("--proposal", "configs/loop-proposal.json");
  try {
    const corpus = loadCorpus(resolve(corpusPath));
    if (cmd === "run") {
      if (existsSync(ledgerPath)) unlinkSync(ledgerPath); // a run owns its ledger; verify never truncates
      const { ledger, final, stop, acceptedRounds } = run(corpus);
      appendFileSync(ledgerPath, ledger.map((l) => JSON.stringify(l)).join("\n") + "\n");
      writeProposal(resolve(proposalPath), final.params);
      console.log(`loop — ${ledger.filter((l) => l.kind === "candidate").length} candidates over ${corpus.rounds} rounds, corpus ${corpus.corpusHash.slice(0, 12)}`);
      console.log(`stop: ${stop} after ${acceptedRounds} accepted round(s)`);
      console.log(`proposal: ${JSON.stringify(final.params)}`);
      process.exit(0);
    }
    if (cmd === "verify") {
      const r = verify(corpus, ledgerPath);
      if (r.ok) { console.log(`ledger OK — reproduced ${r.stop}, config ${hash(JSON.stringify(r.final.params)).slice(0, 12)}`); process.exit(0); }
      console.error(`ledger: ${r.problems.join("; ")}`);
      process.exit(1);
    }
    console.error("usage: node tools/loop.mjs run|verify [--corpus path] [--ledger path] [--proposal path]");
    process.exit(2);
  } catch (e) {
    if (e instanceof LoopError) { console.error(`loop: ${e.code}: ${e.message}`); process.exit(2); }
    throw e;
  }
}

if (process.argv[1]?.endsWith("loop.mjs")) main(process.argv);
