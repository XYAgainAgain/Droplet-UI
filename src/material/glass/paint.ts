import { traceRing } from '../../element/painter.js';
import type { PointRing } from '../../element/painter.js';
import type { Light } from '../../light/index.js';
import { defaultRig } from '../../light/rig.js';
import { linear, luma } from '../../utilities/color.js';
import type { Bounds, Incidence, RGB } from '../common.js';
import { incidences } from '../incidence.js';
import { glassShades, reuseShade } from '../lit/cache.js';
import type { GlassShade, Reuse } from '../lit/cache.js';
import { overlaps } from '../lit/region.js';
import type { GlassRecord } from './record.js';
import { TEXT_FAR, TEXT_HELP, TEXT_NEAR } from './shader/glsl.js';
import { NORMAL_GAIN } from './shader/reference.js';

let defaultLevel = 0;

/** 0–1: a key light's ambient and power against the default rig's, which scales the lens's glare and Fresnel. */
export function lightLevel (ambient: number, power: number): number {
  if (defaultLevel <= 0) {
    const key: KeyLight = { ...NO_KEY, color: [1, 1, 1] };

    keyLight(incidences(defaultRig(false), 0, 0), key);
    defaultLevel = Math.max(1e-3, key.ambient + key.power);
  }

  return clamp((ambient + power) / defaultLevel, 0, 1) || 0;
}

// CSS px around the outline in the rest layer, for antialiasing
const LAYER_PAD = 2;
// Device px; past this the rest layer costs more memory than the strokes cost time
const LAYER_PIXELS = 4_194_304;

// An outline that moved less than this, in CSS px, counts as unmoved
const STILL = 0.05;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Per-channel bounds of the scene light: ambient alone is the darkest, every light at once the brightest. */
export function lightBehind (lights: readonly Light[], darkest: [number, number, number], brightest: [number, number, number]): void {
  darkest[0] = darkest[1] = darkest[2] = 0;
  brightest[0] = brightest[1] = brightest[2] = 0;

  for (const light of lights) {
    for (let c = 0; c < 3; c++) {
      const v = light.rgb[c]! * light.intensity;

      brightest[c]! += v;
      if (light.kind === 'ambient') darkest[c]! += v;
    }
  }

  for (let c = 0; c < 3; c++) {
    darkest[c] = clamp(darkest[c]!, 0, 1);
    brightest[c] = clamp(brightest[c]!, 0, 1);
  }
}

const scratchBounds: Bounds = { x: 0, y: 0, w: 0, h: 0 };

export function ringBounds ({ x, y, length }: PointRing, out: Bounds = scratchBounds): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < length; i++) {
    if (x[i]! < minX) minX = x[i]!;
    if (y[i]! < minY) minY = y[i]!;
    if (x[i]! > maxX) maxX = x[i]!;
    if (y[i]! > maxY) maxY = y[i]!;
  }

  out.x = minX;
  out.y = minY;
  out.w = maxX - minX;
  out.h = maxY - minY;

  return out;
}

export interface ShadeInput {
  key: object;
  points: PointRing;
  bounds: Bounds;
  // The body's layout size, which a resize sets exactly and a wobble never moves
  layoutW: number;
  layoutH: number;
  glass: Readonly<GlassRecord>;
  lights: readonly Light[] | null;
  // Viewport px; with measured false a light's region counts as reaching
  viewX: number;
  viewY: number;
  extentX: number;
  extentY: number;
  measured: boolean;
  rotation: number;
}

// Bit i set where lights[i] reaches the host, decided as the lit path does
function reachOf ({ lights, viewX, viewY, extentX, extentY, measured }: ShadeInput): number {
  let mask = 0;

  for (let i = 0; lights && i < lights.length && i < 31; i++) {
    const region = lights[i]!.region;

    if (!region || !measured || overlaps(region, { left: viewX - extentX, right: viewX + extentX, top: viewY - extentY, bottom: viewY + extentY })) mask |= 1 << i;
  }

  return mask;
}

