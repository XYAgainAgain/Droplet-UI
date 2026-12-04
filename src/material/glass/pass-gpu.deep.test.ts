import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import { LENS_FIXTURES, W, H, difference, glContext, glRenderer, lensFrame, pinLenses, sceneBytes } from '../../testing/glass-lens.js';
import type { Lens, LensRenderer, Lit, Pin, RenderOptions, Scene } from '../../testing/glass-lens.js';
import { BUFFER, TEXTURE, createGlassPassGPU } from './pass-gpu.js';
import type { GlassPassGPU, GlassPassGPUInput } from './pass-gpu.js';
import type { GlassPassResult } from './pass-gl.js';
import type { BackdropClip, BackdropLens } from './registry.js';
import { TEXT_HELP } from './shader/glsl.js';

let device: GPUDevice | null = null;
let reason = '';

beforeAll(async () => {
  const adapter = await navigator.gpu?.requestAdapter();

  reason = !navigator.gpu ? 'no navigator.gpu' : adapter ? '' : 'no WebGPU adapter';
  device = adapter ? await adapter.requestDevice() : null;
});

afterAll(() => device?.destroy());

// Chromium runs with an adapter, so a missing one there is a failure and never a skip
function withGpu (run: (device: GPUDevice) => Promise<void>): (ctx: { skip: (note?: string) => void }) => Promise<void> {
  return async (ctx) => {
    if (!device) {
      if (server.browser === 'chromium') throw new Error(`WebGPU is missing in Chromium: ${reason}`);
      console.warn(`skipped: ${reason} in this headless engine`);
      ctx.skip(reason);
      return;
    }

    await run(device);
  };
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/* Draws until the pass has no check left that would change the picture, each draw inside a validation scope */
async function drawSettled (gpu: GPUDevice, pass: GlassPassGPU, input: GlassPassGPUInput, asked: () => number): Promise<GlassPassResult> {
  let result: GlassPassResult = 'failed';

  for (let tries = 0; tries < 20; tries++) {
    const seen = asked();

    gpu.pushErrorScope('validation');
    result = pass.draw(input);

    const error = await gpu.popErrorScope();

    expect(error?.message ?? null).toBeNull();
    await gpu.queue.onSubmittedWorkDone();
    await frame();

    if (result !== 'failed' && asked() === seen) return result;

    for (let end = performance.now() + 2000; asked() === seen && performance.now() < end;) await frame();
  }

  return result;
}

// The canvas format on most platforms; a pass into it refracts a deeper lens through a pair of its format
let targetFormat: GPUTextureFormat = 'rgba8unorm';

/* `pin` pins one lens and orders the frame as the registry does; with `layered`, the page and view layers are composited over the scene on the CPU,
   the page layer `over` rows taller at each end, `pageOut` takes the whole page layer, and `clip` cuts the first lens as a clipping ancestor would */
async function gpuRender (gpu: GPUDevice, scene: Scene, lenses: Lens[], light: Lit | null = null, options: RenderOptions = {}, layered = false, pin: Pin = 'none', over = 0, pageOut?: (page: Uint8Array) => void, clip?: BackdropClip): Promise<Uint8Array> {
  const source = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
  const targets = Array.from({ length: layered ? 2 : 1 }, (_, k) => gpu.createTexture({ size: [W, H + (k === 0 && layered ? 2 * over : 0)], format: targetFormat, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC }));
  // copyTextureToBuffer needs rows a multiple of 256 bytes
  const row = Math.ceil((W * 4) / 256) * 256;
  const readback = gpu.createBuffer({ size: row * (H + 2 * over), usage: BUFFER.COPY_DST | BUFFER.MAP_READ });
  let asked = 0;
  const pass = createGlassPassGPU(gpu, { format: targetFormat, request: () => { asked += 1; } });
  const { frame: lensesFrame, done } = lensFrame(lenses, light, options);
  const swap = targetFormat === 'bgra8unorm';
  const read = async (texture: GPUTexture): Promise<Uint8Array> => {
    const encoder = gpu.createCommandEncoder();
    const h = texture.height;

    encoder.copyTextureToBuffer({ texture }, { buffer: readback, bytesPerRow: row }, [W, h]);
    gpu.queue.submit([encoder.finish()]);
    await readback.mapAsync(0x1); // GPUMapMode.READ

    const bytes = new Uint8Array(readback.getMappedRange());
    const css = new Uint8Array(W * h * 4);

    for (let y = 0; y < h; y++) css.set(bytes.subarray(y * row, y * row + W * 4), y * W * 4);
    readback.unmap();
    if (swap) for (let p = 0; p < css.length; p += 4) [css[p], css[p + 2]] = [css[p + 2]!, css[p]!];

    return css;
  };

  try {
    const bytes = sceneBytes(scene, false);

    gpu.queue.writeTexture({ texture: source }, bytes, { bytesPerRow: W * 4 }, [W, H]);

    if (clip) (lensesFrame.lenses[0] as BackdropLens).clip = clip;
    pinLenses(lensesFrame, pin);

    if (!layered) {
      expect(await drawSettled(gpu, pass, { frame: lensesFrame, scene: source, target: targets[0] }, () => asked)).toBe('drawn');
      return await read(targets[0]!);
    }

    expect(await drawSettled(gpu, pass, { frame: lensesFrame, scene: source, layers: { page: targets[0]!, view: targets[1]!, overscan: over } }, () => asked)).toBe('drawn');

    const out = bytes.slice();
    const page = await read(targets[0]!);

    pageOut?.(page);

    for (const [layer, skip] of [[page, over], [await read(targets[1]!), 0]] as const) {
      for (let p = 0; p < W * H; p++) {
        const q = p + skip * W;
        const keep = 1 - layer[q * 4 + 3]! / 255;

        for (let c = 0; c < 3; c++) out[p * 4 + c] = Math.round(layer[q * 4 + c]! + keep * out[p * 4 + c]!);
      }
    }

    return out;
  } finally {
    pass.dispose();
    done();
    readback.destroy();
    for (const t of targets) t.destroy();
    source.destroy();
  }
}

const gpuRenderer = (gpu: GPUDevice): LensRenderer => ({
  api: 'webgpu',
  render: (scene, lenses, light = null, options = {}) => gpuRender(gpu, scene, lenses, light, options),
});

describe('the WebGPU lens', () => {
  for (const fixture of LENS_FIXTURES) test.skipIf(!!fixture.help && !TEXT_HELP)(fixture.name, withGpu((gpu) => fixture.run(gpuRenderer(gpu))));

  test('answers still for an unchanged frame, and lost once the device is gone', withGpu(async () => {
    const own = await (await navigator.gpu.requestAdapter())!.requestDevice();
    const scene = own.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING });
    const target = own.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.RENDER_ATTACHMENT });
    let asked = 0;
    const pass = createGlassPassGPU(own, { format: 'rgba8unorm', request: () => { asked += 1; } });
    const { frame: lensesFrame, done } = lensFrame([{ cx: 120, cy: 80, halfW: 60, halfH: 40, radius: 8 }], null, {});
    const input: GlassPassGPUInput = { frame: lensesFrame, scene, target, sceneChanged: false };

    try {
      expect(await drawSettled(own, pass, input, () => asked)).toBe('drawn');
      (lensesFrame as { dirty: boolean }).dirty = false;
      expect(pass.draw(input)).toBe('still');
      expect(pass.draw({ ...input, sceneChanged: true })).toBe('drawn');
      own.destroy();
      await own.lost;
      expect(pass.draw({ ...input, sceneChanged: true })).toBe('lost');
    } finally {
      pass.dispose();
      done();
    }
  }));

  test('is not ready for a format until its stages build, then asks for a draw', withGpu(async (gpu) => {
    let asked = 0;
    const pass = createGlassPassGPU(gpu, { request: () => { asked += 1; } });

    try {
      expect(pass.ready('rgba8unorm', true)).toBe(false);
      for (let end = performance.now() + 10000; !pass.ready('rgba8unorm', true) && performance.now() < end;) await frame();
      expect(pass.ready('rgba8unorm', true)).toBe(true);
      expect(asked).toBeGreaterThan(0);
      expect(pass.ready('rgba8unorm'), 'the composite builds only when a draw without layers asks').toBe(false);
    } finally {
      pass.dispose();
    }
  }));

  // A big lens with a deeper one inside it, so the deeper lens refracts the work pair
  const nested: Lens[] = [{ cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16 }, { cx: 150, cy: 90, halfW: 30, halfH: 20, radius: 8, depth: 1 }];
  const ramp: Scene = (x, y) => [Math.round((x / W) * 255), 90, Math.round((y / H) * 255)];

  test('draws nested lenses into a new target format only once a pair of that format is ready', withGpu(async (gpu) => {
    const source = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
    const targets = (['rgba8unorm', 'bgra8unorm'] as const).map((format) => gpu.createTexture({ size: [W, H], format, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC }));
    const row = Math.ceil((W * 4) / 256) * 256;
    const readback = gpu.createBuffer({ size: row * H, usage: BUFFER.COPY_DST | BUFFER.MAP_READ });
    let asked = 0;
    const pass = createGlassPassGPU(gpu, { format: 'rgba8unorm', request: () => { asked += 1; } });
    const { frame: lensesFrame, done } = lensFrame(nested, null, {});

    try {
      gpu.queue.writeTexture({ texture: source }, sceneBytes(ramp, false), { bytesPerRow: W * 4 }, [W, H]);
      pinLenses(lensesFrame, 'none');
      for (const target of targets) expect(await drawSettled(gpu, pass, { frame: lensesFrame, scene: source, target }, () => asked)).toBe('drawn');

      const encoder = gpu.createCommandEncoder();

      encoder.copyTextureToBuffer({ texture: targets[1]! }, { buffer: readback, bytesPerRow: row }, [W, H]);
      gpu.queue.submit([encoder.finish()]);
      await readback.mapAsync(0x1);

      const bytes = new Uint8Array(readback.getMappedRange());
      const css = new Uint8Array(W * H * 4);

      for (let y = 0; y < H; y++) css.set(bytes.subarray(y * row, y * row + W * 4), y * W * 4);
      readback.unmap();
      for (let p = 0; p < css.length; p += 4) [css[p], css[p + 2]] = [css[p + 2]!, css[p]!];
      targetFormat = 'bgra8unorm';
      expect(difference(css, await gpuRender(gpu, ramp, nested))).toEqual({ mean: 0, p999: 0 });
    } finally {
      targetFormat = 'rgba8unorm';
      pass.dispose();
      done();
      readback.destroy();
      for (const t of [...targets, source]) t.destroy();
    }
  }));

  test('counts the stage a deeper lens needs as ready for a target that does not share its format', withGpu(async (gpu) => {
    const source = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING });
    const layers = [0, 1].map(() => gpu.createTexture({ size: [W, H], format: 'rgba16float', usage: TEXTURE.RENDER_ATTACHMENT }));
    let asked = 0;
    const pass = createGlassPassGPU(gpu, { format: 'rgba16float', request: () => { asked += 1; } });
    const one = lensFrame(nested.slice(0, 1), null, {});
    const two = lensFrame(nested, null, {});
    const input = (f: typeof one): GlassPassGPUInput => ({ frame: f.frame, scene: source, layers: { page: layers[0]!, view: layers[1]! } });

    try {
      for (let end = performance.now() + 10000; !pass.ready('rgba16float', true) && performance.now() < end;) await frame();
      expect(await drawSettled(gpu, pass, input(one), () => asked)).toBe('drawn');
      pinLenses(two.frame, 'none');
      expect(pass.ready('rgba16float', true)).toBe(true);
      expect(pass.draw(input(two))).toBe('drawn');
    } finally {
      pass.dispose();
      one.done();
      two.done();
      for (const t of [...layers, source]) t.destroy();
    }
  }));

  test('takes a canvas stage that fails to build as a failure: a request, one throw, then failed', withGpu(async (gpu) => {
    const source = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING });
    // Without float32-blendable, a blended rgba32float stage is refused
    const layers = [0, 1].map(() => gpu.createTexture({ size: [W, H], format: 'rgba32float', usage: TEXTURE.RENDER_ATTACHMENT }));
    let failedAsks = 0;
    const pass: GlassPassGPU = createGlassPassGPU(gpu, { request: () => { if (pass.ready('rgba32float', true)) failedAsks += 1; } });
    const { frame: lensesFrame, done } = lensFrame(nested.slice(0, 1), null, {});
    const input: GlassPassGPUInput = { frame: lensesFrame, scene: source, layers: { page: layers[0]!, view: layers[1]! } };

    try {
      expect(gpu.features.has('float32-blendable')).toBe(false);
      for (let end = performance.now() + 10000; !pass.ready('rgba32float', true) && performance.now() < end;) await frame();
      expect(failedAsks, 'a request once the failure is known').toBeGreaterThan(0);
      expect(() => pass.draw(input)).toThrow(/glass lens shader/);
      expect(pass.draw(input)).toBe('failed');
    } finally {
      pass.dispose();
      done();
      for (const t of [...layers, source]) t.destroy();
    }
  }));
});

