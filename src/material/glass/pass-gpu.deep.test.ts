import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import { LENS_FIXTURES, W, H, glContext, glRenderer, lensFrame, sceneBytes } from '../../testing/glass-lens.js';
import type { Lens, LensRenderer, Lit, RenderOptions, Scene } from '../../testing/glass-lens.js';
import { BUFFER, TEXTURE, createGlassPassGPU } from './pass-gpu.js';
import type { GlassPassGPU, GlassPassGPUInput } from './pass-gpu.js';
import type { GlassPassResult } from './pass-gl.js';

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

async function gpuRender (gpu: GPUDevice, scene: Scene, lenses: Lens[], light: Lit | null = null, options: RenderOptions = {}): Promise<Uint8Array> {
  const source = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
  const target = gpu.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC });
  // copyTextureToBuffer needs rows a multiple of 256 bytes
  const row = Math.ceil((W * 4) / 256) * 256;
  const readback = gpu.createBuffer({ size: row * H, usage: BUFFER.COPY_DST | BUFFER.MAP_READ });
  let asked = 0;
  const pass = createGlassPassGPU(gpu, { format: 'rgba8unorm', request: () => { asked += 1; } });
  const { frame: lensesFrame, done } = lensFrame(lenses, light, options);

  try {
    gpu.queue.writeTexture({ texture: source }, sceneBytes(scene, false), { bytesPerRow: W * 4 }, [W, H]);
    expect(await drawSettled(gpu, pass, { frame: lensesFrame, scene: source, target }, () => asked)).toBe('drawn');

    const encoder = gpu.createCommandEncoder();

    encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow: row }, [W, H]);
    gpu.queue.submit([encoder.finish()]);
    await readback.mapAsync(0x1); // GPUMapMode.READ

    const bytes = new Uint8Array(readback.getMappedRange());
    const css = new Uint8Array(W * H * 4);

    for (let y = 0; y < H; y++) css.set(bytes.subarray(y * row, y * row + W * 4), y * W * 4);
    readback.unmap();

    return css;
  } finally {
    pass.dispose();
    done();
    readback.destroy();
    target.destroy();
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
  for (const fixture of LENS_FIXTURES) test(fixture.name, withGpu((gpu) => fixture.run(gpuRenderer(gpu))));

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

describe('the WebGPU lens against the WebGL2 lens', () => {
  for (const fixture of LENS_FIXTURES) {
    test(fixture.name, withGpu(async (gpu) => {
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
