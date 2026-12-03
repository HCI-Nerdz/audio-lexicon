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

/** Deterministic PRNG so generated impulse responses are consistent across runs. */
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
      // Band-limited resonant impulse simulating small speaker + tight box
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
    // Add crisp early reflections
    const taps = preset === "small-room" ? [0.008, 0.017, 0.029] : [0.013, 0.027, 0.047, 0.071];
    for (let k = 0; k < taps.length; k++) {
      const idx = Math.min(len - 1, Math.floor((taps[k] + ch * 0.0023) * sr));
      data[idx] += (k % 2 === 0 ? 1 : -1) * (0.35 / (k + 1));
    }
  }
  return buf;
}

function topologyKeyFor(kind: AuditionKind, values: ParamValues): string {
  switch (kind) {
    case "biquad-lowpass":
    case "biquad-highpass": {
      const order = Number(values.order ?? 2);
      const side = String(values.side ?? (kind === "biquad-highpass" ? "high" : "low"));
      if (order === 1) {
        // 1st-order IIRFilterNode has immutable coefficients; rebuild when cutoff changes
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
  let source: AudioBufferSourceNode | null = null;
  let bypass = false;
  let currentKind: AuditionKind = "none";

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
  };

  const graph: AuditionGraph = {
    ctx,
    source: null,
    input,
    output,
    wet,
    dry,
    bypass: false,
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
            updateParams = () => {
              /* 1st-order IIR is rebuilt via topologyKey when freq changes */
            };
          } else if (order === 4) {
            // True 4th-order Butterworth pole Qs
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
          // True Linkwitz-Riley biquad stage Qs:
          // LR2 = two 1st-order -> 1 biquad with Q = 0.5
          // LR4 = two 2nd-order Butterworth -> 2 biquads with Q = 1/sqrt(2)
          // LR8 = two 4th-order Butterworth -> 4 biquads with Q = 0.5412, 1.3066, 0.5412, 1.3066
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
          // Mono sum before StereoPanner so Pan moves a mono-compatible image across L-R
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
          // Stereo balance: attenuates opposite channel without crossing channels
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
          // Exact Mid/Side matrix:
          // Mid = 0.5*(L + R), Side = 0.5*(L - R)
          // L' = gM*Mid + gS*Side, R' = gM*Mid - gS*Side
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

        case "gate":
        case "expander": {
          // Real downward noise gate / downward expander using input RMS detector + GainNode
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
                // Downward expansion below threshold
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
          // Real rhythmic ducking / sidechain pumping envelope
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
            // Sidechain: short kick trigger (first 18% of beat); Ducking: speech burst (first 48% of cycle)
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
          // 100% wet modulated delay = true pitch vibrato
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
            // Scale delay modulation inversely slightly with rate for musical vibrato cents
            setSmooth(lfoGain.gain, depthPct * 0.0045, ctx);
          };
          updateParams(values);
          break;
        }

        case "chorus": {
          // Stereo dual-voice modulated delay (~20ms & 26ms) blended with dry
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
          // Ultra-short modulated delay (3.5ms base) with feedback loop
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
          // 4 cascaded all-pass biquads swept by an LFO, summed with dry + feedback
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

        // 4-point Catmull-Rom inter-sample true-peak estimate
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
        /* fall through and rethrow primary error with context */
      }
    }
    throw primaryErr;
  }
}