/* The entry is glassShades.get(input.key) afterward; 'pending' asks the caller to keep painting until the size settles */
export function glassShade (input: ShadeInput, now: number): Reuse {
  const { key, bounds, lights, glass, rotation } = input;
  const turn  = Math.round(rotation * 100);
  const reach = reachOf(input);
  let   spot  = 0;

  for (let i = 0; lights && i < lights.length; i++) {
    if (lights[i]!.kind === 'point') spot = Math.round(input.viewX / 2) * 65_536 + Math.round(input.viewY / 2);
  }

  const entry = glassShades.get(key);
  const same  = !!entry && entry.lights === lights && entry.glass === glass && entry.turn === turn && entry.spot === spot && entry.reach === reach;
  const reuse = reuseShade(entry, same, bounds.w, bounds.h, input.layoutW, input.layoutH, now);

  if (reuse !== 'miss') return reuse;

  const fresh: GlassShade = {
    bounds: { ...bounds }, lights, glass, turn, spot, reach, rim: null, rimWidth: 0, spec: null, specX: 0, specY: 0, specR: 0,
    rimPeak: 0, rimRgb: [1, 1, 1], dirX: 0, dirY: 0, reachLen: 0, cx: 0, cy: 0, specPeak: 0, specRgb: [1, 1, 1],
    shadedW: input.layoutW, shadedH: input.layoutH, seenW: input.layoutW, seenH: input.layoutH, changedAt: entry?.changedAt ?? -Infinity, pendingAt: Infinity,
    layer: entry?.layer ?? null, layerKey: new Float64Array(19).fill(NaN), layerFill: '', layerSpan: '', layerX: 0, layerY: 0,
    lastX: entry?.lastX ?? new Float64Array(0), lastY: entry?.lastY ?? new Float64Array(0), lastLength: 0,
  };

  readKey(fresh, input);
  glassShades.set(key, fresh);

  return 'miss';
}

/** A unit vector toward the key light (body-local, z toward the viewer), its color and power, and the mean ambient. */
export interface KeyLight {
  dirX: number;
  dirY: number;
  dirZ: number;
  color: [number, number, number];
  power: number;
  ambient: number;
}

export const NO_KEY: Readonly<KeyLight> = Object.freeze({ dirX: 0, dirY: 0, dirZ: 1, color: Object.freeze([1, 1, 1]) as unknown as [number, number, number], power: 0, ambient: 0 });

/* Writes `out`; null with no positional light */
export function keyLight (seen: { ambient: RGB; lights: Incidence[] }, out: KeyLight): Incidence | null {
  const key     = seen.lights.reduce<Incidence | null>((best, light) => (!best || light.intensity > best.intensity ? light : best), null);
  const ambient = (seen.ambient[0] + seen.ambient[1] + seen.ambient[2]) / 3;
  const x       = key ? key.dirX * key.raking : 0;
  const y       = key ? key.dirY * key.raking : 0;
  const z       = key ? key.facing : 1;
  const length  = Math.hypot(x, y, z);

  out.dirX = length > 1e-6 ? x / length : 0;
  out.dirY = length > 1e-6 ? y / length : 0;
  out.dirZ = length > 1e-6 ? z / length : 1;
  out.power = key ? key.intensity : 0;
  out.ambient = ambient;

  for (let c = 0; c < 3; c++) out.color[c] = key ? key.rgb[c]! : ambient > 0 ? seen.ambient[c]! / ambient : 1;

  return key;
}

const shadeKeys = new WeakMap<GlassShade, KeyLight>();

export function shadeKey (entry: GlassShade | undefined): Readonly<KeyLight> {
  return (entry && shadeKeys.get(entry)) ?? NO_KEY;
}

function readKey (entry: GlassShade, input: ShadeInput): void {
  const lights = input.lights?.filter((_, i) => entry.reach & (1 << i)) ?? [];

  if (!lights.length) return;

  const light: KeyLight = { ...NO_KEY, color: [1, 1, 1] };

  keyLight(incidences(lights, input.viewX, input.viewY, input.rotation), light);
  shadeKeys.set(entry, light);
}

// Entries are [cos, sin, band], the center last; fixed so the flash gate keeps its history
export const GLASS_GRID: ReadonlyArray<readonly [number, number, number]> = Object.freeze([
  ...[0, 1].flatMap((band) => Array.from({ length: 16 }, (_, i) => Object.freeze([Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8), band] as const))),
  Object.freeze([0, 0, 2] as const),
]);

const point: [number, number, number] = [0, 0, 0];

/** The lens's glare and Fresnel at rest, as shade() in shader/glsl.ts lights them. */
export interface Sheen {
  // NORMAL_GAIN × the light level; the flash gate's gain scales it
  weight: number;
  // Body px, toward the light; the glare peaks where the outline faces it or faces away
  dirX: number;
  dirY: number;
  fresnel: number;
  fresnelSlope: number;
  fresnelHardness: number;
  glare: number;
  glareSlope: number;
  glareHardness: number;
  glarePower: number;
  opposite: number;
  // The Fresnel lift's color, white toward the tint; the glare's is white
  lift: RGB;
  // What the canvas's glare brightens, for its alphas: the fill over the darkest bound
  ground: RGB;
}

