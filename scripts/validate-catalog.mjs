import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const schema = JSON.parse(readFileSync(join(root, "schemas", "lexicon.schema.json"), "utf8"));
const data = JSON.parse(readFileSync(join(root, "catalog", "lexicon.json"), "utf8"));
const versionJson = JSON.parse(readFileSync(join(root, "version.json"), "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

const errors = [];

if (!validate(data)) {
  for (const err of validate.errors ?? []) {
    errors.push(`schema ${err.instancePath || "/"}: ${err.message}`);
  }
}

// 1. Version consistency
if (data.version !== versionJson.version) {
  errors.push(`version mismatch: catalog (${data.version}) !== version.json (${versionJson.version})`);
}

// 2. Tree integrity & category alignment
const treeNodeIds = new Set();
const treeTermCategories = new Map();

function walkTree(nodes, parentCategory) {
  for (const n of nodes) {
    if (treeNodeIds.has(n.id)) {
      errors.push(`tree: duplicate node id "${n.id}"`);
    }
    treeNodeIds.add(n.id);

    if (n.termId) {
      if (!data.terms[n.termId]) {
        errors.push(`tree: node "${n.id}" references unknown termId "${n.termId}"`);
      }
      if (treeTermCategories.has(n.termId)) {
        errors.push(`tree: termId "${n.termId}" appears more than once`);
      }
      treeTermCategories.set(n.termId, parentCategory ?? "home");
    }
    if (n.children) {
      walkTree(n.children, n.id);
    }
  }
}
walkTree(data.tree ?? [], null);

// Expected parameter contract per audition kind (at least one key from required groups)
const AUDITION_EXPECTED_PARAMS = {
  "biquad-peaking": ["freq", "gain", "q"],
  "biquad-lowshelf": ["freq", "gain"],
  "biquad-highshelf": ["freq", "gain"],
  "biquad-lowpass": ["freq"],
  "biquad-highpass": ["freq"],
  "biquad-notch": ["freq", "q"],
  "biquad-bandpass": ["freq", "q"],
  "biquad-allpass": ["freq", "q"],
  "graphic-eq": ["g31", "g62", "g125", "g250", "g500", "g1000", "g2000", "g4000", "g8000", "g16000"],
  "linkwitz-riley": ["freq", "order", "side"],
  gain: ["gain"],
  pan: ["pan"],
  balance: ["balance"],
  "phase-invert": ["invert"],
  "mono-sum": ["mono"],
  "stereo-width": ["width"],
  "mid-side": ["midGain", "sideGain"],
  delay: ["time", "feedback", "mix"],
  slapback: ["time", "mix"],
  "ping-pong": ["time", "feedback", "mix"],
  reverb: ["decay", "mix"],
  convolution: ["ir", "mix"],
  "dry-wet": ["mix"],
  compressor: [],
  limiter: ["ceiling", "release"],
  expander: ["threshold", "ratio", "attack", "release"],
  gate: ["threshold", "attack", "release"],
  ducking: ["depth", "attack", "release"],
  sidechain: ["depth", "tempo", "attack", "release"],
  "parallel-compression": ["threshold", "ratio", "mix"],
  tremolo: ["rate", "depth"],
  vibrato: ["rate", "depth"],
  chorus: ["rate", "depth", "mix"],
  flanger: ["rate", "depth", "feedback"],
  phaser: ["rate", "depth", "feedback"],
  "sample-rate": ["rate", "antiAlias"],
  "bit-depth": ["bits"],
  dither: ["bits", "dither"],
  "multiband-dynamics": ["lowThresh", "midThresh", "highThresh", "ratio"],
  "upward-compression": ["threshold", "amount", "attack", "release"],
  "pitch-shift": ["semitones", "preserveSpeed"],
  autotune: ["retune", "scale"],
  "mute-solo": ["mode"],
  latency: ["delayMs", "directMonitor"],
  buffering: ["bufferSize"],
  "loudness-norm": ["targetLufs"],
  "noise-suppression": ["roomNoise", "reduction"],
  "monitor-vs-program": ["routing"],
  meter: [],
  none: [],
};

// 3. Term-level semantic validation
for (const [key, term] of Object.entries(data.terms ?? {})) {
  if (term.id !== key) {
    errors.push(`term "${key}": id "${term.id}" does not match object key`);
  }
  if (!treeTermCategories.has(key)) {
    errors.push(`term "${key}": unreachable from tree`);
  } else if (treeTermCategories.get(key) !== term.category) {
    errors.push(
      `term "${key}": category "${term.category}" does not match tree parent "${treeTermCategories.get(key)}"`,
    );
  }

  // Content quality checks
  if (term.plainMeaning.trim() === term.summary.trim()) {
    errors.push(`term "${key}": plainMeaning duplicates summary verbatim`);
  }

  // Parameter integrity
  const paramIds = new Set();
  for (const p of term.parameters ?? []) {
    if (paramIds.has(p.id)) {
      errors.push(`term "${key}": duplicate parameter id "${p.id}"`);
    }
    paramIds.add(p.id);

    if (p.kind === "float" || p.kind === "int") {
      if (typeof p.min !== "number" || typeof p.max !== "number") {
        errors.push(`term "${key}" param "${p.id}": numeric param requires min and max`);
      } else {
        if (p.min >= p.max) {
          errors.push(`term "${key}" param "${p.id}": min (${p.min}) must be < max (${p.max})`);
        }
        if (typeof p.default === "number" && (p.default < p.min || p.default > p.max)) {
          errors.push(
            `term "${key}" param "${p.id}": default (${p.default}) outside [${p.min}, ${p.max}]`,
          );
        }
      }
      if (p.kind === "int" && typeof p.default === "number" && !Number.isInteger(p.default)) {
        errors.push(`term "${key}" param "${p.id}": int default (${p.default}) is not an integer`);
      }
    } else if (p.kind === "enum") {
      const optionValues = new Set((p.options ?? []).map((o) => o.value));
      if (!optionValues.has(p.default)) {
        errors.push(`term "${key}" param "${p.id}": enum default "${p.default}" not in options`);
      }
    }
  }

  // Stub vs audition vs parameters alignment
  if (term.id !== "home") {
    if (term.audition === "none" && term.parameters.length > 0) {
      errors.push(
        `term "${key}": has ${term.parameters.length} parameter(s) but audition is "none"`,
      );
    }
    if (term.stub && term.audition !== "none") {
      errors.push(`term "${key}": marked stub=true despite interactive audition "${term.audition}"`);
    }
    if (!term.stub && term.audition === "none") {
      errors.push(`term "${key}": marked stub=false but audition is "none"`);
    }
  }

  // Verify audition expected parameters exist on term
  const requiredParams = AUDITION_EXPECTED_PARAMS[term.audition];
  if (requiredParams) {
    for (const req of requiredParams) {
      if (!paramIds.has(req)) {
        errors.push(
          `term "${key}": audition "${term.audition}" expects parameter "${req}"`,
        );
      }
    }
  }

  // Verify export template placeholders exist as parameters
  const checkPlaceholders = (text, label) => {
    for (const m of text.matchAll(/\{(\w+)\}/g)) {
      if (!paramIds.has(m[1])) {
        errors.push(`term "${key}": ${label} placeholder "{${m[1]}}" has no matching parameter`);
      }
    }
  };
  if (term.exports?.equalizerApo) {
    checkPlaceholders(term.exports.equalizerApo, "exports.equalizerApo");
  }
  if (term.exports?.obs) {
    checkPlaceholders(JSON.stringify(term.exports.obs), "exports.obs");
  }
}

// 4. Sample integrity
const sampleIds = new Set();
for (const s of data.samples ?? []) {
  if (sampleIds.has(s.id)) {
    errors.push(`sample "${s.id}": duplicate sample id`);
  }
  sampleIds.add(s.id);
  if (s.curated && !s.path) {
    errors.push(`sample "${s.id}": curated sample must have a non-empty path`);
  }
}

if (errors.length > 0) {
  console.error(`Catalog validation failed (${errors.length} issue(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const interactiveCount = Object.values(data.terms).filter(
  (t) => t.id !== "home" && t.audition !== "none",
).length;
const stubCount = Object.values(data.terms).filter((t) => t.stub).length;
console.log(
  `OK: ${Object.keys(data.terms).length} terms (${interactiveCount} interactive, ${stubCount} conceptual), ${data.samples.length} samples`,
);
