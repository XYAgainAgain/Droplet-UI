import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { DEFAULT_CONFIG } from '../core/index.js';
import type { DropletConfig } from '../core/index.js';
import { registerPreset } from '../presets/index.js';
import { mount, settle } from '../testing/index.js';

import { DropletElement } from './index.js';
import type { PainterFrame } from './index.js';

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
