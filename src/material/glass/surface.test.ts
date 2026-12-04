import { afterEach, describe, expect, test, vi } from 'vitest';

import { defineCompat } from '../../compat/index.js';
import { engine } from '../../core/engine.js';
import { setLights } from '../../light/index.js';
import type { DropletElement } from '../../element/index.js';
import type { DropletPlainElement } from '../../element/plain.js';
import { mount, raf } from '../../testing/index.js';
import { setThemeMode } from '../../theme/runtime.js';
import '../../testing/define-all.js';

import { backdropProperty } from './capability.js';
import { HALO_COLOR, HALO_INK_PROPERTY, INK_ATTRIBUTE } from './ink.js';
import type { GlassInk, GlassRecord } from './record.js';
import { lensesDrawn, outlinesIn, registerBackdrop } from './registry.js';
import type { BackdropFrame } from './registry.js';
import type { Outline } from './outline.js';
import { SURFACE_FILL, SURFACE_INK, SURFACE_RIM } from './surface.js';
import { movingLayers } from './guard.js';

type Overlay = DropletPlainElement & { open (): void; close (): void; isOpen: boolean };
type Modal = DropletPlainElement & { open: boolean };

const cleanup: Array<() => void> = [];

afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

async function until (done: () => boolean, ms = 5000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

function track (html: string): HTMLElement {
  const host = mount(html);

  cleanup.push(() => host.remove());
  return host;
}

const outlinesOf = (owner: Element): Outline[] => [...outlinesIn(owner.ownerDocument)].filter((outline) => outline.owner === owner);

const panelOf = (el: Element): HTMLElement => el.shadowRoot!.querySelector<HTMLElement>('.panel, .menu, .dialog, .sheet, .bubble')!;

const fillAlpha = (panel: HTMLElement): number => {
  const value = panel.style.getPropertyValue(SURFACE_FILL);
  const alpha = /rgba\([^)]*,\s*([\d.]+)\)/.exec(value)?.[1];

  return alpha === undefined ? NaN : Number(alpha);
};

type RGB = [number, number, number];

const rgbOf = (css: string): [number, number, number, number] => {
  const [r = 0, g = 0, b = 0, a = 1] = (/rgba?\(([^)]*)\)/.exec(css)?.[1] ?? '').split(/[\s,/]+/).filter(Boolean).map(Number);

  return [r / 255, g / 255, b / 255, a];
};

const over = (top: [number, number, number, number], under: RGB): RGB => [0, 1, 2].map((c) => top[c]! * top[3] + under[c]! * (1 - top[3])) as RGB;

