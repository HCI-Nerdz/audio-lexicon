import type { AuditionKind, ParamValues } from "./types.js";
import { GRAPHIC_EQ_BANDS, GRAPHIC_EQ_Q } from "./graphic-eq.js";

export interface AuditionTelemetry {
  peakLDb: number;
  peakRDb: number;
  truePeakDb: number;
  rmsLDb: number;
  rmsRDb: number;
  lufsMomentary: number;
  crestDb: number;
  correlation: number;
  gainReductionDb: number;
  multibandGrDb?: [number, number, number];
  frequencyData: Uint8Array;
  timeDomainL: Float32Array;
  timeDomainR: Float32Array;
}

export interface AuditionGraph {
  ctx: AudioContext;
  source: AudioBufferSourceNode | null;
  input: GainNode;
  output: GainNode;
  wet: GainNode;
  dry: GainNode;
  bypass: boolean;
  ready: Promise<void>;
  dispose: () => void;
  setBypass: (bypass: boolean) => void;
  apply: (kind: AuditionKind, values: ParamValues) => void;
  playBuffer: (buffer: AudioBuffer, loop?: boolean) => void;
  stop: () => void;
  getTelemetry: () => AuditionTelemetry;
}

const MIN_DB = -96;

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function linearToDb(v: number): number {
  return v <= 1e-5 ? MIN_DB : Math.max(MIN_DB, 20 * Math.log10(v));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function setSmooth(param: AudioParam, value: number, ctx: AudioContext, tau = 0.015) {
  const safe = Number.isFinite(value) ? value : param.defaultValue;
  const clamped = clamp(safe, param.minValue, param.maxValue);
  try {
    param.setTargetAtTime(clamped, ctx.currentTime, tau);
  } catch {
    param.value = clamped;
  }
}

/**
 * Inline AudioWorklet processor powering sample-accurate:
 *   mode 0 = sample-rate decimation (zero-order hold)
 *   mode 1 = bit-depth quantization + optional TPDF dither
 *   mode 2 = dual-tap Hann-windowed granular delay-line pitch shifter
 */
const WORKLET_CODE = `
class LexiconDspProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "mode", defaultValue: 0, minValue: 0, maxValue: 2, automationRate: "k-rate" },
      { name: "targetRate", defaultValue: 8000, minValue: 1000, maxValue: 48000, automationRate: "k-rate" },
      { name: "bits", defaultValue: 6, minValue: 2, maxValue: 16, automationRate: "k-rate" },
      { name: "dither", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "semitones", defaultValue: 0, minValue: -12, maxValue: 12, automationRate: "k-rate" }
    ];
  }
  constructor() {
    super();
    this.phase = 0;
    this.hold = [0, 0];
    this.bufLen = 4096;
    this.ring = [new Float32Array(this.bufLen), new Float32Array(this.bufLen)];
    this.writeIdx = 0;
    this.grainPhase = 0;
  }
  process(inputs, outputs, params) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;

    const mode = Math.round(params.mode[0]);
    const chCount = Math.min(input.length, output.length);
    const frames = output[0].length;

    if (mode === 0) {
      const targetRate = Math.max(1000, Math.min(sampleRate, params.targetRate[0]));
      const step = targetRate / sampleRate;
      for (let i = 0; i < frames; i++) {
        this.phase += step;
        const grab = this.phase >= 1;
        if (grab) this.phase -= Math.floor(this.phase);
        for (let c = 0; c < chCount; c++) {
          if (grab) this.hold[c] = input[c][i];
          output[c][i] = this.hold[c];
        }
      }
      return true;
    }

    if (mode === 1) {
      const bits = Math.max(2, Math.min(16, Math.round(params.bits[0])));
      const ditherOn = params.dither[0] >= 0.5;
      const halfLevels = Math.pow(2, bits - 1);
      const qStep = 1 / halfLevels;
      for (let c = 0; c < chCount; c++) {
        const inp = input[c];
        const out = output[c];
        for (let i = 0; i < frames; i++) {
          let x = inp[i];
          if (ditherOn) {
            x += (Math.random() - Math.random()) * qStep;
          }
          out[i] = Math.max(-1, Math.min(1, Math.round(x * halfLevels) * qStep));
        }
      }
      return true;
    }

    // mode === 2: dual-tap crossfaded delay-line pitch shifter
    const semi = params.semitones[0];
    const ratio = Math.pow(2, semi / 12);
    const winSamples = Math.floor(sampleRate * 0.045); // 45 ms window
    const rateDelta = (1 - ratio) / winSamples;
    const mask = this.bufLen - 1;

    for (let i = 0; i < frames; i++) {
      this.grainPhase = (this.grainPhase + rateDelta) % 1;
      if (this.grainPhase < 0) this.grainPhase += 1;
      const p1 = this.grainPhase;
      const p2 = (p1 + 0.5) % 1;
      const w1 = 0.5 - 0.5 * Math.cos(2 * Math.PI * p1);
      const w2 = 0.5 - 0.5 * Math.cos(2 * Math.PI * p2);
      const d1 = p1 * winSamples;
      const d2 = p2 * winSamples;

      for (let c = 0; c < chCount; c++) {
        const ring = this.ring[c];
        ring[this.writeIdx] = input[c][i];

        const idx1 = this.writeIdx - d1;
        const i1a = Math.floor(idx1) & mask;
        const i1b = (i1a + 1) & mask;
        const f1 = idx1 - Math.floor(idx1);
        const s1 = ring[i1a] * (1 - f1) + ring[i1b] * f1;

        const idx2 = this.writeIdx - d2;
        const i2a = Math.floor(idx2) & mask;
        const i2b = (i2a + 1) & mask;
        const f2 = idx2 - Math.floor(idx2);
        const s2 = ring[i2a] * (1 - f2) + ring[i2b] * f2;

        output[c][i] = s1 * w1 + s2 * w2;
      }
      this.writeIdx = (this.writeIdx + 1) & mask;
    }
    return true;
  }
}
registerProcessor("lexicon-dsp", LexiconDspProcessor);
`;

const workletReadyMap = new WeakMap<AudioContext, Promise<boolean>>();

function ensureWorklet(ctx: AudioContext): Promise<boolean> {
  const existing = workletReadyMap.get(ctx);
  if (existing) return existing;
  if (!ctx.audioWorklet || typeof Blob === "undefined" || typeof URL === "undefined") {
    const p = Promise.resolve(false);
    workletReadyMap.set(ctx, p);
    return p;
  }
  const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
  const url = URL.createObjectURL(blob);
  const p = ctx.audioWorklet
    .addModule(url)
    .then(() => {
      URL.revokeObjectURL(url);
      return true;
    })
    .catch(() => {
      URL.revokeObjectURL(url);
      return false;
    });
  workletReadyMap.set(ctx, p);
  return p;
}

/** Quantizer WaveShaper curve fallback if AudioWorklet is unavailable. */
function makeQuantizerCurve(bits: number): Float32Array<ArrayBuffer> {
  const n = 2049;
  const curve = new Float32Array(n);
  const halfLevels = Math.pow(2, clamp(Math.round(bits), 2, 16) - 1);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = clamp(Math.round(x * halfLevels) / halfLevels, -1, 1);
  }
  return curve;
}

/** Exact bilinear-transform 1st-order (6 dB/oct) low-pass or high-pass IIR filter. */
function createFirstOrderFilter(
  ctx: AudioContext,
  cutoffHz: number,
  highPass: boolean,
): IIRFilterNode {
  const fs = ctx.sampleRate || 48000;
  const fc = clamp(cutoffHz, 20, fs * 0.45);
  const k = Math.tan((Math.PI * fc) / fs);
  const norm = 1 / (1 + k);
  if (highPass) {
    const b0 = norm;
    const b1 = -norm;
    const a1 = (k - 1) * norm;
    return ctx.createIIRFilter([b0, b1], [1, a1]);
  }
  const b0 = k * norm;
  const b1 = b0;
  const a1 = (k - 1) * norm;
  return ctx.createIIRFilter([b0, b1], [1, a1]);
}

