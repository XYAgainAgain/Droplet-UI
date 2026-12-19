import { afterEach, describe, expect, test, vi } from 'vitest';

import { engine } from '../../core/engine.js';
import type { DropletElement } from '../../element/index.js';
import { mount, raf, settle } from '../../testing/index.js';
import '../../testing/define-all.js';

import { INK_ATTRIBUTE, INK_RGB, TEXT_SHADE_ATTRIBUTE, themeInk } from './ink.js';
import { Outline } from './outline.js';
import { backdropBehind, chargeGpu, chargePass, glassStyleChanged, glassStyleGeneration, lensDrawn, lensesDrawn, outlineChanged, outlineCovered, outlinesIn, publishOutline, quietly, registerBackdrop, takeGlassCost, unpublishOutline } from './registry.js';
import type { BackdropClip, BackdropFrame, BackdropHandle } from './registry.js';

const engineState = engine as unknown as { running: boolean };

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

function track (html: string, doc: Document = document): HTMLElement {
  const host = doc === document ? mount(html) : doc.body.appendChild(Object.assign(doc.createElement('div'), { innerHTML: html }));

  cleanup.push(() => host.remove());
  return host;
}

function plain (el: Element): Outline {
  const outline = new Outline(el, el, true);

  publishOutline(outline);
  cleanup.push(() => unpublishOutline(outline));
  return outline;
}

interface Recorder {
  handle: BackdropHandle;
  frames: Array<{ lenses: Outline[]; flatten: number[]; groups: number[]; dirty: boolean }>;
  animate: boolean;
}

function record (canvas: HTMLCanvasElement, scope?: Element, during?: (frame: BackdropFrame, handle: BackdropHandle) => void, drawable?: (on: boolean) => void): Recorder {
  const recorder: Recorder = { handle: null as unknown as BackdropHandle, frames: [], animate: false };

  recorder.handle = registerBackdrop({
    canvas, scope, api: 'webgl2', drawable,
    render: (frame: BackdropFrame) => {
      recorder.frames.push({ lenses: frame.lenses.map((lens) => lens.outline), flatten: frame.lenses.map((lens) => lens.flatten), groups: frame.lenses.map((lens) => lens.group ?? 0), dirty: frame.dirty });
      during?.(frame, recorder.handle);

      if (recorder.animate) recorder.handle.request();
    },
  });
  cleanup.push(() => recorder.handle.unregister());

  return recorder;
}

const last = (recorder: Recorder): Recorder['frames'][number] | undefined => recorder.frames.at(-1);

const CANVAS = '<canvas style="position:fixed;left:0;top:0;width:400px;height:300px"></canvas>';
const PROBE = 'glass-quiet-probe';

customElements.get(PROBE) ?? customElements.define(PROBE, class extends HTMLElement {
  static observedAttributes = ['data-x'];

  attributeChangedCallback (_: string, __: string | null, value: string | null): void {
    if (value === 'color') this.style.color = 'red';
    else if (value === 'nest') quietly(this, 'data-y', () => this.setAttribute('data-y', ''));
  }
});

const box = (style: string): string => `<div style="position:fixed;${style};width:80px;height:40px;border-radius:12px"></div>`;

