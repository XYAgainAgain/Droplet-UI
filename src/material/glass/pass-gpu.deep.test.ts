import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import { LENS_FIXTURES, W, H, glContext, glRenderer, lensFrame, sceneBytes } from '../../testing/glass-lens.js';
import type { Lens, LensRenderer, Lit, RenderOptions, Scene } from '../../testing/glass-lens.js';
import { BUFFER, TEXTURE, createGlassPassGPU } from './pass-gpu.js';
import type { GlassPassGPU, GlassPassGPUInput } from './pass-gpu.js';
import type { GlassPassResult } from './pass-gl.js';
import type { BackdropLens } from './registry.js';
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

type Pin = 'none' | 'first' | 'last';

/* `pin` pins one lens and orders the frame as the registry does; with `layered`, the page and view layers are composited over the scene on the CPU */
async function gpuRender (gpu: GPUDevice, scene: Scene, lenses: Lens[], light: Lit | null = null, options: RenderOptions = {}, layered = false, pin: Pin = 'none'): Promise<Uint8Array> {
  const source = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
  const targets = Array.from({ length: layered ? 2 : 1 }, () => gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC }));
  // copyTextureToBuffer needs rows a multiple of 256 bytes
  const row = Math.ceil((W * 4) / 256) * 256;
  const readback = gpu.createBuffer({ size: row * H, usage: BUFFER.COPY_DST | BUFFER.MAP_READ });
  let asked = 0;
  const pass = createGlassPassGPU(gpu, { format: 'rgba8unorm', request: () => { asked += 1; } });
  const { frame: lensesFrame, done } = lensFrame(lenses, light, options);
  const read = async (texture: GPUTexture): Promise<Uint8Array> => {
    const encoder = gpu.createCommandEncoder();

    encoder.copyTextureToBuffer({ texture }, { buffer: readback, bytesPerRow: row }, [W, H]);
    gpu.queue.submit([encoder.finish()]);
    await readback.mapAsync(0x1); // GPUMapMode.READ

    const bytes = new Uint8Array(readback.getMappedRange());
    const css = new Uint8Array(W * H * 4);

    for (let y = 0; y < H; y++) css.set(bytes.subarray(y * row, y * row + W * 4), y * W * 4);
    readback.unmap();

    return css;
  };

  try {
    const bytes = sceneBytes(scene, false);

    gpu.queue.writeTexture({ texture: source }, bytes, { bytesPerRow: W * 4 }, [W, H]);

    const all = lensesFrame.lenses as BackdropLens[];

    if (pin !== 'none' && all.length > 1) all[pin === 'first' ? 0 : all.length - 1]!.pinned = true;
    all.sort((a, b) => Number(!!a.pinned) - Number(!!b.pinned) || a.outline.depth - b.outline.depth);

    if (!layered) {
      expect(await drawSettled(gpu, pass, { frame: lensesFrame, scene: source, target: targets[0] }, () => asked)).toBe('drawn');
      return await read(targets[0]!);
    }

    expect(await drawSettled(gpu, pass, { frame: lensesFrame, scene: source, layers: { page: targets[0]!, view: targets[1]! } }, () => asked)).toBe('drawn');

    const out = bytes.slice();

    for (const layer of [await read(targets[0]!), await read(targets[1]!)]) {
      for (let p = 0; p < W * H; p++) {
        const keep = 1 - layer[p * 4 + 3]! / 255;

        for (let c = 0; c < 3; c++) out[p * 4 + c] = Math.round(layer[p * 4 + c]! + keep * out[p * 4 + c]!);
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

/* Mean absolute difference over every RGB value, and the 99.9th percentile of each pixel's largest channel difference, in bytes */
function difference (a: Uint8Array, b: Uint8Array): { mean: number; p999: number } {
  const worst = new Uint8Array(W * H);
  let sum = 0;

  for (let p = 0; p < W * H; p++) {
    let most = 0;

    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[p * 4 + c]! - b[p * 4 + c]!);

      sum += d;
      most = Math.max(most, d);
    }

    worst[p] = most;
  }

  worst.sort();

  return { mean: sum / (W * H * 3), p999: worst[Math.min(W * H - 1, Math.floor(0.999 * W * H))]! };
}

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
            results.push(difference(await gpuRender(gpu, scene, lenses, light, options, true, pin), await gpuRender(gpu, scene, lenses, light, options, false, pin)));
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
