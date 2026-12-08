#!/usr/bin/env node
/**
 * One local check for the whole repository: syntax, tests, the three document gates, every budget
 * scenario, and the one config that must be refused. No dependencies.
 *
 * A budget row that prints FAIL is a model result and still exits 0; only a malformed config exits 2.
 *
 * Usage: node tools/check.mjs
 */

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const node = (args) => spawnSync(process.execPath, args, { encoding: "utf8" });
const tools = readdirSync("tools").filter((f) => /\.(mjs|cjs)$/.test(f)).map((f) => `tools/${f}`);
const configs = readdirSync("configs").filter((f) => f.endsWith(".json") && f !== "bad.json").map((f) => `configs/${f}`);

const steps = [
  ...tools.map((f) => [`syntax ${f}`, ["--check", f], 0]),
  ["tests", ["tools/test.mjs"], 0],
  ["simulator", ["tools/sim.mjs"], 0],
  ["citation gate", ["tools/verify.mjs"], 0],
  ["link gate", ["tools/linkcheck.mjs", "."], 0],
  ["limits gate", ["tools/limits-check.cjs"], 0],
  ["paper check", ["tools/paper-check.mjs"], 0],
  ...configs.map((f) => [`budget ${f}`, ["tools/budget.mjs", "--config", f], 0]),
  ["budget --dense legacy-base", ["tools/budget.mjs", "--config", "configs/legacy-base.json", "--dense"], 0],
  ["budget refuses configs/bad.json", ["tools/budget.mjs", "--config", "configs/bad.json"], 2],
];

let failed = 0;
for (const [name, args, expected] of steps) {
  const r = node(args);
  const ok = r.status === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} (exit ${r.status}, expected ${expected})`);
  if (!ok) console.log((r.stdout + r.stderr).trim().split("\n").slice(-10).map((l) => `     ${l}`).join("\n"));
}
console.log(failed === 0 ? `\nall ${steps.length} checks passed` : `\n${failed} of ${steps.length} checks failed`);
process.exit(failed === 0 ? 0 : 1);
