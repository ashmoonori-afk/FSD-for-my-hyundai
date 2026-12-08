#!/usr/bin/env node
// Structural gate for the limits register: every row keeps its cause, evidence, mitigation and
// status, and at least one row stays "blocked" (actuation) instead of being quietly mitigated away.
const { readFileSync } = require("node:fs");
const rows = readFileSync("docs/02-limits.md", "utf8")
  .split("\n").filter((l) => /^\| L\d/.test(l))
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
const ok = new Set(["mitigated", "partial", "accepted", "blocked"]);
let bad = 0;
for (const r of rows) {
  if (r.length !== 7 || !r[1] || !r[3] || !r[4] || !ok.has(r[6])) { bad += 1; console.log("BAD", r[0], r.length); }
}
const blocked = rows.filter((r) => r[6] === "blocked").length;
console.log(`rows=${rows.length} malformed=${bad} blocked=${blocked}`);
process.exit(bad === 0 && blocked >= 1 && rows.length >= 15 ? 0 : 1);
