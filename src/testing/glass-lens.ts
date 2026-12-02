// The lens fixtures both deep tests run, each against its pass
import { expect } from 'vitest';

import type { Quality } from '../resolve/index.js';
import { normalizeLight } from '../light/model.js';
import { linear } from '../utilities/color.js';
import { glassShades } from '../material/lit/cache.js';
import { Outline } from '../material/glass/outline.js';
import { glassShade, paintGlass, rimAlpha, shadeKey } from '../material/glass/paint.js';
import { createGlassPass } from '../material/glass/pass-gl.js';
import type { GlassRecord } from '../material/glass/record.js';
import { JOIN } from '../material/glass/shader/glsl.js';
import { outlineCovered, publishOutline, registerBackdrop, unpublishOutline } from '../material/glass/registry.js';
import type { BackdropApi, BackdropFrame } from '../material/glass/registry.js';

export const W = 240;
export const H = 160;

export type RGB = [number, number, number];
export type Scene = (x: number, y: number) => RGB;

export interface Lens {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  radius: number;
  glass?: Partial<GlassRecord>;
  tint?: RGB;
  flatten?: number;
  quality?: Quality;
  depth?: number;
  // Normal offset, body px, at fraction f of the perimeter
  wobble?: (f: number) => number;
  // Table samples, 64 when absent
  samples?: number;
  scale?: [number, number];
  protect?: boolean;
  // Drawn in place of one built from the fields above
  outline?: Outline;
  // The merge group, as the registry would set it
  group?: number;
  // The fill and canvas rim alpha a host leaves to the lens
  fill?: [number, number, number, number];
  rim?: number;
}

export interface Lit {
  dirX: number;
  dirY: number;
  dirZ: number;
  power: number;
  ambient: number;
}

export interface RenderOptions {
  lensScale?: number;
}

/** Draws `lenses` over `scene` (CSS row order, 0–255) and returns RGBA in CSS row order. */
export interface LensRenderer {
  readonly api: BackdropApi;
  render (scene: Scene, lenses: Lens[], light?: Lit | null, options?: RenderOptions): Promise<Uint8Array>;
}

export interface LensFixture {
  name: string;
  run (r: LensRenderer): Promise<void>;
}

// Every look term off, so each fixture turns on only what it measures
const PLAIN: GlassRecord = { strength: 0, bezel: 56, blur: 0, tint: 0, body: 0, through: 1, glow: 0, fill: 0.1, rim: 0, spec: 0, ior: 1.5, dispersion: 0, ink: 'light' };

// A white key light from `angle` degrees clockwise of up, over white ambient
const lit = (angle: number, elevation: number, power: number, ambient: number): Lit => {
  const raking = Math.cos((elevation * Math.PI) / 180);

  return { dirX: Math.sin((angle * Math.PI) / 180) * raking, dirY: -Math.cos((angle * Math.PI) / 180) * raking, dirZ: Math.sin((elevation * Math.PI) / 180), power, ambient };
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function outlineOf (spec: Lens): Outline {
  const host = document.body.appendChild(document.createElement('div'));
  const o = new Outline(host, host);

  o.captureRect(spec.cx, spec.cy, spec.halfW, spec.halfH, spec.radius, 0, spec.scale?.[0] ?? 1, spec.scale?.[1] ?? 1);

  if (spec.wobble) {
    const n = spec.samples ?? 64;

    o.count = n;
    o.table = new Float32Array(2 * n);

    for (let i = 0; i < n; i++) o.table[2 * i] = spec.wobble(i / n);

    o.minX -= 4;
    o.minY -= 4;
    o.maxX += 4;
    o.maxY += 4;
    o.version += 1;
  }

  o.rect = new DOMRect(0, 0, W, H);
  o.frameW = W;
  o.frameH = H;
  o.depth = spec.depth ?? 0;

  return o;
}

/** The frame a host would hand the pass, with paint.ts's peaks; `done()` removes the owners it made. */
export function lensFrame (lenses: Lens[], light: Lit | null, options: RenderOptions): { frame: BackdropFrame; done: () => void } {
  const frameLenses = lenses.map((spec) => {
    const outline = spec.outline ?? outlineOf(spec);
    const glass = { ...PLAIN, ...spec.glass };
    const l = light ?? { dirX: 0, dirY: 0, dirZ: 0, power: 0, ambient: 0 };
    const raking = Math.hypot(l.dirX, l.dirY);

    outline.look = {
      glass, tint: spec.tint ?? [1, 1, 1], protect: spec.protect ?? false,
      dirX: l.dirX, dirY: l.dirY, dirZ: l.dirZ, color: [1, 1, 1], power: l.power, ambient: l.ambient,
      rimPeak: clamp(0.5 * glass.rim * (l.ambient * 0.5 + l.power * 1.2), 0, 0.9),
      specPeak: raking > 1e-6 ? clamp(0.9 * glass.spec * l.power * (0.3 + 0.7 * raking), 0, 0.9) : 0,
      gain: 1,
    };
    outline.fill = spec.fill ?? [0, 0, 0, 0];
    outline.rim = spec.rim ?? 0;

    return { outline, flatten: spec.flatten ?? 0, quality: spec.quality ?? 'low', group: spec.group ?? 0 };
  }).sort((a, b) => a.outline.depth - b.outline.depth);

  const frame: BackdropFrame = { lenses: frameLenses, lights: null, lensScale: options.lensScale ?? 1, quality: 'high', dirty: true, rect: new DOMRect(0, 0, W, H), dt: 16, now: 0 };

  return {
    frame,
    done: () => {
      for (const lens of frameLenses) if (!lenses.some((l) => l.outline === lens.outline)) lens.outline.owner.remove();
    },
  };
}

/* RGBA of `scene`, CSS row 0 first unless `bottomFirst` */
export function sceneBytes (scene: Scene, bottomFirst: boolean): Uint8Array {
  const bytes = new Uint8Array(W * H * 4);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = scene(x, y);
      const at = ((bottomFirst ? H - 1 - y : y) * W + x) * 4;

      bytes[at] = r;
      bytes[at + 1] = g;
      bytes[at + 2] = b;
      bytes[at + 3] = 255;
    }
  }

  return bytes;
}

