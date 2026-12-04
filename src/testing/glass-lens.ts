// The lens fixtures both deep tests run, each against its pass
import { expect } from 'vitest';

import { RestShape, SMOOTHING } from '../core/corner.js';
import type { Quality } from '../resolve/index.js';
import { linear } from '../utilities/color.js';
import { DARK_FLOOR, LIGHT_CEILING } from '../material/glass/fill.js';
import { Outline } from '../material/glass/outline.js';
import { createGlassPass } from '../material/glass/pass-gl.js';
import type { GlassInk, GlassRecord } from '../material/glass/record.js';
import { JOIN, TEXT_FAR, TEXT_NEAR } from '../material/glass/shader/glsl.js';
import { outlineCovered, publishOutline, registerBackdrop, unpublishOutline } from '../material/glass/registry.js';
import type { BackdropApi, BackdropFrame, BackdropLens } from '../material/glass/registry.js';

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
  // Corner smoothing, 0 (circular) when absent
  smoothing?: number;
  // Body px, min x, min y, max x, max y; the whole body when absent
  label?: [number, number, number, number];
  protect?: boolean;
  // Drawn in place of one built from the fields above
  outline?: Outline;
  // The merge group, as the registry would set it
  group?: number;
  // The fill a host leaves to the lens; a nonzero alpha hands over the glare and Fresnel too
  fill?: [number, number, number, number];
  // Hands over the glare and Fresnel with no fill
  handed?: boolean;
  // False to use the record's glare angle; true by default when the light has a direction
  declared?: boolean;
  // False when the ink rule needs no more than the fill's floor, which stops the clamp and the flatten
  guard?: boolean;
  // Null keeps the light under the fill over the brightest bound
  ink?: GlassInk | null;
  opacity?: number;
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
  // Measures the text help TEXT_HELP holds back; skipped while it is off
  help?: boolean;
  run (r: LensRenderer): Promise<void>;
}

// Every look term off, so each fixture turns on only what it measures
const PLAIN: GlassRecord = {
  strength: 0, bezel: 56, ior: 1.5, dispersion: 0, blur: 0, blurEdge: 1, tint: 0, body: 0, fill: 0.1,
  fresnel: 0, fresnelRange: 30, fresnelHardness: 0.2, glare: 0, glareRange: 30, glareHardness: 0.2, glareConvergence: 0.5, glareOpposite: 0.8, glareAngle: 0,
  ink: 'light',
};

