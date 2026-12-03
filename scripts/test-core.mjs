import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const coreSrc = join(root, "packages", "core-ts", "src");

async function loadTsModule(relPath, deps = {}) {
  const source = readFileSync(join(coreSrc, relPath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  let rewritten = outputText;
  for (const [spec, dataUrl] of Object.entries(deps)) {
    rewritten = rewritten.replaceAll(`"${spec}"`, `"${dataUrl}"`).replaceAll(`'${spec}'`, `'${dataUrl}'`);
  }
  const url = `data:text/javascript;base64,${Buffer.from(rewritten, "utf8").toString("base64")}`;
  return { mod: await import(url), url };
}

const graphicEq = await loadTsModule("graphic-eq.ts");
const catalog = await loadTsModule("catalog.ts");
const exporter = await loadTsModule("export.ts");
const viz = await loadTsModule("viz.ts", { "./graphic-eq.js": graphicEq.url });

const lexicon = JSON.parse(readFileSync(join(root, "catalog", "lexicon.json"), "utf8"));

test("catalog parses cleanly and every term resolves default params", () => {
  const parsed = catalog.mod.parseLexicon(lexicon);
  assert.ok(Object.keys(parsed.terms).length >= 70);
  for (const [id, term] of Object.entries(parsed.terms)) {
    assert.equal(term.id, id);
    const defaults = catalog.mod.defaultParams(term);
    assert.equal(Object.keys(defaults).length, term.parameters.length, `duplicate param id in ${id}`);
  }
});

test("exports substitute every placeholder and preserve numeric types in OBS JSON", () => {
  for (const term of Object.values(lexicon.terms)) {
    const defaults = catalog.mod.defaultParams(term);
    const bundle = exporter.mod.exportBundle(term, defaults);
    if (bundle.equalizerApo) {
      assert.doesNotMatch(bundle.equalizerApo, /\{\w+\}/, `unresolved APO placeholder in ${term.id}`);
    }
    if (bundle.obs) {
      const json = JSON.stringify(bundle.obs);
      assert.doesNotMatch(json, /\{\w+\}/, `unresolved OBS placeholder in ${term.id}`);
      assert.equal("filter_type" in bundle.obs, false, `legacy filter_type key in ${term.id}`);
    }
  }
  const compObs = exporter.mod.exportObs(lexicon.terms.compressor, catalog.mod.defaultParams(lexicon.terms.compressor));
  assert.equal(typeof compObs.ratio, "number");
  assert.equal(typeof compObs.threshold, "number");
});

test("exact RBJ biquad responses match filter theory", () => {
  const nearest = (pts, hz) =>
    pts.reduce((best, p) => (Math.abs(p.hz - hz) < Math.abs(best.hz - hz) ? p : best), pts[0]);

  // Band-pass peaks near 0 dB at center and rolls off deeply on both sides
  const bp = viz.mod.responseForAudition("biquad-bandpass", { freq: 1000, q: 2 });
  assert.ok(Math.abs(nearest(bp, 1000).db) < 0.6, "bandpass center should be ~0 dB");
  assert.ok(nearest(bp, 50).db < -20, "bandpass should attenuate lows");
  assert.ok(nearest(bp, 16000).db < -20, "bandpass should attenuate highs");

  // Peaking Q narrows bandwidth when Q increases (q-bandwidth demo)
  const wide = viz.mod.responseForAudition("biquad-peaking", { freq: 1000, gain: 9, q: 0.7 });
  const narrow = viz.mod.responseForAudition("biquad-peaking", { freq: 1000, gain: 9, q: 6 });
  assert.ok(nearest(wide, 1000).db > 8.5);
  assert.ok(nearest(wide, 2000).db > nearest(narrow, 2000).db + 3, "higher Q must narrow bell");

  // Slope (dB/oct) order changes stopband steepness
  const lp1 = viz.mod.responseForAudition("biquad-lowpass", { freq: 1000, order: 1, side: "low" });
  const lp2 = viz.mod.responseForAudition("biquad-lowpass", { freq: 1000, order: 2, side: "low" });
  const lp4 = viz.mod.responseForAudition("biquad-lowpass", { freq: 1000, order: 4, side: "low" });
  assert.ok(Math.abs(nearest(lp2, 1000).db + 3) < 0.6, "Butterworth LP2 should be ~-3 dB at cutoff");
  assert.ok(nearest(lp2, 4000).db < nearest(lp1, 4000).db - 8, "LP2 steeper than LP1");
  assert.ok(nearest(lp4, 4000).db < nearest(lp2, 4000).db - 15, "LP4 steeper than LP2");

  // Linkwitz-Riley sits at -6 dB at crossover
  for (const order of [2, 4, 8]) {
    const lr = viz.mod.responseForAudition("linkwitz-riley", { freq: 1000, order, side: "low" });
    assert.ok(
      Math.abs(nearest(lr, 1000).db + 6) < 0.7,
      `LR${order} should be ~-6 dB at crossover (got ${nearest(lr, 1000).db})`,
    );
  }

  // All-pass keeps magnitude flat at 0 dB while rotating phase
  const ap = viz.mod.responseForAudition("biquad-allpass", { freq: 1000, q: 0.707 });
  assert.ok(ap.every((p) => Math.abs(p.db) < 0.05), "all-pass magnitude must be flat");
  const phases = ap.map((p) => p.phaseDeg);
  assert.ok(Math.max(...phases) - Math.min(...phases) > 150, "all-pass must shift phase");

  // Linear-phase reports flat 0 deg phase, minimum-phase shifts phase
  const minP = viz.mod.responseForAudition("biquad-peaking", { freq: 2500, gain: 6, q: 2, phaseMode: "minimum" });
  const linP = viz.mod.responseForAudition("biquad-peaking", { freq: 2500, gain: 6, q: 2, phaseMode: "linear" });
  assert.ok(minP.some((p) => Math.abs(p.phaseDeg) > 10));
  assert.ok(linP.every((p) => p.phaseDeg === 0));
});

test("dynamics transfer curves respond accurately to threshold, ceiling, ratio, and range", () => {
  const atIn = (pts, inDb) => pts.find((p) => p.inDb === inDb).outDb;

  const lim = viz.mod.dynamicsTransferCurve("limiter", { ceiling: -8, drive: 6 });
  assert.ok(atIn(lim, 0) <= -7.0 && atIn(lim, 0) >= -8.5, "limiter should hold driven 0 dB near -8 dB ceiling");

  const gate = viz.mod.dynamicsTransferCurve("gate", { threshold: -22, range: -48 });
  assert.equal(atIn(gate, -10), -10, "gate passes audio above threshold");
  assert.ok(atIn(gate, -30) <= -55, "gate attenuates audio below threshold");

  const exp = viz.mod.dynamicsTransferCurve("expander", { threshold: -24, ratio: 3 });
  assert.equal(atIn(exp, -12), -12, "expander passes audio above threshold");
  assert.ok(atIn(exp, -34) < -50, "expander pushes quiet audio further down");

  const up = viz.mod.dynamicsTransferCurve("upward-compression", { threshold: -24, amount: 10 });
  assert.equal(atIn(up, -10), -10, "upward compressor leaves loud peaks above threshold untouched");
  assert.ok(atIn(up, -40) > -32, "upward compressor lifts quiet passages below threshold");
});

test("every term has either an interactive audio demo or a dedicated architectural diagram", () => {
  const architecturalDiagramIds = new Set(["home", "bus-aux", "insert", "vst-host", "apo"]);
  for (const term of Object.values(lexicon.terms)) {
    if (term.audition === "none") {
      assert.ok(
        architecturalDiagramIds.has(term.id),
        `term "${term.id}" has audition "none" without a dedicated architectural diagram`,
      );
    }
  }
});

test("generated CC0 WAV bed has valid header, stereo width, and dynamic range", () => {
  const wav = readFileSync(join(root, "samples", "curated", "tone-bed.wav"));
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  const channels = wav.readUInt16LE(22);
  assert.equal(channels, 2);

  // Measure block RMS across 200ms windows to verify both peaks and quiet gaps exist
  const sampleRate = wav.readUInt32LE(24);
  const blockFrames = Math.floor(sampleRate * 0.2);
  const totalFrames = Math.floor((wav.byteLength - 44) / 4);
  let minBlockRms = Infinity;
  let maxBlockRms = 0;
  let diffEnergy = 0;

  for (let start = 0; start + blockFrames <= totalFrames; start += blockFrames) {
    let sumSq = 0;
    for (let i = 0; i < blockFrames; i++) {
      const off = 44 + (start + i) * 4;
      const l = wav.readInt16LE(off) / 32768;
      const r = wav.readInt16LE(off + 2) / 32768;
      sumSq += 0.5 * (l * l + r * r);
      diffEnergy += (l - r) * (l - r);
    }
    const rms = Math.sqrt(sumSq / blockFrames);
    if (rms < minBlockRms) minBlockRms = rms;
    if (rms > maxBlockRms) maxBlockRms = rms;
  }

  assert.ok(maxBlockRms / Math.max(1e-6, minBlockRms) > 4, "bed should have >12 dB dynamic range for gate/compressor demos");
  assert.ok(diffEnergy > 1, "bed should have stereo difference for pan/width/M-S/correlation demos");
});
