import { afterEach, describe, expect, test, vi } from 'vitest';
import { server } from 'vitest/browser';

import type { DropletElement } from '../../element/index.js';
import { mount, raf } from '../../testing/index.js';
import '../../testing/define-all.js';

import { backdropProperty, engineOf } from './capability.js';
import { ClipStore, filterCap, foldLayerTier, GlassLayer, LAYER_REFRACT, membraneClip, refractEngine, scrollFallback, scrollPaused, setGlassRefraction } from './css.js';
import { MAX_MOVING_LAYERS, movingLayers, queuedLayers } from './guard.js';
import { mapCache } from './map.js';
import { Outline } from './outline.js';
import { TINTED } from './record.js';
import type { GlassRecord } from './record.js';
import { cssTier, RENDERING_CHANGE_EVENT, surfaceTier } from './tier.js';
import type { RenderingChangeDetail } from './tier.js';

const GLASS = { blur: 8 } as GlassRecord;

const vertices = (path: string): Array<[number, number]> => [...path.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

async function until (done: () => boolean, ms = 6000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

function offPolygon (x: number, y: number, poly: Array<[number, number]>): number {
  let best = Infinity;

  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!;
    const [bx, by] = poly[(i + 1) % poly.length]!;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));

    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }

  return best;
}

// The outline's furthest point from the clip, sampled every ~0.25 px of perimeter
function worstGap (outline: Outline, path: string): number {
  const poly = vertices(path);
  const steps = Math.ceil(outline.perimeter * 4);
  const at = { x: 0, y: 0 };
  let worst = 0;

  for (let i = 0; i < steps; i++) {
    outline.point(i / steps, at);
    worst = Math.max(worst, offPolygon(at.x, at.y, poly));
  }

  return worst;
}