const lum = (rgb: RGB): number => {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

const contrast = (a: RGB, b: RGB): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const BOUNDS: RGB[] = [[0, 0, 0], [1, 1, 1]];

// The ink's worst contrast over the panel's fill on each bound, with `highlight` laid over the fill
const worst = (panel: HTMLElement, ink: string, highlight = 'rgba(0, 0, 0, 0)'): number =>
  Math.min(...BOUNDS.map((bound) => contrast(over(rgbOf(ink), [0, 0, 0]), over(rgbOf(highlight), over(rgbOf(panel.style.getPropertyValue(SURFACE_FILL)), bound)))));

const POPOVER = (attrs: string): string => `<droplet-popover ${attrs}><button slot="trigger">Open</button><p slot="content">Body text</p></droplet-popover>`;

describe('plain glass surfaces', () => {

  test('a popover publishes its panel outline while open and withdraws it on close', async () => {
    const popover = track(POPOVER('material="tinted"')).firstElementChild as Overlay;

    expect(outlinesOf(popover)).toHaveLength(0);

    popover.open();
    expect(outlinesOf(popover)).toHaveLength(1);
    expect(outlinesOf(popover)[0]!.frame).toBe(panelOf(popover));
    expect(['blur', 'refract']).toContain(popover.renderingTier);
    await until(() => !Number.isNaN(fillAlpha(panelOf(popover))));

    const outline = outlinesOf(popover)[0]!;

    // A floating panel takes no lens, which would draw under the page below the top layer
    expect(outline.look).toBeNull();

    popover.close();
    await until(() => !panelOf(popover).hasAttribute('data-open'));
    expect(outlinesOf(popover)).toHaveLength(0);
    expect(outline.look).toBeNull();
  });

  test('a dialog publishes on open, keeps it through the portal, and withdraws it on close', async () => {
    const host = track('<droplet-dialog material="tinted"><p>Body text</p></droplet-dialog>');
    const dialog = host.firstElementChild as Modal;

    dialog.open = true;
    await raf();

    expect(dialog.parentElement).toBe(document.body);
    expect(outlinesOf(dialog)).toHaveLength(1);
    expect(dialog.glassSurface).not.toBeNull();

    dialog.open = false;
    await until(() => outlinesOf(dialog).length === 0);
    expect(dialog.glassSurface).not.toBeNull();

    dialog.remove();
  });

  test('a jelly-* overlay ignores glass, and an outer glass panel does not reach it', async () => {
    defineCompat({ strict: false });

    const host = track(`<droplet-dialog material="tinted"><jelly-popover material="glass" clarity="0.2"><button slot="trigger">Open</button><p slot="content">x</p></jelly-popover></droplet-dialog>`);
    const dialog = host.firstElementChild as Modal;
    const legacy = dialog.querySelector('jelly-popover') as Overlay;

    dialog.open = true;
    legacy.open();
    await until(() => panelOf(dialog).style.getPropertyValue(SURFACE_FILL) !== '');

    expect(legacy.glassSurface).toBeNull();
    expect(legacy.renderingTier).toBeNull();
    expect(legacy.hasAttribute(INK_ATTRIBUTE)).toBe(false);
    expect(outlinesOf(legacy)).toHaveLength(0);
    expect(getComputedStyle(panelOf(legacy)).getPropertyValue(SURFACE_FILL).trim()).toBe('');

    legacy.close();
    dialog.remove();
  });

  test('glass detaches on disconnect and when the material leaves glass', async () => {
    const popover = track(POPOVER('material="tinted"')).firstElementChild as Overlay;

    popover.open();
    await until(() => popover.hasAttribute(INK_ATTRIBUTE));
    expect(panelOf(popover).style.getPropertyValue(SURFACE_FILL)).not.toBe('');

    popover.setAttribute('material', 'matte');
    await until(() => popover.glassSurface === null);
    expect(popover.hasAttribute(INK_ATTRIBUTE)).toBe(false);
    expect(panelOf(popover).style.getPropertyValue(SURFACE_FILL)).toBe('');
    expect(outlinesOf(popover)).toHaveLength(0);

    popover.setAttribute('material', 'tinted');
    await until(() => outlinesOf(popover).length === 1);

    popover.remove();
    await Promise.resolve();
    expect(popover.glassSurface).toBeNull();
    expect(outlinesOf(popover)).toHaveLength(0);
  });

  test('a popover anchored on white that opens over black holds 4.5:1 with no backdrop', async () => {
    const host = track(`<div style="background:#fff;height:40px">${POPOVER('material="tinted"')}</div><div style="background:#000;height:400px"></div>`);
    const popover = host.querySelector('droplet-popover') as Overlay;

    popover.open();
    await until(() => popover.hasAttribute(INK_ATTRIBUTE));
    await raf();

    const panel = panelOf(popover);

    expect(worst(panel, panel.style.color)).toBeGreaterThanOrEqual(4.5);
  });

  test('a dialog\'s scrim tightens its bounds, so its fill sits below a popover\'s', async () => {
    cleanup.push(() => setThemeMode('auto'));
    setThemeMode('light');

    const popover = track(POPOVER('material="tinted"')).firstElementChild as Overlay;

    popover.open();
    await until(() => popover.hasAttribute(INK_ATTRIBUTE));
    await raf();

    const floating = fillAlpha(panelOf(popover));

    popover.close();

    const dialog = track('<droplet-dialog material="tinted"><p>Body text</p></droplet-dialog>').firstElementChild as Modal;

    dialog.open = true;
    await until(() => fillAlpha(panelOf(dialog)) < floating - 0.01);

    // A theme flip turns the scrim from near black to near white; white is 2% past that veiled bound, and a stale veil scores under 2
    setThemeMode('dark');
    await until(() => worst(panelOf(dialog), panelOf(dialog).style.color) >= 4.3);
    dialog.remove();
  });

  test('a menu on glass keeps a hovered item and a danger item at 4.5:1 over both bounds', async () => {
    const menu = track(`<droplet-menu material="tinted"><button slot="trigger">Actions</button><droplet-menu-item value="edit">Edit</droplet-menu-item><droplet-menu-item value="del" danger>Delete</droplet-menu-item></droplet-menu>`).firstElementChild as Overlay;

    menu.open();
    await until(() => menu.hasAttribute(INK_ATTRIBUTE));

    const panel  = panelOf(menu);
    const [plain, danger] = [...menu.shadowRoot!.querySelectorAll<HTMLElement>('.item')];

    plain!.classList.add('active');
    danger!.classList.add('active');

    const hovered = worst(panel, getComputedStyle(plain!).color, getComputedStyle(plain!).backgroundColor);
    const risky   = worst(panel, getComputedStyle(danger!).color, getComputedStyle(danger!).backgroundColor);

    expect({ hovered: hovered >= 4.5, risky: risky >= 4.5 }, `hovered ${hovered.toFixed(2)}:1, danger ${risky.toFixed(2)}:1`).toEqual({ hovered: true, risky: true });
    expect(getComputedStyle(danger!).color).toBe(panel.style.color);
    expect(getComputedStyle(danger!).boxShadow).toContain('inset');
  });

  test("the CSS rim draws the lens's glare, held under light ink's limit only where it reaches the label", async () => {
    cleanup.push(() => setThemeMode('auto'));
    setThemeMode('dark');

    const tight = 'style="--droplet-popover-padding-block: 0px; --droplet-popover-padding-inline: 0px"';
    const host = track(`<div style="background:#000">${POPOVER('material="tinted"')}${POPOVER('material="tinted" contrast="none"')}${POPOVER(`material="tinted" ${tight}`)}</div>`);
    const [held, free, flush] = [...host.firstElementChild!.querySelectorAll('droplet-popover')] as Overlay[];
    const count = (el: Overlay): number => panelOf(el).style.getPropertyValue(SURFACE_RIM).split('inset').length - 1;

    held!.open();
    free!.open();
    flush!.open();
    await until(() => getComputedStyle(panelOf(free!)).boxShadow.includes('inset'));

    expect(count(free!), 'the Fresnel and both glare arcs').toBe(3);
    // The padding holds the rim clear of the label; a floating panel reads no page, so its brightest bound is white,
    // where its fill sits at the limit already and a capped rim gets no light
    expect(count(held!)).toBe(3);
    expect(panelOf(flush!).style.getPropertyValue(SURFACE_RIM)).toBe('');
  });

  test('a light that turns a quarter is held by the flash gate, and the loop stops after', async () => {
    const host = track(`<div style="background:#000">${POPOVER('material="tinted" contrast="none"')}</div>`);
    const scope = host.firstElementChild as HTMLElement;
    const popover = scope.querySelector('droplet-popover') as Overlay;
    const side = (angle: number): void => setLights([{ kind: 'directional', angle, elevation: 30, intensity: 1, id: 'key' }], { scope });

    cleanup.push(() => setLights(null, { scope }));
    side(0);
    popover.open();
    await until(() => getComputedStyle(panelOf(popover)).boxShadow.includes('inset'));
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const full = [panelOf(popover).style.getPropertyValue(SURFACE_RIM)];
    let held = false;

    for (let i = 1; i <= 8; i++) {
      side(i % 2 ? 90 : 0);
      await raf();
      await raf();

      const rim = panelOf(popover).style.getPropertyValue(SURFACE_RIM);

      if (i === 1) full.push(rim);
      else held ||= !full.includes(rim);
    }

    expect(held).toBe(true);
    await until(() => full.includes(panelOf(popover).style.getPropertyValue(SURFACE_RIM)), 3000);
    await new Promise((resolve) => setTimeout(resolve, 300));

    const spy = vi.spyOn(window, 'requestAnimationFrame');

    await new Promise((resolve) => setTimeout(resolve, 500));

    const calls = spy.mock.calls.length;

    spy.mockRestore();
    expect(calls).toBe(0);
  });

  test('a tooltip in a shadow root leaves glass when its material changes', async () => {
    const outer = track('<div></div>').firstElementChild as HTMLElement;
    const root  = outer.attachShadow({ mode: 'open' });

    root.innerHTML = '<droplet-tooltip material="tinted" text="Tip"><button>x</button></droplet-tooltip>';

    const tooltip = root.querySelector('droplet-tooltip') as DropletPlainElement;

    expect(tooltip.glassSurface).not.toBeNull();
    tooltip.setAttribute('material', 'matte');
    await until(() => tooltip.glassSurface === null);
  });

  test('a dialog under a data-droplet-material scope keeps its outline through the portal', async () => {
    const host   = track('<div data-droplet-material="tinted"><droplet-dialog><p>Body text</p></droplet-dialog></div>');
    const dialog = host.querySelector('droplet-dialog') as Modal;

    await raf();
    expect(dialog.glassSurface).not.toBeNull();

    dialog.open = true;
    await raf();

    expect(dialog.parentElement).toBe(document.body);
    expect(outlinesOf(dialog)).toHaveLength(1);

    dialog.open = false;
    await until(() => outlinesOf(dialog).length === 0);
    dialog.remove();

    // A scope on the modal itself outranks its matte origin, on open and on a resync while open
    const own = track('<div><droplet-dialog data-droplet-material="tinted"><p>Body text</p></droplet-dialog></div>').querySelector('droplet-dialog') as Modal;

    await raf();
    own.open = true;
    await raf();
    own.setAttribute('contrast', 'none');
    await raf();

    expect(own.glassSurface).not.toBeNull();
    expect(outlinesOf(own)).toHaveLength(1);
    own.remove();
  });

  test('contrast="none" holds the fill at the floor', async () => {
    const host = track(`<div style="background:#fff">${POPOVER('material="tinted" contrast="none"')}${POPOVER('material="tinted"')}</div>`);
    const [bare, guarded] = [...host.querySelectorAll('droplet-popover')] as Overlay[];

    bare!.open();
    guarded!.open();
    await until(() => fillAlpha(panelOf(bare!)) === 0.1);

    expect(fillAlpha(panelOf(guarded!))).toBeGreaterThanOrEqual(0.1);
  });

  test('contrast="halo" holds the fill at the floor and rings the panel text, through each switch in place', async () => {
    const host = track(`<div style="background:#fff">${POPOVER('material="tinted" contrast="halo"')}</div>`);
    const popover = host.querySelector('droplet-popover') as Overlay;

    popover.open();
    await until(() => fillAlpha(panelOf(popover)) === 0.1);

    const panel  = panelOf(popover);
    const ink    = popover.getAttribute(INK_ATTRIBUTE) as GlassInk;
    const reach  = (el: Element): number => parseFloat(/\)\s*(-?[\d.]+)px/.exec(getComputedStyle(el).textShadow)?.[1] ?? '0');
    const text   = popover.querySelector('p')!;

    expect(panel.style.getPropertyValue(HALO_INK_PROPERTY)).toBe(HALO_COLOR[ink]);
    expect(reach(text)).toBeCloseTo(Math.max(0.17 * parseFloat(getComputedStyle(text).fontSize), 2.5), 1);

    popover.setAttribute('contrast', 'none');
    expect(getComputedStyle(text).textShadow).toBe('none');

    popover.setAttribute('contrast', 'halo');
    expect(reach(text)).toBeGreaterThan(0);
  });

  test('a glass button inside a glass dialog floats with it and takes no lens', async () => {
    const host = track('<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas><droplet-dialog material="tinted"><droplet-button material="tinted">Go</droplet-button></droplet-dialog>');
    const canvas = host.querySelector('canvas')!;
    const dialog = host.querySelector('droplet-dialog') as Modal;
    const button = dialog.querySelector('droplet-button') as DropletElement;
    const handle = registerBackdrop({ canvas, api: 'webgl2', render: (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), frame.lenses.length) });

    cleanup.push(() => handle.unregister());
    dialog.open = true;

    await until(() => outlinesOf(dialog).length > 0 && button.renderingTier !== null);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(outlinesOf(button)).toHaveLength(0);
    expect(button.renderingTier).not.toBe('lens');
    expect(outlinesOf(dialog)[0]!.depth).toBe(0);

    dialog.remove();
  });

  test('nothing runs per frame at rest', async () => {
    const popover = track(`<div style="background:#000">${POPOVER('material="tinted"')}</div>`).querySelector('droplet-popover') as Overlay;

    popover.open();
    await until(() => popover.hasAttribute(INK_ATTRIBUTE));
    await new Promise((resolve) => setTimeout(resolve, 600));

    const spy = vi.spyOn(window, 'requestAnimationFrame');

    await new Promise((resolve) => setTimeout(resolve, 1000));

    const calls = spy.mock.calls.length;

    spy.mockRestore();
    expect(calls).toBe(0);
  });

});