export function glContext (): WebGL2RenderingContext | null {
  const canvas = document.createElement('canvas');

  canvas.width = W;
  canvas.height = H;

  return canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
}

/* `flip` uploads the scene top row first, as an image source does */
export function glRender (gl: WebGL2RenderingContext, scene: Scene, lenses: Lens[], light: Lit | null = null, options: RenderOptions & { flip?: boolean } = {}): Uint8Array {
  // A framebuffer-drawn scene puts CSS row 0 last
  const bytes = sceneBytes(scene, !options.flip);
  const texture = gl.createTexture()!;

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);

  const target = gl.createTexture()!;
  const fbo = gl.createFramebuffer()!;

  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.bindTexture(gl.TEXTURE_2D, null);

  const { frame, done } = lensFrame(lenses, light, options);
  const pass = createGlassPass(gl);

  expect(pass.draw({ frame, scene: texture, sceneWidth: W, sceneHeight: H, sceneFlipY: options.flip, target: fbo, targetWidth: W, targetHeight: H })).toBe('drawn');
  expect(gl.getError()).toBe(gl.NO_ERROR);

  const out = new Uint8Array(W * H * 4);
  const css = new Uint8Array(W * H * 4);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  for (let y = 0; y < H; y++) css.set(out.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);

  pass.dispose();
  done();
  gl.deleteFramebuffer(fbo);
  gl.deleteTexture(target);
  gl.deleteTexture(texture);

  return css;
}

export const glRenderer = (gl: WebGL2RenderingContext): LensRenderer => ({
  api: 'webgl2',
  render: async (scene, lenses, light = null, options = {}) => glRender(gl, scene, lenses, light, options),
});

export const at = (img: Uint8Array, x: number, y: number): RGB => {
  const i = (Math.round(y) * W + Math.round(x)) * 4;

  return [img[i]!, img[i + 1]!, img[i + 2]!];
};

const lumOf = ([r, g, b]: RGB): number => 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);

// Opponent-space angle of linear RGB, which neither scaling nor adding grey moves
const hueOf = ([r, g, b]: RGB): number => {
  const [lr, lg, lb] = [linear(r / 255), linear(g / 255), linear(b / 255)];

  return Math.atan2(Math.sqrt(3) * (lg - lb), 2 * lr - lg - lb) * (180 / Math.PI);
};

/* Worst seam in any channel along a line: how far a run of one or two steps stands above or below the steps on both sides of it */
function worstStep (img: Uint8Array, x0: number, y0: number, dx: number, dy: number, steps: number): number {
  const colors: RGB[] = [];

  for (let i = 0; i <= steps; i++) colors.push(at(img, x0 + dx * i, y0 + dy * i));

  let worst = 0;

  for (let c = 0; c < 3; c++) {
    const d = colors.slice(1).map((color, i) => color[c]! - colors[i]![c]!);

    for (let width = 1; width <= 2; width++) {
      for (let j = 1; j + width < d.length; j++) {
        const run = d.slice(j, j + width);
        const sides = [d[j - 1]!, d[j + width]!];
        const score = Math.max(Math.min(...run) - Math.max(...sides), Math.min(...sides) - Math.max(...run));

        worst = Math.max(worst, score);
      }
    }
  }

  return worst;
}