describe('the WebGPU lens into bgra8unorm', () => {
  afterAll(() => { targetFormat = 'rgba8unorm'; });

  for (const fixture of LENS_FIXTURES) {
    test.skipIf(!!fixture.help && !TEXT_HELP)(fixture.name, withGpu(async (gpu) => {
      const results: Array<{ mean: number; p999: number }> = [];
      const both: LensRenderer = {
        api: 'webgpu',
        render: async (scene, lenses, light, options) => {
          targetFormat = 'rgba8unorm';
          const reference = await gpuRender(gpu, scene, lenses, light, options);
          const layered = await gpuRender(gpu, scene, lenses, light, options, true, 'first', 24);

          targetFormat = 'bgra8unorm';
          results.push(difference(await gpuRender(gpu, scene, lenses, light, options), reference));
          results.push(difference(await gpuRender(gpu, scene, lenses, light, options, true, 'first', 24), layered));
          targetFormat = 'rgba8unorm';
          return reference;
        },
      };

      await fixture.run(both);
      expect(results.length).toBeGreaterThan(0);
      for (const r of results) expect(r).toEqual({ mean: 0, p999: 0 });
    }));
  }
});

// The page and view layers over the water must show what one composited target shows
describe('the WebGPU lens drawn into layers', () => {
  const picked = ['draws a deeper lens over the one beneath it', 'joins two group members across a gap in a neck with no hole, and leaves an unmarked pair apart', 'draws the glare and Fresnel only while a host hands them over, under the host opacity'];

  // Pinning the first lens puts a shallow pinned lens over a deeper unpinned one it overlaps
  for (const fixture of LENS_FIXTURES.filter((f) => picked.includes(f.name))) {
    test(fixture.name, withGpu(async (gpu) => {
      const results: Array<{ mean: number; p999: number }> = [];
      const both: LensRenderer = {
        api: 'webgpu',
        render: async (scene, lenses, light, options) => {
          const whole = await gpuRender(gpu, scene, lenses, light, options);

          for (const pin of ['last', 'first'] as const) {
            const whole = await gpuRender(gpu, scene, lenses, light, options, false, pin);

            for (const over of [0, 24]) results.push(difference(await gpuRender(gpu, scene, lenses, light, options, true, pin, over), whole));
          }

          return whole;
        },
      };

      await fixture.run(both);
      expect(results.length).toBeGreaterThan(0);

      for (const r of results) {
        expect(r.mean).toBeLessThan(0.1);
        expect(r.p999).toBeLessThanOrEqual(1);
      }
    }));
  }

  test("reaches a lens cut at the scene's bottom into the page layer's overscan, and no further than its shape", withGpu(async (gpu) => {
    const over = 24;
    let page: Uint8Array = new Uint8Array(0);

    await gpuRender(gpu, () => [40, 90, 160], [{ cx: 120, cy: H - 10, halfW: 60, halfH: 25, radius: 8 }], null, {}, true, 'none', over, (p) => { page = p; });

    const alpha = (x: number, y: number): number => page[((y + over) * W + x) * 4 + 3]!;

    expect(alpha(120, H - 20), 'inside the scene').toBeGreaterThan(200);
    expect(alpha(120, H + 8), 'in the overscan, inside the shape').toBeGreaterThan(200);
    expect(alpha(120, H + over - 2), 'in the overscan, past the shape').toBe(0);
    expect(alpha(20, H + 8), 'beside the shape').toBe(0);

    // An ancestor's clip 5 px below the scene ends the lens there, in the overscan too
    await gpuRender(gpu, () => [40, 90, 160], [{ cx: 120, cy: H - 10, halfW: 60, halfH: 25, radius: 8 }], null, {}, true, 'none', over, (p) => { page = p; }, { x: 0, y: H - 60, width: W, height: 65 });
    expect(alpha(120, H + 2), 'inside the clip').toBeGreaterThan(200);
    expect(alpha(120, H + 8), 'past the clip').toBe(0);
  }));

  test('picks every named fixture', () => {
    expect(LENS_FIXTURES.filter((f) => picked.includes(f.name)).length).toBe(picked.length);
  });
});

describe('the WebGPU lens against the WebGL2 lens', () => {
  for (const fixture of LENS_FIXTURES) {
    test.skipIf(!!fixture.help && !TEXT_HELP)(fixture.name, withGpu(async (gpu) => {
      const gl = glContext();

      expect(gl, 'WebGL2 in the same page').not.toBeNull();

      const reference = glRenderer(gl!);
      const results: Array<{ mean: number; p999: number }> = [];
      const both: LensRenderer = {
        api: 'webgpu',
        render: async (scene, lenses, light, options) => {
          const ours = await gpuRender(gpu, scene, lenses, light, options);
          const theirs = await reference.render(scene, lenses, light, options);

          results.push(difference(ours, theirs));
          return theirs;
        },
      };

      await fixture.run(both);
      console.info(`compare | ${fixture.name} | ${results.map((r) => `mean ${r.mean.toFixed(3)} p99.9 ${r.p999}`).join('; ')}`);

      for (const r of results) {
        expect(r.mean).toBeLessThan(2);
        expect(r.p999).toBeLessThan(8);
      }
    }));
  }
});