describe('in-flow and stacked glass surfaces', () => {

  const heightOf = (owner: Element): number => outlinesOf(owner)[0]?.rect?.height ?? NaN;
  const BODY = '<p style="margin:0;height:160px">Body text</p>';

  test('the toaster publishes one outline per toast and withdraws each as it leaves', async () => {
    const toaster = track('<droplet-toaster material="tinted"></droplet-toaster>').firstElementChild as DropletPlainElement & { push (message: string, options?: { duration?: number }): HTMLElement };
    const first = toaster.push('One', { duration: 0 });
    const second = toaster.push('Two', { duration: 0 });

    expect(outlinesOf(toaster).map((outline) => outline.frame)).toEqual([first, second]);
    await until(() => toaster.hasAttribute(INK_ATTRIBUTE) && second.style.getPropertyValue(SURFACE_FILL) !== '');

    first.click();
    await until(() => !first.isConnected && outlinesOf(toaster).length === 1);
    expect(outlinesOf(toaster)[0]!.frame).toBe(second);

    second.click();
    await until(() => outlinesOf(toaster).length === 0);
    expect(toaster.hasAttribute(INK_ATTRIBUTE)).toBe(false);
  });

  test('a collapsible\'s outline follows its height each frame, then nothing runs', async () => {
    const collapsible = track(`<droplet-collapsible material="tinted"><span slot="header">Header</span>${BODY}</droplet-collapsible>`).firstElementChild as DropletPlainElement & { open: boolean };

    await until(() => collapsible.hasAttribute(INK_ATTRIBUTE) && heightOf(collapsible) > 0);
    expect(outlinesOf(collapsible)).toHaveLength(1);

    const closed = heightOf(collapsible);
    const seen: number[] = [];

    collapsible.open = true;
    await until(() => {
      seen.push(heightOf(collapsible));
      return heightOf(collapsible) >= closed + 160;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    const open = heightOf(collapsible);

    expect(seen.some((h) => h > closed + 1 && h < open - 1)).toBe(true);

    collapsible.open = false;
    await until(() => Math.abs(heightOf(collapsible) - closed) < 1);

    cleanup.push(() => setThemeMode('auto'));
    setThemeMode('light');
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 600));

    const spy = vi.spyOn(window, 'requestAnimationFrame');

    await new Promise((resolve) => setTimeout(resolve, 1000));

    const calls = spy.mock.calls.length;

    spy.mockRestore();
    expect(calls).toBe(0);
  });

  test("a collapsible moved from white to black keeps the theme's ink and solves its fill for the new page", async () => {
    cleanup.push(() => setThemeMode('auto'));
    setThemeMode('light');

    const host = track(`<div style="background:#fff"><droplet-collapsible material="tinted"><span slot="header">Header</span></droplet-collapsible></div><div style="background:#000"></div>`);
    const collapsible = host.querySelector('droplet-collapsible') as DropletPlainElement;
    const fill = (): number => fillAlpha(outlinesOf(collapsible)[0]!.frame as HTMLElement);

    // Dark ink passes bare on white, so the fill settles to the floor once the page is read
    await until(() => collapsible.getAttribute(INK_ATTRIBUTE) === 'dark' && fill() < 0.2);

    host.lastElementChild!.append(collapsible);
    await until(() => fill() > 0.45, 1000);
    expect(collapsible.getAttribute(INK_ATTRIBUTE)).toBe('dark');
    expect(collapsible.glassSurface).not.toBeNull();
  });

  test("a step that finds the ink stale takes the theme's ink and a tone bounded for it", async () => {
    cleanup.push(() => setThemeMode('auto'));
    setThemeMode('dark');

    const host = track(`<div style="background:#fff"><droplet-collapsible material="tinted" color="white"><span slot="header">Header</span></droplet-collapsible></div>`);
    const collapsible = host.querySelector('droplet-collapsible') as DropletPlainElement;
    const surface = collapsible.glassSurface as unknown as { record: GlassRecord; tone: RGB | null; retone (): void; wake (): void };

    await until(() => collapsible.getAttribute(INK_ATTRIBUTE) === 'light' && surface.tone !== null);

    const bounded = [...surface.tone!];

    // Stands in for a theme flip the document watcher missed
    surface.record = { ...surface.record, ink: 'dark' };
    surface.retone();
    expect(surface.tone).not.toEqual(bounded);

    surface.wake();
    await until(() => surface.record.ink === 'light');
    expect(surface.tone).toEqual(bounded);
    expect(collapsible.getAttribute(INK_ATTRIBUTE)).toBe('light');
  });

  test('an accordion is one slab whose outline follows its items', async () => {
    defineCompat({ strict: false });

    const accordion = track(`<droplet-accordion material="tinted">
      <droplet-collapsible><span slot="header">A</span>${BODY}</droplet-collapsible>
      <droplet-collapsible><span slot="header">B</span>${BODY}</droplet-collapsible>
      <jelly-collapsible><span slot="header">C</span></jelly-collapsible>
    </droplet-accordion>`).firstElementChild as DropletPlainElement;
    const items = [...accordion.children].slice(0, 2) as Array<DropletPlainElement & { open: boolean }>;
    const legacyHead = accordion.lastElementChild!.shadowRoot!.querySelector('.head')!;

    await until(() => heightOf(accordion) > 0);
    expect(outlinesOf(accordion)).toHaveLength(1);
    expect(outlinesOf(accordion)[0]!.frame).toBe(accordion.shadowRoot!.querySelector('.slab'));
    expect(items.map((item) => item.glassSurface)).toEqual([null, null]);
    await until(() => accordion.hasAttribute(INK_ATTRIBUTE));
    expect(getComputedStyle(items[0]!.shadowRoot!.querySelector('.head')!).color).toBe(getComputedStyle(accordion.shadowRoot!.querySelector('.slab')!).color);
    expect(getComputedStyle(items[0]!).getPropertyValue(SURFACE_INK).trim()).not.toBe('');
    expect(getComputedStyle(legacyHead).getPropertyValue(SURFACE_INK).trim()).toBe('');

    const closed = heightOf(accordion);

    items[1]!.open = true;
    await until(() => heightOf(accordion) >= closed + 160);

    items[1]!.open = false;
    await until(() => Math.abs(heightOf(accordion) - closed) < 1);
  });

  test('a glass tab set has a glass bar and one panel outline that follows the active panel', async () => {
    const tabs = track(`<droplet-tabs material="tinted" clarity="0.3">
      <droplet-tab-panel label="Short" value="a"><p style="margin:0;height:40px">A</p></droplet-tab-panel>
      <droplet-tab-panel label="Tall" value="b"><p style="margin:0;height:200px">B</p></droplet-tab-panel>
    </droplet-tabs>`).firstElementChild as DropletPlainElement & { value: string };
    const bar = tabs.shadowRoot!.querySelector('droplet-segmented') as DropletElement;

    expect(bar.getAttribute('material')).toBe('tinted');
    expect(bar.getAttribute('clarity')).toBe('0.3');
    await until(() => bar.renderingTier !== null && heightOf(tabs) > 0);
    expect(outlinesOf(tabs)).toHaveLength(1);
    expect(outlinesOf(tabs)[0]!.frame).toBe(tabs.shadowRoot!.querySelector('.panels'));

    const short = heightOf(tabs);

    tabs.value = 'b';
    await until(() => heightOf(tabs) >= short + 150);

    tabs.removeAttribute('clarity');
    await until(() => !bar.hasAttribute('clarity'));
  });

  test('the five jelly-* tags ignore glass and publish nothing', async () => {
    defineCompat({ strict: false });

    const knobs = 'material="glass" clarity="0.2" color="#38e8ff"';
    const host = track(`<jelly-toaster ${knobs}></jelly-toaster>
      <jelly-collapsible ${knobs} open><span slot="header">A</span>${BODY}</jelly-collapsible>
      <jelly-accordion ${knobs}><jelly-collapsible><span slot="header">B</span>${BODY}</jelly-collapsible></jelly-accordion>
      <jelly-tabs ${knobs}><jelly-tab-panel ${knobs} label="One">x</jelly-tab-panel></jelly-tabs>`);
    const toaster = host.querySelector('jelly-toaster') as DropletPlainElement & { push (message: string, options?: { duration?: number }): HTMLElement };

    toaster.push('One', { duration: 0 });
    await raf();
    await raf();

    for (const el of host.querySelectorAll<DropletPlainElement>('jelly-toaster, jelly-collapsible, jelly-accordion, jelly-tabs, jelly-tab-panel')) {
      expect(el.glassSurface, el.localName).toBeNull();
      expect(el.renderingTier, el.localName).toBeNull();
      expect(el.hasAttribute(INK_ATTRIBUTE), el.localName).toBe(false);
      expect(outlinesOf(el), el.localName).toHaveLength(0);
    }

    const bar = host.querySelector('jelly-tabs')!.shadowRoot!.querySelector('jelly-segmented')!;

    expect(['material', 'clarity', 'color'].filter((name) => bar.hasAttribute(name))).toEqual([]);
  });

});