describe('the backdrop registry', () => {

  test('each GPU time stays with its backdrop, and a sample sums the backdrops that drew', async () => {
    const host = track(CANVAS + CANVAS);
    const frames: BackdropFrame[] = [];
    const a = record(host.children[0] as HTMLCanvasElement, undefined, (frame) => { frames[0] = frame; });

    record(host.children[1] as HTMLCanvasElement, undefined, (frame) => { frames[1] = frame; });
    await until(() => frames.length === 2 && !!frames[0]);

    const cost = { mainMs: 0, drew: false, gpuMs: 0, untimed: false };
    const take = (): number[] => {
      takeGlassCost(document, performance.now(), cost);
      return [cost.mainMs, cost.gpuMs, Number(cost.untimed)];
    };

    take();
    chargePass(frames[1]!, 1, true);
    chargeGpu(frames[1]!, 0.25);
    chargePass(frames[0]!, 1, true);
    chargeGpu(frames[0]!, 0.5);
    expect(take()).toEqual([2, 0.75, 0]);

    // A removed backdrop's time is not charged to another's draw
    a.handle.unregister();
    chargePass(frames[1]!, 1, true);
    expect(take()).toEqual([1, 0.25, 0]);

    // A drawing backdrop with no time leaves the sample untimed
    chargePass(frames[1]!, 1, false);
    expect(take()).toEqual([1, 0, 0]);
  });

  test('a covered outline leaves the CSS path, and unregistering gives it back at once', async () => {
    const host = track(CANVAS + box('left:20px;top:20px') + box('left:20px;top:340px'));
    const [inside, outside] = [plain(host.children[1]!), plain(host.children[2]!)];
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);

    await until(() => last(backdrop)?.lenses.length === 1);

    expect(last(backdrop)!.lenses).toEqual([inside]);
    expect(outlineCovered(inside)).toBe(true);
    expect(outlineCovered(outside)).toBe(false);

    const gen = glassStyleGeneration(document);

    backdrop.handle.unregister();
    expect(outlineCovered(inside)).toBe(false);

    expect(gen).toBeGreaterThan(0);
    record(host.firstElementChild as HTMLCanvasElement);
    expect(glassStyleGeneration(document)).toBeGreaterThanOrEqual(gen);
  });

  test('a glass card takes the lens tier, and reports made inside render() reach its next frame and its ink', async () => {
    const host = track(CANVAS + '<droplet-card material="glass" idle="none" style="position:fixed;left:20px;top:20px;width:200px;height:80px">Glass</droplet-card>');
    const card = host.querySelector('droplet-card') as DropletElement;
    let darkest: [number, number, number] = [1, 1, 1];
    let brightest: [number, number, number] = [1, 1, 1];

    await until(() => card.renderingTier === 'tint', 8000);

    const backdrop = record(host.firstElementChild as HTMLCanvasElement, undefined, (frame, handle) => {
      for (const lens of frame.lenses) handle.reportBehind(lens.outline, darkest, brightest);
      lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), frame.lenses.length);
    });

    const ink = themeInk(document);

    await until(() => last(backdrop)?.flatten[0] === 0 && card.getAttribute(INK_ATTRIBUTE) === ink);
    expect(card.renderingTier).toBe('lens');
    expect(last(backdrop)!.flatten).toEqual([0]);

    darkest = [0, 0, 0];
    backdrop.handle.request();
    await until(() => last(backdrop)!.flatten[0] === 1);
    expect(last(backdrop)!.flatten).toEqual([1]);

    // An even backdrop flattens nothing, so the lens goes back to 0 once the black bounds land, and the card paints with them
    const reader = (card.glassHost as unknown as { reader: { brightest: readonly number[] } }).reader;

    brightest = [0, 0, 0];
    backdrop.handle.request();
    await until(() => last(backdrop)!.flatten[0] === 0);
    await until(() => reader.brightest.every((c) => c < 0.05));
    expect(card.getAttribute(INK_ATTRIBUTE)).toBe(ink);

    backdrop.handle.reportBehind(null, [1, 1, 1], [1, 1, 1]);
    await settle(4);
    expect(card.getAttribute(INK_ATTRIBUTE)).toBe(ink);

    await until(() => !engineState.running, 8000);
    expect(engineState.running).toBe(false);

    backdrop.handle.unregister();
    expect(card.renderingTier).toBe('tint');
  });

  test('lensesDrawn() flips lensDrawn() and asks the owner to repaint once per change', async () => {
    const host = track(CANVAS + box('left:20px;top:20px'));
    const el = host.children[1] as HTMLElement & { requestFrame?: () => void };
    const outline = plain(el);
    let draw = true;
    let repaints = 0;

    el.requestFrame = () => void (repaints += 1);

    const backdrop = record(host.firstElementChild as HTMLCanvasElement, undefined, (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), draw ? frame.lenses.length : 0));
    const renders = async (n: number): Promise<void> => {
      for (let i = 0; i < n; i++) {
        const count = backdrop.frames.length;

        backdrop.handle.request();
        await until(() => backdrop.frames.length > count);
      }
    };

    await until(() => lensDrawn(outline));
    await until(() => !engineState.running, 8000);
    repaints = 0;

    draw = false;
    await renders(3);
    expect(lensDrawn(outline)).toBe(false);
    expect(repaints).toBe(1);

    draw = true;
    await renders(3);
    expect(lensDrawn(outline)).toBe(true);
    expect(repaints).toBe(2);
  });

  test('a local report gives way to the whole-canvas one once its outline moves away', async () => {
    const host = track(CANVAS + box('left:20px;top:20px'));
    const el = host.children[1] as HTMLElement;
    const outline = plain(el);
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);
    const dark: [number, number, number] = [0, 0, 0];
    const bright: [number, number, number] = [0, 0, 0];

    await until(() => outlineCovered(outline));
    backdrop.handle.reportBehind(outline, [1, 1, 1], [1, 1, 1]);
    backdrop.handle.reportBehind(null, [0, 0, 0], [0, 0, 0]);
    backdropBehind(outline, dark, bright);
    expect(dark).toEqual([1, 1, 1]);

    el.style.left = '200px';
    await until(() => backdropBehind(outline, dark, bright) && dark[0] === 0);
    expect(outlineCovered(outline)).toBe(true);
    expect(dark).toEqual([0, 0, 0]);
  });

  test('a lens whose captured center travels inside a still frame drops its local report', async () => {
    const host = track(CANVAS + '<div style="position:fixed;left:0;top:0;width:300px;height:200px"></div>');
    const frame = host.children[1]!;
    const outline = new Outline(frame, frame);
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);
    const dark: [number, number, number] = [1, 1, 1];
    const bright: [number, number, number] = [1, 1, 1];

    outline.captureRect(40, 40, 20, 10, 5);
    publishOutline(outline);
    cleanup.push(() => unpublishOutline(outline));

    await until(() => outlineCovered(outline));
    backdrop.handle.reportBehind(outline, [1, 1, 1], [1, 1, 1]);
    backdrop.handle.reportBehind(null, [0, 0, 0], [0, 0, 0]);

    outline.captureRect(80, 40, 20, 10, 5);
    outlineChanged(outline);
    await until(() => backdropBehind(outline, dark, bright) && dark[0] === 0);
    expect(dark).toEqual([0, 0, 0]);
  });

  test('a covered surface reshaped by a class redraws on a still backdrop', async () => {
    const host = track('<style>.flat { border-radius: 2px !important }</style>' + CANVAS + box('left:20px;top:20px'));
    const el = host.children[2]!;
    const outline = plain(el);
    const backdrop = record(host.querySelector('canvas')!);

    await until(() => last(backdrop)?.lenses.length === 1 && !engineState.running);
    expect(outline.radius).toBe(12);

    const count = backdrop.frames.length;

    el.classList.add('flat');
    await until(() => backdrop.frames.length > count && outline.radius === 2);
    expect(last(backdrop)!.dirty).toBe(true);
  });

  test('a canvas taken out of the page suspends its backdrop, and putting it back resumes it', async () => {
    const host = track(CANVAS + box('left:20px;top:20px'));
    const canvas = host.firstElementChild as HTMLCanvasElement;
    const outline = plain(host.children[1]!);
    const backdrop = record(canvas);

    await until(() => last(backdrop)?.lenses.length === 1);

    canvas.remove();
    await until(() => !outlineCovered(outline));

    const count = backdrop.frames.length;

    backdrop.handle.request();
    await settle(4);
    expect(backdrop.frames.length).toBe(count);

    host.prepend(canvas);
    await until(() => outlineCovered(outline) && backdrop.frames.length > count);
    expect(last(backdrop)!.lenses).toEqual([outline]);
  });

  test("a drawn lens whose canvas is hidden by visibility, a wrapper's visibility transition, or leaving the page hands the owner back its paint at once, and the backdrop hears each change", async () => {
    const host = track(CANVAS + box('left:20px;top:20px'));
    const canvas = host.firstElementChild as HTMLCanvasElement;
    const el = host.children[1] as HTMLElement & { repaint?: () => void };
    const outline = plain(el);
    const seen: boolean[] = [];
    const drawable: boolean[] = [];

    el.repaint = () => void seen.push(lensDrawn(outline));
    record(canvas, undefined, (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), frame.lenses.length), (on) => drawable.push(on));
    await until(() => lensDrawn(outline));
    expect(drawable).toEqual([true]);

    canvas.style.visibility = 'hidden';
    await until(() => !outlineCovered(outline));
    expect(drawable).toEqual([true, false]);
    canvas.style.visibility = '';
    await until(() => lensDrawn(outline));
    expect(drawable).toEqual([true, false, true]);

    // visibility flips at the end of the transition, with no style change on the canvas itself
    host.style.transition = 'visibility 0.1s';
    host.style.visibility = 'hidden';
    await until(() => !outlineCovered(outline));
    expect(drawable).toEqual([true, false, true, false]);
    host.style.transition = '';
    host.style.visibility = '';
    await until(() => lensDrawn(outline));
    seen.length = 0;

    canvas.remove();
    await until(() => !outlineCovered(outline));
    expect(seen).toContain(false);
    expect(drawable.at(-1)).toBe(false);
  });

  test('a drawn lens that moves off its canvas hands the owner back its paint at once', async () => {
    const host = track(CANVAS + box('left:20px;top:20px'));
    const canvas = host.firstElementChild as HTMLCanvasElement;
    const el = host.children[1] as HTMLElement & { repaint?: () => void };
    const outline = plain(el);
    const seen: boolean[] = [];

    el.repaint = () => void seen.push(lensDrawn(outline));
    record(canvas, undefined, (frame) => lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), frame.lenses.length));
    await until(() => lensDrawn(outline));
    seen.length = 0;

    el.style.left = '5000px';
    await until(() => !outlineCovered(outline));
    expect(seen).toContain(false);
  });

  test('a lens takes the opacity of a wrapper its owner reaches through a slot, and follows a Web Animations fade', async () => {
    const host = track(CANVAS + '<div style="position:fixed;left:20px;top:20px"></div>');
    const shell = host.children[1] as HTMLElement;
    const root = shell.attachShadow({ mode: 'open' });

    root.innerHTML = '<div style="opacity:0.5"><slot></slot></div>';
    shell.innerHTML = '<div style="width:80px;height:40px"></div>';

    const outline = plain(shell.firstElementChild!);
    let opacity = -1;

    const backdrop = record(host.firstElementChild as HTMLCanvasElement, undefined, (frame) => { opacity = frame.lenses[0]?.opacity ?? -1; });
    await until(() => Math.abs(opacity - 0.5) < 1e-3);

    const fade = shell.animate([{ opacity: 1 }, { opacity: 0.2 }], { duration: 400, fill: 'forwards' });

    shell.dataset.fading = '';
    await until(() => opacity > 0.1 && opacity < 0.45);
    await fade.finished;
    await until(() => Math.abs(opacity - 0.1) < 1e-3);
    expect(outlineCovered(outline)).toBe(true);

    backdrop.animate = true;
    backdrop.handle.request();
    await new Promise((done) => setTimeout(done, 400));
    const short = shell.animate([{ opacity: 1 }, { opacity: 0.6 }], { duration: 40, fill: 'forwards' });

    short.finish();
    await until(() => Math.abs(opacity - 0.3) < 1e-3);

    await new Promise((done) => setTimeout(done, 400));
    short.cancel();
    (short.effect as KeyframeEffect).setKeyframes([{ opacity: 1 }, { opacity: 0.8 }]);
    short.play();
    short.finish();
    await until(() => Math.abs(opacity - 0.4) < 1e-3);

    backdrop.animate = false;
    await until(() => !engineState.running);
    // The first fill replaced the 400 ms fade, which an engine without replaceable animations keeps
    short.cancel();
    await until(() => Math.abs(opacity - 0.5) < 1e-3 || Math.abs(opacity - 0.1) < 1e-3);
  });

  test('a lens follows a glass dialog panel that fades in inside its shadow root', async () => {
    const host = track('<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas><droplet-dialog material="tinted"><p>Body</p></droplet-dialog>');
    const dialog = host.querySelector('droplet-dialog') as HTMLElement & { open: boolean };
    const seen: number[] = [];

    record(host.firstElementChild as HTMLCanvasElement, undefined, (frame) => { for (const lens of frame.lenses) seen.push(lens.opacity ?? 1); });
    await settle(4);
    dialog.open = true;

    try {
      await until(() => seen.some((o) => o > 0 && o < 0.9) && seen.at(-1) === 1, 3000);
    } finally {
      dialog.open = false;
      await settle(30);
    }
  });

  test('two documents keep separate registries', async () => {
    const frame = document.createElement('iframe');

    frame.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:400px;border:0';
    document.body.append(frame);
    cleanup.push(() => frame.remove());

    const doc = frame.contentDocument!;
    const here = track(CANVAS + box('left:20px;top:20px'));
    const there = track(CANVAS + box('left:20px;top:20px'), doc);
    const near = plain(here.children[1]!);
    const far = plain(there.children[1]!);
    const backdrop = record(there.firstElementChild as HTMLCanvasElement);

    await until(() => last(backdrop)?.lenses.length === 1);

    expect(last(backdrop)!.lenses).toEqual([far]);
    expect(outlineCovered(near)).toBe(false);
    expect(outlinesIn(document).has(far)).toBe(false);
  });

  test('nested outlines come shallowest first, and scope limits coverage', async () => {
    const host = track(CANVAS + '<div style="position:fixed;left:10px;top:10px;width:300px;height:200px"><div style="width:80px;height:40px"></div></div>' + box('left:20px;top:240px'));
    const outer = host.children[1]!;
    const inner = plain(outer.firstElementChild!);
    const card = plain(outer);
    const stray = plain(host.children[2]!);
    const backdrop = record(host.firstElementChild as HTMLCanvasElement, outer);

    await until(() => last(backdrop)?.lenses.length === 2);

    expect(last(backdrop)!.lenses).toEqual([card, inner]);
    expect([card.depth, inner.depth]).toEqual([0, 1]);
    expect(outlineCovered(stray)).toBe(false);
  });

  test('a still page with a still backdrop lets the engine sleep, and neither an unrelated tick nor an animating backdrop wakes glass outside it', async () => {
    const host = track(CANVAS + box('left:20px;top:20px') + '<droplet-card material="glass" idle="none" style="position:fixed;left:20px;top:340px;width:200px;height:80px">Out</droplet-card>');
    const card = host.querySelector('droplet-card') as DropletElement;

    plain(host.children[1]!);

    const backdrop = record(host.firstElementChild as HTMLCanvasElement);

    await until(() => last(backdrop)?.lenses.length === 1);
    await until(() => !engineState.running, 8000);
    expect(engineState.running).toBe(false);

    const count = backdrop.frames.length;
    let ticks = 0;
    const other = engine.afterFrame(() => ++ticks < 4);

    await until(() => ticks >= 4);
    other.remove();
    expect(backdrop.frames.length).toBe(count);

    const paint = card.requestFrame.bind(card);
    let repaints = 0;

    card.requestFrame = () => {
      repaints += 1;
      paint();
    };
    cleanup.push(() => delete (card as Partial<DropletElement>).requestFrame);

    backdrop.animate = true;
    backdrop.handle.request();
    await until(() => backdrop.frames.length > count + 8);
    expect(backdrop.frames.length).toBeGreaterThan(count + 8);
    expect(last(backdrop)!.dirty).toBe(false);
    expect(outlineCovered([...outlinesIn(document)].find((outline) => outline.owner === card)!)).toBe(false);
    expect(repaints).toBe(0);

    backdrop.animate = false;
    await until(() => !engineState.running, 8000);
    expect(engineState.running).toBe(false);
    expect(backdrop.handle.cpuMs.length).toBeGreaterThan(0);
  });

  test('a layout shift with no scroll and no resize updates coverage', async () => {
    const host = track(CANVAS + '<div style="position:fixed;left:0;top:0;width:400px"><p style="margin:0;height:20px"></p><div style="margin-left:20px;width:80px;height:40px"></div></div>');
    const column = host.children[1]!;
    const outline = plain(column.children[1]!);
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);

    await until(() => outlineCovered(outline));
    expect(outlineCovered(outline)).toBe(true);

    (column.firstElementChild as HTMLElement).style.height = '400px';
    await until(() => last(backdrop)!.lenses.length === 0);
    expect(outlineCovered(outline)).toBe(false);
    expect(last(backdrop)!.lenses).toEqual([]);
  });

  test('glass a class brings back from past the sight margin is covered again', async () => {
    const host = track('<style>.away { left: 5000px !important }</style>' + CANVAS + '<div class="away" style="position:fixed;left:20px;top:20px;width:80px;height:40px"></div>');
    const panel = host.children[2]!;
    const outline = plain(panel);

    record(host.children[1] as HTMLCanvasElement);
    await settle(8);
    expect(outlineCovered(outline)).toBe(false);

    panel.classList.remove('away');
    await until(() => outlineCovered(outline));
  });

  test('a query container that a sibling resizes restyles the glass inside it', async () => {
    const host = track('<style>.q { border-radius: 2px } @container (max-width: 300px) { .q { border-radius: 12px } }</style>' + CANVAS
      + '<div style="position:fixed;left:0;top:0;width:400px;display:flex"><div style="flex:1;container-type:inline-size"><div class="q" style="width:80px;height:40px"></div></div><div style="width:50px"></div></div>');
    const row = host.children[2]!;
    const outline = plain(row.firstElementChild!.firstElementChild!);

    record(host.children[1] as HTMLCanvasElement);
    await until(() => outlineCovered(outline) && outline.radius === 2);

    (row.lastElementChild as HTMLElement).style.width = '150px';
    await until(() => outline.radius === 12);

    const q = row.firstElementChild!.firstElementChild!;
    const sibling = row.lastElementChild as HTMLElement;
    const resized = async (width: string): Promise<number> => {
      await settle(4);

      const gen = glassStyleGeneration(document);

      sibling.style.width = width;
      await settle(4);
      return glassStyleGeneration(document) - gen;
    };

    row.append(q);
    expect(await resized('60px')).toBe(0);

    row.firstElementChild!.append(q);
    expect(await resized('150px')).toBeGreaterThan(0);

    unpublishOutline(outline);
    expect(await resized('60px')).toBe(0);
  });

  test('over a full-window canvas, a box half past the viewport edge stays covered and one fully past it does not', async () => {
    const host = track('<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>' + box('left:-40px;top:20px') + box('left:-100px;top:100px'));
    const [half, gone] = [plain(host.children[1]!), plain(host.children[2]!)];
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);

    await until(() => last(backdrop)?.lenses.length === 1);
    expect(last(backdrop)!.lenses).toEqual([half]);
    expect(outlineCovered(gone)).toBe(false);
  });

  test('a box scrolled out of an overflow: hidden parent is not covered, and a half-clipped one carries its visible part', async () => {
    const host = track('<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>'
      + '<div style="position:fixed;left:20px;top:20px;width:200px;height:100px;overflow:hidden">'
      + '<div style="height:80px"></div><div style="width:80px;height:40px"></div><div style="height:200px"></div><div style="width:80px;height:40px"></div></div>');
    const clipper = host.children[1]!;
    const [half, hidden] = [plain(clipper.children[1]!), plain(clipper.children[3]!)];
    let clip: BackdropClip | null | undefined;
    const backdrop = record(host.firstElementChild as HTMLCanvasElement, undefined, (frame) => {
      clip = frame.lenses[0]?.clip && { ...frame.lenses[0].clip };
    });

    await until(() => last(backdrop)?.lenses.length === 1 && !!clip);
    expect(last(backdrop)!.lenses).toEqual([half]);
    expect(outlineCovered(hidden)).toBe(false);
    expect(clip).toEqual({ x: 20, y: 100, width: 80, height: 20 });

    clipper.scrollTop = 40;
    await until(() => clip === null);
    expect(outlineCovered(half)).toBe(true);
  });

  test('a fixed box escapes an overflow: hidden ancestor of no height, unless a transformed ancestor holds it', async () => {
    const wrap = (style: string): string => `<div style="height:0;overflow:hidden;${style}"><div style="position:fixed;left:20px;top:20px;width:80px;height:40px"></div></div>`;
    const host = track('<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>' + wrap('') + wrap('transform:translateX(0)'));
    const [free, held] = [plain(host.children[1]!.firstElementChild!), plain(host.children[2]!.firstElementChild!)];
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);

    await until(() => last(backdrop)?.lenses.length === 1);
    expect(last(backdrop)!.lenses).toEqual([free]);
    expect(outlineCovered(held)).toBe(false);
  });

  test('a canvas resize drops a per-outline report', async () => {
    const host = track(CANVAS + box('left:20px;top:20px'));
    const canvas = host.firstElementChild as HTMLCanvasElement;
    const outline = plain(host.children[1]!);
    const backdrop = record(canvas);
    const dark: [number, number, number] = [0, 0, 0];
    const bright: [number, number, number] = [0, 0, 0];

    await until(() => outlineCovered(outline));
    backdrop.handle.reportBehind(outline, [1, 1, 1], [1, 1, 1]);
    backdrop.handle.reportBehind(null, [0, 0, 0], [0, 0, 0]);

    canvas.style.width = '600px';
    await until(() => backdropBehind(outline, dark, bright) && dark[0] === 0);
    expect(dark).toEqual([0, 0, 0]);
  });

  test('a text change reads rects but no computed style', async () => {
    const host = track('<style>.r { border-radius: 12px }</style><p>0</p>' + CANVAS + '<div class="r" style="position:fixed;left:20px;top:20px;width:80px;height:40px"></div>');
    const outline = plain(host.children[3]!);
    const rule = (host.firstElementChild as HTMLStyleElement).sheet!.cssRules[0] as CSSStyleRule;

    record(host.querySelector('canvas')!);
    await until(() => outlineCovered(outline) && !engineState.running);

    // A stylesheet edit reaches no observer, so only a restyle reads it
    rule.style.borderRadius = '2px';
    host.querySelector('p')!.firstChild!.textContent = '1';
    await settle(6);
    expect(outline.radius).toBe(12);

    glassStyleChanged(document);
    await until(() => outline.radius === 2);
    expect(outline.radius).toBe(2);
  });

  test('a quiet write restyles nothing, a page change queued before it still does, and a text change inside glass walks its text', async () => {
    const host = track(CANVAS + '<p style="position:fixed;left:20px;top:200px">far</p><div style="position:fixed;left:20px;top:20px;width:160px;height:40px"><span>Hi</span></div>');
    const [, page, panel] = [...host.children] as HTMLElement[];
    const outline = plain(panel!);

    record(host.firstElementChild as HTMLCanvasElement);
    await until(() => outlineCovered(outline) && outline.texts[0] === 1 && !engineState.running);

    let gen = glassStyleGeneration(document);

    quietly(panel!, 'style', () => panel!.style.setProperty('--droplet-shade', '0.5'));
    page!.style.marginTop = '4px';
    await settle(4);
    expect(glassStyleGeneration(document)).toBe(gen);

    page!.setAttribute('data-x', '');
    quietly(panel!, 'style', () => panel!.style.setProperty('--droplet-shade', '0.25'));
    await settle(4);
    expect(glassStyleGeneration(document)).toBeGreaterThan(gen);

    gen = glassStyleGeneration(document);
    quietly(panel!, 'style', () => {
      panel!.style.setProperty('--droplet-shade', '0.5');
      panel!.classList.add('lit');
    });
    await settle(4);
    expect(glassStyleGeneration(document)).toBeGreaterThan(gen);

    const probe = panel!.appendChild(document.createElement(PROBE));

    await settle(4);
    gen = glassStyleGeneration(document);
    quietly(probe, 'data-x', () => probe.setAttribute('data-x', 'color'));
    await settle(4);
    expect(glassStyleGeneration(document)).toBeGreaterThan(gen);

    gen = glassStyleGeneration(document);
    quietly(probe, 'data-x', () => probe.setAttribute('data-x', 'nest'));
    await settle(4);
    expect(glassStyleGeneration(document)).toBe(gen);
    probe.remove();
    await settle(4);

    gen = glassStyleGeneration(document);

    const width = outline.texts[4]! - outline.texts[2]!;

    panel!.querySelector('span')!.firstChild!.textContent = 'Hello there';
    await until(() => outline.texts[4]! - outline.texts[2]! > width + 10);
    expect(glassStyleGeneration(document)).toBe(gen);
  });

  test('glass text glows in whole steps that restyle nothing, eases without repainting its host, and sleeps once it arrives', async () => {
    const host = track(CANVAS + '<droplet-card material="glass" idle="none" style="position:fixed;left:20px;top:20px;width:200px;height:80px"><span>Glass<i></i></span></droplet-card>');
    const card = host.querySelector('droplet-card') as DropletElement;
    const span = card.querySelector('span')!;
    const ink = themeInk(document);
    let behind = [...INK_RGB[ink]] as [number, number, number];
    const backdrop = record(host.firstElementChild as HTMLCanvasElement, undefined, (frame, handle) => {
      for (const lens of frame.lenses) {
        for (let j = 0; j < lens.outline.texts[0]!; j++) handle.reportBehind(lens.outline, behind, behind, j);
      }
      lensesDrawn(frame, frame.lenses.map((lens) => lens.outline), frame.lenses.length);
    });

    backdrop.animate = true;
    backdrop.handle.request();
    await until(() => span.getAttribute(TEXT_SHADE_ATTRIBUTE)?.startsWith(`${ink} `) === true, 8000);

    const frame = vi.spyOn(card, 'frame');
    const gen = glassStyleGeneration(document);
    const rendered = backdrop.frames.length;
    const shades = new Set<string>();

    await until(() => {
      shades.add(span.style.getPropertyValue('--droplet-shade'));
      return backdrop.frames.length > rendered + 60;
    });
    frame.mockRestore();

    expect(frame.mock.calls.length).toBeLessThan(20);
    expect(glassStyleGeneration(document)).toBe(gen);
    for (const shade of shades) expect(Math.abs(Number(shade) * 20 - Math.round(Number(shade) * 20))).toBeLessThan(1e-6);

    const child = span.querySelector('i')!;

    expect(getComputedStyle(child).getPropertyValue('--droplet-shade').trim()).toBe('0');
    expect(getComputedStyle(child).textShadow).toBe(getComputedStyle(span).textShadow);

    backdrop.animate = false;
    await until(() => !engineState.running, 8000);
    expect(span.getAttribute(TEXT_SHADE_ATTRIBUTE)).toMatch(new RegExp(`^${ink} [1-4]$`));

    behind = [...INK_RGB[ink === 'light' ? 'dark' : 'light']] as [number, number, number];
    backdrop.animate = true;
    backdrop.handle.request();
    await settle(4);
    backdrop.animate = false;
    await until(() => !engineState.running, 8000);
    expect(span.getAttribute(TEXT_SHADE_ATTRIBUTE) ?? 'none').toBe('none');
    expect(span.style.getPropertyValue('--droplet-shade')).toBe('');
  });

  test('an opaque thumb beside a glass track publishes no outline', async () => {
    const host = track('<droplet-switch material="glass" checked>On</droplet-switch>');
    const toggle = host.firstElementChild as DropletElement;

    await until(() => [...outlinesIn(document)].some((outline) => outline.owner === toggle), 8000);
    await settle(4);
    expect([...outlinesIn(document)].filter((outline) => outline.owner === toggle)).toHaveLength(1);
  });

  test('flattening is 0 over an even backdrop and under contrast="none", and full over black and white', async () => {
    const host = track(CANVAS + box('left:20px;top:20px') + box('left:200px;top:20px'));
    const busy = plain(host.children[1]!);
    const opted = plain(host.children[2]!);
    let darkest: [number, number, number] = [1, 1, 1];

    host.children[2]!.setAttribute('contrast', 'none');

    const backdrop = record(host.firstElementChild as HTMLCanvasElement, undefined, (frame, handle) => {
      for (const lens of frame.lenses) handle.reportBehind(lens.outline, darkest, [1, 1, 1]);
    });

    await until(() => last(backdrop)?.lenses.length === 2 && last(backdrop)!.flatten.join() === '0,0');
    expect(last(backdrop)!.lenses).toEqual([busy, opted]);
    expect(last(backdrop)!.flatten).toEqual([0, 0]);

    darkest = [0, 0, 0];
    backdrop.handle.request();
    await until(() => last(backdrop)!.flatten[0] === 1);
    expect(last(backdrop)!.flatten).toEqual([1, 0]);
  });

  test('a merge group is the nearest marked container, split by depth and by backdrop', async () => {
    const host = track(CANVAS + CANVAS + `<div data-droplet-glass-group>
      <div>${box('left:20px;top:20px')}${box('left:110px;top:20px')}<div style="position:fixed;left:20px;top:80px;width:200px;height:80px">${box('left:30px;top:90px')}</div></div>
      <div data-droplet-glass-group="inner">${box('left:20px;top:180px')}${box('left:110px;top:180px')}</div>
      <div>${box('left:250px;top:20px')}</div>
    </div>${box('left:250px;top:180px')}`);
    const group = host.children[2]!;
    const [split, inner, other] = [group.children[0]!, group.children[1]!, group.children[2]!];
    const [a, b, card] = [plain(split.children[0]!), plain(split.children[1]!), plain(split.children[2]!)];
    const nested = plain(split.children[2]!.firstElementChild!);
    const [c, d] = [plain(inner.children[0]!), plain(inner.children[1]!)];
    const far = plain(other.firstElementChild!);
    const loose = plain(host.children[3]!);
    const main = record(host.children[0] as HTMLCanvasElement);
    const side = record(host.children[1] as HTMLCanvasElement, other);
    const groupOf = (recorder: Recorder, outline: Outline): number => last(recorder)!.groups[last(recorder)!.lenses.indexOf(outline)]!;

    await until(() => last(main)?.lenses.length === 7 && last(side)?.lenses.length === 1);

    expect(nested.depth).toBe(1);
    expect(groupOf(main, a)).not.toBe(0);
    expect([groupOf(main, b), groupOf(main, card)]).toEqual([groupOf(main, a), groupOf(main, a)]);
    expect(groupOf(main, nested)).not.toBe(groupOf(main, a));
    expect(groupOf(main, c)).toBe(groupOf(main, d));
    expect(groupOf(main, c)).not.toBe(groupOf(main, a));
    expect(groupOf(side, far)).not.toBe(0);
    expect(groupOf(side, far)).not.toBe(groupOf(main, a));
    expect(groupOf(main, loose)).toBe(0);
  });

  test('adding, removing, and moving the group mark re-resolves it in one dirty frame', async () => {
    const host = track(CANVAS + `<div>${box('left:20px;top:20px')}${box('left:110px;top:20px')}</div><div data-droplet-glass-group>${box('left:20px;top:180px')}</div>`);
    const [pair, marked] = [host.children[1]!, host.children[2]!];
    const [a, b, c] = [plain(pair.children[0]!), plain(pair.children[1]!), plain(marked.firstElementChild!)];
    const backdrop = record(host.firstElementChild as HTMLCanvasElement);
    const groups = (): number[] => [a, b, c].map((outline) => last(backdrop)!.groups[last(backdrop)!.lenses.indexOf(outline)]!);
    const change = async (edit: () => void, done: (g: number[]) => boolean): Promise<void> => {
      await until(() => !engineState.running, 8000);

      const count = backdrop.frames.length;

      edit();
      await until(() => done(groups()));
      await settle(6);
      expect(backdrop.frames.length).toBe(count + 1);
      expect(last(backdrop)!.dirty).toBe(true);
    };

    await until(() => last(backdrop)?.lenses.length === 3);
    expect(groups().slice(0, 2)).toEqual([0, 0]);

    await change(() => pair.setAttribute('data-droplet-glass-group', ''), ([ga, gb]) => ga !== 0 && ga === gb);
    await change(() => pair.removeAttribute('data-droplet-glass-group'), ([ga, gb]) => ga === 0 && gb === 0);
    await change(() => marked.append(pair.children[0]!), ([ga, gb, gc]) => ga !== 0 && ga === gc && gb === 0);
  });

  test('pins fixed glass and glass in a stuck sticky box, draws pinned lenses last at one depth, and hands over the scroll offset', async () => {
    const host = track(CANVAS + '<div style="position:absolute;left:20px;top:60px;width:80px;height:40px"></div>' + box('left:110px;top:20px')
      + '<div style="height:30px"></div><div style="position:sticky;top:0;height:50px"><div style="margin-left:220px;width:80px;height:40px"></div></div><div style="height:3000px"></div>');
    const [scrolled, fixed, sticky] = [plain(host.children[1]!), plain(host.children[2]!), plain(host.children[4]!.firstElementChild!)];
    const seen = { pinned: [] as boolean[], first: null as Outline | null, scrollY: NaN };

    record(host.firstElementChild as HTMLCanvasElement, undefined, (frame) => {
      seen.pinned = [scrolled, fixed, sticky].map((o) => frame.lenses.find((l) => l.outline === o)?.pinned ?? false);
      seen.first = frame.lenses[0]?.outline ?? null;
      seen.scrollY = frame.scrollY ?? NaN;
    });
    cleanup.push(() => scrollTo(0, 0));

    scrollTo(0, 0);
    await until(() => seen.pinned.join() === 'false,true,false' && seen.scrollY === 0);
    scrollTo(0, 50);
    await until(() => seen.pinned.join() === 'false,true,true' && seen.scrollY === scrollY && scrollY > 40);
    expect(seen.first).toBe(scrolled);
  });

  test('grouped glass buttons with no backdrop take the same tier as ungrouped ones', async () => {
    const buttons = '<droplet-button material="glass" idle="none">A</droplet-button><droplet-button material="glass" idle="none">B</droplet-button>';
    const host = track(`<div data-droplet-glass-group>${buttons}</div><div>${buttons}</div>`);
    const all = [...host.querySelectorAll('droplet-button')] as DropletElement[];

    await until(() => all.every((button) => button.renderingTier !== null), 8000);
    await settle(6);
    expect(all.slice(0, 2).map((button) => button.renderingTier)).toEqual(all.slice(2).map((button) => button.renderingTier));
  });

});
