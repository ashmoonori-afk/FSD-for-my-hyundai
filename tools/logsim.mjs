#!/usr/bin/env node
/**
 * Generate a synthetic shadow-mode log: the truth from a circle, the sensors sampled at their declared
 * rates, and — the part that makes it a *shadow* log — one record per control step holding both the
 * assistant's proposal and what the driver did.
 *
 * Both clocks are simulated (the wall clock starts at a fixed epoch), so a given seed and duration
 * reproduce the same bytes, and the rate check in `tools/logcheck.mjs` means something. The signals
 * are synthetic: a repeated hash shows determinism, not accuracy.
 *
 * Usage: node tools/logsim.mjs <new-dir> [--seconds 20] [--seed 3]
 */

import { LoggerError, openLogger } from "./logger.mjs";

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r) => {
  const u = Math.max(r(), 1e-9), v = Math.max(r(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const EPOCH_MS = Date.UTC(2026, 0, 1);

export function generate(dir, { seconds = 20, seed = 3, radius = 120, speed = 12, gapAtSeconds = null, gapSeconds = 0, omit = [] } = {}) {
  const r = rng(seed);
  let clockNs = 0;
  const sensors = [
    { id: "gnss", hz: 1 },
    { id: "wheel", hz: 50 },
    { id: "gyro", hz: 50 },
    { id: "vision", hz: 16 },
    { id: "lane", hz: 16 },
    { id: "lead", hz: 10 },
    { id: "control", hz: 50 },
  ];
  const logger = openLogger(
    {
      dir,
      sensors: sensors.filter((s) => !omit.includes(s.id)), // an omitted source is not declared
      maxSegmentBytes: 32 * 1024,
      maxSegments: 8,
      privacy: { storeImages: false },
      clock: { source: "simulated", driftPpm: 0 },
    },
    // The simulated clock: 20 ms per step, so every record's t_mono_ns is a function of the step.
    () => BigInt(clockNs),
    () => EPOCH_MS + clockNs / 1e6,
  );

  const dt = 0.02;
  const steps = Math.round(seconds / dt);
  let theta = 0;
  let v = speed;

  for (let k = 0; k < steps; k++) {
    clockNs = Math.round(k * dt * 1e9);
    const tSrc = clockNs;

    v = Math.max(0, v + gauss(r) * 0.02);
    theta += (v / radius) * dt;
    const px = radius * Math.cos(theta);
    const py = radius * Math.sin(theta);
    const yaw = theta + Math.PI / 2;

    const inGap = gapAtSeconds !== null && k * dt >= gapAtSeconds && k * dt < gapAtSeconds + gapSeconds;
    if (!inGap) {
      if (!omit.includes("wheel")) logger.enqueue("wheel", { v: v + gauss(r) * 0.05, sigma: 0.15, t_src_ns: tSrc });
      if (!omit.includes("gyro")) logger.enqueue("gyro", { r: v / radius + 0.004 + gauss(r) * 0.005, sigma: 0.0087, t_src_ns: tSrc });
    }
    if (k % 50 === 0) if (!omit.includes("gnss")) logger.enqueue("gnss", { px: px + gauss(r) * 1.5, py: py + gauss(r) * 1.5, sigma: 1.5, t_src_ns: tSrc });
    if (k % 3 === 0) logger.enqueue("vision", { yaw: yaw + gauss(r) * 0.02, sigma: 0.03, t_src_ns: tSrc });

    // The policy's own inputs: without these a log can describe what happened but not what the
    // assistant would have done, which is the whole point of a shadow log.
    if (k % 3 === 0 && !omit.includes("lane")) logger.enqueue("lane", { cross_track_m: gauss(r) * 0.05, heading_rad: gauss(r) * 0.01, t_src_ns: tSrc });
    if (k % 5 === 0 && !omit.includes("lead")) logger.enqueue("lead", { range_m: 35 + 10 * Math.sin(theta), v_rel_ms: 2 + gauss(r) * 0.1, t_src_ns: tSrc });

    // The shadow-mode pair: what the assistant proposed, and what the driver did.
    const proposal = { steer_deg: 1.2 * Math.sin(theta), accel: 0.1 * Math.cos(theta) };
    if (!omit.includes("control")) logger.enqueue("control", {
      proposal_steer_deg: proposal.steer_deg,
      proposal_accel: proposal.accel,
      driver_torque_nm: proposal.steer_deg * 0.8 + gauss(r) * 0.2,
      driver_brake: k > steps - 40 ? 1 : 0,
      t_src_ns: tSrc,
    });

    if (k % 5 === 0) logger.flush();
  }
  logger.flush();
  const manifest = logger.close();
  return { manifest, dir };
}

function main(argv) {
  const dir = argv[2];
  const num = (name, dflt) => { const i = argv.indexOf(name); return i > 0 ? Number(argv[i + 1]) : dflt; };
  const seconds = num("--seconds", 20), seed = num("--seed", 3);
  if (!dir || !(seconds > 0) || !Number.isInteger(seed)) { console.error("usage: node tools/logsim.mjs <new-dir> [--seconds N] [--seed N]"); process.exit(2); }
  let manifest;
  try { ({ manifest } = generate(dir, { seconds, seed })); } catch (e) {
    if (e instanceof LoggerError) { console.error(`logsim: ${e.code}: ${e.message}`); process.exit(2); }
    throw e;
  }
  console.log(`wrote ${manifest.stats.records} records in ${manifest.stats.segments} segments, ${manifest.stats.bytes} bytes, drops ${manifest.stats.dropped}`);
}

if (process.argv[1]?.endsWith("logsim.mjs")) main(process.argv);
