import { describe, expect, it } from 'vitest';
import { luminance, rgbOf } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import { FLOOR } from '../common.js';
import { contrast } from '../shade.js';
import { boundTone, easeFill, FILL_FALL, FILL_RISE, fillBlind, fillOver, fillOverLuminance, INK_HYSTERESIS, settleInk, shadeAlpha, stepFill, stepInk } from './fill.js';
import type { GlassFillRecord, GlassInkState } from './fill.js';
import { HALO_COLOR, HALO_INK_PROPERTY, INK_ATTRIBUTE, INK_COLOR, INK_CSS, INK_LUMINANCE, INK_RGB } from './ink.js';
import { GlassReader } from './reader.js';
import type { GlassInk, GlassRecord } from './record.js';

const PRESETS: Record<string, GlassFillRecord> = { tinted: { ink: 'light', fill: 0.1 }, seaglass: { ink: 'dark', fill: 0.1 } };
const PICK: RGB = [0.22, 0.91, 1];

const encode = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const grey = (y: number): RGB => { const g = encode(y); return [g, g, g]; };
const mix = (tone: RGB, back: RGB, a: number, shift = 0): RGB => [0, 1, 2].map((i) => a * tone[i]! + (1 - a) * back[i]! + shift) as unknown as RGB;
const seen = (ink: GlassInk, tone: RGB, back: RGB, a: number): number => contrast(INK_RGB[ink], mix(tone, back, a).map((c) => Math.round(c * 255) / 255) as unknown as RGB);

// The solver's pass rule: every channel half a byte against the ink
const passes = (ink: GlassInk, tone: RGB, back: RGB, a: number): boolean =>
  contrast(INK_RGB[ink], mix(tone, back, a, ink === 'light' ? 0.5 / 255 : -0.5 / 255).map((c) => Math.max(0, c)) as unknown as RGB) >= FLOOR;

function hsl (h: number, s: number, l: number): RGB {
  const k = (n: number): number => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);

  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) as unknown as RGB;
}

const GREYS: RGB[] = [...Array.from({ length: 64 }, (_, i) => grey(i / 63)), [1, 1, 1], [0, 0, 0]];
const COLORED: RGB[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [0.9, 0.6, 0.1], [0.1, 0.4, 0.8]];
const TINTS: RGB[] = [PICK];

for (let h = 0; h < 360; h += 30) {
  for (let l = 0.05; l < 1; l += 0.15) TINTS.push(hsl(h, 1, l), hsl(h, 0.4, l));
}

function expectMinimal (glass: GlassFillRecord, tone: RGB, back: RGB, a: number): void {
  let first = -1;

  for (let k = Math.round(glass.fill * 1000); k <= 1000; k++) {
    const ok = passes(glass.ink, tone, back, k / 1000);

    if (first < 0 && ok) first = k / 1000;
    if (first > glass.fill && !ok) expect.unreachable(`fails at ${k / 1000} above ${first}`);
  }

  expect(Math.abs(a - first)).toBeLessThanOrEqual(0.001);
}

describe('glass ink', () => {
  it('writes color, --droplet-label, and --jelly-label for each ink, from colors that match the solver luminance', () => {
    for (const ink of ['light', 'dark'] as const) {
      const c = INK_COLOR[ink];

      expect(INK_CSS).toContain(`:host([${INK_ATTRIBUTE}="${ink}"]) { color: ${c}; --droplet-label: ${c}; --jelly-label: ${c}; ${HALO_INK_PROPERTY}: ${HALO_COLOR[ink]}; }`);
      expect(luminance(rgbOf(INK_COLOR[ink]))).toBe(INK_LUMINANCE[ink]);
    }

    expect(INK_LUMINANCE.dark).toBeCloseTo(0.2 ** 3, 3);
  });
});

