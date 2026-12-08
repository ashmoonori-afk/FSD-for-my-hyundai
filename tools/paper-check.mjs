#!/usr/bin/env node
/**
 * Checks that the paper says what the code says.
 *
 *   1. tools/figures.mjs, rerun into a temp dir, reproduces paper/numbers.tex and paper/data/* exactly.
 *   2. every \val{key} in paper/paper.tex is defined in numbers.tex.
 *   3. no generated non-integer value is typed into paper.tex as a literal (it must go through \val).
 *   4. if pdftotext is installed, the committed PDF carries the current source hash and the current
 *      typesetting hash (paper.tex and its image), so it was built from these numbers and this prose.
 *
 * Usage: node tools/paper-check.mjs
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const problems = [];
const tmp = mkdtempSync(join(tmpdir(), "lrv-paper-"));
try {
  const gen = spawnSync(process.execPath, ["tools/figures.mjs", "--out", tmp], { encoding: "utf8" });
  if (gen.status !== 0) throw new Error(`figures.mjs exited ${gen.status}: ${gen.stderr}`);

  const committed = readFileSync("paper/numbers.tex", "utf8");
  if (readFileSync(join(tmp, "numbers.tex"), "utf8") !== committed) problems.push("paper/numbers.tex differs from a fresh run of tools/figures.mjs");
  const fresh = readdirSync(join(tmp, "data")).sort();
  const have = readdirSync("paper/data").sort();
  if (fresh.join() !== have.join()) problems.push(`paper/data file set differs: fresh [${fresh}] vs committed [${have}]`);
  for (const f of fresh) {
    if (have.includes(f) && readFileSync(join(tmp, "data", f), "utf8") !== readFileSync(join("paper/data", f), "utf8")) problems.push(`paper/data/${f} differs from a fresh run`);
  }

  const values = new Map([...committed.matchAll(/^\\lrvset\{([^}]+)\}\{(.*)\}$/gm)].map((m) => [m[1], m[2].replace(/\\textminus\{\}/g, "-")]));
  const tex = readFileSync("paper/paper.tex", "utf8").split("\n").filter((l) => !l.trimStart().startsWith("%")).join("\n");
  const used = new Set([...tex.matchAll(/\\val\{([^}]+)\}/g)].map((m) => m[1]));
  for (const k of used) if (!values.has(k)) problems.push(`paper.tex uses undefined value \\val{${k}}`);

  // A value the paper cites, or any value precise enough (3+ significant digits) that it cannot be a
  // layout length or an input parameter, must never appear typed. Short unused internals such as a
  // 0.5 ms encoder time would collide with parameters like the 0.5 s monitor period.
  const body = tex.replace(/\\val\{[^}]+\}/g, "");
  for (const [k, v] of values) {
    if (!/^-?\d+\.\d+$/.test(v)) continue;
    if (!used.has(k) && v.replace(/[-.]/g, "").replace(/^0+/, "").length < 3) continue;
    const lit = v.replace(/^-/, "").replace(".", "\\.");
    const re = new RegExp(`(?<![\\d.])${lit}(?![\\d])`);
    if (re.test(body)) problems.push(`paper.tex types ${v} (value ${k}) as a literal; use \\val{${k}}`);
  }

  const pdf = "paper/legacy-reality-view.pdf";
  const hasPdftotext = spawnSync("pdftotext", ["-v"]).error === undefined;
  if (!existsSync(pdf)) problems.push(`${pdf} is missing; run sh paper/build.sh`);
  else if (hasPdftotext) {
    const text = spawnSync("pdftotext", [pdf, "-"], { encoding: "utf8" }).stdout;
    for (const k of ["srchash", "texhash"]) {
      if (!text.includes(values.get(k))) problems.push(`${pdf} does not carry ${k} ${values.get(k)}; rebuild with sh paper/build.sh`);
    }
  }

  console.log(`paper check: ${values.size} generated values, ${used.size} used in paper.tex, ${fresh.length} data files, pdf hash check ${hasPdftotext ? "run" : "skipped (no pdftotext)"}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
for (const p of problems) console.log(`FAIL ${p}`);
console.log(problems.length === 0 ? "paper OK" : `${problems.length} problem(s)`);
process.exit(problems.length === 0 ? 0 : 1);