const DEGREE = Math.PI / 180;

/* Writes `out` from the record and the key light; a declared key aims the glare, otherwise the record's angle on screen does */
export function sheenOf (glass: Readonly<GlassRecord>, key: Readonly<KeyLight>, declared: boolean, rotation: number, tone: RGB, out: Sheen): Sheen {
  const raking = Math.hypot(key.dirX, key.dirY);

  if (declared && raking > 1e-6) {
    out.dirX = key.dirX / raking;
    out.dirY = key.dirY / raking;
  } else {
    const sx = Math.sin(glass.glareAngle * DEGREE);
    const sy = -Math.cos(glass.glareAngle * DEGREE);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);

    out.dirX = cos * sx + sin * sy;
    out.dirY = cos * sy - sin * sx;
  }

  const mix = clamp(glass.tint * 0.5, 0, 1);

  out.weight = NORMAL_GAIN * lightLevel(key.ambient, key.power);
  out.fresnel = Math.max(0, glass.fresnel) || 0;
  out.fresnelSlope = slopeOf(glass.fresnelRange);
  out.fresnelHardness = glass.fresnelHardness;
  out.glare = Math.max(0, glass.glare) || 0;
  out.glareSlope = slopeOf(glass.glareRange);
  out.glareHardness = glass.glareHardness;
  out.glarePower = 0.1 + glass.glareConvergence * 2;
  out.opposite = glass.glareOpposite;
  out.lift = [1 + (tone[0] - 1) * mix, 1 + (tone[1] - 1) * mix, 1 + (tone[2] - 1) * mix];
  out.ground = tone;

  return out;
}

export const NO_SHEEN: Readonly<Sheen> = Object.freeze({ weight: 0, dirX: 0, dirY: -1, fresnel: 0, fresnelSlope: 1, fresnelHardness: 0, glare: 0, glareSlope: 1, glareHardness: 0, glarePower: 1, opposite: 0, lift: Object.freeze([1, 1, 1]) as unknown as RGB, ground: Object.freeze([0, 0, 0]) as unknown as RGB });

// Mirrors edgeReach() in shader/glsl.ts: its factor per CSS px of depth
const slopeOf = (range: number): number => (500 / Math.max(1, range || 1)) ** 2 / 1500;

/** Mirrors edgeReach() in shader/glsl.ts; `depth` is CSS px inside the outline. */
export function reachAt (depth: number, slope: number, hardness: number): number {
  return clamp(Math.max(1 - depth * slope + hardness, 0) ** 5, 0, 1);
}

/** How far the glare reaches before the band's light: 0–1, by the cosine `c` between the outline's normal and the light. */
export function aimAt (sheen: Readonly<Sheen>, c: number): number {
  const aim = c * c * 1.2 * (c < 0 ? sheen.opposite : 1) * sheen.glare;

  return aim > 0 ? clamp(aim ** sheen.glarePower, 0, 1) : 0;
}

/** Fresnel and glare weights at `depth` for the outline normal (nx, ny); writes `out`. */
export function sheenMix (sheen: Readonly<Sheen>, nx: number, ny: number, depth: number, gain: number, out: { fresnel: number; glare: number }): { fresnel: number; glare: number } {
  const w = sheen.weight * gain;
  const length = Math.hypot(nx, ny);
  const c = length > 1e-9 ? (nx * sheen.dirX + ny * sheen.dirY) / length : 0;

  out.fresnel = w > 0 ? Math.min(reachAt(depth, sheen.fresnelSlope, sheen.fresnelHardness) * sheen.fresnel * 0.7 * w, 1) : 0;
  out.glare = w > 0 ? Math.min(aimAt(sheen, c) * reachAt(depth, sheen.glareSlope, sheen.glareHardness) * w, 1) : 0;

  return out;
}

const mixes = { fresnel: 0, glare: 0 };

/** Channel `c` of `v` with the Fresnel lift and the glare mixed in, in the shader's order. */
export function sheenLit (sheen: Readonly<Sheen>, v: number, c: number, fresnel: number, glare: number): number {
  return (v * (1 - fresnel) + sheen.lift[c]! * fresnel) * (1 - glare) + glare;
}

