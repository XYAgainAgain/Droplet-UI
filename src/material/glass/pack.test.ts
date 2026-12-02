import { afterEach, describe, expect, test } from 'vitest';

import type { Quality } from '../../resolve/index.js';
import { Outline } from './outline.js';
import type { GlassLook } from './outline.js';
import { LENS_STRIDE, LENS_TAPS, LensPack } from './pack.js';
import { createGlassPass } from './pass-gl.js';
import { LAGOON, SMOKED } from './record.js';
import type { GlassRecord } from './record.js';
import type { BackdropFrame, BackdropLens } from './registry.js';
import { JOIN, LENS_VEC4S, MATE_CAP } from './shader/glsl.js';

// Float offsets in one packed lens; the shader reads uLens[i] as floats 4i to 4i + 3
const LAYOUT = {
  inverse:    0, // 2×2 map, canvas uv → body px, row-major
  center:     4, // the body's center in canvas uv
  css:        6, // the canvas rect's CSS px size
  half:       8, // halfW, halfH, body px
  radius:     10,
  bezel:      11, // body px clamped to half the short side, then scaled as the body is
  strength:   12,
  ior:        13,
  dispersion: 14, // 0 at low
  blur:       15, // CSS px, 0 at low
  tint:       16, // rgb, sRGB-encoded
  tintAmount: 19,
  body:       20,
  through:    21,
  glow:       22,
  rim:        23,
  power:      24,
  flatten:    25,
  count:      26, // table samples, 0 for a plain rect
  row:        27, // the table row, and the frame index
  light:      28, // toward the key light: x, y on screen, z toward the viewer
  perimeter:  31,
  color:      32,
  rimWidth:   35, // CSS px, 0 with no bezel
  specPeak:   36,
  rimPeak:    37,
  reach:      38, // CSS px from the center to the far edge along the light
  ambient:    39,
  taps:       40,
  meanIndex:  41, // the texel of the mean texture
  meanHalf:   42, // the flat top's half size, body px
  forward:    44, // 2×2 map, body px → canvas uv, row-major
  darkest:    48, // the reported bounds, sRGB-encoded
  protect:    51, // 1 when the lens clamps into them
  brightest:  52,
  gain:       55,
  mates:      56, // the mate count, then 4 vec4s per mate: inverse; center, halfW, halfH; radius, count, row, perimeter; fill
  fill:       108, // the fill the host left to the lens, sRGB-encoded, then alpha
  rims:       112, // the canvas rim alphas the hosts left to the lens: this lens's, then each mate's
  box:        LENS_VEC4S * 4, // the draw box in canvas uv: min u, min v, max u, max v
} as const;

const hosts: Element[] = [];

// A light from the right at 30° elevation
const lookOf = (glass: Readonly<GlassRecord>): GlassLook => ({
  glass, tint: [0.2, 0.4, 0.8], protect: true,
  dirX: Math.cos(Math.PI / 6), dirY: 0, dirZ: 0.5, color: [1, 0.9, 0.8],
  power: 1, ambient: 0.4, rimPeak: 0.5, specPeak: 0.3, gain: 0.75,
});

function outline (cx: number, cy: number, halfW: number, halfH: number, radius: number, glass: Readonly<GlassRecord> = SMOKED): Outline {
  const host = document.body.appendChild(document.createElement('div'));
  const o = new Outline(host, host);

  hosts.push(host);
  o.captureRect(cx, cy, halfW, halfH, radius);
  o.rect = new DOMRect(10, 20, 400, 300);
  o.frameW = 400;
  o.frameH = 300;
  o.look = lookOf(glass);

  return o;
}

function frameOf (lenses: BackdropLens[]): BackdropFrame {
  return { lenses, lights: null, lensScale: 1, quality: 'high', dirty: true, rect: new DOMRect(10, 20, 400, 300), dt: 16, now: 0 };
}

const lens = (o: Outline, flatten = 0.5, quality: Quality = 'high'): BackdropLens => ({ outline: o, flatten, quality });

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

