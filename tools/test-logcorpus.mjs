/**
 * Log-scene adapter assertions (docs/16-log-corpus.md). Imported by tools/test.mjs.
 */

import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LogSceneError, logHash, logScene, predict } from "./logcorpus.mjs";
import { DEFAULT_PARAMS } from "./control.mjs";
import { generate } from "./logsim.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "lrv-logscene-"));
const isErr = (fn, code) => { try { fn(); return false; } catch (e) { return e instanceof LogSceneError && e.code === code; } };

export function runLogCorpusTests(assert) {
  assert("a healthy log becomes a scene with bounded, deterministic conditions (K3, K7)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 8 });
      const s = logScene(dir, { id: "train-1", split: "train", stride: 20, maxConditions: 10 });
      const a = s.evaluate({});
      const b = s.evaluate({});
      return {
        pass: s.conditions <= 10 && a.predictedCrossTrackRms === b.predictedCrossTrackRms && Number.isFinite(a.predictedCrossTrackRms),
        detail: `${s.conditions} conditions, rms ${a.predictedCrossTrackRms.toFixed(4)}`,
      };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a corrupted log is refused before it becomes a scene (K1, K9)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 5 });
      const f = readdirSync(dir).filter((x) => x.startsWith("seg-")).sort()[0];
      const p = join(dir, f);
      writeFileSync(p, readFileSync(p, "utf8").replace('"kind":"wheel"', '"kind":"wheex"'));
      return { pass: isErr(() => logScene(dir, { id: "bad", split: "train" }), "LOGSCENE_UNHEALTHY") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a healthy log that carries no lane records is refused (K5)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 5, omit: ["lane"] });
      return { pass: isErr(() => logScene(dir, { id: "noline", split: "train" }), "LOGSCENE_NO_LANE") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a healthy log that carries no control records is refused (K6)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 5, omit: ["control"] });
      return { pass: isErr(() => logScene(dir, { id: "noctl", split: "train" }), "LOGSCENE_NO_CONTROL") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a missing manifest fails closed (K13)", (() => {
    const dir = tmp();
    try {
      writeFileSync(join(dir, "note.txt"), "not a log");
      return { pass: isErr(() => logScene(dir, { id: "empty", split: "train" }), "LOGSCENE_UNHEALTHY") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the log hash covers the bytes (K2)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 5 });
      const before = logHash(dir);
      const f = readdirSync(dir).filter((x) => x.startsWith("seg-")).sort()[0];
      const p = join(dir, f);
      writeFileSync(p, readFileSync(p, "utf8").replace('"kind":"vision"', '"kind":"visioN"'));
      const after = logHash(dir);
      return { pass: before !== after, detail: `${before.slice(0, 8)} -> ${after.slice(0, 8)}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("evaluation does not mutate the log (K12)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 5 });
      const before = statSync(join(dir, "manifest.json")).mtimeMs;
      const s = logScene(dir, { id: "ro", split: "test", stride: 30, maxConditions: 5 });
      s.evaluate({ laneCap: 0.5 });
      const after = statSync(join(dir, "manifest.json")).mtimeMs;
      return { pass: before === after };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("a constant 1 m error with zero authority predicts an RMS of 1 m, not a scaled peak (review G5)", (() => {
    const r = predict([{ cross_track_m: 1, heading_rad: 0 }], { ...DEFAULT_PARAMS, laneCap: 0 }, 3);
    return { pass: Math.abs(r.predictedCrossTrackRms - 1) < 1e-9 && Math.abs(r.maxCrossTrack - 1) < 1e-9, detail: `rms ${r.predictedCrossTrackRms}` };
  })());

  assert("a zero stride or horizon is refused, not silently sampled (review G7)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 5 });
      return { pass: isErr(() => logScene(dir, { id: "z", split: "train", stride: 0 }), "LOGSCENE_INVALID") && isErr(() => logScene(dir, { id: "h", split: "train", horizonS: 0 }), "LOGSCENE_INVALID") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());

  assert("the scene's stride is declared and bounded (K7)", (() => {
    const dir = tmp();
    try {
      generate(dir, { seconds: 12 });
      const s = logScene(dir, { id: "bounded", split: "train", stride: 50, maxConditions: 4 });
      return { pass: s.stride === 50 && s.conditions <= 4, detail: `${s.conditions} conditions at stride ${s.stride}` };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })());
}
