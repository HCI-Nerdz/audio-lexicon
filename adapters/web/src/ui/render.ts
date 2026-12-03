import type { AuditionTelemetry, Lexicon, ParamValues, RelatedLink, Term, TreeNode } from "@hci-nerdz/core-ts";
import {
  dynamicsTransferCurve,
  exportBundle,
  filterTree,
  isHomeTerm,
  responseForAudition,
} from "@hci-nerdz/core-ts";
import { drawConceptViz } from "./concept-viz.js";
import versionJson from "../data/version.json";

const version = versionJson as { version: string; channel: string; name?: string };

export interface UiState {
  lex: Lexicon;
  query: string;
  selectedId: string;
  values: ParamValues;
  playing: boolean;
  bypass: boolean;
  sampleId: string;
  showSamples: boolean;
  showAbout: boolean;
  status: string;
  theme: "light" | "dark";
  themeSource: "system" | "manual";
}

function themeToggleButton(state: UiState): string {
  const dark = state.theme === "dark";
  const label = dark
    ? state.themeSource === "system"
      ? "Switch to light mode (currently dark from system)"
      : "Switch to light mode"
    : state.themeSource === "system"
      ? "Switch to dark mode (currently light from system)"
      : "Switch to dark mode";
  const icon = dark
    ? `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 4.5a1 1 0 0 1 1 1V7a1 1 0 1 1-2 0V5.5a1 1 0 0 1 1-1Zm0 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.5-2.5a1 1 0 1 1 0-2H21a1 1 0 1 1 0 2h-1.5ZM3 12a1 1 0 0 1 1-1h1.5a1 1 0 1 1 0 2H4a1 1 0 0 1-1-1Zm14.95 5.45a1 1 0 0 1 0 1.41l-1.06 1.06a1 1 0 1 1-1.41-1.41l1.06-1.06a1 1 0 0 1 1.41 0ZM7.52 6.08a1 1 0 0 1 0 1.41L6.46 8.55A1 1 0 0 1 5.05 7.14L6.1 6.08a1 1 0 0 1 1.42 0Zm9.9-1.41 1.06 1.06a1 1 0 1 1-1.41 1.41L16 6.08a1 1 0 0 1 1.41-1.41ZM6.46 15.45l1.06 1.06a1 1 0 0 1-1.41 1.41L5.05 16.86a1 1 0 1 1 1.41-1.41ZM12 17a1 1 0 0 1 1 1v1.5a1 1 0 1 1-2 0V18a1 1 0 0 1 1-1Z"/></svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.5 13.3A7.5 7.5 0 0 1 10.7 4.5a.75.75 0 0 0-.95-.95 9 9 0 1 0 10.7 10.7.75.75 0 0 0-.95-.95Z"/></svg>`;
  return `<button type="button" class="theme-toggle" data-action="theme" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${icon}</button>`;
}

let homeAtmosphereRaf = 0;
let spectrogramBuffer: ImageData | null = null;
let spectrogramTermId = "";
let peakHoldL = -96;
let peakHoldR = -96;

export function stopHomeAtmosphere() {
  if (homeAtmosphereRaf) cancelAnimationFrame(homeAtmosphereRaf);
  homeAtmosphereRaf = 0;
}

export function resetLiveMeters() {
  spectrogramBuffer = null;
  spectrogramTermId = "";
  peakHoldL = -96;
  peakHoldR = -96;
}

function paintHomeAtmosphere(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w < 2 || h < 2) return;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#0f6b5c";
  const accent2 = styles.getPropertyValue("--accent-2").trim() || "#c45c26";

  const t = performance.now() / 1000;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.58);
  ctx.lineTo(w, h * 0.58);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.lineWidth = 2.25;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  for (let x = 0; x <= w; x++) {
    const u = x / w;
    const hz = Math.exp(Math.log(20) + u * (Math.log(20000) - Math.log(20)));
    const center = 800 + Math.sin(t * 0.35) * 180;
    const gain = 7 + Math.sin(t * 0.55) * 2;
    const q = 1.2 + Math.sin(t * 0.25) * 0.35;
    const oct = Math.log2(hz / center);
    const db = gain / (1 + (oct * oct) / (0.45 / q));
    const y = h * 0.58 - (db / 24) * h * 0.42;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = accent2;
  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x <= w; x++) {
    const u = x / w;
    const y =
      h * 0.78 +
      Math.sin(u * Math.PI * 6 + t * 1.2) * 14 * Math.sin(u * Math.PI) +
      Math.sin(u * Math.PI * 14 + t * 2.1) * 5;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function startHomeAtmosphere(canvas: HTMLCanvasElement) {
  stopHomeAtmosphere();
  const loop = () => {
    paintHomeAtmosphere(canvas);
    homeAtmosphereRaf = requestAnimationFrame(loop);
  };
  loop();
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderRelatedLinks(links: RelatedLink[] | undefined): string {
  if (!links?.length) return "";
  return `<div class="section"><h2>Related projects</h2>
    <ul class="related-links">
      ${links
        .map(
          (l) => `<li>
            <a href="${escapeHtml(l.url)}" target="_blank" rel="noreferrer">${escapeHtml(l.label)}</a>
            ${l.blurb ? `<span class="meta">${escapeHtml(l.blurb)}</span>` : ""}
          </li>`,
        )
        .join("")}
    </ul>
  </div>`;
}

function renderTree(nodes: TreeNode[], selectedId: string): string {
  return nodes
    .map((n) => {
      if (n.termId) {
        const active = n.termId === selectedId ? " active" : "";
        const homeClass = n.termId === "home" ? " term-home" : "";
        return `<button type="button" class="term${homeClass}${active}" data-term="${escapeHtml(n.termId)}">${escapeHtml(n.label)}</button>`;
      }
      const kids = n.children ? renderTree(n.children, selectedId) : "";
      return `<details open><summary>${escapeHtml(n.label)}</summary>${kids}</details>`;
    })
    .join("");
}

function formatParamDisplay(
  value: number | boolean | string,
  unit: string | undefined,
  step: number | undefined,
): string {
  let text: string;
  if (typeof value === "number") {
    if (step != null && step > 0 && step < 1) {
      const places = Math.min(4, Math.max(1, Math.round(-Math.log10(step))));
      text = value.toFixed(places);
    } else {
      text = String(Math.round(value));
    }
  } else {
    text = String(value);
  }
  return unit ? `${text} ${unit}` : text;
}

function renderControls(term: Term, values: ParamValues): string {
  if (!term.parameters.length) {
    if (term.audition === "meter") {
      return `<p class="summary">Real-time meter — press <strong>Play</strong> below to inspect live audio.</p>`;
    }
    return `<p class="summary">No live parameters for this term${term.stub ? " (conceptual entry)" : ""}.</p>`;
  }
  const extraClass = term.audition === "graphic-eq" ? " controls-graphic-eq" : "";
  return `<div class="controls${extraClass}">${term.parameters
    .map((p) => {
      const v = values[p.id] ?? p.default;
      if (p.kind === "bool") {
        return `<label class="control"><span>${escapeHtml(p.label)}</span><input type="checkbox" data-param="${escapeHtml(p.id)}" ${v ? "checked" : ""} /><span class="param-value" data-param-value="${escapeHtml(p.id)}">${v ? "On" : "Off"}</span></label>`;
      }
      if (p.kind === "enum" && p.options) {
        return `<label class="control"><span>${escapeHtml(p.label)}</span><select data-param="${escapeHtml(p.id)}">${p.options
          .map(
            (o) =>
              `<option value="${escapeHtml(String(o.value))}" ${String(o.value) === String(v) ? "selected" : ""}>${escapeHtml(o.label)}</option>`,
          )
          .join("")}</select><span></span></label>`;
      }
      const num = Number(v);
      const display = formatParamDisplay(num, p.unit, p.step);
      return `<label class="control"><span>${escapeHtml(p.label)}</span><input type="range" data-param="${escapeHtml(p.id)}" min="${p.min ?? 0}" max="${p.max ?? 1}" step="${p.step ?? 0.1}" value="${num}" /><span class="param-value" data-param-value="${escapeHtml(p.id)}">${escapeHtml(display)}</span></label>`;
    })
    .join("")}</div>`;
}

function dbToNorm(db: number, minDb = -60, maxDb = 0): number {
  return Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb)));
}

function drawMeterBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  db: number,
  accent: string,
  accent2: string,
  muted: string,
  label: string,
  holdDb?: number,
) {
  ctx.fillStyle = muted;
  ctx.globalAlpha = 0.16;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;

  const frac = dbToNorm(db);
  ctx.fillStyle = db > -3 ? accent2 : accent;
  ctx.fillRect(x, y, w * frac, h);

  if (holdDb !== undefined && holdDb > -60) {
    const hx = x + w * dbToNorm(holdDb);
    ctx.fillStyle = accent2;
    ctx.fillRect(Math.min(x + w - 2, hx), y, 2, h);
  }

  ctx.fillStyle = muted;
  ctx.font = "11px IBM Plex Sans, sans-serif";
  ctx.fillText(label, x, y - 4);
  const valText = db <= -90 ? "-∞ dB" : `${db.toFixed(1)} dB`;
  ctx.fillText(valText, x + w - ctx.measureText(valText).width, y - 4);
}

export function drawViz(
  canvas: HTMLCanvasElement,
  term: Term,
  values: ParamValues,
  telemetry?: AuditionTelemetry | null,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w < 2 || h < 2) return;

  const isScrollingSpectrogram = term.id === "spectrogram" && !!telemetry;
  if (!isScrollingSpectrogram || canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const styles = getComputedStyle(document.documentElement);
  const viz = styles.getPropertyValue("--viz").trim() || "#0f6b5c";
  const accent2 = styles.getPropertyValue("--accent-2").trim() || "#c45c26";
  const muted = styles.getPropertyValue("--muted").trim() || "#4a5a52";
  const ink = styles.getPropertyValue("--ink").trim() || "#1a2420";
  const surface = styles.getPropertyValue("--surface").trim() || "#ffffff";

  if (!isScrollingSpectrogram) {
    ctx.clearRect(0, 0, w, h);
  }

  if (drawConceptViz(ctx, w, h, term, values, { viz, accent2, muted, ink, surface }, telemetry)) {
    return;
  }

  if (term.viz === "conceptual") {
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = muted;
    ctx.font = "13px IBM Plex Sans, sans-serif";
    ctx.fillText("Conceptual term — read the definition, history, and common confusions above.", 10, h / 2 - 8);
    return;
  }

  // —— Live metering & analysis ——
  if (term.audition === "meter") {
    if (term.id === "spectrum") {
      ctx.font = "10px IBM Plex Sans, sans-serif";
      const ticks = [50, 200, 1000, 5000, 16000];
      const padB = 18;
      const plotH = h - padB - 6;
      for (const hz of ticks) {
        const u = (Math.log(hz) - Math.log(20)) / (Math.log(20000) - Math.log(20));
        const x = u * w;
        ctx.strokeStyle = muted;
        ctx.globalAlpha = 0.2;
        ctx.beginPath();
        ctx.moveTo(x, 6);
        ctx.lineTo(x, plotH + 6);
        ctx.stroke();
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = muted;
        ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, Math.min(w - 22, x + 2), h - 4);
      }
      ctx.globalAlpha = 1;
      if (!telemetry) {
        ctx.fillStyle = muted;
        ctx.font = "13px IBM Plex Sans, sans-serif";
        ctx.fillText("Press Play to view live FFT spectrum (20 Hz – 20 kHz)", 10, h / 2);
        return;
      }
      const bins = telemetry.frequencyData;
      const sr = 48000;
      const barCount = Math.min(64, Math.floor(w / 6));
      for (let i = 0; i < barCount; i++) {
        const u0 = i / barCount;
        const u1 = (i + 1) / barCount;
        const f0 = 20 * Math.pow(1000, u0);
        const f1 = 20 * Math.pow(1000, u1);
        const b0 = Math.max(0, Math.floor((f0 / (sr / 2)) * bins.length));
        const b1 = Math.min(bins.length - 1, Math.max(b0, Math.ceil((f1 / (sr / 2)) * bins.length)));
        let peak = 0;
        for (let b = b0; b <= b1; b++) if (bins[b] > peak) peak = bins[b];
        const barH = (peak / 255) * plotH;
        const bx = u0 * w;
        const bw = Math.max(2, (u1 - u0) * w - 2);
        ctx.fillStyle = peak > 220 ? accent2 : viz;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(bx, plotH + 6 - barH, bw, barH);
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (term.id === "spectrogram") {
      if (!telemetry) {
        ctx.fillStyle = muted;
        ctx.font = "13px IBM Plex Sans, sans-serif";
        ctx.fillText("Press Play to watch the live scrolling spectrogram (time × frequency)", 10, h / 2);
        return;
      }
      if (spectrogramTermId !== term.id || !spectrogramBuffer || spectrogramBuffer.width !== canvas.width || spectrogramBuffer.height !== canvas.height) {
        ctx.clearRect(0, 0, w, h);
        spectrogramTermId = term.id;
      }
      // Shift existing spectrogram left by 2 CSS px
      const shiftPx = Math.max(1, Math.round(2 * dpr));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const prev = ctx.getImageData(shiftPx, 0, canvas.width - shiftPx, canvas.height);
      ctx.putImageData(prev, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const bins = telemetry.frequencyData;
      const sr = 48000;
      const rows = 48;
      const rowH = h / rows;
      for (let r = 0; r < rows; r++) {
        const u = 1 - r / rows;
        const hz = 20 * Math.pow(1000, u);
        const bin = Math.min(bins.length - 1, Math.floor((hz / (sr / 2)) * bins.length));
        const val = bins[bin] / 255;
        ctx.fillStyle = val > 0.72 ? accent2 : viz;
        ctx.globalAlpha = Math.max(0.05, val);
        ctx.fillRect(w - 2, r * rowH, 2, rowH + 0.5);
      }
      ctx.globalAlpha = 1;
      spectrogramBuffer = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return;
    }

    if (term.id === "correlation") {
      const corr = telemetry ? telemetry.correlation : 0.75;
      const pad = 24;
      const barW = w - pad * 2;
      const barY = h * 0.45;
      ctx.fillStyle = muted;
      ctx.globalAlpha = 0.2;
      ctx.fillRect(pad, barY, barW, 18);
      ctx.globalAlpha = 1;

      const midX = pad + barW / 2;
      ctx.strokeStyle = muted;
      ctx.beginPath();
      ctx.moveTo(midX, barY - 6);
      ctx.lineTo(midX, barY + 24);
      ctx.stroke();

      const posX = pad + ((corr + 1) / 2) * barW;
      ctx.fillStyle = corr < 0 ? accent2 : viz;
      ctx.fillRect(Math.min(midX, posX), barY, Math.abs(posX - midX), 18);

      ctx.fillStyle = muted;
      ctx.font = "11px IBM Plex Sans, sans-serif";
      ctx.fillText("-1 (out of phase)", pad, barY + 38);
      ctx.fillText("0 (wide)", midX - 20, barY + 38);
      ctx.fillText("+1 (mono)", pad + barW - 56, barY + 38);
      const statusTxt = telemetry
        ? `Live correlation: ${corr >= 0 ? "+" : ""}${corr.toFixed(2)}`
        : "Press Play for live stereo correlation";
      ctx.fillStyle = corr < 0 ? accent2 : viz;
      ctx.font = "600 13px IBM Plex Sans, sans-serif";
      ctx.fillText(statusTxt, pad, barY - 14);
      return;
    }

    // Level meters: peak, rms, lufs, true-peak, crest-factor
    const pad = 16;
    const barW = w - pad * 2;
    if (!telemetry) {
      ctx.fillStyle = muted;
      ctx.font = "13px IBM Plex Sans, sans-serif";
      ctx.fillText(`Press Play to view live ${term.name} meter`, pad, h / 2);
      return;
    }
    peakHoldL = Math.max(telemetry.peakLDb, peakHoldL - 0.35);
    peakHoldR = Math.max(telemetry.peakRDb, peakHoldR - 0.35);

    if (term.id === "peak") {
      drawMeterBar(ctx, pad, 34, barW, 18, telemetry.peakLDb, viz, accent2, muted, "Left Peak (dBFS)", peakHoldL);
      drawMeterBar(ctx, pad, 84, barW, 18, telemetry.peakRDb, viz, accent2, muted, "Right Peak (dBFS)", peakHoldR);
    } else if (term.id === "rms") {
      drawMeterBar(ctx, pad, 34, barW, 18, telemetry.rmsLDb, viz, accent2, muted, "Left RMS (dBFS)", telemetry.peakLDb);
      drawMeterBar(ctx, pad, 84, barW, 18, telemetry.rmsRDb, viz, accent2, muted, "Right RMS (dBFS)", telemetry.peakRDb);
    } else if (term.id === "true-peak") {
      const samplePeak = Math.max(telemetry.peakLDb, telemetry.peakRDb);
      drawMeterBar(ctx, pad, 34, barW, 18, samplePeak, viz, accent2, muted, "Sample Peak (dBFS)");
      drawMeterBar(ctx, pad, 84, barW, 18, telemetry.truePeakDb, accent2, accent2, muted, "Estimated True Peak (dBTP)");
    } else if (term.id === "lufs") {
      drawMeterBar(ctx, pad, 44, barW, 22, telemetry.lufsMomentary, viz, accent2, muted, "Momentary K-weighted Loudness (est. LUFS)");
      // Reference target markers (-24, -14)
      for (const ref of [-24, -14]) {
        const rx = pad + barW * dbToNorm(ref);
        ctx.strokeStyle = accent2;
        ctx.beginPath();
        ctx.moveTo(rx, 40);
        ctx.lineTo(rx, 72);
        ctx.stroke();
        ctx.fillStyle = muted;
        ctx.font = "10px IBM Plex Sans, sans-serif";
        ctx.fillText(`${ref} LUFS`, rx - 16, 86);
      }
    } else if (term.id === "crest-factor") {
      const maxPeak = Math.max(telemetry.peakLDb, telemetry.peakRDb);
      const avgRms = (telemetry.rmsLDb + telemetry.rmsRDb) / 2;
      drawMeterBar(ctx, pad, 30, barW, 14, maxPeak, accent2, accent2, muted, "Peak (dBFS)");
      drawMeterBar(ctx, pad, 66, barW, 14, avgRms, viz, accent2, muted, "RMS (dBFS)");
      ctx.fillStyle = viz;
      ctx.font = "600 13px IBM Plex Sans, sans-serif";
      ctx.fillText(`Crest factor (Peak − RMS): ${telemetry.crestDb.toFixed(1)} dB`, pad, 114);
    }
    return;
  }

  // —— Stereo field visualizations ——
  if (term.viz === "stereo") {
    const cx = w / 2;
    const cy = h * 0.78;
    const r = Math.min(w * 0.36, h * 0.62);

    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy - r);
    ctx.stroke();
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText("L", cx - r - 14, cy + 4);
    ctx.fillText("C", cx - 4, cy - r - 6);
    ctx.fillText("R", cx + r + 6, cy + 4);
    ctx.globalAlpha = 1;

    if (term.audition === "pan" || term.audition === "balance") {
      const pos = Number(values.pan ?? values.balance ?? 0) / 100; // -1..1
      const angle = Math.PI * (0.5 - pos * 0.5); // pi (L) .. pi/2 (C) .. 0 (R)
      const tx = cx + Math.cos(angle) * r;
      const ty = cy - Math.sin(angle) * r;
      ctx.strokeStyle = viz;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.fillStyle = accent2;
      ctx.beginPath();
      ctx.arc(tx, ty, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = muted;
      const lbl =
        pos === 0 ? "Center" : pos < 0 ? `${Math.round(-pos * 100)}% Left` : `${Math.round(pos * 100)}% Right`;
      ctx.fillText(lbl, 12, 20);
      return;
    }

    if (term.audition === "stereo-width" || term.audition === "mono-sum" || term.audition === "mid-side") {
      let widthFactor = 1;
      let midFactor = 1;
      if (term.audition === "mono-sum") {
        widthFactor = values.mono ? 0 : 1;
      } else if (term.audition === "stereo-width") {
        widthFactor = Number(values.width ?? 100) / 100;
      } else {
        midFactor = Math.pow(10, Number(values.midGain ?? 0) / 20);
        widthFactor = Math.pow(10, Number(values.sideGain ?? 0) / 20);
      }
      const spread = Math.min(Math.PI * 0.48, widthFactor * Math.PI * 0.24);
      const rad = Math.min(r, r * Math.min(1.2, Math.max(0.25, midFactor * 0.75 + widthFactor * 0.25)));
      ctx.fillStyle = viz;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rad, -Math.PI / 2 - spread, -Math.PI / 2 + spread);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = viz;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, -Math.PI / 2 - spread, -Math.PI / 2 + spread);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.fillText(
        term.audition === "mono-sum"
          ? values.mono
            ? "Mono (L + R)"
            : "Stereo pass-through"
          : term.audition === "stereo-width"
            ? `Width ${Math.round(widthFactor * 100)}%`
            : `Mid ${Number(values.midGain ?? 0).toFixed(1)} dB · Side ${Number(values.sideGain ?? 0).toFixed(1)} dB`,
        12,
        20,
      );
      return;
    }

    if (term.audition === "ping-pong") {
      const fb = Number(values.feedback ?? 45) / 100;
      const mix = Number(values.mix ?? 40) / 100;
      const time = Number(values.time ?? 280);
      for (let tap = 0; tap < 6; tap++) {
        const amp = (tap === 0 ? 1 : mix * Math.pow(Math.max(0.2, fb), tap - 1)) * 0.9;
        if (amp < 0.05) break;
        const side = tap === 0 ? 0 : tap % 2 === 1 ? -1 : 1;
        const x = cx + side * r * 0.75 * (1 - tap * 0.08);
        const y = cy - amp * r * 0.85;
        ctx.fillStyle = tap === 0 ? viz : accent2;
        ctx.globalAlpha = Math.max(0.25, amp);
        ctx.beginPath();
        ctx.arc(x, y, 5 + amp * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = muted;
      ctx.fillText(`Alternating L ↔ R echoes every ${Math.round(time)} ms`, 12, 20);
      return;
    }
  }

  // —— Spectrum conceptual fallback (multiband-dynamics) ——
  if (term.viz === "spectrum") {
    const bands = [
      { label: "Low", x0: 0, x1: 0.3, color: viz },
      { label: "Mid", x0: 0.3, x1: 0.7, color: accent2 },
      { label: "High", x0: 0.7, x1: 1, color: viz },
    ];
    for (const b of bands) {
      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(b.x0 * w + 2, 24, (b.x1 - b.x0) * w - 4, h - 42);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = muted;
      ctx.font = "12px IBM Plex Sans, sans-serif";
      ctx.fillText(`${b.label} band`, b.x0 * w + 10, 42);
    }
    ctx.globalAlpha = 1;
    return;
  }

  // —— Envelope / Dynamics / Reverb visualizations ——
  if (term.viz === "envelope") {
    if (
      term.audition === "compressor" ||
      term.audition === "limiter" ||
      term.audition === "expander" ||
      term.audition === "gate" ||
      term.audition === "parallel-compression" ||
      term.audition === "upward-compression"
    ) {
      const padL = 36;
      const padR = telemetry ? 64 : 16;
      const padT = 14;
      const padB = 22;
      const pw = Math.max(60, w - padL - padR);
      const ph = Math.max(40, h - padT - padB);
      const mapX = (db: number) => padL + ((db + 60) / 60) * pw;
      const mapY = (db: number) => padT + ph - ((db + 60) / 60) * ph;

      // Grid & 1:1 unity diagonal
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(mapX(-60), mapY(-60));
      ctx.lineTo(mapX(0), mapY(0));
      ctx.stroke();
      ctx.setLineDash([]);

      // Threshold / ceiling vertical marker
      const markerDb = Number(values.threshold ?? values.ceiling ?? -20);
      ctx.strokeStyle = accent2;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(mapX(markerDb), padT);
      ctx.lineTo(mapX(markerDb), padT + ph);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Transfer curve
      const pts = dynamicsTransferCurve(term.audition, values);
      ctx.strokeStyle = viz;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = mapX(p.inDb);
        const y = mapY(p.outDb);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = muted;
      ctx.font = "10px IBM Plex Sans, sans-serif";
      ctx.fillText("0 dB", 4, padT + 6);
      ctx.fillText("-60", 6, padT + ph);
      ctx.fillText("Input dB →", padL + pw / 2 - 24, h - 4);
      ctx.fillStyle = accent2;
      ctx.fillText(`${markerDb.toFixed(0)} dB`, Math.min(padL + pw - 36, mapX(markerDb) + 3), padT + 12);

      // Live gain-reduction (or upward lift) meter on the right when playing
      if (telemetry) {
        const gx = padL + pw + 14;
        const gw = 38;
        const isUpward = term.audition === "upward-compression";
        const gr = Math.abs(telemetry.gainReductionDb);
        const frac = Math.min(1, gr / 24);
        ctx.fillStyle = muted;
        ctx.globalAlpha = 0.16;
        ctx.fillRect(gx, padT, gw, ph);
        ctx.globalAlpha = 1;
        ctx.fillStyle = isUpward ? viz : accent2;
        if (isUpward) {
          ctx.fillRect(gx, padT + ph * (1 - frac), gw, ph * frac);
        } else {
          ctx.fillRect(gx, padT, gw, ph * frac);
        }
        ctx.fillStyle = muted;
        ctx.fillText(isUpward ? "Lift" : "GR", gx + 8, padT - 3);
        ctx.fillText(`${isUpward ? "+" : "-"}${gr.toFixed(1)}`, gx + 2, h - 4);
      }
      return;
    }

    if (term.audition === "ducking" || term.audition === "sidechain") {
      const depth = Number(values.depth ?? 12);
      const attack = Number(values.attack ?? 15) / 1000;
      const release = Number(values.release ?? 300) / 1000;
      const period =
        term.audition === "sidechain"
          ? 60 / Number(values.tempo ?? 120)
          : 1 / Number(values.rate ?? 0.6);
      const keyDuty = term.audition === "sidechain" ? 0.18 : 0.48;
      const windowSec = Math.max(1.5, period * 2.2);

      // Draw key trigger pulses (orange tint) + ducking gain curve (accent)
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(w, 22);
      ctx.stroke();
      ctx.globalAlpha = 1;

      const cycles = Math.ceil(windowSec / period);
      for (let c = 0; c < cycles; c++) {
        const x0 = ((c * period) / windowSec) * w;
        const x1 = (((c + keyDuty) * period) / windowSec) * w;
        ctx.fillStyle = accent2;
        ctx.globalAlpha = 0.14;
        ctx.fillRect(x0, 22, Math.max(2, x1 - x0), h - 38);
      }
      ctx.globalAlpha = 1;

      ctx.strokeStyle = viz;
      ctx.lineWidth = 2.25;
      ctx.beginPath();
      let curDb = 0;
      const steps = 160;
      const dt = windowSec / steps;
      for (let i = 0; i <= steps; i++) {
        const t = i * dt;
        const phase = (t % period) / period;
        const keyOn = phase < keyDuty;
        const target = keyOn ? -depth : 0;
        const tau = keyOn ? Math.max(0.004, attack / 2.5) : Math.max(0.015, release / 2.5);
        curDb += (target - curDb) * Math.min(1, dt / tau);
        const x = (i / steps) * w;
        const y = 22 + (-curDb / 24) * (h - 46);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.font = "11px IBM Plex Sans, sans-serif";
      const grTxt = telemetry ? ` · Live GR: ${telemetry.gainReductionDb.toFixed(1)} dB` : "";
      ctx.fillText(
        `${term.audition === "sidechain" ? "Kick key" : "Voice key"} (shaded) · Duck −${depth.toFixed(1)} dB${grTxt}`,
        8,
        14,
      );
      return;
    }

    if (term.audition === "reverb" || term.audition === "convolution") {
      const preDelayMs = Number(values.preDelay ?? 0);
      const ir = String(values.ir ?? "reverb");
      const decaySec =
        term.audition === "convolution"
          ? ir === "telephone"
            ? 0.25
            : ir === "small-room"
              ? 0.6
              : ir === "plate"
                ? 1.7
                : 3.2
          : Number(values.decay ?? 2.2);
      const mix = Number(values.mix ?? 40) / 100;
      const maxSec = 6.2;

      // Dry impulse at t=0
      const dryX = 18;
      ctx.strokeStyle = accent2;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(dryX, h - 22);
      ctx.lineTo(dryX, 20);
      ctx.stroke();

      // Reverb tail envelope starting after pre-delay
      const startX = dryX + (preDelayMs / 1000 / maxSec) * (w - 30);
      const tailW = (decaySec / maxSec) * (w - 30);
      ctx.fillStyle = viz;
      ctx.globalAlpha = 0.24 + mix * 0.45;
      ctx.beginPath();
      ctx.moveTo(startX, h - 22);
      for (let i = 0; i <= 80; i++) {
        const u = i / 80;
        const x = startX + u * tailW;
        const env = Math.pow(1 - u, 2.6) * (0.25 + mix * 0.75);
        const y = h - 22 - env * (h - 46);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(startX + tailW, h - 22);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = muted;
      ctx.font = "11px IBM Plex Sans, sans-serif";
      const pdTxt = preDelayMs > 0 ? `Pre-delay ${Math.round(preDelayMs)} ms · ` : "";
      ctx.fillText(`${pdTxt}Decay ${decaySec.toFixed(1)} s · Mix ${Math.round(mix * 100)}%`, 12, 14);
      return;
    }
  }

  // —— Waveform visualizations (delays, modulation, gain, dry-wet, phase-invert) ——
  if (term.viz === "waveform") {
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (term.audition === "delay" || term.audition === "slapback") {
      const timeMs = Number(values.time ?? 250);
      const fb = term.audition === "slapback" ? 0 : Number(values.feedback ?? 35) / 100;
      const mix = Number(values.mix ?? 35) / 100;
      const totalMs = Math.max(1200, timeMs * 4.5);
      const pad = 20;
      const baseY = h - 24;
      const drawTap = (ms: number, amp: number, color: string) => {
        const x = pad + (ms / totalMs) * (w - pad * 2);
        if (x > w - 8) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x, baseY - amp * (h - 48));
        ctx.stroke();
      };
      drawTap(0, 1, viz);
      if (term.audition === "slapback") {
        drawTap(timeMs, Math.max(0.15, mix), accent2);
      } else {
        for (let k = 1; k <= 8; k++) {
          const amp = mix * Math.pow(fb, k - 1);
          if (amp < 0.04) break;
          drawTap(k * timeMs, amp, accent2);
        }
      }
      ctx.fillStyle = muted;
      ctx.font = "11px IBM Plex Sans, sans-serif";
      ctx.fillText(
        term.audition === "slapback"
          ? `Dry + single echo at ${Math.round(timeMs)} ms (${Math.round(mix * 100)}% mix)`
          : `Echo taps every ${Math.round(timeMs)} ms · Feedback ${Math.round(fb * 100)}% · Mix ${Math.round(mix * 100)}%`,
        12,
        16,
      );
      return;
    }

    if (term.audition === "gain" || term.audition === "phase-invert" || term.audition === "dry-wet") {
      const gainLin = term.audition === "gain" ? Math.pow(10, Number(values.gain ?? 0) / 20) : 1;
      const invert = term.audition === "phase-invert" && Boolean(values.invert ?? true);
      const mix = Number(values.mix ?? 50) / 100;

      // Reference dry sine (dashed)
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let x = 0; x <= w; x++) {
        const u = x / w;
        const y = h / 2 - Math.sin(u * Math.PI * 6) * (h * 0.24);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // Processed wave
      ctx.strokeStyle = invert ? accent2 : viz;
      ctx.lineWidth = 2.25;
      ctx.beginPath();
      for (let x = 0; x <= w; x++) {
        const u = x / w;
        let v = Math.sin(u * Math.PI * 6);
        if (term.audition === "gain") {
          v = Math.max(-1.6, Math.min(1.6, v * gainLin));
        } else if (term.audition === "phase-invert") {
          v = invert ? -v : v;
        } else if (term.audition === "dry-wet") {
          const wetWave = Math.sin(u * Math.PI * 6 - 0.8) * 0.65 + Math.sin(u * Math.PI * 13) * 0.35;
          v = v * (1 - mix) + wetWave * mix;
        }
        const y = h / 2 - v * (h * 0.24);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.font = "11px IBM Plex Sans, sans-serif";
      const lbl =
        term.audition === "gain"
          ? `Gain ${Number(values.gain ?? 0).toFixed(1)} dB (×${gainLin.toFixed(2)})`
          : term.audition === "phase-invert"
            ? invert
              ? `Polarity inverted (×−1 on ${String(values.channel ?? "right")})`
              : "Normal polarity (×+1)"
            : `Dry ${Math.round((1 - mix) * 100)}% / Wet ${Math.round(mix * 100)}%`;
      ctx.fillText(lbl, 10, 16);
      return;
    }

    // Modulation waveforms (tremolo, vibrato, chorus, flanger, phaser)
    const rate = Number(values.rate ?? 4);
    const depth = Number(values.depth ?? 50) / 100;
    const fb = Number(values.feedback ?? 40) / 100;
    ctx.strokeStyle = viz;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x++) {
      const u = x / w;
      let yNorm = 0;
      if (term.audition === "tremolo") {
        const env = 1 - depth * 0.5 * (1 - Math.sin(u * Math.PI * 2 * Math.max(1, rate * 0.6)));
        yNorm = Math.sin(u * Math.PI * 44) * env;
      } else if (term.audition === "vibrato") {
        const mod = Math.sin(u * Math.PI * 2 * Math.max(1, rate * 0.6)) * depth * 3.5;
        yNorm = Math.sin(u * Math.PI * 26 + mod);
      } else if (term.audition === "chorus") {
        const w1 = Math.sin(u * Math.PI * 22);
        const w2 = Math.sin(u * Math.PI * 22.7 + Math.sin(u * Math.PI * 4 * rate) * depth * 1.4);
        yNorm = (w1 + w2 * (0.4 + depth * 0.6)) * 0.55;
      } else {
        // flanger / phaser comb or notch sweep curve
        const sweep = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * Math.max(0.5, rate));
        const notches = term.audition === "flanger" ? 10 : 4;
        yNorm = Math.cos((u * notches + sweep * depth * 2) * Math.PI) * (0.35 + fb * 0.55);
      }
      const py = h / 2 - yNorm * (h * 0.34);
      if (x === 0) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      `LFO ${rate.toFixed(2)} Hz · Depth ${Math.round(depth * 100)}%${values.feedback !== undefined ? ` · Feedback ${Math.round(fb * 100)}%` : ""}`,
      10,
      16,
    );
    return;
  }

  // —— Frequency response (exact RBJ biquads + optional phase curve) ——
  const padL = 34;
  const padR = 10;
  const padT = 10;
  const padB = 20;
  const pw = Math.max(60, w - padL - padR);
  const ph = Math.max(40, h - padT - padB);
  const minDb = -24;
  const maxDb = 24;
  const mapY = (db: number) => padT + ph - ((Math.max(minDb, Math.min(maxDb, db)) - minDb) / (maxDb - minDb)) * ph;

  // Grid lines (dB)
  ctx.font = "10px IBM Plex Sans, sans-serif";
  for (const db of [-12, 0, 12]) {
    const gy = mapY(db);
    ctx.strokeStyle = muted;
    ctx.globalAlpha = db === 0 ? 0.35 : 0.16;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(padL + pw, gy);
    ctx.stroke();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = muted;
    ctx.fillText(`${db > 0 ? "+" : ""}${db}`, 4, gy + 3);
  }
  // Grid lines (Hz)
  for (const hz of [50, 200, 1000, 5000, 16000]) {
    const u = (Math.log(hz) - Math.log(20)) / (Math.log(20000) - Math.log(20));
    const gx = padL + u * pw;
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.moveTo(gx, padT);
    ctx.lineTo(gx, padT + ph);
    ctx.stroke();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = muted;
    ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, Math.min(w - 22, gx - 8), h - 4);
  }
  ctx.globalAlpha = 1;

  const points = responseForAudition(term.audition, values as Record<string, number | boolean | string>);

  // Phase curve for All-pass and Linear-vs-minimum-phase
  if (term.audition === "biquad-allpass" || term.id === "linear-vs-minimum-phase") {
    ctx.strokeStyle = accent2;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    points.forEach((p, i) => {
      const x = padL + (i / (points.length - 1)) * pw;
      const deg = p.phaseDeg ?? 0;
      const y = padT + ph - ((deg + 180) / 360) * ph;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = accent2;
    ctx.fillText("Phase (−180°..+180°)", padL + pw - 108, padT + 12);
  }

  // Magnitude curve
  ctx.strokeStyle = viz;
  ctx.lineWidth = 2.25;
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = padL + (i / (points.length - 1)) * pw;
    const y = mapY(p.db);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function renderHomePage(term: Term): string {
  return `
    <p class="eyebrow">HCI Nerdz · Audio literacy</p>
    <h2 class="hero-name">${escapeHtml(term.name)}</h2>
    <p class="summary">${escapeHtml(term.summary)}</p>

    <div class="section home-cta">
      <button type="button" class="land-btn primary" data-term="peaking-eq">Start with Peaking EQ</button>
      <div class="github-cta">
        <a
          class="land-btn github-btn"
          href="https://github.com/HCI-Nerdz/audio-lexicon"
          target="_blank"
          rel="noreferrer"
          aria-label="View audio-lexicon on GitHub"
          title="GitHub"
        >
          <svg class="github-logo" viewBox="0 0 16 16" width="22" height="22" aria-hidden="true" focusable="false">
            <path
              fill="currentColor"
              d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
            />
          </svg>
        </a>
        <a
          class="github-stars"
          href="https://github.com/HCI-Nerdz/audio-lexicon"
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub star count for HCI-Nerdz/audio-lexicon"
        >
          <img
            src="https://img.shields.io/github/stars/HCI-Nerdz/audio-lexicon?style=social"
            alt="GitHub stars"
            width="100"
            height="20"
            loading="lazy"
          />
        </a>
      </div>
    </div>

    <div class="section"><h2>Why it exists</h2><p>${escapeHtml(term.plainMeaning)}</p></div>
    <div class="section"><h2>What this project is</h2><p>${escapeHtml(term.history)}</p></div>
    <div class="section"><h2>How to use it</h2><p>${escapeHtml(term.whenToUse)}</p></div>
    <div class="section"><h2>What it is not</h2><p>${escapeHtml(term.commonConfusion)}</p></div>

    ${renderRelatedLinks(term.relatedLinks)}

    <div class="section"><h2>Atmosphere</h2>
      <div class="viz-wrap home-viz"><canvas data-viz></canvas></div>
    </div>
  `;
}

function renderEffectToggle(term: Term, state: UiState): string {
  if (term.audition === "none") {
    return `<button
      type="button"
      class="fx-toggle is-conceptual"
      disabled
      aria-disabled="true"
      title="Conceptual term — plays dry audio with no effect processor"
    >
      <span class="fx-lamp" aria-hidden="true"></span>
      <span class="fx-copy">
        <span class="fx-title">Effect</span>
        <span class="fx-state">Dry only</span>
      </span>
    </button>`;
  }
  if (term.audition === "meter") {
    return `<button
      type="button"
      class="fx-toggle is-meter"
      disabled
      aria-disabled="true"
      title="Live audio analyzer — does not modify audio"
    >
      <span class="fx-lamp" aria-hidden="true"></span>
      <span class="fx-copy">
        <span class="fx-title">Analyzer</span>
        <span class="fx-state">${state.playing ? "Live" : "Ready"}</span>
      </span>
    </button>`;
  }
  return `<button
    type="button"
    class="fx-toggle ${state.bypass ? "is-off" : "is-on"}"
    data-action="bypass"
    role="switch"
    aria-checked="${state.bypass ? "false" : "true"}"
    aria-label="${state.bypass ? "Effect bypassed" : "Effect engaged"}"
    title="${state.bypass ? "Bypassed (A) — click to engage effect" : "Effect on (B) — click to bypass"}"
  >
    <span class="fx-lamp" aria-hidden="true"></span>
    <span class="fx-switch" aria-hidden="true"><span class="fx-thumb"></span></span>
    <span class="fx-copy">
      <span class="fx-title">Effect</span>
      <span class="fx-state">${state.bypass ? "Bypassed" : "Engaged"}</span>
    </span>
  </button>`;
}

function renderTermPage(
  term: Term,
  state: UiState,
  bundle: ReturnType<typeof exportBundle>,
  samples: Lexicon["samples"],
): string {
  return `
        <p class="eyebrow">${escapeHtml(term.category)}${term.stub ? '<span class="stub-flag">conceptual</span>' : ""}</p>
        <h2 class="hero-name">${escapeHtml(term.name)}</h2>
        <p class="summary">${escapeHtml(term.summary)}</p>

        <div class="section"><h2>What it means</h2><p>${escapeHtml(term.plainMeaning)}</p></div>
        <div class="section"><h2>History / original usage</h2><p>${escapeHtml(term.history)}</p></div>
        <div class="section"><h2>When to use</h2><p>${escapeHtml(term.whenToUse)}</p></div>
        <div class="section"><h2>Common confusion</h2><p>${escapeHtml(term.commonConfusion)}</p></div>

        <div class="section"><h2>Visualization</h2>
          <div class="viz-wrap"><canvas data-viz></canvas></div>
        </div>

        <div class="section"><h2>Controls</h2>${renderControls(term, state.values)}</div>

        <div class="transport">
          <button type="button" class="primary" data-action="play">${state.playing ? "Stop" : "Play"}</button>
          ${renderEffectToggle(term, state)}
          <label>Sample
            <select data-action="sample">
              ${samples
                .filter((s) => s.path)
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s.id)}" ${s.id === state.sampleId ? "selected" : ""}>${escapeHtml(s.title)}</option>`,
                )
                .join("")}
            </select>
          </label>
          <button type="button" data-action="toggle-samples">Download samples</button>
          <button type="button" data-action="about">About</button>
        </div>
        <p class="meta" data-status style="color:var(--muted);font-size:0.85rem">${escapeHtml(state.status)}</p>

        ${
          state.showSamples
            ? `<div class="panel"><h2 class="section" style="margin:0">Royalty-free samples</h2>
            <p class="summary">Curated CC0 / public-domain music ships for realistic A/B (pop-like, dubstep bass, reggae/dnb vocal, classical). Commercial hits cannot be bundled — license is shown on every track.</p>
            <ul class="sample-list">
              ${samples
                .map(
                  (s) => `<li>
                    <strong>${escapeHtml(s.title)}</strong>
                    <span class="meta">${escapeHtml(s.license)} · ${escapeHtml(s.source)} · ${escapeHtml(s.attribution)}</span>
                    ${s.downloadUrl ? `<a href="${escapeHtml(s.downloadUrl)}" target="_blank" rel="noreferrer">Open source</a>` : ""}
                    ${s.path ? `<button type="button" data-use-sample="${escapeHtml(s.id)}">Use for audition</button>` : ""}
                  </li>`,
                )
                .join("")}
            </ul>
            <button type="button" data-action="fetch-ia">Search Internet Archive (CC / PD)</button>
          </div>`
            : ""
        }

        ${
          state.showAbout
            ? `<div class="panel"><h2 class="section" style="margin:0">About / build</h2>
            <p>audio-lexicon ${escapeHtml(version.version)} (${escapeHtml(version.channel)})</p>
            <p>Catalog ${escapeHtml(state.lex.version)} · ${Object.keys(state.lex.terms).length} terms</p>
            <button type="button" data-action="debug-dump">Copy debug dump</button>
          </div>`
            : ""
        }

        <div class="section export"><h2>Export</h2>
          ${
            bundle.conceptualOnly
              ? `<p class="summary">Conceptual only — no EqualizerAPO / OBS map for this term.</p>`
              : `<pre>${escapeHtml(
                  [
                    bundle.equalizerApo ? `# EqualizerAPO\n${bundle.equalizerApo}` : null,
                    bundle.obs ? `# OBS-style properties\n${JSON.stringify(bundle.obs, null, 2)}` : null,
                  ]
                    .filter(Boolean)
                    .join("\n\n"),
                )}</pre>`
          }
        </div>
  `;
}

