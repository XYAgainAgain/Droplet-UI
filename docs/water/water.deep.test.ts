import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { engine } from 'droplet-ui';
import { createWater } from './water.js';

type Water = Awaited<ReturnType<typeof createWater>>;
interface Band { r: number; g: number; b: number; lum: number }
interface Shot { top: Band; bottom: Band; all: Band }

const NOON = null;
const LOW_SUN = { angle: 290 };
const NIGHT = { angle: 180, intensity: 0 };

const root = document.documentElement;
let host: HTMLDivElement;
let water: Water | null = null;
const hasWebGL2 = !!document.createElement('canvas').getContext('webgl2');

function band (data: Uint8ClampedArray, width: number, from: number, to: number): Band {
  let r = 0, g = 0, b = 0;
  for (let i = from * width * 4; i < to * width * 4; i += 4) {
    r += data[i]!; g += data[i + 1]!; b += data[i + 2]!;
  }
  const n = (to - from) * width;
  return { r: r / n, g: g / n, b: b / n, lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / n };
}

// Read inside the frame callback, since a later task can see a cleared WebGL drawing buffer
function capture (canvas: HTMLCanvasElement): Shot {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const context = copy.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(canvas, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, copy.width, copy.height);
  const tenth = Math.max(1, Math.floor(height / 10));
  return { top: band(data, width, 0, tenth), bottom: band(data, width, height - tenth, height), all: band(data, width, 0, height) };
}

// Applies a change and resolves with the frame it draws
function shoot (change: (w: Water) => void): Promise<Shot> {
  const w = water!;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error('no frame drawn')); }, 5000);
    const stop = w.onFrame(() => {
      clearTimeout(timer);
      stop();
      resolve(capture(w.renderer()!.canvas));
    });
    change(w);
  });
}

const frames = (fn: () => void, count: number): Promise<void> => new Promise((resolve) => {
  let left = count;
  const tick = (): void => { fn(); if (--left > 0) requestAnimationFrame(tick); else resolve(); };
  requestAnimationFrame(tick);
});

async function scene (theme: 'dark' | 'light', sun: object | null, depth: number): Promise<Shot> {
  // Depth 0.5 is never a target, so the second change always draws
  await shoot((w) => w.setDepth(0.5));
  return shoot((w) => { w.setTheme(theme); w.setSun(sun); w.setDepth(depth); });
}

beforeAll(async () => {
  // Frozen, so every change draws exactly one frame at a fixed clock
  root.setAttribute('data-droplet-motion', 'reduce');
  host = document.createElement('div');
  host.style.cssText = 'position: fixed; inset: 0;';
  document.body.append(host);
  if (hasWebGL2) water = await createWater(host, { backend: 'webgl2' });
});

afterAll(() => {
  water?.destroy();
  host.remove();
  root.removeAttribute('data-droplet-motion');
});

const warmth = (b: Band): number => b.r / b.b;

describe('water', () => {
  it('draws the scene facts at both themes and three times of day', async (context) => {
    if (!hasWebGL2) context.skip('no WebGL2 in this browser');
    const shots: Record<string, Shot> = {};
    for (const theme of ['dark', 'light'] as const) {
      for (const [name, sun] of [['noon', NOON], ['low', LOW_SUN], ['night', NIGHT]] as const) {
        for (const depth of [0, 1]) shots[`${theme} ${name} ${depth}`] = await scene(theme, sun, depth);
      }
    }
    for (const theme of ['dark', 'light']) {
      const at = (name: string, depth: number): Shot => shots[`${theme} ${name} ${depth}`]!;
      expect(at('noon', 0).top.lum, `${theme}: top brighter than bottom`).toBeGreaterThan(at('noon', 0).bottom.lum + 20);
      expect(at('night', 0).all.lum, `${theme}: night darker than noon`).toBeLessThan(at('noon', 0).all.lum * 0.5);
      expect(at('noon', 1).bottom.lum, `${theme}: seabed lit below open water`).toBeGreaterThan(at('noon', 1).top.lum * 2);
      expect(warmth(at('noon', 1).bottom), `${theme}: sand reads warm`).toBeGreaterThan(warmth(at('noon', 1).top) * 2);
      expect(warmth(at('low', 1).bottom), `${theme}: low sun warmer than noon`).toBeGreaterThan(warmth(at('noon', 1).bottom) * 1.08);
    }
    const dark = shots['dark noon 0']!.all, light = shots['light noon 0']!.all;
    expect(Math.abs(dark.lum - light.lum), 'themes differ').toBeGreaterThan(20);
  });

  it('draws a frozen frame once under reduced motion', async (context) => {
    if (!hasWebGL2) context.skip('no WebGL2 in this browser');
    await shoot((w) => w.setDepth(0.25));
    const before = water!.status().frames;
    // A second engine client keeps ticking, so a water draw on any tick would count
    let ticks = 0;
    const keep = engine.afterFrame(() => ++ticks < 30);
    keep.request();
    await frames(() => {}, 40);
    keep.remove();
    expect(ticks).toBeGreaterThan(10);
    expect(water!.status().reducedMotion).toBe(true);
    expect(water!.status().frames).toBe(before);
  });

  it('leaves no canvas when the start is aborted before the backend settles', async (context) => {
    if (!hasWebGL2) context.skip('no WebGL2 in this browser');
    const spare = document.createElement('div');
    document.body.append(spare);
    const controller = new AbortController();
    const reason = new Error('unmounted');
    const start = createWater(spare, { signal: controller.signal });
    controller.abort(reason);
    await expect(start).rejects.toBe(reason);
    expect(spare.childElementCount).toBe(0);
    spare.remove();
  });
});
