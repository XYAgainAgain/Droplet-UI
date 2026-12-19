import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { engine, getLights, LIGHT_CHANGE_EVENT, RENDERING_CHANGE_EVENT, setGlassGuard, setLights } from 'droplet-ui';
import type { DropletElement } from 'droplet-ui';
import { COPY_GAP, COPY_SPAN, LIGHT_STEP, lightsMoved, lightsOf, mountWater, SCROLL_SETTLE } from './backdrop.js';

type Mounted = Awaited<ReturnType<typeof mountWater>>;
interface Entry { now: number; lenses: number; water: string; pass: string; renderer: { kind: string; canvas: HTMLCanvasElement } | null; layers: HTMLCanvasElement[] | null }
interface Shot { entry: Entry; data: Uint8ClampedArray; width: number; height: number; scale: number }
interface Box { left: number; top: number; right: number; bottom: number }

const root = document.documentElement;
const hasWebGL2 = !!document.createElement('canvas').getContext('webgl2');
let hasAdapter = false;

// Live afterFrame handles made while `counting`: the mount and the backend switch, never a glass host's publish
let handles = 0;
let counting = false;
const plainAfterFrame = engine.afterFrame;

async function until (done: () => boolean, ms = 5000): Promise<void> {
  const end = performance.now() + ms;
  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

const frames = (count: number): Promise<void> => new Promise((resolve) => {
  let left = count;
  const tick = (): void => { if (--left > 0) requestAnimationFrame(tick); else resolve(); };
  requestAnimationFrame(tick);
});

// Inside the render, since a later task can see a cleared WebGL drawing buffer; the WebGPU lens layers go over the water
function capture (entry: Entry): Shot {
  const canvas = entry.renderer!.canvas;
  const sized = (opts?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D => Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d', opts)!;
  // A CPU-backed 2D canvas reads a premultiplied WebGPU canvas as empty in Chromium, so the layers meet on a GPU-backed one first
  // A WebGPU canvas not drawn in this frame reads as empty, and the water canvas holds the scene target's upsample
  if (entry.layers) (entry.renderer as unknown as { showScene(): boolean }).showScene();
  const mix = sized();
  mix.drawImage(canvas, 0, 0);
  // A layer with no lens over the water holds no storage, which drawImage() refuses
  for (const layer of entry.layers ?? []) if (layer.width && layer.height) mix.drawImage(layer, 0, 0);
  const context = sized({ willReadFrequently: true });
  context.drawImage(mix.canvas, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  return { entry, data, width, height, scale: width / canvas.getBoundingClientRect().width };
}

function shoot (w: Mounted, match: (e: Entry) => boolean, change: () => void = () => {}, ms = 5000): Promise<Shot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error('no matching frame')); }, ms);
    const stop = w.onRender((e: Entry) => {
      if (!match(e)) return;
      clearTimeout(timer);
      stop();
      resolve(capture(e));
    });
    change();
  });
}

// Canvas px of an element's box, grown by `pad` CSS px
function boxOf (el: Element, shot: Shot, pad = 0): Box {
  const r = el.getBoundingClientRect();
  const s = shot.scale;
  return { left: (r.left - pad) * s, top: (r.top - pad) * s, right: (r.right + pad) * s, bottom: (r.bottom + pad) * s };
}

const inside = (b: Box, x: number, y: number): boolean => x >= b.left && x < b.right && y >= b.top && y < b.bottom;

// Pixels that differ, inside `box` or, with `outside`, everywhere else
function differs (a: Shot, b: Shot, box: Box, outside = false): number {
  let n = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (inside(box, x + 0.5, y + 0.5) === outside) continue;
      const i = (y * a.width + x) * 4;
      if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++;
    }
  }
  return n;
}

function meanLuma (s: Shot): number {
  let sum = 0;
  for (let i = 0; i < s.data.length; i += 4) sum += 0.2126 * s.data[i]! + 0.7152 * s.data[i + 1]! + 0.0722 * s.data[i + 2]!;
  return sum / (s.data.length / 4);
}

