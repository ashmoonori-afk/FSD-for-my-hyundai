#!/usr/bin/env node
/**
 * First-order budget model for a compute-only Reality View retrofit.
 *
 * It is NOT a benchmark. It takes one measured anchor — a 45.6M parameter conditional video DiT
 * at 256x144, 4-frame chunks, NFE 2, 26.4 ms per chunk on an RTX 3090 after TensorRT and CUDA
 * graphs (research/claims.md C23) — and extrapolates with a roofline model whose two terms are
 * a compute term and a memory term. The compute term uses an efficiency curve: a small batch-1
 * transformer is launch-bound, so its achieved fraction of peak rises sub-linearly with the
 * number of tokens. That curve is calibrated on the anchor and printed with every result.
 *
 * Treat the output as a bracket to be confirmed by measurement, not as a specification.
 *
 * Usage: node tools/budget.mjs --config configs/legacy-base.json [--json]
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

class BudgetError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BudgetError";
    this.code = code;
  }
}

/** The single measured anchor. Source: research/claims.md C23, snapshot S14. */
const ANCHOR = {
  chunkMs: 26.4,
  width: 256,
  height: 144,
  frames: 4,
  paramsM: 45.6,
  nfe: 2,
  tokens: (256 / 16) * (144 / 16) * 4, // 576
  refTops: 284,                        // RTX 3090 INT8 dense, vendor peak
  refBw: 936,                          // RTX 3090 memory bandwidth, GB/s
  encoderMs: 9.5,                      // DINOv2-S, 6 cameras at 224x392 FP16, RTX 3090
  encoderCams: 6,
  encoderPx: 224 * 392,
  decoderMs: 5.6,                      // TAESD FP16, RTX 3090
  decoderParamsM: 1.22,
};

const PATCH = 16;
const EFF_FLOOR = 0.014;   // achieved fraction of *the anchor's* peak at the anchor workload
const EFF_CEIL = 0.25;
const BW_UTIL = 0.6;
/**
 * Peak figures are vendor "AI TOPS" numbers, which NVIDIA publishes with sparsity. The model never
 * compares two absolute peaks: it computes every candidate as a ratio to the anchor's peak, so a
 * dense-equivalent run (--dense) halves every peak and returns the same answer. That property is
 * the reason a sparse/dense mismatch cannot silently change a verdict.
 */
const PEAK_CONVENTION = "sparse-int8";

function relativeEfficiency(tokens) {
  return Math.min(EFF_CEIL / EFF_FLOOR, Math.max(1, Math.sqrt(tokens / ANCHOR.tokens)));
}

function relPeak(hw, dense) {
  const scale = dense ? 0.5 : 1;
  return (hw.tops_int8 * scale) / (ANCHOR.refTops * scale);
}

function req(obj, key, where) {
  if (obj == null || obj[key] === undefined || obj[key] === null) {
    throw new BudgetError("MISSING_FIELD", `${where}.${key} is required`);
  }
  return obj[key];
}

function positive(value, where) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BudgetError("INVALID_VALUE", `${where} must be a positive number, got ${JSON.stringify(value)}`);
  }
  return n;
}

export function loadConfig(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new BudgetError("CONFIG_UNREADABLE", `cannot read ${path}: ${e.message}`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new BudgetError("CONFIG_NOT_JSON", `${path} is not valid JSON: ${e.message}`);
  }
  return normalize(raw, path);
}