describe('the CSS layer', () => {

  const restore: Array<() => void> = [];

  afterEach(() => {
    for (const undo of restore.splice(0)) undo();
  });

  test('the tier table', () => {
    const rows = (['high', 'medium', 'low'] as const).map((quality) => [quality, cssTier(quality, false), cssTier(quality, true)]);

    expect(rows).toEqual([['high', 'blur', 'blur'], ['medium', 'tint', 'blur'], ['low', 'tint', 'tint']]);

    for (const quality of ['high', 'medium', 'low'] as const) {
      for (const moving of [false, true]) {
        expect(surfaceTier(null, true, quality, moving)).toBe('lens');
        expect(surfaceTier(null, false, quality, moving)).toBe(cssTier(quality, moving));

        for (const lens of [false, true]) {
          expect(surfaceTier('forced-colors', lens, quality, moving)).toBe('opaque');
          expect(surfaceTier('reduced-transparency', lens, quality, moving)).toBe('opaque');
        }
      }
    }

    expect([foldLayerTier(null, null), foldLayerTier('blur', null), foldLayerTier('blur', 'mirror'), foldLayerTier('refract', 'mirror')]).toEqual([null, 'blur', 'mirror', 'refract']);
  });

  test('13 moving layers: 12 blur, the 13th waits and blurs when one settles', () => {
    const panels = Array.from({ length: 13 }, () => document.body.appendChild(document.createElement('div')));
    const layers = panels.map((panel) => GlassLayer.inPanel(panel));
    const woken = layers.map(() => 0);

    restore.push(() => {
      for (const layer of layers) layer.remove();
      for (const panel of panels) panel.remove();
    });

    layers.forEach((layer, i) => {
      layer.wake = () => { woken[i]! += 1; };
      layer.hold(true, GLASS, false, true);
    });

    expect(layers.map((layer) => layer.tier ?? 'tint')).toEqual([...Array(12).fill('blur'), 'tint']);
    expect([movingLayers(document), queuedLayers(document), MAX_MOVING_LAYERS]).toEqual([12, 1, 12]);

    layers[0]!.hold(true, GLASS, false, false);
    expect([woken[12], layers[0]!.tier]).toEqual([1, 'blur']);

    layers[12]!.hold(true, GLASS, false, true);
    expect([layers[12]!.tier, movingLayers(document), queuedLayers(document)]).toEqual(['blur', 12, 0]);

    layers[0]!.hold(true, GLASS, false, true);
    expect(queuedLayers(document)).toBe(1);
    layers[0]!.hold(false, GLASS, false);
    expect([queuedLayers(document), woken.slice(1, 12).every((n) => n === 0)]).toEqual([0, true]);
  });

  test('the clip follows the outline in frame px and skips a move under 0.25 px', () => {
    const outline = new Outline(document.body, document.body);
    const store = new ClipStore();

    outline.captureRect(50, 20, 50, 20, 0);
    expect(membraneClip(outline, store)).toBe("path('M0.0 0.0L100.0 0.0L100.0 40.0L0.0 40.0Z')");

    outline.cx += 0.2;
    expect(membraneClip(outline, store)).toBeNull();

    outline.cx += 0.1;
    expect(membraneClip(outline, store)!.startsWith("path('M0.3 0.0")).toBe(true);

    outline.cy += 0.3;
    expect(membraneClip(outline, store)!.startsWith("path('M0.3 0.3")).toBe(true);

    outline.cx = Number.NaN;
    expect(membraneClip(outline, store)).toBeNull();
  });

  test('the clip stays within 1 px of a rounded and a dented outline', () => {
    const report: string[] = [];

    for (const [w, h, r] of [[120, 40, 20], [300, 200, 24], [600, 400, 26]] as const) {
      const outline = new Outline(document.body, document.body);

      outline.captureRect(w / 2, h / 2, w / 2, h / 2, r);

      const rest = membraneClip(outline, new ClipStore())!;

      expect(worstGap(outline, rest), `${w}×${h} at rest`).toBeLessThan(1);

      outline.count = 240;
      outline.table = new Float32Array(480);

      for (let i = 0; i < 240; i++) {
        const along = (i / 240) * outline.perimeter - (w / 2 - r);

        outline.table[2 * i] = -8 * Math.exp(-((along / 20) ** 2));
      }

      const t0 = performance.now();
      const dented = membraneClip(outline, new ClipStore())!;
      const cost = performance.now() - t0;

      expect(worstGap(outline, dented), `${w}×${h} dented`).toBeLessThan(1);
      report.push(`${w}×${h} r${r}: ${vertices(rest).length} points at rest, ${vertices(dented).length} dented, ${cost.toFixed(3)} ms`);
    }

    console.log(`clip cost ${server.browser}: ${report.join('; ')}`);
  });

  test('a moving layer claims once per filter and releases once', () => {
    const panel = document.body.appendChild(document.createElement('div'));
    const claim = vi.spyOn(filterCap, 'claim');
    const release = vi.spyOn(filterCap, 'release');

    restore.push(() => {
      claim.mockRestore();
      release.mockRestore();
      panel.remove();
    });

    const layer = GlassLayer.inPanel(panel);

    expect([panel.style.position, panel.style.isolation]).toEqual(['relative', 'isolate']);

    layer.hold(true, GLASS, true, true);
    layer.hold(true, GLASS, true, true);
    layer.hold(true, GLASS, true, true);
    expect([claim.mock.calls.length, release.mock.calls.length, layer.tier]).toEqual([1, 0, 'blur']);

    layer.hold(false, GLASS);
    expect([claim.mock.calls.length, release.mock.calls.length, layer.filtered]).toEqual([1, 1, false]);

    layer.hold(true, GLASS, false, true);
    layer.hold(false, GLASS);
    expect(layer.filtered).toBe(true);
    layer.hold(true, GLASS, true, true);
    expect([claim.mock.calls.length, release.mock.calls.length]).toEqual([2, 1]);

    layer.hold(false, GLASS, false);
    expect([claim.mock.calls.length, release.mock.calls.length, layer.tier]).toEqual([2, 2, null]);
    expect([panel.style.position, panel.style.isolation]).toEqual(['relative', 'isolate']);

    layer.hold(true, GLASS, false);
    expect([claim.mock.calls.length, layer.tier]).toEqual([2, 'blur']);
    layer.hold(true, GLASS, false, true);
    layer.hold(true, GLASS, false);
    expect([claim.mock.calls.length, release.mock.calls.length, layer.tier]).toEqual([3, 3, 'blur']);

    layer.hold(true, GLASS, true, true);
    layer.remove();
    expect([claim.mock.calls.length, release.mock.calls.length]).toEqual([4, 4]);
    expect([panel.style.position, panel.style.isolation, panel.childElementCount]).toEqual(['', '', 0]);

    const kept = GlassLayer.inPanel(panel);

    panel.style.isolation = 'auto';
    kept.remove();
    expect([panel.style.position, panel.style.isolation]).toEqual(['', 'auto']);

    panel.style.cssText = 'position: static !important; isolation: auto';
    GlassLayer.inPanel(panel).remove();
    expect([panel.style.position, panel.style.getPropertyPriority('position'), panel.style.isolation]).toEqual(['static', 'important', 'auto']);
  });

  test('a blurred layer bends in Chromium alone, and two layers of one shape share one map', async () => {
    const box = mount('<div style="position:relative;width:240px;height:160px"><span></span></div>');
    const anchor = box.querySelector('span')!;
    const outline = new Outline(document.body, document.body);
    const blink = engineOf(document) === 'blink';
    const bakes = mapCache.bakes;
    const glass = { ...TINTED, strength: 77 };
    const layers = [GlassLayer.before(anchor), GlassLayer.before(anchor)];

    setGlassRefraction(true);
    restore.push(() => {
      for (const layer of layers) layer.remove();
      box.remove();
      setGlassRefraction(false);
    });
    outline.captureRect(120, 80, 100, 60, 20);

    for (const layer of layers) {
      layer.place(0, 0, 240, 160);
      layer.hold(true, glass);
      layer.clip(outline);
    }

    if (blink) await until(() => layers.every((layer) => layer.tier === 'refract'));
    else for (let i = 0; i < 4; i++) await raf();

    const term = layers[0]!.el.style.getPropertyValue(LAYER_REFRACT);

    expect([mapCache.bakes - bakes, layers[1]!.el.style.getPropertyValue(LAYER_REFRACT) === term]).toEqual([blink ? 1 : 0, true]);
    expect(getComputedStyle(layers[0]!.el).getPropertyValue(backdropProperty(document)).includes('url(')).toBe(blink);

    const of = refractEngine.of;

    restore.push(() => {
      refractEngine.of = of;
    });
    refractEngine.of = () => 'gecko';
    layers[0]!.hold(true, { ...glass });
    expect([layers[0]!.tier, layers[0]!.el.style.getPropertyValue(LAYER_REFRACT)]).toEqual(['blur', '']);
  });

  test.skipIf(server.browser !== 'chromium')('a refracting layer drops its term for a shape that cannot bake, with no bake asked', async () => {
    const box = mount('<div style="position:relative;width:240px;height:160px"><span></span></div>');
    const outline = new Outline(document.body, document.body);
    const layer = GlassLayer.before(box.querySelector('span')!);
    const tiers: string[] = [];

    setGlassRefraction(true);
    restore.push(() => {
      layer.remove();
      box.remove();
      setGlassRefraction(false);
    });
    layer.onTier = () => tiers.push(String(layer.tier));
    outline.captureRect(120, 80, 100, 60, 20);
    layer.place(0, 0, 240, 160);
    layer.hold(true, TINTED);
    layer.clip(outline);
    await until(() => layer.tier === 'refract');

    const bakes = mapCache.bakes;

    layer.place(0, 0, 1500, 1100);
    expect(layer.tier).toBe('blur');
    layer.place(0, 0, 240, 160);
    expect(layer.tier).toBe('refract');
    layer.hold(true, { ...TINTED, strength: 0.24 });
    expect(layer.tier).toBe('blur');
    layer.hold(true, { ...TINTED, ior: 1.004 });
    expect(layer.tier).toBe('blur');
    for (let i = 0; i < 3; i++) await raf();
    expect([mapCache.bakes - bakes, tiers]).toEqual([0, ['refract']]);
  });

  test('a card at medium bends while blurred and drops both at rest', async () => {
    const host = mount('<droplet-card material="tinted" quality="high" style="display:block;width:300px;height:200px"></droplet-card>');
    const card = host.firstElementChild as DropletElement;
    const layer = (): HTMLElement | null => card.shadowRoot!.querySelector<HTMLElement>('[part~="glass"]');

    setGlassRefraction(true);
    restore.push(() => {
      host.remove();
      setGlassRefraction(false);
    });
    await until(() => card.renderingTier === (engineOf(document) === 'blink' ? 'refract' : 'blur'));

    card.setAttribute('quality', 'medium');
    await until(() => card.renderingTier === 'tint' && getComputedStyle(layer()!).getPropertyValue(backdropProperty(document)) === 'none');
    expect(getComputedStyle(layer()!).getPropertyValue(LAYER_REFRACT)).toBe('');
  });

  test('a pinned layer covers its padded pane across a sideways scroll, left to right and right to left', async () => {
    const seen: string[] = [];

    for (const dir of ['ltr', 'rtl']) {
      const panel = mount(`<div dir="${dir}" style="width:200px;height:120px;padding:20px 30px 20px 10px;overflow:auto"><div style="width:600px;height:400px"></div></div>`).firstElementChild as HTMLElement;
      const layer = GlassLayer.inPanel(panel);
      // The layer's box against the scrollport's, which a start-side scrollbar moves
      const cover = (): number[] => {
        const a = layer.el.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        const left = p.left + panel.clientLeft;
        const top = p.top + panel.clientTop;

        return [a.left - left, a.top - top, left + panel.clientWidth - a.right, top + panel.clientHeight - a.bottom];
      };

      restore.push(() => panel.parentElement!.remove());
      layer.measure();
      layer.fit(2, 10);
      await raf();

      for (const far of [false, true]) {
        if (far) {
          panel.scrollLeft = dir === 'rtl' ? -panel.scrollWidth : panel.scrollWidth;
          panel.scrollTop = panel.scrollHeight;
          await raf();
          expect(Math.abs(panel.scrollLeft), 'scrolled past the padding').toBeGreaterThan(40);
          expect(panel.scrollTop).toBeGreaterThan(40);
        }

        const sides = cover();
        // The Windows WebKit build sticks no box sideways in a right-to-left scroller
        const checked = server.browser === 'webkit' && dir === 'rtl' && far ? [sides[1]!, sides[3]!] : sides;

        seen.push(`${dir} ${far ? 'far corner' : 'scroll 0'}: ${sides.map((v) => v.toFixed(1)).join(' ')}`);
        for (const side of checked) expect(Math.abs(side - 2), `${dir}, ${far ? 'far corner' : 'scroll 0'}: ${sides.join(' ')}`).toBeLessThanOrEqual(1);
      }

      expect(layer.pinned).toBe(true);
    }

    console.log(`pinned cover ${server.browser} (left top right bottom insets, px): ${seen.join('; ')}`);
  });

  test('refraction is off by default, and the switch moves a resting high card to refract and back', async () => {
    const host = mount('<droplet-card material="tinted" quality="high" style="display:block;width:300px;height:200px"></droplet-card>');
    const card = host.firstElementChild as DropletElement;
    const blink = engineOf(document) === 'blink';

    restore.push(() => {
      host.remove();
      setGlassRefraction(false);
    });
    await until(() => card.renderingTier === 'blur');
    for (let i = 0; i < 10; i++) await raf();
    expect(card.renderingTier).toBe('blur');

    setGlassRefraction(true);
    await until(() => card.renderingTier === (blink ? 'refract' : 'blur'));

    setGlassRefraction(false);
    expect(card.renderingTier).toBe('blur');
  });

  test('a scroll drops a bending card to the blur with reason motion, and it bends again once the scroll settles', async () => {
    const host = mount('<droplet-card material="tinted" quality="high" idle="none" style="display:block;width:300px;height:200px"></droplet-card>');
    const card = host.firstElementChild as DropletElement;
    const reasons: string[] = [];

    restore.push(() => {
      host.remove();
      setGlassRefraction(false);
    });

    if (engineOf(document) !== 'blink') return;

    setGlassRefraction(true);
    await until(() => card.renderingTier === 'refract');
    for (let i = 0; i < 6; i++) await raf();
    card.addEventListener(RENDERING_CHANGE_EVENT, (event) => reasons.push((event as CustomEvent<RenderingChangeDetail>).detail.reason));

    document.dispatchEvent(new Event('scroll'));
    await until(() => card.renderingTier === 'blur');
    await until(() => reasons.length === 1);

    const paused = performance.now();

    await until(() => card.renderingTier === 'refract');
    expect(performance.now() - paused).toBeGreaterThan(100);
    await until(() => reasons.length === 2);
    expect(reasons).toEqual(['motion', 'motion']);

    scrollFallback.on = false;
    restore.push(() => { scrollFallback.on = true; });
    document.dispatchEvent(new Event('scroll'));
    for (let i = 0; i < 10; i++) await raf();
    expect(card.renderingTier).toBe('refract');
  });

  test('a scroll in a same-origin iframe holds its layers until the scroll there settles', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const doc = frame.contentDocument!;
    const view = frame.contentWindow!;
    const layer = GlassLayer.inPanel(doc.body.appendChild(doc.createElement('div')));
    const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const seen: boolean[] = [];

    restore.push(() => {
      layer.remove();
      frame.remove();
    });
    layer.hold(true, GLASS, false);

    for (let i = 0; i < 10; i++) {
      if (i > 0) seen.push(scrollPaused(doc));
      doc.dispatchEvent(new (view as unknown as typeof globalThis).Event('scroll'));
      await wait(60);
    }

    expect(seen.every(Boolean)).toBe(true);
    await wait(400);
    expect(scrollPaused(doc)).toBe(false);
  });

  test('a clear card with no blur keeps a layer that sets no filter, and the switch alone makes it refract', async () => {
    const host = mount('<droplet-card material="clear" quality="high" idle="none" style="display:block;width:310px;height:200px"></droplet-card>');
    const card = host.firstElementChild as DropletElement;
    const layer = (): HTMLElement | null => card.shadowRoot!.querySelector<HTMLElement>('[part~="glass"]');
    const blink = engineOf(document) === 'blink';
    const reasons: string[] = [];

    restore.push(() => {
      host.remove();
      setGlassRefraction(false);
    });
    card.addEventListener(RENDERING_CHANGE_EVENT, (event) => reasons.push((event as CustomEvent<RenderingChangeDetail>).detail.reason));

    // An engine that bends nothing takes no layer when there is no blur
    if (engineOf(document) === 'webkit') {
      for (let i = 0; i < 6; i++) await raf();
      expect([card.renderingTier, layer()]).toEqual(['tint', null]);
      return;
    }

    await until(() => layer() !== null);
    for (let i = 0; i < 6; i++) await raf();
    expect([card.renderingTier, getComputedStyle(layer()!).getPropertyValue(backdropProperty(document))]).toEqual(['tint', 'none']);

    setGlassRefraction(true);

    if (blink) {
      await until(() => card.renderingTier === 'refract');
      expect(reasons.at(-1)).toBe('ready');
      expect(getComputedStyle(layer()!).getPropertyValue(backdropProperty(document))).toMatch(/^url\(.*blur\(0px\)$/);
    } else {
      for (let i = 0; i < 6; i++) await raf();
      expect(card.renderingTier).toBe('tint');
    }

    setGlassRefraction(false);
    expect(card.renderingTier).toBe('tint');
    await raf();
    expect(getComputedStyle(layer()!).getPropertyValue(backdropProperty(document))).toBe('none');
  });

  test('engine detection and the backdrop property match the browser', () => {
    const expected = { chromium: 'blink', firefox: 'gecko', webkit: 'webkit' }[server.browser];

    expect(engineOf(document)).toBe(expected);
    expect(backdropProperty(document)).toBe('backdrop-filter');

    const prefixed = { defaultView: { CSS: { supports: (property: string) => property.startsWith('-webkit-') } } } as unknown as Document;

    expect(backdropProperty(prefixed)).toBe('-webkit-backdrop-filter');

    const late = { defaultView: null } as { defaultView: unknown };

    expect(engineOf(late as Document)).toBe('webkit');
    late.defaultView = { navigator: { userAgentData: {} }, CSS: { supports: () => false } };
    expect(engineOf(late as Document)).toBe('blink');
  });

});