describe('LensPack', () => {
  test('lays out one lens as the shader reads it', () => {
    const o = outline(200, 150, 80, 40, 12, { ...SMOKED, bezel: 56 });
    const pack = new LensPack();

    expect(LENS_STRIDE).toBe(LENS_VEC4S * 4 + 4);
    expect(pack.pack(frameOf([lens(o)]))).toBe(true);
    expect(pack.count).toBe(1);

    const d = pack.data;
    const at = (key: keyof typeof LAYOUT, i = 0): number => d[LAYOUT[key] + i]!;

    // The canvas and the frame share one origin offset, so the center is at frame px / canvas size
    expect(at('center')).toBeCloseTo(200 / 400, 6);
    expect(at('center', 1)).toBeCloseTo(150 / 300, 6);
    expect([at('css'), at('css', 1)]).toEqual([400, 300]);
    expect([at('half'), at('half', 1), at('radius')]).toEqual([80, 40, 12]);
    expect(at('bezel')).toBe(40);
    expect(at('rimWidth')).toBeCloseTo(40 * 0.06, 5);
    expect([at('meanHalf'), at('meanHalf', 1)]).toEqual([40, 20]);

    const [i0, i1, i2, i3] = [at('inverse'), at('inverse', 1), at('inverse', 2), at('inverse', 3)];
    const [f0, f1, f2, f3] = [at('forward'), at('forward', 1), at('forward', 2), at('forward', 3)];

    expect(i0 * f0 + i1 * f2).toBeCloseTo(1, 5);
    expect(i0 * f1 + i1 * f3).toBeCloseTo(0, 5);
    expect(i2 * f0 + i3 * f2).toBeCloseTo(0, 5);
    expect(i2 * f1 + i3 * f3).toBeCloseTo(1, 5);

    expect(at('strength')).toBe(SMOKED.strength);
    expect(at('ior')).toBe(SMOKED.ior);
    expect(at('dispersion')).toBeCloseTo(SMOKED.dispersion, 6);
    expect(at('blur')).toBe(SMOKED.blur);
    expect([at('tint'), at('tint', 1), at('tint', 2)].map((v) => +v.toFixed(5))).toEqual([0.2, 0.4, 0.8]);
    expect(at('tintAmount')).toBe(SMOKED.tint);
    expect(at('flatten')).toBe(0.5);
    expect([at('count'), at('row'), at('meanIndex')]).toEqual([0, 0, 0]);
    expect(at('taps')).toBe(LENS_TAPS.high);
    expect(at('power')).toBe(1);
    expect(at('ambient')).toBeCloseTo(0.4, 6);
    expect([at('rimPeak'), at('specPeak'), at('gain')].map((v) => +v.toFixed(5))).toEqual([0.5, 0.3, 0.75]);

    expect(at('light')).toBeCloseTo(Math.cos(Math.PI / 6), 5);
    expect(at('light', 1)).toBeCloseTo(0, 5);
    expect(at('light', 2)).toBeCloseTo(0.5, 5);
    expect(at('reach')).toBeCloseTo(80, 4);
    // No report behind an uncovered outline, so no clamp
    expect(at('protect')).toBe(0);

    expect(at('box')).toBeCloseTo((120 - 2) / 400, 5);
    expect(at('box', 1)).toBeCloseTo((110 - 2) / 300, 5);
    expect(at('box', 2)).toBeCloseTo((280 + 2) / 400, 5);
    expect(at('box', 3)).toBeCloseTo((190 + 2) / 300, 5);
  });

  test('a rotated, scaled body turns the light and scales the bezel and rim, within the scaled half sizes and the bezel', () => {
    const o = outline(200, 150, 80, 40, 12, { ...SMOKED, bezel: 20 });
    const pack = new LensPack();

    o.captureRect(200, 150, 80, 40, 12, Math.PI / 2, 2, 2);
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.light]).toBeCloseTo(0, 5);
    expect(pack.data[LAYOUT.light + 1]).toBeCloseTo(Math.cos(Math.PI / 6), 5);
    expect(pack.data[LAYOUT.bezel]).toBeCloseTo(40, 4);
    expect(pack.data[LAYOUT.rimWidth]).toBeCloseTo(20 * 0.06 * 2, 4);

    o.look = lookOf({ ...SMOKED, bezel: 0 });
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.rimWidth]).toBe(0);

    o.look = lookOf({ ...SMOKED, bezel: 0.5 });
    o.captureRect(200, 150, 80, 40, 12);
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.rimWidth]).toBeCloseTo(0.5, 5);

    // A mean scale of 2 would make the bezel 60 CSS px against a scaled half height of 30
    o.look = lookOf({ ...SMOKED, bezel: 30 });
    o.captureRect(200, 150, 40, 30, 8, 0, 4, 1);
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.bezel]).toBeCloseTo(30, 4);
  });

  test('low quality drops blur and dispersion; medium and high set the tap count', () => {
    const o = outline(200, 150, 80, 40, 12);
    const pack = new LensPack();

    for (const quality of ['low', 'medium', 'high'] as const) {
      pack.pack(frameOf([lens(o, 0, quality)]));
      expect(pack.data[LAYOUT.taps]).toBe(LENS_TAPS[quality]);
      expect(pack.data[LAYOUT.blur]).toBe(quality === 'low' ? 0 : SMOKED.blur);
      expect(pack.data[LAYOUT.dispersion]! > 0).toBe(quality !== 'low');
    }

    expect(LENS_TAPS.medium).toBeGreaterThanOrEqual(6);
    expect(LENS_TAPS.high).toBeLessThanOrEqual(12);
  });

  test('skips what it cannot draw, keeps frame order, and lets go of outlines on an invalid frame', () => {
    const a = outline(100, 100, 40, 30, 8);
    const b = outline(250, 120, 50, 30, 8, LAGOON);
    const unmeasured = outline(50, 50, 20, 20, 4);
    const unlooked = outline(300, 200, 20, 20, 4);
    const detached = outline(300, 100, 20, 20, 4);

    unmeasured.rect = null;
    unlooked.look = null;
    detached.owner.remove();
    b.depth = 1;

    const pack = new LensPack();

    pack.pack(frameOf([lens(a), lens(unmeasured), lens(unlooked), lens(detached), lens(b)]));
    expect(pack.count).toBe(2);
    expect(pack.outlines.slice(0, 2)).toEqual([a, b]);
    expect([...pack.depths.slice(0, 2)]).toEqual([0, 1]);
    expect(pack.data[LENS_STRIDE + LAYOUT.strength]).toBe(LAGOON.strength);
    expect(pack.data[LENS_STRIDE + LAYOUT.row]).toBe(1);

    pack.pack(frameOf([lens(a), lens(b)]), 1);
    expect(pack.outlines.slice(0, 2)).toEqual([a, null]);

    expect(pack.pack({ ...frameOf([lens(a)]), rect: null })).toBe(false);
    expect(pack.count).toBe(0);
    expect(pack.outlines.every((o) => o === null)).toBe(true);
  });

  test('draws only inside the clip, and skips a lens with nothing left there', () => {
    const o = outline(200, 150, 80, 40, 12);
    const pack = new LensPack();

    pack.pack(frameOf([{ ...lens(o), clip: { x: 150, y: 100, width: 50, height: 300 } }]));
    expect(pack.count).toBe(1);
    expect([...pack.data.subarray(LAYOUT.box, LAYOUT.box + 4)].map((v) => +v.toFixed(5))).toEqual([150 / 400, 108 / 300, 200 / 400, 192 / 300].map((v) => +v.toFixed(5)));

    pack.pack(frameOf([{ ...lens(o), clip: { x: 120, y: 110, width: 100, height: 80 } }]));
    expect([...pack.data.subarray(LAYOUT.box, LAYOUT.box + 4)].map((v) => +v.toFixed(5)), 'a side the clip leaves alone keeps its pad').toEqual([118 / 400, 108 / 300, 220 / 400, 192 / 300].map((v) => +v.toFixed(5)));

    pack.pack(frameOf([{ ...lens(o), clip: { x: 0, y: 0, width: 50, height: 50 } }, { ...lens(o), clip: { x: 150, y: 100, width: 0, height: 50 } }]));
    expect(pack.count).toBe(0);
    expect(pack.outlines[0]).toBeNull();
  });

  test('writes up to three group members within reach as mates, nearest first, and grows the draw box by the neck', () => {
    const o = outline(200, 150, 30, 20, 6);
    const right = outline(265, 150, 30, 20, 6);
    const left = outline(130, 150, 30, 20, 6, LAGOON);
    const below = outline(200, 205, 30, 20, 6);
    const above = outline(200, 90, 30, 20, 6);
    const deeper = outline(200, 150, 10, 10, 4);
    const unlooked = outline(232, 150, 1, 1, 0);
    const stranger = outline(233, 150, 2, 2, 0);
    const pack = new LensPack();
    const grouped = (x: Outline, group = 7): BackdropLens => ({ ...lens(x), group });
    const mate = (i: number, m: number, key: keyof typeof LAYOUT): number => pack.data[i * LENS_STRIDE + LAYOUT.mates + 4 + 16 * m + ({ inverse: 0, center: 4, half: 6, radius: 8, count: 9, row: 10, perimeter: 11 } as Record<string, number>)[key]!]!;

    deeper.depth = 1;
    unlooked.look = null;
    pack.pack(frameOf([grouped(above), grouped(o), grouped(left), grouped(below), grouped(right), grouped(deeper), grouped(unlooked), grouped(stranger, 8)]));
    expect(pack.count).toBe(7);
    expect(MATE_CAP).toBe(3);

    // Gaps of 5, 10, 15, and 20 CSS px: the farthest of the four drops
    expect(pack.data[1 * LENS_STRIDE + LAYOUT.mates]).toBe(3);
    expect([0, 1, 2].map((m) => mate(1, m, 'row'))).toEqual([4, 2, 3]);
    expect(mate(1, 0, 'center')).toBeCloseTo(265 / 400, 6);
    expect(mate(1, 1, 'half')).toBe(30);
    expect(mate(1, 1, 'radius')).toBe(6);
    for (const key of ['inverse', 'center'] as const) {
      for (let k = 0; k < (key === 'inverse' ? 4 : 2); k++) expect(pack.data[LENS_STRIDE + LAYOUT.mates + 4 + 16 + LAYOUT[key] + k]).toBe(pack.data[2 * LENS_STRIDE + LAYOUT[key] + k]);
    }

    // Three mates sink the field at most 6 + 3.375 + 2.228 CSS px below the nearest member's
    const neck = 6 + 18 ** 2 / 96 + (24 - 6 - 18 ** 2 / 96) ** 2 / 96;

    expect(pack.data[LENS_STRIDE + LAYOUT.box]).toBeCloseTo((170 - 2 - neck) / 400, 5);
    expect(pack.data[LENS_STRIDE + LAYOUT.box + 3]).toBeCloseTo((170 + 2 + neck) / 300, 5);
    // Another depth or another group is never a mate; diagonal gaps count by their length (20, 20.6, and 22.4 CSS px)
    expect(pack.data[5 * LENS_STRIDE + LAYOUT.mates]).toBe(0);
    expect(pack.data[6 * LENS_STRIDE + LAYOUT.mates]).toBe(0);
    expect([0, 1, 2].map((m) => mate(0, m, 'row'))).toEqual([1, 4, 2]);
  });

  test('a mate counts only while the gap is under the join radius, and a lone lens packs as it does with no group', () => {
    const o = outline(100, 150, 30, 20, 6);
    const other = outline(160 + JOIN, 150, 30, 20, 6);
    const pack = new LensPack();

    pack.pack(frameOf([lens(o), lens(other)]));

    const alone = pack.data.slice(0, LENS_STRIDE);

    pack.pack(frameOf([{ ...lens(o), group: 3 }, { ...lens(other), group: 3 }]));
    expect([...pack.data.subarray(0, LENS_STRIDE)]).toEqual([...alone]);

    const near = outline(160 + JOIN - 0.1, 150, 30, 20, 6);

    pack.pack(frameOf([{ ...lens(o), group: 3 }, { ...lens(near), group: 3 }]));
    expect(pack.data[LAYOUT.mates]).toBe(1);
    expect(pack.data[LENS_STRIDE + LAYOUT.mates]).toBe(1);

    pack.pack(frameOf([lens(o), lens(near)]));
    expect([...pack.data.subarray(LAYOUT.mates, LAYOUT.box)].every((v) => v === 0)).toBe(true);
  });

  test('writes the fill and rim a host left to the lens, for itself and into each mate slot', () => {
    const o = outline(100, 150, 30, 20, 6);
    const near = outline(170, 150, 30, 20, 6);
    const pack = new LensPack();

    o.fill = [0.2, 0.4, 0.6, 0.5];
    o.rim = 0.3;
    near.fill = [1, 0.5, 0, 0.25];
    near.rim = 0.1;
    pack.pack(frameOf([{ ...lens(o), group: 3 }, { ...lens(near), group: 3 }]));

    expect(o.mates).toBe(1);
    expect(near.mates).toBe(1);
    expect([...pack.data.subarray(LAYOUT.fill, LAYOUT.fill + 4)]).toEqual([...new Float32Array([0.2, 0.4, 0.6, 0.5])]);
    expect([...pack.data.subarray(LAYOUT.mates + 4 + 12, LAYOUT.mates + 4 + 16)]).toEqual([1, 0.5, 0, 0.25]);
    expect([...pack.data.subarray(LAYOUT.rims, LAYOUT.rims + 2)]).toEqual([...new Float32Array([0.3, 0.1])]);
    expect(pack.data[LENS_STRIDE + LAYOUT.rims + 1]).toBeCloseTo(0.3, 6);

    // A lens alone keeps the fill its host still leaves to it, which the shader draws until the host paints it again
    pack.pack(frameOf([lens(o)]));
    expect(o.mates).toBe(0);
    expect(pack.data[LAYOUT.fill + 3]).toBe(0.5);

    o.fill = [0, 0, 0, 0];
    o.rim = 0;
    pack.pack(frameOf([lens(o)]));
    expect([...pack.data.subarray(LAYOUT.mates, LAYOUT.box)].every((v) => v === 0)).toBe(true);
  });

  test('grows by doubling, then allocates nothing per frame', () => {
    const lenses = Array.from({ length: 5 }, (_, i) => lens(outline(60 + i * 60, 150, 25, 25, 6)));
    const pack = new LensPack();
    const frame = frameOf(lenses);

    pack.pack(frame);
    expect(pack.count).toBe(5);
    expect(pack.data.length).toBe(LENS_STRIDE * 8);

    const data = pack.data;
    const made: string[] = [];
    const real = { Float32Array, Float64Array, Int32Array };

    // Counts every typed-array construction while the spies sit on the globals
    for (const name of Object.keys(real) as Array<keyof typeof real>) {
      globalThis[name] = new Proxy(real[name], {
        construct (target, args) {
          made.push(name);
          return Reflect.construct(target, args);
        },
      }) as never;
    }

    try {
      for (let i = 0; i < 100; i++) pack.pack(frame);
    } finally {
      Object.assign(globalThis, real);
    }

    expect(made).toEqual([]);
    expect(pack.data).toBe(data);
  });
});

