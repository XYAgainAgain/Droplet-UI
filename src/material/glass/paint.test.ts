import { describe, expect, test, vi } from 'vitest';

import { mount, settle } from '../../testing/index.js';
import '../../testing/define-all.js';

import type { DropletElement } from '../../element/index.js';
import { defaultRig, isDeclared, lightsFor, setLights, surfaceGate } from '../../light/index.js';
import { normalizeLight } from '../../light/model.js';
import { luminance } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import { FLOOR } from '../common.js';
import { glassShades } from '../lit/cache.js';
import { pageBehind } from './behind.js';
import type { GlassInkState } from './fill.js';
import { INK_ATTRIBUTE, INK_COLOR, INK_LUMINANCE } from './ink.js';
import { GLASS_GRID, glassShade, lightBehind, paintGlass } from './paint.js';
import type { ShadeInput } from './paint.js';
import { SMOKED } from './record.js';

const ring = (w: number, h: number) => ({ x: Float64Array.of(-w / 2, w / 2, w / 2, -w / 2), y: Float64Array.of(-h / 2, -h / 2, h / 2, h / 2), length: 4 });

describe('glass paint on a host', () => {
  test('a glass body never takes the lit path, and its label carries the ink', async () => {
    const host  = mount('<droplet-button material="glass" variant="platinum">Glass</droplet-button><droplet-button material="glass">Accent</droplet-button>');
    const [glass, accent] = [...host.children] as DropletElement[];
    const glassLit  = vi.spyOn(glass!, 'paintLit');
    const accentLit = vi.spyOn(accent!, 'paintLit');

    await settle(20);
    glass!.requestFrame();
    accent!.requestFrame();
    await settle(5);

    expect(glassLit).not.toHaveBeenCalled();
    expect(accentLit).toHaveBeenCalled();

    const ink = glass!.getAttribute(INK_ATTRIBUTE) as 'light' | 'dark';

    expect(['light', 'dark']).toContain(ink);
    expect(getComputedStyle(glass!.shadowRoot!.querySelector('button')!).color).toBe(colorOf(INK_COLOR[ink]));
    expect(accent!.hasAttribute(INK_ATTRIBUTE)).toBe(false);

    glass!.setAttribute('material', 'gloss');
    expect(glass!.hasAttribute(INK_ATTRIBUTE)).toBe(false);

    host.remove();
  });

  test('contrast="none" keeps the ink attribute', async () => {
    const host = mount('<droplet-card material="glass" contrast="none">Card</droplet-card>');

    await settle(20);
    expect(host.firstElementChild!.hasAttribute(INK_ATTRIBUTE)).toBe(true);

    host.remove();
  });
});

function colorOf (css: string): string {
  const probe = document.createElement('span');

  probe.style.color = css;
  document.body.append(probe);
  const out = getComputedStyle(probe).color;
  probe.remove();

  return out;
}

describe('the highlight cache', () => {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const lights = [normalizeLight({ kind: 'directional', angle: 330, elevation: 50, intensity: 0.4, id: 'key' })];

  const input = (key: object, w: number, h: number, layoutW = w, layoutH = h): ShadeInput => {
    const points = ring(w, h);

    return { key, points, bounds: { x: -w / 2, y: -h / 2, w, h }, layoutW, layoutH, glass: SMOKED, lights, viewX: 0, viewY: 0, extentX: w / 2, extentY: h / 2, measured: false, rotation: 0 };
  };

  test('hits while nothing changes, survives a small stretch, and rebuilds past it or on new light', () => {
    const key = {};

    expect(glassShade(ctx, input(key, 200, 80), 0)).toBe('miss');

    const first = glassShades.get(key);

    expect(first?.rim).toBeTruthy();
    expect(first?.spec).toBeTruthy();
    expect(glassShade(ctx, input(key, 200, 80), 1000)).toBe('hit');
    expect(glassShade(ctx, input(key, 210, 82, 200, 80), 2000)).toBe('hit');
    expect(glassShades.get(key)).toBe(first);

    expect(glassShade(ctx, input(key, 220, 80), 3000)).toBe('pending');
    expect(glassShade(ctx, input(key, 220, 80), 3500)).toBe('miss');
    expect(glassShades.get(key)).not.toBe(first);

    expect(glassShade(ctx, input(key, 400, 80), 4000)).toBe('miss');
    expect(glassShade(ctx, { ...input(key, 400, 80), lights: [...lights] }, 5000)).toBe('miss');

    const flip = {};

    expect(glassShade(ctx, input(flip, 200, 80), 0)).toBe('miss');

    for (let t = 100; t <= 600; t += 100) expect(glassShade(ctx, input(flip, t % 200 ? 210 : 200, 80), t)).toBe(t % 200 ? 'pending' : 'hit');

    expect(glassShade(ctx, input(flip, 210, 80), 700)).toBe('miss');
  });
});

