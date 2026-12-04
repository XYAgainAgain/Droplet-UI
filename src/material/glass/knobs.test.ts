import { describe, it, expect } from 'vitest';

import { CLEAR, FROSTED, GLASS_FIELDS, SEAGLASS, TINTED } from './record.js';
import type { GlassField } from './record.js';
import { GLASS_KNOBS, applyGlassKnobs, glossSharpness, readGlassKnobs } from './knobs.js';
import type { GlassKnob } from './knobs.js';

const MOVES: Record<GlassKnob, GlassField[]> = {
  'gloss':         ['fresnel', 'glare'],
  'clarity':       ['fill', 'body'],
  'refraction':    ['strength'],
  'frost':         ['blur'],
  'tint-strength': ['tint'],
  'bezel':         ['bezel'],
};

describe('glass knobs', () => {
  it('leaves the preset exactly as it is at 0.5 or unset', () => {
    for (const look of [CLEAR, TINTED, FROSTED, SEAGLASS]) {
      expect(applyGlassKnobs(look, {})).toEqual(look);
      expect(applyGlassKnobs(look, { gloss: 0.5, clarity: null, frost: 0.5 })).toEqual(look);
    }
  });

  it('moves each knob\'s fields on both sides of 0.5 and nothing else, for every preset', () => {
    for (const look of [CLEAR, TINTED, FROSTED, SEAGLASS]) {
      for (const [knob, fields] of Object.entries(MOVES) as Array<[GlassKnob, GlassField[]]>) {
        const low  = applyGlassKnobs(look, { [knob]: 0.25 });
        const high = applyGlassKnobs(look, { [knob]: 1 });
        const sign = knob === 'clarity' ? -1 : 1;

        for (const field of GLASS_FIELDS) {
          // A field at 0 stays 0 on the side that lowers it
          const [down, up] = sign > 0 ? [low, high] : [high, low];

          if (fields.includes(field)) {
            expect(up[field] - look[field], `${knob} raising ${field}`).toBeGreaterThan(0);
            if (look[field] > 0) expect(look[field] - down[field], `${knob} lowering ${field}`).toBeGreaterThan(0);
            else expect(down[field], `${knob} lowering ${field}`).toBe(0);
          } else {
            expect(high[field]).toBe(look[field]);
          }
        }
      }
    }
  });

  it('is monotonic and falls to almost none at 0', () => {
    const steps = Array.from({ length: 11 }, (_, i) => i / 10);
    const blur  = steps.map((frost) => applyGlassKnobs(TINTED, { frost }).blur);
    const fill  = steps.map((clarity) => applyGlassKnobs(TINTED, { clarity }).fill);

    for (let i = 1; i < steps.length; i += 1) {
      expect(blur[i]).toBeGreaterThan(blur[i - 1]!);
      expect(fill[i]).toBeLessThan(fill[i - 1]!);
    }
    expect(blur[0]).toBeLessThan(TINTED.blur * 0.05);
    expect(fill[10]).toBeLessThan(TINTED.fill * 0.05);
  });

  it('reads knob attributes through readKnob', () => {
    const attributes: Record<string, string> = { 'gloss': '0.8', 'tint-strength': '2', 'frost': 'thick' };
    const knobs = readGlassKnobs((name) => attributes[name] ?? null);

    expect(knobs).toEqual({ gloss: 0.8, clarity: null, refraction: null, frost: null, 'tint-strength': 1, bezel: null });
    expect(Object.keys(knobs).sort()).toEqual(['gloss', ...GLASS_KNOBS].sort());
  });

  it('dials sharpness from the preset to 1, and survives 0', () => {
    for (const sharpness of [0, 0.5, 0.6]) {
      expect(glossSharpness(sharpness, null)).toBe(sharpness);
      expect(glossSharpness(sharpness, 0.5)).toBe(sharpness);
      expect(glossSharpness(sharpness, 1)).toBe(1);
      expect(glossSharpness(sharpness, 0)).toBeLessThanOrEqual(sharpness * 0.05);
      for (let v = 0; v <= 1; v += 0.05) {
        const s = glossSharpness(sharpness, v);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
      }
    }
    expect(glossSharpness(0.6, 0.75)).toBeGreaterThan(0.6);
    expect(glossSharpness(0.6, 0.25)).toBeLessThan(0.6);
  });
});
