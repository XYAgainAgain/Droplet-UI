import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cdp, page, server } from 'vitest/browser';

import { DEFAULT_CONFIG } from '../core/index.js';
import type { DropletConfig } from '../core/index.js';
import { registerPreset } from '../presets/index.js';
import { mount, settle } from '../testing/index.js';

import { DropletElement } from './index.js';
import '../testing/define-all.js';
import { DropletButton } from '../components/button/index.js';
import { DropletSwitch } from '../components/switch/index.js';
import { defineCompat } from '../compat/index.js';
import { MATTE } from '../material/index.js';
import { CLEAR, TINTED } from '../material/glass/record.js';
import { setThemeMode } from '../theme/runtime.js';
import type { PainterFrame } from './index.js';
import { engine } from '../core/engine.js';
import { mediaList } from '../utilities/index.js';
import { raf } from '../testing/index.js';
import { backdropProperty } from '../material/glass/capability.js';
import { refractEngine, setGlassRefraction } from '../material/glass/css.js';
import { lensDrawn, lensesDrawn, outlinesIn, registerBackdrop } from '../material/glass/registry.js';
import type { Outline } from '../material/glass/outline.js';
import { RENDERING_CHANGE_EVENT } from '../material/glass/tier.js';
import { SURFACE_FILL } from '../material/glass/surface.js';
import type { RenderingChangeDetail } from '../material/glass/tier.js';
import { GlassHost } from './glass.js';
import type { RenderingTier } from './glass.js';

class PlainJelly extends DropletElement {}

customElements.define('jelly-plain-unconverted', PlainJelly);

test('the resolver half is opt-in and off by default', () => {
  expect(DropletElement.usesResolver).toBe(false);
  expect(PlainJelly.usesResolver).toBe(false);
});

test('an unconverted subclass connects without the scope bridge or a resolve', async () => {
  registerPreset('feel', 'test-unconverted', { pressure: 901 }, { override: true });

  const host = mount('<div data-droplet-feel="test-unconverted" data-droplet-quality="low"><jelly-plain-unconverted style="display:block;width:80px;height:40px"></jelly-plain-unconverted></div>');
  await settle();

  const el = host.firstElementChild!.firstElementChild as PlainJelly;
  const scope = host.firstElementChild as HTMLElement;

  // The scope bridge mirrors these onto inline properties; an unconverted connect must not install it
  expect(scope.style.getPropertyValue('--droplet-feel')).toBe('');
  expect(scope.style.getPropertyValue('--droplet-quality')).toBe('');

  expect(el.resolvedRecord).toBeUndefined();
  expect(el.scopeUnsubscribe).toBeNull();
  expect(el.body!.config.pressure).toBe(DEFAULT_CONFIG.pressure);
  expect(el.body!.config.samples).toBe(DEFAULT_CONFIG.samples);

  host.remove();
});

test('out-of-gamut and tiny computed channels parse signed and clip to sRGB', async () => {
  const host = mount('<jelly-plain-unconverted style="display:block;width:80px;height:40px"></jelly-plain-unconverted>');
  await settle();

  const el = host.firstElementChild as PlainJelly;

  expect(el.rgbaTuple('color(display-p3 1 0 0)')).toEqual([255, 0, 0, 1]);
  expect(el.rgbaTuple('color(display-p3 0 1 0 / 0.5)')).toEqual([0, 255, 0, 0.5]);
  expect(el.rgbaTuple('rgb(0.00001 0 0)')).toEqual([0, 0, 0, 1]);

  host.remove();
});

test('a resolved color follows a token change at once, and the probes stay bounded', async () => {
  const host = mount('<div style="--droplet-fill: rgb(10, 20, 30)"><jelly-plain-unconverted style="display:block;width:80px;height:40px"></jelly-plain-unconverted></div>');
  await settle();

  const scope = host.firstElementChild as HTMLElement;
  const el    = scope.firstElementChild as PlainJelly;
  const spans = (): number => el.shadowRoot!.querySelectorAll('span').length;

  expect(el.rgbaTuple('var(--droplet-fill)')).toEqual([10, 20, 30, 1]);

  scope.style.setProperty('--droplet-fill', 'rgb(200, 100, 50)');
  expect(el.rgbaTuple('var(--droplet-fill)')).toEqual([200, 100, 50, 1]);

  const before = spans();

  for (let i = 0; i < 40; i++) el.rgbaTuple(`rgb(${i} 0 0)`);

  expect(spans() - before).toBeLessThanOrEqual(12);
  expect(el.rgbaTuple('rgb(39 0 0)')).toEqual([39, 0, 0, 1]);
  expect(el.probe?.parentNode).toBe(el.shadowRoot);

  const full = spans();

  for (let i = 0; i < 40; i++) expect(el.rgbaTuple(el.colorString([i, 9, 9, i / 40]))).toEqual([i, 9, 9, i / 40]);

  expect(spans()).toBe(full);

  host.remove();
});

class ShiftedJelly extends DropletElement {
  override jellyBox (): ReturnType<DropletElement['jellyBox']> {
    const box = super.jellyBox();

    return { ...box, screenX: box.screenX + 10 };
  }
}

customElements.define('jelly-shifted-box', ShiftedJelly);