const bend = (lensScale: number): LensFixture => ({
  name: `bends the scene toward the center at the rim, on both axes, at lens scale ${lensScale}`,
  async run (r) {
    const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, glass: { strength: 80, bezel: 24 } };
    const ramp = (x: number): RGB => [Math.round((x / W) * 255), 0, 0];
    const across = await r.render(ramp, [lens], null, { lensScale });
    const down = await r.render((_, y) => [0, Math.round((y / H) * 255), 0], [lens], null, { lensScale });

    // 4 px inside each edge, on the flat middle of that side
    expect(at(across, 196, 80)[0]).toBeLessThan(Math.round((196 / W) * 255) - 8);
    expect(at(across, 44, 80)[0]).toBeGreaterThan(Math.round((44 / W) * 255) + 8);
    expect(at(down, 120, 126)[1]).toBeLessThan(Math.round((126 / H) * 255) - 8);
    expect(at(down, 120, 34)[1]).toBeGreaterThan(Math.round((34 / H) * 255) + 8);

    // The flat top passes the scene straight through, and outside the lens the scene is untouched
    expect(Math.abs(at(across, 120, 80)[0] - Math.round((120 / W) * 255))).toBeLessThanOrEqual(2);
    expect(at(across, 20, 10)).toEqual(ramp(20));
    expect(at(across, 230, 150)).toEqual(ramp(230));
  },
});

// Refraction alone over a ramp steep around (x0, y0), so a jump in the normal or the depth shows
const refraction = { strength: 40, bezel: 20 };
const ramp = (x0: number, y0: number) => (x: number, y: number): RGB => [clamp(128 + (x - x0) * 5, 0, 255), clamp(128 + (y - y0) * 5, 0, 255), 70];
const worstOf = (img: Uint8Array, lines: Array<[number, number, number, number, number]>): number =>
  Math.max(...lines.map(([x, y, dx, dy, steps]) => worstStep(img, x, y, dx, dy, steps)));
// Offset `off` on the right side of a lens with these half sizes and radius, and 1 px past its end so the side's clamped end reads it
const rightSide = (halfW: number, halfH: number, r: number, off: number) => (f: number): number => {
  const start = 2 * (halfW - r) + 0.5 * Math.PI * r;
  const length = 4 * (halfW + halfH - 2 * r) + 2 * Math.PI * r;
  const along = f * length;

  return along >= start && along < start + 2 * (halfH - r) + 1 ? off : 0;
};

const seamScene = (x: number, y: number): RGB => [Math.round((x / W) * 100) + 20, Math.round((y / H) * 100) + 20, 70];
const seamLights = lit(45, 40, 0.6, 0.2);
const seamLook = { strength: 40, bezel: 90, rim: 1, spec: 1, glow: 1.2, tint: 0.5, body: 0.05 };

// Lines across each corner's diagonal, at several depths
const crossings = (img: Uint8Array, lens: Lens): number => {
  const bx = lens.halfW - lens.radius;
  const by = lens.halfH - lens.radius;
  let worst = 0;

  for (const [sx, sy] of [[1, -1], [-1, 1], [1, 1], [-1, -1]] as const) {
    for (const inset of [6, 14, 22, 30]) {
      const x = lens.cx + sx * (bx - inset);
      const y = lens.cy + sy * (by - inset);

      worst = Math.max(worst, worstStep(img, x - sx * 10, y + sy * 10, sx, -sy, 20));
    }
  }

  return worst;
};

const seam = (name: string, run: (r: LensRenderer) => Promise<void>): LensFixture => ({ name: `has no seam on the inner diagonals ${name}`, run });

