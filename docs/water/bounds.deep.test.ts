import { afterEach, describe, expect, it } from 'vitest';
import { createSceneBounds, lensReach, poolPlan } from './bounds.js';

type RGB = [number, number, number];
interface Report { key: unknown; dark: RGB; bright: RGB; now: number }
interface Spot { x: number; y: number; c: RGB }

// Two pool passes at this size: 16 texels a cell, 64 × 48 cells
const W = 1024;
const H = 768;
// Mirror bounds.js
const HOLD = 2000;
const RELEASE = 64 / 255;
const HEADROOM = 16 / 255;
const SLACK = 32 / 255;

const raf = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

// ms; a time limit, not a frame count: in Firefox, another file's WebGL work in a parallel iframe delays readbacks by seconds
const READBACK_WAIT = 5000;

/* Advances the rig a frame at a time until `done()` or READBACK_WAIT passes */
async function settle (r: Rig, done: () => boolean): Promise<void> {
  for (const end = performance.now() + READBACK_WAIT; !done() && performance.now() < end;) {
    await raf();
    r.frame.now += 16;
    r.update(false);
  }
}
const byte = (c: RGB): number[] => c.map((v) => Math.round(v * 255));

// Top row first, RGBA or BGRA bytes
function image (fill: RGB, spots: Spot[], bgra: boolean): Uint8Array {
  const data = new Uint8Array(W * H * 4);
  const put = (i: number, c: RGB): void => {
    const [r, g, b] = byte(c);
    data[i] = bgra ? b! : r!;
    data[i + 1] = g!;
    data[i + 2] = bgra ? r! : b!;
    data[i + 3] = 255;
  };
  for (let i = 0; i < data.length; i += 4) put(i, fill);
  for (const s of spots) put((s.y * W + s.x) * 4, s.c);
  return data;
}

// A plain outline at a CSS px box on a canvas at the origin, one CSS px per scene texel
function outline (left: number, top: number, width: number, height: number) {
  return {
    rect: { left, top, width, height },
    frameW: width,
    frameH: height,
    minX: -width / 2,
    maxX: width / 2,
    minY: -height / 2,
    maxY: height / 2,
    depth: 0,
    look: { glass: { strength: 0, blur: 0, ior: 1, dispersion: 0 } },
    toFrame (x: number, y: number, out: { x: number; y: number }) {
      out.x = width / 2 + x;
      out.y = height / 2 + y;
      return out;
    },
  };
}

interface Rig {
  bounds: ReturnType<typeof createSceneBounds>;
  frame: { lenses: { outline: ReturnType<typeof outline>; clip: null; group: number }[]; rect: { left: number; top: number; width: number; height: number }; now: number };
  reports: Report[];
  texture: unknown;
  width: number;
  height: number;
  upload (data: Uint8Array): void;
  resize (): void;
  update (drew: boolean): void;
  last (key: unknown): Report | undefined;
  done (): void;
}

async function gpuDevice (): Promise<GPUDevice | null> {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  return adapter ? adapter.requestDevice() : null;
}

