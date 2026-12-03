import { GRAPHIC_EQ_BANDS, GRAPHIC_EQ_Q } from "./graphic-eq.js";

/** Exact RBJ biquad & 1st-order bilinear IIR magnitude/phase responses + dynamics transfer curves. */

export interface FreqPoint {
  hz: number;
  db: number;
  phaseDeg?: number;
}

export interface TransferPoint {
  inDb: number;
  outDb: number;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

const FS = 48000;

function logSpace(min: number, max: number, n: number): number[] {
  const out: number[] = [];
  const a = Math.log(min);
  const b = Math.log(max);
  for (let i = 0; i < n; i++) out.push(Math.exp(a + ((b - a) * i) / (n - 1)));
  return out;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function firstOrderCoeffs(fc: number, highPass: boolean): BiquadCoeffs {
  const freq = clamp(fc, 20, FS * 0.45);
  const k = Math.tan((Math.PI * freq) / FS);
  const norm = 1 / (1 + k);
  if (highPass) {
    return { b0: norm, b1: -norm, b2: 0, a0: 1, a1: (k - 1) * norm, a2: 0 };
  }
  return { b0: k * norm, b1: k * norm, b2: 0, a0: 1, a1: (k - 1) * norm, a2: 0 };
}

function biquadCoeffs(
  type: "peaking" | "lowshelf" | "highshelf" | "lowpass" | "highpass" | "notch" | "bandpass" | "allpass",
  fc: number,
  q: number,
  gainDb: number,
): BiquadCoeffs {
  const freq = clamp(fc, 20, FS * 0.45);
  const Q = clamp(q, 0.05, 100);
  const w0 = (2 * Math.PI * freq) / FS;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const A = Math.pow(10, gainDb / 40);
  const alpha = sinW0 / (2 * Q);

  switch (type) {
    case "lowpass":
      return {
        b0: (1 - cosW0) / 2,
        b1: 1 - cosW0,
        b2: (1 - cosW0) / 2,
        a0: 1 + alpha,
        a1: -2 * cosW0,
        a2: 1 - alpha,
      };
    case "highpass":
      return {
        b0: (1 + cosW0) / 2,
        b1: -(1 + cosW0),
        b2: (1 + cosW0) / 2,
        a0: 1 + alpha,
        a1: -2 * cosW0,
        a2: 1 - alpha,
      };
    case "bandpass":
      return {
        b0: alpha,
        b1: 0,
        b2: -alpha,
        a0: 1 + alpha,
        a1: -2 * cosW0,
        a2: 1 - alpha,
      };
    case "notch":
      return {
        b0: 1,
        b1: -2 * cosW0,
        b2: 1,
        a0: 1 + alpha,
        a1: -2 * cosW0,
        a2: 1 - alpha,
      };
    case "allpass":
      return {
        b0: 1 - alpha,
        b1: -2 * cosW0,
        b2: 1 + alpha,
        a0: 1 + alpha,
        a1: -2 * cosW0,
        a2: 1 - alpha,
      };
    case "peaking":
      return {
        b0: 1 + alpha * A,
        b1: -2 * cosW0,
        b2: 1 - alpha * A,
        a0: 1 + alpha / A,
        a1: -2 * cosW0,
        a2: 1 - alpha / A,
      };
    case "lowshelf": {
      const sAlpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / 1 - 1) + 2);
      const twoSqrtA = 2 * Math.sqrt(A) * sAlpha;
      return {
        b0: A * (A + 1 - (A - 1) * cosW0 + twoSqrtA),
        b1: 2 * A * (A - 1 - (A + 1) * cosW0),
        b2: A * (A + 1 - (A - 1) * cosW0 - twoSqrtA),
        a0: A + 1 + (A - 1) * cosW0 + twoSqrtA,
        a1: -2 * (A - 1 + (A + 1) * cosW0),
        a2: A + 1 + (A - 1) * cosW0 - twoSqrtA,
      };
    }
    case "highshelf": {
      const sAlpha = (sinW0 / 2) * Math.sqrt(2);
      const twoSqrtA = 2 * Math.sqrt(A) * sAlpha;
      return {
        b0: A * (A + 1 + (A - 1) * cosW0 + twoSqrtA),
        b1: -2 * A * (A - 1 + (A + 1) * cosW0),
        b2: A * (A + 1 + (A - 1) * cosW0 - twoSqrtA),
        a0: A + 1 - (A - 1) * cosW0 + twoSqrtA,
        a1: 2 * (A - 1 - (A + 1) * cosW0),
        a2: A + 1 - (A - 1) * cosW0 - twoSqrtA,
      };
    }
  }
}