// `only` picks the call to break; the rest pass through
function throwOnce (target: Record<string, unknown>, name: string, only: () => boolean = () => true): () => void {
  const original = target[name] as (...args: unknown[]) => unknown;
  target[name] = function (this: unknown, ...args: unknown[]) {
    if (!only()) return original.apply(this, args);
    target[name] = original;
    throw new Error('test: the lens pass breaks');
  };
  return () => { target[name] = original; };
}

beforeAll(async () => {
  root.setAttribute('data-droplet-motion', 'reduce');
  hasAdapter = !!(await (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null));
  engine.afterFrame = (callback) => {
    const handle = plainAfterFrame.call(engine, callback);
    let held = counting;
    if (held) handles++;
    return {
      request: () => handle.request(),
      remove: () => {
        if (held) handles--;
        held = false;
        handle.remove();
      },
    };
  };
});

afterAll(() => {
  delete (engine as Partial<typeof engine>).afterFrame;
  root.removeAttribute('data-droplet-motion');
});

describe('backdrop helpers', () => {
  it('moves the lights only past the step', () => {
    const light = { angle: 346, intensity: 0.3, color: [0.66, 0.93, 1], ambient: { color: [0.16, 0.64, 1], intensity: 0.14 } };
    const base = lightsOf(light);
    const turned = (d: number): ReturnType<typeof lightsOf> => lightsOf({ ...light, angle: (light.angle + d) % 360 });
    expect(lightsMoved(base, turned(LIGHT_STEP.angle / 2))).toBe(false);
    expect(lightsMoved(base, turned(LIGHT_STEP.angle))).toBe(true);
    expect(lightsMoved(base, turned(15))).toBe(true);
    expect(lightsMoved(lightsOf({ ...light, angle: 359.6 }), lightsOf({ ...light, angle: 0.2 }))).toBe(false);
    expect(lightsMoved(base, lightsOf({ ...light, color: [0.66 + 1 / 255, 0.93, 1] }))).toBe(false);
    expect(lightsMoved(base, lightsOf({ ...light, color: [0.66 + 3 / 255, 0.93, 1] }))).toBe(true);
    expect(lightsMoved(base, lightsOf({ ...light, intensity: 0.3 + 0.004 }))).toBe(false);
    expect(lightsMoved(base, lightsOf({ ...light, ambient: { ...light.ambient, intensity: light.ambient.intensity + 0.02 } }))).toBe(true);
  });
});

