import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import type { DropletElement } from '../../element/index.js';
import type { Quality } from '../../resolve/index.js';
import { mount, raf } from '../../testing/index.js';
import '../../testing/define-all.js';

import { driveGuard, GUARD_LADDER, setGlassGuard } from './guard.js';
import { createGlassPass } from './pass-gl.js';
import type { GlassPassResult } from './pass-gl.js';
import { createGlassPassGPU, TEXTURE } from './pass-gpu.js';
import { registerBackdrop } from './registry.js';
import type { BackdropFrame, BackdropHandle } from './registry.js';
import { RENDERING_CHANGE_EVENT } from './tier.js';
import type { RenderingChangeDetail } from './tier.js';

const cleanup: Array<() => void> = [];

beforeEach(() => setGlassGuard(true));

afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
  driveGuard(document, 0);
  setGlassGuard(false);
});

async function until (done: () => boolean, ms = 8000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

interface Seen {
  lensScale: number;
  quality: Quality;
  lens: Quality | null;
  result: GlassPassResult | null;
}

const PAGE = '<canvas style="position:fixed;left:0;top:0;width:320px;height:240px"></canvas><droplet-card material="tinted" quality="high" idle="none" style="position:fixed;left:40px;top:40px;width:200px;height:120px;display:block"></droplet-card>';

async function ladder (draw: (frame: BackdropFrame) => GlassPassResult, api: 'webgl2' | 'webgpu', canvas: HTMLCanvasElement, card: DropletElement): Promise<{ rows: Seen[]; handle: BackdropHandle }> {
  let seen: Seen | null = null;
  const events: RenderingChangeDetail[] = [];

  card.addEventListener(RENDERING_CHANGE_EVENT, (event) => events.push((event as CustomEvent<RenderingChangeDetail>).detail));
  const handle: BackdropHandle = registerBackdrop({
    canvas, api,
    render: (frame) => {
      seen = { lensScale: frame.lensScale, quality: frame.quality, lens: frame.lenses[0]?.quality ?? null, result: draw(frame) };
      handle.request();
    },
  });

  cleanup.push(() => handle.unregister());
  await until(() => card.renderingTier === 'lens');

  const rows: Seen[] = [];

  for (let notch = 0; notch < GUARD_LADDER.length; notch++) {
    const want = GUARD_LADDER[notch]!;

    driveGuard(document, notch);
    seen = null;
    await until(() => seen !== null && seen.lensScale === want.lensScale && seen.lens === want.cap && seen.result === 'drawn');
    rows.push(seen!);

    if (notch > 0) {
      await until(() => events.at(-1)?.lensScale === want.lensScale && events.at(-1)?.quality === want.cap);
      expect(events.at(-1)).toEqual({ tier: 'lens', quality: want.cap, lensScale: want.lensScale, reason: 'guard' });
    }
  }

  return { rows, handle };
}

const EXPECTED: Seen[] = [
  { lensScale: 1, quality: 'high', lens: 'high', result: 'drawn' },
  { lensScale: 0.75, quality: 'high', lens: 'high', result: 'drawn' },
  { lensScale: 0.5, quality: 'high', lens: 'high', result: 'drawn' },
  { lensScale: 0.5, quality: 'medium', lens: 'medium', result: 'drawn' },
  { lensScale: 0.5, quality: 'low', lens: 'low', result: 'drawn' },
];

describe('the guard drives the lens pass', () => {

  test('WebGL2: each notch reaches the frame and the pass still draws', async (ctx) => {
    const host = mount(PAGE);
    const canvas = host.querySelector('canvas')!;
    const card = host.querySelector('droplet-card') as DropletElement;
    const gl = canvas.getContext('webgl2');

    cleanup.push(() => host.remove());

    if (!gl) {
      console.warn('skipped: this headless engine gives no WebGL2 context');
      ctx.skip();
      return;
    }

    canvas.width = 320;
    canvas.height = 240;

    const scene = gl.createTexture()!;

    gl.bindTexture(gl.TEXTURE_2D, scene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 320, 240, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(320 * 240 * 4).fill(128));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

    const pass = createGlassPass(gl);

    cleanup.push(() => pass.dispose());

    expect((await ladder((frame) => pass.draw({ frame, scene, sceneWidth: 320, sceneHeight: 240, sceneChanged: true }), 'webgl2', canvas, card)).rows).toEqual(EXPECTED);
  });

  test('WebGPU: each notch reaches the frame, and a timestamp gives the registry a GPU time', async (ctx) => {
    const adapter = await navigator.gpu?.requestAdapter();

    if (!adapter) {
      if (server.browser === 'chromium') throw new Error('WebGPU is missing in Chromium');
      console.warn('skipped: no WebGPU adapter in this headless engine');
      ctx.skip();
      return;
    }

    const timed = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({ requiredFeatures: timed ? ['timestamp-query'] : [] });
    const host = mount(PAGE);
    const canvas = host.querySelector('canvas')!;
    const card = host.querySelector('droplet-card') as DropletElement;

    cleanup.push(() => {
      host.remove();
      device.destroy();
    });
    canvas.width = 320;
    canvas.height = 240;

    const context = canvas.getContext('webgpu') as unknown as GPUCanvasContext;

    context.configure({ device, format: 'rgba8unorm', usage: TEXTURE.RENDER_ATTACHMENT });

    const scene = device.createTexture({ size: [320, 240], format: 'rgba8unorm', usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });

    device.queue.writeTexture({ texture: scene }, new Uint8Array(320 * 240 * 4).fill(128), { bytesPerRow: 320 * 4 }, [320, 240]);

    const pass = createGlassPassGPU(device, { format: 'rgba8unorm' });

    cleanup.push(() => pass.dispose());

    const { rows, handle } = await ladder((frame) => pass.draw({ frame, scene, target: context.getCurrentTexture(), sceneChanged: true }), 'webgpu', canvas, card);

    expect(rows).toEqual(EXPECTED);

    if (!timed) {
      console.warn('no timestamp-query on this adapter: the GPU time check did not run');
      return;
    }

    const gpuMs = handle.gpuMs;

    await until(() => gpuMs.length > 0);
    expect(Math.max(...gpuMs)).toBeGreaterThan(0);
    console.log(`lens pass GPU time ${server.browser}: ${gpuMs.map((ms) => ms.toFixed(3)).join(', ')} ms`);

    setGlassGuard(false);
    for (let i = 0; i < 10; i++) await raf();

    const kept = [...gpuMs];

    for (let i = 0; i < 30; i++) await raf();
    expect(gpuMs).toEqual(kept);
  });

});
