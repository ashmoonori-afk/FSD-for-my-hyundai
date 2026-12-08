#!/usr/bin/env node
/**
 * Self-improvement loop (docs/15-loop.md).
 *
 * Offline. Deterministic. Safety-gated. It searches a declared parameter grid on the train split,
 * refuses any candidate that collides or leaves the lane beyond the gate, decides on the held-out
 * split, and writes every candidate — accepted or rejected — to a ledger that `verify` replays row
 * for row.
 *
 * It never edits source. Its only outputs are the ledger and a proposal config, and it refuses to
 * overwrite either unless --replace is given; both are written only after the whole run succeeded.
 *
 * Usage:
 *   node tools/loop.mjs run    [--corpus configs/loop-corpus.json] [--ledger <new-file>] [--proposal <new-file>] [--replace]
 *   node tools/loop.mjs verify [--corpus ...] [--ledger ...] [--proposal ...]
 */

import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runAeb, runE6 } from "./sim.mjs";
import { logScene } from "./logcorpus.mjs";
import { generate } from "./logsim.mjs";
import { DEFAULT_PARAMS } from "./control.mjs";

export class LoopError extends Error {
  constructor(code, message) { super(message); this.name = "LoopError"; this.code = code; }
}

const ORDER = ["laneCap", "laneRefLat", "laneRefPsi", "ttcWarn", "ttcBrake"];

/**
 * Offline search domains. These are sanity bounds for a simulation, not an agreed vehicle envelope;
 * widening them is the owner's decision. laneCap stays below 1 (control.mjs: full authority oscillates).
 */
const DOMAIN = { laneCap: [0.05, 0.95], laneRefLat: [0.05, 1], laneRefPsi: [0.005, 0.2], ttcWarn: [0.5, 6], ttcBrake: [0.3, 4] };
const MAX_GRID = 256;
const SCENE_ARGS = {
  e6: ["seed", "v", "seconds", "offset", "sigmaLat", "sigmaPsiDeg", "scheduled", "delayMs"],
  aeb: ["seed", "vEgo", "vLead", "gap", "leadBrakeAt", "seconds"],
  log: ["stride", "maxConditions", "horizonS"],
};

const hash = (s) => createHash("sha256").update(s).digest("hex");
const invalid = (msg) => new LoopError("LOOP_CORPUS_INVALID", msg);

