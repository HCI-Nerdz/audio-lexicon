export type ParamKind = "float" | "int" | "bool" | "enum";

export interface ParamOption {
  value: string | number | boolean;
  label: string;
}

export interface ParameterDef {
  id: string;
  label: string;
  kind: ParamKind;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  default: number | boolean | string;
  options?: ParamOption[];
}

export type CategoryId =
  | "home"
  | "eq-filters"
  | "dynamics"
  | "time-space"
  | "modulation"
  | "utility-routing"
  | "metering"
  | "broadcast-live";

export type VizKind =
  | "freq-response"
  | "envelope"
  | "waveform"
  | "spectrum"
  | "conceptual"
  | "stereo";

export type AuditionKind =
  | "none"
  | "biquad-peaking"
  | "biquad-lowshelf"
  | "biquad-highshelf"
  | "biquad-lowpass"
  | "biquad-highpass"
  | "biquad-notch"
  | "biquad-bandpass"
  | "biquad-allpass"
  | "graphic-eq"
  | "linkwitz-riley"
  | "gain"
  | "pan"
  | "balance"
  | "phase-invert"
  | "mono-sum"
  | "stereo-width"
  | "mid-side"
  | "delay"
  | "slapback"
  | "ping-pong"
  | "reverb"
  | "convolution"
  | "dry-wet"
  | "compressor"
  | "limiter"
  | "expander"
  | "gate"
  | "ducking"
  | "sidechain"
  | "parallel-compression"
  | "tremolo"
  | "vibrato"
  | "chorus"
  | "flanger"
  | "phaser"
  | "sample-rate"
  | "bit-depth"
  | "dither"
  | "multiband-dynamics"
  | "upward-compression"
  | "pitch-shift"
  | "autotune"
  | "mute-solo"
  | "latency"
  | "buffering"
  | "loudness-norm"
  | "noise-suppression"
  | "monitor-vs-program"
  | "meter";

export interface TermExports {
  equalizerApo?: string;
  obs?: Record<string, unknown>;
}

export interface RelatedLink {
  label: string;
  url: string;
  blurb?: string;
}

export interface Term {
  id: string;
  name: string;
  aliases?: string[];
  category: CategoryId;
  summary: string;
  plainMeaning: string;
  history: string;
  whenToUse: string;
  commonConfusion: string;
  stub?: boolean;
  /** Optional outbound references (used on Home and similar orientation pages). */
  relatedLinks?: RelatedLink[];
  viz: VizKind;
  parameters: ParameterDef[];
  audition: AuditionKind;
  exports: TermExports;
}

export interface TreeNode {
  id: string;
  label: string;
  termId?: string;
  children?: TreeNode[];
}

export interface SampleMeta {
  id: string;
  title: string;
  license: string;
  source: string;
  path: string;
  attribution: string;
  downloadUrl?: string;
  curated?: boolean;
}

export interface Lexicon {
  version: string;
  tree: TreeNode[];
  terms: Record<string, Term>;
  samples: SampleMeta[];
}

export type ParamValues = Record<string, number | boolean | string>;
