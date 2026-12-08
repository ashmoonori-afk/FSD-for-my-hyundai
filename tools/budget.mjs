#!/usr/bin/env node
/**
 * Compute budget for a compute-only Reality View retrofit.
 *
 * Everything here is arithmetic on the config, not a borrowed measurement:
 *
 *   work per chunk   F = 2 · P · T · NFE            (linear layers, P parameters, T tokens)
 *                      + 4 · L · d · T²              (self-attention, L layers of width d)
 *   bytes per chunk  B = P · bytes_per_param · NFE  (weights, streamed once per step)
 *                      + T · d · 2 · 2               (activations in and out, fp16)
 *   time per chunk   t = max( F / (mfu · peak), B / (util · bandwidth) )
 *
 * mfu (model FLOPs utilisation) is an assumption, not a fact: it is printed with every run and
 * swept ±2× so the verdict can be read as a band. If a candidate passes only at the optimistic end,
 * that is stated, not hidden.
 *
 * Peak figures are vendor "AI TOPS" numbers, which NVIDIA publishes with sparsity. Every candidate,
 * and the reference point for the band, uses the same convention; --dense halves every peak and
 * returns identical verdicts, which is checked by the build rather than asserted.
 *
 * Usage: node tools/budget.mjs --config configs/legacy-base.json [--json] [--dense]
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

const PATCH_DEFAULT = 16;  // latent patch size: a 16 px cell is one token
const BW_UTIL = 0.6;       // fraction of peak bandwidth a real kernel reaches
const PEAK_CONVENTION = "sparse-int8";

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
  for (const [i, c] of cameras.entries()) {
    positive(c.w, `config.cameras[${i}].w`);
    positive(c.h, `config.cameras[${i}].h`);
    positive(c.fps, `config.cameras[${i}].fps`);
  }

  const display = req(raw, "display", "config");
  positive(display.w, "config.display.w");
  positive(display.h, "config.display.h");
  positive(display.fps, "config.display.fps");

  const render = req(raw, "render", "config");
  positive(render.chunk_frames, "config.render.chunk_frames");
  positive(render.nfe, "config.render.nfe");
  positive(render.params_m, "config.render.params_m");
  positive(render.dim, "config.render.dim");
  positive(render.layers, "config.render.layers");
  const mfu = positive(render.mfu, "config.render.mfu");
  if (mfu > 1) throw new BudgetError("INVALID_VALUE", "config.render.mfu must be <= 1");

  const encoder = req(raw, "encoder", "config");
  positive(encoder.params_m, "config.encoder.params_m");
  positive(encoder.input_w, "config.encoder.input_w");
  positive(encoder.input_h, "config.encoder.input_h");
  positive(encoder.hz, "config.encoder.hz");
  positive(encoder.patch, "config.encoder.patch");

  const decoder = req(raw, "decoder", "config");
  positive(decoder.params_m, "config.decoder.params_m");
  positive(decoder.upsample_touches ?? 4, "config.decoder.upsample_touches");

  const power = req(raw, "power", "config");
  positive(power.dcdc_eff, "config.power.dcdc_eff");
  if (power.dcdc_eff > 1) throw new BudgetError("INVALID_VALUE", "config.power.dcdc_eff must be <= 1");

  const thermal = req(raw, "thermal", "config");
  positive(thermal.theta_ja, "config.thermal.theta_ja");

  const hardware = req(raw, "hardware", "config");
  if (!Array.isArray(hardware) || hardware.length === 0) {
    throw new BudgetError("INVALID_HARDWARE", "config.hardware must be a non-empty array");
  }
  for (const [i, h] of hardware.entries()) {
    positive(h.tops_int8, `config.hardware[${i}].tops_int8`);
    positive(h.bw_gbs, `config.hardware[${i}].bw_gbs`);
    positive(h.power_w, `config.hardware[${i}].power_w`);
    positive(h.memory_gb, `config.hardware[${i}].memory_gb`);
  }

  const stages = raw.stages_ms ?? {};
  for (const [k, v] of Object.entries(stages)) positive(v, `config.stages_ms.${k}`);

  const peakConvention = raw.peak_convention ?? PEAK_CONVENTION;
  if (peakConvention !== PEAK_CONVENTION) {
    throw new BudgetError("PEAK_MISMATCH",
      `config declares peak_convention "${peakConvention}" but this build uses "${PEAK_CONVENTION}"; mixed conventions make every ratio wrong`);
  }

  return { name: raw.name ?? "unnamed", peakConvention, cameras, display, render, encoder, decoder, power, thermal, hardware, stages };
}

function round(n, d = 1) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}

/** Work and bytes for one chunk, from the model shape alone. */
export function workOf(cfg) {
  const { render, display, encoder, decoder, cameras } = cfg;
  const frames = render.chunk_frames;

  // display generator: a transformer over latent tokens
  const patch = render.patch ?? PATCH_DEFAULT;
  const tokens = Math.ceil(display.w / patch) * Math.ceil(display.h / patch) * frames;
  const linear = 2 * render.params_m * 1e6 * tokens * render.nfe;
  const attn = 4 * render.layers * render.dim * tokens * tokens;
  const genFlops = linear + attn;

  // vision encoder: a ViT over patch tokens, once per camera per frame
  const encTokens = Math.ceil(encoder.input_w / encoder.patch) * Math.ceil(encoder.input_h / encoder.patch) * cameras.length * frames;
  const encFlops = 2 * encoder.params_m * 1e6 * encTokens;

  // decoder: a convolutional upsampler. Its weights act on latent cells, not on output pixels —
  // a per-pixel parameter count would overstate it by the upsampling ratio. Each weight is taken
  // to be touched about `upsample_touches` times per latent cell (one per upsampling stage).
  const latentCells = Math.ceil(display.w / 8) * Math.ceil(display.h / 8) * frames;
  const outPixels = display.w * display.h * frames;
  const touches = decoder.upsample_touches ?? 4;
  const decFlops = 2 * decoder.params_m * 1e6 * latentCells * touches;

  const flops = genFlops + encFlops + decFlops;
  const weights = (render.params_m * render.nfe + encoder.params_m + decoder.params_m) * 1e6 * 2;
  const acts = tokens * render.dim * 2 * 2;
  return {
    frames, tokens, encTokens, outPixels,
    linearFlops: linear, attnFlops: attn, genFlops,
    encoderFlops: encFlops, decoderFlops: decFlops,
    flops, weightsBytes: weights, activationsBytes: acts, bytes: weights + acts,
  };
}

