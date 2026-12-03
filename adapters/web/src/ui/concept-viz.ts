import type { AuditionTelemetry, ParamValues, Term } from "@hci-nerdz/core-ts";

export interface Palette {
  viz: string;
  accent2: string;
  muted: string;
  ink: string;
  surface: string;
}

function drawBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  sublabel: string | undefined,
  borderColor: string,
  fillColor: string,
  textColor: string,
  mutedColor: string,
  highlight = false,
) {
  ctx.save();
  ctx.fillStyle = fillColor;
  ctx.globalAlpha = highlight ? 0.95 : 0.72;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = highlight ? 2 : 1.25;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = "600 11px IBM Plex Sans, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, sublabel ? y + h * 0.37 : y + h / 2, w - 8);
  if (sublabel) {
    ctx.fillStyle = mutedColor;
    ctx.font = "10px IBM Plex Sans, sans-serif";
    ctx.fillText(sublabel, x + w / 2, y + h * 0.71, w - 8);
  }
  ctx.restore();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  dashed = false,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);

  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 6;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
  ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

const SCALE_DEGREES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11, 12],
  minor: [0, 2, 3, 5, 7, 8, 10, 12],
  pentatonic: [0, 2, 4, 7, 9, 12],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

function snapToScale(v: number, degrees: number[]): number {
  let best = degrees[0];
  let dist = Infinity;
  for (const d of degrees) {
    const diff = Math.abs(d - v);
    if (diff < dist) {
      dist = diff;
      best = d;
    }
  }
  return best;
}

/**
 * Draws custom interactive visualizations and architectural signal-flow diagrams
 * for concept terms. Returns true if handled.
 */
