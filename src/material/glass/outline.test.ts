import { afterEach, describe, expect, test } from 'vitest';

import { DEFAULT_CONFIG, DropletBody } from '../../core/index.js';
import type { DropletElement } from '../../element/index.js';
import { projectRing } from '../../element/painter.js';
import type { PointRing } from '../../element/painter.js';
import { mount, raf, settle } from '../../testing/index.js';
import '../../testing/define-all.js';

import { Outline, readRadius } from './outline.js';
import type { OutlinePlace } from './outline.js';
import { outlinesIn, publishOutline, unpublishOutline } from './registry.js';

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  window.scrollTo(0, 0);
});

function track (html: string): HTMLDivElement {
  const host = mount(html);

  hosts.push(host);
  return host;
}

function frameOf (ring: PointRing, place: OutlinePlace, i: number): { x: number; y: number } {
  const cos = Math.cos(place.rotation);
  const sin = Math.sin(place.rotation);
  const sx = ring.x[i]! * place.scaleX;
  const sy = ring.y[i]! * place.scaleY;

  return { x: place.centerX + sx * cos - sy * sin, y: place.centerY + sx * sin + sy * cos };
}

// The midpoint of the bezier traceRing draws from sample i to i + 1
function splineMid (ring: PointRing, i: number, tension: number): { x: number; y: number } {
  const n = ring.length;
  const at = (k: number): number => ((k % n) + n) % n;
  const mid = (v: Float64Array): number => {
    const p0 = v[at(i - 1)]!;
    const p1 = v[i]!;
    const p2 = v[at(i + 1)]!;
    const p3 = v[at(i + 2)]!;
    const c1 = p1 + ((p2 - p0) * tension) / 6;
    const c2 = p2 - ((p3 - p1) * tension) / 6;

    return (p1 + 3 * c1 + 3 * c2 + p2) / 8;
  };

  return { x: mid(ring.x), y: mid(ring.y) };
}

async function until (done: () => boolean, ms = 5000): Promise<void> {
  const end = performance.now() + ms;

  while (!done() && performance.now() < end) await raf();
}

function pressed (width: number, height: number, radius: number): DropletBody {
  const body = new DropletBody({ width, height, radius });

  body.pressAtLocal(width * 0.2, -height * 0.3, 1);
  body.wave(0.7, 1);

  for (let i = 0; i < 12; i++) body.update(1 / 60);

  return body;
}

describe('outline capture', () => {

  test.each([['droplet', 180, 64, 20], ['jelly', 180, 64, 20], ['droplet', 40, 40, 20], ['droplet', 60, 30, 0]] as const)('a resting %s body captures a table of zeros (%d × %d, radius %d)', (mode, width, height, radius) => {
    const body = new DropletBody({ width, height, radius });

    body.mode = mode;

    const ring = projectRing(body, 0, null, null);
    const outline = new Outline(document.body, document.body);

    outline.captureRing(ring, body, { centerX: 0, centerY: 0, rotation: 0, scaleX: 1, scaleY: 1 });
    expect(outline.smoothing).toBe(body.smoothing);
    // The jelly membrane's arcs are 48-step polylines, so its rest sits slightly inside the true arc
    expect(Math.max(...outline.table.subarray(0, 2 * ring.length).map(Math.abs))).toBeLessThan(mode === 'jelly' ? 0.05 : 1e-9);
  });

  test.each([
    ['a pressed card', 220, 72, 18, { centerX: 120, centerY: 40, rotation: 0, scaleX: 1, scaleY: 1 }],
    ['a rotated, scaled card', 160, 90, 24, { centerX: 90, centerY: 60, rotation: 0.3, scaleX: 1.1, scaleY: 0.95 }],
    ['a capsule', 120, 40, 20, { centerX: 64, centerY: 24, rotation: 0, scaleX: 1, scaleY: 1 }],
    ['a near-square card', 100, 100, 2, { centerX: 50, centerY: 50, rotation: -0.1, scaleX: 1, scaleY: 1 }],
  ])('rebuilds %s from the record alone within 0.8 px of the painted membrane', (_, width, height, radius, place) => {
    const body = pressed(width, height, radius);
    const ring = projectRing(body, 0, null, null);
    const outline = new Outline(document.body, document.body);
    const out = { x: 0, y: 0 };
    const n = ring.length;

    expect(outline.captureRing(ring, body, place)).toBe(true);
    expect(outline.count).toBe(n);

    let worst = 0;

    for (let i = 0; i < n; i++) {
      const sample = frameOf(ring, place, i);

      outline.point(i / n, out);
      expect(Math.hypot(out.x - sample.x, out.y - sample.y)).toBeLessThan(1e-3);

      const local = splineMid(ring, i, DEFAULT_CONFIG.curveTension);
      const cos = Math.cos(place.rotation);
      const sin = Math.sin(place.rotation);
      const sx = local.x * place.scaleX;
      const sy = local.y * place.scaleY;

      outline.point((i + 0.5) / n, out);
      worst = Math.max(worst, Math.hypot(out.x - (place.centerX + sx * cos - sy * sin), out.y - (place.centerY + sx * sin + sy * cos)));
    }

    expect(worst).toBeLessThan(0.8);
    expect(Math.max(...outline.table.subarray(0, 2 * n).map(Math.abs))).toBeGreaterThan(1);
    expect(outline.minX).toBeLessThan(outline.maxX);
    expect(Number.isFinite(outline.table[0])).toBe(true);
  });

  test('skips a write until some point moves past 0.5 px, measured from the last write', () => {
    const body = pressed(200, 60, 16);
    const ring = projectRing(body, 0, null, null);
    const outline = new Outline(document.body, document.body);
    const place = { centerX: 100, centerY: 30, rotation: 0, scaleX: 1, scaleY: 1 };

    outline.captureRing(ring, body, place);

    const version = outline.version;

    expect(outline.captureRing(ring, body, place)).toBe(false);

    const results = [1, 2, 3].map((k) => outline.captureRing(ring, body, { ...place, centerX: 100 + 0.2 * k }));

    expect(results).toEqual([false, false, true]);
    expect(outline.version).toBe(version + 1);

    // A corner change moves no point past the threshold, and still writes
    const resmoothed = { width: body.width, height: body.height, radius: body.radius, smoothing: body.smoothing ? 0 : 1 };

    expect(outline.captureRing(ring, resmoothed, { ...place, centerX: 100.6 })).toBe(true);

    expect(outline.captureRect(10, 10, 20, 8, 8)).toBe(true);
    expect(outline.captureRect(10.3, 10, 20, 8, 8)).toBe(false);
    expect(outline.captureRect(10, 10, 20, 8, 8, 0.05)).toBe(true);
  });

});