for (const backend of ['webgl2', 'webgpu'] as const) {
  describe(`water backdrop on ${backend}`, () => {
    let host: HTMLDivElement;
    let card: DropletElement;
    let water: Mounted | null = null;
    let plain: Shot | null = null;
    // The scene the start-up frames showed, before the frozen resize redraws it
    let opening: Shot | null = null;
    let lensed: Shot | null = null;
    let firstFailed: Shot | null = null;
    let skip = '';

    beforeAll(async () => {
      skip = backend === 'webgl2' ? (hasWebGL2 ? '' : 'no WebGL2 in this browser') : (hasAdapter ? '' : 'no WebGPU adapter in this browser');
      if (skip) return;
      card = document.createElement('droplet-card') as DropletElement;
      card.setAttribute('material', 'glass');
      card.setAttribute('idle', 'none');
      card.style.cssText = 'position: fixed; left: 40px; top: 60px; width: 200px; height: 110px; z-index: 1;';
      card.textContent = 'Glass';
      document.body.append(card);
      host = document.createElement('div');
      host.style.cssText = 'position: fixed; inset: 0;';
      document.body.append(host);
      await frames(4);
      counting = true;
      water = await mountWater(host, { backend, lights: false, copyBudget: Infinity });
      counting = false;
      water.onRender((e: Entry) => {
        if (!firstFailed && e.pass === 'failed') firstFailed = capture(e);
      });
      await until(() => card.renderingTier === 'lens', 8000);
    });

    afterAll(() => {
      water?.destroy();
      host?.remove();
      card?.remove();
    });

    it('holds one engine handle, the registry\'s', (context) => {
      if (skip) context.skip(skip);
      expect(water!.status().backend).toBe(backend);
      expect(handles).toBe(1);
    });

    it('bends the water under the card and leaves the rest byte for byte', async (context) => {
      if (skip) context.skip(skip);
      const before = water!.status().frames;
      plain = await shoot(water!, (e) => e.lenses > 0, () => water!.setLens(false));
      lensed = await shoot(water!, (e) => e.pass === 'drawn', () => water!.setLens(true));
      await until(() => card.renderingTier === 'lens');
      expect(water!.status().frames).toBe(before);
      expect(differs(plain, lensed, boxOf(card, plain))).toBeGreaterThan(100);
      expect(differs(plain, lensed, boxOf(card, plain, 32), true)).toBe(0);
      opening = plain;

      // Off the water, a frozen resize, then back: the lens returns over the new scene target
      const scale = water!.status().scale;
      await shoot(water!, (e) => e.lenses === 0, () => { card.style.left = '-2000px'; });
      await shoot(water!, (e) => e.lenses === 0 && e.water !== 'none', () => water!.setScale(scale * 0.75));
      const back = await shoot(water!, (e) => e.pass === 'drawn' && e.lenses > 0, () => { card.style.left = '40px'; });
      await until(() => card.renderingTier === 'lens');
      const flat = await shoot(water!, (e) => e.lenses > 0, () => water!.setLens(false));
      expect(flat.width).toBe(back.width);
      expect(differs(flat, back, boxOf(card, flat))).toBeGreaterThan(100);
      expect(differs(flat, back, boxOf(card, flat, 32), true)).toBe(0);
      await shoot(water!, (e) => e.lenses > 0 && e.water === 'canvas', () => water!.setScale(scale));
      await shoot(water!, (e) => e.pass === 'drawn', () => water!.setLens(true));
      // Later tests compare against the scene target as it now holds the water
      plain = await shoot(water!, (e) => e.lenses > 0, () => water!.setLens(false));
      await shoot(water!, (e) => e.pass === 'drawn', () => water!.setLens(true));
      await until(() => card.renderingTier === 'lens');
    });

    it('moves the lens over frozen water without drawing the water', async (context) => {
      if (skip) context.skip(skip);
      const before = water!.status().frames;
      const old = boxOf(card, plain!);
      const moved = await shoot(water!, (e) => e.pass === 'drawn' && card.getBoundingClientRect().top > 200, () => { card.style.top = '260px'; });
      expect(water!.status().frames).toBe(before);
      expect(differs(plain!, moved, boxOf(card, moved))).toBeGreaterThan(100);
      expect(differs(plain!, moved, old)).toBe(0);
      await until(() => card.renderingTier === 'lens');
      card.style.top = '60px';
      await shoot(water!, (e) => e.pass === 'drawn' && card.getBoundingClientRect().top < 100);
    });

    it('turns the scene bounds off and on over the same pass and layers', async (context) => {
      if (skip) context.skip(skip);
      await until(() => water!.bounds !== null, 8000);
      const layers = (await shoot(water!, (e) => e.lenses > 0, () => { card.style.left = '41px'; })).entry.layers;
      water!.setBounds(false);
      expect(water!.bounds).toBeNull();
      await until(() => card.renderingTier === 'lens');
      water!.setBounds(true);
      // The water is frozen, so the switch alone must bring the frame that starts them
      await until(() => water!.bounds !== null, 8000);
      const back = await shoot(water!, (e) => e.pass === 'drawn', () => { card.style.left = '40px'; });
      expect(back.entry.layers).toEqual(layers);
      // Settled, so the next test's broken encoder reaches the pass and not a bounds readback
      await until(() => water!.bounds?.idle === true, 8000);
      expect(card.renderingTier).toBe('lens');
    });

    it('keeps the fixed layer just under the stacking context of a pinned host as its z-index changes', async (context) => {
      if (skip) context.skip(skip);
      const view = (await shoot(water!, (e) => e.pass === 'drawn', () => { card.style.left = '41px'; })).entry.layers![1]!;
      expect(view.style.zIndex).toBe('0');
      card.style.zIndex = '20';
      await until(() => view.style.zIndex === '19');
      // A header around the host: its value flips only as the transition ends, after the check the style change set off
      const header = document.createElement('div');
      header.style.cssText = 'position: fixed; z-index: 30; transition: z-index 0.4s steps(1, end);';
      document.body.append(header);
      header.append(card);
      await until(() => view.style.zIndex === '29' && card.renderingTier === 'lens');
      header.style.zIndex = '2';
      await until(() => view.style.zIndex === '1', 3000);
      document.body.append(card);
      header.remove();
      await until(() => view.style.zIndex === '19' && card.renderingTier === 'lens');
      const flex = document.createElement('div');
      const contents = document.createElement('div');
      const item = document.createElement('div');
      flex.style.display = 'flex';
      contents.style.display = 'contents';
      contents.append(item);
      flex.append(contents);
      document.body.append(flex);
      item.append(card);
      await until(() => card.renderingTier === 'lens');
      item.style.zIndex = '40';
      await until(() => view.style.zIndex === '39');
      document.body.append(card);
      flex.remove();
      card.style.zIndex = '1';
      card.style.left = '40px';
      await until(() => view.style.zIndex === '0' && card.renderingTier === 'lens');
    });

    it("frees the layers' storage while no lens is over the water, and sizes them again for the next lens", async (context) => {
      if (skip) context.skip(skip);
      const layers = (await shoot(water!, (e) => e.pass === 'drawn', () => { card.style.left = '41px'; })).entry.layers!;
      expect(layers.every((c) => c.width > 0 && c.height > 0)).toBe(true);
      await shoot(water!, (e) => e.lenses === 0, () => { card.style.left = '-2000px'; });
      expect(layers.map((c) => c.width * c.height)).toEqual([0, 0]);
      const back = await shoot(water!, (e) => e.pass === 'drawn', () => { card.style.left = '40px'; });
      expect(back.entry.layers).toBe(layers);
      expect(layers.every((c) => c.width > 0 && c.height > 0)).toBe(true);
      await until(() => card.renderingTier === 'lens');
    });

    it('hides the layers when a visibility transition hides the water, and shows them with the next lens', async (context) => {
      if (skip) context.skip(skip);
      const view = (await shoot(water!, (e) => e.pass === 'drawn', () => { card.style.left = '41px'; })).entry.layers![1]!;
      host.style.transition = 'visibility 0.1s';
      host.style.visibility = 'hidden';
      await until(() => view.style.display === 'none' && card.renderingTier !== 'lens');
      host.style.transition = '';
      host.style.visibility = '';
      card.style.left = '40px';
      await until(() => view.style.display === '' && card.renderingTier === 'lens');
    });

    it('shows the water when the pass draws nothing', async (context) => {
      if (skip) context.skip(skip);
      if (backend === 'webgpu') {
        // The WebGPU pass answers 'failed' while its pipelines build
        expect(firstFailed, 'a failed frame at the start').not.toBeNull();
        expect(meanLuma(firstFailed!)).toBeGreaterThan(5);
        expect(differs(opening!, firstFailed!, boxOf(card, opening!), true)).toBe(0);
      }
      const renderer = water!.renderer() as { gl?: WebGL2RenderingContext; device?: GPUDevice };
      const reported: unknown[] = [];
      const report = window.reportError;
      window.reportError = (err: unknown) => { reported.push(err); };
      const undo = renderer.gl
        // The scene bounds draw into a framebuffer of their own, so only the pass's draw onto the canvas breaks
        ? throwOnce(renderer.gl as unknown as Record<string, unknown>, 'drawArrays', () => renderer.gl!.getParameter(renderer.gl!.DRAW_FRAMEBUFFER_BINDING) === null)
        : throwOnce(renderer.device as unknown as Record<string, unknown>, 'createCommandEncoder');
      try {
        const broken = await shoot(water!, (e) => e.pass !== 'skipped' && e.pass !== 'none', () => { card.style.left = '44px'; });
        expect(broken.entry.pass).toBe('threw');
        expect(broken.entry.water).toBe('none');
        expect(differs(plain!, broken, { left: 0, top: 0, right: 0, bottom: 0 }, true)).toBe(0);
      } finally {
        undo();
        window.reportError = report;
      }
      expect(reported).toHaveLength(1);
      await until(() => card.renderingTier === 'tint');
      const after = await shoot(water!, (e) => e.lenses > 0, () => { card.style.left = '40px'; });
      expect(after.entry.pass).toBe('none');
    });

    it('takes the lens back after a backend switch, with one backdrop', async (context) => {
      if (skip) context.skip(skip);
      const old = water!.renderer();
      counting = true;
      await water!.setBackend(backend);
      counting = false;
      expect(water!.renderer()).not.toBe(old);
      expect(handles).toBe(1);
      await until(() => card.renderingTier === 'lens', 8000);
      expect(handles).toBe(1);
    });

    it('draws moving water through the lens every frame, then stops when it freezes', async (context) => {
      if (skip) context.skip(skip);
      const log: Entry[] = [];
      const stop = water!.onRender((e: Entry) => { log.push(e); });
      root.removeAttribute('data-droplet-motion');
      await until(() => log.length >= 20, 40000);
      const moving = log.splice(0);
      expect(moving.every((e) => e.water === 'scene' && e.pass === 'drawn')).toBe(true);
      expect(card.renderingTier).toBe('lens');
      root.setAttribute('data-droplet-motion', 'reduce');
      // The bounds take one last readback and let their envelopes settle, then nothing asks for a frame
      await until(() => water!.bounds?.idle === true, 8000);
      await frames(6);
      log.length = 0;
      await frames(30);
      stop();
      expect(log).toEqual([]);
      expect(card.renderingTier).toBe('lens');
    }, 60000);

    it('draws nothing on a hidden tab, and the card leaves the lens', async (context) => {
      if (skip) context.skip(skip);
      const log: Entry[] = [];
      const stop = water!.onRender((e: Entry) => { log.push(e); });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      try {
        document.dispatchEvent(new Event('visibilitychange'));
        await until(() => card.renderingTier !== 'lens');
        card.style.left = '50px';
        await frames(10);
        expect(log.length).toBeGreaterThan(0);
        expect(log.every((e) => e.water === 'none' && e.pass === 'none')).toBe(true);
      } finally {
        delete (document as Partial<Document> & { visibilityState?: string }).visibilityState;
        stop();
        card.style.left = '40px';
      }
      document.dispatchEvent(new Event('visibilitychange'));
      await until(() => card.renderingTier === 'lens');
    });
  });
}