test('a Jelly UI subclass overriding jellyBox moves where a pointer lands', async () => {
  const host = mount('<jelly-plain-unconverted style="display:block;width:80px;height:40px"></jelly-plain-unconverted><jelly-shifted-box style="display:block;width:80px;height:40px"></jelly-shifted-box>');
  await settle();

  const [plain, shifted] = [...host.children] as DropletElement[];
  const at = (el: DropletElement): number => el.toLocal(el.dropletBox().screenX, el.dropletBox().screenY).x;

  expect(at(plain!)).toBeCloseTo(0, 5);
  expect(at(shifted!)).toBeCloseTo(-10, 5);

  host.remove();
});

test('a press maps into body coordinates through a mirrored or rotated ancestor', async () => {
  const host = mount('<div style="display:inline-block"><jelly-plain-unconverted style="display:block;width:80px;height:40px"></jelly-plain-unconverted></div>');
  const wrap = host.firstElementChild as HTMLElement;
  const el   = wrap.firstElementChild as DropletElement;
  const land = async (transform: string): Promise<[number, number]> => {
    wrap.style.transform = transform;
    await settle(1);

    const r     = el.getBoundingClientRect();
    const local = el.toLocal(r.left + r.width / 2 + 20, r.top + r.height / 2);

    return [local.x, local.y];
  };

  for (const [transform, x, y] of [['none', 20, 0], ['scaleX(-1)', -20, 0], ['rotate(90deg)', 0, -20], ['scale(2)', 10, 0]] as const) {
    const [lx, ly] = await land(transform);

    expect(lx, transform).toBeCloseTo(x, 1);
    expect(ly, transform).toBeCloseTo(y, 1);
  }

  host.remove();
});

test('local coordinates follow synchronous layout changes without adding scroll overflow', async () => {
  const host = mount('<div style="width:100px;height:50px;overflow:auto"><jelly-plain-unconverted style="display:block;width:80.5px;height:40px"></jelly-plain-unconverted></div>');
  const scroll = host.firstElementChild as HTMLElement;
  const el = scroll.firstElementChild as DropletElement;
  await settle();

  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2 + 10;
  const y = rect.top + rect.height / 2;
  const scale = rect.width / el.offsetWidth;
  const children = el.shadowRoot!.childElementCount;

  expect.soft(el.toLocal(x, y, null).x).toBe((x - el.jellyBox().screenX) / scale);
  expect.soft([el.shadowRoot!.childElementCount - children, scroll.scrollHeight]).toEqual([1, 50]);

  el.style.left = '10px';
  expect(el.toLocal(x, y, null).x).toBe(0);

  host.remove();
});

test('an unconverted connect never attaches ElementInternals', async () => {
  const spy = vi.spyOn(HTMLElement.prototype, 'attachInternals');

  // Defined after the spy so the upgrade itself is observed, not just the connect
  class LateJelly extends DropletElement {}
  customElements.define('jelly-plain-late', LateJelly);

  const host = mount('<jelly-plain-late style="display:block;width:80px;height:40px"></jelly-plain-late>');
  await settle();

  expect(host.firstElementChild).toBeInstanceOf(LateJelly);
  expect(spy).not.toHaveBeenCalled();

  spy.mockRestore();
  host.remove();
});

test('reading feel on an unconverted subclass resolves without touching the body', async () => {
  const host = mount('<jelly-plain-unconverted style="width:120px;height:40px"></jelly-plain-unconverted>');
  await settle();

  const el = host.firstElementChild as DropletElement;
  const resize = vi.spyOn(el.body!, 'resize');

  expect(el.feel).toBe('gel');
  expect(el.quality).toBe('medium');
  expect(resize).not.toHaveBeenCalled();

  resize.mockRestore();
  host.remove();
});

test('config on an unconverted subclass stores the raw value without validating', async () => {
  const host = mount('<jelly-plain-unconverted style="display:block;width:80px;height:40px"></jelly-plain-unconverted>');
  await settle();

  const el = host.firstElementChild as PlainJelly;
  const raw = { pressure: 123 };

  el.config = raw;

  expect(el.config).toBe(raw);
  expect(el.resolvedRecord).toBeUndefined();

  host.remove();
});

test('a raw config assigned before connection seeds the first unconverted body', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const el   = document.createElement('jelly-plain-unconverted') as PlainJelly;

  el.setAttribute('style', 'display:block;width:80px;height:40px');

  // Includes a key the resolver would strip, proving no validation ran
  const raw = { pressure: 321, notAConfigKey: 7 } as unknown as Partial<DropletConfig>;

  el.config = raw;

  const host = mount('');

  host.appendChild(el);
  await settle();

  expect(el.config).toBe(raw);
  expect(el.resolvedRecord).toBeUndefined();
  expect(el.body!.config.pressure).toBe(321);
  expect((el.body!.config as unknown as Record<string, unknown>).notAConfigKey).toBe(7);
  expect(warn).not.toHaveBeenCalled();

  warn.mockRestore();
  host.remove();
});

// Paints the whole canvas, so every overhang pixel is deterministic at rest
class FloodJelly extends DropletElement {
  override paintSurface (frame: PainterFrame): void {
    frame.ctx.fillRect(-frame.width / 2, -frame.height / 2, frame.width, frame.height);
  }
}

customElements.define('jelly-flood', FloodJelly);