/** Every parameter inside its domain and the brake threshold below the warning threshold. */
export function checkParams(params) {
  for (const [k, v] of Object.entries(params)) {
    if (!ORDER.includes(k)) throw new LoopError("LOOP_SPACE_INVALID", `unknown parameter ${k}`);
    const [lo, hi] = DOMAIN[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new LoopError("LOOP_SPACE_INVALID", `${k}=${v} is outside ${lo}..${hi}`);
  }
  const warn = params.ttcWarn ?? DEFAULT_PARAMS.ttcWarn, brake = params.ttcBrake ?? DEFAULT_PARAMS.ttcBrake;
  if (!(brake < warn)) throw new LoopError("LOOP_SPACE_INVALID", `ttcBrake ${brake} must be below ttcWarn ${warn}`);
}

/** Build a run-scoped log scene: a declared recording dir, or a synthetic fixture generated in temp. */
function prepareLog(scene) {
  const opts = { id: scene.id, split: scene.split, ...(scene.args ?? {}) };
  if (scene.dir) return logScene(scene.dir, opts);
  const { seed, seconds } = scene.synthetic;
  if (!Number.isInteger(seed) || !Number.isFinite(seconds) || seconds < 2 || seconds > 120) throw invalid(`scene ${scene.id}: synthetic needs an integer seed and 2..120 seconds`);
  const tmp = mkdtempSync(join(tmpdir(), "lrv-fixture-"));
  try {
    const dir = join(tmp, "log");
    generate(dir, { seed, seconds });
    return logScene(dir, opts);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

export function loadCorpus(path) {
  let raw;
  try { raw = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new LoopError("LOOP_CORPUS_UNREADABLE", `${path}: ${e.message}`); }
  if (!raw || raw.version !== 1) throw invalid("corpus.version must be 1");
  if (!Array.isArray(raw.metrics) || raw.metrics.length === 0) throw invalid("corpus.metrics must be declared");
  const declared = new Set(raw.metrics.map((m) => m.id));
  for (const need of ["crossTrackRms", "maxCrossTrack", "minGap", "collisions"]) {
    if (!declared.has(need)) throw invalid(`metric ${need} must be declared`);
  }
  if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) throw invalid("corpus.scenes must be non-empty");
  const ids = new Set();
  for (const s of raw.scenes) {
    if (!s.id || ids.has(s.id)) throw invalid(`scene id missing or duplicated: ${s.id}`);
    ids.add(s.id);
    if (s.split !== "train" && s.split !== "test") throw invalid(`scene ${s.id} needs split train|test`);
    if (!SCENE_ARGS[s.kind]) throw invalid(`scene ${s.id} has unknown kind ${s.kind}`);
    for (const [k, v] of Object.entries(s.args ?? {})) {
      if (!SCENE_ARGS[s.kind].includes(k)) throw invalid(`scene ${s.id}: unknown argument ${k}`);
      if (k === "scheduled" ? typeof v !== "boolean" : typeof v !== "number" || !Number.isFinite(v)) throw invalid(`scene ${s.id}: ${k} has an invalid value`);
    }
    if (s.kind === "log" && !s.dir === !s.synthetic) throw invalid(`log scene ${s.id} needs exactly one of dir or synthetic`);
  }
  if (!raw.scenes.some((s) => s.split === "train") || !raw.scenes.some((s) => s.split === "test")) {
    throw invalid("the corpus needs at least one train and one test scene");
  }
  const kinds = new Set(raw.scenes.map((s) => s.kind));
  // A predicted log excursion and a simulated E6 RMS are different observables; never average them.
  if (kinds.has("log") && kinds.has("e6")) throw invalid("a corpus cannot mix log and e6 scenes: their cross-track metrics differ");

  if (!raw.space || typeof raw.space !== "object") throw invalid("corpus.space missing");
  let size = 1;
  for (const [k, v] of Object.entries(raw.space)) {
    if (!ORDER.includes(k)) throw new LoopError("LOOP_SPACE_INVALID", `unknown parameter ${k}`);
    if (!Array.isArray(v) || v.length === 0) throw new LoopError("LOOP_SPACE_INVALID", `${k} must be a list of values`);
    size *= v.length;
  }
  if (size > MAX_GRID) throw new LoopError("LOOP_SPACE_INVALID", `the grid has ${size} candidates, more than ${MAX_GRID}`);
  for (const c of grid(raw.space)) checkParams(c);
  if (!kinds.has("aeb") && (raw.space.ttcWarn || raw.space.ttcBrake)) throw new LoopError("LOOP_SPACE_INVALID", "TTC parameters need an aeb scene that measures them");

  if (!raw.gate || typeof raw.gate.maxCrossTrack !== "number" || !(raw.gate.maxCrossTrack > 0)) throw invalid("corpus.gate.maxCrossTrack must be a positive number");
  const rounds = raw.rounds ?? 2;
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 3) throw invalid("corpus.rounds must be 1..3");

  // Prepare every log scene once. The corpus identity covers the recordings' bytes, not only this JSON.
  const prepared = new Map();
  const owner = new Map();
  for (const s of raw.scenes.filter((x) => x.kind === "log")) {
    const scene = prepareLog(s);
    const other = owner.get(scene.hash);
    if (other) throw invalid(`scenes ${other} and ${s.id} are the same recording`);
    owner.set(scene.hash, s.id);
    prepared.set(s.id, scene);
  }
  const logHashes = [...prepared].map(([id, s]) => `${id}:${s.hash}`).join(",");
  return { ...raw, rounds, prepared, corpusHash: hash(JSON.stringify(raw) + "\0" + logHashes) };
}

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

const unavailable = (id, metric) => new LoopError("LOOP_METRIC_UNAVAILABLE", `scene ${id}: ${metric} has no samples`);

export function evaluate(corpus, candidate, split) {
  const per = [];
  for (const scene of corpus.scenes.filter((s) => s.split === split)) {
    if (scene.kind === "log") {
      const r = corpus.prepared.get(scene.id).evaluate(candidate);
      per.push({ id: scene.id, lateral: true, predictedCrossTrackRms: r.predictedCrossTrackRms, crossTrackRms: r.predictedCrossTrackRms, maxCrossTrack: r.maxCrossTrack, collisions: null });
    } else if (scene.kind === "e6") {
      const r = runE6({ ...scene.args, params: candidate });
      if (r.crossTrackRmsAfter15sM === null) throw unavailable(scene.id, "crossTrackRms");
      per.push({ id: scene.id, lateral: true, crossTrackRms: r.crossTrackRmsAfter15sM, maxCrossTrack: r.maxCrossTrackM, collisions: 0 });
    } else {
      const r = runAeb({ ...scene.args, params: candidate });
      per.push({ id: scene.id, lateral: false, collisions: r.collisions, minGap: r.minGapM, brakeAtS: r.brakeAtS });
    }
  }
  const lateral = per.filter((p) => p.lateral);
  const aebs = per.filter((p) => p.minGap !== undefined);
  const counted = per.filter((p) => p.collisions !== null);
  return {
    scenes: per,
    crossTrackRms: lateral.length ? lateral.reduce((n, p) => n + p.crossTrackRms, 0) / lateral.length : 0,
    maxCrossTrack: Math.max(0, ...lateral.map((p) => p.maxCrossTrack)),
    collisions: counted.length ? counted.reduce((n, p) => n + p.collisions, 0) : null, // null: not evaluated
    minGap: aebs.length ? Math.min(...aebs.map((p) => p.minGap)) : null,
  };
}

/** Gate first: a candidate that fails it is rejected no matter how good its average is. Unmeasured fails. */
export function gate(corpus, m) {
  const longitudinal = corpus.scenes.some((s) => s.kind !== "log");
  if (m.collisions === null ? longitudinal : !Number.isInteger(m.collisions)) return `unmeasured:collisions`;
  if (!Number.isFinite(m.maxCrossTrack)) return `unmeasured:maxCrossTrack`;
  if (m.collisions > 0) return `collisions=${m.collisions}`;
  if (m.maxCrossTrack > corpus.gate.maxCrossTrack) return `maxCrossTrack=${m.maxCrossTrack}>${corpus.gate.maxCrossTrack}`;
  return null;
}

/** Lower cross-track wins, then the larger gap; on an exact tie the first candidate in grid order stays. */
export function better(a, b) {
  if (!b) return true;
  if (a.crossTrackRms !== b.crossTrackRms) return a.crossTrackRms < b.crossTrackRms;
  const ga = a.minGap ?? Infinity, gb = b.minGap ?? Infinity;
  return ga > gb;
}

export function run(corpus, { maxRounds = corpus.rounds } = {}) {
  const ledger = [];
  let current = {};                 // committed parameters
  let committedMetrics = evaluate(corpus, current, "train");
  let stop = "round-limit";
  let acceptedRounds = 0;

  for (let round = 1; round <= maxRounds; round++) {
    let winner = null, winnerMetrics = null;
    for (const candidate of grid(corpus.space)) {
      const merged = { ...current, ...candidate };
      const train = evaluate(corpus, merged, "train");
      const fail = gate(corpus, train);
      const entry = { round, kind: "candidate", params: merged, train: { crossTrackRms: train.crossTrackRms, maxCrossTrack: train.maxCrossTrack, minGap: train.minGap, collisions: train.collisions } };
      if (fail) { ledger.push({ ...entry, verdict: "reject", reason: `gate:${fail}` }); continue; }
      if (better(train, winnerMetrics)) { winner = merged; winnerMetrics = train; }
      ledger.push({ ...entry, verdict: "pass" });
    }
    if (!winner) { stop = "no-passing-candidate"; break; }

    const baseTest = evaluate(corpus, current, "test");
    const winnerTest = evaluate(corpus, winner, "test");
    if (!Number.isFinite(baseTest.crossTrackRms) || !Number.isFinite(winnerTest.crossTrackRms)) throw new LoopError("LOOP_METRIC_UNAVAILABLE", "the test cross-track metric is not finite");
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

/** "Nothing accepted" is a valid result and still yields a proposal: the defaults, explicitly. */
export function proposalFor(finalParams) {
  checkParams(finalParams);
  const effective = {};
  for (const k of ORDER) effective[k] = finalParams[k] ?? DEFAULT_PARAMS[k];
  return JSON.stringify({ version: 1, generated_by: "tools/loop.mjs", params: effective, tuned: Object.keys(finalParams) }, null, 2) + "\n";
}

const ledgerText = (ledger) => ledger.map((l) => JSON.stringify(l)).join("\n") + "\n";

/** Replay the corpus and compare the whole ledger row for row, and the proposal byte for byte if given. */
export function verify(corpus, ledgerPath, proposalPath = null) {
  if (!existsSync(ledgerPath)) throw new LoopError("LOOP_LEDGER_MISSING", `${ledgerPath} does not exist`);
  const lines = readFileSync(ledgerPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const finalOnDisk = lines.filter((l) => l.kind === "final").pop();
  if (!finalOnDisk) throw new LoopError("LOOP_LEDGER_INVALID", "the ledger has no final entry");
  if (finalOnDisk.corpusHash !== corpus.corpusHash) throw new LoopError("LOOP_LEDGER_STALE", "the ledger was produced from a different corpus");
  const replayed = run(corpus);
  const problems = [];
  if (lines.length !== replayed.ledger.length) problems.push(`row count changed: ${lines.length} on disk, ${replayed.ledger.length} replayed`);
  const i = replayed.ledger.findIndex((row, k) => JSON.stringify(row) !== JSON.stringify(lines[k]));
  if (i >= 0) problems.push(`row ${i + 1} differs from the replay`);
  if (proposalPath && (!existsSync(proposalPath) || readFileSync(proposalPath, "utf8") !== proposalFor(replayed.final.params))) problems.push(`${proposalPath} is not the replayed proposal`);
  return { ok: problems.length === 0, problems, final: replayed.final, stop: replayed.stop, rounds: replayed.ledger.filter((l) => l.kind === "decision").length };
}

/** Compute both outputs first; publish each through a temp file and a rename only after success. */
export function publish(corpus, ledgerPath, proposalPath, { replace = false } = {}) {
  for (const p of [ledgerPath, proposalPath]) {
    if (existsSync(p) && !replace) throw new LoopError("LOOP_OUTPUT_EXISTS", `${p} exists; choose a new path or pass --replace`);
  }
  const result = run(corpus);
  const proposal = proposalFor(result.final.params);
  for (const [p, text] of [[ledgerPath, ledgerText(result.ledger)], [proposalPath, proposal]]) {
    writeFileSync(`${p}.tmp`, text);
    renameSync(`${p}.tmp`, p);
  }
  return result;
}

function main(argv) {
  const cmd = argv[2];
  const arg = (name, dflt) => { const i = argv.indexOf(name); return i > 0 ? argv[i + 1] : dflt; };
  const corpusPath = arg("--corpus", "configs/loop-corpus.json");
  const ledgerPath = arg("--ledger", "evidence/loop-ledger.jsonl");
  const proposalPath = arg("--proposal", cmd === "verify" ? null : "configs/loop-proposal.json");
  try {
    if (cmd !== "run" && cmd !== "verify") {
      console.error("usage: node tools/loop.mjs run|verify [--corpus path] [--ledger path] [--proposal path] [--replace]");
      process.exit(2);
    }
    const corpus = loadCorpus(resolve(corpusPath));
    if (cmd === "run") {
      const { ledger, final, stop, acceptedRounds } = publish(corpus, resolve(ledgerPath), resolve(proposalPath), { replace: argv.includes("--replace") });
      const rounds = ledger.filter((l) => l.kind === "decision").length;
      console.log(`loop — ${ledger.filter((l) => l.kind === "candidate").length} candidates (grid ${grid(corpus.space).length}) over ${rounds} round(s) run of ${corpus.rounds} allowed, corpus ${corpus.corpusHash.slice(0, 12)}`);
      console.log(`stop: ${stop} after ${acceptedRounds} accepted round(s)`);
      console.log(`proposal: ${JSON.stringify(final.params)}`);
      process.exit(0);
    }
    const r = verify(corpus, ledgerPath, proposalPath);
    if (r.ok) { console.log(`ledger OK — ${r.rounds} round(s) replayed row for row, ${r.stop}, config ${hash(JSON.stringify(r.final.params)).slice(0, 12)}${proposalPath ? ", proposal matches" : ""}`); process.exit(0); }
    console.error(`ledger: ${r.problems.join("; ")}`);
    process.exit(1);
  } catch (e) {
    if (e instanceof LoopError) { console.error(`loop: ${e.code}: ${e.message}`); process.exit(2); }
    throw e;
  }
}

if (process.argv[1]?.endsWith("loop.mjs")) main(process.argv);