describe('a track span', () => {
  test('ends in a round cap centered where the span ends, in either direction, clipped by the track', () => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const path = new Path2D();
    const points = { x: Float64Array.of(10, 210), y: Float64Array.of(10, 30), length: 2 };
    const alpha = (x: number, y: number): number => ctx.getImageData(x, y, 1, 1).data[3]!;

    ctx.canvas.width = 220;
    ctx.canvas.height = 40;
    path.roundRect(10, 10, 200, 20, 10);

    for (const [from, to] of [[10, 100], [100, 10]] as const) {
      ctx.clearRect(0, 0, 220, 40);
      paintGlass(ctx, path, points, 'rgb(0, 0, 0)', 0, undefined, { from, to, color: 'rgb(255, 0, 0)' }, { x: 10, y: 10, w: 200, h: 20 }, 0);

      // The cap's center is (100, 20) and its radius 10
      expect(alpha(104, 20)).toBe(255);
      expect(alpha(100, 12)).toBe(255);
      expect(alpha(108, 12)).toBe(0);
      expect(alpha(111, 20)).toBe(0);
      expect(alpha(5, 20)).toBe(0);
    }

    // A short span shrinks its caps, so a thumb resting on a middle origin shows no dot
    ctx.clearRect(0, 0, 220, 40);
    paintGlass(ctx, path, points, 'rgb(0, 0, 0)', 0, undefined, { from: 100, to: 100.5, color: 'rgb(255, 0, 0)' }, { x: 10, y: 10, w: 200, h: 20 }, 0);
    expect(alpha(102, 20)).toBe(0);
    expect(alpha(98, 20)).toBe(0);
  });
});

describe('what is behind the glass', () => {
  test("declared lights give per-channel bounds, and only a scope's array counts as declared", () => {
    const dark: [number, number, number] = [0, 0, 0];
    const bright: [number, number, number] = [0, 0, 0];

    lightBehind([
      normalizeLight({ kind: 'ambient', color: [0.2, 0.1, 0], intensity: 1, id: 'sky' }),
      normalizeLight({ kind: 'directional', color: [1, 0.5, 0.25], intensity: 1, id: 'sun' }),
    ], dark, bright);
    expect(dark.map((c) => +c.toFixed(3))).toEqual([0.2, 0.1, 0]);
    expect(bright.map((c) => +c.toFixed(3))).toEqual([1, 0.6, 0.25]);

    const scope = mount('<span></span>');

    setLights([{ kind: 'ambient', intensity: 0.5, id: 'rig-kitchen' }], { scope });
    expect(isDeclared(lightsFor(scope.firstElementChild!))).toBe(true);
    expect(isDeclared(defaultRig(false))).toBe(false);

    setLights(null, { scope });
    scope.remove();
  });

  test('composites the backgrounds under a host, through a shadow root, and gives up at an image', () => {
    const host  = mount('<div style="background: rgb(255, 255, 255)"><div style="background: rgba(255, 0, 0, 0.5)"><span></span></div></div>');
    const inner = host.querySelector('span')!;
    const out: [number, number, number] = [0, 0, 0];

    expect(pageBehind(inner, out)).toBe(true);
    expect(out.map((c) => +c.toFixed(2))).toEqual([1, 0.5, 0.5]);

    const shadowHost = host.querySelector('span')!;
    const deep = document.createElement('b');

    shadowHost.attachShadow({ mode: 'open' }).append(deep);
    expect(pageBehind(deep, out)).toBe(true);
    expect(out.map((c) => +c.toFixed(2))).toEqual([1, 0.5, 0.5]);

    (host.firstElementChild as HTMLElement).style.backgroundImage = 'linear-gradient(red, blue)';
    expect(pageBehind(inner, out)).toBe(false);

    host.remove();
  });
});

