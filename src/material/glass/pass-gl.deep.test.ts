import { describe, expect, test } from 'vitest';

import { LENS_FIXTURES, W, H, difference, glContext, glRender, glRenderer, lensFrame, pinLenses, sceneBytes } from '../../testing/glass-lens.js';
import type { Lens, LensRenderer, Lit, Pin, RenderOptions, RGB, Scene } from '../../testing/glass-lens.js';
import { createGlassPass } from './pass-gl.js';
import type { GlassPass, GlassPassResult } from './pass-gl.js';
import { lensDrawn } from './registry.js';
import { TEXT_HELP } from './shader/glsl.js';

function withGl (run: (gl: WebGL2RenderingContext) => Promise<void> | void): (ctx: { skip: () => void }) => Promise<void> {
  return async (ctx) => {
    const gl = glContext();

    if (!gl) {
      console.warn('skipped: this headless engine gives no WebGL2 context');
      ctx.skip();
      return;
    }

    await run(gl);
  };
}

describe('the WebGL2 lens', () => {
  for (const fixture of LENS_FIXTURES) test.skipIf(!!fixture.help && !TEXT_HELP)(fixture.name, withGl((gl) => fixture.run(glRenderer(gl))));

  test('reads a scene uploaded top row first', withGl((gl) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, glass: { strength: 80, bezel: 24 } };
    const scene = (x: number, y: number): RGB => [Math.round((x / W) * 255), Math.round((y / H) * 255), 40];

    expect(glRender(gl, scene, [lens], null, { flip: true })).toEqual(glRender(gl, scene, [lens]));
  }));

  test('links over several draws with a request, then draws what one build draws', withGl(async (gl) => {
    const lenses: Lens[] = [{ cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16 }, { cx: 150, cy: 90, halfW: 30, halfH: 20, radius: 8, depth: 1 }];
    const scene = (x: number, y: number): RGB => [Math.round((x / W) * 255), 90, Math.round((y / H) * 255)];
    const texture = gl.createTexture()!;
    const target = gl.createTexture()!;
    const fbo = gl.createFramebuffer()!;

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, sceneBytes(scene, true));
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    const { frame, done } = lensFrame(lenses, null, {});
    let asked = 0;
    const pass = createGlassPass(gl, { request: () => { asked += 1; } });
    const results: GlassPassResult[] = [];

    try {
      for (let end = performance.now() + 20000; results.at(-1) !== 'drawn' && performance.now() < end;) {
        if (results.length) await new Promise((resolve) => requestAnimationFrame(resolve));
        results.push(pass.draw({ frame, scene: texture, sceneWidth: W, sceneHeight: H, target: fbo, targetWidth: W, targetHeight: H }));
      }

      expect(results.at(-1)).toBe('drawn');
      expect(results.slice(0, -1).every((r) => r === 'failed')).toBe(true);
      expect(asked).toBe(results.length - 1);
      expect(gl.getError()).toBe(gl.NO_ERROR);

      const out = new Uint8Array(W * H * 4);
      const css = new Uint8Array(W * H * 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (let y = 0; y < H; y++) css.set(out.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
      expect(css).toEqual(glRender(gl, scene, lenses));
    } finally {
      pass.dispose();
      done();
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(target);
      gl.deleteTexture(texture);
    }
  }));
});

/* The scene with every lens over it, or with `over` the two layers the pass presents composited over it on the CPU, in CSS row order;
   the page layer is `over` rows taller at each end, and `pageOut` takes it whole */
function glDraw (gl: WebGL2RenderingContext, pass: GlassPass, scene: Scene, lenses: Lens[], light: Lit | null, options: RenderOptions, pin: Pin, over: number | null, pageOut?: (page: Uint8Array) => void): Uint8Array {
  const texture = gl.createTexture()!;
  const target = gl.createTexture()!;
  const fbo = gl.createFramebuffer()!;

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, sceneBytes(scene, true));
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.bindTexture(gl.TEXTURE_2D, null);

  const { frame, done } = lensFrame(lenses, light, options);
  const layers = [new Uint8Array(W * (H + 2 * (over ?? 0)) * 4), new Uint8Array(W * H * 4)] as const;
  let presents = 0;
  // A complete framebuffer that present() leaves bound for drawing, as a copy out through another framebuffer can
  const decoyTexture = gl.createTexture()!;
  const decoy = gl.createFramebuffer()!;

  gl.bindTexture(gl.TEXTURE_2D, decoyTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, decoy);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, decoyTexture, 0);
  gl.bindTexture(gl.TEXTURE_2D, null);

  // The target's top `rows` rows, at `top` in CSS row order
  const read = (into: Uint8Array, top: number, rows: number): void => {
    const out = new Uint8Array(W * rows * 4);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
    gl.readPixels(0, H - rows, W, rows, gl.RGBA, gl.UNSIGNED_BYTE, out);
    for (let y = 0; y < rows; y++) into.set(out.subarray((rows - 1 - y) * W * 4, (rows - y) * W * 4), (top + y) * W * 4);
  };

  try {
    pinLenses(frame, pin);
    const present = (layer: 0 | 1, top: number, rows: number): void => {
      presents++;
      read(layers[layer], top, rows);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, decoy);
      gl.viewport(0, 0, 1, 1);
    };

    expect(pass.draw({ frame, scene: texture, sceneWidth: W, sceneHeight: H, target: fbo, targetWidth: W, targetHeight: H, layers: over === null ? undefined : { overscan: over, present } })).toBe('drawn');
    expect(gl.getError()).toBe(gl.NO_ERROR);

    if (over === null) {
      const whole = new Uint8Array(W * H * 4);

      read(whole, 0, H);
      return whole;
    }

    expect(presents).toBe(Math.ceil((H + 2 * over) / H) + 1);
    pageOut?.(layers[0]);

    const out = sceneBytes(scene, false);

    for (const [layer, skip] of [[layers[0], over], [layers[1], 0]] as const) {
      for (let p = 0; p < W * H; p++) {
        const q = p + skip * W;
        const keep = 1 - layer[q * 4 + 3]! / 255;

        for (let c = 0; c < 3; c++) out[p * 4 + c] = Math.round(layer[q * 4 + c]! + keep * out[p * 4 + c]!);
      }
    }

    return out;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    done();
    gl.deleteFramebuffer(decoy);
    gl.deleteTexture(decoyTexture);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(target);
    gl.deleteTexture(texture);
  }
}