function evalCascade(stages: BiquadCoeffs[], n = 160): FreqPoint[] {
  return logSpace(20, 20000, n).map((hz) => {
    const w = (2 * Math.PI * hz) / FS;
    const cos1 = Math.cos(w);
    const sin1 = Math.sin(w);
    const cos2 = Math.cos(2 * w);
    const sin2 = Math.sin(2 * w);

    let magTotal = 1;
    let phaseRad = 0;

    for (const c of stages) {
      const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
      const numIm = -c.b1 * sin1 - c.b2 * sin2;
      const denRe = c.a0 + c.a1 * cos1 + c.a2 * cos2;
      const denIm = -c.a1 * sin1 - c.a2 * sin2;

      const denMag2 = denRe * denRe + denIm * denIm || 1e-18;
      const re = (numRe * denRe + numIm * denIm) / denMag2;
      const im = (numIm * denRe - numRe * denIm) / denMag2;
      magTotal *= Math.hypot(re, im);
      phaseRad += Math.atan2(im, re);
    }

    const db = clamp(20 * Math.log10(Math.max(1e-6, magTotal)), -48, 30);
    // Wrap phase into [-180, 180]
    let phaseDeg = ((phaseRad * 180) / Math.PI) % 360;
    if (phaseDeg > 180) phaseDeg -= 360;
    if (phaseDeg < -180) phaseDeg += 360;
    return { hz, db, phaseDeg };
  });
}

export function peakingResponse(freq: number, gainDb: number, q: number, n = 160): FreqPoint[] {
  return evalCascade([biquadCoeffs("peaking", freq, q, gainDb)], n);
}

export function shelfResponse(freq: number, gainDb: number, low: boolean, n = 160): FreqPoint[] {
  return evalCascade([biquadCoeffs(low ? "lowshelf" : "highshelf", freq, Math.SQRT1_2, gainDb)], n);
}

export function passResponse(
  freq: number,
  q: number,
  highPass: boolean,
  order = 2,
  n = 160,
): FreqPoint[] {
  if (order === 1) {
    return evalCascade([firstOrderCoeffs(freq, highPass)], n);
  }
  if (order === 4) {
    const type = highPass ? "highpass" : "lowpass";
    return evalCascade(
      [biquadCoeffs(type, freq, 0.5411961, 0), biquadCoeffs(type, freq, 1.306563, 0)],
      n,
    );
  }
  return evalCascade([biquadCoeffs(highPass ? "highpass" : "lowpass", freq, q, 0)], n);
}

function graphicEqResponse(values: Record<string, number | boolean | string>, n = 160): FreqPoint[] {
  const stages: BiquadCoeffs[] = [];
  for (const band of GRAPHIC_EQ_BANDS) {
    const gain = Number(values[`g${band}`] ?? 0);
    if (Math.abs(gain) < 0.01) continue;
    stages.push(biquadCoeffs("peaking", band, GRAPHIC_EQ_Q, gain));
  }
  if (!stages.length) {
    return logSpace(20, 20000, n).map((hz) => ({ hz, db: 0, phaseDeg: 0 }));
  }
  return evalCascade(stages, n);
}

function linkwitzResponse(freq: number, order: number, highPass: boolean, n = 160): FreqPoint[] {
  const type = highPass ? "highpass" : "lowpass";
  const qs =
    order <= 2
      ? [0.5]
      : order >= 8
        ? [0.5411961, 1.306563, 0.5411961, 1.306563]
        : [Math.SQRT1_2, Math.SQRT1_2];
  return evalCascade(
    qs.map((q) => biquadCoeffs(type, freq, q, 0)),
    n,
  );
}

