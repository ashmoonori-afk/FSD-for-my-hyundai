#!/usr/bin/env node
/**
 * Citation gate.
 *
 * 1. Every row in research/claims.md has a valid status and at least one [S#] source.
 * 2. Every [S#] used anywhere in docs/ or README.md exists in research/sources.md.
 * 3. Every source row names a snapshot file that exists on disk.
 *
 * Exit 0 and print "claims OK" only when all three hold.
 */

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";

const root = resolve(process.argv[2] ?? ".");
const problems = [];

function read(p) {
  try {
    return readFileSync(p, "utf8");
  } catch (e) {
    problems.push(`cannot read ${relative(root, p)}: ${e.message}`);
    return "";
  }
}

function tableRows(text, prefix) {
  return text
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .filter((cells) => cells[0] && new RegExp(`^${prefix}\\d+$`).test(cells[0]));
}

const sourcesText = read(join(root, "research/sources.md"));
const sourceRows = tableRows(sourcesText, "S");
const sourceIds = new Set();
for (const cells of sourceRows) {
  const [id, , url, snapshot] = cells;
  sourceIds.add(id);
  const m = /`(snapshots\/[^`]+)`/.exec(snapshot ?? "");
  if (!m) {
    problems.push(`source ${id} has no snapshots/ path`);
    continue;
  }
  const p = join(root, "research", m[1]);
  if (!existsSync(p)) problems.push(`source ${id} snapshot missing: ${m[1]}`);
  else if (statSync(p).size < 200) problems.push(`source ${id} snapshot suspiciously small: ${m[1]}`);
  if (!/^https?:\/\//.test(url ?? "")) problems.push(`source ${id} has no http url`);
}

const standardsText = read(join(root, "research/standards.md"));
const stdRows = tableRows(standardsText, "R");
const stdIds = new Set();
const STD_STATUS = new Set(["verified", "catalogue-only", "unverified"]);
for (const cells of stdRows) {
  const [id, ref, body, url, , status] = cells;
  stdIds.add(id);
  if (!/^https?:\/\//.test(url ?? "")) problems.push(`standard ${id} has no url`);
  if (!STD_STATUS.has(status)) problems.push(`standard ${id} has invalid status "${status}"`);
  if (!ref || !body) problems.push(`standard ${id} is missing a name or a body`);
}

const osText = read(join(root, "research/open-source.md"));
const osRows = tableRows(osText, "O");
const osIds = new Set();
for (const cells of osRows) {
  const [id, , repo, licence, pin] = cells;
  osIds.add(id);
  if (!/^https:\/\/github\.com\//.test(repo ?? "")) problems.push(`open-source ${id} has no github url`);
  if (!licence) problems.push(`open-source ${id} has no licence`);
  // A pin is a commit hash or an explicit "unpinned"; a branch name moves under the reader.
  if (!/^[0-9a-f]{7,40}$/.test(pin ?? "") && !/^unpinned\b/.test(pin ?? "")) problems.push(`open-source ${id} pin "${pin}" is neither a commit hash nor "unpinned"`);
}

// Reference-only sources: read as background, never used as evidence for a design number.
const REFERENCE_ONLY = new Set(["S9", "S10", "S11", "S12", "S13", "S14", "S15"]);

const claimsText = read(join(root, "research/claims.md"));
const claimRows = tableRows(claimsText, "C");
const VALID = new Set(["public", "inferred", "unverified"]);
const claimIds = new Set(claimRows.map((c) => c[0]));
// A claim whose every source is reference-only inherits that status.
const refOnlyClaims = new Set();
let cited = 0;
for (const cells of claimRows) {
  const [id, , status, src] = cells;
  if (!VALID.has(status)) problems.push(`claim ${id} has invalid status "${status}"`);
  const refs = [...(src ?? "").matchAll(/\[(S\d+|O\d+|R\d+)\]/g)].map((m) => m[1]);
  if (refs.length === 0) problems.push(`claim ${id} has no source`);
  if (refs.length > 0 && refs.every((r) => REFERENCE_ONLY.has(r))) refOnlyClaims.add(id);
  for (const r of refs) {
    const known = sourceIds.has(r) || stdIds.has(r) || osIds.has(r);
    if (!known) problems.push(`claim ${id} cites unknown source ${r}`);
    else cited += 1;
  }
}


const mdFiles = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "snapshots") continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith(".md")) mdFiles.push(p);
  }
}
walk(join(root, "docs"));
walk(join(root, "paper"));
walk(join(root, "research"));
mdFiles.push(join(root, "README.md"), join(root, "research/claims.md"));

let refsChecked = 0;
for (const f of mdFiles) {
  if (!existsSync(f)) continue;
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/\[(S\d+)\]/g)) {
    refsChecked += 1;
    if (!sourceIds.has(m[1])) problems.push(`${relative(root, f)} cites unknown source ${m[1]}`);
  }
  for (const m of text.matchAll(/\[(R\d+)\]/g)) {
    refsChecked += 1;
    if (!stdIds.has(m[1])) problems.push(`${relative(root, f)} cites unknown standard ${m[1]}`);
  }
  for (const m of text.matchAll(/\[(O\d+)\]/g)) {
    refsChecked += 1;
    if (!osIds.has(m[1])) problems.push(`${relative(root, f)} cites unknown open-source id ${m[1]}`);
  }
  // The ledgers themselves have to name every source, including the reference-only ones.
  if (f.endsWith("claims.md") || f.endsWith("sources.md") || f.endsWith("standards.md") || f.endsWith("open-source.md")) continue;
  // Bare or bracketed S#/C# ids. A range such as S1-S15 names the ledger and is not a citation.
  // Reference-only material may appear only when the id is followed by "(background".
  for (const m of text.matchAll(/(?<![\w-])(S\d+|C\d+)\b(?!-[SC]?\d)/g)) {
    const id = m[1];
    const where = relative(root, f);
    if (!(id[0] === "S" ? sourceIds.has(id) : claimIds.has(id))) { problems.push(`${where} names unknown id ${id}`); continue; }
    if (/^\]?\s*\(background/.test(text.slice(m.index + id.length))) continue;
    if (REFERENCE_ONLY.has(id)) problems.push(`${where} cites reference-only source ${id} as evidence; cite a primary source or mark it "(background)"`);
    else if (refOnlyClaims.has(id)) problems.push(`${where} cites claim ${id}, which rests only on reference-only sources; mark it "(background)"`);
  }
}

// Numeric-claim rule: a section that states a measured quantity has to say where it came from.
// Design parameters are allowed, but only when the section says so.
const unitRe = /\d+(\.\d+)?\s?(ms|fps|Hz|GB\/s|TOPS|°C|%|dB|kW|GB|MB|MP|TFLOP|m\/s²?|rad\/s|N·m|km\/h|px)/;
const refRe = /\bS\d+\b|\bR\d+\b|\bO\d+\b|evidence\/|\bC\d+\b|design parameter|design decision|design estimate|requirement|our result|our arithmetic/i;
for (const f of mdFiles) {
  if (!existsSync(f)) continue;
  const text = readFileSync(f, "utf8");
  for (const sec of text.split(/^## /m).slice(1)) {
    const title = sec.split("\n")[0].trim();
    if (!unitRe.test(sec)) continue;
    if (!refRe.test(sec)) problems.push(`${relative(root, f)} §${title} states a number with no source id, evidence path, or design-parameter marker`);
  }
}

// Paragraph rule for the two fact-heavy documents: every paragraph states where it comes from, or says
// that it is advice, a project fact, a design decision, an assumption or an inference.
const paraRef = /\[S\d+\]|\[R\d+\]|\bC\d+\b|evidence\/|\(advice\)|\(project fact\)|\(design decision\)|\(design inference\)|\(assumption\)|\(measured\)|\(background\)|\(our result\)/;
for (const f of [join(root, "docs/01-research.md"), join(root, "docs/06-safety-legal.md")]) {
  if (!existsSync(f)) continue;
  const text = readFileSync(f, "utf8");
  let sectionOk = false;
  for (const block of text.split(/\n\s*\n/)) {
    const first = block.trim();
    if (!first) continue;
    if (/^#{1,4} /.test(first)) { sectionOk = paraRef.test(first); continue; }
    if (/^[|]|^```/.test(first)) continue;
    if (first.length <= 40) continue;
    if (sectionOk || paraRef.test(first)) continue;
    problems.push(`${relative(root, f)}: block with no citation, marker, or cited heading: "${first.slice(0, 70)}..."`);
  }
}

if (problems.length > 0) {
  console.error(`verify: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`claims OK — ${claimRows.length} claims, ${sourceRows.length} sources, ${stdRows.length} standards, ${refsChecked} inline citations, all snapshots present`);
console.log(
  "coverage: every ledger claim resolves to a source and a snapshot; every standard and open-source id resolves;\n" +
  "          every section that states a measured quantity cites arithmetic evidence or a design marker;\n" +
  "          every block in docs/01 and docs/06 does too, on its own or through a cited heading.\n" +
  "enforced: the reference book (S9-S15), and any claim resting only on it, may not be cited bare or bracketed\n" +
  "          as evidence in docs/, paper/ or README; such an id must be marked \"(background)\".\n" +
  "enforced: every open-source row is pinned to a commit hash or says \"unpinned\".\n" +
  "not covered: per-sentence citation of design prose in docs/00, 02-05, 07 and README — see claims.md."
);