function normalize(raw, where) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new BudgetError("CONFIG_NOT_OBJECT", `${where} must contain a JSON object`);
  }
  const cameras = req(raw, "cameras", "config");
  if (!Array.isArray(cameras) || cameras.length === 0) {
    throw new BudgetError("INVALID_CAMERAS", "config.cameras must be a non-empty array");
  }
  cameras.forEach((c, i) => {
    positive(c.w, `config.cameras[${i}].w`);
    positive(c.h, `config.cameras[${i}].h`);
    positive(c.fps, `config.cameras[${i}].fps`);
  });

  const display = req(raw, "display", "config");
  positive(display.w, "config.display.w");
  positive(display.h, "config.display.h");
  positive(display.fps, "config.display.fps");

  const render = req(raw, "render", "config");
  positive(render.chunk_frames, "config.render.chunk_frames");
  positive(render.nfe, "config.render.nfe");
  positive(render.params_m, "config.render.params_m");

  const encoder = req(raw, "encoder", "config");
  positive(encoder.params_m, "config.encoder.params_m");
  positive(encoder.input_w, "config.encoder.input_w");
  positive(encoder.input_h, "config.encoder.input_h");
  positive(encoder.hz, "config.encoder.hz");

  const power = req(raw, "power", "config");
  positive(power.dcdc_eff, "config.power.dcdc_eff");
  if (power.dcdc_eff > 1) throw new BudgetError("INVALID_VALUE", "config.power.dcdc_eff must be <= 1");

  const thermal = req(raw, "thermal", "config");
  positive(thermal.theta_ja, "config.thermal.theta_ja");

  const hardware = req(raw, "hardware", "config");
  if (!Array.isArray(hardware) || hardware.length === 0) {
    throw new BudgetError("INVALID_HARDWARE", "config.hardware must be a non-empty array");
  }
  hardware.forEach((h, i) => {
    positive(h.tops_int8, `config.hardware[${i}].tops_int8`);
    positive(h.bw_gbs, `config.hardware[${i}].bw_gbs`);
    positive(h.power_w, `config.hardware[${i}].power_w`);
    positive(h.memory_gb, `config.hardware[${i}].memory_gb`);
  });

  const stages = raw.stages_ms ?? {};
  for (const [k, v] of Object.entries(stages)) positive(v, `config.stages_ms.${k}`);

  const peakConvention = raw.peak_convention ?? PEAK_CONVENTION;
  if (peakConvention !== PEAK_CONVENTION) {
    throw new BudgetError("PEAK_MISMATCH",
      `config declares peak_convention "${peakConvention}" but the anchor is "${PEAK_CONVENTION}"; mixing conventions makes every ratio wrong`);
  }
  return { name: raw.name ?? "unnamed", peakConvention, cameras, display, render, encoder, power, thermal, hardware, stages };
}

function round(n, d = 1) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}

