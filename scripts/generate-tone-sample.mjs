/**
 * Generate a musical CC0 stereo WAV bed for offline audition.
 * Format: 16-bit PCM, 44.1 kHz, 6 seconds with punchy transients, full-spectrum harmonics,
 * stereo width, and quiet breathing gaps so EQ, dynamics (compressor/limiter/gate/expander),
 * time/space, modulation, stereo tools, and meters all respond clearly offline.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "samples", "curated");
mkdirSync(outDir, { recursive: true });

const sampleRate = 44100;
const seconds = 6;
const numSamples = sampleRate * seconds;
const numChannels = 2;

function clamp16(n) {
  return Math.max(-32768, Math.min(32767, Math.round(n)));
}

// Deterministic noise generator so builds are byte-reproducible
let seed = 0x12345678;
function nextRand() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

const data = new Int16Array(numSamples * numChannels);
let lpNoise = 0;

for (let i = 0; i < numSamples; i++) {
  const t = i / sampleRate;
  const loopFade = Math.min(1, t * 25) * Math.min(1, (seconds - t) * 25);

  // 120 BPM beat grid (0.5s per beat) with a quiet breathing pocket on beat 4 of each bar
  const beatPos = (t * 2) % 4; // 0..4
  const beatFrac = beatPos % 1;
  const inGap = beatPos > 3.25 && beatPos < 3.85;

  // Punchy low kick on beats 0 and 2
  let kick = 0;
  if (beatPos < 0.35 || (beatPos >= 2 && beatPos < 2.35)) {
    const kt = beatPos < 1 ? beatPos * 0.5 : (beatPos - 2) * 0.5;
    const pitch = 52 + 120 * Math.exp(-kt * 28);
    kick = Math.sin(2 * Math.PI * pitch * kt) * Math.exp(-kt * 11) * 0.42;
  }

  // Crisp snare-like transient on beats 1 and 3
  const white = nextRand();
  lpNoise = lpNoise + 0.35 * (white - lpNoise);
  const hpNoise = white - lpNoise;
  let snare = 0;
  if ((beatPos >= 1 && beatPos < 1.25) || (beatPos >= 3 && beatPos < 3.22)) {
    const st = beatPos < 2 ? (beatPos - 1) * 0.5 : (beatPos - 3) * 0.5;
    snare =
      (hpNoise * 0.55 + Math.sin(2 * Math.PI * 195 * st) * 0.35) *
      Math.exp(-st * 22) *
      0.34;
  }

  // Harmonic warm chord + stereo shimmer (low bass + rich mids + bright highs)
  const phraseEnv = inGap ? 0.06 : 0.45 + 0.55 * Math.exp(-beatFrac * 3.2);
  const chordRoot = t < 3 ? 110 : 146.83; // A2 -> D3
  const bass =
    Math.sin(2 * Math.PI * chordRoot * t) * 0.22 +
    Math.sin(2 * Math.PI * chordRoot * 2 * t) * 0.1;

  // Slightly detuned L/R upper voices for authentic stereo image (tests Pan/Balance/Width/M-S/Correlation)
  const midL =
    Math.sin(2 * Math.PI * chordRoot * 3 * t) * 0.12 +
    Math.sin(2 * Math.PI * chordRoot * 5 * t) * 0.09 +
    Math.sin(2 * Math.PI * (chordRoot * 7.5 + 1.5) * t) * 0.06;
  const midR =
    Math.sin(2 * Math.PI * (chordRoot * 3 + 0.8) * t) * 0.12 +
    Math.sin(2 * Math.PI * (chordRoot * 6) * t) * 0.09 +
    Math.sin(2 * Math.PI * (chordRoot * 9.0 - 1.2) * t) * 0.06;

  // Air / high-frequency brush (tests high-shelf / low-pass / spectrum)
  const air = hpNoise * (inGap ? 0.008 : 0.045);

  const l = (kick + snare * 0.9 + (bass + midL) * phraseEnv + air) * loopFade * 0.82;
  const r = (kick + snare * 1.05 + (bass + midR) * phraseEnv + air * 0.85) * loopFade * 0.82;

  data[i * 2] = clamp16(l * 32767);
  data[i * 2 + 1] = clamp16(r * 32767);
}

const dataBytes = data.byteLength;
const buffer = Buffer.alloc(44 + dataBytes);
buffer.write("RIFF", 0);
buffer.writeUInt32LE(36 + dataBytes, 4);
buffer.write("WAVE", 8);
buffer.write("fmt ", 12);
buffer.writeUInt32LE(16, 16);
buffer.writeUInt16LE(1, 20);
buffer.writeUInt16LE(numChannels, 22);
buffer.writeUInt32LE(sampleRate, 24);
buffer.writeUInt32LE(sampleRate * numChannels * 2, 28);
buffer.writeUInt16LE(numChannels * 2, 32);
buffer.writeUInt16LE(16, 34);
buffer.write("data", 36);
buffer.writeUInt32LE(dataBytes, 40);
Buffer.from(data.buffer).copy(buffer, 44);

const outPath = join(outDir, "tone-bed.wav");
writeFileSync(outPath, buffer);
console.log(`Wrote ${outPath} (${buffer.byteLength} bytes)`);
