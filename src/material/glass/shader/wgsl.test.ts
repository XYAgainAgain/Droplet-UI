import { describe, expect, test } from 'vitest';

import { LENS_STRIDE } from '../pack.js';
import { GLSL_LENS, GLSL_MEAN, LENS_VEC4S } from './glsl.js';
import { WGSL_LENS, WGSL_LENS_VEC4S, WGSL_MEAN } from './wgsl.js';

// Each read of the block as slot (a mate's relative to b) and xyzw components, so `.rgb` and `.xyz` compare equal
const reads = (source: string): string[] => [...source.matchAll(/uLens\[(\d+|b(?: \+ \d+)?)\](?:\.([xyzwrgba]+))?/g)]
  .map(([, slot, swizzle = 'xyzw']) => `${slot}.${swizzle.replace(/[rgba]/g, (c) => 'xyzw'['rgba'.indexOf(c)]!)}`)
  .sort();

describe('the WGSL lens block', () => {
  test('is the pack stride as vec4f, with the draw box in the last slot', () => {
    expect(WGSL_LENS_VEC4S * 4).toBe(LENS_STRIDE);
    expect(WGSL_LENS).toContain(`var<uniform> uLens: array<vec4f, ${WGSL_LENS_VEC4S}>;`);
    expect(WGSL_LENS).toContain(`clipOf(uLens[${LENS_VEC4S}], id)`);
  });

  test('reads every float at the offset the GLSL block reads it', () => {
    // GLSL's declaration names this slot as the array length; WGSL reads it as the draw box
    const box = (r: string): boolean => r !== `${LENS_VEC4S}.xyzw`;

    expect(reads(WGSL_LENS).filter(box)).toEqual(reads(GLSL_LENS).filter(box));
    expect(reads(WGSL_MEAN).filter(box)).toEqual(reads(GLSL_MEAN).filter(box));
  });
});