async function expectNoPageOverflow (dir: 'ltr' | 'rtl', edge: string): Promise<void> {
  const root = document.documentElement;
  const scroller = document.scrollingElement!;

  root.dir = dir;

  const before = { width: scroller.scrollWidth, height: scroller.scrollHeight };
  const host = mount(`<jelly-plain-unconverted style="position:absolute;${edge};bottom:0;width:40px;height:40px"></jelly-plain-unconverted>`);

  try {
    await settle();

    const el = host.firstElementChild as PlainJelly;

    // The overhang crosses the viewport edge by PAD, then by a grown pad, but adds no scroll
    for (const pad of [DropletElement.PAD, 240]) {
      el.grownPad = pad === DropletElement.PAD ? 0 : pad;
      el.sizeCanvas(el.dpr);

      const canvas = el.canvas.getBoundingClientRect();
      const crossing = dir === 'ltr' ? canvas.right - scroller.clientWidth : -canvas.left;

      expect(crossing).toBeCloseTo(pad, 0);
      expect(scroller.scrollWidth).toBe(scroller.clientWidth);
      expect(scroller.scrollWidth).toBe(before.width);
      expect(scroller.scrollHeight).toBe(before.height);
    }
  } finally {
    host.remove();
    root.removeAttribute('dir');
  }
}

test('a component flush against the right edge adds no page overflow', async () => {
  await expectNoPageOverflow('ltr', 'right:0');
});

test('a component flush against the left edge of an RTL page adds no page overflow', async () => {
  await expectNoPageOverflow('rtl', 'left:0');
});

test('a component at the edge of a scroll container leaves it unscrollable', async () => {
  const host = mount('<div style="width:200px;height:120px;overflow:auto;display:flex;justify-content:flex-end;align-items:flex-end"><jelly-plain-unconverted style="width:40px;height:40px"></jelly-plain-unconverted></div>');
  await settle();

  const panel = host.firstElementChild as HTMLElement;
  const el = panel.firstElementChild as PlainJelly;

  el.grownPad = 240;
  el.sizeCanvas(el.dpr);

  expect(panel.scrollWidth).toBe(panel.clientWidth);
  expect(panel.scrollHeight).toBe(panel.clientHeight);

  host.remove();
});

test('the canvas still extends PAD past the host box on every side', async () => {
  const host = mount('<jelly-plain-unconverted style="display:block;width:80px;height:40px;margin:60px"></jelly-plain-unconverted>');
  await settle();

  const el = host.firstElementChild as PlainJelly;
  const box = el.getBoundingClientRect();
  const canvas = el.canvas.getBoundingClientRect();
  const pad = DropletElement.PAD;

  expect(canvas.left).toBeCloseTo(box.left - pad, 0);
  expect(canvas.top).toBeCloseTo(box.top - pad, 0);
  expect(canvas.right).toBeCloseTo(box.right + pad, 0);
  expect(canvas.bottom).toBeCloseTo(box.bottom + pad, 0);
  expect(el.canvas.width).toBe(Math.round((80 + pad * 2) * el.dpr));

  expect(el.fitCanvas(2720, 300, 16, 3)).toEqual({ pad: 5, scale: 3 });
  expect(el.fitCanvas(3000, 300, 48, 3)).toEqual({ pad: 0, scale: 8192 / 3000 });

  host.remove();
});

test('a host resized past the canvas ceiling still resizes its body and CSS size', async () => {
  const host = mount('<div style="width:100px;overflow:hidden"><jelly-plain-unconverted style="display:block;width:8500px;height:10px"></jelly-plain-unconverted></div>');
  await settle();

  const el = host.querySelector('jelly-plain-unconverted') as PlainJelly;

  expect(el.canvas.width).toBe(8192);

  el.style.width = '8600px';
  await vi.waitFor(() => expect(el.body!.width).toBe(8600));

  expect(el.cssW).toBe(8600);
  expect(el.canvas.width).toBe(8192);
  expect(el.dpr).toBeCloseTo(8192 / 8600, 6);

  host.remove();
});

test('the overhang paints on screen outside the host box', async () => {
  const host = mount('<div style="display:inline-block;padding:60px;background:#fff"><jelly-flood style="display:block;width:40px;height:40px;--jelly-fill:rgb(255,0,0)"></jelly-flood></div>');
  await settle();

  const frame = host.firstElementChild as HTMLElement;
  const el = frame.firstElementChild as FloodJelly;
  const shot = await page.screenshot({ element: frame, save: false });

  const img = new Image();
  img.src = `data:image/png;base64,${shot}`;
  await img.decode();

  const scratch = document.createElement('canvas');
  scratch.width = img.width;
  scratch.height = img.height;

  const ctx = scratch.getContext('2d')!;
  ctx.drawImage(img, 0, 0);

  const outer = frame.getBoundingClientRect();
  const inner = el.getBoundingClientRect();
  const scale = img.width / outer.width;
  const red = (x: number, y: number): boolean => {
    const [r, g, b] = ctx.getImageData(Math.round((x - outer.left) * scale), Math.round((y - outer.top) * scale), 1, 1).data;

    return r! > 200 && g! < 60 && b! < 60;
  };

  expect(red(inner.left + 20, inner.top + 20)).toBe(true);
  expect(red(inner.left - 24, inner.top + 20)).toBe(true);
  expect(red(inner.right + 24, inner.top + 20)).toBe(true);
  expect(red(inner.left + 20, inner.top - 24)).toBe(true);
  expect(red(inner.left + 20, inner.bottom + 24)).toBe(true);
  expect(red(outer.left + 4, outer.top + 4)).toBe(false);

  host.remove();
});

test('the overhang wrapper never intercepts pointer hits beside the host', async () => {
  const host = mount('<div style="padding:60px"><jelly-plain-unconverted style="display:block;width:40px;height:40px"></jelly-plain-unconverted></div>');
  await settle();

  const frame = host.firstElementChild as HTMLElement;
  const el = frame.firstElementChild as PlainJelly;
  const box = el.getBoundingClientRect();

  expect(document.elementFromPoint(box.left - 24, box.top + 20)).toBe(frame);
  expect(document.elementFromPoint(box.left + 20, box.top + 20)).toBe(el);

  host.remove();
});