test("readRadius takes an ellipse's shorter axis and sums a calc()'s px and % terms", () => {
  const box = track('<div style="width:120px;height:40px"></div>').firstElementChild as HTMLElement;
  const computed = (value: string): number => {
    box.style.borderRadius = value;
    return readRadius(getComputedStyle(box).borderTopLeftRadius, 120, 40);
  };

  expect(computed('12px')).toBeCloseTo(12, 3);
  expect(computed('50%')).toBeCloseTo(20, 3);
  expect(computed('30px / 10px')).toBeCloseTo(10, 3);
  expect(computed('calc(10% + 4px)')).toBeCloseTo(8, 3);
  expect(computed('calc(20% - 2.5px)')).toBeCloseTo(5.5, 3);
});

describe('the outline store', () => {

  test('a glass body publishes, writes nothing at rest, and unpublishes on disconnect', async () => {
    const host = track('<droplet-card material="glass" idle="none" style="display:block;width:200px;height:80px">Glass</droplet-card>');
    const card = host.firstElementChild as DropletElement;

    await settle(6);

    const [outline] = outlinesIn(document);

    expect(outline?.owner).toBe(card);
    expect(outline!.count).toBeGreaterThan(0);

    await until(() => card.body?.isResting() === true);

    expect(card.body?.isResting()).toBe(true);

    const version = outline!.version;

    card.requestFrame();
    await settle(4);
    expect(outline!.version).toBe(version);

    card.remove();
    expect(outlinesIn(document).size).toBe(0);
  });

  test('every outline of a glass slider and switch lies inside the canvas it frames by', async () => {
    track('<droplet-slider material="glass" value="40"></droplet-slider><droplet-switch material="glass" checked></droplet-switch>');

    await settle(8);

    const outlines = [...outlinesIn(document)];
    const corner = { x: 0, y: 0 };

    // The slider's track and thumb, and the switch's track; its opaque thumb shows no glass
    expect(outlines.length).toBe(3);
    expect(outlines.some((outline) => outline.count === 0)).toBe(true);

    for (const outline of outlines) {
      expect(outline.frame.localName).toBe('canvas');
      expect(outline.frameW).toBeGreaterThan(0);

      for (const [x, y] of [[outline.minX, outline.minY], [outline.maxX, outline.minY], [outline.minX, outline.maxY], [outline.maxX, outline.maxY]] as const) {
        outline.toFrame(x, y, corner);
        expect(corner.x).toBeGreaterThan(-1);
        expect(corner.y).toBeGreaterThan(-1);
        expect(corner.x).toBeLessThan(outline.frameW + 1);
        expect(corner.y).toBeLessThan(outline.frameH + 1);
      }
    }
  });

  test('a canvas resized without a scroll gets its rect read again', async () => {
    const host = track('<droplet-card material="glass" idle="none" style="display:block;width:200px;height:80px">Glass</droplet-card>');
    const card = host.firstElementChild as DropletElement;

    await settle(6);

    const [outline] = outlinesIn(document);
    const width = outline!.frameW;
    const placed = outline!.placed;

    card.style.width = '260px';
    await until(() => outline!.frameW !== width);

    expect(outline!.frameW).toBeCloseTo(width + 60, 0);
    expect(outline!.placed).toBeGreaterThan(placed);
  });

  test('a jelly-* tag and a matte body publish nothing', async () => {
    track('<jelly-card material="glass" style="display:block;width:200px;height:80px">Legacy</jelly-card><droplet-card>Matte</droplet-card>');

    await settle(6);
    expect(outlinesIn(document).size).toBe(0);
  });

  test('a scroll moves resting outlines, and the watch stops with the last one', async () => {
    const host = track('<div style="height:3000px"><div style="width:120px;height:40px;border-radius:50%"></div></div>');
    const frame = host.firstElementChild!.firstElementChild!;
    const outline = new Outline(frame, frame, true);

    let top = 0;

    publishOutline(outline);

    try {
      await settle(2);

      expect(outline.rect?.top).toBeCloseTo(frame.getBoundingClientRect().top, 0);
      expect(outline.radius).toBeCloseTo(20, 1);

      const placed = outline.placed;
      const version = outline.version;

      top = outline.rect!.top;
      window.scrollTo(0, 200);
      await settle(2);

      expect(outline.placed).toBe(placed + 1);
      expect(outline.rect!.top).toBeCloseTo(top - 200, 0);
      expect(outline.version).toBe(version);
    } finally {
      unpublishOutline(outline);
    }

    window.scrollTo(0, 0);
    await settle(2);

    expect(outline.rect!.top).toBeCloseTo(top - 200, 0);
  });

});