// Mirrors srgbToLch() and lchToSrgb() in shader/glsl.ts; D65 white
const D65 = [0.95045592705, 1, 1.08905775076] as const;
const labF = (x: number): number => (x > 0.00885645167 ? Math.cbrt(x) : 7.78703703704 * x + 0.13793103448);
const labInverse = (x: number): number => (x > 0.206897 ? x * x * x : 0.12841854934 * (x - 0.137931034));
const compand = (a: number): number => (a <= 0.0031308 ? 12.92 * a : 1.055 * Math.max(a, 0) ** (1 / 2.4) - 0.055);
const shine: [number, number, number] = [0, 0, 0];

// The glare's target color over `ground` at strength `glare`
function shineOver (ground: RGB, glare: number): [number, number, number] {
  const r = linear(clamp(ground[0], 0, 1));
  const g = linear(clamp(ground[1], 0, 1));
  const b = linear(clamp(ground[2], 0, 1));
  const fx = labF((0.4124 * r + 0.3576 * g + 0.1805 * b) / D65[0]);
  const fy = labF(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const fz = labF((0.0193 * r + 0.1192 * g + 0.9505 * b) / D65[2]);
  const a = 500 * (fx - fy);
  const bb = 200 * (fy - fz);
  const chroma = Math.hypot(a, bb);
  const hue = chroma > 1e-6 ? Math.atan2(bb, a) : 0;
  const l = clamp(116 * fy - 16 + 150 * glare, 0, 120);
  const c = chroma + 30 * glare;
  const w = (l + 16) / 116;
  const x = D65[0] * labInverse(w + (c * Math.cos(hue)) / 500);
  const y = labInverse(w);
  const z = D65[2] * labInverse(w - (c * Math.sin(hue)) / 200);

  shine[0] = clamp(compand(3.2406255 * x - 1.537208 * y - 0.4986286 * z), 0, 1);
  shine[1] = clamp(compand(-0.9689307 * x + 1.8757561 * y + 0.0415175 * z), 0, 1);
  shine[2] = clamp(compand(0.0557101 * x - 0.2040211 * y + 1.0569959 * z), 0, 1);

  return shine;
}

/** The alpha of white that brings `sheen.ground` where the lens's glare of strength `glare` brings it, at weight `w`. */
export function glareAlpha (sheen: Readonly<Sheen>, glare: number, w: number): number {
  const m = Math.min(glare * w, 1);

  if (!(m > 0)) return 0;

  const target = shineOver(sheen.ground, glare);
  let sum = 0;
  let room = 0;

  for (let c = 0; c < 3; c++) {
    const v = clamp(sheen.ground[c]!, 0, 1);

    sum += m * (target[c]! - v);
    room += 1 - v;
  }

  return room > 1e-6 ? clamp(sum / room, 0, 1) : m;
}

/** Depths, CSS px, where a term's reach falls to 0.75 and to 0.25. */
export function bandsOf (slope: number, hardness: number, out: [number, number]): [number, number] {
  out[0] = Math.max(0.5, (1 + hardness - 0.75 ** 0.2) / slope);
  out[1] = Math.max(out[0] + 0.5, (1 + hardness - 0.25 ** 0.2) / slope);

  return out;
}

/* The alphas of two stacked clipped strokes, the inner over the outer, whose composite meets `inner` and `outer` */
function stack (inner: number, outer: number, out: [number, number]): [number, number] {
  out[1] = clamp(outer, 0, 1);
  out[0] = out[1] >= 1 ? 0 : clamp(1 - (1 - inner) / (1 - out[1]), 0, 1);

  return out;
}

// Peak alpha past which a drawn rim stands in for an outline-only border
const RIM_SHOWN = 0.08;

export function rimShows (sheen: Readonly<Sheen>, gain: number): boolean {
  const w = sheen.weight * gain;

  if (!(w > 0)) return false;

  return Math.max(sheen.fresnel * 0.7 * w, sheen.glare > 0 ? glareAlpha(sheen, aimAt(sheen, 1), w) : 0) >= RIM_SHOWN;
}

/** The largest light gain that keeps the brightest drawable composite over `base` under luminance `cap`; 0 when `base` is past it. */
export function capGain (sheen: Readonly<Sheen>, base: RGB, cap: number): number {
  const over = (gain: number): boolean => {
    sheenMix(sheen, sheen.dirX, sheen.dirY, 0, gain, mixes);

    for (let c = 0; c < 3; c++) point[c] = linear(clamp(sheenLit(sheen, base[c]!, c, mixes.fresnel, mixes.glare), 0, 1));

    return luma(point) > cap;
  };

  if (!over(1)) return 1;

  let lo = 0;
  let hi = 1;

  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;

    if (over(mid)) hi = mid;
    else lo = mid;
  }

  return lo;
}