export function render(root: HTMLElement, state: UiState, telemetry?: AuditionTelemetry | null) {
  stopHomeAtmosphere();
  const term = state.lex.terms[state.selectedId];
  const tree = filterTree(state.lex.tree, state.query, state.lex.terms);
  const bundle = term ? exportBundle(term, state.values) : null;
  const samples = state.lex.samples;
  const home = isHomeTerm(term);

  root.innerHTML = `
    <aside class="sidebar">
      <div class="sidebar-head">
        <div>
          <p class="eyebrow"><a href="https://hci-nerdz.github.io/" target="_blank" rel="noreferrer">HCI Nerdz</a> · Lexicon</p>
          <h1>audio-lexicon</h1>
        </div>
        ${themeToggleButton(state)}
      </div>
      <input class="search" type="search" placeholder="Search terms…" value="${escapeHtml(state.query)}" data-action="search" />
      <div class="tree">${renderTree(tree, state.selectedId)}</div>
    </aside>
    <main class="main ${home ? "main-home" : ""}">
      ${
        term
          ? home
            ? renderHomePage(term)
            : renderTermPage(term, state, bundle!, samples)
          : `<p>Select a term.</p>`
      }
      <p class="about-line">Part of HCI Nerdz · MIT · Samples keep their own licenses.</p>
    </main>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>("[data-viz]");
  if (canvas && term) {
    if (home) startHomeAtmosphere(canvas);
    else drawViz(canvas, term, state.values, telemetry);
  }
}

/** Update viz / export / value labels without replacing the DOM (keeps range drag alive). */
export function paintLive(
  root: HTMLElement,
  state: UiState,
  paramId?: string,
  telemetry?: AuditionTelemetry | null,
) {
  const term = state.lex.terms[state.selectedId];
  if (!term || isHomeTerm(term)) return;

  if (paramId) {
    const def = term.parameters.find((p) => p.id === paramId);
    const el = root.querySelector<HTMLElement>(`[data-param-value="${CSS.escape(paramId)}"]`);
    if (el && def) {
      const v = state.values[paramId] ?? def.default;
      el.textContent = def.kind === "bool" ? (v ? "On" : "Off") : formatParamDisplay(v, def.unit, def.step);
    }
  }

  const canvas = root.querySelector<HTMLCanvasElement>("[data-viz]");
  if (canvas) drawViz(canvas, term, state.values, telemetry);

  const bundle = exportBundle(term, state.values);
  const exportSection = root.querySelector(".export");
  if (exportSection) {
    exportSection.innerHTML = `<h2>Export</h2>${
      bundle.conceptualOnly
        ? `<p class="summary">Conceptual only — no EqualizerAPO / OBS map for this term.</p>`
        : `<pre>${escapeHtml(
            [
              bundle.equalizerApo ? `# EqualizerAPO\n${bundle.equalizerApo}` : null,
              bundle.obs ? `# OBS-style properties\n${JSON.stringify(bundle.obs, null, 2)}` : null,
            ]
              .filter(Boolean)
              .join("\n\n"),
          )}</pre>`
    }`;
  }
}

/** Rebuild only the term tree so the search field keeps focus. */
export function paintTree(root: HTMLElement, state: UiState) {
  const treeEl = root.querySelector(".tree");
  if (!treeEl) return;
  const tree = filterTree(state.lex.tree, state.query, state.lex.terms);
  treeEl.innerHTML = renderTree(tree, state.selectedId);
}