describe('WebGL2 copies over budget', () => {
  it('moves the lenses onto the water canvas after a span of slow copies, keeps pinned glass tint there, and gives the rest way to tint on a wheel that will scroll the page', async (context) => {
    if (!hasWebGL2) context.skip('no WebGL2 in this browser');
    const glass = (position: string, left: number): DropletElement => {
      const el = document.createElement('droplet-card') as DropletElement;
      el.setAttribute('material', 'glass');
      el.setAttribute('idle', 'none');
      el.style.cssText = `position: ${position}; left: ${left}px; top: 60px; width: 200px; height: 110px; z-index: 1;`;
      el.textContent = 'Glass';
      return el;
    };
    const card = glass('absolute', 40);
    const pinned = glass('fixed', 300);
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; inset: 0;';
    document.body.append(card, pinned, host);
    const pinnedLast = { change: null as { tier: unknown; reason: unknown } | null };
    pinned.addEventListener(RENDERING_CHANGE_EVENT, (e) => { pinnedLast.change = (e as CustomEvent<{ tier: unknown; reason: unknown }>).detail; });
    const mount = (copyBudget: number | null): Promise<Mounted> => mountWater(host, { backend: 'webgl2', lights: false, copyBudget });
    // Over the copies' real cost, which reached 83 ms a frame in WebKit on a loaded machine
    let water = await mount(90);
    // ms the first copy of each frame spins for
    let spin = 0;
    const seen = { last: null as Entry | null, slowAt: NaN, spun: false, wrapped: false, inFrame: false, drawnAt: NaN, gap: Infinity };
    const stop = water.onRender((e: Entry) => {
      seen.last = e;
      seen.inFrame = false;
      if (seen.spun && Number.isNaN(seen.slowAt)) seen.slowAt = e.now;
      if (e.pass === 'drawn') {
        if (seen.drawnAt >= seen.slowAt) seen.gap = Math.min(seen.gap, e.now - seen.drawnAt);
        seen.drawnAt = e.now;
      }
      if (!e.layers || seen.wrapped) return;
      seen.wrapped = true;
      for (const layer of e.layers) {
        const context = layer.getContext('2d')!;
        const draw = context.drawImage;
        context.drawImage = function (this: CanvasRenderingContext2D, ...args: Parameters<CanvasRenderingContext2D['drawImage']>) {
          const end = seen.inFrame ? 0 : performance.now() + spin;
          seen.inFrame = true;
          seen.spun ||= spin > 0;
          while (performance.now() < end);
          return draw.apply(this, args);
        } as CanvasRenderingContext2D['drawImage'];
      }
    });
    // The water is frozen, so only a moving card makes the pass draw and copy
    const nudge = (): void => { card.style.left = card.style.left === '40px' ? '41px' : '40px'; };
    const move = async (ms: number): Promise<void> => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        nudge();
        await frames(1);
      }
    };
    const tall = document.createElement('div');
    const box = document.createElement('div');
    const inner = document.createElement('div');
    try {
      // The forced 100 ms copies would make the guard step, and a step in the drop's flush would name the change 'guard'
      setGlassGuard(false);
      await until(() => { nudge(); return seen.wrapped && seen.last?.pass === 'drawn'; }, 8000);
      await until(() => pinned.renderingTier === 'lens');
      spin = 100;
      await move(300);
      spin = 0;
      await move(COPY_SPAN + 200);
      expect(seen.last!.layers, 'layers after a burst of slow copies').not.toBeNull();
      // Frames slower than COPY_GAP, as on software WebGL2, still drop
      spin = 300;
      seen.spun = false;
      seen.slowAt = NaN;
      seen.gap = Infinity;
      await until(() => { nudge(); return seen.last?.pass === 'drawn' && seen.last.layers === null; }, 10000);
      spin = 0;
      expect(seen.last!.now - seen.slowAt).toBeGreaterThanOrEqual(COPY_SPAN);
      expect(seen.gap).toBeGreaterThan(COPY_GAP);
      expect(root.querySelectorAll(':scope > canvas, :scope > div > canvas')).toHaveLength(0);
      const plain = await shoot(water, (e) => e.lenses > 0, () => water.setLens(false));
      const lensed = await shoot(water, (e) => e.pass === 'drawn', () => water.setLens(true));
      expect(differs(plain, lensed, boxOf(card, plain))).toBeGreaterThan(100);
      await until(() => pinned.renderingTier === 'tint' && pinnedLast.change?.tier === 'tint');
      expect(pinnedLast.change).toMatchObject({ tier: 'tint', reason: 'backdrop' });
      expect(card.renderingTier).toBe('lens');

      // A wrong yield holds tint for SCROLL_SETTLE, so its tier change lands inside twice that at any frame rate
      const keepsLens = async (target: EventTarget, init: WheelEventInit): Promise<void> => {
        await until(() => card.renderingTier === 'lens');
        const tiers: unknown[] = [];
        const log = (e: Event): void => { const { tier } = (e as CustomEvent<{ tier: unknown }>).detail; if (tier !== 'lens') tiers.push(tier); };
        card.addEventListener(RENDERING_CHANGE_EVENT, log);
        target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true, ...init }));
        await new Promise((resolve) => setTimeout(resolve, 2 * SCROLL_SETTLE));
        await frames(2);
        card.removeEventListener(RENDERING_CHANGE_EVENT, log);
        expect(tiers, JSON.stringify(init)).toEqual([]);
      };
      const yields = async (target: EventTarget, init: WheelEventInit): Promise<void> => {
        await until(() => card.renderingTier === 'lens');
        target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true, ...init }));
        await until(() => card.renderingTier === 'tint');
        await until(() => card.renderingTier === 'lens', 3000);
      };
      tall.style.height = '300vh';
      box.style.cssText = 'position: fixed; right: 0; top: 0; width: 120px; height: 80px; overflow: auto;';
      inner.style.height = '400px';
      box.append(inner);
      document.body.append(tall, box);
      scrollTo(0, 0);
      await keepsLens(window, { deltaY: -60 });
      await keepsLens(window, { deltaY: 60, ctrlKey: true });
      await keepsLens(inner, { deltaY: 60 });
      box.scrollTop = box.scrollHeight;
      box.style.overscrollBehavior = 'contain';
      await keepsLens(inner, { deltaY: 60 });
      box.style.overscrollBehavior = '';
      await yields(inner, { deltaY: 60 });

      // The body's direction sets the viewport's, which runs scrollX from 0 at the right edge down to −extent
      document.body.dir = 'rtl';
      tall.style.width = '300vw';
      scrollTo(-100, 0);
      expect(scrollX).toBeLessThan(0);
      scrollTo(0, 0);
      await keepsLens(window, { deltaX: 60 });
      await yields(window, { deltaX: -60 });
      expect(pinned.renderingTier).toBe('tint');

      // The document keeps the measured cost, so a later mount weighs it against its budget
      stop();
      water.destroy();
      water = await mount(null);
      expect((await shoot(water, (e) => e.pass === 'drawn', nudge)).entry.layers).toBeNull();
      water.destroy();
      water = await mount(1000);
      expect((await shoot(water, (e) => e.pass === 'drawn', nudge)).entry.layers).not.toBeNull();
      await until(() => pinned.renderingTier === 'lens');
    } finally {
      stop();
      document.body.removeAttribute('dir');
      scrollTo(0, 0);
      tall.remove();
      box.remove();
      water.destroy();
      host.remove();
      card.remove();
      pinned.remove();
      setGlassGuard(true);
    }
  });
});