/** WCAG luminance at each GLASS_GRID point of the fill over `back`, then the Fresnel and glare at `gain`; writes `out`. */
export function glassLevels (sheen: Readonly<Sheen> | null, bounds: Bounds, tone: RGB, alpha: number, back: RGB, gain: number, out: number[]): number[] {
  const hw = bounds.w / 2;
  const hh = bounds.h / 2;

  out.length = GLASS_GRID.length;

  for (let i = 0; i < GLASS_GRID.length; i++) {
    const [ux, uy, band] = GLASS_GRID[i]!;
    const depth = band === 0 ? 0.5 : Math.max(2, Math.min(hw, hh) * 0.2);

    if (sheen && band !== 2) sheenMix(sheen, ux, uy, depth, gain, mixes);
    else mixes.fresnel = mixes.glare = 0;

    for (let c = 0; c < 3; c++) {
      const v = back[c]! * (1 - alpha) + tone[c]! * alpha;

      point[c] = linear(clamp(sheen ? sheenLit(sheen, v, c, mixes.fresnel, mixes.glare) : v, 0, 1));
    }

    out[i] = luma(point);
  }

  return out;
}

export interface GlassSpan {
  from: number;
  to: number;
  color: string;
}

// Body px along the outline: each ring segment's curve at STEPS points, or a track's capsule
let edgeX = new Float64Array(0);
let edgeY = new Float64Array(0);
const STEPS = 4;
const CAPSULE_ARC = 12;

function edgeOf ({ x, y, length }: PointRing, tension: number): number {
  const n = length < 3 ? 2 * CAPSULE_ARC + 2 : length * STEPS;

  if (edgeX.length < n + 1) {
    edgeX = new Float64Array(2 * n + 2);
    edgeY = new Float64Array(2 * n + 2);
  }

  if (length < 3) {
    // A track's ring is its capsule's box, top left then bottom right, as GlassHost.paintTrack() rounds it
    const r = Math.abs(y[1]! - y[0]!) / 2;
    const top = Math.min(y[0]!, y[1]!);
    const left = Math.min(x[0]!, x[1]!) + r;
    const right = Math.max(x[0]!, x[1]!) - r;
    let k = 0;

    for (let i = 0; i <= CAPSULE_ARC; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / CAPSULE_ARC;

      edgeX[k] = right + r * Math.cos(a);
      edgeY[k++] = top + r + r * Math.sin(a);
    }

    for (let i = 0; i <= CAPSULE_ARC; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / CAPSULE_ARC;

      edgeX[k] = left + r * Math.cos(a);
      edgeY[k++] = top + r + r * Math.sin(a);
    }

    return k;
  }

  // Mirrors traceRing() in element/painter.ts
  const t = tension / 6;

  for (let i = 0, k = 0; i < length; i++) {
    const i0 = (i - 1 + length) % length;
    const i2 = (i + 1) % length;
    const i3 = (i + 2) % length;
    const ax = x[i]!;
    const ay = y[i]!;
    const bx = ax + (x[i2]! - x[i0]!) * t;
    const by = ay + (y[i2]! - y[i0]!) * t;
    const cx = x[i2]! - (x[i3]! - ax) * t;
    const cy = y[i2]! - (y[i3]! - ay) * t;
    const dx = x[i2]!;
    const dy = y[i2]!;

    for (let j = 0; j < STEPS; j++, k++) {
      const u = j / STEPS;
      const v = 1 - u;

      edgeX[k] = v * v * v * ax + 3 * v * v * u * bx + 3 * v * u * u * cx + u * u * u * dx;
      edgeY[k] = v * v * v * ay + 3 * v * v * u * by + 3 * v * u * u * cy + u * u * u * dy;
    }
  }

  return n;
}

// Glare levels a stroke can take, 1 / GLARE_LEVELS apart; a segment draws in the nearest
const GLARE_LEVELS = 8;
const glarePaths: Array<Path2D | null> = [];
const fresnelBands: [number, number] = [0, 0];
const glareBands: [number, number] = [0, 0];
const alphas: [number, number] = [0, 0];

const rgba = (rgb: readonly number[], alpha: number): string =>
  `rgba(${Math.round(rgb[0]! * 255)}, ${Math.round(rgb[1]! * 255)}, ${Math.round(rgb[2]! * 255)}, ${alpha.toFixed(4)})`;