// Mirrors 'the WebGPU lens drawn into layers' in pass-gpu.deep.test.ts
describe('the WebGL2 lens drawn into layers', () => {
  const picked = ['draws a deeper lens over the one beneath it', 'joins two group members across a gap in a neck with no hole, and leaves an unmarked pair apart', 'draws the glare and Fresnel only while a host hands them over, under the host opacity'];

  for (const fixture of LENS_FIXTURES.filter((f) => picked.includes(f.name))) {
    test(fixture.name, withGl(async (gl) => {
      const results: Array<{ mean: number; p999: number }> = [];
      const pass = createGlassPass(gl);
      const both: LensRenderer = {
        api: 'webgl2',
        render: async (scene, lenses, light = null, options = {}) => {
          for (const pin of ['none', 'last', 'first'] as const) {
            const whole = glDraw(gl, pass, scene, lenses, light, options, pin, null);

            for (const over of [0, 24]) results.push(difference(glDraw(gl, pass, scene, lenses, light, options, pin, over), whole));
          }

          return glDraw(gl, pass, scene, lenses, light, options, 'none', null);
        },
      };

      try {
        await fixture.run(both);
      } finally {
        pass.dispose();
      }

      expect(results.length).toBeGreaterThan(0);

      for (const r of results) {
        expect(r.mean).toBeLessThan(0.1);
        expect(r.p999).toBeLessThanOrEqual(1);
      }
    }));
  }

  test("reaches a lens cut at the scene's bottom into the page layer's overscan, and no further than its shape", withGl((gl) => {
    const over = 24;
    const lens: Lens = { cx: 120, cy: H - 10, halfW: 60, halfH: 25, radius: 8 };
    const pass = createGlassPass(gl);
    let page: Uint8Array = new Uint8Array(0);

    try {
      glDraw(gl, pass, () => [40, 90, 160], [lens], null, {}, 'none', over, (p) => { page = p; });
    } finally {
      pass.dispose();
    }

    const alpha = (x: number, y: number): number => page[((y + over) * W + x) * 4 + 3]!;

    expect(alpha(120, H - 20), 'inside the scene').toBeGreaterThan(200);
    expect(alpha(120, H + 8), 'in the overscan, inside the shape').toBeGreaterThan(200);
    expect(alpha(120, H + over - 2), 'in the overscan, past the shape').toBe(0);
    expect(alpha(20, H + 8), 'beside the shape').toBe(0);
  }));

  test('answers lost, with no lens drawn, for a context lost while the layers copy it out', withGl((gl) => {
    const lose = gl.getExtension('WEBGL_lose_context');

    if (!lose) return;

    const pass = createGlassPass(gl);
    const lens: Lens = { cx: 120, cy: 80, halfW: 60, halfH: 40, radius: 8 };
    const { frame, done } = lensFrame([lens], null, {});
    const texture = gl.createTexture()!;

    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, sceneBytes(() => [40, 90, 160], true));
      gl.bindTexture(gl.TEXTURE_2D, null);
      expect(pass.draw({ frame, scene: texture, sceneWidth: W, sceneHeight: H, layers: { present: (layer) => { if (layer === 0) lose.loseContext(); } } })).toBe('lost');
      expect(lensDrawn(frame.lenses[0]!.outline)).toBe(false);
    } finally {
      lose.restoreContext();
      done();
    }
  }));

  test('picks every named fixture', () => {
    expect(LENS_FIXTURES.filter((f) => picked.includes(f.name)).length).toBe(picked.length);
  });
});
