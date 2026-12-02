import { afterEach, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import { raf } from '../../testing/index.js';

import { bakeMap, mapCache, maxPush, takeMap } from './map.js';
import type { MapShape } from './map.js';
import { LAGOON, SMOKED } from './record.js';

const CARD: MapShape = { width: 200, height: 120, cx: 100, cy: 60, halfW: 100, halfH: 60, radius: 24, strength: 80, bezel: 56, ior: 1.5 };

async function until (done: () => boolean, ms = 4000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

// GLSL refract() from the spec, independent of map.ts
function refract (i: number[], n: number[], eta: number): number[] {
  const d = n[0]! * i[0]! + n[1]! * i[1]! + n[2]! * i[2]!;
  const k = 1 - eta * eta * (1 - d * d);

  return k < 0 ? [0, 0, 0] : i.map((v, c) => eta * v - (eta * d + Math.sqrt(k)) * n[c]!);
}

describe('the displacement map', () => {

  const cap = mapCache.cap;

  afterEach(() => {
    mapCache.cap = cap;
  });

  test('a card map is neutral in the middle, mirrored, and pushes the way the lens refracts', () => {
    const { data, scale } = bakeMap(CARD)!;
    const at = (x: number, y: number, c: number): number => data[4 * (y * CARD.width + x) + c]!;

    expect([at(100, 60, 0), at(100, 60, 1), at(60, 60, 0), at(60, 59, 1)]).toEqual([128, 128, 128, 128]);

    let worst = 0;

    for (let y = 0; y < CARD.height; y++) {
      for (let x = 0; x < CARD.width; x++) {
        worst = Math.max(worst, Math.abs(at(x, y, 0) + at(CARD.width - 1 - x, y, 0) - 256), Math.abs(at(x, y, 1) - at(CARD.width - 1 - x, y, 1)));
        worst = Math.max(worst, Math.abs(at(x, y, 1) + at(x, CARD.height - 1 - y, 1) - 256), Math.abs(at(x, y, 0) - at(x, CARD.height - 1 - y, 0)));
      }
    }

    expect(worst, 'mirror error, bytes').toBeLessThanOrEqual(1);

    const depth = 10.5;
    const om = 1 - depth / CARD.bezel;
    const slope = Math.min(om ** 3 * (1 - om ** 4) ** -0.75, 10);
    const len = Math.hypot(slope * 0.5, 1);
    const t = refract([0, 0, -1], [0, -slope * 0.5 / len, 1 / len], 1 / CARD.ior);
    const pushY = (t[1]! / Math.max(-t[2]!, 0.25)) * CARD.strength;

    expect(pushY, 'the lens samples toward the middle').toBeGreaterThan(0);
    expect(at(100, 10, 1)).toBeGreaterThan(128);
    expect(Math.abs((at(100, 10, 1) / 255 - 0.5) * scale - pushY)).toBeLessThan(scale / 255);
    expect(at(10, 60, 0)).toBeGreaterThan(128);
    expect(at(100, 10, 0)).toBe(128);
  });

  test('every preset keeps a byte under a px', () => {
    const steps = [SMOKED, LAGOON].map((glass) => maxPush(glass.strength, glass.ior) / 127);

    console.log(`largest push: Smoked ${maxPush(SMOKED.strength, SMOKED.ior).toFixed(2)} px, Lagoon ${maxPush(LAGOON.strength, LAGOON.ior).toFixed(2)} px; px per byte ${steps.map((s) => s.toFixed(3)).join(', ')}`);

    for (const step of steps) expect(step).toBeLessThan(1);

    expect(bakeMap({ ...CARD, bezel: 0 })).toBeNull();
    expect(bakeMap({ ...CARD, strength: Number.NaN })).toBeNull();
    expect(bakeMap({ ...CARD, ior: 1 })).toBeNull();
  });

  test('every sample stays inside the box at the largest push', () => {
    const body: MapShape = { width: 54, height: 54, cx: 27, cy: 27, halfW: 27, halfH: 27, radius: 27, strength: 200, bezel: 27, ior: 2 };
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

    expect(scale, 'a push past 64 px').toBeGreaterThan(130);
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