describe('glass fill', () => {
  for (const [name, glass] of Object.entries(PRESETS)) {
    it(`${name} passes AA at its smallest passing fill over every backdrop and tint`, () => {
      for (const tint of TINTS) {
        const tone = boundTone(glass.ink, tint);

        for (const back of [...GREYS, ...COLORED]) {
          const a = fillOver(glass, tone, back);

          expect(seen(glass.ink, tone, back, a)).toBeGreaterThanOrEqual(FLOOR);
          expectMinimal(glass, tone, back, a);
        }
      }
    });

    it(`${name} with no light declared passes over pure white, pure black, and everything between`, () => {
      for (const tint of TINTS) {
        const tone = boundTone(glass.ink, tint);
        const a    = fillBlind(glass, tone);

        for (const back of [...GREYS, ...COLORED]) expect(seen(glass.ink, tone, back, a)).toBeGreaterThanOrEqual(FLOOR);

        expect(a).toBe(Math.max(fillOver(glass, tone, [1, 1, 1]), fillOver(glass, tone, [0, 0, 0])));
      }
    });
  }

  it('reads a bare luminance as the grey of that luminance', () => {
    const tone = boundTone('light', [0.1, 0.3, 0.6]);

    for (let i = 0; i < 64; i++) expect(fillOverLuminance(PRESETS.tinted!, tone, i / 63)).toBe(fillOver(PRESETS.tinted!, tone, grey(i / 63)));
  });
});

describe('text shade', () => {
  it('needs none where the ink passes alone, and otherwise the least that reaches 4.5:1, or 3:1 for large text', () => {
    for (const ink of ['light', 'dark'] as const) {
      const halo = INK_RGB[ink === 'light' ? 'dark' : 'light'];

      expect(shadeAlpha(ink, halo, ink === 'light' ? [0, 0, 0] : [1, 1, 1], false)).toBe(0);

      for (const back of [...GREYS, ...COLORED]) {
        const a = shadeAlpha(ink, halo, back, false);
        const big = shadeAlpha(ink, halo, back, true);

        expect(seen(ink, halo, back, a)).toBeGreaterThanOrEqual(FLOOR);
        expect(seen(ink, halo, back, big)).toBeGreaterThanOrEqual(3);
        expect(big).toBeLessThanOrEqual(a);
      }
    }
  });
});

describe('glass fill tone', () => {
  it('leaves a tint with headroom alone and moves the rest only as far as the bound', () => {
    for (const ink of ['light', 'dark'] as const) {
      for (const tint of TINTS) {
        const tone = boundTone(ink, tint);
        const c    = contrast(INK_RGB[ink], tone);

        expect(c).toBeGreaterThanOrEqual(6 - 0.01);

        if (contrast(INK_RGB[ink], tint) >= 6) expect(tone).toEqual(tint);
        else expect(c).toBeLessThan(6.2);
      }
    }
  });

  it('keeps the hue of a pale yellow under light ink', () => {
    const tone = boundTone('light', [1, 1, 0.6]);

    expect(tone[0]).toBeGreaterThan(tone[2]);
    expect(Math.abs(tone[0] - tone[1])).toBeLessThan(0.05);
  });
});

describe('glass fill easing', () => {
  it('never steps more than the rise or fall rate allows, even after a stall', () => {
    expect(easeFill(0, 1, 1)).toBeCloseTo(FILL_RISE / 30, 9);
    expect(easeFill(1, 0, 1)).toBeCloseTo(1 - FILL_FALL / 30, 9);
    expect(easeFill(0.3, 0.4, 1 / 60)).toBeCloseTo(0.4, 9);
    expect(easeFill(0.5, 0.2, -1)).toBe(0.5);
    expect(easeFill(0.9, 2, 1)).toBe(1);
  });

  it('crosses a contrast gap under dark ink in a few frames', () => {
    const glass     = PRESETS.seaglass!;
    const tone: RGB = [0, 0.68, 0];
    const back: RGB = [1, 0, 1];
    let a           = 1;
    let failing     = 0;

    expect(seen('dark', tone, back, 0.5)).toBeLessThan(FLOOR);

    for (let f = 0; f < 120; f++) {
      a = stepFill(glass, tone, back, a, 1 / 60);
      if (seen('dark', tone, back, a) < FLOOR) failing++;
    }

    expect(a).toBe(glass.fill);
    expect(failing).toBeLessThanOrEqual(3);
  });

  it('tracks a backdrop sweeping its full range over a second without dropping under AA', () => {
    for (const glass of Object.values(PRESETS)) {
      const tone = boundTone(glass.ink, PICK);
      const from = glass.ink === 'light' ? 0 : 1;
      let a      = fillOver(glass, tone, [from, from, from]);

      for (let f = 1; f <= 240; f++) {
        const g         = glass.ink === 'light' ? f / 240 : 1 - f / 240;
        const back: RGB = [g, g, g];

        a = easeFill(a, fillOver(glass, tone, back), 1 / 240);
        expect(seen(glass.ink, tone, back, a)).toBeGreaterThanOrEqual(FLOOR);
      }
    }
  });
});