export function drawConceptViz(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  term: Term,
  values: ParamValues,
  pal: Palette,
  telemetry?: AuditionTelemetry | null,
): boolean {
  const { viz, accent2, muted, ink, surface } = pal;

  // —— 1. Sample rate (continuous wave vs discrete sample dots + Nyquist limit) ——
  if (term.audition === "sample-rate") {
    const rate = Number(values.rate ?? 8000);
    const antiAlias = Boolean(values.antiAlias ?? true);
    const nyquist = rate / 2;
    const midY = h * 0.56;
    const amp = h * 0.3;
    const padX = 14;
    const pw = w - padX * 2;

    // Zero baseline
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(padX + pw, midY);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const signalAt = (u: number) =>
      Math.sin(u * Math.PI * 4) * 0.65 + Math.sin(u * Math.PI * 14) * 0.35;

    // Continuous analog wave (dashed)
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const u = i / 180;
      const x = padX + u * pw;
      const y = midY - signalAt(u) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Sample count mapped logarithmically from rate (4 kHz -> 10 dots, 48 kHz -> 56 dots)
    const sampleCount = Math.round(
      10 + ((Math.log(rate) - Math.log(4000)) / (Math.log(48000) - Math.log(4000))) * 46,
    );
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= sampleCount; i++) {
      const u = i / sampleCount;
      const x = padX + u * pw;
      // With anti-alias ON, attenuate high harmonic when rate is low
      const highKeep = antiAlias ? Math.min(1, Math.max(0, (nyquist - 2500) / 5500)) : 1;
      const sig = Math.sin(u * Math.PI * 4) * 0.65 + Math.sin(u * Math.PI * 14) * 0.35 * highKeep;
      const y = midY - sig * amp;
      pts.push({ x, y });
    }

    // Reconstructed curve (smooth if anti-alias ON, jagged staircase if OFF)
    ctx.strokeStyle = antiAlias ? viz : accent2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) {
        ctx.moveTo(p.x, p.y);
      } else if (!antiAlias) {
        ctx.lineTo(p.x, pts[idx - 1].y);
        ctx.lineTo(p.x, p.y);
      } else {
        ctx.lineTo(p.x, p.y);
      }
    });
    ctx.stroke();

    // Vertical stems + sample dots
    for (const p of pts) {
      ctx.strokeStyle = antiAlias ? viz : accent2;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, midY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = antiAlias ? viz : accent2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, sampleCount > 36 ? 2.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    const rateLbl = rate >= 1000 ? `${(rate / 1000).toFixed(rate % 1000 ? 2 : 0)} kHz` : `${rate} Hz`;
    const nyqLbl = `${(nyquist / 1000).toFixed(1)} kHz`;
    ctx.fillText(
      `Sample rate: ${rateLbl} · Nyquist limit: ${nyqLbl} · ${antiAlias ? "Anti-alias ON (clean roll-off)" : "Anti-alias OFF (aliasing!)"}`,
      padX,
      16,
    );
    return true;
  }

  // —— 2. Bit depth (amplitude quantization steps + dynamic range) ——
  if (term.audition === "bit-depth") {
    const bits = Number(values.bits ?? 6);
    const levels = Math.pow(2, bits);
    const visLevels = Math.min(32, levels);
    const padX = 14;
    const padT = 26;
    const padB = 14;
    const pw = w - padX * 2;
    const ph = h - padT - padB;
    const midY = padT + ph / 2;

    // Horizontal quantization grid lines
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 1;
    for (let i = 0; i <= visLevels; i++) {
      const y = padT + (i / visLevels) * ph;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + pw, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Smooth reference sine (dashed)
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const u = i / 180;
      const x = padX + u * pw;
      const y = midY - Math.sin(u * Math.PI * 4) * (ph * 0.44);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Quantized staircase waveform
    const halfLevels = Math.pow(2, Math.min(bits, 8) - 1);
    ctx.strokeStyle = bits <= 6 ? accent2 : viz;
    ctx.lineWidth = 2.25;
    ctx.beginPath();
    for (let i = 0; i <= 220; i++) {
      const u = i / 220;
      const raw = Math.sin(u * Math.PI * 4);
      const q = Math.round(raw * halfLevels) / halfLevels;
      const x = padX + u * pw;
      const y = midY - q * (ph * 0.44);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      `${bits}-bit · ${levels.toLocaleString()} amplitude levels · ~${Math.round(bits * 6.02)} dB dynamic range`,
      padX,
      15,
    );
    return true;
  }

  // —— 3. Dither (fading quiet tail: correlated buzz vs TPDF smooth noise) ——
  if (term.audition === "dither") {
    const bits = Number(values.bits ?? 4);
    const ditherOn = Boolean(values.dither ?? true);
    const padX = 14;
    const midY = h * 0.56;
    const amp = h * 0.32;
    const pw = w - padX * 2;
    const halfLevels = Math.pow(2, bits - 1);
    const qStep = 1 / halfLevels;

    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(padX + pw, midY);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // True fading quiet tail (dashed)
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 220; i++) {
      const u = i / 220;
      const decay = Math.pow(1 - u, 1.4) * 0.55;
      const raw = Math.sin(u * Math.PI * 16) * decay;
      const x = padX + u * pw;
      const y = midY - raw * amp * 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Deterministic TPDF pseudo-noise for crisp visual
    let seed = 918273;
    const rand = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    ctx.strokeStyle = ditherOn ? viz : accent2;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= 220; i++) {
      const u = i / 220;
      const decay = Math.pow(1 - u, 1.4) * 0.55;
      let val = Math.sin(u * Math.PI * 16) * decay;
      if (ditherOn) val += (rand() - rand()) * qStep;
      const q = Math.round(val * halfLevels) * qStep;
      const x = padX + u * pw;
      const y = midY - q * amp * 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = ditherOn ? viz : accent2;
    ctx.font = "600 11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      ditherOn
        ? `${bits}-bit + TPDF Dither ON — randomized LSB preserves quiet fade without buzz`
        : `${bits}-bit Truncated (Dither OFF) — quiet fade snaps harshly to flat steps`,
      padX,
      16,
    );
    return true;
  }

  // —— 4. Multiband dynamics (3 bands with threshold lines + live per-band GR) ——
  if (term.audition === "multiband-dynamics") {
    const bands = [
      { label: "Low (<250 Hz)", thresh: Number(values.lowThresh ?? -24), gr: telemetry?.multibandGrDb?.[0] ?? 0, x0: 0, x1: 0.32 },
      { label: "Mid (250–3k Hz)", thresh: Number(values.midThresh ?? -20), gr: telemetry?.multibandGrDb?.[1] ?? 0, x0: 0.32, x1: 0.68 },
      { label: "High (>3k Hz)", thresh: Number(values.highThresh ?? -24), gr: telemetry?.multibandGrDb?.[2] ?? 0, x0: 0.68, x1: 1 },
    ];
    const padT = 22;
    const padB = 20;
    const ph = h - padT - padB;

    // Background FFT spectrum if playing
    if (telemetry) {
      const bins = telemetry.frequencyData;
      const barCount = 48;
      for (let i = 0; i < barCount; i++) {
        const u0 = i / barCount;
        const f0 = 20 * Math.pow(1000, u0);
        const bin = Math.min(bins.length - 1, Math.floor((f0 / 24000) * bins.length));
        const barH = (bins[bin] / 255) * ph;
        ctx.fillStyle = viz;
        ctx.globalAlpha = 0.25;
        ctx.fillRect(u0 * w, padT + ph - barH, Math.max(2, w / barCount - 1), barH);
      }
      ctx.globalAlpha = 1;
    }

    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const bx = b.x0 * w + 3;
      const bw = (b.x1 - b.x0) * w - 6;

      // Band outline
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.28;
      ctx.strokeRect(bx, padT, bw, ph);
      ctx.globalAlpha = 1;

      // Threshold line (-50..0 dB)
      const thY = padT + ((-b.thresh) / 50) * ph;
      ctx.strokeStyle = viz;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 4, thY);
      ctx.lineTo(bx + bw - 4, thY);
      ctx.stroke();

      // Live GR downward bar from top of band
      const grAbs = Math.abs(b.gr);
      if (grAbs > 0.2) {
        const grH = Math.min(ph, (grAbs / 24) * ph);
        ctx.fillStyle = accent2;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(bx + 2, padT, bw - 4, grH);
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = muted;
      ctx.font = "11px IBM Plex Sans, sans-serif";
      ctx.fillText(b.label, bx + 6, h - 5);
      ctx.fillStyle = grAbs > 0.5 ? accent2 : viz;
      ctx.fillText(
        `Th ${b.thresh} dB${telemetry ? ` · GR −${grAbs.toFixed(1)}` : ""}`,
        bx + 6,
        padT - 6,
      );
    }
    return true;
  }

  // —— 5. Pitch shift (shifted harmonics + tempo preservation bar) ——
  if (term.audition === "pitch-shift") {
    const st = Number(values.semitones ?? 5);
    const preserve = Boolean(values.preserveSpeed ?? true);
    const ratio = Math.pow(2, st / 12);
    const padX = 16;
    const baseY = h * 0.62;

    // Harmonic lines (original dashed vs shifted solid)
    const baseFreqs = [0.16, 0.32, 0.48, 0.64];
    for (let k = 0; k < baseFreqs.length; k++) {
      const hAmp = (h * 0.42) / (k * 0.55 + 1);
      const xOrig = padX + baseFreqs[k] * (w - padX * 2) * 0.75;
      const xShift = Math.min(w - padX, padX + baseFreqs[k] * ratio * (w - padX * 2) * 0.75);

      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xOrig, baseY);
      ctx.lineTo(xOrig, baseY - hAmp);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      ctx.strokeStyle = st === 0 ? muted : viz;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(xShift, baseY);
      ctx.lineTo(xShift, baseY - hAmp);
      ctx.stroke();
    }

    // Duration / tempo comparison bar at bottom
    const barY = h - 34;
    const origBarW = (w - padX * 2) * 0.52;
    const newBarW = preserve ? origBarW : Math.min(w - padX * 2, origBarW / ratio);
    ctx.fillStyle = muted;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(padX, barY, origBarW, 8);
    ctx.globalAlpha = 1;
    ctx.fillStyle = preserve ? viz : accent2;
    ctx.fillRect(padX, barY + 12, newBarW, 8);

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      `Shift: ${st > 0 ? "+" : ""}${st} semitones (×${ratio.toFixed(2)} freq) · ${preserve ? "Tempo preserved (granular)" : `Tape speed ×${ratio.toFixed(2)}`}`,
      padX,
      16,
    );
    ctx.fillText("Duration:", padX, barY - 4);
    return true;
  }

  // —— 6. Pitch correction (Auto-Tune piano-roll snap curve) ——
  if (term.audition === "autotune") {
    const retune = Number(values.retune ?? 10);
    const scale = String(values.scale ?? "major");
    const degrees = SCALE_DEGREES[scale] ?? SCALE_DEGREES.major;
    const padL = 36;
    const padR = 14;
    const padT = 24;
    const padB = 14;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const mapY = (semi: number) => padT + ph - (semi / 12) * ph;

    // Scale grid lines
    const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B", "C5"];
    ctx.font = "9px IBM Plex Sans, sans-serif";
    for (const d of degrees) {
      const gy = mapY(d);
      ctx.strokeStyle = viz;
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + pw, gy);
      ctx.stroke();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = muted;
      ctx.fillText(noteNames[d] ?? "", 8, gy + 3);
    }
    ctx.globalAlpha = 1;

    const rawAt = (u: number) => 6 + 4.4 * Math.sin(u * Math.PI * 2.1) + 1.1 * Math.sin(u * Math.PI * 6.5);

    // Raw sung pitch (dashed)
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const u = i / 180;
      const x = padL + u * pw;
      const y = mapY(rawAt(u));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Retuned output pitch
    const alpha = Math.max(0.06, 1 - (retune / 100) * 0.9);
    let cur = snapToScale(rawAt(0), degrees);
    ctx.strokeStyle = retune <= 15 ? accent2 : viz;
    ctx.lineWidth = 2.25;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const u = i / 180;
      const target = snapToScale(rawAt(u), degrees);
      cur += (target - cur) * alpha;
      const x = padL + u * pw;
      const y = mapY(cur);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      `Scale: ${scale} · Retune ${Math.round(retune)} ms (${retune <= 15 ? "hard robotic snap" : "smooth pull"})`,
      padL,
      14,
    );
    return true;
  }

  // —— 7. Mute / Solo (3-strip console mixer diagram) ——
  if (term.audition === "mute-solo") {
    const mode = String(values.mode ?? "solo-mids");
    const strips = [
      { id: "bass", label: "Lows", range: "<250 Hz" },
      { id: "mids", label: "Mids", range: "250–2.5k" },
      { id: "highs", label: "Highs", range: ">2.5 kHz" },
    ];
    const hasSolo = mode.startsWith("solo-");
    const stripW = Math.min(115, (w - 150) / 3);
    const gap = 14;
    const startX = 16;
    const masterX = startX + strips.length * (stripW + gap) + 26;
    const masterW = Math.min(110, Math.max(76, w - masterX - 16));

    drawBox(ctx, masterX, h * 0.25, masterW, h * 0.5, "Master Out", "What you hear", viz, surface, ink, muted, true);

    strips.forEach((s, idx) => {
      const sx = startX + idx * (stripW + gap);
      const isMuted = mode === `mute-${s.id}`;
      const isSolo = mode === `solo-${s.id}`;
      const audible = !isMuted && (!hasSolo || isSolo);

      drawBox(
        ctx,
        sx,
        18,
        stripW,
        h - 36,
        s.label,
        s.range,
        audible ? viz : muted,
        surface,
        audible ? ink : muted,
        muted,
        isSolo,
      );

      // M and S badges
      const btnY = h - 54;
      const bw = 26;
      ctx.fillStyle = isMuted ? "#c62828" : muted;
      ctx.globalAlpha = isMuted ? 1 : 0.22;
      ctx.beginPath();
      ctx.roundRect(sx + stripW / 2 - bw - 4, btnY, bw, 20, 4);
      ctx.fill();
      ctx.fillStyle = isSolo ? viz : muted;
      ctx.globalAlpha = isSolo ? 1 : 0.22;
      ctx.beginPath();
      ctx.roundRect(sx + stripW / 2 + 4, btnY, bw, 20, 4);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.font = "700 10px IBM Plex Sans, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = isMuted ? "#fff" : muted;
      ctx.fillText("M", sx + stripW / 2 - bw / 2 - 4, btnY + 13);
      ctx.fillStyle = isSolo ? "#fff" : muted;
      ctx.fillText("S", sx + stripW / 2 + bw / 2 + 4, btnY + 13);
      ctx.textAlign = "left";

      drawArrow(
        ctx,
        sx + stripW,
        h / 2,
        masterX - 3,
        h / 2 + (idx - 1) * 16,
        audible ? viz : muted,
        !audible,
      );
    });
    return true;
  }

  // —— 8. Latency (signal path + round-trip delay gauge) ——
  if (term.audition === "latency") {
    const delayMs = Number(values.delayMs ?? 45);
    const direct = Boolean(values.directMonitor ?? true);
    const stages = [
      { label: "ADC", sub: "~1 ms" },
      { label: "Buffer", sub: `${Math.round(delayMs * 0.5)} ms` },
      { label: "Plugins", sub: `${Math.round(delayMs * 0.35)} ms` },
      { label: "DAC", sub: "~1 ms" },
    ];
    const padX = 14;
    const gap = 16;
    const bw = (w - padX * 2 - gap * (stages.length - 1)) / stages.length;
    stages.forEach((st, idx) => {
      const bx = padX + idx * (bw + gap);
      drawBox(ctx, bx, 24, bw, 50, st.label, st.sub, viz, surface, ink, muted);
      if (idx < stages.length - 1) {
        drawArrow(ctx, bx + bw, 49, bx + bw + gap - 2, 49, viz);
      }
    });

    // Latency bar (0..150 ms)
    const barY = 104;
    const barW = w - padX * 2;
    ctx.fillStyle = muted;
    ctx.globalAlpha = 0.16;
    ctx.fillRect(padX, barY, barW, 20);
    ctx.globalAlpha = 1;
    const barColor = delayMs <= 12 ? viz : delayMs <= 30 ? "#d97706" : accent2;
    ctx.fillStyle = barColor;
    ctx.fillRect(padX, barY, barW * Math.min(1, delayMs / 150), 20);

    ctx.fillStyle = barColor;
    ctx.font = "600 12px IBM Plex Sans, sans-serif";
    const feel =
      delayMs <= 12
        ? "Tight — comfortable for live tracking"
        : delayMs <= 30
          ? "Noticeable — slight flam on fast transients"
          : "Distracting echo — reduce buffer or use direct monitor";
    ctx.fillText(`Round-trip: ${delayMs} ms · ${feel}`, padX, barY - 8);
    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      direct ? "Auditioning dry + delayed (monitoring echo comparison)" : "Auditioning delayed signal only",
      padX,
      barY + 38,
    );
    return true;
  }

  // —— 9. Buffering (block chunks + latency vs CPU trade-off) ——
  if (term.audition === "buffering") {
    const size = Number(values.bufferSize ?? 512);
    const rtMs = (2 * size * 1000) / 48000;
    const padX = 14;
    const pw = w - padX * 2;

    // Draw audio buffer blocks proportional to buffer size
    const blockCount = Math.max(2, Math.min(18, Math.round(2048 / size) * 2));
    const blockW = (pw - (blockCount - 1) * 4) / blockCount;
    for (let i = 0; i < blockCount; i++) {
      ctx.fillStyle = viz;
      ctx.globalAlpha = i % 2 === 0 ? 0.55 : 0.35;
      ctx.beginPath();
      ctx.roundRect(padX + i * (blockW + 4), 28, blockW, 28, 4);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      `Buffer: ${size} samples @ 48 kHz (${(size / 48).toFixed(1)} ms/block · ${rtMs.toFixed(1)} ms round-trip)`,
      padX,
      16,
    );

    // Trade-off bars: Latency vs CPU Stability
    const latFrac = Math.min(1, rtMs / 90);
    const cpuFrac = Math.min(1, (Math.log2(size) - 5) / 6);
    const halfW = (pw - 24) / 2;

    ctx.fillStyle = muted;
    ctx.fillText(`Latency (${rtMs.toFixed(1)} ms)`, padX, 86);
    ctx.globalAlpha = 0.16;
    ctx.fillRect(padX, 94, halfW, 16);
    ctx.globalAlpha = 1;
    ctx.fillStyle = rtMs > 25 ? accent2 : viz;
    ctx.fillRect(padX, 94, halfW * latFrac, 16);

    const rx = padX + halfW + 24;
    ctx.fillStyle = muted;
    ctx.fillText(`CPU Headroom (${Math.round(cpuFrac * 100)}%)`, rx, 86);
    ctx.globalAlpha = 0.16;
    ctx.fillRect(rx, 94, halfW, 16);
    ctx.globalAlpha = 1;
    ctx.fillStyle = cpuFrac < 0.3 ? accent2 : viz;
    ctx.fillRect(rx, 94, halfW * cpuFrac, 16);

    ctx.fillStyle = muted;
    ctx.fillText(
      size <= 128
        ? "Best for live recording/monitoring — higher CPU load"
        : size >= 1024
          ? "Best for heavy mixing sessions — prevents crackles/dropouts"
          : "Balanced everyday setting for tracking and light mixing",
      padX,
      138,
    );
    return true;
  }

  // —— 10. Loudness normalization (uniform waveform scaling + target LUFS) ——
  if (term.audition === "loudness-norm") {
    const target = Number(values.targetLufs ?? -14);
    const deltaDb = target - -16;
    const scale = Math.pow(10, deltaDb / 20);
    const padX = 14;
    const midY = h * 0.58;
    const amp = h * 0.25;
    const pw = w - padX * 2;

    // Original envelope (dashed)
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const u = i / 180;
      const env = 0.35 + 0.55 * Math.abs(Math.sin(u * Math.PI * 3.5));
      const y = midY - Math.sin(u * Math.PI * 36) * env * amp;
      if (i === 0) ctx.moveTo(padX + u * pw, y);
      else ctx.lineTo(padX + u * pw, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Uniformly normalized envelope
    ctx.strokeStyle = target >= -10 ? accent2 : viz;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const u = i / 180;
      const env = 0.35 + 0.55 * Math.abs(Math.sin(u * Math.PI * 3.5));
      const v = Math.max(-1.45, Math.min(1.45, Math.sin(u * Math.PI * 36) * env * scale));
      const y = midY - v * amp;
      if (i === 0) ctx.moveTo(padX + u * pw, y);
      else ctx.lineTo(padX + u * pw, y);
    }
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    const liveTxt = telemetry ? ` · Live output: ${telemetry.lufsMomentary.toFixed(1)} LUFS` : "";
    ctx.fillText(
      `Target: ${target} LUFS (uniform ${deltaDb >= 0 ? "+" : ""}${deltaDb.toFixed(1)} dB shift, internal dynamics unchanged)${liveTxt}`,
      padX,
      16,
    );
    return true;
  }

  // —— 11. Noise suppression (noise floor vs suppressed spectrum) ——
  if (term.audition === "noise-suppression") {
    const room = Number(values.roomNoise ?? 65) / 100;
    const red = Number(values.reduction ?? 80) / 100;
    const padX = 14;
    const padT = 24;
    const padB = 18;
    const pw = w - padX * 2;
    const ph = h - padT - padB;

    // Raw noise floor (orange band)
    const rawFloorH = room * ph * 0.48;
    const cleanFloorH = rawFloorH * (1 - red * 0.94);

    ctx.fillStyle = accent2;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(padX, padT + ph - rawFloorH, pw, rawFloorH);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = accent2;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, padT + ph - rawFloorH);
    ctx.lineTo(padX + pw, padT + ph - rawFloorH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Suppressed noise floor (teal)
    ctx.fillStyle = viz;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(padX, padT + ph - cleanFloorH, pw, cleanFloorH);
    ctx.globalAlpha = 1;

    // Live FFT spectrum overlay if playing, else illustrative voice formants
    if (telemetry) {
      const bins = telemetry.frequencyData;
      const bars = 48;
      for (let i = 0; i < bars; i++) {
        const u = i / bars;
        const hz = 20 * Math.pow(1000, u);
        const bin = Math.min(bins.length - 1, Math.floor((hz / 24000) * bins.length));
        const bh = (bins[bin] / 255) * ph;
        ctx.fillStyle = viz;
        ctx.globalAlpha = 0.78;
        ctx.fillRect(padX + u * pw, padT + ph - bh, Math.max(2, pw / bars - 2), bh);
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = viz;
      ctx.lineWidth = 2.25;
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const u = i / 140;
        const speech =
          Math.exp(-Math.pow((u - 0.26) * 8, 2)) * 0.8 +
          Math.exp(-Math.pow((u - 0.5) * 9, 2)) * 0.65 +
          Math.exp(-Math.pow((u - 0.72) * 10, 2)) * 0.4;
        const y = padT + ph - Math.max(cleanFloorH / ph, speech) * ph;
        if (i === 0) ctx.moveTo(padX + u * pw, y);
        else ctx.lineTo(padX + u * pw, y);
      }
      ctx.stroke();
    }

    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText(
      `Room noise: ${Math.round(room * 100)}% (dashed orange) → Suppressed by ${Math.round(red * 100)}% (teal)`,
      padX,
      15,
    );
    return true;
  }

  // —— 12. Monitor vs program (two-bus broadcast routing diagram) ——
  if (term.audition === "monitor-vs-program") {
    const routing = String(values.routing ?? "monitor");
    const isEcho = routing === "echo-loop";
    const isMon = routing === "monitor";

    const srcW = Math.min(115, w * 0.22);
    const midX = w * 0.36;
    const midW = Math.min(150, w * 0.28);
    const outX = w * 0.72;
    const outW = Math.min(140, w * 0.25);

    drawBox(ctx, 14, h * 0.32, srcW, 56, "Mic + Alerts", "Sources", viz, surface, ink, muted);
    drawBox(
      ctx,
      midX,
      16,
      midW,
      54,
      "Monitor (Cue)",
      "Operator headphones",
      isMon || isEcho ? accent2 : muted,
      surface,
      ink,
      muted,
      isMon || isEcho,
    );
    drawBox(
      ctx,
      midX,
      h - 70,
      midW,
      54,
      "Program Out",
      "Stream / audience",
      routing === "program" ? viz : muted,
      surface,
      ink,
      muted,
      routing === "program",
    );
    drawBox(
      ctx,
      outX,
      16,
      outW,
      54,
      "Headphones",
      isMon ? "Hearing cue ping" : "Local monitor",
      isMon ? accent2 : muted,
      surface,
      ink,
      muted,
      isMon,
    );
    drawBox(
      ctx,
      outX,
      h - 70,
      outW,
      54,
      "Audience",
      isEcho ? "DOUBLE ECHO!" : "Clean broadcast",
      isEcho ? "#c62828" : viz,
      surface,
      ink,
      muted,
      routing === "program" || isEcho,
    );

    drawArrow(ctx, 14 + srcW, h * 0.44, midX - 2, 43, isMon || isEcho ? accent2 : muted);
    drawArrow(ctx, 14 + srcW, h * 0.56, midX - 2, h - 43, viz);
    drawArrow(ctx, midX + midW, 43, outX - 2, 43, isMon || isEcho ? accent2 : muted);
    drawArrow(ctx, midX + midW, h - 43, outX - 2, h - 43, isEcho ? "#c62828" : viz);

    if (isEcho) {
      // Miswired desktop capture loop arrow
      drawArrow(ctx, midX + midW / 2, 70, midX + midW / 2, h - 72, "#c62828", true);
      ctx.fillStyle = "#c62828";
      ctx.font = "600 10px IBM Plex Sans, sans-serif";
      ctx.fillText("Desktop Audio re-captures Monitor!", midX - 16, h / 2 + 3);
    }
    return true;
  }

  // —— 13. Bus / aux / send / return (static architectural diagram) ——
  if (term.id === "bus-aux") {
    const col1 = 14;
    const w1 = Math.min(95, w * 0.18);
    const col2 = w * 0.34;
    const w2 = Math.min(160, w * 0.3);
    const col3 = w * 0.76;
    const w3 = Math.min(115, w * 0.21);

    // Top half: Bus (submix group)
    drawBox(ctx, col1, 14, w1, 32, "Tracks 1–4", "Drums", viz, surface, ink, muted);
    drawBox(ctx, col2, 14, w2, 32, "Bus (Submix)", "Grouped serial path", viz, surface, ink, muted, true);
    drawArrow(ctx, col1 + w1, 30, col2 - 2, 30, viz);
    drawArrow(ctx, col2 + w2, 30, col3 - 2, h * 0.44, viz);

    // Bottom half: Aux send / return (parallel shared FX)
    drawBox(ctx, col1, h - 54, w1, 36, "Vocal Track", "Dry stays intact", accent2, surface, ink, muted);
    drawBox(ctx, col2, h - 54, w2, 36, "Aux Return (100% wet)", "Shared Reverb / Delay", accent2, surface, ink, muted, true);
    drawBox(ctx, col3, h * 0.33, w3, 52, "Master Bus", "Final mix", viz, surface, ink, muted, true);

    drawArrow(ctx, col1 + w1, h - 36, col2 - 2, h - 36, accent2, true);
    drawArrow(ctx, col2 + w2, h - 36, col3 - 2, h * 0.56, accent2, true);
    // Dry direct arrow from vocal to master
    drawArrow(ctx, col1 + w1, h - 46, col3 - 2, h * 0.5, viz);

    ctx.fillStyle = muted;
    ctx.font = "10px IBM Plex Sans, sans-serif";
    ctx.fillText("Send copy", col1 + w1 + 4, h - 22);
    return true;
  }

  // —— 14. Insert (inline serial channel strip diagram) ——
  if (term.id === "insert") {
    const chain = [
      { label: "Input", sub: "Dry audio", hl: false },
      { label: "Insert 1", sub: "EQ (100%)", hl: true },
      { label: "Insert 2", sub: "Comp (100%)", hl: true },
      { label: "Fader", sub: "Mix level", hl: false },
      { label: "Master", sub: "Output", hl: false },
    ];
    const padX = 12;
    const gap = 14;
    const bw = (w - padX * 2 - gap * (chain.length - 1)) / chain.length;
    chain.forEach((c, idx) => {
      const bx = padX + idx * (bw + gap);
      drawBox(ctx, bx, h * 0.3, bw, 58, c.label, c.sub, c.hl ? accent2 : viz, surface, ink, muted, c.hl);
      if (idx < chain.length - 1) {
        drawArrow(ctx, bx + bw, h * 0.3 + 29, bx + bw + gap - 2, h * 0.3 + 29, c.hl ? accent2 : viz);
      }
    });
    ctx.fillStyle = muted;
    ctx.font = "11px IBM Plex Sans, sans-serif";
    ctx.fillText("Serial inline path — 100% of the channel signal flows through each Insert slot in order.", padX, 24);
    return true;
  }

  // —— 15. VST / plugin host (host wrapper architecture diagram) ——
  if (term.id === "vst-host") {
    const padX = 14;
    const outerW = w - padX * 2;
    // Outer host container
    ctx.strokeStyle = viz;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.roundRect(padX, 24, outerW, h - 38, 8);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = viz;
    ctx.font = "600 11px IBM Plex Sans, sans-serif";
    ctx.fillText("Plugin Host (DAW · OBS · Equalizer APO)", padX + 10, 16);

    const bw = Math.min(135, (outerW - 96) / 3);
    const gap = (outerW - 28 - bw * 3) / 2;
    const y = 52;
    drawBox(ctx, padX + 14, y, bw, 54, "Host Audio I/O", "Buffer & timing", viz, surface, ink, muted);
    drawBox(ctx, padX + 14 + bw + gap, y, bw, 54, "Plugin 1 (VST/CLAP)", "DSP + Params + UI", accent2, surface, ink, muted, true);
    drawBox(ctx, padX + 14 + (bw + gap) * 2, y, bw, 54, "Plugin 2 (VST/AU)", "Next in chain", accent2, surface, ink, muted, true);

    drawArrow(ctx, padX + 14 + bw, y + 27, padX + 14 + bw + gap - 2, y + 27, viz);
    drawArrow(ctx, padX + 14 + bw * 2 + gap, y + 27, padX + 14 + (bw + gap) * 2 - 2, y + 27, accent2);

    ctx.fillStyle = muted;
    ctx.font = "10px IBM Plex Sans, sans-serif";
    ctx.fillText("Host supplies audio buffers, MIDI/automation, and plugin window lifecycle.", padX + 14, h - 22);
    return true;
  }

  // —— 16. APO (Windows Audio Processing Object stack diagram) ——
  if (term.id === "apo") {
    const padX = 12;
    const gap = 14;
    const steps = [
      { label: "Apps", sub: "Browser · Games", hl: false },
      { label: "WASAPI Shared", sub: "Windows Mixer", hl: false },
      { label: "APO Hook", sub: "Equalizer APO", hl: true },
      { label: "Driver / DAC", sub: "Speakers / Mic", hl: false },
    ];
    const bw = (w - padX * 2 - gap * (steps.length - 1)) / steps.length;
    steps.forEach((s, idx) => {
      const bx = padX + idx * (bw + gap);
      drawBox(ctx, bx, 28, bw, 56, s.label, s.sub, s.hl ? accent2 : viz, surface, ink, muted, s.hl);
      if (idx < steps.length - 1) {
        drawArrow(ctx, bx + bw, 56, bx + bw + gap - 2, 56, s.hl ? accent2 : viz);
      }
    });

    // Exclusive mode bypass path underneath
    const yBypass = 122;
    ctx.strokeStyle = muted;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padX + bw / 2, 84);
    ctx.lineTo(padX + bw / 2, yBypass);
    ctx.lineTo(padX + (bw + gap) * 3 + bw / 2, yBypass);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrow(ctx, padX + (bw + gap) * 3 + bw / 2, yBypass, padX + (bw + gap) * 3 + bw / 2, 86, muted, true);

    ctx.fillStyle = muted;
    ctx.font = "10px IBM Plex Sans, sans-serif";
    ctx.fillText("WASAPI Exclusive / ASIO bypasses the OS mixer and APO completely", padX + bw * 0.7, yBypass + 14);
    return true;
  }

  return false;
}
