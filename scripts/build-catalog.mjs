/**
 * Builds catalog/lexicon.json — run via: node scripts/build-catalog.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { curatedSampleEntries } from "./fetch-curated-music.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const versionJson = JSON.parse(readFileSync(join(root, "version.json"), "utf8"));

const freqParams = [
  { id: "freq", label: "Frequency", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 1000 },
  { id: "gain", label: "Gain", kind: "float", unit: "dB", min: -24, max: 24, step: 0.1, default: 0 },
  { id: "q", label: "Q", kind: "float", unit: "", min: 0.1, max: 20, step: 0.1, default: 1.0 },
];

const dynParams = [
  { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -60, max: 0, step: 0.5, default: -20 },
  { id: "ratio", label: "Ratio", kind: "float", unit: ":1", min: 1, max: 20, step: 0.1, default: 4 },
  { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 0.1, max: 200, step: 0.1, default: 10 },
  { id: "release", label: "Release", kind: "float", unit: "ms", min: 1, max: 2000, step: 1, default: 100 },
  { id: "makeup", label: "Makeup gain", kind: "float", unit: "dB", min: 0, max: 24, step: 0.1, default: 0 },
];

function term(partial) {
  return {
    aliases: [],
    stub: false,
    parameters: [],
    audition: "none",
    exports: {},
    commonConfusion: "",
    whenToUse: "",
    ...partial,
  };
}

const terms = {};

function add(t) {
  if (terms[t.id]) {
    throw new Error(`Duplicate term id: ${t.id}`);
  }
  terms[t.id] = t;
}

// —— Home ——
add(term({
  id: "home",
  name: "audio-lexicon",
  aliases: ["home", "about", "start"],
  category: "home",
  summary:
    "Pro apps bury filters behind jargon. This UI teaches what each setting means — history, sound, and controls — before you trust a knob.",
  plainMeaning:
    "Equalizers, ducking, sidechain, Q, shelves — the words arrived from radio, consoles, and speakers. Most UIs assume you already speak that dialect. audio-lexicon puts a searchable term tree beside plain-language meaning, original usage, a live curve or meter, and A/B audition on royalty-free audio.",
  history:
    "Built as an HCI Nerdz literacy surface: one shared catalog, many toolkit adapters (web, GtkD, Qt, ImGui, iced, egui, OBS dock). EqualizerAPO-aligned and OBS-flavored exports when a term maps; clarity when it does not.",
  whenToUse:
    "Pick any term in the tree. Read meaning and history, twist controls, Play a curated sample, toggle Effect engaged/bypassed, and copy export snippets when shown. Start from Home anytime to reorient.",
  commonConfusion:
    "This is not a DAW, VST host, or system-wide APO installer — and commercial hits (Skrillex, M.I.A. Paper Planes, etc.) are not bundled. Use the curated CC0/public-domain samples for realistic A/B.",
  relatedLinks: [
    {
      label: "Equalizer APO",
      url: "https://sourceforge.net/projects/equalizerapo/",
      blurb: "System-wide parametric / graphic EQ for Windows — the primary export target for many terms here.",
    },
    {
      label: "Peace Equalizer",
      url: "https://sourceforge.net/projects/peace-equalizer-apo-extension/",
      blurb: "Popular GUI front-end that configures Equalizer APO without hand-editing config files.",
    },
    {
      label: "Room EQ Wizard",
      url: "https://www.roomeqwizard.com/",
      blurb: "Measurement and filter-generation tool; Equalizer APO can import its filter text format.",
    },
    {
      label: "Easy Effects",
      url: "https://github.com/wwmm/easyeffects",
      blurb: "PipeWire system effects on Linux — a useful literacy peer when you are not on Windows APO.",
    },
  ],
  viz: "freq-response",
  parameters: [],
  audition: "none",
  exports: {},
}));

// —— EQ & filters ——
add(term({
  id: "peaking-eq",
  name: "Peaking EQ (bell)",
  aliases: ["parametric EQ band", "bell filter", "peak filter"],
  category: "eq-filters",
  summary: "Boost or cut a band of frequencies around a center point.",
  plainMeaning: "A bell-shaped boost or cut centered on a frequency you choose. Narrow Q affects fewer neighbors; wide Q is gentler and broader.",
  history: "Grew out of 1970s parametric equalizers (e.g. George Massenburg) that let engineers sweep frequency, gain, and bandwidth continuously instead of fixed graphic bands.",
  whenToUse: "Fix a resonant note, add presence, or carve space between instruments.",
  commonConfusion: "Not a shelf (which tilts everything above/below a point) and not a graphic EQ slider (fixed center frequencies).",
  viz: "freq-response",
  parameters: freqParams.map((p) => ({ ...p, default: p.id === "gain" ? 6 : p.default })),
  audition: "biquad-peaking",
  exports: {
    equalizerApo: "Filter: ON PK Fc {freq} Hz Gain {gain} dB Q {q}",
  },
}));

add(term({
  id: "low-pass",
  name: "Low-pass (high-cut)",
  aliases: ["LPF", "high-cut"],
  category: "eq-filters",
  summary: "Lets lows through; attenuates highs above the cutoff.",
  plainMeaning: "Frequencies above the cutoff are reduced. Steeper slopes remove highs more aggressively, and raising Q adds a resonant peak near the corner.",
  history: "Classic analog synthesis and loudspeaker crossover building block; ‘high-cut’ is the mix-desk name for the same idea.",
  whenToUse: "Tame harshness, hide hiss, or keep a bass part from competing with cymbals.",
  commonConfusion: "Low-pass removes highs; high-pass removes lows. Names describe what they pass, not what they cut.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Cutoff", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 1800 },
    { id: "q", label: "Q / resonance", kind: "float", unit: "", min: 0.1, max: 10, step: 0.1, default: 0.7 },
  ],
  audition: "biquad-lowpass",
  exports: {
    equalizerApo: "Filter: ON LPQ Fc {freq} Hz Q {q}",
  },
}));

add(term({
  id: "high-pass",
  name: "High-pass (low-cut)",
  aliases: ["HPF", "low-cut", "rumble filter"],
  category: "eq-filters",
  summary: "Lets highs through; attenuates lows below the cutoff.",
  plainMeaning: "Cuts rumble and low mud while keeping the rest of the signal. Every vocal and many mics start here.",
  history: "Recording-console channel strips standardized low-cut switches long before DAW plugins; slopes are often 6–24 dB/oct.",
  whenToUse: "Clean mic stands, HVAC rumble, and unused low end before mixing.",
  commonConfusion: "People say ‘roll off the lows’ meaning high-pass, not low-pass.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Cutoff", kind: "float", unit: "Hz", min: 20, max: 4000, step: 1, default: 250 },
    { id: "q", label: "Q / resonance", kind: "float", unit: "", min: 0.1, max: 10, step: 0.1, default: 0.7 },
  ],
  audition: "biquad-highpass",
  exports: {
    equalizerApo: "Filter: ON HPQ Fc {freq} Hz Q {q}",
  },
}));

add(term({
  id: "low-shelf",
  name: "Low shelf",
  aliases: ["bass shelf"],
  category: "eq-filters",
  summary: "Boost or cut everything below a corner frequency by roughly the same amount.",
  plainMeaning: "A gentle tilt of the bass region rather than a narrow bell. Think ‘more/less bass’ as a broad stroke.",
  history: "Tone controls on hi-fi amps and mixing desks used shelving filters decades before parametric bells were common.",
  whenToUse: "Overall bass weight without surgically targeting one note.",
  commonConfusion: "A shelf changes a whole region; a peaking band is local.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Corner", kind: "float", unit: "Hz", min: 20, max: 1000, step: 1, default: 200 },
    { id: "gain", label: "Gain", kind: "float", unit: "dB", min: -24, max: 24, step: 0.1, default: 6 },
  ],
  audition: "biquad-lowshelf",
  exports: {
    equalizerApo: "Filter: ON LSC Fc {freq} Hz Gain {gain} dB",
  },
}));

add(term({
  id: "high-shelf",
  name: "High shelf",
  aliases: ["treble shelf", "air shelf"],
  category: "eq-filters",
  summary: "Boost or cut everything above a corner frequency.",
  plainMeaning: "Broad treble or ‘air’ control that lifts or trims everything past the corner frequency evenly.",
  history: "Companion to the bass shelf on classic tone stacks and console channel EQs.",
  whenToUse: "Add sheen or reduce harshness across the top end.",
  commonConfusion: "Not the same as a high-pass (which removes lows).",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Corner", kind: "float", unit: "Hz", min: 1000, max: 20000, step: 1, default: 4000 },
    { id: "gain", label: "Gain", kind: "float", unit: "dB", min: -24, max: 24, step: 0.1, default: 6 },
  ],
  audition: "biquad-highshelf",
  exports: {
    equalizerApo: "Filter: ON HSC Fc {freq} Hz Gain {gain} dB",
  },
}));

add(term({
  id: "notch",
  name: "Notch (band-reject)",
  aliases: ["band-reject", "narrow cut"],
  category: "eq-filters",
  summary: "Deep, narrow cut at a center frequency.",
  plainMeaning: "Scoops out a thin slice—useful for hum, feedback, or a single bad resonance while leaving neighbors untouched.",
  history: "Feedback destroyers and graphic notches in live sound popularized surgical reject filters.",
  whenToUse: "Kill 50/60 Hz hum harmonics or a ringing room mode without gutting the tone.",
  commonConfusion: "A notch only cuts down toward silence at its center; peaking EQ can boost or cut by a chosen dB amount.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Frequency", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 660 },
    { id: "q", label: "Q", kind: "float", unit: "", min: 1, max: 50, step: 0.5, default: 8 },
  ],
  audition: "biquad-notch",
  exports: {
    equalizerApo: "Filter: ON NO Fc {freq} Hz Q {q}",
  },
}));

add(term({
  id: "band-pass",
  name: "Band-pass",
  aliases: ["BPF"],
  category: "eq-filters",
  summary: "Passes a mid band; attenuates below and above.",
  plainMeaning: "Only a slice of the spectrum remains—classic telephone effects, drum tuning, and creative filtering.",
  history: "Standard second-order filter type in analog synthesis (alongside LP/HP/notch).",
  whenToUse: "Special effects, lo-fi radio/telephone voices, or isolating a frequency region for analysis.",
  commonConfusion: "Band-pass keeps a band; band-reject (notch) removes one.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Frequency", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 1000 },
    { id: "q", label: "Q", kind: "float", unit: "", min: 0.1, max: 20, step: 0.1, default: 2 },
  ],
  audition: "biquad-bandpass",
  exports: {
    equalizerApo: "Filter: ON BP Fc {freq} Hz Q {q}",
  },
}));

add(term({
  id: "all-pass",
  name: "All-pass",
  aliases: ["phase EQ"],
  category: "eq-filters",
  summary: "Keeps magnitude flat while shifting phase around a frequency.",
  plainMeaning: "Magnitude stays at 0 dB across the whole spectrum, while phase rotates through −180° around the center frequency (dashed curve). Crucial in crossovers and phasers.",
  history: "Critical in Linkwitz-Riley crossovers and analog phaser circuits.",
  whenToUse: "Phase alignment, multi-way speakers, and modulation FX building blocks.",
  commonConfusion: "‘All-pass’ does not mean ‘no effect’—the dashed phase curve still moves even though amplitude stays flat.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Frequency", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 1000 },
    { id: "q", label: "Q", kind: "float", unit: "", min: 0.1, max: 10, step: 0.1, default: 0.7 },
  ],
  audition: "biquad-allpass",
  exports: {
    equalizerApo: "Filter: ON AP Fc {freq} Hz Q {q}",
  },
}));

add(term({
  id: "q-bandwidth",
  name: "Q / bandwidth",
  aliases: ["Q factor", "BW"],
  category: "eq-filters",
  summary: "How wide or narrow an EQ band is.",
  plainMeaning: "Higher Q produces a narrower, surgical bell; lower Q spreads the boost or cut broadly across neighboring octaves. Bandwidth is the inverse idea expressed in octaves.",
  history: "Q comes from resonant circuits in electronics (quality factor); audio borrowed the same dimensionless ratio.",
  whenToUse: "Decide whether a boost or cut should target one note or shape a broad tonal region.",
  commonConfusion: "Q is not gain. Gain is how tall the bell is; Q is how narrow it is. Keep gain non-zero to hear Q change.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Frequency", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 1000 },
    { id: "gain", label: "Gain", kind: "float", unit: "dB", min: -24, max: 24, step: 0.5, default: 9 },
    { id: "q", label: "Q", kind: "float", unit: "", min: 0.2, max: 20, step: 0.1, default: 1.5 },
  ],
  audition: "biquad-peaking",
  exports: {
    equalizerApo: "Filter: ON PK Fc {freq} Hz Gain {gain} dB Q {q}",
  },
}));

add(term({
  id: "slope-db-oct",
  name: "Slope (dB/octave)",
  aliases: ["filter order", "12 dB/oct", "24 dB/oct"],
  category: "eq-filters",
  summary: "How steeply a filter attenuates past the cutoff.",
  plainMeaning: "For every doubling (or halving) of frequency past cutoff, level drops by N dB. Each filter order adds 6 dB/octave of roll-off.",
  history: "Filter order (1st, 2nd, 4th…) maps directly to 6 dB/oct steps per reactive pole in classic analog circuits.",
  whenToUse: "Choose gentle musical rolls (6–12 dB/oct) vs tight separation (24 dB/oct).",
  commonConfusion: "Steeper is not always better—higher-order minimum-phase filters add stronger phase shift and transient ringing near cutoff.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Cutoff", kind: "float", unit: "Hz", min: 40, max: 16000, step: 1, default: 1000 },
    {
      id: "order",
      label: "Order",
      kind: "enum",
      default: 2,
      options: [
        { value: 1, label: "1st — 6 dB/oct" },
        { value: 2, label: "2nd — 12 dB/oct" },
        { value: 4, label: "4th — 24 dB/oct" },
      ],
    },
    {
      id: "side",
      label: "Filter type",
      kind: "enum",
      default: "low",
      options: [
        { value: "low", label: "Low-pass" },
        { value: "high", label: "High-pass" },
      ],
    },
  ],
  audition: "biquad-lowpass",
}));

add(term({
  id: "cutoff",
  name: "Cutoff frequency",
  aliases: ["corner frequency", "Fc"],
  category: "eq-filters",
  summary: "The corner where a filter begins its primary roll-off.",
  plainMeaning: "On classic Butterworth filters, the cutoff is defined at the −3 dB half-power point where transition into the stopband begins.",
  history: "Inherited from electrical filter theory, where −3 dB corresponds to half signal power (1/√2 amplitude).",
  whenToUse: "Any low-pass, high-pass, shelf, or crossover control labeled Frequency or Cutoff.",
  commonConfusion: "Cutoff is not a brick wall where sound instantly vanishes—energy still continues past it according to the slope.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Cutoff", kind: "float", unit: "Hz", min: 40, max: 16000, step: 1, default: 1200 },
    {
      id: "side",
      label: "Filter type",
      kind: "enum",
      default: "low",
      options: [
        { value: "low", label: "Low-pass" },
        { value: "high", label: "High-pass" },
      ],
    },
  ],
  audition: "biquad-lowpass",
}));

add(term({
  id: "resonance",
  name: "Resonance",
  aliases: ["filter emphasis"],
  category: "eq-filters",
  summary: "Emphasis near the cutoff, related to Q.",
  plainMeaning: "On synth and creative filters, pushing Q above 0.707 creates a resonant peak right at the cutoff—sweeping it makes the classic ‘wah’ or acid scream.",
  history: "Moog ladder filters and 1970s subtractive synthesizers made resonant low-pass sweeps iconic.",
  whenToUse: "Creative synth sweeps and tonal character; use sparingly on corrective mix EQ.",
  commonConfusion: "High resonance can self-oscillate into a pure sine tone on some designs—very different from a gentle Butterworth roll-off.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Cutoff", kind: "float", unit: "Hz", min: 60, max: 12000, step: 1, default: 800 },
    { id: "q", label: "Resonance", kind: "float", unit: "", min: 0.5, max: 18, step: 0.1, default: 6 },
  ],
  audition: "biquad-lowpass",
  exports: {
    equalizerApo: "Filter: ON LPQ Fc {freq} Hz Q {q}",
  },
}));

add(term({
  id: "butterworth",
  name: "Butterworth",
  aliases: ["maximally flat"],
  category: "eq-filters",
  summary: "Maximally flat passband filter response family.",
  plainMeaning: "Zero ripple in the passband and −3 dB right at the cutoff frequency (2nd-order uses Q = 0.7071; 4th-order cascades two tuned stages). The standard ‘transparent’ roll-off.",
  history: "Named after British physicist Stephen Butterworth (1930 paper ‘On the Theory of Filter Amplifiers’).",
  whenToUse: "When you want a clean, predictable roll-off without passband bump or ripple.",
  commonConfusion: "Butterworth vs Linkwitz-Riley: two Butterworth halves sum to +3 dB at crossover, whereas Linkwitz-Riley is −6 dB at crossover so both halves sum flat.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Cutoff", kind: "float", unit: "Hz", min: 40, max: 16000, step: 1, default: 1000 },
    {
      id: "order",
      label: "Order",
      kind: "enum",
      default: 2,
      options: [
        { value: 2, label: "2nd order (12 dB/oct)" },
        { value: 4, label: "4th order (24 dB/oct)" },
      ],
    },
    {
      id: "side",
      label: "Side",
      kind: "enum",
      default: "low",
      options: [
        { value: "low", label: "Low-pass" },
        { value: "high", label: "High-pass" },
      ],
    },
  ],
  audition: "biquad-lowpass",
}));

add(term({
  id: "linkwitz-riley",
  name: "Linkwitz-Riley",
  aliases: ["LR4", "LR crossover"],
  category: "eq-filters",
  summary: "Crossover filter alignment that sums flat on-axis.",
  plainMeaning: "Even-order Linkwitz-Riley cascades two identical Butterworth filters (LR4 = two 2nd-order Butterworth stages), placing the crossover at −6 dB so low and high halves sum to 0 dB flat.",
  history: "Developed by Siegfried Linkwitz and Russ Riley in 1976; the benchmark alignment in active speakers and PA crossovers.",
  whenToUse: "Designing or understanding multi-way speaker and PA crossovers.",
  commonConfusion: "Not every DAW ‘crossover’ is true Linkwitz-Riley alignment; check whether the crossover point sits at −6 dB.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Crossover", kind: "float", unit: "Hz", min: 40, max: 16000, step: 1, default: 1000 },
    {
      id: "order",
      label: "Order",
      kind: "enum",
      default: 4,
      options: [
        { value: 2, label: "LR2 (12 dB/oct)" },
        { value: 4, label: "LR4 (24 dB/oct)" },
        { value: 8, label: "LR8 (48 dB/oct)" },
      ],
    },
    {
      id: "side",
      label: "Side",
      kind: "enum",
      default: "low",
      options: [
        { value: "low", label: "Low-pass half" },
        { value: "high", label: "High-pass half" },
      ],
    },
  ],
  audition: "linkwitz-riley",
}));

const graphicBands = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
add(term({
  id: "graphic-eq",
  name: "Graphic EQ",
  category: "eq-filters",
  summary: "Bank of fixed-frequency boost/cut sliders.",
  plainMeaning: "Slider positions literally draw a ‘graphic’ of the frequency curve. Fast for live room tuning; less surgical than full parametric EQ. This demo is a 10-band octave graphic.",
  history: "Live sound racks and consumer hi-fi popularized 10-band octave and 31-band 1/3-octave graphic equalizers.",
  whenToUse: "Room tuning, feedback hunting, and broad tonal shaping with instant visual feedback.",
  commonConfusion: "Graphic ≠ parametric: band center frequencies and Q are fixed in a graphic EQ.",
  viz: "freq-response",
  parameters: graphicBands.map((hz) => ({
    id: `g${hz}`,
    label: hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`,
    kind: "float",
    unit: "dB",
    min: -12,
    max: 12,
    step: 0.5,
    default: 0,
  })),
  audition: "graphic-eq",
  exports: {
    equalizerApo: `GraphicEQ: ${graphicBands.map((hz) => `${hz} {g${hz}}`).join("; ")}`,
  },
}));

add(term({
  id: "linear-vs-minimum-phase",
  name: "Linear-phase vs minimum-phase",
  category: "eq-filters",
  summary: "Two ways EQ can treat phase while changing frequency balance.",
  plainMeaning: "Minimum-phase (analog-style) introduces phase shift (dashed curve) as it EQs. Linear-phase holds phase flat at 0° using symmetric FIR delay, trading latency and possible pre-ringing. Audition uses minimum-phase biquads while the chart contrasts both phase responses.",
  history: "Digital FIR filtering made linear-phase practical in mastering; analog desks were inherently minimum-phase.",
  whenToUse: "Mastering and parallel EQ paths sometimes use linear-phase; tracking and transients usually prefer minimum-phase.",
  commonConfusion: "Linear-phase is not automatically ‘higher quality’—on low-frequency cuts it can smear kicks with audible pre-echo.",
  viz: "freq-response",
  parameters: [
    { id: "freq", label: "Frequency", kind: "float", unit: "Hz", min: 20, max: 20000, step: 1, default: 2500 },
    { id: "gain", label: "Gain", kind: "float", unit: "dB", min: -24, max: 24, step: 0.1, default: 6 },
    { id: "q", label: "Q", kind: "float", unit: "", min: 0.1, max: 20, step: 0.1, default: 2 },
    {
      id: "phaseMode",
      label: "Phase mode",
      kind: "enum",
      default: "minimum",
      options: [
        { value: "minimum", label: "Minimum-phase (phase rotates)" },
        { value: "linear", label: "Linear-phase (flat 0° phase)" },
      ],
    },
  ],
  audition: "biquad-peaking",
}));

// —— Dynamics ——
add(term({
  id: "compressor",
  name: "Compressor",
  category: "dynamics",
  summary: "Automatically reduces level when the signal exceeds a threshold.",
  plainMeaning: "Turns down peaks above the threshold by the chosen ratio, then lets you add makeup gain so quiet and loud passages sit closer together.",
  history: "Broadcast and recording from the mid-20th century used leveling amplifiers (LA-2A, 1176) to tame dynamic range before digital plugins.",
  whenToUse: "Control vocal peaks, glue a drum or mix bus, or shape transient punch with attack/release.",
  commonConfusion: "Compression reduces dynamic range above threshold; limiting is a high-ratio special case.",
  viz: "envelope",
  parameters: dynParams,
  audition: "compressor",
  exports: {
    obs: {
      filter: "compressor_filter",
      ratio: "{ratio}",
      threshold: "{threshold}",
      attack_time: "{attack}",
      release_time: "{release}",
      output_gain: "{makeup}",
    },
  },
}));

add(term({
  id: "limiter",
  name: "Limiter",
  category: "dynamics",
  summary: "High-ratio compressor that holds peaks under a strict ceiling.",
  plainMeaning: "Acts like a brick wall at the ceiling level. Pushing input drive raises loudness into the ceiling while preventing output peaks from crossing it.",
  history: "Broadcast transmitters and vinyl cutting lathes required peak protection; brickwall limiters later became mastering staples.",
  whenToUse: "Catch peaks before digital clipping, set mastering ceilings, or protect live PA speakers.",
  commonConfusion: "A limiter still distorts if driven too hard—it protects the ceiling, not infinite headroom.",
  viz: "envelope",
  parameters: [
    { id: "ceiling", label: "Ceiling", kind: "float", unit: "dB", min: -24, max: 0, step: 0.5, default: -8 },
    { id: "drive", label: "Input drive", kind: "float", unit: "dB", min: 0, max: 18, step: 0.5, default: 6 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 10, max: 500, step: 5, default: 60 },
  ],
  audition: "limiter",
  exports: {
    obs: {
      filter: "limiter_filter",
      threshold: "{ceiling}",
      release_time: "{release}",
    },
  },
}));

add(term({
  id: "expander",
  name: "Expander",
  category: "dynamics",
  summary: "Increases dynamic range by turning down signals below a threshold.",
  plainMeaning: "Quiet passages below the threshold are pushed quieter proportionally to the ratio—like a gentle noise gate that avoids hard on/off chopping.",
  history: "Noise reduction systems (dbx, Dolby) and console dynamics modules paired downward expanders with compressors.",
  whenToUse: "Reduce room tone or mic bleed between phrases smoothly without harsh gating.",
  commonConfusion: "A downward expander attenuates below threshold (the opposite side of the transfer curve from a compressor).",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -50, max: -5, step: 0.5, default: -24 },
    { id: "ratio", label: "Ratio", kind: "float", unit: ":1", min: 1, max: 10, step: 0.1, default: 3 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 1, max: 100, step: 1, default: 10 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 20, max: 1000, step: 10, default: 150 },
  ],
  audition: "expander",
  exports: {
    obs: {
      filter: "expander_filter",
      ratio: "{ratio}",
      threshold: "{threshold}",
      attack_time: "{attack}",
      release_time: "{release}",
    },
  },
}));

add(term({
  id: "gate",
  name: "Noise gate",
  aliases: ["gate"],
  category: "dynamics",
  summary: "Mutes or heavily attenuates audio when level falls below a threshold.",
  plainMeaning: "Acts like an automatic mute switch: when level drops below the threshold, the gate closes down to the range floor; when signal crosses back above, it snaps open.",
  history: "Live drums and high-gain guitar rigs relied on hardware noise gates to kill bleed and hum between hits.",
  whenToUse: "Suppress drum bleed, amp hiss, or keyboard/room noise between spoken phrases.",
  commonConfusion: "Setting threshold too high chops quiet consonants and natural decay tails.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -60, max: -2, step: 0.5, default: -22 },
    { id: "range", label: "Floor / range", kind: "float", unit: "dB", min: -60, max: 0, step: 1, default: -48 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 1, max: 100, step: 1, default: 5 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 20, max: 1000, step: 10, default: 180 },
  ],
  audition: "gate",
  exports: {
    obs: {
      filter: "noise_gate_filter",
      open_threshold: "{threshold}",
      close_threshold: "{threshold}",
      attack_time: "{attack}",
      hold_time: 100,
      release_time: "{release}",
    },
  },
}));

add(term({
  id: "ducking",
  name: "Ducking",
  aliases: ["auto-duck", "voice-over duck"],
  category: "dynamics",
  summary: "One signal’s presence automatically turns another signal down.",
  plainMeaning: "Music ducks under speech: a simulated voice cadence triggers gain reduction by the duck depth, then smoothly recovers at the release time.",
  history: "Radio voice-over consoles and broadcast paging invented automatic duckers so announcers stayed clear over music beds.",
  whenToUse: "Podcasts, streams, announcements, and voice-overs where speech must stay intelligible over music.",
  commonConfusion: "Ducking is the goal; sidechain compression or a dedicated ducker is the mechanism.",
  viz: "envelope",
  parameters: [
    { id: "depth", label: "Duck depth", kind: "float", unit: "dB", min: 0, max: 24, step: 0.5, default: 12 },
    { id: "rate", label: "Voice cadence", kind: "float", unit: "Hz", min: 0.2, max: 2.0, step: 0.1, default: 0.6 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 5, max: 200, step: 5, default: 20 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 50, max: 1500, step: 10, default: 350 },
  ],
  audition: "ducking",
  exports: {
    obs: {
      note: "In OBS Studio, add a Compressor filter to the music source and set Sidechain/Ducking Source to your microphone.",
    },
  },
}));

add(term({
  id: "sidechain",
  name: "Sidechain",
  category: "dynamics",
  summary: "A detector path that listens to a different signal than the one being processed.",
  plainMeaning: "The compressor watches a separate key signal (here a rhythmic four-on-the-floor kick pulse) to pump the processed track’s volume in time with the tempo.",
  history: "Hardware compressors exposed ‘key’ or ‘sidechain insert’ jacks for de-essing and broadcast ducking before EDM made kick-driven pumping famous.",
  whenToUse: "Kick-ducks-bass pumping, voice-over ducking, or frequency-selective de-essing.",
  commonConfusion: "Sidechain is the control routing path, not a genre or a single preset sound.",
  viz: "envelope",
  parameters: [
    { id: "depth", label: "Pump depth", kind: "float", unit: "dB", min: 0, max: 24, step: 0.5, default: 12 },
    { id: "tempo", label: "Key tempo", kind: "int", unit: "BPM", min: 60, max: 180, step: 1, default: 120 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 1, max: 100, step: 1, default: 5 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 30, max: 800, step: 10, default: 220 },
  ],
  audition: "sidechain",
}));

add(term({
  id: "threshold",
  name: "Threshold",
  category: "dynamics",
  summary: "Level where dynamics processing starts acting.",
  plainMeaning: "The dividing line in dBFS: a compressor acts on audio louder than the threshold, while a gate or expander acts on audio quieter than it.",
  history: "Standard control on leveling amplifiers and VCA dynamics processors since the 1960s.",
  whenToUse: "Dial threshold down until the processor catches only the peaks (or noise floor) you intend.",
  commonConfusion: "Threshold alone does nothing if ratio is 1:1 or depth/range is 0 dB.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -60, max: 0, step: 0.5, default: -24 },
  ],
  audition: "compressor",
}));

add(term({
  id: "ratio",
  name: "Ratio",
  category: "dynamics",
  summary: "How strongly levels above threshold are reduced.",
  plainMeaning: "At 4:1, every 4 dB crossing the threshold is squashed down to 1 dB at the output. Higher ratios flatten dynamics more aggressively.",
  history: "VCA and FET compressor front panels (like the 1176’s 4/8/12/20 buttons) standardized ratio switches.",
  whenToUse: "Gentle mix glue (1.5:1–3:1), vocal leveling (4:1–6:1), or heavy limiting (10:1+).",
  commonConfusion: "Ratio only applies to the portion of signal exceeding threshold—not the whole signal.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -60, max: 0, step: 0.5, default: -24 },
    { id: "ratio", label: "Ratio", kind: "float", unit: ":1", min: 1, max: 20, step: 0.5, default: 6 },
  ],
  audition: "compressor",
}));

add(term({
  id: "attack-release",
  name: "Attack / release",
  category: "dynamics",
  summary: "How fast dynamics processing engages and recovers.",
  plainMeaning: "Attack controls how quickly gain reduction clamps down after a peak crosses threshold; release controls how quickly gain returns to normal afterward.",
  history: "Timing constants define the ‘character’ of classic optical, FET, and VCA compressors as much as the gain element itself.",
  whenToUse: "Use slower attack to let drum punch slip through, or fast attack to catch sharp peaks; tune release to the song’s groove.",
  commonConfusion: "Ultra-fast attack and release together can cause audible pumping or low-frequency distortion.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -60, max: 0, step: 0.5, default: -24 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 0.5, max: 200, step: 0.5, default: 10 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 10, max: 2000, step: 10, default: 120 },
  ],
  audition: "compressor",
}));

add(term({
  id: "knee",
  name: "Knee",
  category: "dynamics",
  summary: "Whether compression onset is abrupt (hard) or gradual (soft).",
  plainMeaning: "A 0 dB hard knee switches abruptly to the full ratio right at threshold. Increasing knee width bends the transfer curve smoothly around threshold for transparent leveling.",
  history: "Popularized by dbx ‘OverEasy’ VCA compressors and described in compressor manuals as hard vs soft knee curves.",
  whenToUse: "Soft knee (12–30 dB) for natural vocals and buses; hard knee (0 dB) for tight peak control and limiting.",
  commonConfusion: "Knee shapes the transition around threshold—it does not replace ratio or threshold.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -50, max: 0, step: 0.5, default: -24 },
    { id: "ratio", label: "Ratio", kind: "float", unit: ":1", min: 1, max: 20, step: 0.5, default: 8 },
    { id: "knee", label: "Knee width", kind: "float", unit: "dB", min: 0, max: 40, step: 1, default: 20 },
  ],
  audition: "compressor",
}));

add(term({
  id: "makeup-gain",
  name: "Makeup gain",
  category: "dynamics",
  summary: "Output gain added after compression to restore loudness.",
  plainMeaning: "Compression turns peaks down, making the track quieter overall. Makeup gain lifts the whole post-compressor signal so A/B comparisons match perceived loudness.",
  history: "Always included on studio compressors so engineers could match bypassed and engaged loudness fairly.",
  whenToUse: "Match perceived loudness when toggling bypass so you judge tone and punch, not sheer volume.",
  commonConfusion: "Extra makeup gain fools the ear—louder almost always sounds ‘better’ on first listen even if dynamics got worse.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -50, max: 0, step: 0.5, default: -24 },
    { id: "makeup", label: "Makeup gain", kind: "float", unit: "dB", min: 0, max: 18, step: 0.5, default: 6 },
  ],
  audition: "compressor",
}));

add(term({
  id: "parallel-compression",
  name: "Parallel compression",
  aliases: ["New York compression"],
  category: "dynamics",
  summary: "Blend a heavily compressed copy underneath the dry signal.",
  plainMeaning: "Splits audio into an untouched dry path and a heavily squashed wet path, then mixes them together—keeping crisp transients while adding dense sustain underneath.",
  history: "Associated with New York mix engineers and classic Motown bus techniques for thick, lively drums.",
  whenToUse: "Add weight and sustain to drums, vocals, or a mix bus without crushing initial transient snap.",
  commonConfusion: "Parallel blending lifts quiet detail differently from raising ratio on a single serial insert.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Wet threshold", kind: "float", unit: "dB", min: -50, max: -6, step: 1, default: -32 },
    { id: "ratio", label: "Wet ratio", kind: "float", unit: ":1", min: 2, max: 20, step: 0.5, default: 12 },
    { id: "mix", label: "Wet blend", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 45 },
  ],
  audition: "parallel-compression",
}));

add(term({
  id: "multiband-dynamics",
  name: "Multiband dynamics",
  category: "dynamics",
  summary: "Split the spectrum and compress or limit each band separately.",
  plainMeaning: "Uses crossovers (250 Hz and 3 kHz here) to split low, mid, and high frequency bands, giving each band its own compressor so heavy bass does not duck bright cymbals.",
  history: "Broadcast radio processors (Orban Optimod) and mastering suites made multiband compression standard.",
  whenToUse: "Control intermittent low-end boom or vocal harshness without pumping the rest of the mix.",
  commonConfusion: "More bands are not automatically better—extra crossovers add complexity and can cause phase or balance shifts.",
  viz: "spectrum",
  parameters: [
    { id: "lowThresh", label: "Low thresh", kind: "float", unit: "dB", min: -50, max: 0, step: 1, default: -24 },
    { id: "midThresh", label: "Mid thresh", kind: "float", unit: "dB", min: -50, max: 0, step: 1, default: -20 },
    { id: "highThresh", label: "High thresh", kind: "float", unit: "dB", min: -50, max: 0, step: 1, default: -24 },
    { id: "ratio", label: "Band ratio", kind: "float", unit: ":1", min: 1, max: 12, step: 0.5, default: 6 },
  ],
  audition: "multiband-dynamics",
}));

add(term({
  id: "upward-compression",
  name: "Upward compression",
  category: "dynamics",
  summary: "Raises quieter signals toward a target instead of only cutting peaks.",
  plainMeaning: "Leaves loud peaks above threshold intact while lifting softer passages up toward threshold—reducing dynamic range from the bottom up instead of pushing peaks down.",
  history: "Used in broadcast levelers, OTT-style electronic production, and modern dialogue processors.",
  whenToUse: "Bring out quiet acoustic detail or dialogue whispers without squashing transients.",
  commonConfusion: "Upward compression is not the same as downward compression plus makeup gain, because loud peaks above threshold remain untouched.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Threshold", kind: "float", unit: "dB", min: -48, max: -6, step: 1, default: -24 },
    { id: "amount", label: "Lift amount", kind: "float", unit: "dB", min: 0, max: 18, step: 0.5, default: 10 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 5, max: 150, step: 5, default: 20 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 30, max: 800, step: 10, default: 180 },
  ],
  audition: "upward-compression",
}));

// —— Time & space ——
add(term({
  id: "delay",
  name: "Delay",
  category: "time-space",
  summary: "Distinct echo repeats played back after a chosen time interval.",
  plainMeaning: "Records the incoming audio into a buffer and plays it back after Time ms. Feedback routes part of the echo back into the delay line for decaying repeats.",
  history: "Started with reel-to-reel tape loops in the 1950s, then bucket-brigade analog chips and digital RAM delays.",
  whenToUse: "Add rhythmic space, deepen vocals or guitars without muddying the mix like long reverb.",
  commonConfusion: "Delay produces discrete echoes; reverb blends hundreds of dense reflections into a continuous wash.",
  viz: "waveform",
  parameters: [
    { id: "time", label: "Time", kind: "float", unit: "ms", min: 20, max: 1000, step: 5, default: 260 },
    { id: "feedback", label: "Feedback", kind: "float", unit: "%", min: 0, max: 85, step: 1, default: 35 },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 35 },
  ],
  audition: "delay",
}));

add(term({
  id: "slapback",
  name: "Slapback delay",
  aliases: ["slap echo"],
  category: "time-space",
  summary: "A single short echo with zero feedback, iconic in 1950s rockabilly.",
  plainMeaning: "One tight repeat roughly 60–140 ms behind the dry signal—thickens vocals and guitars without cluttering the track with lingering repeats.",
  history: "Created at Sun Studio by Sam Phillips using the physical spacing between a tape recorder’s record and playback heads.",
  whenToUse: "Vintage vocal thickness, dry-room depth, or snappy guitar presence.",
  commonConfusion: "True slapback has zero (or minimal) feedback—just one crisp ‘slap’, not a long echo trail.",
  viz: "waveform",
  parameters: [
    { id: "time", label: "Time", kind: "float", unit: "ms", min: 40, max: 200, step: 1, default: 95 },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 40 },
  ],
  audition: "slapback",
}));

add(term({
  id: "ping-pong",
  name: "Ping-pong delay",
  aliases: ["stereo alternating delay"],
  category: "time-space",
  summary: "Echo repeats alternate between left and right stereo channels.",
  plainMeaning: "The first echo lands on the left, feeds across into the right channel for the second echo, then bounces back left—creating wide rhythmic stereo motion.",
  history: "Pioneered with dual tape machines and stereo digital rack delays in the late 1970s and 1980s.",
  whenToUse: "Wide stereo synth lines, vocal throws, and headphone-friendly rhythmic depth.",
  commonConfusion: "In mono playback (or on mono speakers), ping-pong collapses into a regular mono delay.",
  viz: "stereo",
  parameters: [
    { id: "time", label: "Time", kind: "float", unit: "ms", min: 40, max: 900, step: 5, default: 280 },
    { id: "feedback", label: "Feedback", kind: "float", unit: "%", min: 0, max: 85, step: 1, default: 45 },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 40 },
  ],
  audition: "ping-pong",
}));

add(term({
  id: "reverb",
  name: "Reverb",
  aliases: ["reverberation"],
  category: "time-space",
  summary: "Simulated room reflections blending early echoes into a dense tail.",
  plainMeaning: "Models how sound bounces off walls, ceiling, and floor until it decays away. Decay controls how long the tail rings (RT60); Mix balances dry presence against room wash.",
  history: "Evolved from physical echo chambers, steel plates (EMT 140), and guitar springs to digital algorithms (Lexicon 224) and convolution.",
  whenToUse: "Place dry recordings in a believable shared space or create lush atmospheric tails.",
  commonConfusion: "Delay gives distinct countable repeats; reverb fuses dense reflections into one continuous ambience.",
  viz: "envelope",
  parameters: [
    { id: "decay", label: "Decay", kind: "float", unit: "s", min: 0.2, max: 6, step: 0.1, default: 2.2 },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 35 },
  ],
  audition: "reverb",
}));

add(term({
  id: "pre-delay",
  name: "Pre-delay",
  category: "time-space",
  summary: "Short silence gap before the reverb tail begins.",
  plainMeaning: "Holds back the reverb onset by tens of milliseconds so the dry voice or transient speaks cleanly before the room reflections bloom behind it.",
  history: "Hardware digital reverbs added pre-delay knobs to mimic the distance from a stage to a hall’s back walls.",
  whenToUse: "Keep lead vocals upfront and intelligible even inside a large, lush reverb.",
  commonConfusion: "Pre-delay delays only the wet reverb onset—it does not add latency to the dry signal.",
  viz: "envelope",
  parameters: [
    { id: "preDelay", label: "Pre-delay", kind: "float", unit: "ms", min: 0, max: 250, step: 5, default: 60 },
    { id: "decay", label: "Decay", kind: "float", unit: "s", min: 0.3, max: 5, step: 0.1, default: 2.0 },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 40 },
  ],
  audition: "reverb",
}));

add(term({
  id: "dry-wet",
  name: "Dry / wet",
  aliases: ["mix", "blend"],
  category: "time-space",
  summary: "Balance between the original unprocessed signal and the effect output.",
  plainMeaning: "0% wet is pure dry source; 100% wet is only the processed effect (here a reverberant echo). Intermediate settings blend both paths in parallel.",
  history: "Every guitar pedal, aux send, and studio rack exposed a Mix or Wet/Dry knob to keep articulation intact.",
  whenToUse: "Set 100% wet on a mixer aux/send bus, or dial 15–50% wet when inserted directly on a track.",
  commonConfusion: "On a parallel aux/send return, leaving dry mixed in causes doubling and unintended volume boosts.",
  viz: "waveform",
  parameters: [
    { id: "mix", label: "Wet mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 50 },
  ],
  audition: "dry-wet",
}));

add(term({
  id: "convolution",
  name: "Convolution",
  aliases: ["IR reverb", "impulse response"],
  category: "time-space",
  summary: "Imprints a recorded or synthetic impulse response onto audio.",
  plainMeaning: "Multiplies your signal’s spectrum by an impulse response (IR)—a short acoustic fingerprint of a room, plate, hall, or speaker cabinet—to recreate its exact timbre and reflections.",
  history: "Digital signal processing and fast FFT algorithms brought real-time convolution reverbs and amp-cab IR loaders to studio workstations in the late 1990s.",
  whenToUse: "Realistic acoustic spaces, vintage hardware plates, or guitar/telephone speaker modeling.",
  commonConfusion: "Convolution captures linear time-invariant responses (rooms, cabinets, EQs) accurately, not nonlinear saturation or compression.",
  viz: "envelope",
  parameters: [
    {
      id: "ir",
      label: "Impulse response",
      kind: "enum",
      default: "hall",
      options: [
        { value: "small-room", label: "Small wood room" },
        { value: "plate", label: "Bright studio plate" },
        { value: "hall", label: "Concert hall" },
        { value: "telephone", label: "Lo-fi speaker / phone" },
      ],
    },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 55 },
  ],
  audition: "convolution",
}));

// —— Pitch & modulation ——
add(term({
  id: "chorus",
  name: "Chorus",
  category: "modulation",
  summary: "Gently detuned, delayed copies thicken and widen a single source.",
  plainMeaning: "Mixes the dry signal with stereo delay lines (~20 ms) whose delay times drift via a slow LFO, producing subtle pitch detuning like several voices playing in unison.",
  history: "Born from 1970s Roland Jazz Chorus amps and Boss CE-1 pedals using analog bucket-brigade delay chips.",
  whenToUse: "Lush clean guitars, warm synth pads, or widening mono backing layers.",
  commonConfusion: "Chorus uses ~15–30 ms delays with little or no feedback; flanger uses much shorter delays (<10 ms) with strong feedback.",
  viz: "waveform",
  parameters: [
    { id: "rate", label: "LFO rate", kind: "float", unit: "Hz", min: 0.1, max: 6, step: 0.1, default: 1.2 },
    { id: "depth", label: "Depth", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 55 },
    { id: "mix", label: "Mix", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 50 },
  ],
  audition: "chorus",
}));

add(term({
  id: "flanger",
  name: "Flanger",
  category: "modulation",
  summary: "Ultra-short modulated delay with feedback creating a sweeping jet whoosh.",
  plainMeaning: "Blends dry audio with a 1–8 ms modulated delay line and feeds it back through itself, carving a moving series of harmonic comb-filter peaks and notches.",
  history: "Named after pressing a thumb on a tape reel’s metal flange to slightly slow one of two synchronized tape machines in 1960s studios.",
  whenToUse: "Dramatic psychedelic sweeps, metallic sheen on drums or synths, and expressive transitions.",
  commonConfusion: "Flanging creates evenly spaced harmonic comb notches; phasing creates fewer, unevenly spaced all-pass notches.",
  viz: "waveform",
  parameters: [
    { id: "rate", label: "LFO rate", kind: "float", unit: "Hz", min: 0.05, max: 4, step: 0.05, default: 0.4 },
    { id: "depth", label: "Depth", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 65 },
    { id: "feedback", label: "Feedback", kind: "float", unit: "%", min: 0, max: 85, step: 1, default: 55 },
  ],
  audition: "flanger",
}));

add(term({
  id: "phaser",
  name: "Phaser",
  category: "modulation",
  summary: "Cascaded all-pass filters sweep notches across the frequency spectrum.",
  plainMeaning: "Runs the signal through four frequency-swept all-pass stages and sums them back with the dry path—where phase flips 180°, frequencies cancel into warm, vocal-like moving notches.",
  history: "Classic 1970s pedals (MXR Phase 90, Small Stone) brought swirling all-pass motion to electric pianos and guitars.",
  whenToUse: "Swirling keyboard motion, funky rhythm guitars, and psychedelic texture.",
  commonConfusion: "A phaser shifts phase with all-pass filters (no delay line), whereas a flanger uses a tiny modulated time delay.",
  viz: "waveform",
  parameters: [
    { id: "rate", label: "LFO rate", kind: "float", unit: "Hz", min: 0.05, max: 5, step: 0.05, default: 0.6 },
    { id: "depth", label: "Sweep depth", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 75 },
    { id: "feedback", label: "Feedback", kind: "float", unit: "%", min: 0, max: 80, step: 1, default: 40 },
  ],
  audition: "phaser",
}));

add(term({
  id: "tremolo",
  name: "Tremolo",
  category: "modulation",
  summary: "Rhythmic amplitude modulation (volume wobble).",
  plainMeaning: "An LFO continuously turns the signal’s volume up and down at the chosen rate and depth without altering its pitch.",
  history: "Built into vintage tube guitar amplifiers (Fender, Vox) and Wurlitzer electric pianos.",
  whenToUse: "Pulsing vintage guitar beds, shimmering keys, or rhythmic gating texture.",
  commonConfusion: "Tremolo modulates volume; vibrato modulates pitch. (Vintage Fender amps famously mislabeled their tremolo knob ‘Vibrato’.)",
  viz: "waveform",
  parameters: [
    { id: "rate", label: "Rate", kind: "float", unit: "Hz", min: 0.5, max: 16, step: 0.1, default: 5 },
    { id: "depth", label: "Depth", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 75 },
  ],
  audition: "tremolo",
}));

add(term({
  id: "vibrato",
  name: "Vibrato",
  category: "modulation",
  summary: "Rhythmic pitch modulation (frequency wobble).",
  plainMeaning: "Modulates a 100% wet short delay line so the Doppler effect bends pitch gently up and down around the note without changing volume.",
  history: "Rooted in string and vocal technique; electronic vibrato arrived via pitch-modulated analog delay pedals and synth LFOs.",
  whenToUse: "Expressive lo-fi tape warble, synth lead expression, or subtle guitar shimmer.",
  commonConfusion: "Vibrato changes pitch; tremolo changes loudness. Mixing dry back into vibrato turns it into chorus.",
  viz: "waveform",
  parameters: [
    { id: "rate", label: "Rate", kind: "float", unit: "Hz", min: 0.5, max: 12, step: 0.1, default: 5.5 },
    { id: "depth", label: "Depth", kind: "float", unit: "%", min: 0, max: 100, step: 1, default: 55 },
  ],
  audition: "vibrato",
}));

add(term({
  id: "pitch-shift",
  name: "Pitch shift",
  aliases: ["transpose", "harmonizer"],
  category: "modulation",
  summary: "Changes musical pitch independently of playback speed.",
  plainMeaning: "Shifts audio up or down in semitones using dual-tap granular delay crossfading while keeping tempo intact—toggle Preserve tempo off to contrast against classic tape speed-up/slow-down.",
  history: "Eventide H910 Harmonizer (1975) brought real-time digital pitch shifting into recording studios.",
  whenToUse: "Vocal harmonies, octave bass layers, sound design, or key-matching samples.",
  commonConfusion: "Simple resampling (Preserve tempo off) changes both pitch and duration; true pitch shifting decouples them at the cost of windowing or formant artifacts.",
  viz: "waveform",
  parameters: [
    { id: "semitones", label: "Shift", kind: "int", unit: "st", min: -12, max: 12, step: 1, default: 5 },
    { id: "preserveSpeed", label: "Preserve tempo", kind: "bool", default: true },
  ],
  audition: "pitch-shift",
}));

add(term({
  id: "autotune",
  name: "Pitch correction (Auto-Tune)",
  aliases: ["pitch correction", "retune"],
  category: "modulation",
  summary: "Detects sung pitch and nudges it toward notes in a chosen musical scale.",
  plainMeaning: "Tracks a gliding vocal-like pitch contour and snaps deviations toward scale degrees—robotic stair-steps near 0 ms retune speed, gentle natural pull at slower speeds. Press Play to audition a gliding melody snapped to the chosen scale.",
  history: "Created by Andy Hildebrand (Antares, 1997) from seismic autocorrelation math; popularized as an overt vocal effect in late-1990s pop and hip-hop.",
  whenToUse: "Transparent vocal intonation polish or intentional hard-tuned vocal styling.",
  commonConfusion: "Pitch correction targets specific scale notes dynamically, whereas a static pitch shifter transposes everything by a fixed interval.",
  viz: "waveform",
  parameters: [
    { id: "retune", label: "Retune speed", kind: "float", unit: "ms", min: 0, max: 100, step: 5, default: 10 },
    {
      id: "scale",
      label: "Target scale",
      kind: "enum",
      default: "major",
      options: [
        { value: "major", label: "C Major" },
        { value: "minor", label: "A Minor" },
        { value: "pentatonic", label: "Pentatonic" },
        { value: "chromatic", label: "Chromatic" },
      ],
    },
  ],
  audition: "autotune",
}));

// —— Utility & routing ——
add(term({
  id: "gain-preamp",
  name: "Gain / preamp",
  aliases: ["trim", "input gain"],
  category: "utility-routing",
  summary: "Input level staging applied before downstream processing.",
  plainMeaning: "Scales signal amplitude cleanly in decibels (+6 dB doubles voltage; −6 dB halves it) so downstream filters and compressors operate in their sweet spot.",
  history: "Every analog mixing console opens with a mic preamp / trim knob at the top of the channel strip.",
  whenToUse: "Set healthy levels before dynamics plugins or match loudness between sources.",
  commonConfusion: "Input gain/trim feeds processors at the start of a chain; channel fader sets output mix level at the end.",
  viz: "waveform",
  parameters: [
    { id: "gain", label: "Gain", kind: "float", unit: "dB", min: -24, max: 18, step: 0.5, default: 0 },
  ],
  audition: "gain",
  exports: {
    equalizerApo: "Preamp: {gain} dB",
    obs: {
      filter: "gain_filter",
      db: "{gain}",
    },
  },
}));

add(term({
  id: "pan",
  name: "Pan",
  aliases: ["panpot", "panoramic potentiometer"],
  category: "utility-routing",
  summary: "Places a mono-compatible signal across the left–right stereo field.",
  plainMeaning: "Sums the source to mono and distributes it between left and right speakers using an equal-power pan law so center does not sound louder than hard left or right.",
  history: "Short for ‘panoramic potentiometer’, invented for Disney’s Fantasia (1940) and standardized on stereo consoles.",
  whenToUse: "Position individual instruments (guitars, percussion, backing vocals) left-to-right in a mix.",
  commonConfusion: "Pan moves a mono source across the stereo image; Balance attenuates one side of an already-stereo track without moving the other side across.",
  viz: "stereo",
  parameters: [
    { id: "pan", label: "Pan", kind: "float", unit: "", min: -100, max: 100, step: 1, default: 0 },
  ],
  audition: "pan",
}));

add(term({
  id: "balance",
  name: "Balance",
  aliases: ["L/R balance"],
  category: "utility-routing",
  summary: "Adjusts relative left/right loudness on a stereo source.",
  plainMeaning: "Turns down the right channel as you lean left (and vice versa) while keeping left audio in the left speaker and right audio in the right speaker.",
  history: "Standard control on stereo hi-fi amplifiers and DAW stereo tracks to compensate for off-center speakers or uneven stereo recordings.",
  whenToUse: "Re-center an lopsided stereo track or headphone pair without collapsing its stereo separation.",
  commonConfusion: "Balance does not move right-channel content into the left speaker—turning Balance hard left simply mutes the right channel.",
  viz: "stereo",
  parameters: [
    { id: "balance", label: "Balance", kind: "float", unit: "", min: -100, max: 100, step: 1, default: 0 },
  ],
  audition: "balance",
}));

add(term({
  id: "phase-invert",
  name: "Phase invert (polarity)",
  aliases: ["polarity flip", "Ø"],
  category: "utility-routing",
  summary: "Flips waveform polarity upside-down (multiplies samples by −1).",
  plainMeaning: "Turns positive waveform peaks negative and vice versa. Flipping both channels sounds identical alone; flipping just one channel reveals dramatic stereo hollowness and mono cancellation.",
  history: "Console polarity switches (marked Ø) fixed miswired XLR cables and bottom snare mics opposing top mics.",
  whenToUse: "Align multi-mic drum kits, dual guitar mics, or fix inverted stereo wiring.",
  commonConfusion: "Polarity inversion is a 180° flip at all frequencies simultaneously—not a time delay (true phase shift varies with frequency).",
  viz: "waveform",
  parameters: [
    { id: "invert", label: "Invert polarity", kind: "bool", default: true },
    {
      id: "channel",
      label: "Channel",
      kind: "enum",
      default: "right",
      options: [
        { value: "right", label: "Right only (audible cancellation)" },
        { value: "both", label: "Both L + R (pure polarity flip)" },
      ],
    },
  ],
  audition: "phase-invert",
  exports: {
    obs: {
      filter: "invert_polarity_filter",
    },
  },
}));

add(term({
  id: "mono-sum",
  name: "Mono sum",
  aliases: ["mono check", "L+R"],
  category: "utility-routing",
  summary: "Combines left and right channels into a single mono signal.",
  plainMeaning: "Averages left and right ((L + R) / 2) and plays the identical mono result to both speakers—immediately exposing phase cancellation or vanished instruments.",
  history: "Studio monitor controllers include a ‘Mono’ button to check AM radio, club PA, and phone-speaker translation.",
  whenToUse: "Verify your mix still holds together on single-speaker phones, smart speakers, and mono PAs.",
  commonConfusion: "Mono sum is not taking only the left channel—it adds both channels together, so out-of-phase stereo differences cancel out.",
  viz: "stereo",
  parameters: [
    { id: "mono", label: "Sum to mono", kind: "bool", default: true },
  ],
  audition: "mono-sum",
}));

add(term({
  id: "stereo-width",
  name: "Stereo width",
  aliases: ["stereo imager", "widener"],
  category: "utility-routing",
  summary: "Narrows toward mono or widens stereo separation via Mid/Side gain.",
  plainMeaning: "0% removes the Side difference completely (pure mono), 100% is the original stereo image, and values above 100% boost the Side component for extra width.",
  history: "Rooted in Alan Blumlein’s 1931 stereo matrixing and later hardware/plugin stereo imagers.",
  whenToUse: "Tighten bass to center or gently open up stereo pads and room mics.",
  commonConfusion: "Stereo width has no effect on a pure mono signal (where L = R, so Side = 0), and over-widening collapses badly in mono.",
  viz: "stereo",
  parameters: [
    { id: "width", label: "Width", kind: "float", unit: "%", min: 0, max: 200, step: 5, default: 150 },
  ],
  audition: "stereo-width",
}));

add(term({
  id: "mid-side",
  name: "Mid / Side (M/S)",
  aliases: ["M/S matrix"],
  category: "utility-routing",
  summary: "Encodes stereo as center sum (Mid) plus left–right difference (Side).",
  plainMeaning: "Transforms L/R into Mid = (L + R)/2 (everything shared in the center) and Side = (L − R)/2 (everything panned wide), lets you adjust each independently, then decodes back to L/R.",
  history: "Invented by Alan Blumlein in 1931 and used in FM stereo radio, vinyl cutting, and mastering EQ.",
  whenToUse: "Solo the Side channel to inspect stereo width, cut center vocal mud, or trim wide cymbals independently.",
  commonConfusion: "‘Mid’ means center stereo image—not midrange frequencies (500 Hz–2 kHz).",
  viz: "stereo",
  parameters: [
    { id: "midGain", label: "Mid gain", kind: "float", unit: "dB", min: -24, max: 12, step: 0.5, default: 0 },
    { id: "sideGain", label: "Side gain", kind: "float", unit: "dB", min: -24, max: 12, step: 0.5, default: 3 },
  ],
  audition: "mid-side",
}));

add(term({
  id: "mute-solo",
  name: "Mute / solo",
  category: "utility-routing",
  summary: "Silences a channel or isolates it for focused listening.",
  plainMeaning: "Mute cuts one channel out of the mix; Solo mutes every other channel so you can inspect that band or track in isolation. Try muting or soloing Lows, Mids, or Highs on the playing sample.",
  history: "Standard illuminated switches beside every fader on analog studio and live consoles.",
  whenToUse: "Audition clicks, noise, or EQ moves on one track, then un-solo to judge in full mix context.",
  commonConfusion: "Solo-in-place changes the main mix output, whereas PFL (Pre-Fader Listen) solos only in the engineer’s headphones.",
  viz: "conceptual",
  parameters: [
    {
      id: "mode",
      label: "Channel state",
      kind: "enum",
      default: "solo-mids",
      options: [
        { value: "normal", label: "All channels (Normal)" },
        { value: "mute-bass", label: "Mute Lows (<250 Hz)" },
        { value: "solo-bass", label: "Solo Lows (<250 Hz)" },
        { value: "mute-mids", label: "Mute Mids (250 Hz–2.5 kHz)" },
        { value: "solo-mids", label: "Solo Mids (250 Hz–2.5 kHz)" },
        { value: "mute-highs", label: "Mute Highs (>2.5 kHz)" },
        { value: "solo-highs", label: "Solo Highs (>2.5 kHz)" },
      ],
    },
  ],
  audition: "mute-solo",
}));

add(term({
  id: "bus-aux",
  name: "Bus / aux / send / return",
  aliases: ["submix", "FX send"],
  category: "utility-routing",
  summary: "Routing paths for grouping tracks and sharing effects across channels.",
  plainMeaning: "A Bus sums multiple tracks together (like a Drum Bus) for collective processing. An Aux Send splits a copy from channels to a shared Return (like one reverb serving five vocals).",
  history: "Copper summing buses inside analog mixing desks gave the architecture its name.",
  whenToUse: "Group instruments for bus compression, build separate headphone cue mixes, or share one reverb across a mix.",
  commonConfusion: "Routing to a Bus moves the whole track’s output; an Aux Send taps a parallel copy while the dry track keeps going.",
  viz: "conceptual",
  parameters: [],
  audition: "none",
  stub: true,
}));

add(term({
  id: "insert",
  name: "Insert",
  category: "utility-routing",
  summary: "Serial processor placed directly inline in a channel’s signal path.",
  plainMeaning: "Breaks open a channel’s signal chain so 100% of the audio flows through the EQ, gate, or compressor before continuing to the fader.",
  history: "On analog consoles, insert jacks used TRS send/return cables to patch outboard EQs and compressors directly into one strip.",
  whenToUse: "Corrective EQ, noise gates, and standard channel compression where you want the whole signal processed.",
  commonConfusion: "An insert processes the signal in series (inline), whereas an aux send processes a parallel copy.",
  viz: "conceptual",
  parameters: [],
  audition: "none",
  stub: true,
}));

add(term({
  id: "dither",
  name: "Dither",
  category: "utility-routing",
  summary: "Tiny shaped noise added when reducing bit depth to prevent harsh quantization distortion.",
  plainMeaning: "When truncating audio down to low bit depth, rounding errors create correlated buzz on quiet fade-outs. Toggle TPDF dither on/off at 4-bit to hear harsh quantization buzz turn into smooth, steady hiss.",
  history: "Borrowed from WWII mechanical computers and formalized for digital audio in the 1970s–1980s.",
  whenToUse: "Apply once at the very final export step when lowering bit depth (e.g. 24-bit master to 16-bit WAV).",
  commonConfusion: "You do not need dither when staying in 32-bit float or keeping the same bit depth—only when reducing integer bit depth.",
  viz: "waveform",
  parameters: [
    {
      id: "bits",
      label: "Target bit depth",
      kind: "enum",
      default: 4,
      options: [
        { value: 8, label: "8-bit (subtle)" },
        { value: 6, label: "6-bit (clear)" },
        { value: 4, label: "4-bit (dramatic)" },
      ],
    },
    { id: "dither", label: "TPDF dither", kind: "bool", default: true },
  ],
  audition: "dither",
}));

add(term({
  id: "sample-rate",
  name: "Sample rate",
  aliases: ["Fs", "44.1 kHz", "48 kHz"],
  category: "utility-routing",
  summary: "How many amplitude snapshots per second represent an audio waveform.",
  plainMeaning: "Measured in Hz (commonly 44.1 kHz or 48 kHz). By the Nyquist theorem, a sample rate captures frequencies up to half its rate. Lower the rate to hear highs roll off at Nyquist—or turn off Anti-alias to hear metallic aliasing foldback.",
  history: "44.1 kHz originated from Sony’s video-tape PCM adapters and CD red-book specs; 48 kHz became the broadcast and film standard.",
  whenToUse: "Match your interface, DAW, and OBS to one consistent sample rate (usually 48 kHz for video/streaming) to avoid resampling glitches.",
  commonConfusion: "Higher sample rates (96/192 kHz) extend ultrasonic frequency bandwidth, not dynamic range—dynamic range is governed by bit depth.",
  viz: "waveform",
  parameters: [
    {
      id: "rate",
      label: "Sample rate",
      kind: "enum",
      default: 8000,
      options: [
        { value: 48000, label: "48 kHz (studio · 24 kHz Nyquist)" },
        { value: 22050, label: "22.05 kHz (11 kHz Nyquist)" },
        { value: 11025, label: "11 kHz (lo-fi · 5.5 kHz Nyquist)" },
        { value: 8000, label: "8 kHz (phone · 4 kHz Nyquist)" },
        { value: 4000, label: "4 kHz (heavy loss / aliasing)" },
      ],
    },
    { id: "antiAlias", label: "Anti-alias filter", kind: "bool", default: true },
  ],
  audition: "sample-rate",
}));

add(term({
  id: "bit-depth",
  name: "Bit depth",
  aliases: ["word length", "16-bit", "24-bit", "32-bit float"],
  category: "utility-routing",
  summary: "Number of bits storing each sample’s amplitude precision.",
  plainMeaning: "Sets the number of amplitude steps (2^N levels) and noise floor (~6 dB per bit): 16-bit gives ~96 dB, 24-bit gives ~144 dB. Drop bit depth here to hear quantization noise rise as fewer levels remain.",
  history: "Progressed from 16-bit CD audio to 24-bit studio converters and 32/64-bit floating-point DAW engines.",
  whenToUse: "Record and mix at 24-bit or 32-bit float for generous headroom; deliver 16-bit or 24-bit masters as required.",
  commonConfusion: "Bit depth does not make normal 16/24-bit audio ‘stair-stepped’ at playback—DAC reconstruction filters output smooth waves; bit depth sets the quantization noise floor.",
  viz: "waveform",
  parameters: [
    {
      id: "bits",
      label: "Bit depth",
      kind: "enum",
      default: 6,
      options: [
        { value: 16, label: "16-bit (65,536 levels · ~96 dB)" },
        { value: 12, label: "12-bit (4,096 levels · ~72 dB)" },
        { value: 8, label: "8-bit (256 levels · ~48 dB)" },
        { value: 6, label: "6-bit (64 levels · ~36 dB)" },
        { value: 4, label: "4-bit (16 levels · ~24 dB)" },
        { value: 3, label: "3-bit (8 levels · ~18 dB)" },
      ],
    },
  ],
  audition: "bit-depth",
}));

add(term({
  id: "latency",
  name: "Latency",
  aliases: ["round-trip delay"],
  category: "utility-routing",
  summary: "Total time delay through the digital audio chain.",
  plainMeaning: "Sum of ADC/DAC conversion, audio buffer size, and plugin look-ahead between making a sound and hearing it back. Sweep latency with dry+delayed monitoring enabled to feel why >20 ms throws off live performers.",
  history: "Became a daily concern as computer DAWs replaced near-zero-latency analog tape paths in the 1990s.",
  whenToUse: "Keep round-trip latency under ~10 ms when recording vocals or instruments live; latency matters far less during mixing.",
  commonConfusion: "Buffer size is only part of latency—heavy look-ahead plugins can add 50–100 ms even with a tiny interface buffer.",
  viz: "waveform",
  parameters: [
    { id: "delayMs", label: "Round-trip delay", kind: "float", unit: "ms", min: 0, max: 150, step: 5, default: 45 },
    { id: "directMonitor", label: "Compare dry + delayed", kind: "bool", default: true },
  ],
  audition: "latency",
}));

add(term({
  id: "buffering",
  name: "Buffering",
  aliases: ["buffer size", "block size"],
  category: "utility-routing",
  summary: "Chunk size of samples processed at once—trading CPU stability against latency.",
  plainMeaning: "Small buffers (64–128 samples) deliver low latency for live monitoring but stress the CPU; larger buffers (512–2048 samples) give plugins more time per block while adding round-trip delay.",
  history: "Core design trade-off of packetized computer audio drivers (ASIO, Core Audio, PipeWire, WASAPI).",
  whenToUse: "Drop buffer size while tracking live instruments; raise it while mixing large plugin-heavy sessions.",
  commonConfusion: "Raising buffer size never lowers audio quality—it only increases monitoring delay while preventing clicks and dropouts.",
  viz: "waveform",
  parameters: [
    {
      id: "bufferSize",
      label: "Buffer size (48 kHz)",
      kind: "enum",
      default: 512,
      options: [
        { value: 64, label: "64 samples (2.7 ms RT · tight CPU)" },
        { value: 128, label: "128 samples (5.3 ms RT)" },
        { value: 256, label: "256 samples (10.7 ms RT)" },
        { value: 512, label: "512 samples (21.3 ms RT)" },
        { value: 1024, label: "1024 samples (42.7 ms RT)" },
        { value: 2048, label: "2048 samples (85.3 ms RT · safe CPU)" },
      ],
    },
  ],
  audition: "buffering",
}));

// —— Metering & analysis (live real-time AnalyserNode meters!) ——
add(term({
  id: "peak",
  name: "Peak",
  aliases: ["sample peak", "dBFS"],
  category: "metering",
  summary: "Instantaneous maximum sample amplitude reading in dBFS.",
  plainMeaning: "Tracks the single highest digital sample value at each instant (0 dBFS is full scale). Press Play to watch live L/R sample peak bars with peak-hold markers.",
  history: "Fast digital peak meters replaced slower analog VU needles once digital clipping became unforgiving above 0 dBFS.",
  whenToUse: "Ensure recordings and buses never hit 0 dBFS digital clipping.",
  commonConfusion: "Peak measures momentary voltage spikes, not perceived loudness—a snappy snare can peak at −1 dBFS yet sound quieter than a thick −10 dBFS synth.",
  viz: "waveform",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "rms",
  name: "RMS",
  aliases: ["root mean square"],
  category: "metering",
  summary: "Time-averaged power level—much closer to perceived loudness than peak.",
  plainMeaning: "Computes the root-mean-square average over a short time window (~300 ms), smoothing away brief spikes to show sustained energy. Press Play to compare live RMS against peak.",
  history: "Analog VU meters approximated RMS behavior mechanically; digital RMS meters brought calibrated dBFS averaging to DAWs.",
  whenToUse: "Judge body, sustain, and approximate mix energy alongside peak headroom.",
  commonConfusion: "RMS treats all frequencies equally (unweighted), whereas LUFS adds K-weighting for human hearing sensitivity.",
  viz: "waveform",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "lufs",
  name: "LUFS / LKFS",
  aliases: ["loudness units", "EBU R128", "ITU-R BS.1770"],
  category: "metering",
  summary: "Perceptually weighted broadcast loudness units (ITU-R BS.1770 family).",
  plainMeaning: "Applies K-weighting (high-shelf emphasis + low-frequency roll-off) to match human ear sensitivity, producing momentary, short-term, and integrated loudness. Press Play for a live momentary/short-term estimate.",
  history: "Standardized by ITU-R BS.1770 and EBU R128 (2010) to end TV commercial loudness wars and later adopted by streaming platforms.",
  whenToUse: "Target broadcast (−23 / −24 LUFS), podcast (−16 LUFS), or streaming loudness (−14 LUFS) consistently.",
  commonConfusion: "LUFS and LKFS are numerically identical (1 LU = 1 dB); European standards say LUFS while North American ATSC says LKFS.",
  viz: "waveform",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "true-peak",
  name: "True peak",
  aliases: ["dBTP", "inter-sample peak"],
  category: "metering",
  summary: "Estimates inter-sample peaks after analog reconstruction (dBTP).",
  plainMeaning: "Even if no individual digital sample exceeds 0 dBFS, the smooth analog wave reconstructed between adjacent samples can overshoot 0 dBTP and clip DACs or MP3/AAC encoders. Press Play to watch live oversampled true-peak vs sample-peak readings.",
  history: "Formalized alongside ITU-R BS.1770 using 4× oversampling to catch inter-sample clipping in hot masters.",
  whenToUse: "Keep mastered exports at or below −1.0 dBTP so lossy codecs (AAC/MP3/Opus) do not clip.",
  commonConfusion: "A standard sample peak meter can read −0.1 dBFS while true peak actually clips at +0.8 dBTP.",
  viz: "waveform",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "spectrum",
  name: "Spectrum analyzer",
  aliases: ["RTA", "FFT analyzer"],
  category: "metering",
  summary: "Live level-versus-frequency display across the audible band.",
  plainMeaning: "Uses a Fast Fourier Transform (FFT) to break audio into frequency bins from 20 Hz to 20 kHz in real time. Press Play to inspect the sample’s live spectral balance.",
  history: "Hardware real-time analyzers (RTAs) used banks of bandpass filters before digital FFT analyzers became standard in every DAW.",
  whenToUse: "Spot hidden sub-bass rumble, resonant peaks, or tonal gaps you might miss on small speakers.",
  commonConfusion: "Flat pink noise slopes down on linear-frequency FFTs unless tilt-compensated; always trust your ears alongside the graph.",
  viz: "spectrum",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "spectrogram",
  name: "Spectrogram",
  aliases: ["sonogram", "waterfall"],
  category: "metering",
  summary: "Time-versus-frequency intensity map showing how harmonics evolve.",
  plainMeaning: "Plots time along the horizontal axis, frequency vertically, and brightness/color as energy—revealing clicks, hum lines, speech formants, and cymbal decay. Press Play to watch the live scrolling spectrogram.",
  history: "Developed at Bell Labs in the 1940s for speech research and now essential in audio repair (iZotope RX) and acoustics.",
  whenToUse: "Locate brief clicks, constant mains hum harmonics, or frequency-sweeping artifacts visually.",
  commonConfusion: "A spectrum analyzer shows one instant’s snapshot; a spectrogram keeps a scrolling history of how frequencies change over time.",
  viz: "spectrum",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "correlation",
  name: "Stereo correlation",
  aliases: ["phase meter", "phase correlation"],
  category: "metering",
  summary: "Measures how similar left and right channels are, from −1 to +1.",
  plainMeaning: "+1 means left and right are identical (pure mono); 0 means wide uncorrelated stereo; negative values toward −1 mean out-of-phase audio that will cancel when summed to mono. Press Play for a live correlation meter.",
  history: "Broadcast consoles and mastering suites paired correlation meters with vectorscopes to catch mono-incompatible mixes before air.",
  whenToUse: "Check wide synths, reverbs, and stereo mics to make sure correlation stays mostly positive (+0.2 to +1).",
  commonConfusion: "A reading around +0.5 is healthy wide stereo—you do not want +1 everywhere (that would be mono), only to avoid sustained negative readings.",
  viz: "stereo",
  parameters: [],
  audition: "meter",
}));

add(term({
  id: "crest-factor",
  name: "Crest factor",
  aliases: ["peak-to-RMS", "PSR"],
  category: "metering",
  summary: "Difference in dB between peak level and average RMS level.",
  plainMeaning: "Measures punch and transient headroom: a snappy acoustic drum hit has a high crest factor (14–20 dB), while a heavily squashed master drops to 4–8 dB. Press Play to watch live peak-to-RMS crest factor.",
  history: "Derived from electrical waveform analysis and adopted in mastering to diagnose over-compression.",
  whenToUse: "Check whether limiting or bus compression has flattened all transient life out of a mix.",
  commonConfusion: "A low crest factor is not ‘louder quality’—crushing crest factor too low makes music fatiguing and lifeless.",
  viz: "waveform",
  parameters: [],
  audition: "meter",
}));

// —— Broadcast, live & OBS ——
add(term({
  id: "noise-suppression",
  name: "Noise suppression",
  aliases: ["denoise", "RNNoise", "Speex"],
  category: "broadcast-live",
  summary: "Estimates and subtracts stationary or ML-detected background noise.",
  plainMeaning: "Separates steady fan rumble, 60 Hz hum, and mic hiss from the main signal. Dial up Simulated fan/hiss and sweep Suppression (or toggle Effect Bypassed/Engaged) to hear stationary noise cleaning in action.",
  history: "Telecom codecs and VoIP pioneered real-time speech denoisers; OBS Studio bundled Speex and RNNoise directly into audio filters.",
  whenToUse: "Clean untreated rooms on livestreams, calls, and voice chat before gating or compression.",
  commonConfusion: "Noise suppression removes noise even while you talk; a noise gate only mutes silence between words.",
  viz: "spectrum",
  parameters: [
    { id: "roomNoise", label: "Simulated fan/hiss", kind: "float", unit: "%", min: 0, max: 100, step: 5, default: 65 },
    { id: "reduction", label: "Suppression", kind: "float", unit: "%", min: 0, max: 100, step: 5, default: 80 },
  ],
  audition: "noise-suppression",
  exports: {
    obs: {
      filter: "noise_suppress_filter",
      method: "rnnoise",
    },
  },
}));

add(term({
  id: "noise-gate-live",
  name: "Noise gate (live/OBS)",
  aliases: ["mic gate", "OBS gate"],
  category: "broadcast-live",
  summary: "Voice-tuned noise gate configured for microphones on streams and calls.",
  plainMeaning: "Mutes an idle microphone below the threshold so keyboard clicks and room tone disappear between sentences, with fast attack so opening syllables stay crisp.",
  history: "Live broadcast desks and OBS Studio standardized open/close hysteresis thresholds plus hold time to stop speech gates from chattering.",
  whenToUse: "Keep a desktop mic quiet whenever you stop speaking on a stream or call.",
  commonConfusion: "If the gate opens abruptly on a loud room floor, background hiss rushes in behind every word—pair mild noise suppression before the gate.",
  viz: "envelope",
  parameters: [
    { id: "threshold", label: "Open threshold", kind: "float", unit: "dB", min: -60, max: -5, step: 0.5, default: -28 },
    { id: "range", label: "Floor / range", kind: "float", unit: "dB", min: -60, max: 0, step: 1, default: -54 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 1, max: 100, step: 1, default: 5 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 20, max: 1000, step: 10, default: 160 },
  ],
  audition: "gate",
  exports: {
    obs: {
      filter: "noise_gate_filter",
      open_threshold: "{threshold}",
      close_threshold: "{threshold}",
      attack_time: "{attack}",
      hold_time: 150,
      release_time: "{release}",
    },
  },
}));

add(term({
  id: "duck-under-voice",
  name: "Duck under voice",
  aliases: ["stream ducking", "broadcast ducker"],
  category: "broadcast-live",
  summary: "Practical ducking of game or music audio whenever a host speaks.",
  plainMeaning: "Lowers background music automatically during speech bursts and brings it smoothly back up during pauses so viewers never fight to hear commentary.",
  history: "Standard in talk radio and live commentary desks; in OBS Studio it is wired via a Compressor filter’s Sidechain/Ducking Source.",
  whenToUse: "Livestreams, tutorials, and co-hosted podcasts with background music or game audio.",
  commonConfusion: "Overly fast release makes music surge awkwardly between every breath—400–700 ms release sounds far more natural for speech.",
  viz: "envelope",
  parameters: [
    { id: "depth", label: "Duck depth", kind: "float", unit: "dB", min: 0, max: 24, step: 0.5, default: 12 },
    { id: "rate", label: "Speech cadence", kind: "float", unit: "Hz", min: 0.2, max: 1.5, step: 0.1, default: 0.5 },
    { id: "attack", label: "Attack", kind: "float", unit: "ms", min: 5, max: 150, step: 5, default: 15 },
    { id: "release", label: "Release", kind: "float", unit: "ms", min: 100, max: 1500, step: 25, default: 500 },
  ],
  audition: "ducking",
  exports: {
    obs: {
      note: "Add a Compressor filter to your Desktop/Music source in OBS and pick your Mic as Sidechain/Ducking Source.",
    },
  },
}));

add(term({
  id: "vst-host",
  name: "VST / plugin host",
  aliases: ["VST2", "VST3", "CLAP", "AU"],
  category: "broadcast-live",
  summary: "Application or wrapper that loads third-party audio effect plugins.",
  plainMeaning: "Provides audio buffers, parameter automation, and a UI window so modular third-party EQs, compressors, and instruments can run inside a DAW, OBS, or Equalizer APO.",
  history: "Steinberg introduced VST in 1996 (Cubase); Audio Units (macOS), LV2 (Linux), and CLAP later joined the plugin ecosystem.",
  whenToUse: "When built-in host filters are too basic and you need specialized EQs, limiters, or restoration plugins.",
  commonConfusion: "OBS Studio supports VST2 plugins per audio source, not VST3 natively; Equalizer APO also loads VST2 system-wide.",
  viz: "conceptual",
  parameters: [],
  audition: "none",
  stub: true,
}));

add(term({
  id: "apo",
  name: "APO (Audio Processing Object)",
  aliases: ["Windows APO", "Equalizer APO"],
  category: "broadcast-live",
  summary: "Windows user-mode audio effect injected into the OS audio engine.",
  plainMeaning: "Runs inside Windows Audio Engine per playback or capture device, applying EQ, preamp, or convolution across every app system-wide with very low latency.",
  history: "Introduced with Windows Vista’s WASAPI audio stack; Equalizer APO turned it into an open, text-configurable power tool.",
  whenToUse: "Headphone EQ profiles (AutoEq), room correction, or system-wide microphone filtering on Windows.",
  commonConfusion: "An APO is a Windows OS audio hook, not a standalone DAW; WASAPI Exclusive mode bypasses APOs completely.",
  viz: "conceptual",
  parameters: [],
  audition: "none",
  stub: true,
}));

add(term({
  id: "loudness-norm",
  name: "Loudness normalization",
  aliases: ["LUFS target", "ReplayGain"],
  category: "broadcast-live",
  summary: "Adjusts overall playback gain so different tracks or streams hit one loudness target.",
  plainMeaning: "Measures integrated loudness in LUFS and shifts the entire file’s volume up or down uniformly to match broadcast (−24 LUFS), podcast (−16 LUFS), or streaming (−14 LUFS) targets without altering internal dynamics.",
  history: "Evolved from ReplayGain (2001) and EBU R128 into platform normalization across YouTube (−14 LUFS), Spotify (−14 LUFS), and Apple Music (−16 LUFS).",
  whenToUse: "Prepare podcasts, videos, and playlists so listeners never reach for the volume knob between items.",
  commonConfusion: "Loudness normalization turns volume up or down uniformly—unlike peak normalization (which only looks at the single highest sample) and unlike compression (which changes internal dynamics).",
  viz: "waveform",
  parameters: [
    {
      id: "targetLufs",
      label: "Target loudness",
      kind: "enum",
      default: -14,
      options: [
        { value: -24, label: "−24 LUFS (Broadcast TV / EBU)" },
        { value: -16, label: "−16 LUFS (Podcast / Apple)" },
        { value: -14, label: "−14 LUFS (YouTube / Spotify)" },
        { value: -9, label: "−9 LUFS (Loud club master)" },
      ],
    },
  ],
  audition: "loudness-norm",
}));

add(term({
  id: "monitor-vs-program",
  name: "Monitor vs program",
  aliases: ["cue mix", "OBS monitoring"],
  category: "broadcast-live",
  summary: "Separates what the operator hears in headphones from what the audience hears.",
  plainMeaning: "Monitor (cue) feeds your headphones so you hear private cues/alerts; Program is the clean feed sent to viewers. Switch buses below—including the classic miswired ‘Monitor + Desktop’ echo loop.",
  history: "Core broadcast-desk split between Control Room Monitor and Program Out buses.",
  whenToUse: "Configure OBS Audio Monitoring (‘Monitor Only’, ‘Monitor and Output’, ‘Monitor Off’) without causing double-audio echo.",
  commonConfusion: "Enabling ‘Monitor and Output’ on a source whose monitor device is also captured by Desktop Audio creates an instant echo loop for viewers.",
  viz: "conceptual",
  parameters: [
    {
      id: "routing",
      label: "Listening bus",
      kind: "enum",
      default: "monitor",
      options: [
        { value: "program", label: "Program out (Clean audience feed)" },
        { value: "monitor", label: "Monitor cue (Headphones + cue tone)" },
        { value: "echo-loop", label: "Miswired loop (Monitor + Desktop echo!)" },
      ],
    },
  ],
  audition: "monitor-vs-program",
}));

const tree = [
  { id: "node-home", label: "Home", termId: "home" },
  {
    id: "eq-filters",
    label: "EQ & filters",
    children: [
      "peaking-eq", "low-pass", "high-pass", "low-shelf", "high-shelf", "notch", "band-pass", "all-pass",
      "q-bandwidth", "slope-db-oct", "cutoff", "resonance", "butterworth", "linkwitz-riley", "graphic-eq",
      "linear-vs-minimum-phase",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
  {
    id: "dynamics",
    label: "Dynamics",
    children: [
      "compressor", "limiter", "expander", "gate", "ducking", "sidechain", "threshold", "ratio",
      "attack-release", "knee", "makeup-gain", "parallel-compression", "multiband-dynamics", "upward-compression",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
  {
    id: "time-space",
    label: "Time & space",
    children: [
      "delay", "slapback", "ping-pong", "reverb", "pre-delay", "dry-wet", "convolution",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
  {
    id: "modulation",
    label: "Pitch & modulation",
    children: [
      "chorus", "flanger", "phaser", "tremolo", "vibrato", "pitch-shift", "autotune",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
  {
    id: "utility-routing",
    label: "Utility & routing",
    children: [
      "gain-preamp", "pan", "balance", "phase-invert", "mono-sum", "stereo-width", "mid-side",
      "mute-solo", "bus-aux", "insert", "dither", "sample-rate", "bit-depth", "latency", "buffering",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
  {
    id: "metering",
    label: "Metering & analysis",
    children: [
      "peak", "rms", "lufs", "true-peak", "spectrum", "spectrogram", "correlation", "crest-factor",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
  {
    id: "broadcast-live",
    label: "Broadcast, live & OBS",
    children: [
      "noise-suppression", "noise-gate-live", "duck-under-voice", "vst-host", "apo", "loudness-norm", "monitor-vs-program",
    ].map((id) => ({ id: `node-${id}`, label: terms[id].name, termId: id })),
  },
];

const samples = [
  {
    id: "tone-sweep-cc0",
    title: "Generated dynamic bed (CC0)",
    license: "CC0-1.0",
    source: "audio-lexicon",
    path: "samples/curated/tone-bed.wav",
    attribution: "Generated by audio-lexicon scripts (CC0).",
    curated: true,
  },
  ...curatedSampleEntries(),
  {
    id: "ia-search-hint",
    title: "Internet Archive — search more CC music",
    license: "varies (check item)",
    source: "Internet Archive",
    path: "",
    attribution:
      "Commercial hits (Skrillex, M.I.A. Paper Planes, etc.) cannot ship here — use CC0/CC items with a clear license field.",
    downloadUrl: "https://archive.org/search?query=licenseurl%3A(*zero*%20OR%20*publicdomain*)%20AND%20mediatype%3Aaudio",
    curated: false,
  },
];

const lexicon = { version: versionJson.version, tree, terms, samples };
mkdirSync(join(root, "catalog"), { recursive: true });
writeFileSync(join(root, "catalog", "lexicon.json"), JSON.stringify(lexicon, null, 2) + "\n");
console.log(`Wrote catalog v${lexicon.version} with ${Object.keys(terms).length} terms`);