// The outer band, then the inner over it; clipped, a stroke keeps its inner half, so its width is twice the band's depth
function band (target: CanvasRenderingContext2D, path: Path2D, color: readonly number[], inner: number, outer: number, bands: readonly [number, number], base: number): void {
  stack(inner, outer, alphas);

  for (let i = 1; i >= 0; i--) {
    if (alphas[i]! <= 0) continue;

    target.globalAlpha = base;
    target.strokeStyle = rgba(color, alphas[i]!);
    target.lineWidth = 2 * bands[i]!;
    target.stroke(path);
  }
}

/* The Fresnel all round, then the glare along the arcs that face the light or face away, as the lens draws them at rest */
function drawSheen (target: CanvasRenderingContext2D, path: Path2D, points: PointRing, sheen: Readonly<Sheen>, gain: number, tension: number, base: number): void {
  const w = sheen.weight * gain;

  target.lineJoin = 'round';
  target.lineCap = 'butt';

  if (sheen.fresnel > 0) {
    bandsOf(sheen.fresnelSlope, sheen.fresnelHardness, fresnelBands);

    const k = sheen.fresnel * 0.7 * w;

    band(target, path, sheen.lift, Math.min(reachAt(fresnelBands[0] / 2, sheen.fresnelSlope, sheen.fresnelHardness) * k, 1), Math.min(reachAt((fresnelBands[0] + fresnelBands[1]) / 2, sheen.fresnelSlope, sheen.fresnelHardness) * k, 1), fresnelBands, base);
  }

  if (sheen.glare <= 0) return;

  const n = edgeOf(points, tension);
  let area = 0;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;

    area += edgeX[i]! * edgeY[j]! - edgeX[j]! * edgeY[i]!;
  }

  const turn = area >= 0 ? 1 : -1;
  let last = -1;

  glarePaths.length = 0;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = edgeX[j]! - edgeX[i]!;
    const dy = edgeY[j]! - edgeY[i]!;
    const level = Math.round(aimAt(sheen, (turn * (dy * sheen.dirX - dx * sheen.dirY)) / (Math.hypot(dx, dy) || 1)) * GLARE_LEVELS);

    if (level <= 0) {
      last = -1;
      continue;
    }

    let line = glarePaths[level];

    if (!line) line = glarePaths[level] = new Path2D();
    if (level !== last) line.moveTo(edgeX[i]!, edgeY[i]!);

    line.lineTo(edgeX[j]!, edgeY[j]!);
    last = level;
  }

  bandsOf(sheen.glareSlope, sheen.glareHardness, glareBands);

  const inner = reachAt(glareBands[0] / 2, sheen.glareSlope, sheen.glareHardness);
  const outer = reachAt((glareBands[0] + glareBands[1]) / 2, sheen.glareSlope, sheen.glareHardness);

  for (let level = 1; level <= GLARE_LEVELS; level++) {
    const line = glarePaths[level];
    const aim = level / GLARE_LEVELS;

    if (line) band(target, line, WHITE, glareAlpha(sheen, aim * inner, w), glareAlpha(sheen, aim * outer, w), glareBands, base);
  }
}

const WHITE = Object.freeze([1, 1, 1]);

/** The body takes `floor`; while TEXT_HELP is on, the text boxes take the full fill. */
export interface TextHelp {
  floor: number;
  /* Outline.texts: the count, then per box min x and y, max x and y in body px, the large flag, and a pad */
  texts: Float32Array;
  version: number;
}

// Nested rings between TEXT_NEAR and TEXT_FAR stand in for the lens's smoothstep, with no blur filter
const RINGS = 4;

function drawHelp (target: CanvasRenderingContext2D, path: Path2D, fill: string, alpha: number, base: number, help: Readonly<TextHelp>): void {
  const n = help.texts[0]!;
  const floor = Math.min(alpha, help.floor);

  target.globalAlpha = base * floor;
  target.fillStyle = fill;
  if (floor > 0) target.fill(path);

  if (!TEXT_HELP || !(n > 0) || alpha <= floor) return;

  // The boxes add the rest of `alpha` over the floor, split evenly across the rings
  const extra = (base * alpha - base * floor) / (1 - base * floor);
  const step = 1 - (1 - extra) ** (1 / RINGS);

  target.save();
  target.clip(path);
  target.globalAlpha = step;

  for (let k = 0; k < RINGS; k++) {
    const grow = TEXT_NEAR + (TEXT_FAR - TEXT_NEAR) * (k + 0.5) / RINGS;
    const rings = new Path2D();

    // One path per ring, so boxes that overlap fill once
    for (let i = 0; i < n; i++) {
      const at = 2 + 6 * i;
      const l = help.texts[at]! - grow;
      const t = help.texts[at + 1]! - grow;

      rings.rect(l, t, help.texts[at + 2]! + grow - l, help.texts[at + 3]! + grow - t);
    }

    target.fill(rings);
  }

  target.restore();
}