const byte = (b: number): RGB => [b / 255, b / 255, b / 255];
const backOf = (ink: GlassInk, darkest: RGB, brightest: RGB): RGB => (ink === 'light' ? brightest : darkest);

interface Run { flips: number; under: number; maxFill: number }

function run (glass: GlassFillRecord, tone: RGB, bytes: number[], state: GlassInkState, protect = true): Run {
  const out: Run = { flips: 0, under: 0, maxFill: 0 };

  for (const b of bytes) {
    if (stepInk(glass, tone, byte(b), byte(b), state, 1 / 60, protect)) out.flips++;
    if (seen(state.ink, tone, byte(b), state.fill) < FLOOR) out.under++;
    out.maxFill = Math.max(out.maxFill, state.fill);
  }

  return out;
}

const seeded = (glass: GlassFillRecord, tone: RGB, b: number): GlassInkState => {
  const state: GlassInkState = { ink: glass.ink, fill: 0 };

  settleInk(glass, tone, byte(b), byte(b), state);

  return state;
};

const UP   = Array.from({ length: 256 }, (_, i) => i);
const DOWN = [...UP].reverse();

describe('adaptive ink', () => {
  it('holds AA over every sample inside per-channel bounds, a saturated one included', () => {
    const glass: GlassFillRecord = { ink: 'dark', fill: 0.1 };
    const tone: RGB = [0, 0.68, 0];
    const samples: RGB[] = [[0.45, 0.45, 0.45], [1, 0, 1], [1, 1, 1]];
    const low  = [0, 1, 2].map((i) => Math.min(...samples.map((s) => s[i]!))) as unknown as RGB;
    const high = [0, 1, 2].map((i) => Math.max(...samples.map((s) => s[i]!))) as unknown as RGB;
    const state: GlassInkState = { ink: 'dark', fill: 0 };

    settleInk(glass, tone, low, high, state);
    for (let frame = 0; frame < 60; frame++) stepInk(glass, tone, low, high, state, 1 / 60);

    for (const sample of samples) expect(seen(state.ink, tone, sample, state.fill)).toBeGreaterThanOrEqual(FLOOR);
  });

  const clear = (glass: GlassFillRecord): GlassFillRecord => ({ ink: glass.ink, fill: 0 });

  for (const [name, preset] of Object.entries(PRESETS)) {
    it(`${name} at a floor of 0 holds AA over every even backdrop, with fill only around the cut-offs`, () => {
      const glass = clear(preset);
      let largest = 0;

      for (const tint of TINTS) {
        const tone = boundTone(glass.ink, tint);
        const filled = new Set<number>();

        for (const b of UP) {
          for (const start of ['light', 'dark'] as const) {
            const state: GlassInkState = { ink: start, fill: 0 };

            for (let f = 0; f < 6; f++) stepInk(glass, tone, byte(b), byte(b), state, 1 / 30);

            expect(seen(state.ink, tone, byte(b), state.fill)).toBeGreaterThanOrEqual(FLOOR);
            if (state.fill > 0) filled.add(b);
            largest = Math.max(largest, state.fill);
          }
        }

        const run = [...filled].sort((x, y) => x - y);

        expect(run.length).toBeLessThanOrEqual(9 + INK_HYSTERESIS * 255);
        if (run.length) expect(run.at(-1)! - run[0]!).toBe(run.length - 1);
      }

      expect(largest).toBeLessThan(name === 'tinted' ? 0.41 : 0.65);
    });

    it(`${name} flips once across the band each way, under AA for at most 3 frames, and never on a wobble`, () => {
      for (const floor of [0, 0.1]) {
        const glass = { ink: preset.ink, fill: floor };
        const tone  = boundTone(glass.ink, PICK);

        for (const sweep of [UP, DOWN]) {
          const state = seeded(glass, tone, sweep[0]!);
          const r     = run(glass, tone, sweep, state);

          expect(r.flips).toBe(1);
          expect(r.under).toBeLessThanOrEqual(3);
        }

        for (const sweep of [UP, DOWN]) {
          const state = seeded(glass, tone, sweep[0]!);
          let cut = -1;

          for (const b of sweep) {
            if (stepInk(glass, tone, byte(b), byte(b), state, 1 / 60)) { cut = b; break; }
          }

          expect(cut).toBeGreaterThan(0);

          const wobble = Array.from({ length: 120 }, (_, i) => cut + (i % 2 ? 1 : -1));

          expect(run(glass, tone, wobble, state).flips).toBe(0);
        }
      }
    });

    it(`${name} never flips on a wobble inside the band`, () => {
      const tone  = boundTone(preset.ink, PICK);
      const state = seeded(preset, tone, 123);

      expect(run(preset, tone, Array.from({ length: 120 }, (_, i) => 121 + (i % 4)), state).flips).toBe(0);
    });

    it(`${name} over a busy backdrop paints the fill the better ink needs and holds AA at both ends`, () => {
      const darkest: RGB = [0.02, 0.03, 0.02];
      const brightest: RGB = [0.97, 0.98, 0.96];

      for (const tint of TINTS) {
        const tone  = boundTone(preset.ink, tint);
        const state: GlassInkState = { ink: preset.ink === 'light' ? 'dark' : 'light', fill: 0 };

        for (let f = 0; f < 30; f++) {
          stepInk(preset, tone, darkest, brightest, state, 1 / 60);
          for (const back of [darkest, brightest]) expect(seen(state.ink, tone, back, state.fill)).toBeGreaterThanOrEqual(FLOOR);
        }

        const needs = (['light', 'dark'] as const).map((ink) => {
          const a = fillOver({ ink, fill: preset.fill }, tone, backOf(ink, darkest, brightest));

          return seen(ink, tone, backOf(ink, darkest, brightest), a) >= FLOOR ? a : Infinity;
        });

        expect(state.fill).toBe(Math.min(...needs));
      }
    });

    it(`${name} with nothing known behind the glass keeps its preferred ink and the blind fill`, () => {
      for (const tint of TINTS) {
        const tone  = boundTone(preset.ink, tint);
        const state: GlassInkState = { ink: preset.ink === 'light' ? 'dark' : 'light', fill: 0 };

        settleInk(preset, tone, [0, 0, 0], [1, 1, 1], state);
        expect(state).toEqual({ ink: preset.ink, fill: fillBlind(preset, tone) });

        state.ink = preset.ink === 'light' ? 'dark' : 'light';
        for (let f = 0; f < 30; f++) stepInk(preset, tone, [0, 0, 0], [1, 1, 1], state, 1 / 60);
        expect(state).toEqual({ ink: preset.ink, fill: fillBlind(preset, tone) });
      }
    });

    it(`${name} returns to its preferred ink once the backdrop allows`, () => {
      const tone    = boundTone(preset.ink, PICK);
      const against = preset.ink === 'light' ? 240 : 15;
      const home    = preset.ink === 'light' ? 15 : 240;
      const state   = seeded(preset, tone, against);

      expect(state.ink).not.toBe(preset.ink);
      run(preset, tone, Array(10).fill(home), state);
      expect(state.ink).toBe(preset.ink);
    });

    it(`${name} with protection off flips the ink and keeps the fill at the floor`, () => {
      const tone  = boundTone(preset.ink, PICK);
      const state: GlassInkState = { ink: preset.ink, fill: 0.5 };
      let flips   = 0;

      settleInk(preset, tone, byte(0), byte(0), state, false);

      for (const b of [...UP, ...DOWN]) {
        if (stepInk(preset, tone, byte(b), byte(b), state, 1 / 60, false)) flips++;
        expect(state.fill).toBe(preset.fill);
      }

      expect(flips).toBe(2);
    });
  }

  it('a reader flags the guard when the ink needs any fill past the floor, however little', () => {
    const record = { ink: 'light', fill: 0.1 } as GlassRecord;
    const tone   = boundTone('light', PICK);
    let lo = 0;
    let hi = 1;

    // The grey where light ink first needs more than the floor, then just past it
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;

      if (fillOver(record, tone, [mid, mid, mid]) > record.fill) hi = mid;
      else lo = mid;
    }

    const grey: RGB = [hi + 1e-4, hi + 1e-4, hi + 1e-4];
    const reader = new GlassReader(document.createElement('div'), () => {}, undefined, true);
    const part = { tone, state: { ink: 'light', fill: record.fill } as GlassInkState, epoch: reader.epoch, needs: false };

    try {
      expect(fillOver(record, tone, grey) - record.fill).toBeLessThan(0.01);
      reader.darkest = reader.brightest = grey;
      reader.step(record, part, 1 / 60, true);
      expect(part.needs).toBe(true);
      reader.step(record, part, 1 / 60, false);
      expect(part.needs).toBe(false);
    } finally {
      reader.remove();
    }
  });
});
