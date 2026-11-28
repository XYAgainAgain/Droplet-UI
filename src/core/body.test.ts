import { expect, test } from 'vitest';

import { DropletBody, traceSmoothPath } from './body.js';
import { DEFAULT_CONFIG } from './config.js';

const normalsOf = (body: DropletBody): Array<[number, number]> =>
  body.membrane.map((point) => [point.nx, point.ny]);

const holdPress = (body: DropletBody, x: number, y: number, frames = 30): DropletBody => {
  body.pressAtLocal(x, y);
  for (let i = 0; i < frames; i++) body.update(1 / 60);
  return body;
};

const peakDisplacement = (body: DropletBody): number =>
  Math.max(...body.getSurfacePoints().map((s, i) => Math.hypot(s.x - body.membrane[i]!.x, s.y - body.membrane[i]!.y)));

test('size-aware reach deepens a press inside a big body and leaves a 64 px body bit-identical', () => {
  const big = { width: 1170, height: 460 };
  const fixed = new DropletBody(big);
  fixed.sizeAwareReach = false;

  expect(new DropletBody(big).reach).toBe(6);
  expect(peakDisplacement(holdPress(new DropletBody(big), 0, 0))).toBeGreaterThan(peakDisplacement(holdPress(fixed, 0, 0)) * 10);

  const small = { width: 160, height: 64 };
  const legacy = new DropletBody(small);
  legacy.sizeAwareReach = false;

  const aware = holdPress(new DropletBody(small), 50, 10);
  holdPress(legacy, 50, 10);
  expect(aware.reach).toBe(1);
  expect(aware.getSurfacePoints()).toEqual(legacy.getSurfacePoints());
  expect(aware.membrane).toEqual(legacy.membrane);
});

test('bulgeCap bounds the membrane bulge below config.maxBulge', () => {
  const uncapped = holdPress(new DropletBody({ width: 160, height: 48 }), 70, 0, 8);
  const capped = new DropletBody({ width: 160, height: 48 });
  capped.bulgeCap = 1;
  holdPress(capped, 70, 0, 8);

  expect(Math.max(...uncapped.membrane.map((p) => p.d))).toBeGreaterThan(1);
  expect(Math.max(...capped.membrane.map((p) => p.d))).toBeLessThanOrEqual(1);

  const dented = new DropletBody({ width: 160, height: 48 });
  dented.bulgeCap = 1;
  dented.membrane.forEach((p, i) => { p.d = i === 0 ? 1 : -2; });
  dented.update(1 / 600);
  expect(Math.max(...dented.membrane.map((p) => p.d))).toBeLessThanOrEqual(1);
});

test('membrane sampling rejects non-finite counts and clamps undersized counts', () => {
  const fallback = new DropletBody({ width: 100, height: 40, config: { samples: Infinity } });
  const clamped = new DropletBody({ width: 100, height: 40, config: { samples: 0 } });
  const fractional = new DropletBody({ width: 100, height: 40, config: { samples: 4.2 } });

  expect(fallback.membrane).toHaveLength(DEFAULT_CONFIG.samples);
  expect(clamped.membrane).toHaveLength(4);
  expect(fractional.membrane).toHaveLength(5);
});

test('tracing an empty path clears any path already on the context', () => {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;

  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(0, 10);
  context.lineTo(20, 10);
  expect(context.isPointInStroke(10, 10)).toBe(true);

  traceSmoothPath(context, []);
  expect(context.isPointInStroke(10, 10)).toBe(false);
});

test('normalBlendPasses changes the membrane normals when overridden', () => {
  const base = { width: 120, height: 40, radius: 20 };
  const smooth = new DropletBody({ ...base, config: { normalBlendPasses: 6 } });
  const raw = new DropletBody({ ...base, config: { normalBlendPasses: 0 } });

  const differs = smooth.membrane.some((p, i) => {
    const q = raw.membrane[i]!;
    return Math.abs(p.nx - q.nx) > 1e-6 || Math.abs(p.ny - q.ny) > 1e-6;
  });

  expect(differs).toBe(true);
});

test('normalBlendPasses clamps to the 0-6 safety bound at the constructor', () => {
  const base = { width: 100, height: 40, radius: 18 };
  const high   = new DropletBody({ ...base, config: { normalBlendPasses: 99 } });
  const capped = new DropletBody({ ...base, config: { normalBlendPasses: 6 } });
  const low    = new DropletBody({ ...base, config: { normalBlendPasses: -3 } });
  const zero   = new DropletBody({ ...base, config: { normalBlendPasses: 0 } });
  const bogus  = new DropletBody({ ...base, config: { normalBlendPasses: Number.NaN } });
  const fallback = new DropletBody({ ...base, config: { normalBlendPasses: DEFAULT_CONFIG.normalBlendPasses } });

  expect(high.config.normalBlendPasses).toBe(6);
  expect(low.config.normalBlendPasses).toBe(0);
  expect(bogus.config.normalBlendPasses).toBe(DEFAULT_CONFIG.normalBlendPasses);

  // The membrane must be built with the clamped count, not just store it
  expect(normalsOf(high)).toEqual(normalsOf(capped));
  expect(normalsOf(low)).toEqual(normalsOf(zero));
  expect(normalsOf(bogus)).toEqual(normalsOf(fallback));
});

test('resize mid-press measures the rest outline, and a 0 px body stays finite', () => {
  const held = new DropletBody({ width: 100, height: 40 });
  held.pressAtLocal(10, 0);
  for (let i = 0; i < 30; i++) held.update(1 / 60);
  held.resize(120, 50);
  expect(held.baseArea).toBeCloseTo(new DropletBody({ width: 120, height: 50 }).baseArea, 6);

  const collapsed = new DropletBody({ width: 0, height: 0 });
  collapsed.pressAtLocal(0, 0);
  collapsed.update(1 / 60);
  expect(collapsed.getSurfacePoints().every((p) => Number.isFinite(p.x) && Number.isFinite(p.z))).toBe(true);

  collapsed.state.tiltX = Number.NaN;
  collapsed.recoverIfUnstable();
  expect(collapsed.state.tiltX).toBe(0);
});

test('resize keeps the 0-6 safety bound after config is mutated directly', () => {
  const base = { width: 100, height: 40, radius: 18 };
  const mutated = new DropletBody({ ...base, config: { normalBlendPasses: 2 } });
  const bounded = new DropletBody({ ...base, config: { normalBlendPasses: 6 } });

  mutated.config.normalBlendPasses = 99;
  mutated.resize(140, 50, 20);
  bounded.resize(140, 50, 20);

  expect(mutated.config.normalBlendPasses).toBe(6);
  expect(normalsOf(mutated)).toEqual(normalsOf(bounded));
});