describe('the look a lens reads', () => {

  const SCREEN = '<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>';
  const engineState = engine as unknown as { running: boolean };

  interface Fake {
    frames: boolean[];
    draw: boolean;
    animate: boolean;
    during?: (frame: BackdropFrame) => void;
    request (): void;
    report (darkest: RGB, brightest: RGB): void;
  }

  // Reports the lenses drawn, as a pass would
  function fake (canvas: HTMLCanvasElement): Fake {
    const handle = registerBackdrop({
      canvas, api: 'webgl2',
      render: (frame) => {
        state.frames.push(frame.dirty);
        state.during?.(frame);
        lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), state.draw ? frame.lenses.length : 0);
        if (state.animate) handle.request();
      },
    });
    const state: Fake = {
      frames: [], draw: true, animate: false,
      request: () => handle.request(),
      report: (darkest, brightest) => handle.reportBehind(null, darkest, brightest),
    };

    cleanup.push(() => handle.unregister());

    return state;
  }

  const BUTTON = '<droplet-button material="tinted" variant="graphite" idle="none" style="position:fixed;left:40px;top:40px">Go</droplet-button>';

  test('a glass button over a backdrop gets a look, which is null once it leaves glass', async () => {
    const host = track(`<div>${SCREEN}${BUTTON}<droplet-skeleton material="tinted" idle="none" style="position:fixed;left:40px;top:120px;width:160px;height:24px"></droplet-skeleton></div>`);
    const scope = host.firstElementChild as HTMLElement;
    const button = scope.querySelector('droplet-button') as DropletElement;
    const skeleton = scope.querySelector('droplet-skeleton') as DropletElement;

    cleanup.push(() => setLights(null, { scope }));
    setLights([{ kind: 'directional', angle: 90, elevation: 30, intensity: 1, id: 'key' }], { scope });
    fake(scope.querySelector('canvas')!);

    await until(() => button.renderingTier === 'lens');

    const outline = outlinesOf(button)[0]!;
    const look = outline.look!;
    const glassHost = button.glassHost as unknown as { record: object; parts: WeakMap<object, { tone: RGB }> };

    expect(look.glass).toBe(glassHost.record);
    expect(look.tint).toEqual([...glassHost.parts.get(button.body!)!.tone]);
    expect(look).toMatchObject({ protect: true });
    // No text sits on a skeleton, so its lens holds no contrast clamp or ink limit
    await until(() => skeleton.renderingTier === 'lens');
    expect(outlinesOf(skeleton)[0]!.look).toMatchObject({ protect: false });
    expect(Math.hypot(look.dirX, look.dirY, look.dirZ)).toBeCloseTo(1, 6);
    expect(look.dirX).toBeCloseTo(Math.cos(Math.PI / 6), 2);
    expect(look.dirZ).toBeCloseTo(0.5, 2);

    button.setAttribute('material', 'matte');
    await until(() => button.glassHost === null);
    expect(outline.look).toBeNull();
  });

  test('a settled glass button over an animating backdrop never dirties it', async () => {
    const host = track(`<div>${SCREEN}${BUTTON}</div>`);
    const button = host.querySelector('droplet-button') as DropletElement;
    const backdrop = fake(host.querySelector('canvas')!);

    await until(() => button.renderingTier === 'lens');
    await until(() => !engineState.running, 8000);

    const count = backdrop.frames.length;

    backdrop.animate = true;
    backdrop.request();

    // Repaints at rest write the same look, which must not count as a change
    for (let i = 0; i < 5; i++) {
      button.requestFrame();
      await raf();
    }

    await until(() => backdrop.frames.length > count + 30);
    backdrop.animate = false;

    expect(backdrop.frames.slice(count).filter(Boolean)).toHaveLength(0);
  });

  const fillOf = (panel: HTMLElement, outline: Outline): [number, number, number, number] =>
    outline.handed ? [...outline.fill] : rgbOf(panel.style.getPropertyValue(SURFACE_FILL));

  const worstOver = (panel: HTMLElement, outline: Outline, bounds: RGB[]): number =>
    Math.min(...bounds.map((bound) => contrast(over(rgbOf(panel.style.color), [0, 0, 0]), over(fillOf(panel, outline), bound))));

  // The fill alpha once it holds for 10 frames
  async function steady (panel: HTMLElement, outline: Outline): Promise<number> {
    let value = fillOf(panel, outline)[3];
    let held = 0;

    await until(() => {
      const next = fillOf(panel, outline)[3];

      held = next === value ? held + 1 : 0;
      value = next;
      return held >= 10;
    });

    return value;
  }

  test('a floating panel over a reporting backdrop takes no lens, and its fill holds 4.5:1 against black and white', async () => {
    const host = track(`<div>${SCREEN}${POPOVER('material="tinted" color="#2f6bff"')}</div>`);
    const popover = host.querySelector('droplet-popover') as Overlay;
    const backdrop = fake(host.querySelector('canvas')!);

    backdrop.during = () => backdrop.report([0.45, 0.45, 0.45], [0.55, 0.55, 0.55]);
    popover.open();

    const panel = panelOf(popover);
    const outline = outlinesOf(popover)[0]!;

    await steady(panel, outline);

    // The pack skips a lens with no look; this fake backdrop draws every lens, so only the hand-over can show it
    expect(outline.look).toBeNull();
    expect(panel.style.getPropertyValue(SURFACE_FILL)).not.toBe('');
    expect(worstOver(panel, outline, [[0, 0, 0], [1, 1, 1]])).toBeGreaterThanOrEqual(4.5);
  });

});