/** Deterministic PRNG so generated impulse responses & noise beds are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSyntheticIR(
  ctx: AudioContext,
  decaySec: number,
  preset: "reverb" | "small-room" | "plate" | "hall" | "telephone" = "reverb",
): AudioBuffer {
  const sr = ctx.sampleRate || 48000;
  const dur =
    preset === "telephone"
      ? 0.08
      : preset === "small-room"
        ? 0.55
        : preset === "plate"
          ? 1.7
          : preset === "hall"
            ? 3.2
            : clamp(decaySec, 0.2, 6.0);
  const len = Math.max(64, Math.floor(sr * dur));
  const buf = ctx.createBuffer(2, len, sr);
  const rand = mulberry32(preset.length * 1009 + Math.round(dur * 100));

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    if (preset === "telephone") {
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.exp(-t * 55);
        const ring =
          Math.sin(2 * Math.PI * 1150 * t) * 0.55 +
          Math.sin(2 * Math.PI * 2350 * t) * 0.35 +
          (rand() * 2 - 1) * 0.12;
        data[i] = ring * env * 0.7;
      }
      continue;
    }

    const damp = preset === "plate" ? 0.15 : preset === "small-room" ? 0.45 : 0.32;
    let lp = 0;
    const attackSamples = preset === "hall" ? Math.floor(sr * 0.025) : Math.floor(sr * 0.004);
    for (let i = 0; i < len; i++) {
      const n = i / len;
      const white = rand() * 2 - 1;
      lp = lp + (1 - damp) * (white - lp);
      const decay = Math.pow(1 - n, preset === "plate" ? 2.2 : 3.0);
      const fadeIn = i < attackSamples ? i / Math.max(1, attackSamples) : 1;
      data[i] = lp * decay * fadeIn * 0.55;
    }
    const taps = preset === "small-room" ? [0.008, 0.017, 0.029] : [0.013, 0.027, 0.047, 0.071];
    for (let k = 0; k < taps.length; k++) {
      const idx = Math.min(len - 1, Math.floor((taps[k] + ch * 0.0023) * sr));
      data[idx] += (k % 2 === 0 ? 1 : -1) * (0.35 / (k + 1));
    }
  }
  return buf;
}

/** Realistic stationary room fan + 60 Hz hum + mic hiss noise buffer. */
function createRoomNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate || 48000;
  const len = sr * 3;
  const buf = ctx.createBuffer(2, len, sr);
  const rand = mulberry32(60120);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const white = rand() * 2 - 1;
      lp = lp + 0.08 * (white - lp);
      const hum = Math.sin(2 * Math.PI * 60 * t) * 0.14 + Math.sin(2 * Math.PI * 120 * t) * 0.08;
      data[i] = clamp(lp * 0.45 + white * 0.16 + hum, -1, 1) * 0.35;
    }
  }
  return buf;
}

const SCALE_NOTES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

