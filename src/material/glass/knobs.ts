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
}

// A knob at 1 multiplies its fields by range; clarity runs backward, so 1 is clearest
const DRIVES: Readonly<Partial<Record<GlassField, Drive>>> = Object.freeze({
  rim:      { knob: 'gloss', range: 2 },
  spec:     { knob: 'gloss', range: 2 },
  glow:     { knob: 'gloss', range: 2 },
  fill:     { knob: 'clarity', range: 6, inverse: true },
  body:     { knob: 'clarity', range: 6, inverse: true },
  strength: { knob: 'refraction', range: 2 },
  blur:     { knob: 'frost', range: 4 },
  tint:     { knob: 'tint-strength', range: 2 },
  bezel:    { knob: 'bezel', range: 2 },
});

/* An unset knob leaves its fields exactly as the preset has them; a field at 0 stays 0 */
export function applyGlassKnobs (glass: Readonly<GlassRecord>, knobs: Readonly<GlassKnobs>): GlassRecord {
  const out = {} as Record<GlassField, number>;

  for (const field of GLASS_FIELDS) {
    const drive = DRIVES[field];
    const value = drive ? knobValue(knobs[drive.knob]) : 0.5;

    out[field] = !drive || value === 0.5 ? glass[field] : clampGlass(field, glass[field] * dial(drive.inverse ? 1 - value : value, drive.range));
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