export function responseForAudition(
  audition: string,
  values: Record<string, number | boolean | string>,
): FreqPoint[] {
  const freq = Number(values.freq ?? 1000);
  const gain = Number(values.gain ?? 0);
  const q = Number(values.q ?? Math.SQRT1_2);
  switch (audition) {
    case "biquad-peaking": {
      const pts = peakingResponse(freq, gain, Number(values.q ?? 1));
      if (String(values.phaseMode ?? "") === "linear") {
        return pts.map((p) => ({ ...p, phaseDeg: 0 }));
      }
      return pts;
    }
    case "biquad-lowshelf":
      return shelfResponse(freq, gain, true);
    case "biquad-highshelf":
      return shelfResponse(freq, gain, false);
    case "biquad-lowpass":
    case "biquad-highpass": {
      const order = Number(values.order ?? 2);
      const side = String(values.side ?? (audition === "biquad-highpass" ? "high" : "low"));
      return passResponse(freq, q, side === "high", order);
    }
    case "biquad-notch":
      return evalCascade([biquadCoeffs("notch", freq, Number(values.q ?? 8), 0)]);
    case "biquad-bandpass":
      return evalCascade([biquadCoeffs("bandpass", freq, Number(values.q ?? 2), 0)]);
    case "biquad-allpass":
      return evalCascade([biquadCoeffs("allpass", freq, Number(values.q ?? Math.SQRT1_2), 0)]);
    case "graphic-eq":
      return graphicEqResponse(values);
    case "linkwitz-riley":
      return linkwitzResponse(freq, Number(values.order ?? 4), String(values.side ?? "low") === "high");
    default:
      return logSpace(20, 20000, 64).map((hz) => ({ hz, db: 0, phaseDeg: 0 }));
  }
}

/** Input dB (-60..0) -> Output dB transfer curve for dynamics terms. */
export function dynamicsTransferCurve(
  audition: string,
  values: Record<string, number | boolean | string>,
): TransferPoint[] {
  const pts: TransferPoint[] = [];
  for (let inDb = -60; inDb <= 0; inDb += 1) {
    let outDb = inDb;
    if (audition === "compressor" || audition === "parallel-compression") {
      const thresh = Number(values.threshold ?? -20);
      const ratio = Math.max(1, Number(values.ratio ?? 4));
      const knee = Math.max(0, Number(values.knee ?? 10));
      const makeup = Number(values.makeup ?? 0);
      let compOut = inDb;
      if (knee > 0 && Math.abs(inDb - thresh) < knee / 2) {
        const diff = inDb - thresh + knee / 2;
        compOut = inDb + ((1 / ratio - 1) * diff * diff) / (2 * knee);
      } else if (inDb > thresh) {
        compOut = thresh + (inDb - thresh) / ratio;
      }
      if (audition === "parallel-compression") {
        const mix = clamp(Number(values.mix ?? 45) / 100, 0, 1);
        const linDry = Math.pow(10, inDb / 20) * (1 - mix * 0.45);
        const linWet = Math.pow(10, (compOut + 6) / 20) * mix;
        outDb = clamp(20 * Math.log10(Math.max(1e-5, linDry + linWet)), -60, 0);
      } else {
        outDb = clamp(compOut + makeup, -60, 6);
      }
    } else if (audition === "limiter") {
      const ceiling = Number(values.ceiling ?? -8);
      const drive = Number(values.drive ?? 6);
      const driven = inDb + drive;
      outDb = driven > ceiling ? ceiling + (driven - ceiling) / 20 : driven;
      outDb = clamp(outDb, -60, 0);
    } else if (audition === "gate") {
      const thresh = Number(values.threshold ?? -22);
      const range = Number(values.range ?? -48);
      outDb = inDb < thresh ? clamp(inDb + range, -60, 0) : inDb;
    } else if (audition === "expander") {
      const thresh = Number(values.threshold ?? -24);
      const ratio = Math.max(1, Number(values.ratio ?? 3));
      if (inDb < thresh) {
        outDb = clamp(thresh - (thresh - inDb) * ratio, -60, 0);
      }
    } else if (audition === "upward-compression") {
      const thresh = Number(values.threshold ?? -24);
      const amount = clamp(Number(values.amount ?? 10), 0, 24);
      if (inDb < thresh && inDb > -58) {
        const lift = Math.min(amount, (thresh - inDb) * 0.65);
        outDb = clamp(inDb + lift, -60, 0);
      }
    }
    pts.push({ inDb, outDb });
  }
  return pts;
}
