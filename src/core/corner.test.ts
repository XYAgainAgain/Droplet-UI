import { describe, expect, test } from 'vitest';

import { RestShape, SMOOTHING } from './corner.js';
import type { CornerHit, RestPoint } from './corner.js';

const SHAPES: Array<[string, number, number, number]> = [
  ['a card', 150, 90, 24],
  ['a pill', 60, 20, 20],
  ['a circle', 40, 40, 40],
  ['a square corner', 30, 20, 0],
  ['a radius past the short side', 50, 12, 30],
  ['a near-square', 21, 20, 18],
];

const dense = (shape: RestShape, n: number): RestPoint[] => Array.from({ length: n }, (_, i) => shape.at(i / n, { x: 0, y: 0, nx: 0, ny: 0 }));

// Distance to the closed polyline, signed by the even-odd rule
function brute (ring: readonly RestPoint[], x: number, y: number): number {
  let best = Infinity;
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));

    best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
    if ((a.y > y) !== (b.y > y) && x < a.x + ((y - a.y) / (b.y - a.y)) * dx) inside = !inside;
  }

  return inside ? -best : best;
}

describe('the continuous corner', () => {
  test('with no smoothing, the rest points are the circular rounded rect', () => {
    const shape = new RestShape();

    shape.set(150, 90, 24, 0);
    expect(shape.perimeter).toBeCloseTo(4 * (150 + 90 - 48) + 2 * Math.PI * 24, 9);

    const p = shape.at((300 - 48 + 24 * (Math.PI / 6)) / shape.perimeter, { x: 0, y: 0, nx: 0, ny: 0 });

    expect(p.x).toBeCloseTo(126 + 24 * Math.sin(Math.PI / 6), 6);
    expect(p.y).toBeCloseTo(-66 - 24 * Math.cos(Math.PI / 6), 6);
  });

  test.each(SHAPES)('%s: the distance field matches a dense outline, and every rest point lies on it', (_, halfW, halfH, radius) => {
    const shape = new RestShape();

    shape.set(halfW, halfH, radius, SMOOTHING);

    const ring = dense(shape, 4096);
    let length = 0;

    for (let i = 0; i < ring.length; i++) length += Math.hypot(ring[(i + 1) % ring.length]!.x - ring[i]!.x, ring[(i + 1) % ring.length]!.y - ring[i]!.y);

    expect(Math.abs(length - shape.perimeter) / shape.perimeter).toBeLessThan(1e-4);

    let worst = 0;

    for (let y = -halfH - 6; y <= halfH + 6; y += 1.37) {
      for (let x = -halfW - 6; x <= halfW + 6; x += 1.37) worst = Math.max(worst, Math.abs(shape.sdf(x, y) - brute(ring, x, y)));
    }

    expect(worst).toBeLessThan(0.02);

    for (const p of dense(shape, 97)) expect(Math.abs(shape.sdf(p.x, p.y))).toBeLessThan(1e-4);
  });

  test('a rest point in a corner is its own nearest point, at its own arc length', () => {
    const shape = new RestShape();
    const hit: CornerHit = { dist: 0, s: 0 };
    const p: RestPoint = { x: 0, y: 0, nx: 0, ny: 0 };

    shape.set(150, 90, 24, SMOOTHING);

    for (let i = 0; i <= 40; i++) {
      const s = (i / 40) * shape.corner;

      shape.quarter(s, p);
      shape.nearest(p.x + 0.5 * p.nx, p.y + 0.5 * p.ny, hit);
      expect(hit.dist).toBeCloseTo(0.5, 3);
      expect(hit.s).toBeCloseTo(s, 2);
    }
  });

  test('a continuous corner sits up to about 0.02 × the radius inside the circular one, and its sides end farther out', () => {
    const smooth = new RestShape();
    const round = new RestShape();

    smooth.set(150, 90, 24, SMOOTHING);
    round.set(150, 90, 24, 0);
    expect(smooth.ax).toBeLessThan(round.ax);

    let gap = -Infinity;

    for (let i = 0; i <= 90; i++) {
      const a = (i / 90) * (Math.PI / 2);

      gap = Math.max(gap, smooth.sdf(126 + 24 * Math.sin(a), 66 + 24 * Math.cos(a)));
    }

    expect(gap).toBeGreaterThan(0.018 * 24);
    expect(gap).toBeLessThan(0.022 * 24);
  });
});