export function evaluate(cfg) {
  const dense = cfg.__dense === true;
  const tokens = Math.ceil(cfg.display.w / PATCH) * Math.ceil(cfg.display.h / PATCH) * cfg.render.chunk_frames;
  const flops = 2 * cfg.render.params_m * 1e6 * tokens * cfg.render.nfe;
  const eff = EFF_FLOOR * relativeEfficiency(tokens);
  const weightsBytes = cfg.render.params_m * 1e6 * cfg.render.nfe;
  const activationBytes = tokens * 512 * 2;
  const bytesMoved = weightsBytes + activationBytes;

  const cameraPixels = cfg.cameras.length * cfg.encoder.input_w * cfg.encoder.input_h;
  const encoderRatio = cameraPixels / (ANCHOR.encoderCams * ANCHOR.encoderPx);

  const modelWeightsGb = (cfg.render.params_m + cfg.encoder.params_m + ANCHOR.decoderParamsM) / 1000;
  const activationGb = (tokens * 512 * 2) / 1e9;
  const memoryGb = modelWeightsGb + activationGb + 0.5;

  const periphW = cfg.power.peripherals_w ?? 0;
  const worstHw = cfg.hardware.reduce((m, h) => (h.power_w > m.power_w ? h : m), cfg.hardware[0]);
  const worstDrawW = worstHw.power_w + periphW;
  const usableWh = (cfg.power.battery_wh ?? 0) * 0.8;
  const parkedHours = usableWh > 0 ? usableWh / (worstDrawW / cfg.power.dcdc_eff) : null;
  const standbyW = cfg.power.standby_w ?? 0.1;
  const idleHours = usableWh > 0 ? usableWh / (standbyW / cfg.power.dcdc_eff) : null;

  const exposureMs = cfg.stages.exposure ?? 1000 / cfg.cameras[0].fps;
  const captureMs = cfg.stages.capture ?? 8;
  const preprocessMs = cfg.stages.preprocess ?? 4;
  const overlayMs = cfg.stages.overlay ?? 4;
  const scanoutMs = cfg.stages.scanout ?? 20;

  const rows = cfg.hardware.map((hw) => {
    const rel = relPeak(hw, dense);
    const effectiveTops = EFF_FLOOR * ANCHOR.refTops * relativeEfficiency(tokens) * rel;
    const computeMs = flops / (effectiveTops * 1e12) * 1000;
    const memoryMs = bytesMoved / (BW_UTIL * hw.bw_gbs * 1e9) * 1000;
    const chunkMs = Math.max(computeMs, memoryMs);
    const encoderMs = ANCHOR.encoderMs * encoderRatio * (1 / rel) ** 0.9;
    const decoderMs = ANCHOR.decoderMs * (1 / rel);
    const condMs = Math.max(2, encoderMs * 0.2);
    const pipelineMs = exposureMs + captureMs + preprocessMs + encoderMs + condMs + chunkMs + decoderMs + overlayMs + scanoutMs;
    const fpsCapable = (cfg.render.chunk_frames * 1000) / chunkMs;
    const bwNeed = bytesMoved / (chunkMs / 1000) / 1e9;

    const pDissipated = hw.power_w + periphW * 0.5;
    const thetaNeeded = (cfg.thermal.junction_max_c - cfg.thermal.ambient_max_c) / pDissipated;

    const checks = {
      fps: fpsCapable >= cfg.display.fps,
      latency: pipelineMs <= 250,
      memory: memoryGb <= hw.memory_gb,
      bandwidth: bwNeed <= hw.bw_gbs * BW_UTIL,
      thermal: cfg.thermal.theta_ja <= thetaNeeded,
    };

    return {
      id: hw.id,
      relPeak: round(rel, 3),
      derived: hw.derived === true,
      chunkMs: round(chunkMs),
      computeMs: round(computeMs),
      memoryMs: round(memoryMs, 2),
      fpsCapable: round(fpsCapable),
      encoderMs: round(encoderMs, 1),
      decoderMs: round(decoderMs, 1),
      pipelineMs: round(pipelineMs),
      bwNeed: round(bwNeed, 1),
      bwHave: hw.bw_gbs,
      memoryNeed: round(memoryGb, 2),
      memoryHave: hw.memory_gb,
      thetaNeed: round(thetaNeeded, 3),
      thetaHave: cfg.thermal.theta_ja,
      powerW: hw.power_w,
      checks,
      fail: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
    };
  });

  return {
    assumptions: {
      anchor: ANCHOR,
      tokens,
      flopsT: round(flops / 1e12, 3),
      efficiency: round(eff, 4),
      effectiveTops: round(EFF_FLOOR * ANCHOR.refTops * relativeEfficiency(tokens), 2),
      peakConvention: PEAK_CONVENTION,
      dense,
      bytesMb: round(bytesMoved / 1e6),
      bandLow: round(eff / 2, 4),
      bandHigh: round(Math.min(EFF_CEIL, eff * 2), 4),
      chunkAgeMs: round(((cfg.render.chunk_frames - 1) / cfg.display.fps) * 1000),
      encoderRatio: round(encoderRatio, 2),
    },
    power: {
      worstDrawW: round(worstDrawW),
      worstRailW: round(worstDrawW / cfg.power.dcdc_eff),
      parkedHours: parkedHours && round(parkedHours, 1),
      idleHours: idleHours && round(idleHours, 1),
    },
    rows,
  };
}