function drawSurface (target: CanvasRenderingContext2D, path: Path2D, points: PointRing, fill: string, alpha: number, sheen: Readonly<Sheen> | null, tension: number, span: GlassSpan | undefined, bounds: Bounds, gain: number, base: number, handed: boolean, capped: number, label: Readonly<Bounds> | null, help: Readonly<TextHelp> | null): void {
  target.save();
  target.globalCompositeOperation = 'source-over';

  if (alpha > 0 && !handed) {
    if (help) drawHelp(target, path, fill, alpha, base, help);
    else {
      target.globalAlpha = base * alpha;
      target.fillStyle = fill;
      target.fill(path);
    }
  }

  const lit = Math.max(gain, capped) > 0 && !handed && !!sheen && sheen.weight > 0 && (sheen.fresnel > 0 || sheen.glare > 0);
  const showSpan = !!span && span.to !== span.from;

  if (showSpan || lit) target.clip(path);

  if (showSpan) {
    const left = Math.min(span.from, span.to);
    const length = Math.abs(span.to - span.from);
    // Round caps centered on both ends; a short span shrinks them, so a thumb resting on a middle origin shows no dot
    const cap = Math.min(bounds.h / 2, length);

    target.globalAlpha = base;
    target.fillStyle = span.color;
    target.beginPath();
    target.roundRect(left - cap, bounds.y, length + 2 * cap, bounds.h, cap);
    target.fill();
  }

  if (lit && label && capped < gain) {
    // Free outside the label region and held to the ink's limit inside it
    const outside = new Path2D();

    outside.rect(bounds.x - LAYER_PAD, bounds.y - LAYER_PAD, bounds.w + 2 * LAYER_PAD, bounds.h + 2 * LAYER_PAD);
    outside.rect(label.x, label.y, label.w, label.h);
    target.save();
    target.clip(outside, 'evenodd');
    drawSheen(target, path, points, sheen, gain, tension, base);
    target.restore();

    if (capped > 0) {
      target.beginPath();
      target.rect(label.x, label.y, label.w, label.h);
      target.clip();
      drawSheen(target, path, points, sheen, capped, tension, base);
    }
  } else if (lit) {
    drawSheen(target, path, points, sheen, label ? gain : capped, tension, base);
  }

  target.restore();
}

// The rest layer's key for no label region; NaN would never match
const NO_LABEL = 1e30;

// Paths a caller hands over empty, for tracePath() to fill only where something draws with them
const untraced = new WeakSet<Path2D>();
let drewLast = true;

export function deferredPath (): Path2D {
  const path = new Path2D();

  untraced.add(path);
  return path;
}

/* The path, traced from `points` the first time it's needed */
export function tracePath (path: Path2D, points: PointRing, tension: number): Path2D {
  if (untraced.delete(path)) traceRing(path, points, tension);

  return path;
}

/* False when the paintGlass() since the last read left its canvas untouched; true when none ran, so a missed call clears */
export function glassDrew (): boolean {
  const drew = drewLast;

  drewLast = true;
  return drew;
}

// True when the outline matches the last one painted; otherwise records it and spends the rest layer
function unmoved (shade: GlassShade, { x, y, length }: PointRing): boolean {
  let same = shade.lastLength === length;

  for (let i = 0; same && i < length; i++) same = Math.abs(shade.lastX[i]! - x[i]!) < STILL && Math.abs(shade.lastY[i]! - y[i]!) < STILL;

  if (same) return true;

  shade.layerKey[0] = NaN;

  if (shade.lastX.length < length) {
    shade.lastX = new Float64Array(length);
    shade.lastY = new Float64Array(length);
  }

  shade.lastX.set(x.subarray(0, length));
  shade.lastY.set(y.subarray(0, length));
  shade.lastLength = length;

  return false;
}

/* Fill at `alpha`, the span opaque, then the Fresnel and glare at `gain`, clipped to path; ctx is in the body's local CSS px.
   `handed` leaves the fill and light to the lens; `tension` is the curve traceRing() drew the path with; inside `label` the light takes `capped`, and with no label all of it does; `help` keeps `alpha` to the text */