// A white key light from `angle` degrees clockwise of up, over white ambient
const lit = (angle: number, elevation: number, power: number, ambient: number): Lit => {
  const raking = Math.cos((elevation * Math.PI) / 180);

  return { dirX: Math.sin((angle * Math.PI) / 180) * raking, dirY: -Math.cos((angle * Math.PI) / 180) * raking, dirZ: Math.sin((elevation * Math.PI) / 180), power, ambient };
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function outlineOf (spec: Lens): Outline {
  const host = document.body.appendChild(document.createElement('div'));
  const o = new Outline(host, host);

  o.captureRect(spec.cx, spec.cy, spec.halfW, spec.halfH, spec.radius, 0, spec.scale?.[0] ?? 1, spec.scale?.[1] ?? 1, spec.smoothing ?? 0);
  o.label = spec.label ?? null;

  // A label region stands for one normal text box; without one, the whole body is text
  const text = spec.label ?? [-spec.halfW, -spec.halfH, spec.halfW, spec.halfH];

  o.texts.set([1, 0, text[0], text[1], text[2], text[3], 0, 0]);
  o.textTexels = 4;
  o.textBounds = [text[0], text[1], text[2], text[3]];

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

/** The frame a host would hand the pass; `done()` removes the owners it made. */
export function lensFrame (lenses: Lens[], light: Lit | null, options: RenderOptions): { frame: BackdropFrame; done: () => void } {
  const frameLenses = lenses.map((spec) => {
    const outline = spec.outline ?? outlineOf(spec);
    const glass = { ...PLAIN, ...spec.glass };
    const l = light ?? { dirX: 0, dirY: 0, dirZ: 0, power: 0, ambient: 0 };

    outline.look = {
      glass, tint: spec.tint ?? [1, 1, 1], protect: spec.protect ?? false,
      dirX: l.dirX, dirY: l.dirY, dirZ: l.dirZ, color: [1, 1, 1], power: l.power, ambient: l.ambient,
      declared: spec.declared ?? Math.hypot(l.dirX, l.dirY) > 1e-6, guard: spec.guard ?? true, ink: spec.ink ?? null, gain: 1,
    };
    outline.fill = spec.fill ?? [0, 0, 0, 0];
    outline.handed = spec.handed ?? outline.fill[3] > 0;

    return { outline, flatten: spec.flatten ?? 0, quality: spec.quality ?? 'low', group: spec.group ?? 0, opacity: spec.opacity ?? 1 };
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

export type Pin = 'none' | 'first' | 'last';

/* Pins one lens and orders the frame as the registry does */
export function pinLenses (frame: BackdropFrame, pin: Pin): void {
  const all = frame.lenses as BackdropLens[];

  if (pin !== 'none' && all.length > 1) all[pin === 'first' ? 0 : all.length - 1]!.pinned = true;
  all.sort((a, b) => Number(!!a.pinned) - Number(!!b.pinned) || a.outline.depth - b.outline.depth);
}

/* Mean absolute difference over every RGB value, and the 99.9th percentile of each pixel's largest channel difference, in bytes */
export function difference (a: Uint8Array, b: Uint8Array): { mean: number; p999: number } {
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

// Refraction alone over a ramp steep around (x0, y0), so a jump in the normal or the depth shows; the Snell profile
// bends about 13× more at the rim than mid-band, so the throw stays low enough that the profile's own curve passes
const refraction = { strength: 20, bezel: 20 };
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
const seamLook = { strength: 40, bezel: 90, fresnel: 0.2, glare: 0.9, tint: 0.5, body: 0.05 };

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

// A bezel deep enough that the push is still large 30 px in, over a ramp gentle enough that it moves the sample far without clipping
const deep = { strength: 60, bezel: 70 };
const gentle = (x0: number, y0: number) => (x: number, y: number): RGB => [clamp(128 + x - x0, 0, 255), clamp(128 + y - y0, 0, 255), clamp(128 + (x - x0 + y - y0) / 2, 0, 255)];
// Rows and columns every `step` px through the box x0–x1, y0–y1, each kept to the run at least 3 px inside a smoothed lens
const inside = (lens: Lens, [x0, x1]: [number, number], [y0, y1]: [number, number], step: number): Array<[number, number, number, number, number]> => {
  const rest = new RestShape();
  const within = (x: number, y: number): boolean => rest.sdf(x + 0.5 - lens.cx, y + 0.5 - lens.cy) < -3;
  const lines: Array<[number, number, number, number, number]> = [];

  rest.set(lens.halfW, lens.halfH, lens.radius, lens.smoothing ?? 0);

  for (let y = y0; y <= y1; y += step) {
    const xs = Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i).filter((x) => within(x, y));
    if (xs.length > 4) lines.push([xs[0]!, y, 1, 0, xs.at(-1)! - xs[0]!]);
  }

  for (let x = x0; x <= x1; x += step) {
    const ys = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).filter((y) => within(x, y));
    if (ys.length > 4) lines.push([x, ys[0]!, 0, 1, ys.at(-1)! - ys[0]!]);
  }

  return lines;
};

const seam = (name: string, run: (r: LensRenderer) => Promise<void>): LensFixture => ({ name: `has no seam on the inner diagonals ${name}`, run });

// Solid white bodies over black, so a hole in a neck shows
const black = (): RGB => [0, 0, 0];
const solid = (cx: number, cy: number, halfW: number, halfH: number, radius: number, group: number): Lens => ({ cx, cy, halfW, halfH, radius, group, tint: [1, 1, 1], glass: { body: 1 } });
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
// Two lit members 8 px apart, the gap at x 116–124, each leaving a fill and its highlights to the lens
const handed = { glass: seamLook, fill: [0.3, 0.3, 0.35, 0.3] as [number, number, number, number] };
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

// Two covered outlines over a registered canvas that reported the same bounds behind both: a 120 × 80 body over a 120 × 40 one,
// or, apart, two 90 × 60 bodies side by side 20 px apart, both padded
async function reported (r: LensRenderer, run: (outline: Outline, small: Outline) => Promise<void>, padding = '0', apart = false): Promise<void> {
  const host = document.body.appendChild(document.createElement('div'));
  const box = (left: number, top: number, width: number, height: number, pad: string): string =>
    `<div style="position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;box-sizing:border-box;padding:${pad};border-radius:12px"><canvas style="display:block;width:100%;height:100%"></canvas></div>`;

  host.innerHTML = `<canvas width="${W}" height="${H}" style="position:fixed;left:0;top:0;width:${W}px;height:${H}px"></canvas>`
    + (apart ? box(20, 50, 90, 60, padding) + box(130, 50, 90, 60, padding) : box(60, 40, 120, 80, padding) + box(60, 120, 120, 40, '0'));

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
    await run(outline, small);
  } finally {
    unpublishOutline(small);
    unpublishOutline(outline);
    handle.unregister();
    host.remove();
  }
}

export const LENS_FIXTURES: readonly LensFixture[] = [
  bend(1),
  bend(0.5),

  {
    name: 'moves the edge by the displacement table, row by row',
    async run (r) {
      const black = (): RGB => [0, 0, 0];
      const solid = { body: 1 };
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
    name: 'draws a continuous corner where its outline lies, at rest and moved by a table',
    async run (r) {
      const black = (): RGB => [0, 0, 0];
      const lens: Lens = { cx: 120, cy: 80, halfW: 90, halfH: 60, radius: 36, tint: [1, 1, 1], glass: { body: 1 }, smoothing: SMOOTHING };
      const wave = (f: number): number => 2.5 * Math.sin(f * Math.PI * 14);
      const rest = new RestShape();

      rest.set(90, 60, 36, SMOOTHING);

      // Each pixel near the outline against the coverage of a dense polyline through the moved rest points
      const worstOff = (img: Uint8Array, move: (f: number) => number): number => {
        const n = 2048;
        const xs = new Float64Array(n);
        const ys = new Float64Array(n);
        const p = { x: 0, y: 0, nx: 0, ny: 0 };

        for (let i = 0; i < n; i++) {
          rest.at(i / n, p);
          xs[i] = p.x + p.nx * move(i / n);
          ys[i] = p.y + p.ny * move(i / n);
        }

        let worst = 0;

        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const bx = x + 0.5 - 120;
            const by = y + 0.5 - 80;

            if (Math.abs(rest.sdf(bx, by)) > 4) continue;

            let best = Infinity;
            let inside = false;

            for (let i = 0, j = n - 1; i < n; j = i++) {
              const dx = xs[i]! - xs[j]!;
              const dy = ys[i]! - ys[j]!;
              const t = clamp(((bx - xs[j]!) * dx + (by - ys[j]!) * dy) / (dx * dx + dy * dy || 1), 0, 1);

              best = Math.min(best, Math.hypot(bx - xs[j]! - t * dx, by - ys[j]! - t * dy));
              if ((ys[j]! > by) !== (ys[i]! > by) && bx < xs[j]! + ((by - ys[j]!) / (ys[i]! - ys[j]!)) * dx) inside = !inside;
            }

            worst = Math.max(worst, Math.abs(at(img, x, y)[0] - 255 * clamp(0.5 + (inside ? best : -best), 0, 1)));
          }
        }

        return worst;
      };

      const still = await r.render(black, [lens]);
      const moved = await r.render(black, [{ ...lens, wobble: wave, samples: 512 }]);
      const round = await r.render(black, [{ ...lens, smoothing: 0 }]);

      expect(worstOff(still, () => 0)).toBeLessThanOrEqual(10);
      expect(worstOff(moved, wave)).toBeLessThanOrEqual(10);
      // The circular corner bulges up to 0.02 × the radius past it
      expect(drift(still, round, 0, W - 1)).toBeGreaterThan(120);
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
    name: 'lights the glare on the side that faces a declared light, or the record angle without one',
    async run (r) {
      const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, handed: true, glass: { bezel: 40, glare: 0.9, glareOpposite: 0 } };
      const grey = (): RGB => [60, 60, 60];

      const right = await r.render(grey, [lens], lit(90, 30, 1, 0.2));
      const below = await r.render(grey, [{ ...lens, declared: false, glass: { ...lens.glass, glareAngle: 180 } }], lit(90, 30, 1, 0.2));
      const both = await r.render(grey, [{ ...lens, glass: { ...lens.glass, glareOpposite: 0.8 } }], lit(90, 30, 1, 0.2));

      expect(at(right, 199, 80)[0]).toBeGreaterThan(160);
      expect(Math.abs(at(right, 41, 80)[0] - 60)).toBeLessThanOrEqual(2);
      expect(at(below, 120, 129)[0]).toBeGreaterThan(160);
      expect(Math.abs(at(below, 120, 31)[0] - 60)).toBeLessThanOrEqual(2);
      expect(at(both, 41, 80)[0]).toBeGreaterThan(100);
      expect(Math.abs(at(right, 120, 80)[0] - 60)).toBeLessThanOrEqual(2);
    },
  },

  {
    name: 'spreads red from blue in a fully frosted bezel when dispersion is on',
    async run (r) {
      const grey = (x: number): RGB => { const v = clamp(128 + (x - 120) * 1.5, 0, 255); return [v, v, v]; };
      const spread = async (dispersion: number): Promise<number> => {
        const img = await r.render(grey, [{ cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, quality: 'medium', glass: { strength: 40, bezel: 30, blur: 4, blurEdge: 1, dispersion } }]);
        let worst = 0;

        for (let x = 172; x <= 197; x++) worst = Math.max(worst, Math.abs(at(img, x, 80)[0] - at(img, x, 80)[2]));

        return worst;
      };

      expect(await spread(0)).toBeLessThanOrEqual(1);
      expect(await spread(20)).toBeGreaterThanOrEqual(8);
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
      const card: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 70, radius: 20, depth: 0, tint: [1, 0, 0], glass: { body: 1 } };
      const opaque: Lens = { cx: 120, cy: 80, halfW: 30, halfH: 20, radius: 8, depth: 1, tint: [0, 0, 1], glass: { body: 1 } };
      const clear: Lens = { ...opaque, glass: {} };

      expect(at(await r.render(white, [opaque, card]), 120, 80)).toEqual([0, 0, 255]);
      // A clear rider shows the card's lens, not the scene
      expect(at(await r.render(white, [card, clear]), 120, 80)).toEqual([255, 0, 0]);
    },
  },

  {
    name: 'flattens luminance under the label by the stated amount and keeps the hue',
    help: true,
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
    help: true,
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
    help: true,
    run: (r) => reported(r, async (outline, small) => {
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

      // With the ink at the fill's floor, the clamp runs and the flatten does not
      expect(at(await r.render(scene, [{ ...lens, protect: true, guard: false }]), 120, 80)).toEqual(at(await r.render(scene, [{ ...lens, protect: true, flatten: 0 }]), 120, 80));

      // Glare on a handed lens stays under the fill over the brightest bound: red 0.68 × 0.7 + 0.1 is 147
      const dim = (): RGB => [51, 26, 77];
      const lit2 = lit(60, 30, 1, 0.3);
      const bright: Lens = { ...lens, flatten: 0, guard: false, fill: [0.1, 0.1, 0.1, 0.3], glass: { bezel: 24, fresnel: 0.2, glare: 0.9 } };
      const peak = (img: Uint8Array): number => {
        let top = 0;

        for (let y = 44; y <= 116; y++) for (let x = 150; x <= 179; x++) top = Math.max(top, at(img, x, y)[0]);

        return top;
      };

      expect(peak(await r.render(dim, [bright], lit2))).toBeGreaterThan(160);
      expect(peak(await r.render(dim, [{ ...bright, protect: true }], lit2))).toBeLessThanOrEqual(149);

      // Under light ink the glare climbs past that cap to the ink's own limit, and every pixel still holds 4.5:1
      const brightest = (img: Uint8Array): number => {
        let top = 0;

        for (let y = 44; y <= 116; y++) for (let x = 150; x <= 179; x++) top = Math.max(top, lumOf(at(img, x, y)));

        return top;
      };
      const capped = brightest(await r.render(dim, [{ ...bright, protect: true }], lit2));
      const inked = brightest(await r.render(dim, [{ ...bright, protect: true, ink: 'light' }], lit2));

      expect(inked).toBeGreaterThan(capped + 0.01);
      expect(1.05 / (inked + 0.05)).toBeGreaterThanOrEqual(4.5);
      // Dark ink gains contrast from any brightening, so its glare is left as drawn
      expect(peak(await r.render(dim, [{ ...bright, protect: true, ink: 'dark' }], lit2))).toBeGreaterThan(160);

      // Green clamped to its brightest bound on a small body's flat top
      const green = (x: number, y: number): RGB => (Math.abs(x - 120) <= 1 && Math.abs(y - 140) <= 1 ? [51, 200, 255] : [51, 26, 77]);

      expect(at(await r.render(green, [{ ...lens, outline: small, flatten: 0, protect: true, glass: { bezel: 4 } }]), 120, 140)[1]).toBeLessThanOrEqual(118);
    }),
  },

  {
    name: "holds the ink's limit on the final pixel while the fill eases, and keeps it to its own body in a merge",
    help: true,
    run: (r) => reported(r, async (outline, small) => {
      const lens: Lens = { cx: 60, cy: 40, halfW: 60, halfH: 40, radius: 12, flatten: 0, guard: false, glass: { bezel: 4 }, outline };
      // An eased fill still short of its target: the pixel itself holds the ink's limit, light ink under, dark ink over
      const hot = (): RGB => [173, 117, 255];
      const easing: Lens = { ...lens, flatten: 0, guard: false, fill: [0.1, 0.1, 0.1, 0.05] };

      // Inside the antialiased rim, where the page under the lens's partial cover shows through
      const extreme = (img: Uint8Array, pick: (a: number, b: number) => number, from: number): number => {
        let out = from;

        for (let y = 46; y <= 114; y++) for (let x = 66; x <= 174; x++) out = pick(out, lumOf(at(img, x, y)));

        return out;
      };

      expect(extreme(await r.render(hot, [{ ...easing, protect: true, ink: 'light' }]), Math.max, 0)).toBeLessThanOrEqual(LIGHT_CEILING + 0.002);
      expect(extreme(await r.render(() => [0, 0, 0], [{ ...easing, protect: true, ink: 'dark' }]), Math.min, 1)).toBeGreaterThanOrEqual(DARK_FLOOR - 0.002);

      // Merged with an unprotected member, the limit holds the guarded body and stops at its edge
      const pair = async (): Promise<Uint8Array> => r.render(hot, [
        { ...easing, protect: true, ink: 'light', group: 1 },
        { ...easing, outline: small, protect: false, ink: 'light', group: 1 },
      ]);

      // The unpadded boxes' regions, which end where they meet
      expect(outline.label).toEqual([-60, -40, 60, 40]);

      const mixed = await pair();

      expect(lumOf(at(mixed, 120, 70))).toBeLessThanOrEqual(LIGHT_CEILING + 0.002);
      expect(lumOf(at(mixed, 120, 150))).toBeGreaterThan(LIGHT_CEILING + 0.02);
    }),
  },

  ...([['0', 119], ['10px', 109]] as const).map(([padding, end]): LensFixture => ({
    name: `merges a light-ink and a dark-ink member, each label holding its own ink's limit alone, ${padding === '0' ? 'where the two label boxes touch' : 'with label boxes apart'}`,
    help: true,
    run: (r) => reported(r, async (outline, small) => {
      const base: Lens = { cx: 60, cy: 40, halfW: 60, halfH: 40, radius: 12, flatten: 0, guard: false, glass: { bezel: 4 }, fill: [0.1, 0.1, 0.1, 0.05], protect: true, group: 1 };
      // The top label runs to y 120 (touching) or 110, and the bottom one is the small body's box, y 120–160
      const extreme = (img: Uint8Array, pick: (a: number, b: number) => number, from: number, y0: number, y1: number): number => {
        let out = from;

        for (let y = y0; y <= y1; y++) for (let x = 76; x <= 164; x++) out = pick(out, lumOf(at(img, x, y)));

        return out;
      };

      expect(small.label).toEqual([-60, -20, 60, 20]);

      for (const grey of [26, 200]) {
        const scene = (): RGB => [grey, grey, grey];
        const img = await r.render(scene, [{ ...base, outline, ink: 'light' }, { ...base, outline: small, ink: 'dark' }]);

        expect(extreme(img, Math.max, 0, 56, end), `light label over ${grey}`).toBeLessThanOrEqual(LIGHT_CEILING + 0.002);
        expect(extreme(img, Math.min, 1, 121, 150), `dark label over ${grey}`).toBeGreaterThanOrEqual(DARK_FLOOR - 0.002);
      }
    }, padding),
  })),

  {
    name: "holds a light-ink member's ceiling inside its label at full strength, beside a same-ink or an opposite-ink mate 20 px away",
    help: true,
    run: (r) => reported(r, async (left, right) => {
      const white = (): RGB => [255, 255, 255];
      const base: Lens = { cx: 0, cy: 0, halfW: 45, halfH: 30, radius: 12, flatten: 0, guard: false, glass: { bezel: 4 }, fill: [0.1, 0.1, 0.1, 0.05], protect: true, group: 1 };
      // The padding leaves the left member's label region at x 35–95 and y 65–95
      const brightest = (img: Uint8Array): number => {
        let top = 0;

        for (let y = 66; y <= 94; y++) for (let x = 36; x <= 94; x++) top = Math.max(top, lumOf(at(img, x, y)));

        return top;
      };

      expect(left.label).toEqual([-30, -15, 30, 15]);

      for (const mate of ['light', 'dark'] as const) {
        const img = await r.render(white, [{ ...base, outline: left, ink: 'light' }, { ...base, outline: right, ink: mate }]);

        expect(brightest(img), `beside a ${mate}-ink mate`).toBeLessThanOrEqual(LIGHT_CEILING + 0.002);
      }
    }, '15px', true),
  },

  {
    name: 'leaves no dark ring around a lone dark-ink label, where the region fades out',
    run: (r) => reported(r, async (outline) => {
      const dim = (): RGB => [40, 30, 60];
      // Glare that reaches 30 px in at full strength, so it lights the region's edge
      const glass = { bezel: 40, fresnel: 1, fresnelRange: 100, fresnelHardness: 0.6, glare: 1, glareRange: 100, glareHardness: 0.6 };
      const lens: Lens = { cx: 60, cy: 40, halfW: 60, halfH: 40, radius: 12, flatten: 0, guard: false, outline, ink: 'dark', fill: [0.1, 0.1, 0.1, 0.1], glass };
      const lights = lit(60, 30, 1, 0.3);
      const kept = await r.render(dim, [{ ...lens, protect: true }], lights);
      const loose = await r.render(dim, [lens], lights);
      let worst = 0;

      // The ring 0.5–2 px past the label region, x 90–150 and y 60–100; dark ink's guard only brightens
      for (let y = 58; y <= 102; y++) {
        for (let x = 88; x <= 152; x++) {
          const out = Math.max(90 - x, x - 150, 60 - y, y - 100);

          if (out >= 0 && out <= 2) worst = Math.max(worst, lumOf(at(loose, x, y)) - lumOf(at(kept, x, y)));
        }
      }

      expect(worst).toBeLessThanOrEqual(0.002);
    }, '20px 30px'),
  },

  {
    name: "holds the ink's limit only around the text, fading it out from TEXT_NEAR to TEXT_FAR px past it",
    help: true,
    run: (r) => reported(r, async (outline) => {
      const hot = (): RGB => [173, 117, 255];
      const lens: Lens = { cx: 60, cy: 40, halfW: 60, halfH: 40, radius: 12, flatten: 0, guard: false, glass: { bezel: 4 }, outline, protect: true, ink: 'light', fill: [0.1, 0.1, 0.1, 0.05] };
      const img = await r.render(hot, [lens]);
      let inside = 0;

      // The padding leaves the label region at x 90–150 and y 60–100
      for (let y = 61; y <= 98; y++) for (let x = 91; x <= 148; x++) inside = Math.max(inside, lumOf(at(img, x, y)));

      expect(outline.label).toEqual([-30, -20, 30, 20]);
      expect(inside).toBeLessThanOrEqual(LIGHT_CEILING + 0.002);
      expect(lumOf(at(img, 89 - TEXT_FAR, 80))).toBeGreaterThan(LIGHT_CEILING + 0.02);
      expect(lumOf(at(img, 90 - TEXT_NEAR, 80)), 'held inside TEXT_NEAR').toBeLessThanOrEqual(LIGHT_CEILING + 0.002);
      expect(lumOf(at(img, 89 - TEXT_FAR, 80)), 'free past TEXT_FAR').toBeCloseTo(lumOf(at(img, 80 - TEXT_FAR, 80)), 2);
    }, '20px 30px'),
  },

  seam('on a plain rounded rect', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 60, radius: 14, glass: seamLook };

    expect(crossings(await r.render(seamScene, [lens], seamLights), lens)).toBeLessThanOrEqual(4);
  }),

  seam('with a displacement table', async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 60, radius: 14, glass: seamLook, wobble: (f) => 3 * Math.sin(f * Math.PI * 10) };

    expect(crossings(await r.render(seamScene, [lens], seamLights), lens)).toBeLessThanOrEqual(4);
  }),

  ...[0, 3].map((amp) => seam(`across a continuous corner and the edges of its quadrant${amp ? ' with a displacement table' : ''}`, async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 60, radius: 30, smoothing: SMOOTHING, glass: seamLook, wobble: amp ? (f) => amp * Math.sin(f * Math.PI * 10) : undefined };
    const img = await r.render(seamScene, [lens], seamLights);
    const rest = new RestShape();
    let worst = crossings(img, lens);

    rest.set(100, 60, 30, SMOOTHING);

    // Across the lines where each corner's quadrant ends, from just inside the rim to past the arc's center
    for (const [sx, sy] of [[1, -1], [-1, 1], [1, 1], [-1, -1]] as const) {
      for (const depth of [4, 12, 22, 32, 44]) {
        worst = Math.max(worst, worstStep(img, 120 + sx * (rest.ax - 10), 80 + sy * (60 - depth), sx, 0, 20));
        worst = Math.max(worst, worstStep(img, 120 + sx * (100 - depth), 80 + sy * (rest.ay - 10), 0, sy, 20));
      }
    }

    expect(worst).toBeLessThanOrEqual(4);
  })),

  seam('across an asymmetric continuous corner, whose two transitions differ', async (r) => {
    // 200 × 64 at radius 28 turns π/4 into the top and about 0.22 into the side; the cubics' regions meet off the arc's middle ray
    const lens: Lens = { cx: 120, cy: 80, halfW: 100, halfH: 32, radius: 28, smoothing: SMOOTHING, glass: deep };
    const img = await r.render(gentle(185, 80), [lens]);

    expect(worstOf(img, inside(lens, [174, 200], [60, 100], 1))).toBeLessThanOrEqual(4);
  }),

  seam("where a short body's continuous corner begins", async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 30, radius: 16, smoothing: SMOOTHING, glass: deep };
    const img = await r.render(gentle(173, 75), [lens]);
    const rest = new RestShape();

    rest.set(80, 30, 16, SMOOTHING);

    // Rows across x = 120 + ax, where the top right quadrant begins, deeper than the corner's radius
    const lines = [70, 72, 74, 76, 78].map((y): [number, number, number, number, number] => [Math.round(120 + rest.ax) - 6, y, 1, 0, 12]);

    expect(worstOf(img, lines)).toBeLessThanOrEqual(4);
  }),

  seam("where a short body's continuous corner begins, with the top side at rest and the right side moved out 4 px", async (r) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 30, radius: 16, smoothing: SMOOTHING, samples: 1024, glass: deep, wobble: rightSide(80, 30, 16, 4) };
    const img = await r.render(gentle(173, 75), [lens]);
    const rest = new RestShape();

    rest.set(80, 30, 16, SMOOTHING);

    // Rows across x = 120 + ax from 5 to 21 px deep, where the corner's blended offset leans toward the right side's
    const lines = [55, 59, 63, 67, 71].map((y): [number, number, number, number, number] => [Math.round(120 + rest.ax) - 6, y, 1, 0, 12]);

    expect(worstOf(img, lines)).toBeLessThanOrEqual(4);
  }),

  seam('through a square corner whose two sides move apart', async (r) => {
    // The right side moves in 3 px and the bottom stays, so the nearest side changes where the offsets differ
    const lens: Lens = { cx: 120, cy: 80, halfW: 20, halfH: 20, radius: 0, glass: refraction, wobble: (f) => (f >= 0.25 && f < 0.5 ? -3 : 0) };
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
    const lens: Lens = { cx: 120, cy: 80, halfW: 25, halfH: 15, radius: 5, scale: [4, 1], glass: { strength: 40, bezel: 15 } };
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

      // The gap spans x 116–124; the straight sides run y 62–98, and past JOIN from the other member nothing moves
      expect(darkest(joined, 116, 123, 64, 96)).toBeGreaterThan(200);
      expect(darkest(apart, 117, 122, 0, H - 1)).toBe(0);
      expect(drift(joined, apart, 117, 122)).toBeGreaterThan(200);
      expect(drift(joined, apart, 0, Math.floor(116 - JOIN)) + drift(joined, apart, Math.ceil(124 + JOIN), W - 1)).toBe(0);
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

    expect(drift(joined, apart, 0, Math.floor(116 - JOIN)) + drift(joined, apart, Math.ceil(124 + JOIN), W - 1)).toBeLessThanOrEqual(2);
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

      // Members at opacity 1 and 0.4 meet with no step either
      const faded = await r.render(grey, [{ ...a!, fill: [1, 1, 1, 1] }, { ...b!, fill: [1, 1, 1, 1], opacity: 0.4 }]);
      let fade = 0;

      for (const y of [66, 80, 94]) for (let x = 84; x < 156; x++) fade = Math.max(fade, Math.abs(at(faded, x + 1, y)[0]! - at(faded, x, y)[0]!));

      expect(fade).toBeLessThanOrEqual(3);
    },
  },

  {
    name: 'draws the glare and Fresnel only while a host hands them over, under the host opacity',
    async run (r) {
      const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, glass: { bezel: 24, fresnel: 0.2, glare: 0.9 } };
      const grey = (): RGB => [60, 60, 60];
      const light = lit(60, 30, 1, 0.3);
      const kept = await r.render(grey, [lens], light);
      const shown = await r.render(grey, [{ ...lens, handed: true }], light);

      expect(Math.abs(at(kept, 199, 80)[0] - 60)).toBeLessThanOrEqual(2);
      expect(at(shown, 199, 80)[0]).toBeGreaterThan(120);

      // At ior 1 the bezel bends nothing and still takes light; at full reach the light fades past the band with no ring
      const flat = await r.render(grey, [{ ...lens, handed: true, glass: { ...lens.glass, ior: 1 } }], light);
      const wide = await r.render(grey, [{ ...lens, handed: true, glass: { ...lens.glass, fresnelRange: 100, glareRange: 100 } }], light);
      let ring = 0;

      // The band's inner edge is at x 176
      for (let x = 160; x < 178; x++) ring = Math.max(ring, Math.abs(at(wide, x + 1, 80)[0] - at(wide, x, 80)[0]));

      expect(at(flat, 199, 80)[0]).toBeGreaterThan(120);
      expect(ring).toBeLessThanOrEqual(12);

      const white = (): RGB => [255, 255, 255];
      const red: Lens = { ...lens, tint: [1, 0, 0], glass: { body: 1 } };
      const half = at(await r.render(white, [{ ...red, opacity: 0.5 }]), 120, 80);

      expect(half[0]).toBeGreaterThanOrEqual(253);
      expect(Math.abs(half[1] - 128)).toBeLessThanOrEqual(3);
    },
  },
];
