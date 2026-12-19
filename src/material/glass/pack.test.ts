import { afterEach, describe, expect, test } from 'vitest';

import type { Quality } from '../../resolve/index.js';
import { Outline } from './outline.js';
import type { GlassLook } from './outline.js';
import { LENS_STRIDE, LENS_TAPS, LensPack } from './pack.js';
import { createGlassPass } from './pass-gl.js';
import { lightLevel } from './paint.js';
import { SEAGLASS, TINTED } from './record.js';
import type { GlassRecord } from './record.js';
import type { BackdropFrame, BackdropLens } from './registry.js';
import { CORNER_SLOT, FILL_SLOT, JOIN, LABEL_SLOT, LENS_VEC4S, LIGHT_SLOT, LIMIT_SLOT, MATE_CAP, MATE_SLOT, MEMBER_VEC4S, NO_INK, TEXT_HELP } from './shader/glsl.js';

// Float offsets in one packed lens; the shader reads uLens[i] as floats 4i to 4i + 3
const LAYOUT = {
  inverse:     0, // 2×2 map, canvas uv → body px, row-major
  center:      4, // the body's center in canvas uv
  css:         6, // the canvas rect's CSS px size
  half:        8, // halfW, halfH, body px
  radius:      10,
  thickness:   11, // the band's CSS px: bezel scaled as the body is, unclamped
  strength:    12, // the throw, CSS px
  ior:         13,
  dispersion:  14, // 0 at low
  blur:        15, // CSS px, 0 with no taps
  tint:        16, // rgb, sRGB-encoded
  tintAmount:  19,
  body:        20,
  blurEdge:    21,
  fresnel:     22,
  glare:       23,
  flatten:     25, // 0 unless the look's ink guard and TEXT_HELP are on
  count:       26, // table samples, 0 for a plain rect
  row:         27, // the table row, and the frame index
  glareDir:    28, // x, y on screen, unit
  opacity:     30,
  perimeter:   31,
  fresnelEdge: 32, // range, hardness
  glareEdge:   34, // range, hardness
  convergence: 36,
  opposite:    37,
  taps:        40,
  meanIndex:   41, // the texel of the mean texture
  meanHalf:    42, // the flat top's half size, body px
  forward:     44, // 2×2 map, body px → canvas uv, row-major
  darkest:     48, // the reported bounds, sRGB-encoded
  protect:     51, // 1 when the lens clamps into them
  brightest:   52,
  mates:       4 * MATE_SLOT, // the mate count, then each mate's host opacity
  mated:       4 * (MATE_SLOT + MEMBER_VEC4S), // 4 vec4s per mate in pack order: inverse; center, halfW, halfH; radius, count, row, perimeter; fill
  fill:        4 * FILL_SLOT, // the fill the host left to the lens, sRGB-encoded, then alpha
  lights:      4 * LIGHT_SLOT, // the light scales of the hosts that left their highlights to the lens: this lens's, then each mate's
  limits:      4 * LIMIT_SLOT, // the ink limit on protected glass: light ink's ceiling, minus dark ink's floor, or 0; this lens's, then each mate's
  corners:     4 * CORNER_SLOT, // the corners' turns in radians, top then side, then their unit-radius lengths: this lens's, then each mate's
  labels:      4 * LABEL_SLOT, // the text boxes' union, body px, min x and y, then max: this lens's, then each mate's
  box:         LENS_VEC4S * 4, // the draw box in canvas uv: min u, min v, max u, max v
} as const;

// Every mate slot, which skips the lens's ink limit; that holds with no report
const mateSlots = (data: Float32Array): number[] => [...data.subarray(LAYOUT.mates, LAYOUT.labels)].filter((_, i) => i !== LAYOUT.limits - LAYOUT.mates);

const hosts: Element[] = [];

// A light from the right at 30° elevation
const lookOf = (glass: Readonly<GlassRecord>): GlassLook => ({
  glass, tint: [0.2, 0.4, 0.8], protect: true,
  dirX: Math.cos(Math.PI / 6), dirY: 0, dirZ: 0.5, color: [1, 0.9, 0.8],
  power: 1, ambient: 0.4, declared: true, guard: true, ink: null, gain: 0.75,
});