describe('the WebGL2 pass', () => {
  test('compiles, links, draws, holds a still frame, and rebuilds after a restore', (ctx) => {
    const canvas = document.createElement('canvas');

    canvas.width = 64;
    canvas.height = 48;

    const gl = canvas.getContext('webgl2');

    if (!gl) {
      console.warn('skipped: this headless engine gives no WebGL2 context');
      ctx.skip();
      return;
    }

    const scene = gl.createTexture()!;

    gl.bindTexture(gl.TEXTURE_2D, scene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 64, 48, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(64 * 48 * 4).fill(128));

    const o = outline(32, 24, 20, 14, 6);

    o.rect = new DOMRect(0, 0, 64, 48);
    o.frameW = 64;
    o.frameH = 48;

    const frame = { ...frameOf([lens(o, 1)]), rect: new DOMRect(0, 0, 64, 48) };
    const pass = createGlassPass(gl);
    const input = { frame, scene, sceneWidth: 64, sceneHeight: 48 };

    expect(pass.draw(input)).toBe('drawn');
    expect(gl.getError()).toBe(gl.NO_ERROR);
    expect(pass.draw({ ...input, frame: { ...frame, dirty: false }, sceneChanged: false })).toBe('still');
    expect(pass.draw({ ...input, frame: { ...frame, dirty: false } })).toBe('drawn');

    pass.restore();
    expect(pass.draw({ ...input, frame: { ...frame, dirty: false }, sceneChanged: false })).toBe('drawn');
    expect(gl.getError()).toBe(gl.NO_ERROR);
    expect(gl.getParameter(gl.CURRENT_PROGRAM)).toBeNull();

    pass.dispose();
  });
});
