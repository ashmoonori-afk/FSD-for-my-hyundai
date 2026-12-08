#!/usr/bin/env node
// Structural gate for the limits register: rows L1..Ln in order, every cell filled, a known
// confidence and status, and L15 (no actuation) is the one and only "blocked" row, so it cannot be
// quietly mitigated away or swapped with another row.
// Usage: node tools/limits-check.cjs [root]
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const rows = readFileSync(join(process.argv[2] ?? ".", "docs/02-limits.md"), "utf8")
  .split("\n").filter((l) => /^\| L\d/.test(l))
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
const STATUS = new Set(["mitigated", "partial", "accepted", "blocked"]);
const CONFIDENCE = new Set(["high", "medium", "low"]);
let bad = 0;
rows.forEach((r, i) => {
  if (r.length !== 7 || r.some((c) => !c) || r[0] !== `L${i + 1}` || !CONFIDENCE.has(r[5]) || !STATUS.has(r[6])) {
    bad += 1;
    console.log("BAD", r[0], r.length);
  }
});
const blocked = rows.filter((r) => r[6] === "blocked").map((r) => r[0]);
console.log(`rows=${rows.length} malformed=${bad} blocked=${blocked.join(",") || "none"}`);
process.exit(bad === 0 && rows.length >= 15 && blocked.join(",") === "L15" ? 0 : 1);
