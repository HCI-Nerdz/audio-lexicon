import type { ParamValues, Term } from "./types.js";

function fillString(template: string, values: ParamValues): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = values[key];
    return v === undefined ? `{${key}}` : String(v);
  });
}

function fillValue(obj: unknown, values: ParamValues): unknown {
  if (typeof obj === "string") {
    const exact = /^\{(\w+)\}$/.exec(obj);
    if (exact) {
      const v = values[exact[1]];
      if (v !== undefined) return v;
    }
    return fillString(obj, values);
  }
  if (Array.isArray(obj)) return obj.map((x) => fillValue(x, values));
  if (obj && typeof obj === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = fillValue(v, values);
    return out;
  }
  return obj;
}

export function exportEqualizerApo(term: Term, values: ParamValues): string | null {
  if (!term.exports.equalizerApo) return null;
  return fillString(term.exports.equalizerApo, values);
}

export function exportObs(term: Term, values: ParamValues): Record<string, unknown> | null {
  if (!term.exports.obs) return null;
  return fillValue(term.exports.obs, values) as Record<string, unknown>;
}

export function exportBundle(term: Term, values: ParamValues): {
  equalizerApo: string | null;
  obs: Record<string, unknown> | null;
  conceptualOnly: boolean;
} {
  const equalizerApo = exportEqualizerApo(term, values);
  const obs = exportObs(term, values);
  return {
    equalizerApo,
    obs,
    conceptualOnly: !equalizerApo && !obs,
  };
}