// Solid white bodies over black, so a hole in a neck shows
const black = (): RGB => [0, 0, 0];
const solid = (cx: number, cy: number, halfW: number, halfH: number, radius: number, group: number): Lens => ({ cx, cy, halfW, halfH, radius, group, tint: [1, 1, 1], glass: { through: 0, body: 1 } });
// The darkest red in the rectangle x0–x1, y0–y1, ends included
const darkest = (img: Uint8Array, x0: number, x1: number, y0: number, y1: number): number => {
  let low = 255;

  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) low = Math.min(low, at(img, x, y)[0]);

  return low;
};
// The largest channel difference between two readbacks over columns x0–x1
const drift = (a: Uint8Array, b: Uint8Array, x0: number, x1: number): number => {
  let worst = 0;

  for (let y = 0; y < H; y++) for (let x = x0; x <= x1; x++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a[(y * W + x) * 4 + c]! - b[(y * W + x) * 4 + c]!));

  return worst;
};
// Two plain members 8 px apart, the gap at x 116–124
const plainPair = (group: number): Lens[] => [
  { cx: 80, cy: 80, halfW: 36, halfH: 30, radius: 12, group },
  { cx: 160, cy: 80, halfW: 36, halfH: 30, radius: 12, group },
];
// Two lit members 8 px apart, the gap at x 116–124, each leaving a fill and a rim to the lens
const handed = { glass: seamLook, fill: [0.3, 0.3, 0.35, 0.3] as [number, number, number, number], rim: 0.5 };
const merging = (group: number): Lens[] => [
  { ...handed, cx: 80, cy: 80, halfW: 36, halfH: 40, radius: 14, group },
  { ...handed, cx: 160, cy: 80, halfW: 36, halfH: 40, radius: 14, group },
];
// The brightest pixel above both its neighbors on a row across the neck, in channel values
function crease (img: Uint8Array): number {
  let peak = 0;

  for (let y = 56; y <= 104; y++) {
    for (let x = 100; x <= 140; x++) {
      for (let c = 0; c < 3; c++) peak = Math.max(peak, at(img, x, y)[c]! - Math.max(at(img, x - 1, y)[c]!, at(img, x + 1, y)[c]!));
    }
  }

  return peak;
}