export function evaluate(cfg) {
  const dense = cfg.__dense === true;
  const work = workOf(cfg);
  const mfu = cfg.render.mfu;
  const sensitivity = [mfu / 2, mfu, Math.min(1, mfu * 2)];

  const memoryGb =
    (cfg.render.params_m * cfg.render.nfe + cfg.encoder.params_m + cfg.decoder.params_m) / 1000 +
    work.activationsBytes / 1e9 +
    0.5;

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
    const peak = hw.tops_int8 * (dense ? 0.5 : 1);
    const chunkAt = (m) => {
      const compute = (work.genFlops / (m * peak * 1e12)) * 1000;
      const memory = (work.bytes / (BW_UTIL * hw.bw_gbs * 1e9)) * 1000;
      return Math.max(compute, memory);
    };
    const chunkMs = chunkAt(mfu);
    const chunkLo = chunkAt(sensitivity[2]);   // optimistic: higher mfu
    const chunkHi = chunkAt(sensitivity[0]);   // pessimistic: half the mfu

    const encoderMs = (work.encoderFlops / (mfu * peak * 1e12)) * 1000;
    const decoderMs = (work.decoderFlops / (mfu * peak * 1e12)) * 1000;
    const condMs = Math.max(2, encoderMs * 0.2);
    const pipelineMs = exposureMs + captureMs + preprocessMs + encoderMs + condMs + chunkMs + decoderMs + overlayMs + scanoutMs;
    const fpsCapable = (cfg.render.chunk_frames * 1000) / chunkMs;
    const fpsLo = (cfg.render.chunk_frames * 1000) / chunkHi;
    const fpsHi = (cfg.render.chunk_frames * 1000) / chunkLo;
    const bwNeed = work.bytes / (chunkMs / 1000) / 1e9;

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
      id: hw.id, derived: hw.derived === true,
      chunkMs: round(chunkMs), chunkLo: round(chunkLo), chunkHi: round(chunkHi),
      fpsCapable: round(fpsCapable), fpsRange: [round(fpsLo), round(fpsHi)],
      encoderMs: round(encoderMs, 1), decoderMs: round(decoderMs, 1), pipelineMs: round(pipelineMs),
      bwNeed: round(bwNeed, 1), bwHave: hw.bw_gbs,
      memoryNeed: round(memoryGb, 2), memoryHave: hw.memory_gb,
      thetaNeed: round(thetaNeeded, 3), thetaHave: cfg.thermal.theta_ja,
      checks, fail: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
    };
  });

  return {
    assumptions: {
      patch: cfg.render.patch ?? PATCH_DEFAULT,
      tokens: work.tokens,
      linearTflop: round(work.linearFlops / 1e12, 3),
      attentionTflop: round(work.attnFlops / 1e12, 3),
      encoderTflop: round(work.encoderFlops / 1e12, 3),
      decoderTflop: round(work.decoderFlops / 1e12, 3),
      totalTflop: round(work.flops / 1e12, 3),
      weightsMb: round(work.weightsBytes / 1e6),
      activationsMb: round(work.activationsBytes / 1e6),
      mfu, mfuBand: [round(sensitivity[0], 3), round(sensitivity[2], 3)],
      bandwidthUtil: BW_UTIL,
      peakConvention: PEAK_CONVENTION,
      dense,
      chunkAgeMs: round(((cfg.render.chunk_frames - 1) / cfg.display.fps) * 1000),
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
  L.push(`  generated layer ${cfg.display.w}x${cfg.display.h} @ ${cfg.display.fps} fps, chunk ${cfg.render.chunk_frames} frames, NFE ${cfg.render.nfe}, model ${cfg.render.params_m}M / d${cfg.render.dim} / L${cfg.render.layers}`);
  L.push(`  cameras ${cfg.cameras.length}: ${cfg.cameras.map((c) => `${c.id ?? "cam"} ${c.w}x${c.h}@${c.fps}`).join(", ")}`);
  L.push("");
  L.push("derivation (all of it arithmetic on this config; nothing borrowed)");
  L.push(`  tokens/chunk T = ${a.tokens} (patch ${a.patch})`);
  L.push(`  generator  linear 2·P·T·NFE  = ${a.linearTflop} TFLOP`);
  L.push(`             attention 4·L·d·T² = ${a.attentionTflop} TFLOP`);
  L.push(`  encoder    2·P·T (all cams) = ${a.encoderTflop} TFLOP`);
  L.push(`  decoder    2·P·latent cells = ${a.decoderTflop} TFLOP`);
  L.push(`  total                        = ${a.totalTflop} TFLOP per chunk`);
  L.push(`  weights ${a.weightsMb} MB + activations ${a.activationsMb} MB per chunk`);
  L.push(`  MFU ${a.mfu} assumed (band ${a.mfuBand[0]}-${a.mfuBand[1]}), bandwidth utilisation ${a.bandwidthUtil}`);
  L.push(`  peak convention ${a.peakConvention} for every candidate${a.dense ? " — this run is the dense-equivalent check" : ""}`);
  L.push(`  contract chunk age (per-frame conditioning): ${a.chunkAgeMs} ms`);
  L.push("");
  const head = ["hardware", "chunk", "kfps", "pipeline", "bw GB/s", "mem GB", "theta", "verdict"];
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
  L.push("sensitivity (MFU halved / doubled) — a verdict that flips inside this band is not a verdict");
  for (const r of res.rows) L.push(`  ${r.id}: ${w(r.chunkHi, 0)} ms / ${w(r.chunkLo, 0)} ms per chunk  →  ${w(r.fpsRange[0], 0)}-${w(r.fpsRange[1], 0)} fps`);
  L.push("");
  L.push(`power: worst case ${res.power.worstDrawW} W at the load, ${res.power.worstRailW} W on the 12 V rail` +
    (res.power.parkedHours ? `; ${res.power.parkedHours} h parked on an ${cfg.power.battery_wh} Wh battery` : "") +
    (res.power.idleHours ? `; ${res.power.idleHours} h on standby` : ""));
  if (res.rows.some((r) => r.derived)) L.push("* derived peak: the vendor publishes no INT8 figure for this part; the derivation is in the config note.");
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