test('the glass knobs reflect, replay on upgrade, and reach the glass record', async () => {
  class GlassProbe extends DropletButton {}

  const early  = document.createElement('droplet-glass-probe') as GlassProbe;
  const marked = document.createElement('droplet-glass-probe') as GlassProbe;

  early.setAttribute('material', 'tinted');
  Object.assign(early, { frost: 1, tintStrength: 0.25 });
  marked.setAttribute('tint-strength', '0.8');
  Object.assign(marked, { tintStrength: 0.25 });
  customElements.define('droplet-glass-probe', GlassProbe);

  const host = mount('');
  host.append(early, marked);
  await settle();

  expect(early.getAttribute('frost')).toBe('1');
  expect(early.getAttribute('tint-strength')).toBe('0.25');
  expect(marked.getAttribute('tint-strength')).toBe('0.8');
  // The frost floor adds 2 px per step of the dial above 1
  expect(early.materialRecordCache.glass!.blur).toBeCloseTo(TINTED.blur * 4 + 2 * 3);

  early.refraction = 0.5;
  early.bezel = 1;
  early.clarity = 0.9;
  early.clarity = null;
  expect(early.hasAttribute('clarity')).toBe(false);
  expect(early.getAttribute('refraction')).toBe('0.5');
  expect(early.materialRecordCache.glass!.strength).toBe(TINTED.strength);
  expect(early.materialRecordCache.glass!.bezel).toBeCloseTo(TINTED.bezel * 2);
  expect(early.clarity).toBeNull();

  early.material = 'gloss';
  expect(early.glossKnob).toBe(0.6);
  early.gloss = 1;
  expect(early.glossKnob).toBe(1);
  expect(early.renderingTier).toBeNull();

  host.remove();
});

test('material="glass" is Clear in both modes, and renderingTier is null unless the surface is glass', async () => {
  const host = mount('<droplet-button material="glass">Glass</droplet-button><droplet-button>Matte</droplet-button>');
  await settle();

  const [glass, matte] = host.children as unknown as [DropletElement, DropletElement];

  try {
    setThemeMode('dark');
    expect(glass.materialRecordCache.glass).toEqual(CLEAR);
    expect(glass.renderingTier).not.toBeNull();

    setThemeMode('light');
    expect(glass.materialRecordCache.glass).toEqual(CLEAR);
    expect(matte.renderingTier).toBeNull();

    glass.material = 'matte';
    expect(glass.renderingTier).toBeNull();
  } finally {
    setThemeMode('auto');
    host.remove();
  }
});

test('a jelly-* tag with material="glass" and glass knobs stays matte', async () => {
  defineCompat({ strict: false });

  const host = mount('<jelly-button material="glass" frost="1" gloss="1">Legacy</jelly-button>');
  await settle();

  const el = host.firstElementChild as DropletElement;

  expect(el.materialRecordCache).toBe(MATTE);
  expect(el.glossKnob).toBe(MATTE.sharpness);
  expect(el.renderingTier).toBeNull();

  host.remove();
});

class FramedButton extends DropletButton {
  override frame (dt: number): boolean { return super.frame(dt); }
}

class PaintedSwitch extends DropletSwitch {
  override paintSurface (frame: PainterFrame): void { frame.ctx.fill(frame.path); }
}

customElements.define('droplet-framed-button', FramedButton);
customElements.define('droplet-painted-switch', PaintedSwitch);

class PatchedButton extends DropletButton {}

customElements.define('droplet-patched-button', PatchedButton);

test('only frames that draw through paintBody, as the instance sees them, skip a blank clear or hold a thumb', async () => {
  defineCompat({ strict: false });

  const tags = ['droplet-button', 'droplet-card', 'droplet-switch', 'droplet-framed-button', 'droplet-painted-switch', 'jelly-switch', 'droplet-button', 'droplet-button', 'droplet-switch', 'droplet-patched-button'];
  const host = mount(tags.map((tag) => `<${tag} style="display:block;width:80px;height:40px">A</${tag}>`).join(''));

  await settle();

  const els = [...host.children] as Array<DropletElement & { thumbHoldable?: boolean }>;
  const [button, , toggle, framed, painted, legacy, fielded, wrapped, spied, patched] = els;

  fielded!.frame = (dt) => DropletElement.prototype.frame.call(fielded, dt);
  wrapped!.runFrame = (dt) => DropletElement.prototype.runFrame.call(wrapped, dt);
  spied!.paintBody = (...args) => DropletElement.prototype.paintBody.apply(spied, args);

  expect.soft(els.map((el) => el.ownsCanvas)).toEqual([true, true, true, false, true, true, false, false, false, true]);
  expect.soft([toggle, painted, legacy, spied].map((el) => el!.thumbHoldable)).toEqual([true, false, true, false]);

  const paintBody = DropletElement.prototype.paintBody;

  PatchedButton.prototype.paintBody = function (...args) { paintBody.apply(this, args); };
  expect.soft(patched!.ownsCanvas, 'a prototype patched after the first check').toBe(false);
  Reflect.deleteProperty(PatchedButton.prototype, 'paintBody');
  DropletElement.prototype.paintBody = function (...args) { paintBody.apply(this, args); };
  expect.soft(button!.ownsCanvas, 'the base prototype patched').toBe(false);
  DropletElement.prototype.paintBody = paintBody;
  expect.soft([patched, button].map((el) => el!.ownsCanvas)).toEqual([true, true]);

  const clears = [button!, framed!, fielded!].map((el) => { el.canvasDrawn = false; return vi.spyOn(el.ctx, 'clearRect'); });

  for (const el of [button!, framed!, fielded!]) el.clearDrawnCanvas();
  expect.soft(clears.map((spy) => spy.mock.calls.length)).toEqual([0, 1, 1]);

  const removed = [button!, toggle!, patched!];
  const onceClears = vi.spyOn(patched!.ctx, 'clearRect');

  for (const el of removed) {
    el.canvasDrawn = false;
    el.frame = () => { if (el === patched) Reflect.deleteProperty(el, 'frame'); el.ctx.fillRect(0, 0, 1, 1); return false; };
    el.runFrame(1 / 60);
    Reflect.deleteProperty(el, 'frame');
  }

  expect.soft(toggle!.thumbHoldable, 'a thumb after a removed wrapper drew, before a clear').toBe(false);
  for (const el of removed) { el.clearDrawnCanvas(); el.clearDrawnCanvas(); }
  expect.soft(clears[0]!.mock.calls.length, 'one clear after a removed wrapper drew').toBe(1);
  expect.soft(onceClears.mock.calls.length, 'one clear after a wrapper that removed itself drew').toBe(1);
  expect.soft(removed.map((el) => el.ownsCanvas)).toEqual([true, true, true]);
  host.remove();
});