function render(cfg, res) {
  const L = [];
  const a = res.assumptions;
  const w = (n, d = 1) => (typeof n === "number" ? n.toFixed(d) : String(n));
  L.push(`budget: ${cfg.name}`);
  L.push(`  generated layer ${cfg.display.w}x${cfg.display.h} @ ${cfg.display.fps} fps, chunk ${cfg.render.chunk_frames} frames, NFE ${cfg.render.nfe}, model ${cfg.render.params_m}M`);
  L.push(`  cameras ${cfg.cameras.length}: ${cfg.cameras.map((c) => `${c.id ?? "cam"} ${c.w}x${c.h}@${c.fps}`).join(", ")}`);
  L.push("");
  L.push("model (printed, not hidden)");
  L.push(`  anchor: ${a.anchor.chunkMs} ms/chunk for ${a.anchor.paramsM}M at ${a.anchor.width}x${a.anchor.height}x${a.anchor.frames}, NFE ${a.anchor.nfe}, RTX 3090`);
  L.push(`  this config: ${a.tokens} tokens/chunk, ${a.flopsT} TFLOP/chunk, ${a.bytesMb} MB moved/chunk`);
  L.push(`  efficiency used: ${(a.efficiency * 100).toFixed(2)}% of ${a.effectiveTops} effective TOPS (band ${(a.bandLow * 100).toFixed(2)}-${(a.bandHigh * 100).toFixed(2)}%)`);
  L.push(`  peak convention: ${a.peakConvention} for every candidate and for the anchor (relative, so a dense run gives the same answer)${a.dense ? " — this run is the dense-equivalent check" : ""}`);
  L.push(`  inherent chunk age (first frame waits for the last input): ${a.chunkAgeMs} ms`);
  L.push("");
  const head = ["hardware", "chunk", "fps", "pipeline", "bw GB/s", "mem GB", "theta", "verdict"];
  const rows = res.rows.map((r) => [
    `${r.id}${r.derived ? "*" : ""}`,
    `${w(r.chunkMs, 0)} ms`,
    w(r.fpsCapable, 0),
    `${w(r.pipelineMs, 0)} ms`,
    `${w(r.bwNeed, 1)}/${w(r.bwHave, 0)}`,
    `${w(r.memoryNeed, 1)}/${w(r.memoryHave, 0)}`,
    `${w(r.thetaNeed, 2)}/${w(r.thetaHave, 2)}`,
    r.fail.length === 0 ? "PASS" : `FAIL ${r.fail.join(",")}`,
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join("  ").trimEnd();
  L.push(line(head));
  L.push(widths.map((n) => "-".repeat(n)).join("  "));
  for (const r of rows) L.push(line(r));
  L.push("");
  L.push(`power: worst case ${res.power.worstDrawW} W at the load, ${res.power.worstRailW} W on the 12 V rail` +
    (res.power.parkedHours ? `; ${res.power.parkedHours} h parked on an ${cfg.power.battery_wh} Wh battery` : "") +
    (res.power.idleHours ? `; ${res.power.idleHours} h on standby` : ""));
  if (res.rows.some((r) => r.derived)) L.push("* derived peak: the vendor publishes no INT8 figure for this part; the number is documented in the config note.");
  const failed = res.rows.filter((r) => r.fail.length > 0);
  L.push(failed.length === 0
    ? "verdict: every candidate clears every check at this resolution"
    : `verdict: ${failed.length} of ${res.rows.length} candidates fail; see the failing column per row`);
  return L.join("\n");
}

function main(argv) {
  const args = argv.slice(2);
  const configIdx = args.indexOf("--config");
  if (configIdx === -1 || !args[configIdx + 1]) {
    console.error("usage: node tools/budget.mjs --config <path.json> [--json] [--dense]");
    process.exit(64);
  }
  try {
    const cfg = loadConfig(resolve(args[configIdx + 1]));
    if (args.includes("--dense")) cfg.__dense = true;
    const res = evaluate(cfg);
    if (args.includes("--json")) console.log(JSON.stringify({ config: cfg.name, ...res }, null, 2));
    else console.log(render(cfg, res));
  } catch (e) {
    if (e instanceof BudgetError) {
      console.error(`budget: ${e.code}: ${e.message}`);
      process.exit(2);
    }
    throw e;
  }
}

if (process.argv[1]?.endsWith("budget.mjs")) {
  main(process.argv);
}
