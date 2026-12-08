#!/usr/bin/env node
/**
 * One local check for the whole repository: syntax, tests, the document gates, every budget scenario,
 * the one config that must be refused, and a row-for-row replay of each shipped loop ledger and its
 * proposal. No dependencies.
 *
 * Every file in configs/ belongs to exactly one family below; an unclassified file fails the check,
 * so a new config cannot reach the wrong consumer. A budget row that prints FAIL is a model result
 * and still exits 0; only a malformed config exits 2.
 *
 * Usage: node tools/check.mjs
 */

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const node = (args) => spawnSync(process.execPath, args, { encoding: "utf8" });
const tools = readdirSync("tools").filter((f) => /\.(mjs|cjs)$/.test(f)).map((f) => `tools/${f}`);
const BUDGET = ["analysis-2k-coarse", "analysis-2k", "compact-both", "compact-exit70", "compact-keep60", "generation-2k", "legacy-base", "legacy-thor", "panel-native"].map((n) => `configs/${n}.json`);
const LOOP = [ // corpus, its ledger, its proposal
  ["configs/loop-corpus.json", "evidence/loop-ledger.jsonl", "configs/loop-proposal.json"],
  ["configs/loop-corpus-logs.json", "evidence/loop-ledger-logs.jsonl", "evidence/proposal-logs.json"],
];
const classified = new Set([...BUDGET, ...LOOP.flat(), "configs/bad.json"]);
const unclassified = readdirSync("configs").map((f) => `configs/${f}`).filter((f) => !classified.has(f));

const steps = [
  ...tools.map((f) => [`syntax ${f}`, ["--check", f], 0]),
  ["tests", ["tools/test.mjs"], 0],
  ["simulator", ["tools/sim.mjs"], 0],
  ["citation gate", ["tools/verify.mjs"], 0],
  ["link gate", ["tools/linkcheck.mjs", "."], 0],
  ["limits gate", ["tools/limits-check.cjs"], 0],
  ["paper check", ["tools/paper-check.mjs"], 0],
  ...BUDGET.map((f) => [`budget ${f}`, ["tools/budget.mjs", "--config", f], 0]),
  ...LOOP.map(([corpus, ledger, proposal]) => [`loop verify ${corpus}`, ["tools/loop.mjs", "verify", "--corpus", corpus, "--ledger", ledger, "--proposal", proposal], 0]),
  ["budget --dense legacy-base", ["tools/budget.mjs", "--config", "configs/legacy-base.json", "--dense"], 0],
  ["budget refuses configs/bad.json", ["tools/budget.mjs", "--config", "configs/bad.json"], 2],
];

let failed = unclassified.length;
for (const f of unclassified) console.log(`FAIL ${f} belongs to no config family in tools/check.mjs`);
for (const [name, args, expected] of steps) {
  const r = node(args);
  const ok = r.status === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} (exit ${r.status}, expected ${expected})`);
  if (!ok) console.log((r.stdout + r.stderr).trim().split("\n").slice(-10).map((l) => `     ${l}`).join("\n"));
  else for (const l of r.stdout.split("\n").filter((x) => /skipped/.test(x))) console.log(`     ${l.trim()}`);
}
const total = steps.length + unclassified.length;
console.log(failed === 0 ? `\nall ${total} checks passed` : `\n${failed} of ${total} checks failed`);
process.exit(failed === 0 ? 0 : 1);