function quantizeMidiToScale(midi: number, scale: string): number {
  const degrees = SCALE_NOTES[scale] ?? SCALE_NOTES.major;
  const oct = Math.floor(midi / 12);
  let best = midi;
  let bestDist = Infinity;
  for (let o = oct - 1; o <= oct + 1; o++) {
    for (const d of degrees) {
      const cand = o * 12 + d;
      const dist = Math.abs(cand - midi);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
  }
  return best;
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function topologyKeyFor(kind: AuditionKind, values: ParamValues): string {
  switch (kind) {
    case "biquad-lowpass":
    case "biquad-highpass": {
      const order = Number(values.order ?? 2);
      const side = String(values.side ?? (kind === "biquad-highpass" ? "high" : "low"));
      if (order === 1) {
        return `${kind}:1:${side}:${Math.round(Number(values.freq ?? 1000))}`;
      }
      return `${kind}:${order}:${side}`;
    }
    case "linkwitz-riley":
      return `${kind}:${Number(values.order ?? 4)}:${String(values.side ?? "low")}`;
    case "reverb":
      return `${kind}:${Number(values.decay ?? 2.2).toFixed(1)}`;
    case "convolution":
      return `${kind}:${String(values.ir ?? "hall")}`;
    case "phase-invert":
      return `${kind}:${String(values.channel ?? "right")}`;
    case "pitch-shift":
      return `${kind}:${Boolean(values.preserveSpeed ?? true) ? "preserve" : "tape"}`;
    default:
      return kind;
  }
}

export function createAuditionGraph(ctx: AudioContext): AuditionGraph {
  const input = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const output = ctx.createGain();
  input.connect(dry);
  dry.connect(output);
  wet.connect(output);

  let workletAvailable = false;
  const ready = ensureWorklet(ctx).then((ok) => {
    workletAvailable = ok;
  });

  // Stereo output metering analysers
  const splitter = ctx.createChannelSplitter(2);
  const analyserL = ctx.createAnalyser();
  const analyserR = ctx.createAnalyser();
  const analyserMix = ctx.createAnalyser();
  analyserL.fftSize = 2048;
  analyserR.fftSize = 2048;
  analyserMix.fftSize = 2048;
  analyserMix.smoothingTimeConstant = 0.78;
  output.connect(splitter);
  output.connect(analyserMix);
  splitter.connect(analyserL, 0);
  splitter.connect(analyserR, 1);

  // K-weighting approximation chain for LUFS readout
  const kShelf = ctx.createBiquadFilter();
  kShelf.type = "highshelf";
  kShelf.frequency.value = 1500;
  kShelf.gain.value = 4;
  const kHp = ctx.createBiquadFilter();
  kHp.type = "highpass";
  kHp.frequency.value = 60;
  kHp.Q.value = Math.SQRT1_2;
  const analyserK = ctx.createAnalyser();
  analyserK.fftSize = 2048;
  output.connect(kShelf);
  kShelf.connect(kHp);
  kHp.connect(analyserK);

  const timeDomainL = new Float32Array(analyserL.fftSize);
  const timeDomainR = new Float32Array(analyserR.fftSize);
  const timeDomainK = new Float32Array(analyserK.fftSize);
  const frequencyData = new Uint8Array(analyserMix.frequencyBinCount);

  let effectNodes: AudioNode[] = [];
  let cleanupFns: Array<() => void> = [];
  let activeKey: string | null = null;
  let updateParams: ((values: ParamValues) => void) | null = null;
  let readGainReduction: (() => number) | null = null;
  let readMultibandGr: (() => [number, number, number]) | null = null;
  let source: AudioBufferSourceNode | null = null;
  let bypass = false;
  let currentKind: AuditionKind = "none";
  let desiredPlaybackRate = 1;

  const syncSourcePlaybackRate = () => {
    if (!source) return;
    const rate = bypass ? 1 : desiredPlaybackRate;
    setSmooth(source.playbackRate, rate, ctx, 0.015);
  };

  const cleanupEffects = () => {
    for (const fn of cleanupFns) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    cleanupFns = [];
    for (const n of effectNodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    effectNodes = [];
    activeKey = null;
    updateParams = null;
    readGainReduction = null;
    readMultibandGr = null;
    desiredPlaybackRate = 1;
    syncSourcePlaybackRate();
    try {
      input.disconnect();
    } catch {
      /* ignore */
    }
    input.connect(dry);
  };

  const applyBypassGains = () => {
    const isDryOnly = bypass || currentKind === "none" || currentKind === "meter";
    setSmooth(dry.gain, isDryOnly ? 1 : 0, ctx, 0.008);
    setSmooth(wet.gain, isDryOnly ? 0 : 1, ctx, 0.008);
    syncSourcePlaybackRate();
  };

  const graph: AuditionGraph = {
    ctx,
    source: null,
    input,
    output,
    wet,
    dry,
    bypass: false,
    ready,
    dispose: () => {
      graph.stop();
      cleanupEffects();
      try {
        output.disconnect();
        splitter.disconnect();
        kShelf.disconnect();
        kHp.disconnect();
      } catch {
        /* ignore */
      }
      void ctx.close();
    },
    setBypass: (b: boolean) => {
      bypass = b;
      graph.bypass = b;
      applyBypassGains();
    },
    apply: (kind, values) => {
      currentKind = kind;
      const key = topologyKeyFor(kind, values);
      applyBypassGains();

      if (key === activeKey && updateParams) {
        updateParams(values);
        return;
      }

      cleanupEffects();
      activeKey = key;

      const connectEffect = (entry: AudioNode, exit: AudioNode = entry) => {
        input.connect(entry);
        exit.connect(wet);
        effectNodes.push(entry);
        if (exit !== entry) effectNodes.push(exit);
      };

      switch (kind) {
        case "biquad-peaking":
        case "biquad-lowshelf":
        case "biquad-highshelf":
        case "biquad-notch":
        case "biquad-bandpass":
        case "biquad-allpass": {
          const biquad = ctx.createBiquadFilter();
          const typeMap: Record<string, BiquadFilterType> = {
            "biquad-peaking": "peaking",
            "biquad-lowshelf": "lowshelf",
            "biquad-highshelf": "highshelf",
            "biquad-notch": "notch",
            "biquad-bandpass": "bandpass",
            "biquad-allpass": "allpass",
          };
          biquad.type = typeMap[kind];
          connectEffect(biquad);
          updateParams = (v) => {
            setSmooth(biquad.frequency, Number(v.freq ?? 1000), ctx);
            setSmooth(biquad.Q, Number(v.q ?? 1), ctx);
            setSmooth(biquad.gain, Number(v.gain ?? 0), ctx);
          };
          updateParams(values);
          break;
        }

        case "biquad-lowpass":
        case "biquad-highpass": {
          const order = Number(values.order ?? 2);
          const side = String(values.side ?? (kind === "biquad-highpass" ? "high" : "low"));
          const highPass = side === "high";
          if (order === 1) {
            const iir = createFirstOrderFilter(ctx, Number(values.freq ?? 1000), highPass);
            connectEffect(iir);
            updateParams = () => {};
          } else if (order === 4) {
            const b1 = ctx.createBiquadFilter();
            const b2 = ctx.createBiquadFilter();
            b1.type = highPass ? "highpass" : "lowpass";
            b2.type = highPass ? "highpass" : "lowpass";
            b1.Q.value = 0.5411961;
            b2.Q.value = 1.306563;
            input.connect(b1);
            b1.connect(b2);
            b2.connect(wet);
            effectNodes.push(b1, b2);
            updateParams = (v) => {
              const f = Number(v.freq ?? 1000);
              setSmooth(b1.frequency, f, ctx);
              setSmooth(b2.frequency, f, ctx);
            };
            updateParams(values);
          } else {
            const biquad = ctx.createBiquadFilter();
            biquad.type = highPass ? "highpass" : "lowpass";
            connectEffect(biquad);
            updateParams = (v) => {
              setSmooth(biquad.frequency, Number(v.freq ?? 1000), ctx);
              setSmooth(biquad.Q, Number(v.q ?? Math.SQRT1_2), ctx);
            };
            updateParams(values);
          }
          break;
        }

        case "linkwitz-riley": {
          const order = Number(values.order ?? 4);
          const side = String(values.side ?? "low");
          const type: BiquadFilterType = side === "high" ? "highpass" : "lowpass";
          const qs =
            order <= 2
              ? [0.5]
              : order >= 8
                ? [0.5411961, 1.306563, 0.5411961, 1.306563]
                : [Math.SQRT1_2, Math.SQRT1_2];
          let prev: AudioNode = input;
          const filters: BiquadFilterNode[] = [];
          for (const stageQ of qs) {
            const biquad = ctx.createBiquadFilter();
            biquad.type = type;
            biquad.Q.value = stageQ;
            prev.connect(biquad);
            prev = biquad;
            filters.push(biquad);
          }
          prev.connect(wet);
          effectNodes.push(...filters);
          updateParams = (v) => {
            const f = Number(v.freq ?? 1000);
            for (const b of filters) setSmooth(b.frequency, f, ctx);
          };
          updateParams(values);
          break;
        }

        case "graphic-eq": {
          let prev: AudioNode = input;
          const filters: BiquadFilterNode[] = [];
          for (const hz of GRAPHIC_EQ_BANDS) {
            const biquad = ctx.createBiquadFilter();
            biquad.type = "peaking";
            biquad.frequency.value = hz;
            biquad.Q.value = GRAPHIC_EQ_Q;
            prev.connect(biquad);
            prev = biquad;
            filters.push(biquad);
          }
          prev.connect(wet);
          effectNodes.push(...filters);
          updateParams = (v) => {
            GRAPHIC_EQ_BANDS.forEach((hz, idx) => {
              setSmooth(filters[idx].gain, Number(v[`g${hz}`] ?? 0), ctx);
            });
          };
          updateParams(values);
          break;
        }

        case "gain": {
          const g = ctx.createGain();
          connectEffect(g);
          updateParams = (v) => {
            setSmooth(g.gain, dbToLinear(Number(v.gain ?? 0)), ctx);
          };
          updateParams(values);
          break;
        }

        case "pan": {
          const mono = ctx.createGain();
          mono.channelCount = 1;
          mono.channelCountMode = "explicit";
          const panner = ctx.createStereoPanner();
          input.connect(mono);
          mono.connect(panner);
          panner.connect(wet);
          effectNodes.push(mono, panner);
          updateParams = (v) => {
            setSmooth(panner.pan, clamp(Number(v.pan ?? 0) / 100, -1, 1), ctx);
          };
          updateParams(values);
          break;
        }

        case "balance": {
          const split = ctx.createChannelSplitter(2);
          const gainL = ctx.createGain();
          const gainR = ctx.createGain();
          const merge = ctx.createChannelMerger(2);
          input.connect(split);
          split.connect(gainL, 0);
          split.connect(gainR, 1);
          gainL.connect(merge, 0, 0);
          gainR.connect(merge, 0, 1);
          merge.connect(wet);
          effectNodes.push(split, gainL, gainR, merge);
          updateParams = (v) => {
            const b = clamp(Number(v.balance ?? 0) / 100, -1, 1);
            setSmooth(gainL.gain, b > 0 ? 1 - b : 1, ctx);
            setSmooth(gainR.gain, b < 0 ? 1 + b : 1, ctx);
          };
          updateParams(values);
          break;
        }

        case "phase-invert": {
          const channel = String(values.channel ?? "right");
          const split = ctx.createChannelSplitter(2);
          const gainL = ctx.createGain();
          const gainR = ctx.createGain();
          const merge = ctx.createChannelMerger(2);
          input.connect(split);
          split.connect(gainL, 0);
          split.connect(gainR, 1);
          gainL.connect(merge, 0, 0);
          gainR.connect(merge, 0, 1);
          merge.connect(wet);
          effectNodes.push(split, gainL, gainR, merge);
          updateParams = (v) => {
            const inv = Boolean(v.invert ?? true);
            const sign = inv ? -1 : 1;
            setSmooth(gainL.gain, channel === "both" ? sign : 1, ctx, 0.005);
            setSmooth(gainR.gain, sign, ctx, 0.005);
          };
          updateParams(values);
          break;
        }

        case "mono-sum": {
          const split = ctx.createChannelSplitter(2);
          const sumL = ctx.createGain();
          const sumR = ctx.createGain();
          const dryPass = ctx.createGain();
          const monoOut = ctx.createGain();
          const merge = ctx.createChannelMerger(2);
          sumL.gain.value = 0.5;
          sumR.gain.value = 0.5;

          input.connect(dryPass);
          dryPass.connect(wet);

          input.connect(split);
          split.connect(sumL, 0);
          split.connect(sumR, 1);
          sumL.connect(monoOut);
          sumR.connect(monoOut);
          monoOut.connect(merge, 0, 0);
          monoOut.connect(merge, 0, 1);
          merge.connect(wet);

          effectNodes.push(split, sumL, sumR, dryPass, monoOut, merge);
          updateParams = (v) => {
            const isMono = Boolean(v.mono ?? true);
            setSmooth(dryPass.gain, isMono ? 0 : 1, ctx, 0.01);
            setSmooth(monoOut.gain, isMono ? 1 : 0, ctx, 0.01);
          };
          updateParams(values);
          break;
        }

        case "stereo-width":
        case "mid-side": {
          const split = ctx.createChannelSplitter(2);
          const merge = ctx.createChannelMerger(2);
          const lToMid = ctx.createGain();
          const rToMid = ctx.createGain();
          const lToSide = ctx.createGain();
          const rToSide = ctx.createGain();
          lToMid.gain.value = 0.5;
          rToMid.gain.value = 0.5;
          lToSide.gain.value = 0.5;
          rToSide.gain.value = -0.5;

          const midBus = ctx.createGain();
          const sideBus = ctx.createGain();
          const sideNeg = ctx.createGain();
          sideNeg.gain.value = -1;

          input.connect(split);
          split.connect(lToMid, 0);
          split.connect(rToMid, 1);
          split.connect(lToSide, 0);
          split.connect(rToSide, 1);

          lToMid.connect(midBus);
          rToMid.connect(midBus);
          lToSide.connect(sideBus);
          rToSide.connect(sideBus);

          midBus.connect(merge, 0, 0);
          midBus.connect(merge, 0, 1);
          sideBus.connect(merge, 0, 0);
          sideBus.connect(sideNeg);
          sideNeg.connect(merge, 0, 1);
          merge.connect(wet);

          effectNodes.push(split, merge, lToMid, rToMid, lToSide, rToSide, midBus, sideBus, sideNeg);
          updateParams = (v) => {
            if (kind === "stereo-width") {
              const w = clamp(Number(v.width ?? 100) / 100, 0, 2);
              setSmooth(midBus.gain, 1, ctx);
              setSmooth(sideBus.gain, w, ctx);
            } else {
              setSmooth(midBus.gain, dbToLinear(Number(v.midGain ?? 0)), ctx);
              setSmooth(sideBus.gain, dbToLinear(Number(v.sideGain ?? 0)), ctx);
            }
          };
          updateParams(values);
          break;
        }

        case "delay":
        case "slapback": {
          const delay = ctx.createDelay(1.5);
          const feedback = ctx.createGain();
          const wetGain = ctx.createGain();
          const dryGain = ctx.createGain();
          input.connect(delay);
          if (kind === "delay") {
            delay.connect(feedback);
            feedback.connect(delay);
          }
          delay.connect(wetGain);
          wetGain.connect(wet);
          input.connect(dryGain);
          dryGain.connect(wet);
          effectNodes.push(delay, feedback, wetGain, dryGain);
          updateParams = (v) => {
            setSmooth(delay.delayTime, clamp(Number(v.time ?? 250) / 1000, 0.005, 1.45), ctx, 0.02);
            setSmooth(
              feedback.gain,
              kind === "slapback" ? 0 : clamp(Number(v.feedback ?? 35) / 100, 0, 0.9),
              ctx,
            );
            const m = clamp(Number(v.mix ?? 35) / 100, 0, 1);
            setSmooth(wetGain.gain, m, ctx);
            setSmooth(dryGain.gain, 1 - m * 0.5, ctx);
          };
          updateParams(values);
          break;
        }

        case "ping-pong": {
          const monoIn = ctx.createGain();
          monoIn.channelCount = 1;
          monoIn.channelCountMode = "explicit";
          const delayL = ctx.createDelay(1.5);
          const delayR = ctx.createDelay(1.5);
          const fbLToR = ctx.createGain();
          const fbRToL = ctx.createGain();
          const merge = ctx.createChannelMerger(2);
          const wetGain = ctx.createGain();
          const dryGain = ctx.createGain();

          input.connect(dryGain);
          dryGain.connect(wet);

          input.connect(monoIn);
          monoIn.connect(delayL);
          delayL.connect(merge, 0, 0);
          delayL.connect(fbLToR);
          fbLToR.connect(delayR);
          delayR.connect(merge, 0, 1);
          delayR.connect(fbRToL);
          fbRToL.connect(delayL);
          merge.connect(wetGain);
          wetGain.connect(wet);

          effectNodes.push(monoIn, delayL, delayR, fbLToR, fbRToL, merge, wetGain, dryGain);
          updateParams = (v) => {
            const t = clamp(Number(v.time ?? 280) / 1000, 0.02, 1.45);
            const fb = clamp(Number(v.feedback ?? 45) / 100, 0, 0.88);
            const m = clamp(Number(v.mix ?? 40) / 100, 0, 1);
            setSmooth(delayL.delayTime, t, ctx, 0.02);
            setSmooth(delayR.delayTime, t, ctx, 0.02);
            setSmooth(fbLToR.gain, Math.max(0.35, fb), ctx);
            setSmooth(fbRToL.gain, fb, ctx);
            setSmooth(wetGain.gain, m, ctx);
            setSmooth(dryGain.gain, 1 - m * 0.45, ctx);
          };
          updateParams(values);
          break;
        }

        case "reverb":
        case "convolution":
        case "dry-wet": {
          const preDelayNode = ctx.createDelay(0.5);
          const convolver = ctx.createConvolver();
          const preset =
            kind === "convolution"
              ? (String(values.ir ?? "hall") as "small-room" | "plate" | "hall" | "telephone")
              : kind === "dry-wet"
                ? "hall"
                : "reverb";
          convolver.buffer = createSyntheticIR(ctx, Number(values.decay ?? 2.2), preset);

          const wetGain = ctx.createGain();
          const dryGain = ctx.createGain();
          input.connect(dryGain);
          dryGain.connect(wet);
          input.connect(preDelayNode);
          preDelayNode.connect(convolver);
          convolver.connect(wetGain);
          wetGain.connect(wet);
          effectNodes.push(preDelayNode, convolver, wetGain, dryGain);

          updateParams = (v) => {
            const pd = clamp(Number(v.preDelay ?? 0) / 1000, 0, 0.45);
            const m = clamp(Number(v.mix ?? 40) / 100, 0, 1);
            setSmooth(preDelayNode.delayTime, pd, ctx, 0.02);
            setSmooth(wetGain.gain, m, ctx);
            setSmooth(dryGain.gain, 1 - m, ctx);
          };
          updateParams(values);
          break;
        }

        case "compressor": {
          const comp = ctx.createDynamicsCompressor();
          const makeup = ctx.createGain();
          input.connect(comp);
          comp.connect(makeup);
          makeup.connect(wet);
          effectNodes.push(comp, makeup);
          readGainReduction = () => comp.reduction;
          updateParams = (v) => {
            setSmooth(comp.threshold, Number(v.threshold ?? -20), ctx);
            setSmooth(comp.ratio, Number(v.ratio ?? 4), ctx);
            setSmooth(comp.knee, Number(v.knee ?? 12), ctx);
            setSmooth(comp.attack, clamp(Number(v.attack ?? 10) / 1000, 0, 1), ctx);
            setSmooth(comp.release, clamp(Number(v.release ?? 100) / 1000, 0.01, 1), ctx);
            setSmooth(makeup.gain, dbToLinear(Number(v.makeup ?? 0)), ctx);
          };
          updateParams(values);
          break;
        }

        case "limiter": {
          const drive = ctx.createGain();
          const comp = ctx.createDynamicsCompressor();
          comp.ratio.value = 20;
          comp.knee.value = 0;
          comp.attack.value = 0.001;
          input.connect(drive);
          drive.connect(comp);
          comp.connect(wet);
          effectNodes.push(drive, comp);
          readGainReduction = () => comp.reduction;
          updateParams = (v) => {
            setSmooth(drive.gain, dbToLinear(Number(v.drive ?? 6)), ctx);
            setSmooth(comp.threshold, Number(v.ceiling ?? -8), ctx);
            setSmooth(comp.release, clamp(Number(v.release ?? 60) / 1000, 0.01, 1), ctx);
          };
          updateParams(values);
          break;
        }

        case "parallel-compression": {
          const dryBus = ctx.createGain();
          const comp = ctx.createDynamicsCompressor();
          comp.attack.value = 0.003;
          comp.release.value = 0.09;
          comp.knee.value = 6;
          const wetMakeup = ctx.createGain();
          wetMakeup.gain.value = dbToLinear(6);
          const wetBus = ctx.createGain();

          input.connect(dryBus);
          dryBus.connect(wet);
          input.connect(comp);
          comp.connect(wetMakeup);
          wetMakeup.connect(wetBus);
          wetBus.connect(wet);
          effectNodes.push(dryBus, comp, wetMakeup, wetBus);
          readGainReduction = () => comp.reduction;
          updateParams = (v) => {
            const m = clamp(Number(v.mix ?? 45) / 100, 0, 1);
            setSmooth(comp.threshold, Number(v.threshold ?? -32), ctx);
            setSmooth(comp.ratio, Number(v.ratio ?? 12), ctx);
            setSmooth(dryBus.gain, 1 - m * 0.45, ctx);
            setSmooth(wetBus.gain, m, ctx);
          };
          updateParams(values);
          break;
        }

        case "multiband-dynamics": {
          // 3-band Linkwitz-Riley-style split (<250 Hz, 250-3000 Hz, >3000 Hz)
          const lpLow1 = ctx.createBiquadFilter();
          const lpLow2 = ctx.createBiquadFilter();
          lpLow1.type = lpLow2.type = "lowpass";
          lpLow1.frequency.value = lpLow2.frequency.value = 250;
          lpLow1.Q.value = lpLow2.Q.value = Math.SQRT1_2;

          const hpMid1 = ctx.createBiquadFilter();
          const hpMid2 = ctx.createBiquadFilter();
          hpMid1.type = hpMid2.type = "highpass";
          hpMid1.frequency.value = hpMid2.frequency.value = 250;
          hpMid1.Q.value = hpMid2.Q.value = Math.SQRT1_2;
          const lpMid1 = ctx.createBiquadFilter();
          const lpMid2 = ctx.createBiquadFilter();
          lpMid1.type = lpMid2.type = "lowpass";
          lpMid1.frequency.value = lpMid2.frequency.value = 3000;
          lpMid1.Q.value = lpMid2.Q.value = Math.SQRT1_2;

          const hpHigh1 = ctx.createBiquadFilter();
          const hpHigh2 = ctx.createBiquadFilter();
          hpHigh1.type = hpHigh2.type = "highpass";
          hpHigh1.frequency.value = hpHigh2.frequency.value = 3000;
          hpHigh1.Q.value = hpHigh2.Q.value = Math.SQRT1_2;

          const lowComp = ctx.createDynamicsCompressor();
          const midComp = ctx.createDynamicsCompressor();
          const highComp = ctx.createDynamicsCompressor();
          lowComp.attack.value = 0.015;
          midComp.attack.value = 0.008;
          highComp.attack.value = 0.003;

          input.connect(lpLow1);
          lpLow1.connect(lpLow2);
          lpLow2.connect(lowComp);
          lowComp.connect(wet);

          input.connect(hpMid1);
          hpMid1.connect(hpMid2);
          hpMid2.connect(lpMid1);
          lpMid1.connect(lpMid2);
          lpMid2.connect(midComp);
          midComp.connect(wet);

          input.connect(hpHigh1);
          hpHigh1.connect(hpHigh2);
          hpHigh2.connect(highComp);
          highComp.connect(wet);

          effectNodes.push(
            lpLow1, lpLow2, hpMid1, hpMid2, lpMid1, lpMid2, hpHigh1, hpHigh2, lowComp, midComp, highComp,
          );
          readGainReduction = () => Math.min(lowComp.reduction, midComp.reduction, highComp.reduction);
          readMultibandGr = () => [lowComp.reduction, midComp.reduction, highComp.reduction];
          updateParams = (v) => {
            const ratio = clamp(Number(v.ratio ?? 6), 1, 20);
            setSmooth(lowComp.threshold, Number(v.lowThresh ?? -24), ctx);
            setSmooth(midComp.threshold, Number(v.midThresh ?? -20), ctx);
            setSmooth(highComp.threshold, Number(v.highThresh ?? -24), ctx);
            setSmooth(lowComp.ratio, ratio, ctx);
            setSmooth(midComp.ratio, ratio, ctx);
            setSmooth(highComp.ratio, ratio, ctx);
          };
          updateParams(values);
          break;
        }

        case "upward-compression": {
          // Lifts quiet signals below threshold (above -55 dB noise floor) while leaving peaks untouched
          const detector = ctx.createAnalyser();
          detector.fftSize = 1024;
          const detBuf = new Float32Array(detector.fftSize);
          const liftGain = ctx.createGain();
          const limiter = ctx.createDynamicsCompressor();
          limiter.threshold.value = -1;
          limiter.ratio.value = 20;
          limiter.knee.value = 0;
          input.connect(detector);
          input.connect(liftGain);
          liftGain.connect(limiter);
          limiter.connect(wet);
          effectNodes.push(detector, liftGain, limiter);

          let thresholdDb = Number(values.threshold ?? -24);
          let amountDb = Number(values.amount ?? 10);
          let attackSec = Number(values.attack ?? 20) / 1000;
          let releaseSec = Number(values.release ?? 180) / 1000;
          let currentLiftDb = 0;

          readGainReduction = () => currentLiftDb; // positive lift in dB
          updateParams = (v) => {
            thresholdDb = Number(v.threshold ?? -24);
            amountDb = clamp(Number(v.amount ?? 10), 0, 24);
            attackSec = clamp(Number(v.attack ?? 20) / 1000, 0.002, 0.5);
            releaseSec = clamp(Number(v.release ?? 180) / 1000, 0.02, 2.0);
          };
          updateParams(values);

          const timer = setInterval(() => {
            if (ctx.state !== "running") return;
            detector.getFloatTimeDomainData(detBuf);
            let sumSq = 0;
            for (let i = 0; i < detBuf.length; i++) sumSq += detBuf[i] * detBuf[i];
            const rmsDb = linearToDb(Math.sqrt(sumSq / detBuf.length));

            let targetLiftDb = 0;
            if (rmsDb < thresholdDb && rmsDb > -58) {
              const under = thresholdDb - rmsDb;
              targetLiftDb = Math.min(amountDb, under * 0.65);
            }
            const rising = targetLiftDb > currentLiftDb;
            const tau = rising ? attackSec / 2.5 : releaseSec / 2.5;
            currentLiftDb += (targetLiftDb - currentLiftDb) * clamp(0.014 / Math.max(0.003, tau), 0.05, 1);
            setSmooth(liftGain.gain, dbToLinear(currentLiftDb), ctx, Math.max(0.005, tau));
          }, 14);
          cleanupFns.push(() => clearInterval(timer));
          break;
        }

        case "gate":
        case "expander": {
          const detector = ctx.createAnalyser();
          detector.fftSize = 1024;
          const detBuf = new Float32Array(detector.fftSize);
          const gateGain = ctx.createGain();
          input.connect(detector);
          input.connect(gateGain);
          gateGain.connect(wet);
          effectNodes.push(detector, gateGain);

          let thresholdDb = Number(values.threshold ?? -24);
          let ratio = Number(values.ratio ?? 3);
          let rangeDb = Number(values.range ?? -48);
          let attackSec = Number(values.attack ?? 5) / 1000;
          let releaseSec = Number(values.release ?? 150) / 1000;
          let currentGrDb = 0;

          readGainReduction = () => currentGrDb;
          updateParams = (v) => {
            thresholdDb = Number(v.threshold ?? -24);
            ratio = Number(v.ratio ?? 3);
            rangeDb = Number(v.range ?? -48);
            attackSec = clamp(Number(v.attack ?? 5) / 1000, 0.001, 0.5);
            releaseSec = clamp(Number(v.release ?? 150) / 1000, 0.01, 2.0);
          };
          updateParams(values);

          const timer = setInterval(() => {
            if (ctx.state !== "running") return;
            detector.getFloatTimeDomainData(detBuf);
            let sumSq = 0;
            for (let i = 0; i < detBuf.length; i++) sumSq += detBuf[i] * detBuf[i];
            const rmsDb = linearToDb(Math.sqrt(sumSq / detBuf.length));

            let targetGrDb = 0;
            if (rmsDb < thresholdDb) {
              if (kind === "gate") {
                targetGrDb = rangeDb;
              } else {
                const under = thresholdDb - rmsDb;
                targetGrDb = Math.max(-60, -(ratio - 1) * under);
              }
            }
            const opening = targetGrDb > currentGrDb;
            const tau = opening ? attackSec / 3 : releaseSec / 3;
            currentGrDb += (targetGrDb - currentGrDb) * clamp(0.012 / Math.max(0.002, tau), 0.05, 1);
            setSmooth(gateGain.gain, dbToLinear(currentGrDb), ctx, Math.max(0.004, tau));
          }, 12);
          cleanupFns.push(() => clearInterval(timer));
          break;
        }

        case "ducking":
        case "sidechain": {
          const duckGain = ctx.createGain();
          input.connect(duckGain);
          duckGain.connect(wet);
          effectNodes.push(duckGain);

          let depthDb = Number(values.depth ?? 12);
          let periodSec =
            kind === "sidechain"
              ? 60 / clamp(Number(values.tempo ?? 120), 40, 220)
              : 1 / clamp(Number(values.rate ?? 0.6), 0.15, 3);
          let attackSec = Number(values.attack ?? 15) / 1000;
          let releaseSec = Number(values.release ?? 300) / 1000;
          let currentGrDb = 0;
          const startTime = ctx.currentTime;

          readGainReduction = () => currentGrDb;
          updateParams = (v) => {
            depthDb = clamp(Number(v.depth ?? 12), 0, 30);
            periodSec =
              kind === "sidechain"
                ? 60 / clamp(Number(v.tempo ?? 120), 40, 220)
                : 1 / clamp(Number(v.rate ?? 0.6), 0.15, 3);
            attackSec = clamp(Number(v.attack ?? 15) / 1000, 0.001, 0.5);
            releaseSec = clamp(Number(v.release ?? 300) / 1000, 0.02, 2.0);
          };
          updateParams(values);

          const timer = setInterval(() => {
            if (ctx.state !== "running") return;
            const elapsed = ctx.currentTime - startTime;
            const phase = (elapsed % periodSec) / periodSec;
            const keyOn = kind === "sidechain" ? phase < 0.18 : phase < 0.48;
            const targetGrDb = keyOn ? -depthDb : 0;
            const tau = keyOn ? Math.max(0.003, attackSec / 2.5) : Math.max(0.015, releaseSec / 2.5);
            currentGrDb += (targetGrDb - currentGrDb) * clamp(0.015 / tau, 0.04, 1);
            setSmooth(duckGain.gain, dbToLinear(currentGrDb), ctx, tau);
          }, 15);
          cleanupFns.push(() => clearInterval(timer));
          break;
        }

        case "tremolo": {
          const g = ctx.createGain();
          const lfo = ctx.createOscillator();
          const depth = ctx.createGain();
          lfo.type = "sine";
          lfo.connect(depth);
          depth.connect(g.gain);
          lfo.start();
          connectEffect(g);
          effectNodes.push(lfo, depth);
          cleanupFns.push(() => lfo.stop());
          updateParams = (v) => {
            const d = clamp(Number(v.depth ?? 75) / 100, 0, 1) * 0.5;
            setSmooth(lfo.frequency, clamp(Number(v.rate ?? 5), 0.1, 25), ctx);
            setSmooth(depth.gain, d, ctx);
            setSmooth(g.gain, 1 - d, ctx);
          };
          updateParams(values);
          break;
        }

        case "vibrato": {
          const delay = ctx.createDelay(0.1);
          delay.delayTime.value = 0.015;
          const lfo = ctx.createOscillator();
          const lfoGain = ctx.createGain();
          lfo.type = "sine";
          lfo.connect(lfoGain);
          lfoGain.connect(delay.delayTime);
          lfo.start();
          connectEffect(delay);
          effectNodes.push(lfo, lfoGain);
          cleanupFns.push(() => lfo.stop());
          updateParams = (v) => {
            const rate = clamp(Number(v.rate ?? 5.5), 0.1, 15);
            const depthPct = clamp(Number(v.depth ?? 55) / 100, 0, 1);
            setSmooth(lfo.frequency, rate, ctx);
            setSmooth(lfoGain.gain, depthPct * 0.0045, ctx);
          };
          updateParams(values);
          break;
        }

        case "chorus": {
          const dryGain = ctx.createGain();
          const wetGain = ctx.createGain();
          const delayL = ctx.createDelay(0.1);
          const delayR = ctx.createDelay(0.1);
          delayL.delayTime.value = 0.02;
          delayR.delayTime.value = 0.026;

          const lfoL = ctx.createOscillator();
          const lfoR = ctx.createOscillator();
          const depthL = ctx.createGain();
          const depthR = ctx.createGain();
          const merge = ctx.createChannelMerger(2);

          lfoL.connect(depthL);
          depthL.connect(delayL.delayTime);
          lfoR.connect(depthR);
          depthR.connect(delayR.delayTime);
          lfoL.start();
          lfoR.start();

          input.connect(dryGain);
          dryGain.connect(wet);
          input.connect(delayL);
          input.connect(delayR);
          delayL.connect(merge, 0, 0);
          delayR.connect(merge, 0, 1);
          merge.connect(wetGain);
          wetGain.connect(wet);

          effectNodes.push(dryGain, wetGain, delayL, delayR, lfoL, lfoR, depthL, depthR, merge);
          cleanupFns.push(() => {
            lfoL.stop();
            lfoR.stop();
          });
          updateParams = (v) => {
            const rate = clamp(Number(v.rate ?? 1.2), 0.1, 8);
            const depthPct = clamp(Number(v.depth ?? 55) / 100, 0, 1);
            const mix = clamp(Number(v.mix ?? 50) / 100, 0, 1);
            setSmooth(lfoL.frequency, rate, ctx);
            setSmooth(lfoR.frequency, rate * 1.13, ctx);
            setSmooth(depthL.gain, depthPct * 0.0055, ctx);
            setSmooth(depthR.gain, depthPct * 0.0055, ctx);
            setSmooth(dryGain.gain, 1 - mix * 0.4, ctx);
            setSmooth(wetGain.gain, mix, ctx);
          };
          updateParams(values);
          break;
        }

        case "flanger": {
          const dryGain = ctx.createGain();
          const wetGain = ctx.createGain();
          const delay = ctx.createDelay(0.05);
          delay.delayTime.value = 0.0035;
          const feedback = ctx.createGain();
          const lfo = ctx.createOscillator();
          const depth = ctx.createGain();

          dryGain.gain.value = 0.7;
          wetGain.gain.value = 0.7;

          lfo.connect(depth);
          depth.connect(delay.delayTime);
          lfo.start();

          input.connect(dryGain);
          dryGain.connect(wet);
          input.connect(delay);
          delay.connect(feedback);
          feedback.connect(delay);
          delay.connect(wetGain);
          wetGain.connect(wet);

          effectNodes.push(dryGain, wetGain, delay, feedback, lfo, depth);
          cleanupFns.push(() => lfo.stop());
          updateParams = (v) => {
            const rate = clamp(Number(v.rate ?? 0.4), 0.05, 6);
            const depthPct = clamp(Number(v.depth ?? 65) / 100, 0, 1);
            const fb = clamp(Number(v.feedback ?? 55) / 100, 0, 0.85);
            setSmooth(lfo.frequency, rate, ctx);
            setSmooth(depth.gain, depthPct * 0.0028, ctx);
            setSmooth(feedback.gain, fb, ctx);
          };
          updateParams(values);
          break;
        }

        case "phaser": {
          const dryGain = ctx.createGain();
          const wetGain = ctx.createGain();
          const feedback = ctx.createGain();
          dryGain.gain.value = 0.65;
          wetGain.gain.value = 0.65;

          const stages: BiquadFilterNode[] = [];
          const baseFreqs = [350, 700, 1400, 2800];
          let prev: AudioNode = input;
          for (const base of baseFreqs) {
            const ap = ctx.createBiquadFilter();
            ap.type = "allpass";
            ap.frequency.value = base;
            ap.Q.value = 1.2;
            prev.connect(ap);
            prev = ap;
            stages.push(ap);
          }

          const lfo = ctx.createOscillator();
          const lfoGains: GainNode[] = [];
          for (let i = 0; i < stages.length; i++) {
            const lg = ctx.createGain();
            lfo.connect(lg);
            lg.connect(stages[i].frequency);
            lfoGains.push(lg);
          }
          lfo.start();

          input.connect(dryGain);
          dryGain.connect(wet);
          prev.connect(wetGain);
          wetGain.connect(wet);
          prev.connect(feedback);
          feedback.connect(stages[0]);

          effectNodes.push(dryGain, wetGain, feedback, lfo, ...stages, ...lfoGains);
          cleanupFns.push(() => lfo.stop());
          updateParams = (v) => {
            const rate = clamp(Number(v.rate ?? 0.6), 0.05, 8);
            const depthPct = clamp(Number(v.depth ?? 75) / 100, 0, 1);
            const fb = clamp(Number(v.feedback ?? 40) / 100, 0, 0.8);
            setSmooth(lfo.frequency, rate, ctx);
            setSmooth(feedback.gain, fb, ctx);
            stages.forEach((_, idx) => {
              setSmooth(lfoGains[idx].gain, baseFreqs[idx] * 0.72 * depthPct, ctx);
            });
          };
          updateParams(values);
          break;
        }

        case "sample-rate": {
          // Optional 4th-order Nyquist anti-alias lowpass + zero-order-hold decimator
          const lp1 = ctx.createBiquadFilter();
          const lp2 = ctx.createBiquadFilter();
          lp1.type = lp2.type = "lowpass";
          lp1.Q.value = 0.5411961;
          lp2.Q.value = 1.306563;

          if (workletAvailable) {
            const dsp = new AudioWorkletNode(ctx, "lexicon-dsp");
            dsp.parameters.get("mode")!.value = 0;
            input.connect(lp1);
            lp1.connect(lp2);
            lp2.connect(dsp);
            dsp.connect(wet);
            effectNodes.push(lp1, lp2, dsp);
            updateParams = (v) => {
              const targetRate = clamp(Number(v.rate ?? 8000), 1000, 48000);
              const antiAlias = Boolean(v.antiAlias ?? true);
              const nyq = antiAlias ? clamp(targetRate * 0.45, 400, 20000) : 20000;
              setSmooth(lp1.frequency, nyq, ctx);
              setSmooth(lp2.frequency, nyq, ctx);
              setSmooth(dsp.parameters.get("targetRate")!, targetRate, ctx, 0.01);
            };
          } else {
            input.connect(lp1);
            lp1.connect(lp2);
            lp2.connect(wet);
            effectNodes.push(lp1, lp2);
            updateParams = (v) => {
              const targetRate = clamp(Number(v.rate ?? 8000), 1000, 48000);
              const nyq = clamp(targetRate * 0.45, 400, 20000);
              setSmooth(lp1.frequency, nyq, ctx);
              setSmooth(lp2.frequency, nyq, ctx);
            };
          }
          updateParams(values);
          break;
        }

        case "bit-depth":
        case "dither": {
          if (workletAvailable) {
            const dsp = new AudioWorkletNode(ctx, "lexicon-dsp");
            dsp.parameters.get("mode")!.value = 1;
            connectEffect(dsp);
            updateParams = (v) => {
              setSmooth(dsp.parameters.get("bits")!, clamp(Number(v.bits ?? 6), 2, 16), ctx, 0.005);
              setSmooth(
                dsp.parameters.get("dither")!,
                kind === "dither" && Boolean(v.dither ?? true) ? 1 : 0,
                ctx,
                0.005,
              );
            };
          } else {
            const shaper = ctx.createWaveShaper();
            shaper.oversample = "none";
            connectEffect(shaper);
            updateParams = (v) => {
              shaper.curve = makeQuantizerCurve(Number(v.bits ?? 6));
            };
          }
          updateParams(values);
          break;
        }

        case "pitch-shift": {
          const preserve = Boolean(values.preserveSpeed ?? true);
          if (preserve && workletAvailable) {
            const dsp = new AudioWorkletNode(ctx, "lexicon-dsp");
            dsp.parameters.get("mode")!.value = 2;
            connectEffect(dsp);
            updateParams = (v) => {
              desiredPlaybackRate = 1;
              syncSourcePlaybackRate();
              setSmooth(dsp.parameters.get("semitones")!, clamp(Number(v.semitones ?? 5), -12, 12), ctx, 0.01);
            };
          } else {
            const pass = ctx.createGain();
            connectEffect(pass);
            updateParams = (v) => {
              const st = clamp(Number(v.semitones ?? 5), -12, 12);
              desiredPlaybackRate = Math.pow(2, st / 12);
              syncSourcePlaybackRate();
            };
          }
          updateParams(values);
          break;
        }

        case "autotune": {
          // Attenuate bed gently and layer a vocal-formant gliding melody snapped to the selected scale
          const bedDuck = ctx.createGain();
          bedDuck.gain.value = 0.25;
          input.connect(bedDuck);
          bedDuck.connect(wet);

          const osc = ctx.createOscillator();
          osc.type = "sawtooth";
          const formant1 = ctx.createBiquadFilter();
          formant1.type = "bandpass";
          formant1.frequency.value = 720;
          formant1.Q.value = 3.2;
          const formant2 = ctx.createBiquadFilter();
          formant2.type = "peaking";
          formant2.frequency.value = 1850;
          formant2.gain.value = 6;
          formant2.Q.value = 2.5;
          const synthGain = ctx.createGain();
          synthGain.gain.value = 0.36;

          osc.connect(formant1);
          formant1.connect(formant2);
          formant2.connect(synthGain);
          synthGain.connect(wet);
          osc.start();

          // Also feed raw un-quantized glide into dry while playing? Keep dry as pure sample so A/B compares cleanly.
          effectNodes.push(bedDuck, osc, formant1, formant2, synthGain);

          let scale = String(values.scale ?? "major");
          let retuneSec = Number(values.retune ?? 10) / 1000;
          const startTime = ctx.currentTime;

          updateParams = (v) => {
            scale = String(v.scale ?? "major");
            retuneSec = clamp(Number(v.retune ?? 10) / 1000, 0.001, 0.2);
          };
          updateParams(values);

          const timer = setInterval(() => {
            if (ctx.state !== "running") return;
            const active = source !== null;
            setSmooth(synthGain.gain, active ? 0.38 : 0, ctx, 0.02);
            if (!active) return;
            const t = ctx.currentTime - startTime;
            // Smoothly gliding vocal contour spanning ~1 octave (C4..C5) with vibrato drift
            const rawMidi = 60 + 5.5 + 4.8 * Math.sin(t * 1.15) + 1.4 * Math.sin(t * 2.7);
            const snapped = quantizeMidiToScale(rawMidi, scale);
            setSmooth(osc.frequency, midiToHz(snapped), ctx, Math.max(0.002, retuneSec));
          }, 20);
          cleanupFns.push(() => {
            clearInterval(timer);
            osc.stop();
          });
          break;
        }

        case "mute-solo": {
          // 3-band split (Lows <250, Mids 250-2500, Highs >2500) with real Mute / Solo switching
          const lp = ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = 250;
          lp.Q.value = Math.SQRT1_2;

          const hpMid = ctx.createBiquadFilter();
          hpMid.type = "highpass";
          hpMid.frequency.value = 250;
          hpMid.Q.value = Math.SQRT1_2;
          const lpMid = ctx.createBiquadFilter();
          lpMid.type = "lowpass";
          lpMid.frequency.value = 2500;
          lpMid.Q.value = Math.SQRT1_2;

          const hp = ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 2500;
          hp.Q.value = Math.SQRT1_2;

          const gLow = ctx.createGain();
          const gMid = ctx.createGain();
          const gHigh = ctx.createGain();

          input.connect(lp);
          lp.connect(gLow);
          gLow.connect(wet);

          input.connect(hpMid);
          hpMid.connect(lpMid);
          lpMid.connect(gMid);
          gMid.connect(wet);

          input.connect(hp);
          hp.connect(gHigh);
          gHigh.connect(wet);

          effectNodes.push(lp, hpMid, lpMid, hp, gLow, gMid, gHigh);
          updateParams = (v) => {
            const mode = String(v.mode ?? "solo-mids");
            const lowOn = mode === "normal" || mode === "solo-bass" || mode === "mute-mids" || mode === "mute-highs";
            const midOn = mode === "normal" || mode === "solo-mids" || mode === "mute-bass" || mode === "mute-highs";
            const highOn = mode === "normal" || mode === "solo-highs" || mode === "mute-bass" || mode === "mute-mids";
            setSmooth(gLow.gain, lowOn ? 1 : 0, ctx, 0.01);
            setSmooth(gMid.gain, midOn ? 1 : 0, ctx, 0.01);
            setSmooth(gHigh.gain, highOn ? 1 : 0, ctx, 0.01);
          };
          updateParams(values);
          break;
        }

        case "latency":
        case "buffering": {
          const delay = ctx.createDelay(0.5);
          const dryTap = ctx.createGain();
          const wetTap = ctx.createGain();
          input.connect(dryTap);
          dryTap.connect(wet);
          input.connect(delay);
          delay.connect(wetTap);
          wetTap.connect(wet);
          effectNodes.push(delay, dryTap, wetTap);
          updateParams = (v) => {
            if (kind === "latency") {
              const sec = clamp(Number(v.delayMs ?? 45) / 1000, 0, 0.45);
              const direct = Boolean(v.directMonitor ?? true);
              setSmooth(delay.delayTime, sec, ctx, 0.015);
              setSmooth(dryTap.gain, direct ? 0.65 : 0, ctx, 0.01);
              setSmooth(wetTap.gain, direct ? 0.65 : 1, ctx, 0.01);
            } else {
              const samples = clamp(Number(v.bufferSize ?? 512), 64, 4096);
              const rtSec = (2 * samples) / 48000;
              setSmooth(delay.delayTime, rtSec, ctx, 0.015);
              setSmooth(dryTap.gain, 0.55, ctx, 0.01);
              setSmooth(wetTap.gain, 0.65, ctx, 0.01);
            }
          };
          updateParams(values);
          break;
        }

        case "loudness-norm": {
          const normGain = ctx.createGain();
          const safety = ctx.createDynamicsCompressor();
          safety.threshold.value = -1;
          safety.ratio.value = 20;
          safety.knee.value = 0;
          safety.attack.value = 0.001;
          input.connect(normGain);
          normGain.connect(safety);
          safety.connect(wet);
          effectNodes.push(normGain, safety);
          updateParams = (v) => {
            // Nominal reference sample sits around -16 LUFS
            const target = clamp(Number(v.targetLufs ?? -14), -30, -6);
            const deltaDb = target - -16;
            setSmooth(normGain.gain, dbToLinear(deltaDb), ctx, 0.02);
          };
          updateParams(values);
          break;
        }

        case "noise-suppression": {
          // Synthesize stationary room fan/hum/hiss bed; clean it when engaged by reduction%
          const noiseBuf = createRoomNoiseBuffer(ctx);
          const noiseSrc = ctx.createBufferSource();
          noiseSrc.buffer = noiseBuf;
          noiseSrc.loop = true;
          const noiseDryGain = ctx.createGain();
          const noiseWetGain = ctx.createGain();

          // Gentle stationary cleanup on wet path (rumble HPF + hiss trim)
          const cleanHp = ctx.createBiquadFilter();
          cleanHp.type = "highpass";
          cleanHp.frequency.value = 75;
          cleanHp.Q.value = Math.SQRT1_2;

          noiseSrc.connect(noiseDryGain);
          noiseDryGain.connect(dry);
          noiseSrc.connect(noiseWetGain);
          noiseWetGain.connect(wet);
          input.connect(cleanHp);
          cleanHp.connect(wet);
          noiseSrc.start();

          effectNodes.push(noiseSrc, noiseDryGain, noiseWetGain, cleanHp);
          let roomPct = Number(values.roomNoise ?? 65) / 100;
          let redPct = Number(values.reduction ?? 80) / 100;

          const syncNoise = () => {
            const active = source !== null ? 1 : 0;
            const rawLevel = roomPct * 0.65 * active;
            setSmooth(noiseDryGain.gain, rawLevel, ctx, 0.02);
            setSmooth(noiseWetGain.gain, rawLevel * (1 - redPct * 0.96), ctx, 0.02);
          };
          const timer = setInterval(syncNoise, 50);
          cleanupFns.push(() => {
            clearInterval(timer);
            noiseSrc.stop();
          });

          updateParams = (v) => {
            roomPct = clamp(Number(v.roomNoise ?? 65) / 100, 0, 1);
            redPct = clamp(Number(v.reduction ?? 80) / 100, 0, 1);
            syncNoise();
          };
          updateParams(values);
          break;
        }

        case "monitor-vs-program": {
          // Program: clean output; Monitor: private headphone cue ping; Echo-loop: 120ms OBS feedback doubling
          const pass = ctx.createGain();
          const loopDelay = ctx.createDelay(0.4);
          loopDelay.delayTime.value = 0.12;
          const loopFb = ctx.createGain();
          const loopMix = ctx.createGain();

          const cueOsc = ctx.createOscillator();
          cueOsc.type = "sine";
          cueOsc.frequency.value = 880;
          const cueEnv = ctx.createGain();
          cueEnv.gain.value = 0;
          cueOsc.connect(cueEnv);
          cueEnv.connect(wet);
          cueOsc.start();

          input.connect(pass);
          pass.connect(wet);
          input.connect(loopDelay);
          loopDelay.connect(loopFb);
          loopFb.connect(loopDelay);
          loopDelay.connect(loopMix);
          loopMix.connect(wet);

          effectNodes.push(pass, loopDelay, loopFb, loopMix, cueOsc, cueEnv);
          let routing = String(values.routing ?? "monitor");

          const cueTimer = setInterval(() => {
            if (ctx.state !== "running" || source === null || routing !== "monitor") return;
            const now = ctx.currentTime;
            cueEnv.gain.cancelScheduledValues(now);
            cueEnv.gain.setValueAtTime(0.0001, now);
            cueEnv.gain.linearRampToValueAtTime(0.18, now + 0.01);
            cueEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
          }, 1250);

          cleanupFns.push(() => {
            clearInterval(cueTimer);
            cueOsc.stop();
          });

          updateParams = (v) => {
            routing = String(v.routing ?? "monitor");
            const isEcho = routing === "echo-loop";
            setSmooth(loopMix.gain, isEcho ? 0.65 : 0, ctx, 0.015);
            setSmooth(loopFb.gain, isEcho ? 0.25 : 0, ctx, 0.015);
          };
          updateParams(values);
          break;
        }

        case "meter":
        case "none":
        default: {
          const g = ctx.createGain();
          g.gain.value = 1;
          connectEffect(g);
          updateParams = () => {};
          break;
        }
      }
    },
    playBuffer: (buffer, loop = true) => {
      graph.stop();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      src.playbackRate.value = bypass ? 1 : desiredPlaybackRate;
      src.connect(input);
      src.start();
      source = src;
      graph.source = src;
    },
    stop: () => {
      if (source) {
        try {
          source.stop();
          source.disconnect();
        } catch {
          /* ignore */
        }
        source = null;
        graph.source = null;
      }
    },
    getTelemetry: () => {
      analyserL.getFloatTimeDomainData(timeDomainL);
      analyserR.getFloatTimeDomainData(timeDomainR);
      analyserK.getFloatTimeDomainData(timeDomainK);
      analyserMix.getByteFrequencyData(frequencyData);

      let peakL = 0;
      let peakR = 0;
      let truePeak = 0;
      let sumL2 = 0;
      let sumR2 = 0;
      let sumLR = 0;
      let sumK2 = 0;

      const n = timeDomainL.length;
      for (let i = 0; i < n; i++) {
        const l = timeDomainL[i];
        const r = timeDomainR[i];
        const k = timeDomainK[i];
        const al = Math.abs(l);
        const ar = Math.abs(r);
        if (al > peakL) peakL = al;
        if (ar > peakR) peakR = ar;
        sumL2 += l * l;
        sumR2 += r * r;
        sumLR += l * r;
        sumK2 += k * k;

        if (i >= 1 && i < n - 2) {
          const midL = Math.abs(
            -0.0625 * timeDomainL[i - 1] +
              0.5625 * l +
              0.5625 * timeDomainL[i + 1] -
              0.0625 * timeDomainL[i + 2],
          );
          const midR = Math.abs(
            -0.0625 * timeDomainR[i - 1] +
              0.5625 * r +
              0.5625 * timeDomainR[i + 1] -
              0.0625 * timeDomainR[i + 2],
          );
          const tp = Math.max(al, ar, midL, midR);
          if (tp > truePeak) truePeak = tp;
        }
      }

      const rmsL = Math.sqrt(sumL2 / n);
      const rmsR = Math.sqrt(sumR2 / n);
      const rmsAvg = Math.sqrt((sumL2 + sumR2) / (2 * n));
      const rmsK = Math.sqrt(sumK2 / n);
      const denom = Math.sqrt(sumL2 * sumR2);
      const correlation = denom > 1e-8 ? clamp(sumLR / denom, -1, 1) : 1;

      const peakLDb = linearToDb(peakL);
      const peakRDb = linearToDb(peakR);
      const rmsLDb = linearToDb(rmsL);
      const rmsRDb = linearToDb(rmsR);
      const avgRmsDb = linearToDb(rmsAvg);
      const maxPeakDb = Math.max(peakLDb, peakRDb);
      const crestDb = maxPeakDb > MIN_DB + 6 ? Math.max(0, maxPeakDb - avgRmsDb) : 0;
      const lufsMomentary = rmsK <= 1e-5 ? MIN_DB : clamp(-0.691 + 20 * Math.log10(rmsK), MIN_DB, 0);

      return {
        peakLDb,
        peakRDb,
        truePeakDb: linearToDb(truePeak),
        rmsLDb,
        rmsRDb,
        lufsMomentary,
        crestDb,
        correlation,
        gainReductionDb: readGainReduction ? readGainReduction() : 0,
        multibandGrDb: readMultibandGr ? readMultibandGr() : undefined,
        frequencyData,
        timeDomainL,
        timeDomainR,
      };
    },
  };

  graph.setBypass(false);
  return graph;
}

async function fetchAndDecode(ctx: AudioContext, url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading ${url}`);
  }
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("text/html")) {
    throw new Error(`Received HTML instead of audio at ${url}`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 64) {
    throw new Error(`Audio payload too small (${buf.byteLength} bytes)`);
  }
  return ctx.decodeAudioData(buf.slice(0));
}

export async function decodeAudioUrl(
  ctx: AudioContext,
  url: string,
  fallbackUrl?: string,
): Promise<AudioBuffer> {
  try {
    return await fetchAndDecode(ctx, url);
  } catch (primaryErr) {
    if (fallbackUrl) {
      try {
        return await fetchAndDecode(ctx, fallbackUrl);
      } catch {
        /* fall through */
      }
    }
    throw primaryErr;
  }
}
