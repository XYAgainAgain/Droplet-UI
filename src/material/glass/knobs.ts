import { dial, knobValue, readKnob } from '../../resolve/knobs.js';

import { GLASS_FIELDS, clampGlass } from './record.js';
import type { GlassField, GlassRecord } from './record.js';

// gloss is left out because it reaches every material
export const GLASS_KNOBS = Object.freeze(['clarity', 'refraction', 'frost', 'tint-strength', 'bezel'] as const);

export type GlassKnob = 'gloss' | typeof GLASS_KNOBS[number];

export type GlassKnobs = Partial<Record<GlassKnob, number | null>>;

interface Drive {
  knob: GlassKnob;
  range: number;
  inverse?: true;
  // Added in proportion above 0.5, so a knob can raise a field the preset holds at 0
  floor?: number;
}

// A knob at 1 multiplies its fields by range; clarity runs backward, so 1 is clearest
const DRIVES: Readonly<Partial<Record<GlassField, Drive>>> = Object.freeze({
  glare:    { knob: 'gloss', range: 2 },
  fresnel:  { knob: 'gloss', range: 2 },
  fill:     { knob: 'clarity', range: 6, inverse: true, floor: 0.05 },
  body:     { knob: 'clarity', range: 6, inverse: true, floor: 0.05 },
  strength: { knob: 'refraction', range: 2 },
  blur:     { knob: 'frost', range: 4, floor: 2 },
  tint:     { knob: 'tint-strength', range: 2, floor: 0.1 },
  bezel:    { knob: 'bezel', range: 2 },
});

/* An unset knob leaves its fields exactly as the preset has them; below 0.5 a field at 0 stays 0 */
export function applyGlassKnobs (glass: Readonly<GlassRecord>, knobs: Readonly<GlassKnobs>): GlassRecord {
  const out = {} as Record<GlassField, number>;

  for (const field of GLASS_FIELDS) {
    const drive = DRIVES[field];
    const value = drive ? knobValue(knobs[drive.knob]) : 0.5;

    if (!drive || value === 0.5) {
      out[field] = glass[field];
      continue;
    }

    const v = drive.inverse ? 1 - value : value;
    const k = dial(v, drive.range);

    out[field] = clampGlass(field, glass[field] * k + (v > 0.5 ? (drive.floor ?? 0) * (k - 1) : 0));
  }

  return { ...out, ink: glass.ink };
}

export function readGlassKnobs (read: (name: GlassKnob) => string | null): GlassKnobs {
  const knobs: GlassKnobs = { gloss: readKnob(read('gloss')) };

  for (const name of GLASS_KNOBS) knobs[name] = readKnob(read(name));

  return knobs;
}

/* The preset's sharpness at 0.5 or unset, 1 at 1, and within 0–1 */
export function glossSharpness (sharpness: number, gloss: number | null): number {
  const v = knobValue(gloss);
  const s = Math.min(1, Math.max(0, sharpness));

  return v >= 0.5 ? s + (1 - s) * (v - 0.5) * 2 : s * dial(v, 2);
}