export const LENS_FIXTURES: readonly LensFixture[] = [
  bend(1),
  bend(0.5),

  {
    name: 'moves the edge by the displacement table, row by row',
    async run (r) {
      const black = (): RGB => [0, 0, 0];
      const solid = { through: 0, body: 1 };
      const plain: Lens = { cx: 60, cy: 80, halfW: 30, halfH: 30, radius: 6, tint: [1, 1, 1], glass: solid };
      const pushed: Lens = { ...plain, cx: 170, wobble: () => 3 };
      const img = await r.render(black, [plain, pushed]);

      // 1.5 px past each rest edge, at pixel centers
      expect(at(img, 91, 80)).toEqual([0, 0, 0]);
      expect(at(img, 201, 80)[0]).toBeGreaterThan(200);
      expect(at(img, 170, 111)[0]).toBeGreaterThan(200);
    },
  },

  {
    name: 'flattens an off-center lens toward the scene under it',
    async run (r) {
      const grey = (): RGB => [120, 120, 120];
      const img = await r.render(grey, [{ cx: 50, cy: 35, halfW: 35, halfH: 25, radius: 8, flatten: 1, glass: { bezel: 8 } }]);

      expect(Math.abs(at(img, 50, 35)[0] - 120)).toBeLessThanOrEqual(2);
    },
  },

  {
    name: 'lights the rim on the side that faces the light',
    async run (r) {
      const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, glass: { bezel: 40, rim: 1 } };
      const grey = (): RGB => [60, 60, 60];

      // From the right, then from below
      const right = await r.render(grey, [lens], lit(90, 30, 1, 0.2));
      const below = await r.render(grey, [lens], lit(180, 30, 1, 0.2));

      expect(at(right, 199, 80)[0] - at(right, 41, 80)[0]).toBeGreaterThan(20);
      expect(at(below, 120, 129)[0] - at(below, 120, 31)[0]).toBeGreaterThan(20);
      // The far side keeps some rim, and the flat top none
      expect(at(right, 41, 80)[0]).toBeGreaterThan(60);
      expect(at(right, 120, 80)[0]).toBeLessThanOrEqual(62);
    },
  },

  {
    name: 'sets the blur tap count by quality',
    async run (r) {
      const dot = (x: number, y: number): RGB => (x === 120 && y === 80 ? [255, 255, 255] : [0, 0, 0]);
      const peak = async (quality: Quality): Promise<number> => at(await r.render(dot, [{ cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, quality, glass: { blur: 20, bezel: 12 } }]), 120, 80)[0];

      // The center tap alone hits the dot, so the peak is 1 / (taps + 1)
      expect(await peak('low')).toBe(255);
      expect(Math.abs(await peak('medium') - 255 / 9)).toBeLessThanOrEqual(3);
      expect(Math.abs(await peak('high') - 255 / 13)).toBeLessThanOrEqual(3);
    },
  },

  {
    name: 'draws a deeper lens over the one beneath it',
    async run (r) {
      const white = (): RGB => [255, 255, 255];
      const card: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 70, radius: 20, depth: 0, tint: [1, 0, 0], glass: { through: 0, body: 1 } };
      const opaque: Lens = { cx: 120, cy: 80, halfW: 30, halfH: 20, radius: 8, depth: 1, tint: [0, 0, 1], glass: { through: 0, body: 1 } };
      const clear: Lens = { ...opaque, glass: {} };

      expect(at(await r.render(white, [opaque, card]), 120, 80)).toEqual([0, 0, 255]);
      // A clear rider shows the card's lens, not the scene
      expect(at(await r.render(white, [card, clear]), 120, 80)).toEqual([255, 0, 0]);
    },
  },

  {
    name: 'flattens luminance under the label by the stated amount and keeps the hue',
    async run (r) {
      const dark: RGB = [40, 60, 110];
      const light: RGB = [150, 190, 245];
      const checker = (x: number, y: number): RGB => ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? light : dark);
      const lens: Lens = { cx: 120, cy: 80, halfW: 90, halfH: 60, radius: 16, glass: { bezel: 8 } };
      const range = (img: Uint8Array): { low: number; high: number } => {
        let low = Infinity;
        let high = -Infinity;

        // Texel centers only, away from the checker's edges
        for (let y = 52; y <= 108; y += 8) {
          for (let x = 68; x <= 172; x += 8) {
            const l = lumOf(at(img, x, y));

            low = Math.min(low, l);
            high = Math.max(high, l);
          }
        }

        return { low, high };
      };

      const before = range(await r.render(checker, [{ ...lens, flatten: 0 }]));
      const flat = await r.render(checker, [{ ...lens, flatten: 0.6 }]);
      const after = range(flat);

      expect(before.high - before.low).toBeGreaterThan(0.3);
      expect((after.high - after.low) / (before.high - before.low)).toBeCloseTo(0.4, 1);
      expect(Math.abs(hueOf(at(flat, 68, 52)) - hueOf(dark))).toBeLessThan(3);
      expect(Math.abs(hueOf(at(flat, 76, 52)) - hueOf(light))).toBeLessThan(3);
    },
  },

  {
    name: 'brightens a saturated color toward the mean without clipping or turning it',
    async run (r) {
      // Linear (1, 0.1, 0) under the label, on grey at linear 0.8 that sets the mean
      const red: RGB = [255, 89, 0];
      const grey: RGB = [231, 231, 231];
      const scene = (x: number, y: number): RGB => (Math.abs(x - 120) <= 1 && Math.abs(y - 80) <= 1 ? red : grey);
      const out = at(await r.render(scene, [{ cx: 120, cy: 80, halfW: 60, halfH: 40, radius: 8, flatten: 1, glass: { bezel: 4 } }]), 120, 80);

      expect(Math.abs(lumOf(out) - lumOf(grey))).toBeLessThan(0.01);
      expect(Math.abs(hueOf(out) - hueOf(red))).toBeLessThan(3);
    },
  },

  {
    name: 'holds a protected lens inside the bounds the backdrop reported',
    async run (r) {
      const host = document.body.appendChild(document.createElement('div'));

      host.innerHTML = `<canvas width="${W}" height="${H}" style="position:fixed;left:0;top:0;width:${W}px;height:${H}px"></canvas>`
        + '<div style="position:fixed;left:60px;top:40px;width:120px;height:80px;border-radius:12px"></div>'
        + '<div style="position:fixed;left:60px;top:120px;width:120px;height:40px;border-radius:12px"></div>';

      const canvas = host.firstElementChild as HTMLCanvasElement;
      const outline = new Outline(host.children[1]!, host.children[1]!, true);
      const small = new Outline(host.children[2]!, host.children[2]!, true);
      const handle = registerBackdrop({ canvas, api: r.api, render: () => {} });

      try {
        publishOutline(outline);
        publishOutline(small);

        for (let end = performance.now() + 5000; !outlineCovered(outline) || !outlineCovered(small);) {
          if (performance.now() > end) throw new Error('the outline was never covered');
          await new Promise(requestAnimationFrame);
        }

        handle.reportBehind(outline, [0.2, 0.1, 0.3], [0.68, 0.46, 1]);
        handle.reportBehind(small, [0.2, 0.1, 0.3], [0.68, 0.46, 1]);

        // Dark samples set the mean; one blue sample under the label flattens past the red and green minima
        const scene = (x: number, y: number): RGB => (Math.abs(x - 120) <= 1 && Math.abs(y - 80) <= 1 ? [51, 26, 255] : [51, 26, 77]);
        const lens: Lens = { cx: 60, cy: 40, halfW: 60, halfH: 40, radius: 12, flatten: 1, glass: { bezel: 4 }, outline };
        const kept = at(await r.render(scene, [{ ...lens, protect: true }]), 120, 80);
        const loose = at(await r.render(scene, [lens]), 120, 80);

        expect(loose[0]).toBeLessThan(45);
        expect(kept[0]).toBeGreaterThanOrEqual(50);
        expect(kept[1]).toBeGreaterThanOrEqual(25);
        expect(kept[2]).toBeGreaterThanOrEqual(76);
        expect(kept[0]).toBeLessThanOrEqual(174);
        expect(kept[1]).toBeLessThanOrEqual(118);

        // Green clamped to its brightest bound on the flat top, under the glare's ambient term at rim 1 and ior 1.5
        const green = (x: number, y: number): RGB => (Math.abs(x - 120) <= 1 && Math.abs(y - 80) <= 1 ? [51, 200, 255] : [51, 26, 77]);
        const glared = at(await r.render(green, [{ ...lens, flatten: 0, protect: true, glass: { bezel: 4, rim: 1, ior: 1.5 } }], lit(90, 30, 0, 1)), 120, 80);

        expect(glared[1]).toBeLessThanOrEqual(118);

        // A 40 px tall body has no flat top; 8 px below its centerline a near-overhead light peaks the specular at 0.9
        const dim = (): RGB => [51, 26, 77];
        const shone = await r.render(dim, [{ ...lens, outline: small, flatten: 0, protect: true, glass: { bezel: 56, spec: 4 } }], lit(180, 86, 1, 0));

        for (const y of [132, 148]) {
          expect(at(shone, 120, y)[0]).toBeLessThanOrEqual(174);
          expect(at(shone, 120, y)[1]).toBeLessThanOrEqual(118);
        }
      } finally {
        unpublishOutline(small);
        unpublishOutline(outline);
        handle.unregister();
        host.remove();
      }
    },
  },

  seam('on a plain rounded rect', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 60, radius: 14, glass: seamLook };

    expect(crossings(await r.render(seamScene, [lens], seamLights), lens)).toBeLessThanOrEqual(4);
  }),

  seam('with a displacement table', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 60, radius: 14, glass: seamLook, wobble: (f) => 3 * Math.sin(f * Math.PI * 10) };

    expect(crossings(await r.render(seamScene, [lens], seamLights), lens)).toBeLessThanOrEqual(4);
  }),

  seam('through a square corner whose two sides move apart', async (r) => {
    // The right side moves in 3 px and the bottom stays, so the nearest side changes where the offsets differ
    const lens: Lens = { cx: 120, cy: 80, halfW: 20, halfH: 20, radius: 0, glass: { strength: 40, bezel: 20 }, wobble: (f) => (f >= 0.25 && f < 0.5 ? -3 : 0) };
    // Refraction alone over a steep ramp, so a jump in depth shows and the edge glare does not
    const steep = (x: number, y: number): RGB => [clamp((x - 100) * 5, 0, 255), clamp((y - 60) * 5, 0, 255), 70];
    const img = await r.render(steep, [lens]);

    // Down two columns inside the moved side, across the rest diagonal at y = x, to 2 px above the bottom
    expect(Math.max(worstStep(img, 133, 86, 0, 1, 11), worstStep(img, 135, 88, 0, 1, 9))).toBeLessThanOrEqual(4);
  }),

  seam('where the planes of a displaced square corner tie', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 20, halfH: 20, radius: 0, samples: 256, glass: refraction, wobble: rightSide(20, 20, 0, -3) };
    const img = await r.render(ramp(133, 93), [lens]);

    expect(worstOf(img, [[128, 94, 1, 0, 8], [128, 96, 1, 0, 8], [128, 98, 1, 0, 8]])).toBeLessThanOrEqual(4);
  }),

  seam('where the planes of a displaced rounded corner tie', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 50, halfH: 50, radius: 10, samples: 1024, glass: refraction, wobble: rightSide(50, 50, 10, -8) };
    const img = await r.render(ramp(154, 122), [lens]);

    expect(worstOf(img, [[144, 120, 1, 0, 14], [144, 124, 1, 0, 14]])).toBeLessThanOrEqual(4);
  }),

  seam('inside a side moved far in', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 20, halfH: 20, radius: 0, samples: 256, glass: refraction, wobble: rightSide(20, 20, 0, -10) };
    const img = await r.render(ramp(126, 89), [lens]);

    expect(worstOf(img, [[121, 89, 1, 0, 8], [121, 86, 1, 0, 8]])).toBeLessThanOrEqual(4);
  }),

  seam('through the center of an arc that dips past it', async (r) => {
    // The bottom-right arc dips 15 px at its middle and not at its ends
    const length = 80 + 20 * Math.PI;
    const dip = (f: number): number => {
      const t = (f * length - (40 + 5 * Math.PI)) / (5 * Math.PI);

      return t >= 0 && t <= 1 ? -15 * (1 - Math.abs(2 * t - 1)) : 0;
    };
    const lens: Lens = { cx: 120, cy: 80, halfW: 20, halfH: 20, radius: 10, samples: 256, glass: refraction, wobble: dip };
    const img = await r.render(ramp(128, 88), [lens]);

    expect(worstOf(img, [[123, 90, 1, 0, 10], [130, 83, 0, 1, 10]])).toBeLessThanOrEqual(4);
  }),

  seam('across the centerline of a body its scale squashes', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 25, halfH: 15, radius: 5, scale: [4, 1], glass: { strength: 80, bezel: 15 } };
    const img = await r.render(ramp(120, 80), [lens]);

    expect(worstOf(img, [[80, 70, 0, 1, 20], [120, 70, 0, 1, 20], [160, 70, 0, 1, 20]])).toBeLessThanOrEqual(4);
  }),

  seam('where a side moved past the center ties the side across from it', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 20, halfH: 20, radius: 0, samples: 256, glass: refraction, wobble: rightSide(20, 20, 0, -24) };
    const img = await r.render(ramp(108, 80), [lens]);

    expect(worstOf(img, [[102, 74, 1, 0, 12], [102, 80, 1, 0, 12], [102, 86, 1, 0, 12]])).toBeLessThanOrEqual(4);
  }),

  seam('across a capsule midline', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 30, radius: 30, glass: seamLook };
    const img = await r.render(seamScene, [lens], seamLights);
    let worst = 0;

    for (const x of [60, 90, 120, 150, 180]) worst = Math.max(worst, worstStep(img, x, 60, 0, 1, 40));

    expect(worst).toBeLessThanOrEqual(4);
  }),

  {
    name: 'joins two group members across a gap in a neck with no hole, and leaves an unmarked pair apart',
    async run (r) {
      const pair = (group: number): Lens[] => [solid(80, 80, 36, 30, 12, group), solid(160, 80, 36, 30, 12, group)];
      const joined = await r.render(black, pair(1));
      const apart = await r.render(black, pair(0));

      // The gap spans x 116–124; the straight sides run y 62–98
      expect(darkest(joined, 116, 123, 64, 96)).toBeGreaterThan(200);
      expect(darkest(apart, 117, 122, 0, H - 1)).toBe(0);
      expect(drift(joined, apart, 117, 122)).toBeGreaterThan(200);
      expect(drift(joined, apart, 0, 90) + drift(joined, apart, 150, W - 1)).toBe(0);
    },
  },

  seam('across a merged neck, its ownership line, and where a mate begins to pull', async (r) => {
    const joined = await r.render(seamScene, merging(1), seamLights);
    const lines: Array<[number, number, number, number, number]> = [];

    // Rows across the neck from where each member's pull starts (x 108 and 132), inside the shape at every point
    for (const y of [56, 60, 70, 80, 90, 100, 104]) lines.push([96, y, 1, 0, 48]);
    for (const x of [118, 120, 122]) lines.push([x, 62, 0, 1, 36]);
    expect(worstOf(joined, lines)).toBeLessThanOrEqual(4);
    expect(crease(joined)).toBeLessThanOrEqual(4);

    // Past the join radius the members draw as they do unmarked
    const apart = await r.render(seamScene, merging(0), seamLights);

    expect(drift(joined, apart, 0, 95) + drift(joined, apart, 145, W - 1)).toBeLessThanOrEqual(2);
  }),

  {
    name: 'moves a member by at most 1 in any channel as a mate crosses the join radius',
    async run (r) {
      const lone: Lens = { cx: 70, cy: 80, halfW: 40, halfH: 40, radius: 14, glass: seamLook, group: 1 };
      const mate = (gap: number): Lens => ({ ...lone, cx: 110 + gap + 40 });
      const outside = await r.render(seamScene, [lone, mate(JOIN + 0.1)], seamLights);
      const inside = await r.render(seamScene, [lone, mate(JOIN - 0.1)], seamLights);

      // Up to the middle of the gap; the mate itself moves 0.2 px
      expect(drift(outside, inside, 0, 110 + Math.floor(JOIN / 2))).toBeLessThanOrEqual(1);
    },
  },

  {
    name: 'joins three members in a row, and a member with four neighbors joins the nearest three',
    async run (r) {
      const row = await r.render(black, [solid(54, 80, 30, 26, 10, 1), solid(120, 80, 30, 26, 10, 1), solid(186, 80, 30, 26, 10, 1)]);

      // Gaps at x 84–90 and 150–156, straight sides y 64–96
      expect(darkest(row, 84, 89, 66, 94)).toBeGreaterThan(200);
      expect(darkest(row, 150, 155, 66, 94)).toBeGreaterThan(200);

      // 4 px gaps to the left, right, and top, and 10 px below, the farthest and so the one left out
      const center = solid(120, 80, 24, 18, 6, 1);
      const ring = await r.render(black, [center, solid(68, 80, 24, 18, 6, 1), solid(172, 80, 24, 18, 6, 1), solid(120, 40, 24, 18, 6, 1), solid(120, 126, 24, 18, 6, 1)]);

      expect(darkest(ring, 92, 95, 70, 90)).toBeGreaterThan(200);
      expect(darkest(ring, 144, 147, 70, 90)).toBeGreaterThan(200);
      expect(darkest(ring, 104, 136, 58, 61)).toBeGreaterThan(200);
      expect(darkest(ring, 110, 130, 75, 85)).toBeGreaterThan(200);
      expect(darkest(ring, 110, 130, 121, 131)).toBeGreaterThan(200);
    },
  },

  {
    name: 'fills a neck with the fill its members leave to the lens',
    async run (r) {
      const grey = (): RGB => [90, 90, 90];
      const fill: [number, number, number, number] = [204 / 255, 77 / 255, 51 / 255, 0.7];
      const pair = [{ ...plainPair(1)[0]!, fill }, { ...plainPair(1)[1]!, fill }];
      const img = await r.render(grey, pair);
      const middle = at(img, 80, 80);

      expect(middle).not.toEqual([90, 90, 90]);
      // The neck's middle, x 116–124 in the gap, against a member's middle
      for (let c = 0; c < 3; c++) expect(Math.abs(at(img, 120, 80)[c]! - middle[c]!)).toBeLessThanOrEqual(1);
    },
  },

  {
    name: 'blends two different fills across the ownership line with no step',
    async run (r) {
      const grey = (): RGB => [90, 90, 90];
      const [a, b] = plainPair(1);
      const img = await r.render(grey, [{ ...a!, fill: [100 / 255, 120 / 255, 140 / 255, 1] }, { ...b!, fill: [140 / 255, 100 / 255, 120 / 255, 1] }]);
      let step = 0;

      for (const y of [66, 80, 94]) {
        for (let x = 84; x < 156; x++) for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(at(img, x + 1, y)[c]! - at(img, x, y)[c]!));
      }

      expect(step).toBeLessThanOrEqual(2);
      expect(at(img, 60, 80)).toEqual([100, 120, 140]);
      expect(at(img, 180, 80)).toEqual([140, 100, 120]);
    },
  },

  {
    name: 'draws the rim a host leaves to it as the canvas strokes it',
    async run (r) {
      const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, glass: { bezel: 24 } };
      const canvasGlass: GlassRecord = { ...PLAIN, bezel: 24, rim: 1 };
      const lights = [normalizeLight({ kind: 'directional', angle: 60, elevation: 30, intensity: 1, id: 'key' }), normalizeLight({ kind: 'ambient', intensity: 0.3, id: 'fill' })];
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const key = {};
      const points = { x: Float64Array.of(-80, 80), y: Float64Array.of(-50, 50), length: 2 };
      const bounds = { x: -80, y: -50, w: 160, h: 100 };

      ctx.canvas.width = W;
      ctx.canvas.height = H;
      glassShade(ctx, { key, points, bounds, layoutW: 160, layoutH: 100, glass: canvasGlass, lights, viewX: 120, viewY: 80, extentX: 80, extentY: 50, measured: false, rotation: 0 }, 0);

      const entry = glassShades.get(key)!;
      const k = shadeKey(entry);
      const light: Lit = { dirX: k.dirX, dirY: k.dirY, dirZ: k.dirZ, power: k.power, ambient: k.ambient };
      const fill: [number, number, number, number] = [40 / 255, 50 / 255, 70 / 255, 0.4];
      const scene = (x: number, y: number): RGB => [Math.round((x / W) * 150) + 40, Math.round((y / H) * 150) + 40, 90];
      const left = await r.render(scene, [{ ...lens, fill, rim: rimAlpha(entry, 1) }], light);
      const path = new Path2D();

      expect(entry.rim).toBeTruthy();
      ctx.putImageData(new ImageData(new Uint8ClampedArray(await r.render(scene, [lens], light)), W, H), 0, 0);
      ctx.translate(120, 80);
      path.roundRect(-80, -50, 160, 100, 16);
      paintGlass(ctx, path, points, 'rgb(40, 50, 70)', 0.4, entry, undefined, bounds, 1);

      const painted = ctx.getImageData(0, 0, W, H).data;
      let worst = 0;
      let sum = 0;
      let n = 0;

      for (let i = 0; i < W * H * 4; i += 4) {
        for (let c = 0; c < 3; c++) {
          const d = Math.abs(left[i + c]! - painted[i + c]!);

          worst = Math.max(worst, d);
          sum += d;
          n += d > 0 ? 1 : 0;
        }
      }

      // Measured 13 at most, on the antialiased arc of the corner facing the light; the mean where a value differs is 1.1 in Chromium and 1.65 in WebKit
      expect(worst).toBeLessThanOrEqual(14);
      expect(sum / n).toBeLessThan(2);
    },
  },
];
