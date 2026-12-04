import { afterEach, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import { raf } from '../../testing/index.js';

import { RestShape, SMOOTHING } from '../../core/corner.js';

import { bakeMap, edgeAt, mapCache, maxPush, takeMap } from './map.js';
import type { MapShape } from './map.js';
import { CLEAR, SEAGLASS, TINTED } from './record.js';

const CARD: MapShape = { width: 200, height: 120, cx: 100, cy: 60, halfW: 100, halfH: 60, radius: 24, smoothing: 0, strength: 80, bezel: 56, ior: 1.5 };

async function until (done: () => boolean, ms = 4000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

describe('the displacement map', () => {

  const cap = mapCache.cap;

  afterEach(() => {
    mapCache.cap = cap;
  });

  test('a card map is neutral in the middle, mirrored, and pushes the way the lens bends', () => {
    const { data, scale } = bakeMap(CARD)!;
    const at = (x: number, y: number, c: number): number => data[4 * (y * CARD.width + x) + c]!;

    expect([at(100, 60, 0), at(100, 60, 1), at(60, 60, 0), at(60, 59, 1)]).toEqual([128, 128, 128, 128]);

    let worst = 0;

    for (let y = 0; y < CARD.height; y++) {
      for (let x = 0; x < CARD.width; x++) {
        worst = Math.max(worst, Math.abs(at(x, y, 0) + at(CARD.width - 1 - x, y, 0) - 255), Math.abs(at(x, y, 1) - at(CARD.width - 1 - x, y, 1)));
        worst = Math.max(worst, Math.abs(at(x, y, 1) + at(x, CARD.height - 1 - y, 1) - 255), Math.abs(at(x, y, 0) - at(x, CARD.height - 1 - y, 0)));
      }
    }

    expect(worst, 'mirror error, bytes').toBeLessThanOrEqual(1);

    for (const depth of [0.5, 4.5, 10.5, 30.5]) {
      const ti = Math.asin((1 - depth / CARD.bezel) ** 2);
      const pushY = Math.tan(ti - Math.asin(Math.sin(ti) / CARD.ior)) * CARD.strength;
      const row = Math.round(depth - 0.5);

      expect(pushY, 'the lens samples toward the middle').toBeGreaterThan(0);
      expect(Math.abs(scale * (at(100, row, 1) / 255 - 0.5) - pushY), `at depth ${depth}`).toBeLessThanOrEqual(scale / 510 + 1e-6);
    }

    expect(at(10, 60, 0)).toBeGreaterThan(128);
    expect(Math.abs(at(100, 10, 0) - 127.5), 'no sideways push on the top edge').toBe(0.5);
    expect(at(100, 57, 1), 'past the band').toBe(128);
  });

  test('a continuous corner pushes along its own normal, by its own depth', () => {
    const smooth = { ...CARD, smoothing: SMOOTHING };
    const { data, scale } = bakeMap(smooth)!;
    const round = bakeMap(CARD)!;
    const rest = new RestShape();
    const p = { x: 0, y: 0, nx: 0, ny: 0 };
    let worst = 0;
    let apart = 0;

    rest.set(100, 60, 24, SMOOTHING);

    // Pixel centers along the bottom right corner's normals, 0.5–20 px deep
    for (let i = 1; i < 20; i++) {
      rest.quarter((i / 20) * rest.corner, p);

      for (const depth of [0.5, 3, 8, 20]) {
        const x = Math.floor(100 + p.x - p.nx * depth);
        const y = Math.floor(60 + p.y - p.ny * depth);
        const bx = x + 0.5 - 100;
        const by = y + 0.5 - 60;
        const d = -rest.sdf(bx, by);
        const push = edgeAt(d, CARD.bezel, CARD.ior) * CARD.strength;
        const k = 4 * (y * CARD.width + x);
        const gx = scale * (data[k]! / 255 - 0.5);
        const gy = scale * (data[k + 1]! / 255 - 0.5);

        worst = Math.max(worst, Math.abs(Math.hypot(gx, gy) - push) / Math.max(push, 1));
        apart = Math.max(apart, Math.abs(data[k]! - round.data[k]!), Math.abs(data[k + 1]! - round.data[k + 1]!));
      }
    }

    expect(worst, 'share of the push the lens gives there').toBeLessThan(0.05);
    expect(apart, 'bytes apart from the circular corner').toBeGreaterThan(4);
  });

  test('every preset keeps a byte under a px', () => {
    const presets = { Clear: CLEAR, Tinted: TINTED, Seaglass: SEAGLASS };

    for (const [name, glass] of Object.entries(presets)) {
      const most = maxPush(glass.strength, glass.ior);
      const step = (2 * most) / 255;

      console.log(`${name}: largest push ${most.toFixed(2)} px, ${step.toFixed(3)} px per byte`);
      expect(most).toBeCloseTo(glass.strength * Math.sqrt(glass.ior ** 2 - 1), 6);
      expect(step).toBeLessThan(1);
    }

    expect(bakeMap({ ...CARD, bezel: 0 })).toBeNull();
    expect(bakeMap({ ...CARD, strength: Number.NaN })).toBeNull();
    expect(bakeMap({ ...CARD, ior: 1 })).toBeNull();
  });

  test('every sample stays inside the box, and the scale spans what the clamp keeps', () => {
    const body: MapShape = { width: 54, height: 54, cx: 27, cy: 27, halfW: 27, halfH: 27, radius: 27, smoothing: 0, strength: 200, bezel: 27, ior: 2 };
    const { data, scale } = bakeMap(body)!;
    let worst = 0;

    for (let row = 0; row < body.height; row++) {
      for (let col = 0; col < body.width; col++) {
        const at = 4 * (row * body.width + col);
        const x = col + 0.5 + scale * (data[at]! / 255 - 0.5);
        const y = row + 0.5 + scale * (data[at + 1]! / 255 - 0.5);

        worst = Math.max(worst, 0.5 - x, x - (body.width - 0.5), 0.5 - y, y - (body.height - 0.5));
      }
    }

    // The throw of 346 px overshoots the box
    expect(scale).toBeGreaterThan(40);
    expect(scale).toBeLessThanOrEqual(2 * 53 + 0.01);
    expect(worst, 'px past [0.5, size − 0.5]').toBeLessThanOrEqual(0);
  });

  test('a failed bake tells its waiters and later takers, and a shape asked for every frame still bakes', async () => {
    const flat: MapShape = { ...CARD, bezel: 0 };
    const told: Array<string | null> = [];
    const first = takeMap(flat, (term) => told.push(term));

    await until(() => told.length === 1);

    const later = takeMap(flat, () => told.push('called'));

    expect([told, first.failed, later.failed, later.term]).toEqual([[null], true, true, null]);
    first.release();
    later.release();
    expect(later.failed).toBe(false);

    const busy = { ...CARD, width: 95, cx: 47.5, halfW: 47.5 };
    const held = [takeMap(busy, () => {})];
    const bakes = mapCache.bakes;

    for (let i = 0; i < 4; i++) {
      await raf();
      held.push(takeMap(busy, () => {}));
    }

    expect(mapCache.bakes - bakes).toBe(1);
    for (const ticket of held) ticket.release();
  });

  // The Windows WebKit build has no OffscreenCanvas, so no map encodes there
  test.skipIf(typeof OffscreenCanvas !== 'function')('one shape bakes once, a shape dropped in its frame never bakes, and the cap evicts the oldest unused', async () => {
    const shape = (width: number): MapShape => ({ ...CARD, width, cx: width / 2, halfW: width / 2 });
    const bakes = mapCache.bakes;
    const landed: string[] = [];

    takeMap(shape(91), () => {}).release();

    const a = takeMap(shape(92), (term) => landed.push(term!));
    const b = takeMap(shape(92), (term) => landed.push(term!));

    await until(() => landed.length === 2);

    expect(mapCache.bakes - bakes).toBe(1);
    expect(landed[0]).toBe(landed[1]);
    expect(landed[0]!.startsWith('url("data:image/svg+xml,%3Csvg')).toBe(true);

    mapCache.cap = 2;
    a.release();
    b.release();

    const c = takeMap(shape(93), () => {});
    const d = takeMap(shape(94), () => {});

    await until(() => c.term !== null && d.term !== null);
    c.release();
    d.release();

    const again = mapCache.bakes;

    const kept = takeMap(shape(94), () => {});
    const evicted = takeMap(shape(92), () => {});

    expect(kept.term, `kept in ${server.browser}`).not.toBeNull();
    expect(evicted.term).toBeNull();
    expect(mapCache.bakes).toBe(again);
    kept.release();
    evicted.release();
  });

});