describe('droplet-renderingchange', () => {

  type Heard = { target: EventTarget | null; origin: EventTarget | undefined; detail: RenderingChangeDetail };

  const engineState = engine as unknown as { running: boolean };
  const done: Array<() => void> = [];

  afterEach(() => {
    for (const undo of done.splice(0).reverse()) undo();
  });

  async function until (check: () => boolean, ms = 8000): Promise<void> {
    const end = performance.now() + ms;

    while (!check()) {
      if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

      await raf();
    }
  }

  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  function listen (): Heard[] {
    const heard: Heard[] = [];
    const on = (event: Event): void => {
      heard.push({ target: event.target, origin: event.composedPath()[0], detail: (event as CustomEvent<RenderingChangeDetail>).detail });
    };

    document.addEventListener(RENDERING_CHANGE_EVENT, on);
    done.push(() => document.removeEventListener(RENDERING_CHANGE_EVENT, on));

    return heard;
  }

  function place (html: string): HTMLElement {
    const host = mount(html);

    done.push(() => host.remove());

    return host;
  }

  const tierOf = (el: Element): RenderingTier | null => (el as DropletElement).renderingTier;
  const of = (heard: Heard[], el: Element): Array<[RenderingTier | null, string]> => heard.filter((h) => h.origin === el).map((h) => [h.detail.tier, h.detail.reason]);

  // The map term lands from a promise in Chromium alone, so counts hold in every engine with it off
  const blink = refractEngine.of;

  beforeEach(() => {
    refractEngine.of = () => 'gecko';
  });

  afterEach(() => {
    refractEngine.of = blink;
  });

  const press = (el: DropletElement, id: number): (() => void) => {
    const face = el.shadowRoot!.querySelector('.card') as HTMLElement;
    const rect = face.getBoundingClientRect();
    const touch = { pointerId: id, pointerType: 'touch', bubbles: true, composed: true, clientX: rect.left + 20, clientY: rect.top + 20 };

    face.dispatchEvent(new PointerEvent('pointerdown', touch));

    return () => face.dispatchEvent(new PointerEvent('pointerup', touch));
  };

  const CARD = (attrs: string): string => `<droplet-card material="tinted" idle="none" ${attrs} style="display:block;width:160px;height:80px">Card</droplet-card>`;

  test('a glass card fires once after mount; a matte card and a jelly-card fire nothing', async () => {
    defineCompat({ strict: false });

    const heard = listen();
    const host = place(CARD('quality="low"') + '<droplet-card idle="none">Matte</droplet-card><jelly-card material="tinted">Legacy</jelly-card>');
    const [glass, matte, legacy] = [...host.children] as DropletElement[];

    await until(() => !engineState.running && tierOf(glass!) === 'tint');
    await wait(300);

    expect(heard.filter((h) => h.origin === glass).map((h) => h.detail)).toEqual([{ tier: 'tint', quality: 'low', lensScale: 1, reason: 'attribute' }]);
    expect(of(heard, matte!)).toEqual([]);
    expect(of(heard, legacy!)).toEqual([]);
  });

  test('at medium, a press fires blur and its settle fires tint, once each', async () => {
    const card = place(CARD('quality="medium" squish')).firstElementChild as DropletElement;

    await until(() => !engineState.running && tierOf(card) === 'tint');
    await wait(300);

    const heard = listen();
    const release = press(card, 41);

    await until(() => tierOf(card) === 'blur');
    release();
    await until(() => !engineState.running && tierOf(card) === 'tint');
    await wait(300);

    expect(of(heard, card)).toEqual([['blur', 'motion'], ['tint', 'motion']]);
  });

  test('a lens a backdrop draws fires lens, and unregister() fires the CSS tier', async () => {
    const host = place('<canvas style="position:fixed;left:0;top:0;width:400px;height:300px"></canvas>' + CARD('quality="low"').replace('display:block', 'position:fixed;left:20px;top:20px'));
    const card = host.children[1] as DropletElement;

    await until(() => !engineState.running && tierOf(card) === 'tint');
    await wait(200);

    const heard = listen();
    const handle = registerBackdrop({
      canvas: host.firstElementChild as HTMLCanvasElement, api: 'webgl2',
      render: (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), frame.lenses.length),
    });

    done.push(() => handle.unregister());
    await until(() => of(heard, card).length === 1);
    expect(of(heard, card)).toEqual([['lens', 'backdrop']]);

    handle.unregister();
    await until(() => of(heard, card).length === 2);
    await wait(200);
    expect(of(heard, card)).toEqual([['lens', 'backdrop'], ['tint', 'backdrop']]);
  });

  test('a host leaves its fill and highlights to a drawn lens, and paints them again in the frame the lens lets go', async () => {
    const host = place('<canvas style="position:fixed;left:0;top:0;width:400px;height:300px"></canvas><div style="position:fixed;left:20px;top:20px">' + CARD('quality="low"') + '</div>');
    const card = host.querySelector('droplet-card') as DropletElement;
    const state = { draw: true, caught: null as number[] | null };
    let row: () => number[] = () => [];

    await until(() => !engineState.running && tierOf(card) === 'tint');

    const handle = registerBackdrop({
      canvas: host.firstElementChild as HTMLCanvasElement, api: 'webgl2',
      render: (frame) => {
        const lost = !state.draw && frame.lenses.some((lens) => lensDrawn(lens.outline));

        lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), state.draw ? frame.lenses.length : 0);
        if (lost) state.caught = row();
      },
    });

    done.push(() => handle.unregister());

    const outline = [...outlinesIn(document)].find((o) => o.owner === card)!;
    const canvas = card.shadowRoot!.querySelector('canvas')!;

    row = (): number[] => {
      const data = canvas.getContext('2d')!.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;

      return Array.from({ length: canvas.width }, (_, x) => data[x * 4 + 3]!);
    };

    const settled = async (handed: boolean): Promise<number[]> => {
      handle.request();
      await until(() => outline.handed === handed);
      await raf();
      await raf();
      return row();
    };

    const left = await settled(true);

    expect(outline.fill[3]).toBeGreaterThan(0);
    expect(outline.fill.slice(0, 3).every((c) => Math.round(c * 255) === c * 255)).toBe(true);

    state.draw = false;
    const painted = await settled(false);
    // Inside the card's theme border, which stays on the canvas and covers 2 device px
    const first = painted.findIndex((a) => a > 0) + 2;
    const last = painted.length - 1 - [...painted].reverse().findIndex((a) => a > 0) - 2;

    expect(outline.fill[3]).toBe(0);
    expect(Math.max(...left.slice(first, last + 1))).toBe(0);
    expect(Math.min(...painted.slice(first, last + 1))).toBeGreaterThan(0);
    expect(state.caught).toEqual(painted);
  });

  test('a rippling switch over a drawn lens keeps its resting thumb on the canvas unpainted, and repaints it when the lens lets go', async () => {
    const host = place('<canvas style="position:fixed;left:0;top:0;width:400px;height:300px"></canvas><div style="position:fixed;left:20px;top:20px"><droplet-switch material="tinted" feel="liquid" checked>Lit</droplet-switch></div>');
    const toggle = host.querySelector('droplet-switch') as DropletElement & { thumbBody: unknown };
    const state = { draw: true };

    await until(() => tierOf(toggle) !== null);

    const handle = registerBackdrop({
      canvas: host.firstElementChild as HTMLCanvasElement, api: 'webgl2',
      render: (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), state.draw ? frame.lenses.length : 0),
    });

    done.push(() => handle.unregister());

    const track = (): Outline | undefined => [...outlinesIn(document)].find((o) => o.owner === toggle && o.look);
    const canvas = toggle.shadowRoot!.querySelector('canvas')!;
    const peak = (): number => Math.max(...canvas.getContext('2d')!.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data.filter((_, i) => i % 4 === 3));
    // Each paint eases its color once under its easeKey; a paintBody spy would count as a custom draw and stop the hold
    const ease = vi.spyOn(toggle, 'easeColor');
    const paints = (key: string): number => ease.mock.calls.filter(([easeKey]) => easeKey === key).length;
    const thumbPaints = (): number => paints('thumb');

    await until(() => !!track()?.handed && !toggle.body!.isResting());
    const outline = track()!;

    await wait(300);
    ease.mockClear();
    await until(() => paints('track') >= 20);

    expect.soft(thumbPaints()).toBeLessThanOrEqual(1);
    expect.soft(peak()).toBeGreaterThan(200);

    state.draw = false;
    handle.request();
    await until(() => !outline.handed);
    await raf();

    expect.soft(thumbPaints()).toBeGreaterThan(1);
    expect(peak()).toBeGreaterThan(200);
  });

  test('a material or quality change fires with reason attribute', async () => {
    const host = place(CARD('quality="medium"') + CARD('quality="high"'));
    const [medium, high] = [...host.children] as DropletElement[];

    await until(() => !engineState.running && tierOf(medium!) === 'tint' && tierOf(high!) === 'blur');
    await wait(300);

    const heard = listen();

    medium!.setAttribute('material', 'matte');
    high!.setAttribute('quality', 'low');
    await until(() => of(heard, medium!).length === 1 && of(heard, high!).length === 1);
    await wait(400);

    expect(of(heard, medium!)).toEqual([[null, 'attribute']]);
    expect(heard.filter((h) => h.origin === high).map((h) => h.detail)).toEqual([{ tier: 'tint', quality: 'low', lensScale: 1, reason: 'attribute' }]);
  });

  test('the transparency override turns resting glass opaque and back with no wake', async () => {
    const host = place(`<div style="background:#222">${CARD('quality="medium"')}${CARD('quality="high"')}<droplet-popover material="tinted" quality="medium"><button slot="trigger">Open</button><p slot="content">Body</p></droplet-popover><droplet-collapsible material="tinted"><span slot="header">Header</span><p>Body</p></droplet-collapsible></div>`);
    const [card, high, popover, collapsible] = [...host.firstElementChild!.children] as Array<DropletElement & { open (): void; close (): void; renderingTier: RenderingTier | null }>;
    const filtered = (el: Element): boolean => [...el.shadowRoot!.querySelectorAll<HTMLElement>('[part~="glass"]')].some((layer) => (getComputedStyle(layer).getPropertyValue(backdropProperty(document)) || 'none') !== 'none');
    const published = (el: Element): boolean => [...outlinesIn(document)].some((outline) => outline.owner === el);

    popover!.open();
    await until(() => !engineState.running && tierOf(card!) === 'tint' && tierOf(high!) === 'blur' && tierOf(popover!) === 'blur' && tierOf(collapsible!) === 'tint');
    expect([filtered(high!), filtered(popover!), published(high!), published(popover!)]).toEqual([true, true, true, true]);
    await wait(400);

    const before = [card!, high!, popover!, collapsible!].map(tierOf);
    const heard = listen();

    done.push(() => document.documentElement.removeAttribute('data-droplet-transparency'));
    document.documentElement.setAttribute('data-droplet-transparency', 'reduce');
    await raf();
    await raf();

    for (const el of [card!, high!, popover!, collapsible!]) expect(of(heard, el), el.localName).toEqual([['opaque', 'preference']]);
    expect([filtered(high!), filtered(popover!), published(high!), published(popover!)]).toEqual([false, false, false, false]);

    const panel = popover!.shadowRoot!.querySelector<HTMLElement>('.panel')!;
    const thin = [panel.style.getPropertyValue(SURFACE_FILL), panel.style.color];

    document.documentElement.removeAttribute('data-droplet-transparency');
    await raf();
    await raf();

    expect([filtered(high!), filtered(popover!), published(high!), published(popover!)]).toEqual([true, true, true, true]);
    await wait(400);
    expect([card!, high!, popover!, collapsible!].map((el) => of(heard, el))).toEqual(before.map((tier) => [['opaque', 'preference'], [tier, 'preference']]));

    // A parked panel restyles on reopen, before its first frame
    popover!.close();
    await until(() => tierOf(popover!) === 'tint');
    document.documentElement.setAttribute('data-droplet-transparency', 'reduce');
    await raf();
    popover!.open();
    expect([panel.style.getPropertyValue(SURFACE_FILL), panel.style.color]).toEqual(thin);
  });

  test('a material change under the opaque preference fires with reason attribute', async () => {
    const card = place(CARD('quality="medium"')).firstElementChild as DropletElement;

    done.push(() => document.documentElement.removeAttribute('data-droplet-transparency'));
    document.documentElement.setAttribute('data-droplet-transparency', 'reduce');
    await until(() => !engineState.running && tierOf(card) === 'opaque');
    await wait(200);

    const heard = listen();

    card.setAttribute('material', 'matte');
    await until(() => of(heard, card).length === 1);
    expect(of(heard, card)).toEqual([[null, 'attribute']]);
  });

  test('a listener that changes a later element in its flush leaves it one event, with its final state', async () => {
    const heard = listen();
    const host = place(CARD('quality="high"') + CARD('quality="high"'));
    const [first, second] = [...host.children] as DropletElement[];

    first!.addEventListener(RENDERING_CHANGE_EVENT, () => second!.setAttribute('quality', 'low'), { once: true });
    await until(() => of(heard, first!).length === 1 && of(heard, second!).length === 1);
    await wait(500);

    expect(heard.filter((h) => h.origin === second).map((h) => h.detail)).toEqual([{ tier: 'tint', quality: 'low', lensScale: 1, reason: 'attribute' }]);
  });

  test.runIf(server.browser === 'chromium')('the reduced-transparency media query does the same in Chromium', async () => {
    const card = place(CARD('quality="medium"')).firstElementChild as DropletElement;

    await until(() => !engineState.running && tierOf(card) === 'tint');
    await wait(300);

    const heard = listen();
    const session = cdp();

    done.push(() => void session.send('Emulation.setEmulatedMedia', { features: [] }));
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
    await until(() => of(heard, card).length === 1, 1000);
    expect(of(heard, card)).toEqual([['opaque', 'preference']]);

    await session.send('Emulation.setEmulatedMedia', { features: [] });
    await until(() => of(heard, card).length === 2, 1000);
    expect(of(heard, card)).toEqual([['opaque', 'preference'], ['tint', 'preference']]);

    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    await until(() => of(heard, card).length === 3, 1000);
    await session.send('Emulation.setEmulatedMedia', { features: [] });
    await until(() => of(heard, card).length === 4, 1000);
    expect(of(heard, card).slice(2)).toEqual([['opaque', 'preference'], ['tint', 'preference']]);
  });

  test.runIf(server.browser === 'chromium')('a map term that lands from its promise fires refract with reason ready', async () => {
    refractEngine.of = blink;
    setGlassRefraction(true);
    done.push(() => setGlassRefraction(false));

    const heard = listen();
    const card = place(CARD('quality="high"').replace('width:160px;height:80px', 'width:173px;height:91px')).firstElementChild as DropletElement;

    await until(() => !engineState.running && tierOf(card) === 'refract');
    await wait(200);
    expect(of(heard, card)).toEqual([['blur', 'attribute'], ['refract', 'ready']]);

    setGlassRefraction(false);
    await until(() => of(heard, card).length === 3);
    expect(of(heard, card)[2]).toEqual(['blur', 'ready']);
  });

  test('a paused fade lets its hold go after its length, and its strip still fires', async () => {
    const card = place(CARD('quality="high"')).firstElementChild as DropletElement;

    await until(() => !engineState.running && tierOf(card) === 'blur');
    await wait(300);

    const layer = card.shadowRoot!.querySelector<HTMLElement>('[part~="glass"]')!;
    const animate = layer.animate.bind(layer);
    let fade: Animation | null = null;

    layer.animate = (keyframes, options) => {
      const made = animate(keyframes, options);

      if (Array.isArray(keyframes) && Number(keyframes.at(-1)?.opacity) === 0) {
        made.pause();
        fade = made;
      }

      return made;
    };
    done.push(() => Reflect.deleteProperty(layer, 'animate'));

    const heard = listen();

    card.setAttribute('quality', 'low');
    await until(() => of(heard, card).length === 1, 2000);
    expect([fade!.playState, heard.at(-1)!.detail.quality, of(heard, card)]).toEqual(['paused', 'low', [['blur', 'attribute']]]);

    fade!.play();
    await until(() => of(heard, card).length === 2, 2000);
    expect(of(heard, card)[1]).toEqual(['tint', 'motion']);
  });

  test('the event leaves a shadow root and reaches a listener on document', async () => {
    const heard = listen();
    const outer = place('<div></div>').firstElementChild!;
    const root = outer.attachShadow({ mode: 'open' });

    root.innerHTML = CARD('quality="low"');

    const card = root.firstElementChild as DropletElement;

    await until(() => of(heard, card).length === 1);
    expect(heard.find((h) => h.origin === card)!.target).toBe(outer);
  });

  test('a listener that removes its element or changes its material throws nothing and repeats nothing', async () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent): void => void errors.push(event.error);

    window.addEventListener('error', onError);
    done.push(() => window.removeEventListener('error', onError));

    const heard = listen();
    const host = place(CARD('quality="high"') + CARD('quality="high"'));
    const [removed, changed] = [...host.children] as DropletElement[];

    removed!.addEventListener(RENDERING_CHANGE_EVENT, () => removed!.remove(), { once: true });
    changed!.addEventListener(RENDERING_CHANGE_EVENT, () => changed!.setAttribute('material', 'matte'), { once: true });
    await until(() => of(heard, removed!).length === 1 && of(heard, changed!).length === 2);
    await wait(400);

    expect(errors).toEqual([]);
    expect(of(heard, removed!)).toEqual([['blur', 'attribute']]);
    expect(of(heard, changed!)).toEqual([['blur', 'attribute'], [null, 'attribute']]);
  });

  test('sixty resting glass cards dispatch nothing and paint nothing over 120 frames', async () => {
    const host = place(Array.from({ length: 60 }, () => CARD('quality="low"').replace('width:160px;height:80px', 'width:60px;height:30px')).join(''));
    const cards = [...host.children] as DropletElement[];

    await until(() => !engineState.running && cards.every((card) => tierOf(card) === 'tint'), 15000);
    await wait(300);

    const heard = listen();
    const paints = vi.spyOn(GlassHost.prototype, 'paint');

    done.push(() => paints.mockRestore());

    for (let i = 0; i < 120; i++) await raf();

    expect(heard).toEqual([]);
    expect(paints.mock.calls.length).toBe(0);
    expect(engineState.running).toBe(false);
  });

  test('disabling a resting glass range at high strips its filter, and enabling restores it', async () => {
    const range = place('<droplet-range material="tinted" quality="high" idle="none" style="display:block;width:200px"></droplet-range>').firstElementChild as DropletElement;
    const filtered = (): boolean => [...range.shadowRoot!.querySelectorAll<HTMLElement>('[part~="glass"]')].some((layer) => (getComputedStyle(layer).getPropertyValue(backdropProperty(document)) || 'none') !== 'none');

    await until(() => !engineState.running && filtered());
    await wait(300);

    const heard = listen();
    const asked = vi.spyOn(range, 'requestFrame');

    done.push(() => asked.mockRestore());
    // The attribute observer runs later, so only the explicit request can count here
    range.setAttribute('disabled', '');
    expect(asked.mock.calls.length).toBeGreaterThan(0);
    await until(() => !filtered());
    expect(range.renderingTier).toBe('tint');

    range.removeAttribute('disabled');
    await until(() => filtered());
    await wait(100);
    expect(of(heard, range)).toEqual([['tint', 'attribute'], ['blur', 'attribute']]);
  });

});

test('an OS reduced-motion change wakes a connected control, never a disconnected one', async () => {
  const host = mount('<droplet-button>Go</droplet-button>');
  await settle();

  const el = host.firstElementChild as DropletButton;
  const query = mediaList(document, '(prefers-reduced-motion: reduce)')!;
  const wake = vi.spyOn(el, 'requestFrame');

  query.dispatchEvent(new Event('change'));
  expect(wake).toHaveBeenCalledTimes(1);

  host.remove();
  const after = wake.mock.calls.length;
  query.dispatchEvent(new Event('change'));
  expect(wake).toHaveBeenCalledTimes(after);
});