export function paintGlass (ctx: CanvasRenderingContext2D, path: Path2D, points: PointRing, fill: string, alpha: number, shade: GlassShade | undefined, span: GlassSpan | undefined, bounds: Bounds, gain: number, handed = false, sheen: Readonly<Sheen> | null = null, tension = 1, capped = gain, label: Readonly<Bounds> | null = null, help: Readonly<TextHelp> | null = null): void {
  // A handed surface with no span draws nothing; Firefox stalls its WebGL work when a never-drawn layer canvas is drawn each frame
  drewLast = !(handed && !(span && span.to !== span.from));

  if (!drewLast) return;

  const base = ctx.globalAlpha;

  // An unmoved outline draws its whole surface from one image, with no clip and no stroke
  if (shade && unmoved(shade, points) && 'ownerDocument' in ctx.canvas) {
    const m = ctx.getTransform();

    if (Math.abs(m.b) < 1e-9 && Math.abs(m.c) < 1e-9 && m.a > 0 && m.d > 0) {
      const x0 = Math.floor(m.e + m.a * (bounds.x - LAYER_PAD));
      const y0 = Math.floor(m.f + m.d * (bounds.y - LAYER_PAD));
      const w  = Math.ceil(m.e + m.a * (bounds.x + bounds.w + LAYER_PAD)) - x0;
      const h  = Math.ceil(m.f + m.d * (bounds.y + bounds.h + LAYER_PAD)) - y0;

      if (w > 0 && h > 0 && w * h <= LAYER_PIXELS) {
        const key  = shade.layerKey;
        const spanKey = span ? span.color : '';
        // The glare's alpha reads the ground, in 8-bit steps
        const ground = sheen ? Math.round(clamp(sheen.ground[0], 0, 1) * 255) * 65_536 + Math.round(clamp(sheen.ground[1], 0, 1) * 255) * 256 + Math.round(clamp(sheen.ground[2], 0, 1) * 255) : -1;
        const fresh = key[0] === m.a && key[1] === m.d && key[2] === m.e && key[3] === m.f && key[4] === alpha && key[5] === gain
          && key[6] === (span?.from ?? 0) && key[7] === (span?.to ?? 0) && key[8] === w * 65_536 + h && key[9] === base && key[10] === +handed && key[11] === capped
          && key[12] === (label?.x ?? NO_LABEL) && key[13] === (label?.y ?? NO_LABEL) && key[14] === (label?.w ?? NO_LABEL) && key[15] === (label?.h ?? NO_LABEL) && key[16] === ground
          && key[17] === (help?.floor ?? NO_LABEL) && key[18] === (help?.version ?? NO_LABEL) && shade.layerFill === fill && shade.layerSpan === spanKey;

        if (!fresh || !shade.layer) {
          const layer = (shade.layer ??= (ctx.canvas as HTMLCanvasElement).ownerDocument.createElement('canvas'));
          const lc    = layer.getContext('2d');

          if (!lc) {
            drawSurface(ctx, tracePath(path, points, tension), points, fill, alpha, sheen, tension, span, bounds, gain, base, handed, capped, label, help);
            return;
          }

          if (layer.width !== w) layer.width = w;
          if (layer.height !== h) layer.height = h;

          lc.setTransform(1, 0, 0, 1, 0, 0);
          lc.clearRect(0, 0, w, h);
          lc.setTransform(m.a, 0, 0, m.d, m.e - x0, m.f - y0);
          // Each step takes the caller's alpha, as the live path applies it, so a faded body looks the same from either
          drawSurface(lc, tracePath(path, points, tension), points, fill, alpha, sheen, tension, span, bounds, gain, base, handed, capped, label, help);
          key[0] = m.a;
          key[1] = m.d;
          key[2] = m.e;
          key[3] = m.f;
          key[4] = alpha;
          key[5] = gain;
          key[6] = span?.from ?? 0;
          key[7] = span?.to ?? 0;
          key[8] = w * 65_536 + h;
          key[9] = base;
          key[10] = +handed;
          key[11] = capped;
          key[12] = label?.x ?? NO_LABEL;
          key[13] = label?.y ?? NO_LABEL;
          key[14] = label?.w ?? NO_LABEL;
          key[15] = label?.h ?? NO_LABEL;
          key[16] = ground;
          key[17] = help?.floor ?? NO_LABEL;
          key[18] = help?.version ?? NO_LABEL;
          shade.layerFill = fill;
          shade.layerSpan = spanKey;
          shade.layerX = x0;
          shade.layerY = y0;
        }

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.drawImage(shade.layer, shade.layerX, shade.layerY);
        ctx.restore();

        return;
      }
    }
  }

  drawSurface(ctx, tracePath(path, points, tension), points, fill, alpha, sheen, tension, span, bounds, gain, base, handed, capped, label, help);
}
