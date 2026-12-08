#!/usr/bin/env node
/**
 * Relative link gate. Walks every markdown file and checks that each non-http link target exists
 * on disk (anchors and query strings are stripped), and that every code-span file path such as
 * `tools/sim.mjs` exists relative to the file or the repository root. External URLs are not fetched: a link checker
 * that fails when a newspaper moves a page is a link checker people disable.
 *
 * Usage: node tools/linkcheck.mjs [root]
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";

const root = resolve(process.argv[2] ?? ".");
const files = [];
const skip = new Set([".git", "node_modules", "snapshots"]);

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith(".md")) files.push(p);
  }
}
walk(root);

const problems = [];
let links = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const unfenced = text.replace(/```[\s\S]*?```/g, "");
  for (const m of unfenced.matchAll(/`([\w.\/-]+\/[\w.-]+\.(?:md|mjs|cjs|json|txt|svg))`/g)) {
    links += 1;
    if (!existsSync(join(root, m[1])) && !existsSync(join(dirname(file), m[1]))) problems.push(`${relative(root, file)} -> \`${m[1]}\``);
  }
  const stripped = unfenced.replace(/`[^`]*`/g, "");
  for (const m of stripped.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const raw = m[1].trim();
    if (/^(https?:|mailto:|#)/.test(raw)) continue;
    const target = decodeURI(raw.split("#")[0].split("?")[0]);
    if (!target) continue;
    links += 1;
    const p = target.startsWith("/") ? join(root, target) : join(dirname(file), target);
    if (!existsSync(p)) problems.push(`${relative(root, file)} -> ${raw}`);
  }
}

if (problems.length > 0) {
  console.error(`linkcheck: ${problems.length} broken relative link(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`links OK — ${links} relative links across ${files.length} markdown files`);