describe('water light feed', () => {
  const backend = hasWebGL2 ? 'webgl2' : 'webgpu';
  const ours = (scope?: Element): boolean => {
    const lights = getLights(scope);
    return lights.length === 2 && lights.some((l) => l.id === 'water-sun');
  };

  it('feeds the water\'s light and clears it on destroy', async (context) => {
    if (!hasWebGL2 && !hasAdapter) context.skip('no WebGL2 or WebGPU adapter in this browser');
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; inset: 0;';
    document.body.append(host);
    const water = await mountWater(host, { backend });
    try {
      expect(ours()).toBe(true);
      water.setSun({ angle: 290 });
      const want = (): number => lightsOf(water.getLight())[1]!.angle;
      await until(() => getLights().find((l) => l.id === 'water-sun')?.angle === want());
      expect(getLights().find((l) => l.id === 'water-sun')!.angle).not.toBe(346);

      let changes = 0;
      const angles: number[] = [];
      const count = (): void => { changes++; };
      const stop = water.onFrame((light: { angle: number }) => { angles.push(light.angle); });
      await frames(5);
      document.addEventListener(LIGHT_CHANGE_EVENT, count);
      root.removeAttribute('data-droplet-motion');
      await frames(30);
      root.setAttribute('data-droplet-motion', 'reduce');
      document.removeEventListener(LIGHT_CHANGE_EVENT, count);
      stop();
      expect(new Set(angles).size).toBeGreaterThan(1);
      expect(Math.max(...angles) - Math.min(...angles)).toBeLessThan(LIGHT_STEP.angle);
      expect(changes).toBe(0);
    } finally {
      water.destroy();
      host.remove();
    }
    await until(() => getLights().length === 0, 3000);
  });

  it('sets no lights with lights: false, and destroy leaves lights the page set', async (context) => {
    if (!hasWebGL2 && !hasAdapter) context.skip('no WebGL2 or WebGPU adapter in this browser');
    const scope = document.createElement('div');
    scope.style.cssText = 'position: fixed; inset: 0;';
    document.body.append(scope);
    const quiet = await mountWater(scope, { backend, scope, lights: false });
    await frames(5);
    expect(getLights(scope)).toHaveLength(0);
    quiet.destroy();

    const fed = await mountWater(scope, { backend, scope });
    expect(ours(scope)).toBe(true);
    setLights([{ kind: 'ambient', id: 'page', intensity: 1 }], { scope, flashSafety: false });
    fed.destroy();
    await frames(5);
    expect(getLights(scope).map((l) => l.id)).toEqual(['page']);
    setLights(null, { scope, flashSafety: false });
    scope.remove();
  });
});