async function rig (backend: 'webgl2' | 'webgpu'): Promise<Rig | null> {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 4;
  document.body.append(canvas);
  const reports: Report[] = [];
  const frame: Rig['frame'] = { lenses: [], rect: { left: 0, top: 0, width: W, height: H }, now: 1000 };
  const handle = {
    canvas,
    request () {},
    reportBehind (key: unknown, dark: RGB, bright: RGB) {
      reports.push({ key, dark: [...dark] as RGB, bright: [...bright] as RGB, now: frame.now });
    },
  };
  let upload: (data: Uint8Array) => void;
  let make: () => unknown;
  let bounds: Rig['bounds'];
  let free: () => void;

  if (backend === 'webgl2') {
    const gl = canvas.getContext('webgl2');
    if (!gl) return null;
    make = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return t;
    };
    // GL rows run bottom to top, so the image's top row goes last
    upload = (data) => {
      const flipped = new Uint8Array(data.length);
      for (let y = 0; y < H; y++) flipped.set(data.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4);
      gl.bindTexture(gl.TEXTURE_2D, r.texture as WebGLTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, flipped);
    };
    bounds = createSceneBounds({ handle, gl });
    free = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  } else {
    const device = await gpuDevice();
    if (!device) return null;
    make = () => device.createTexture({ size: [W, H], format: 'bgra8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    upload = (data) => device.queue.writeTexture({ texture: r.texture as GPUTexture }, data, { bytesPerRow: W * 4 }, [W, H]);
    bounds = createSceneBounds({ handle, device });
    free = () => device.destroy();
  }

  const r: Rig = {
    bounds,
    frame,
    reports,
    texture: make(),
    width: W,
    height: H,
    upload,
    resize () {
      r.texture = make();
      r.height = H - 16;
    },
    update (drew) {
      bounds.update(frame, r.texture, r.width, r.height, drew);
    },
    last: (key) => reports.filter((e) => e.key === key).at(-1),
    done () {
      bounds.dispose();
      free();
      canvas.remove();
    },
  };
  return r;
}

// Draws `data` as a new scene, waits for its readback, then runs one more update
async function show (r: Rig, data: Uint8Array): Promise<void> {
  r.upload(data);
  const before = r.bounds.stats.landed;
  r.frame.now += 200;
  r.update(true);
  await settle(r, () => r.bounds.stats.landed !== before);
  expect(r.bounds.stats.landed, 'a readback lands').toBeGreaterThan(before);
  r.frame.now += 16;
  r.update(false);
}

const near = (a: number[], b: number[]): void => {
  for (let i = 0; i < 3; i++) expect(Math.abs(a[i]! - b[i]!), `channel ${i} of ${a} against ${b}`).toBeLessThanOrEqual(0.5 / 255);
};

describe('pool plan and reach', () => {
  it('keeps the grid within 4096 cells and folds in two passes at a large size', () => {
    for (const [w, h] of [[2560, 1440], [3840, 2160], [1024, 768], [300, 200], [7680, 4320]]) {
      const plan = poolPlan(w!, h!);
      expect(plan.cols * plan.rows).toBeLessThanOrEqual(4096);
      expect(plan.folds.reduce((a, b) => a * b, 1)).toBe(plan.cell);
      expect(Math.max(...plan.folds)).toBeLessThanOrEqual(16);
    }
    expect(poolPlan(2560, 1440)).toMatchObject({ cell: 32, folds: [8, 4], cols: 80, rows: 45 });
  });

  it('reaches past the lens shaders\' farthest refraction for the presets', () => {
    // Snell at the steepest bezel normal the shaders allow (slope 10, halved): the sample offset is strength × tan(bend)
    const glass = { strength: 80, blur: 5, ior: 1.5, dispersion: 0.05 };
    const n = Math.atan(5);
    const bend = n - Math.asin(Math.sin(n) / 1.55);
    expect(lensReach(glass)).toBeGreaterThanOrEqual(80 * Math.tan(bend) + 5 + 2 + 1);
    expect(lensReach(glass, 1, true) - lensReach(glass)).toBe(24);
  });
});

for (const backend of ['webgl2', 'webgpu'] as const) {
  // Room for several slow readbacks under a parallel run, each up to READBACK_WAIT
  describe(`scene bounds on ${backend}`, { timeout: 30000 }, () => {
    let r: Rig | null = null;
    const bgra = backend === 'webgpu';
    const open = async (context: { skip (note: string): void }): Promise<Rig> => {
      r = await rig(backend);
      if (!r) context.skip(backend === 'webgl2' ? 'no WebGL2 in this browser' : 'no WebGPU adapter in this browser');
      return r!;
    };

    afterEach(() => {
      r?.done();
      r = null;
    });

    it('reports one bright texel in a dark field, and one dark texel in a bright field', async (context) => {
      const rg = await open(context);
      // Off every cell center: cells are 16 texels, so x 161 and y 126 sit near a corner
      await show(rg, image([0.04, 0.08, 0.12], [{ x: 161, y: 126, c: [0.98, 0.94, 0.9] }], bgra));
      near(rg.last(null)!.bright, [0.98, 0.94, 0.9]);
      near(rg.last(null)!.dark, [0.04, 0.08, 0.12]);
      rg.done();
      const fresh = await open(context);
      await show(fresh, image([0.78, 0.82, 0.86], [{ x: 1023, y: 767, c: [0.01, 0.02, 0.03] }], bgra));
      near(fresh.last(null)!.dark, [0.01, 0.02, 0.03]);
    });

    it('keeps a spot outside a lens\'s sample rect out of its bounds, and in the whole canvas\'s', async (context) => {
      const rg = await open(context);
      const lens = outline(40, 40, 200, 100);
      rg.frame.lenses.push({ outline: lens, clip: null, group: 0 });
      await show(rg, image([0.1, 0.1, 0.1], [{ x: 600, y: 500, c: [1, 1, 1] }], bgra));
      near(rg.last(lens)!.bright, [0.1, 0.1, 0.1]);
      near(rg.last(null)!.bright, [1, 1, 1]);
    });

    it('puts a spot in the top third under a top lens and not a bottom one (row order)', async (context) => {
      const rg = await open(context);
      const top = outline(100, 60, 300, 120);
      const bottom = outline(100, 580, 300, 120);
      rg.frame.lenses.push({ outline: top, clip: null, group: 0 }, { outline: bottom, clip: null, group: 0 });
      await show(rg, image([0.2, 0.2, 0.2], [{ x: 250, y: 120, c: [0.9, 0.6, 0.3] }], bgra));
      near(rg.last(top)!.bright, [0.9, 0.6, 0.3]);
      near(rg.last(bottom)!.bright, [0.2, 0.2, 0.2]);
    });

    it('reports a blue-only spot as blue (channel order)', async (context) => {
      const rg = await open(context);
      await show(rg, image([0, 0, 0], [{ x: 500, y: 300, c: [0, 0, 1] }], bgra));
      near(rg.last(null)!.bright, [0, 0, 1]);
    });

    it('gives a lens moved into a bright region the bright bounds with no new readback', async (context) => {
      const rg = await open(context);
      const lens = outline(40, 40, 120, 80);
      rg.frame.lenses.push({ outline: lens, clip: null, group: 0 });
      const spots: Spot[] = [];
      for (let y = 500; y < 700; y += 7) for (let x = 700; x < 1000; x += 9) spots.push({ x, y, c: [0.95, 0.9, 0.85] });
      await show(rg, image([0.05, 0.05, 0.05], spots, bgra));
      near(rg.last(lens)!.bright, [0.05, 0.05, 0.05]);
      const started = rg.bounds.stats.started;
      lens.rect.left = 780;
      lens.rect.top = 560;
      for (let i = 0; i < 5; i++) {
        rg.frame.now += 16;
        rg.update(false);
        await raf();
      }
      near(rg.last(lens)!.bright, [0.95, 0.9, 0.85].map((c) => Math.min(1, c + HEADROOM)));
      expect(rg.bounds.stats.started).toBe(started);
    });

    it('drops a readback that lands after dispose or a resize, with no report and no throw', async (context) => {
      const rg = await open(context);
      await show(rg, image([0.3, 0.3, 0.3], [], bgra));
      const started = rg.bounds.stats.started;
      const dropped = rg.bounds.stats.dropped;
      rg.upload(image([0.3, 0.3, 0.3], [{ x: 10, y: 10, c: [1, 0, 0] }], bgra));
      rg.frame.now += 200;
      rg.update(true);
      expect(rg.bounds.stats.started).toBe(started + 1);
      rg.resize();
      const count = rg.reports.length;
      rg.frame.now += 16;
      rg.update(false);
      await settle(rg, () => rg.bounds.stats.dropped !== dropped);
      expect(rg.bounds.stats.dropped).toBe(dropped + 1);
      expect(rg.reports.filter((e, i) => i >= count && e.bright[0] > 0.5)).toEqual([]);
      for (let i = 0; i < 30 && rg.bounds.stats.started < started + 2; i++) {
        rg.frame.now += 16;
        rg.update(false);
      }
      // Started on the new target, then disposed before it lands
      const after = rg.reports.length;
      expect(rg.bounds.stats.started).toBe(started + 2);
      rg.bounds.dispose();
      for (let i = 0; i < 10; i++) {
        await raf();
        rg.frame.now += 16;
        rg.update(false);
      }
      expect(rg.reports.length).toBe(after);
      expect(rg.bounds.stats.dropped).toBe(dropped + 2);
    });

    it('widens a bound in the next call and narrows it no sooner than the release allows', async (context) => {
      const rg = await open(context);
      await show(rg, image([0.1, 0.1, 0.1], [], bgra));
      await show(rg, image([0.1, 0.1, 0.1], [{ x: 400, y: 300, c: [0.9, 0.9, 0.9] }], bgra));
      const widened = rg.last(null)!;
      near(widened.bright, Array(3).fill(0.9 + HEADROOM));
      await show(rg, image([0.1, 0.1, 0.1], [], bgra));
      const from = rg.reports.length;
      for (let i = 0; i < 800 && !rg.bounds.idle; i++) {
        rg.frame.now += 16;
        rg.update(false);
      }
      const narrowing = rg.reports.slice(from).filter((e) => e.key === null);
      expect(narrowing.length).toBeGreaterThan(1);
      expect(narrowing[0]!.now - widened.now).toBeGreaterThanOrEqual(HOLD);
      let prev = widened;
      for (const step of narrowing) {
        expect(prev.bright[0] - step.bright[0]).toBeLessThanOrEqual(RELEASE + 1e-9);
        if (prev !== widened) expect(step.now - prev.now).toBeGreaterThanOrEqual(HOLD);
        prev = step;
      }
      expect(prev.bright[0]).toBeGreaterThanOrEqual(0.1 + HEADROOM - 1e-9);
      expect(prev.bright[0]).toBeLessThanOrEqual(0.1 + SLACK);
      expect(rg.bounds.idle).toBe(true);
    });
  });
}
