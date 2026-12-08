#!/usr/bin/env node
/**
 * Compute budget for a compute-only Reality View retrofit.
 *
 * Everything here is arithmetic on the config, not a borrowed measurement:
 *
 *   work per chunk   F = 2 · P · T · NFE            (linear layers, P parameters, T tokens)
 *                      + 4 · L · d · T² · NFE        (self-attention, L layers of width d; every
 *                                                    evaluation is a full forward pass, no cache)
 *   bytes per chunk  B = P · bytes_per_param · NFE  (weights, streamed once per step)
 *                      + T · d · 2 · 2               (activations in and out, fp16)
 *   time per chunk   t = max( F / (mfu · peak), B / (util · bandwidth) )
 *
 * mfu (model FLOPs utilisation) is an assumption, not a fact: it is printed with every run and
 * swept ±2×, and every check is re-run at both ends of that band. A check whose verdict differs
 * between the ends is flagged as unstable next to the verdict.
 *
 * Sustained frame rate assumes one module runs encoder, generator and decoder back to back for each
 * chunk, with no overlap between stages. The generator-only rate is reported separately.
 *
 * Peak figures are vendor "AI TOPS" numbers, which NVIDIA publishes with sparsity. Every candidate
 * uses the same convention. --dense halves every peak: that is a different absolute assumption, and
 * it can change verdicts (evidence/budget-dense.txt).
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

const PATCH_DEFAULT = 16;
const clamp01 = (x) => Math.max(0.05, Math.min(1, Number(x)));  // latent patch size: a 16 px cell is one token
const BW_UTIL = 0.6;       // fraction of peak bandwidth a real kernel reaches
const PEAK_CONVENTION = "sparse-int8";

function req(obj, key, where) {
  if (obj == null || obj[key] === undefined || obj[key] === null) {
    throw new BudgetError("MISSING_FIELD", `${where}.${key} is required`);
  }
  return obj[key];
}

// Inputs must already be JSON numbers: a string like "12" would otherwise concatenate later.
function positive(value, where, integer = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) {
    throw new BudgetError("INVALID_VALUE", `${where} must be a positive ${integer ? "integer" : "number"}, got ${JSON.stringify(value)}`);
  }
  return value;
}

function finite(value, where) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BudgetError("INVALID_VALUE", `${where} must be a number, got ${JSON.stringify(value)}`);
  }
  return value;
}

function nonNegative(value, where) {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new BudgetError("INVALID_VALUE", `${where} must be a non-negative number, got ${JSON.stringify(value)}`);
  }
}

function object(value, where) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new BudgetError("INVALID_VALUE", `${where} must be an object`);
  }
  return value;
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
    if (c === null || typeof c !== "object") throw new BudgetError("INVALID_CAMERAS", `config.cameras[${i}] must be an object`);
    positive(c.w, `config.cameras[${i}].w`, true);
    positive(c.h, `config.cameras[${i}].h`, true);
    positive(c.fps, `config.cameras[${i}].fps`);
  }

  const display = object(req(raw, "display", "config"), "config.display");
  positive(display.w, "config.display.w", true);
  positive(display.h, "config.display.h", true);
  positive(display.fps, "config.display.fps");

  const render = object(req(raw, "render", "config"), "config.render");
  positive(render.chunk_frames, "config.render.chunk_frames", true);
  positive(render.nfe, "config.render.nfe", true);
  positive(render.params_m, "config.render.params_m");
  positive(render.dim, "config.render.dim", true);
  positive(render.layers, "config.render.layers", true);
  if (render.patch !== undefined) positive(render.patch, "config.render.patch", true);
  const mfu = positive(render.mfu, "config.render.mfu");
  if (mfu > 1) throw new BudgetError("INVALID_VALUE", "config.render.mfu must be <= 1");

  const encoder = object(req(raw, "encoder", "config"), "config.encoder");
  positive(encoder.params_m, "config.encoder.params_m");
  positive(encoder.input_w, "config.encoder.input_w", true);
  positive(encoder.input_h, "config.encoder.input_h", true);
  positive(encoder.hz, "config.encoder.hz");
  positive(encoder.patch, "config.encoder.patch", true);

  const decoder = object(req(raw, "decoder", "config"), "config.decoder");
  positive(decoder.params_m, "config.decoder.params_m");
  positive(decoder.upsample_touches ?? 4, "config.decoder.upsample_touches");

  const power = object(req(raw, "power", "config"), "config.power");
  positive(power.dcdc_eff, "config.power.dcdc_eff");
  if (power.dcdc_eff > 1) throw new BudgetError("INVALID_VALUE", "config.power.dcdc_eff must be <= 1");
  positive(req(power, "rail_max_w", "config.power"), "config.power.rail_max_w");
  for (const k of ["peripherals_w", "standby_w", "battery_wh"]) nonNegative(power[k], `config.power.${k}`);

  const thermal = object(req(raw, "thermal", "config"), "config.thermal");
  positive(thermal.theta_ja, "config.thermal.theta_ja");
  const tj = finite(req(thermal, "junction_max_c", "config.thermal"), "config.thermal.junction_max_c");
  const ta = finite(req(thermal, "ambient_max_c", "config.thermal"), "config.thermal.ambient_max_c");
  if (tj <= ta) throw new BudgetError("INVALID_VALUE", "config.thermal.junction_max_c must exceed ambient_max_c");

  const hardware = req(raw, "hardware", "config");
  if (!Array.isArray(hardware) || hardware.length === 0) {
    throw new BudgetError("INVALID_HARDWARE", "config.hardware must be a non-empty array");
  }
  for (const [i, h] of hardware.entries()) {
    object(h, `config.hardware[${i}]`);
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

  // display generator: a transformer over latent tokens.
  // Two compaction knobs, both of which a real deployment would have to earn:
  //   keep  — fraction of tokens kept after pruning or merging (e.g. 0.6)
  //   depth — fraction of layers executed before an early exit (e.g. 0.7)
  const patch = render.patch ?? PATCH_DEFAULT;
  const keep = clamp01(render.keep ?? 1);
  const depth = clamp01(render.depth ?? 1);
  const tokensAll = Math.ceil(display.w / patch) * Math.ceil(display.h / patch) * frames;
  const tokens = Math.max(1, Math.round(tokensAll * keep));
  const linear = 2 * render.params_m * 1e6 * tokens * render.nfe * depth;
  const attn = 4 * render.layers * render.dim * tokens * tokens * render.nfe * depth;
  const genFlops = linear + attn;

  // vision encoder: a ViT over patch tokens, run encoder.hz times a second per camera. A chunk
  // spans frames / display.fps seconds, so it pays for that share of encodes (an average).
  const encodesPerCamera = (encoder.hz * frames) / display.fps;
  const encTokens = Math.ceil(encoder.input_w / encoder.patch) * Math.ceil(encoder.input_h / encoder.patch) * cameras.length * encodesPerCamera;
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
    frames, tokens, tokensAll, keep, depth, encTokens, outPixels,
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

  const frames = cfg.render.chunk_frames;
  // Bytes the requested cadence needs, not the bytes of a chunk stretched to fit the bandwidth.
  const bwNeed = (work.bytes * cfg.display.fps) / frames / 1e9;

  const rows = cfg.hardware.map((hw) => {
    const peak = hw.tops_int8 * (dense ? 0.5 : 1);
    const memoryMs = (work.bytes / (BW_UTIL * hw.bw_gbs * 1e9)) * 1000;
    const at = (m) => {
      const ms = (flops) => (flops / (m * peak * 1e12)) * 1000;
      const chunkMs = Math.max(ms(work.genFlops), memoryMs);
      const encoderMs = ms(work.encoderFlops);
      const decoderMs = ms(work.decoderFlops);
      const condMs = Math.max(2, encoderMs * 0.2);
      const pipelineMs = exposureMs + captureMs + preprocessMs + encoderMs + condMs + chunkMs + decoderMs + overlayMs + scanoutMs;
      const fps = (frames * 1000) / (encoderMs + chunkMs + decoderMs);
      return { chunkMs, encoderMs, decoderMs, pipelineMs, fps, generatorFps: (frames * 1000) / chunkMs };
    };
    const nominal = at(mfu);
    const pessimistic = at(sensitivity[0]);
    const optimistic = at(sensitivity[2]);

    const pDissipated = hw.power_w + periphW * 0.5;
    const thetaNeeded = (cfg.thermal.junction_max_c - cfg.thermal.ambient_max_c) / pDissipated;
    const railW = (hw.power_w + periphW) / cfg.power.dcdc_eff;

    const checksAt = (s) => ({
      fps: s.fps >= cfg.display.fps,
      latency: s.pipelineMs <= 250,
      memory: memoryGb <= hw.memory_gb,
      bandwidth: bwNeed <= hw.bw_gbs * BW_UTIL,
      thermal: cfg.thermal.theta_ja <= thetaNeeded,
      power: railW <= cfg.power.rail_max_w,
    });
    const checks = checksAt(nominal);
    const lo = checksAt(pessimistic), hi = checksAt(optimistic);

    return {
      id: hw.id, derived: hw.derived === true,
      chunkMs: round(nominal.chunkMs), chunkLo: round(optimistic.chunkMs), chunkHi: round(pessimistic.chunkMs),
      generatorFps: round(nominal.generatorFps),
      fpsCapable: round(nominal.fps), fpsRange: [round(pessimistic.fps), round(optimistic.fps)],
      encoderMs: round(nominal.encoderMs, 1), decoderMs: round(nominal.decoderMs, 1), pipelineMs: round(nominal.pipelineMs),
      pipelineRange: [round(optimistic.pipelineMs), round(pessimistic.pipelineMs)],
      bwNeed: round(bwNeed, 1), bwHave: hw.bw_gbs,
      memoryNeed: round(memoryGb, 2), memoryHave: hw.memory_gb,
      thetaNeed: round(thetaNeeded, 3), thetaHave: cfg.thermal.theta_ja,
      railW: round(railW), railMax: cfg.power.rail_max_w,
      checks, fail: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
      unstable: Object.keys(checks).filter((k) => lo[k] !== hi[k]),
    };
  });

  return {
    assumptions: {
      patch: cfg.render.patch ?? PATCH_DEFAULT,
      keep: work.keep,
      depth: work.depth,
      tokensAll: work.tokensAll,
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
  L.push(`  tokens/chunk T = ${a.tokens} of ${a.tokensAll} kept (patch ${a.patch}, keep ${a.keep}, depth ${a.depth})`);
  L.push(`  generator  linear 2·P·T·NFE  = ${a.linearTflop} TFLOP`);
  L.push(`             attention 4·L·d·T²·NFE = ${a.attentionTflop} TFLOP`);
  L.push(`  encoder    2·P·T at ${cfg.encoder.hz} Hz (all cams) = ${a.encoderTflop} TFLOP`);
  L.push(`  decoder    2·P·latent cells = ${a.decoderTflop} TFLOP`);
  L.push(`  total                        = ${a.totalTflop} TFLOP per chunk`);
  L.push(`  weights ${a.weightsMb} MB + activations ${a.activationsMb} MB per chunk`);
  L.push(`  MFU ${a.mfu} assumed (band ${a.mfuBand[0]}-${a.mfuBand[1]}), bandwidth utilisation ${a.bandwidthUtil}`);
  L.push(`  peak convention ${a.peakConvention} for every candidate${a.dense ? " — this run is the dense-equivalent check" : ""}`);
  L.push(`  contract chunk age (per-frame conditioning): ${a.chunkAgeMs} ms`);
  L.push("  fps = sustained rate with encoder, generator and decoder run back to back on one module; gen fps = generator alone");
  L.push(`  bw = GB/s needed at ${cfg.display.fps} fps / usable GB/s; rail W = module + peripherals after DC-DC loss / rail ceiling`);
  L.push("");
  const head = ["hardware", "chunk", "fps", "gen fps", "pipeline", "bw GB/s", "mem GB", "theta", "rail W", "verdict"];
  const rows = res.rows.map((r) => [
    `${r.id}${r.derived ? "*" : ""}`,
    `${w(r.chunkMs, 0)} ms`,
    w(r.fpsCapable, 0),
    w(r.generatorFps, 0),
    `${w(r.pipelineMs, 0)} ms`,
    `${w(r.bwNeed, 1)}/${w(r.bwHave * a.bandwidthUtil, 0)}`,
    `${w(r.memoryNeed, 1)}/${w(r.memoryHave, 0)}`,
    `${w(r.thetaNeed, 2)}/${w(r.thetaHave, 2)}`,
    `${w(r.railW, 0)}/${w(r.railMax, 0)}`,
    (r.fail.length === 0 ? "PASS" : `FAIL ${r.fail.join(",")}`) + (r.unstable.length ? ` (flips in MFU band: ${r.unstable.join(",")})` : ""),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join("  ").trimEnd();
  L.push(line(head));
  L.push(widths.map((n) => "-".repeat(n)).join("  "));
  for (const r of rows) L.push(line(r));
  L.push("");
  L.push("sensitivity (MFU halved / doubled) — a verdict that flips inside this band is not a verdict");
  for (const r of res.rows) L.push(`  ${r.id}: ${w(r.chunkHi, 0)} ms / ${w(r.chunkLo, 0)} ms per chunk  →  ${w(r.fpsRange[0], 0)}-${w(r.fpsRange[1], 0)} fps, pipeline ${w(r.pipelineRange[1], 0)}-${w(r.pipelineRange[0], 0)} ms`);
  L.push("");
  L.push(`power: worst case ${res.power.worstDrawW} W at the load, ${res.power.worstRailW} W on the 12 V rail` +
    (res.power.parkedHours ? `; ${res.power.parkedHours} h parked on an ${cfg.power.battery_wh} Wh battery` : "") +
    (res.power.idleHours ? `; ${res.power.idleHours} h on standby` : ""));
  if (res.rows.some((r) => r.derived)) L.push("* derived peak: the vendor publishes no INT8 figure for this part; the derivation is in the config note.");
  const failed = res.rows.filter((r) => r.fail.length > 0);
  const unstable = res.rows.filter((r) => r.unstable.length > 0).length;
  L.push((failed.length === 0
    ? "verdict: every candidate clears every check at the assumed MFU"
    : `verdict: ${failed.length} of ${res.rows.length} candidates fail; see the failing column per row`) +
    (unstable ? `; ${unstable} verdict(s) flip inside the MFU band` : ""));
  L.push("A hardware FAIL is a model result, not a CLI error: the exit code stays 0. A malformed config exits 2.");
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