describe('the CSS layer', () => {

  const engineState = (): { running: boolean } => engine as unknown as { running: boolean };
  const layerOf = (el: Element): HTMLElement | null => el.shadowRoot!.querySelector<HTMLElement>('[part~="glass"]');
  const filterOf = (el: Element): string => {
    const layer = layerOf(el);

    return layer ? getComputedStyle(layer).getPropertyValue(backdropProperty(document)) || 'none' : 'none';
  };
  const clipOf = (el: Element): string => {
    const layer = layerOf(el);

    return layer ? getComputedStyle(layer).clipPath || 'none' : 'none';
  };
  const CARD = (quality: string): string => `<droplet-card material="tinted" quality="${quality}" idle="none" squish style="display:block;width:200px;height:120px">Card</droplet-card>`;

  test('a glass card blurs at high, and at medium only while pressed', async () => {
    const host = track(`<div style="background:repeating-linear-gradient(90deg,#000 0 8px,#fff 8px 16px)">${CARD('high')}${CARD('medium')}</div>`);
    const [high, medium] = [...host.querySelectorAll('droplet-card')] as DropletElement[];

    await until(() => filterOf(high!) !== 'none');
    expect(['blur', 'refract']).toContain(high!.renderingTier);
    expect(filterOf(high!)).toContain('blur(');
    await until(() => clipOf(high!).startsWith('path('));
    await until(() => !engineState().running, 8000);

    // The path's extent, offset by the layer's box, lands on the resting body
    const layer = layerOf(high!)!.getBoundingClientRect();
    const xs = [...clipOf(high!).matchAll(/([\d.-]+)(?:px)? ([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    const box = high!.getBoundingClientRect();
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 6;

    expect(xs.length).toBeGreaterThan(8);
    expect([
      near(layer.left + Math.min(...xs.map(([x]) => x)), box.left), near(layer.left + Math.max(...xs.map(([x]) => x)), box.right),
      near(layer.top + Math.min(...xs.map(([, y]) => y)), box.top), near(layer.top + Math.max(...xs.map(([, y]) => y)), box.bottom),
    ]).toEqual([true, true, true, true]);

    // A card settles from its first layout, which counts as motion
    await until(() => !engineState().running && filterOf(medium!) === 'none', 8000);
    expect(clipOf(medium!)).toBe('none');
    expect(medium!.renderingTier).toBe('tint');

    const card = medium!.shadowRoot!.querySelector('.card') as HTMLElement;
    const rect = card.getBoundingClientRect();
    const touch = { pointerId: 31, pointerType: 'touch', bubbles: true, composed: true, clientX: rect.left + 20, clientY: rect.top + 20 };

    card.dispatchEvent(new PointerEvent('pointerdown', touch));
    await until(() => filterOf(medium!) !== 'none');
    expect(['blur', 'refract']).toContain(medium!.renderingTier);
    card.dispatchEvent(new PointerEvent('pointerup', touch));

    await until(() => filterOf(medium!) === 'none', 8000);
    expect(clipOf(medium!)).toBe('none');
    expect(medium!.renderingTier).toBe('tint');
  });

  test('an idling card at medium holds no filter through repaints, and a press still blurs', async () => {
    const card = track(CARD('medium').replace('idle="none"', 'feel="liquid"')).firstElementChild as DropletElement & { idleWatched: boolean };

    await until(() => card.idleWatched && filterOf(card) === 'none', 8000);

    for (let i = 0; i < 20; i++) {
      card.requestFrame();
      await raf();
      expect(filterOf(card)).toBe('none');
    }

    const face = card.shadowRoot!.querySelector('.card') as HTMLElement;
    const rect = face.getBoundingClientRect();
    const touch = { pointerId: 32, pointerType: 'touch', bubbles: true, composed: true, clientX: rect.left + 20, clientY: rect.top + 20 };

    face.dispatchEvent(new PointerEvent('pointerdown', touch));
    await until(() => filterOf(card) !== 'none');
    face.dispatchEvent(new PointerEvent('pointerup', touch));
  });

  test('a settled glass card at medium schedules no frame', async () => {
    const card = track(CARD('medium')).firstElementChild as DropletElement;

    await until(() => card.glassHost !== null && !engineState().running && filterOf(card) === 'none', 8000);

    const face = card.shadowRoot!.querySelector('.card') as HTMLElement;
    const rect = face.getBoundingClientRect();
    const touch = { pointerId: 33, pointerType: 'touch', bubbles: true, composed: true, clientX: rect.left + 20, clientY: rect.top + 20 };

    face.dispatchEvent(new PointerEvent('pointerdown', touch));
    await until(() => filterOf(card) !== 'none');

    const layer = layerOf(card)!;
    const animate = layer.animate.bind(layer);
    let fade: Animation | null = null;

    // The fade-out starts paused, so no frame has to land inside it
    layer.animate = (keyframes, options) => {
      const made = animate(keyframes, options);

      if (Array.isArray(keyframes) && Number(keyframes.at(-1)?.opacity) === 0) {
        made.pause();
        fade = made;
      }

      return made;
    };
    cleanup.push(() => Reflect.deleteProperty(layer, 'animate'));
    face.dispatchEvent(new PointerEvent('pointerup', touch));
    await until(() => fade !== null && !engineState().running, 8000);

    const spy = vi.spyOn(card, 'requestFrame');

    cleanup.push(() => spy.mockRestore());
    expect(filterOf(card), 'the fade is held while the spy goes in').not.toBe('none');
    fade!.play();
    await until(() => filterOf(card) === 'none', 8000);
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(spy.mock.calls.length).toBe(0);
    expect(filterOf(card)).toBe('none');
  });

  test('a glass popover at medium blurs while open and not after close', async () => {
    const popover = track(POPOVER('material="tinted" quality="medium"')).firstElementChild as Overlay;

    panelOf(popover).style.borderRadius = '4px 12px 20px 28px';
    popover.open();
    // Unmeasured, the layer inherits the panel's corners
    expect(layerOf(popover)!.style.borderTopLeftRadius).toBe('inherit');
    await until(() => filterOf(popover) !== 'none' && layerOf(popover)!.style.borderTopLeftRadius !== 'inherit');
    expect(layerOf(popover)!.parentElement).toBe(panelOf(popover));
    expect(['blur', 'refract']).toContain(popover.renderingTier);

    const inset = Number.parseFloat(layerOf(popover)!.style.top);
    const corners = (el: Element): number[] => ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map((side) => Number.parseFloat(getComputedStyle(el)[side as 'borderTopLeftRadius']));

    expect(corners(layerOf(popover)!).map((r) => r.toFixed(2))).toEqual(corners(panelOf(popover)).map((r) => Math.max(0, r - inset).toFixed(2)));

    popover.setAttribute('quality', 'low');
    await until(() => filterOf(popover) === 'none');
    popover.setAttribute('quality', 'medium');
    await until(() => filterOf(popover) !== 'none');

    popover.close();
    await until(() => !panelOf(popover).hasAttribute('data-open'));
    expect(filterOf(popover)).toBe('none');
    expect(popover.renderingTier).toBe('tint');
  });

  test('an open floating panel at rest blurs and holds no moving slot', async () => {
    const popovers = [track(POPOVER('material="tinted" quality="medium"')), track(POPOVER('material="tinted" quality="medium"'))].map((host) => host.firstElementChild as Overlay);

    for (const popover of popovers) popover.open();
    await until(() => popovers.every((popover) => filterOf(popover) !== 'none'));
    for (let i = 0; i < 30; i++) await raf();

    expect([popovers.map((popover) => popover.renderingTier), movingLayers(document)]).toEqual([['blur', 'blur'], 0]);
  });

  test('a glass button blurs only while no lens is drawn under it', async () => {
    const host = track('<div><canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas><droplet-button material="tinted" variant="graphite" quality="high" idle="none" style="position:fixed;left:40px;top:40px">Go</droplet-button></div>');
    const button = host.querySelector('droplet-button') as DropletElement;
    let draw = true;
    const handle = registerBackdrop({
      canvas: host.querySelector('canvas')!, api: 'webgl2',
      render: (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), draw ? frame.lenses.length : 0),
    });

    cleanup.push(() => handle.unregister());

    await until(() => button.renderingTier === 'lens' && filterOf(button) === 'none');

    draw = false;
    handle.request();
    await until(() => filterOf(button) !== 'none');
    expect(['blur', 'refract']).toContain(button.renderingTier);
  });

  test('a disabled glass button holds no filter', async () => {
    const button = track('<droplet-button material="tinted" variant="graphite" quality="high" idle="none">Go</droplet-button>').firstElementChild as DropletElement;

    await until(() => filterOf(button) !== 'none');
    button.setAttribute('disabled', '');
    await until(() => filterOf(button) === 'none');
    expect(button.renderingTier).toBe('tint');

    button.removeAttribute('disabled');
    await until(() => filterOf(button) !== 'none');
  });

  test('a glass panel keeps its stacking from its first show to its removal', async () => {
    const popover = track(POPOVER('material="tinted" quality="medium"')).firstElementChild as Overlay;

    popover.open();
    await until(() => filterOf(popover) !== 'none');

    const panel = panelOf(popover);
    const stacking = (): string => `${getComputedStyle(panel).position} ${getComputedStyle(panel).isolation}`;
    const open = stacking();

    expect(open.endsWith('isolate')).toBe(true);
    popover.close();
    await until(() => !panel.hasAttribute('data-open'));
    expect([filterOf(popover), stacking()]).toEqual(['none', open]);

    popover.setAttribute('quality', 'low');
    popover.open();
    await until(() => layerOf(popover) === null);
    expect(panel.style.isolation).toBe('');
  });

  test('a scrolling dialog keeps its layer on the pane', async () => {
    const dialog = track(`<droplet-dialog material="tinted" quality="high">${'<p>Line</p>'.repeat(80)}</droplet-dialog>`).firstElementChild as Modal;

    dialog.open = true;

    const pane = panelOf(dialog);

    await until(() => filterOf(dialog) !== 'none' && getComputedStyle(layerOf(dialog)!).opacity === '1', 8000);

    const gaps = (): number[] => {
      const layer = layerOf(dialog)!.getBoundingClientRect();
      const box = pane.getBoundingClientRect();
      const inset = layer.left - box.left;

      return [layer.top - box.top - inset, box.left + pane.clientWidth - layer.right - inset, box.top + pane.clientHeight - layer.bottom - inset].map((v) => Math.round(Math.abs(v)));
    };

    expect(pane.scrollHeight).toBeGreaterThan(pane.clientHeight + 100);
    expect(gaps()).toEqual([0, 0, 0]);
    pane.scrollTop = pane.scrollHeight / 2;
    await raf();
    expect(gaps()).toEqual([0, 0, 0]);
    pane.scrollTop = pane.scrollHeight;
    await raf();
    expect(gaps()).toEqual([0, 0, 0]);

    dialog.open = false;
    await until(() => outlinesOf(dialog).length === 0);
    dialog.remove();
  });

  test('a jelly-* tag with a glass material gets no layer', async () => {
    defineCompat({ strict: false });

    const card = track('<jelly-card material="tinted" quality="high" squish>Card</jelly-card>').firstElementChild as DropletElement;

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(layerOf(card)).toBeNull();
  });

  test('a halo popover inside protected glass rings its panel text and leaves its trigger bare', async () => {
    const host = track(`<div style="background:#fff"><droplet-card material="glass" idle="none">${POPOVER('material="tinted" contrast="halo"')}</droplet-card></div>`);
    const card = host.querySelector('droplet-card')!;
    const popover = host.querySelector('droplet-popover') as Overlay;

    popover.open();
    await until(() => card.hasAttribute(INK_ATTRIBUTE) && popover.hasAttribute(INK_ATTRIBUTE) && fillAlpha(panelOf(popover)) === 0.1);

    expect(getComputedStyle(popover.querySelector('button')!).textShadow).toBe('none');
    expect(getComputedStyle(popover.querySelector('p')!).textShadow).not.toBe('none');
  });
});