function outline (cx: number, cy: number, halfW: number, halfH: number, radius: number, glass: Readonly<GlassRecord> = TINTED): Outline {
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
    const o = outline(200, 150, 80, 40, 12, { ...TINTED, bezel: 56 });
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
    expect(at('thickness')).toBe(56);
    expect([at('meanHalf'), at('meanHalf', 1)]).toEqual([40, 20]);

    const [i0, i1, i2, i3] = [at('inverse'), at('inverse', 1), at('inverse', 2), at('inverse', 3)];
    const [f0, f1, f2, f3] = [at('forward'), at('forward', 1), at('forward', 2), at('forward', 3)];

    expect(i0 * f0 + i1 * f2).toBeCloseTo(1, 5);
    expect(i0 * f1 + i1 * f3).toBeCloseTo(0, 5);
    expect(i2 * f0 + i3 * f2).toBeCloseTo(0, 5);
    expect(i2 * f1 + i3 * f3).toBeCloseTo(1, 5);

    expect(at('strength')).toBe(TINTED.strength);
    expect(at('ior')).toBe(TINTED.ior);
    expect(at('dispersion')).toBeCloseTo(TINTED.dispersion, 6);
    expect(at('blur')).toBe(TINTED.blur);
    expect([at('tint'), at('tint', 1), at('tint', 2)].map((v) => +v.toFixed(5))).toEqual([0.2, 0.4, 0.8]);
    expect(at('tintAmount')).toBeCloseTo(TINTED.tint, 6);
    expect(at('flatten')).toBe(TEXT_HELP ? 0.5 : 0);
    expect([at('count'), at('row'), at('meanIndex')]).toEqual([0, 0, 0]);
    expect(at('taps')).toBe(LENS_TAPS.high);
    expect([at('body'), at('blurEdge'), at('fresnel'), at('glare')].map((v) => +v.toFixed(5))).toEqual([TINTED.body, TINTED.blurEdge, TINTED.fresnel, TINTED.glare]);
    expect([at('fresnelEdge'), at('fresnelEdge', 1), at('glareEdge'), at('glareEdge', 1)].map((v) => +v.toFixed(5))).toEqual([TINTED.fresnelRange, TINTED.fresnelHardness, TINTED.glareRange, TINTED.glareHardness]);
    expect([at('convergence'), at('opposite')].map((v) => +v.toFixed(5))).toEqual([TINTED.glareConvergence, TINTED.glareOpposite]);
    expect(at('opacity')).toBe(1);

    // A declared light from the right faces the glare right
    expect(at('glareDir')).toBeCloseTo(1, 5);
    expect(at('glareDir', 1)).toBeCloseTo(0, 5);
    // No host handed its highlights over, so no light scale
    expect(at('lights')).toBe(0);
    // No report behind an uncovered outline, so no clamp
    expect(at('protect')).toBe(0);
    // Circular corners, and before a measure no text, so a box far off
    expect([0, 1, 2, 3].map((i) => at('corners', i))).toEqual([0, 0, 0, 0]);
    expect([0, 1, 2, 3].map((i) => at('labels', i))).toEqual([1e6, 1e6, 1e6, 1e6]);

    expect(at('box')).toBeCloseTo((120 - 2) / 400, 5);
    expect(at('box', 1)).toBeCloseTo((110 - 2) / 300, 5);
    expect(at('box', 2)).toBeCloseTo((280 + 2) / 400, 5);
    expect(at('box', 3)).toBeCloseTo((190 + 2) / 300, 5);
  });

  test('a rotated, scaled body turns a declared light and scales the thickness; without one the glare takes the record angle', () => {
    const o = outline(200, 150, 80, 40, 12, { ...TINTED, bezel: 20 });
    const pack = new LensPack();

    o.captureRect(200, 150, 80, 40, 12, Math.PI / 2, 2, 2);
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.glareDir]).toBeCloseTo(0, 5);
    expect(pack.data[LAYOUT.glareDir + 1]).toBeCloseTo(1, 5);
    expect(pack.data[LAYOUT.thickness]).toBeCloseTo(40, 4);

    // The Studio's thickness may pass half the short side
    o.look = lookOf({ ...TINTED, bezel: 30 });
    o.captureRect(200, 150, 40, 10, 8, 0, 4, 1);
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.thickness]).toBeCloseTo(60, 4);

    o.look = { ...lookOf({ ...TINTED, glareAngle: 90 }), declared: false };
    pack.pack(frameOf([lens(o)]));
    expect(pack.data[LAYOUT.glareDir]).toBeCloseTo(1, 5);
    expect(pack.data[LAYOUT.glareDir + 1]).toBeCloseTo(0, 5);
  });

  test('the ink guard gates the flatten; the host opacity reaches the lens', () => {
    const o = outline(200, 150, 80, 40, 12);
    const pack = new LensPack();

    o.look = { ...lookOf(TINTED), guard: false };
    pack.pack(frameOf([{ ...lens(o, 0.8), opacity: 0.4 }]));
    expect(pack.data[LAYOUT.flatten]).toBe(0);
    expect(pack.data[LAYOUT.opacity]).toBeCloseTo(0.4, 6);
  });

  test('low quality drops blur and dispersion; medium and high set the tap count, and a record with no blur takes none', () => {
    const o = outline(200, 150, 80, 40, 12);
    const pack = new LensPack();

    for (const quality of ['low', 'medium', 'high'] as const) {
      pack.pack(frameOf([lens(o, 0, quality)]));
      expect(pack.data[LAYOUT.taps]).toBe(LENS_TAPS[quality]);
      expect(pack.data[LAYOUT.blur]).toBe(quality === 'low' ? 0 : TINTED.blur);
      expect(pack.data[LAYOUT.dispersion]! > 0).toBe(quality !== 'low');
    }

    o.look = lookOf({ ...TINTED, blur: 0 });
    pack.pack(frameOf([lens(o, 0, 'high')]));
    expect([pack.data[LAYOUT.taps], pack.data[LAYOUT.blur]]).toEqual([0, 0]);
    expect(pack.data[LAYOUT.dispersion]).toBeCloseTo(TINTED.dispersion, 6);

    expect(LENS_TAPS.medium).toBeGreaterThanOrEqual(6);
    expect(LENS_TAPS.high).toBeLessThanOrEqual(12);
  });

  test('skips what it cannot draw, keeps frame order, and lets go of outlines on an invalid frame', () => {
    const a = outline(100, 100, 40, 30, 8);
    const b = outline(250, 120, 50, 30, 8, SEAGLASS);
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
    expect(pack.data[LENS_STRIDE + LAYOUT.strength]).toBe(SEAGLASS.strength);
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

  test('writes up to three group members within reach as mates, in pack order, and grows the draw box by the neck', () => {
    const o = outline(200, 150, 30, 20, 6);
    const right = outline(265, 150, 30, 20, 6);
    const left = outline(130, 150, 30, 20, 6, SEAGLASS);
    const below = outline(200, 205, 30, 20, 6);
    const above = outline(200, 90, 30, 20, 6);
    const deeper = outline(200, 150, 10, 10, 4);
    const unlooked = outline(232, 150, 1, 1, 0);
    const stranger = outline(233, 150, 2, 2, 0);
    const pack = new LensPack();
    const grouped = (x: Outline, group = 7): BackdropLens => ({ ...lens(x), group });
    const mate = (i: number, m: number, key: keyof typeof LAYOUT): number => pack.data[i * LENS_STRIDE + LAYOUT.mated + 16 * m + ({ inverse: 0, center: 4, half: 6, radius: 8, count: 9, row: 10, perimeter: 11 } as Record<string, number>)[key]!]!;

    deeper.depth = 1;
    unlooked.look = null;
    left.captureRect(130, 150, 30, 20, 6, 0, 1, 1, 1);
    left.texts[0] = 1;
    left.textBounds = [-24, -14, 24, 14];
    pack.pack(frameOf([grouped(above), grouped(o), { ...grouped(left), opacity: 0.6 }, grouped(below), grouped(right), grouped(deeper), grouped(unlooked), grouped(stranger, 8)]));
    expect(pack.count).toBe(7);

    // Gaps of 5, 10, 15, and 20 CSS px: the farthest of the four drops
    expect(pack.data[1 * LENS_STRIDE + LAYOUT.mates]).toBe(3);
    expect([0, 1, 2].map((m) => mate(1, m, 'row'))).toEqual([2, 3, 4]);
    // Each mate's host opacity follows the count
    expect([0, 1, 2].map((m) => pack.data[LENS_STRIDE + LAYOUT.mates + 1 + m])).toEqual([2, 3, 4].map((row) => pack.data[row * LENS_STRIDE + LAYOUT.opacity]));
    expect(pack.data[LENS_STRIDE + LAYOUT.mates + 1]).toBeCloseTo(0.6, 6);
    expect(mate(1, 2, 'center')).toBeCloseTo(265 / 400, 6);
    expect(mate(1, 1, 'half')).toBe(30);
    expect(mate(1, 1, 'radius')).toBe(6);
    expect([0, 1, 2, 3].map((k) => pack.data[LENS_STRIDE + LAYOUT.corners + 4 + k])).toEqual([left.rest.top, left.rest.side, left.rest.lTop, left.rest.lSide].map(Math.fround));
    expect(left.rest.top).toBeCloseTo(Math.PI / 4, 6);
    expect([0, 1, 2, 3].map((k) => pack.data[LENS_STRIDE + LAYOUT.labels + 4 + k])).toEqual([-24, -14, 24, 14]);
    for (const key of ['inverse', 'center'] as const) {
      for (let k = 0; k < (key === 'inverse' ? 4 : 2); k++) expect(pack.data[LENS_STRIDE + LAYOUT.mated + LAYOUT[key] + k]).toBe(pack.data[2 * LENS_STRIDE + LAYOUT[key] + k]);
    }

    // Three mates sink the field at most JOIN / 4, then (JOIN − the sink so far)² / 4 JOIN for each next, below the nearest member's
    const first = JOIN / 4;
    const second = (JOIN - first) ** 2 / (4 * JOIN);
    const neck = first + second + (JOIN - first - second) ** 2 / (4 * JOIN);

    expect(pack.data[LENS_STRIDE + LAYOUT.box]).toBeCloseTo((170 - 2 - neck) / 400, 5);
    expect(pack.data[LENS_STRIDE + LAYOUT.box + 3]).toBeCloseTo((170 + 2 + neck) / 300, 5);
    // Another depth or another group is never a mate; diagonal gaps count by their length (20.6 and 22.4 CSS px), and the center dropped this lens, so it is no mate here either
    expect(pack.data[5 * LENS_STRIDE + LAYOUT.mates]).toBe(0);
    expect(pack.data[6 * LENS_STRIDE + LAYOUT.mates]).toBe(0);
    expect(pack.data[LAYOUT.mates]).toBe(2);
    expect([0, 1].map((m) => mate(0, m, 'row'))).toEqual([2, 4]);
  });

  test('a mate counts only while the gap is under the join radius, a lone lens packs as it does with no group, and a bridge pairs across groups at its depth with a negative count', () => {
    const o = outline(100, 150, 30, 20, 6);
    // Bounds are float32 canvas uv, so a gap of exactly JOIN can round under it
    const other = outline(160 + JOIN + 0.01, 150, 30, 20, 6);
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
    expect(mateSlots(pack.data).every((v) => v === 0)).toBe(true);
    expect(pack.data[LAYOUT.limits]).toBe(TEXT_HELP ? NO_INK : 0);

    pack.pack(frameOf([{ ...lens(o), bridge: true }, { ...lens(near), group: 5 }]));
    expect(pack.data[LAYOUT.mates]).toBe(-1);
    expect(pack.data[LENS_STRIDE + LAYOUT.mates]).toBe(1);

    near.depth = 1;
    pack.pack(frameOf([{ ...lens(o), bridge: true }, lens(near)]));
    expect(mateSlots(pack.data).every((v) => v === 0)).toBe(true);
  });

  test('a bridge mates with every lens in reach, and a grouped lens keeps the bridge beside its three nearest group mates', () => {
    const wide = outline(200, 100, 180, 20, 6);
    const four = [60, 150, 240, 330].map((x) => lens(outline(x, 150, 30, 15, 6)));
    const pack = new LensPack();
    const rows = (i: number): number[] => Array.from({ length: Math.abs(pack.data[i * LENS_STRIDE + LAYOUT.mates]!) }, (_, m) => pack.data[i * LENS_STRIDE + LAYOUT.mated + 16 * m + 10]!);

    pack.pack(frameOf([{ ...lens(wide), bridge: true }, ...four]));
    expect([0, 1, 2, 3, 4].map((i) => pack.data[i * LENS_STRIDE + LAYOUT.mates])).toEqual([-4, 1, 1, 1, 1]);

    // Six group members 5 CSS px apart, 15 under the bridge, and a seventh lens outside the group; the bridge packs last, as the registry sorts it
    const chips = [50, 85, 120, 155, 190, 225].map((x) => ({ ...lens(outline(x, 150, 15, 15, 6)), group: 4 }));
    const loose = lens(outline(320, 150, 15, 15, 6));

    pack.pack(frameOf([...chips, loose, { ...lens(wide), bridge: true }]));
    expect(rows(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(pack.data[7 * LENS_STRIDE + LAYOUT.mates]).toBe(-7);
    expect(wide.mates).toBe(7);
    // The middle members' farther group mates at 40 CSS px tie, so the lower index stays; a mate only one side picked drops
    expect([0, 1, 2, 3, 4, 5, 6].map(rows)).toEqual([[1, 2, 7], [0, 2, 3, 7], [0, 1, 3, 7], [1, 2, 4, 7], [3, 5, 7], [4, 7], [7]]);

    let neck = 0;

    for (let m = 0; m < 7; m++) neck += (JOIN - neck) ** 2 / (4 * JOIN);
    expect(pack.data[7 * LENS_STRIDE + LAYOUT.box + 1]).toBeCloseTo((80 - 2 - neck) / 300, 5);
    expect(MATE_CAP).toBeGreaterThanOrEqual(7);

    const crowd = Array.from({ length: MATE_CAP + 1 }, (_, k) => lens(outline(35 + 30 * k, 140 + 2 * k, 12, 12, 6)));

    pack.pack(frameOf([...crowd, { ...lens(wide), bridge: true }]));
    expect(pack.data[(MATE_CAP + 1) * LENS_STRIDE + LAYOUT.mates]).toBe(-MATE_CAP);
    expect(rows(MATE_CAP + 1)).toEqual(Array.from({ length: MATE_CAP }, (_, k) => k));
    expect(crowd.map((_, k) => pack.data[k * LENS_STRIDE + LAYOUT.mates])).toEqual([...Array(MATE_CAP).fill(1), 0]);
  });

  test('writes the fill and light scale a host left to the lens, for itself and into each mate slot', () => {
    const o = outline(100, 150, 30, 20, 6);
    const near = outline(170, 150, 30, 20, 6);
    const pack = new LensPack();
    const scale = 0.75 * lightLevel(0.4, 1);

    o.fill = [0.2, 0.4, 0.6, 0.5];
    o.handed = true;
    near.fill = [1, 0.5, 0, 0.25];
    near.handed = true;
    near.look = { ...near.look!, gain: 0.5 };
    pack.pack(frameOf([{ ...lens(o), group: 3 }, { ...lens(near), group: 3 }]));

    expect(o.mates).toBe(1);
    expect(near.mates).toBe(1);
    expect([...pack.data.subarray(LAYOUT.fill, LAYOUT.fill + 4)]).toEqual([...new Float32Array([0.2, 0.4, 0.6, 0.5])]);
    expect([...pack.data.subarray(LAYOUT.mated + 12, LAYOUT.mated + 16)]).toEqual([1, 0.5, 0, 0.25]);
    expect([...pack.data.subarray(LAYOUT.lights, LAYOUT.lights + 2)]).toEqual([...new Float32Array([scale, scale / 0.75 * 0.5])]);
    expect(pack.data[LENS_STRIDE + LAYOUT.lights + 1]).toBeCloseTo(scale, 6);

    // A lens alone keeps the fill its host still leaves to it, which the shader draws until the host paints it again
    pack.pack(frameOf([lens(o)]));
    expect(o.mates).toBe(0);
    expect(pack.data[LAYOUT.fill + 3]).toBe(0.5);

    o.fill = [0, 0, 0, 0];
    o.handed = false;
    pack.pack(frameOf([lens(o)]));
    expect(mateSlots(pack.data).every((v) => v === 0)).toBe(true);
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