type Probe = { parts: WeakMap<object, { tone: RGB; state: GlassInkState }> };

const partOf = (el: DropletElement, key: object) => (el.glassHost as unknown as Probe).parts.get(key)!;

const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe('ink against the real page', () => {
  test('a dim declared light on a white page still gives a readable label', async () => {
    const host = mount('<div style="background: #ffffff; padding: 20px"><droplet-card material="glass">Card</droplet-card></div>');
    const page = host.firstElementChild as HTMLElement;
    const card = page.firstElementChild as DropletElement;

    setLights([{ kind: 'ambient', intensity: 0.05, id: 'dim' }], { scope: page });
    await settle(30);

    const { tone, state } = partOf(card, card.body!);
    const over = tone.map((c) => state.fill * c + (1 - state.fill)) as unknown as RGB;

    expect(contrast(luminance(over), INK_LUMINANCE[state.ink])).toBeGreaterThanOrEqual(4.4);

    setLights(null, { scope: page });
    host.remove();
  });

  test("a select's rows take the panel's ink when it differs from the trigger's", async () => {
    const host = mount(`<div style="background: #ffffff"><droplet-select material="glass" label="Plan" style="--droplet-color-background-surface: #000000">
      <droplet-option value="a">A</droplet-option><droplet-option value="b">B</droplet-option>
    </droplet-select></div>`);
    const page = host.firstElementChild as HTMLElement;
    const el   = page.firstElementChild as DropletElement & { openPanel (): void; panelBody: object };
    const dim  = 0.05;

    setLights([{ kind: 'ambient', intensity: dim, id: 'dim' }], { scope: page });
    el.openPanel();
    await settle(30);

    // Open, both parts share one tone and bounds, so they part only through hysteresis; this finds a page grey where both held inks stay
    const trigger = partOf(el, el.body!);
    const need    = (ink: 'light' | 'dark', back: number): number => {
      for (let i = Math.round(SMOKED.fill * 1000); i <= 1000; i++) {
        const a = i / 1000;

        if (contrast(luminance(trigger.tone.map((c) => a * c + (1 - a) * back) as unknown as RGB), INK_LUMINANCE[ink]) >= FLOOR) return a;
      }

      return Infinity;
    };
    const shift = 4 / 255;
    const bytes = [...Array(256).keys()].filter((v) => need('light', v / 255) <= need('dark', dim - shift) && need('light', v / 255 + shift) >= need('dark', dim));
    const byte  = bytes[bytes.length >> 1]!;

    expect(bytes.length).toBeGreaterThan(0);

    page.style.background = `rgb(${byte}, ${byte}, ${byte})`;
    window.dispatchEvent(new Event('droplet-theme-change'));
    await settle(30);

    const panel = partOf(el, el.panelBody);

    trigger.state.ink = 'dark';
    panel.state.ink = 'light';
    el.requestFrame();
    await settle(10);

    expect(trigger.state.ink).toBe('dark');
    expect(panel.state.ink).toBe('light');
    expect(el.getAttribute(INK_ATTRIBUTE)).toBe('dark');
    expect(getComputedStyle(el.shadowRoot!.querySelector('.row')!).color).toBe(colorOf(INK_COLOR.light));

    setLights(null, { scope: page });
    host.remove();
  });
});

describe('flash safety on glass', () => {
  test('a bright light swapping sides at constant power is held', async () => {
    const host = mount('<div style="background: #000000; padding: 40px"><droplet-card material="glass" style="width: 200px; height: 120px">Card</droplet-card></div>');
    const page = host.firstElementChild as HTMLElement;
    const card = page.firstElementChild as DropletElement;
    const swap = (angle: number) => setLights([
      { kind: 'ambient', intensity: 0.1, id: 'fill' },
      { kind: 'directional', angle, elevation: 20, intensity: 3, id: 'key' },
    ], { scope: page });

    swap(0);
    await settle(20);

    for (let i = 1; i <= 8; i++) {
      swap(i % 2 ? 180 : 0);
      await settle(2);
    }

    expect(surfaceGate(card, card.body!, GLASS_GRID, document, performance.now(), () => []).gain).toBeLessThan(1);

    setLights(null, { scope: page });
    host.remove();
  });
});
