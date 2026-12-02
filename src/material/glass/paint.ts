import type { PointRing } from '../../element/painter.js';
import type { Light } from '../../light/index.js';
import { linear, luma } from '../../utilities/color.js';
import type { Bounds, Incidence, RGB } from '../common.js';
import { incidences } from '../incidence.js';
import { glassShades, reuseShade } from '../lit/cache.js';
import type { GlassShade, Reuse } from '../lit/cache.js';
import { overlaps } from '../lit/region.js';
import type { GlassRecord } from './record.js';

// Rim band, CSS px, as a share of the bezel: the Fresnel term lives at the steep outer edge
const RIM_SHARE = 0.06;
const RIM_MIN = 1;
const RIM_MAX = 4;

// Peak alpha of either highlight, so neither ever reads as an opaque stroke
const PEAK = 0.9;

// From the lens shader: a rim keeps 15% on the far side and rises as (dot with the sun)^1.5 toward it
const FAR = 0.15;

// The lens shader's mean of the rim term over every azimuth, for a light with no direction
const FLAT = 0.39;

// One clipped stroke carries the rim
const RIM_ALPHA = 0.75;

/** The canvas rim's peak alpha at `gain`, which a merged lens draws in its place; 0 with no rim. */
export function rimAlpha (shade: GlassShade | undefined, gain: number): number {
  return shade?.rim && gain > 0 ? RIM_ALPHA * gain * shade.rimPeak : 0;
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

const rgba = (rgb: readonly number[], alpha: number): string =>
  `rgba(${Math.round(rgb[0]! * 255)}, ${Math.round(rgb[1]! * 255)}, ${Math.round(rgb[2]! * 255)}, ${alpha.toFixed(4)})`;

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
export function glassShade (ctx: CanvasRenderingContext2D, input: ShadeInput, now: number): Reuse {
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
    layer: entry?.layer ?? null, layerKey: new Float64Array(11).fill(NaN), layerFill: '', layerSpan: '', layerX: 0, layerY: 0,
    lastX: entry?.lastX ?? new Float64Array(0), lastY: entry?.lastY ?? new Float64Array(0), lastLength: 0,
  };

  buildHighlights(ctx, fresh, input);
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

function buildHighlights (ctx: CanvasRenderingContext2D, entry: GlassShade, input: ShadeInput): void {
  const { points, bounds, glass, viewX, viewY, rotation } = input;
  const lights = input.lights?.filter((_, i) => entry.reach & (1 << i)) ?? [];

  if (!lights.length) return;

  const seen  = incidences(lights, viewX, viewY, rotation);
  const light: KeyLight = { ...NO_KEY, color: [1, 1, 1] };
  const key   = keyLight(seen, light);

  shadeKeys.set(entry, light);

  if (bounds.w <= 0 || bounds.h <= 0 || glass.bezel <= 0) return;

  const hw      = bounds.w / 2;
  const hh      = bounds.h / 2;
  const cx      = bounds.x + hw;
  const cy      = bounds.y + hh;
  const half    = Math.min(hw, hh);
  const bezel   = clamp(glass.bezel, 1, Math.max(1, half));
  const ambient = light.ambient;
  const power   = light.power;
  const color   = [...light.color] as unknown as RGB;
  const sheen   = color.map((c) => 1 + (c - 1) * 0.6) as unknown as RGB;
  const rimPeak = clamp(0.5 * glass.rim * (ambient * 0.5 + power * 1.2), 0, PEAK);
  const aimed   = !!key && Math.hypot(key.dirX, key.dirY) > 1e-6;

  entry.rimWidth = clamp(bezel * RIM_SHARE, RIM_MIN, RIM_MAX);
  entry.cx = cx;
  entry.cy = cy;
  entry.rimRgb = sheen;
  entry.specRgb = color;

  if (rimPeak > 0 && aimed) {
    // Spans the outline's extent along the light, so the sun-facing edge takes the full peak
    const reach = Math.max(1, hw * Math.abs(key.dirX) + hh * Math.abs(key.dirY));
    const rim   = ctx.createLinearGradient(cx - key.dirX * reach, cy - key.dirY * reach, cx + key.dirX * reach, cy + key.dirY * reach);

    for (const t of [0, 0.5, 0.625, 0.75, 0.875, 1]) rim.addColorStop(t, rgba(sheen, rimPeak * rimAt(2 * t - 1)));

    entry.rim = rim;
    entry.rimPeak = rimPeak;
    entry.dirX = key.dirX;
    entry.dirY = key.dirY;
    entry.reachLen = reach;
  } else if (rimPeak > 0) {
    entry.rim = rgba(sheen, rimPeak * FLAT);
    entry.rimPeak = rimPeak;
  }

  const specPeak = aimed ? clamp(0.9 * glass.spec * power * (0.3 + 0.7 * key.raking), 0, PEAK) : 0;

  if (specPeak <= 0 || !aimed) return;

  let px = cx;
  let py = cy;

  if (points.length < 3) {
    // A two-point ring is a capsule's box, so its support toward the light is on the capsule, not a corner
    const len = Math.hypot(key.dirX, key.dirY);
    const ux  = key.dirX / len;
    const uy  = key.dirY / len;

    px = cx + Math.sign(ux) * (hw - half) + half * ux;
    py = cy + Math.sign(uy) * (hh - half) + half * uy;
  } else {
    let best = -Infinity;

    for (let i = 0; i < points.length; i++) {
      const along = points.x[i]! * key.dirX + points.y[i]! * key.dirY;

      if (along > best) {
        best = along;
        px = points.x[i]!;
        py = points.y[i]!;
      }
    }
  }

  // Inward from the light-facing edge onto the bezel's curve
  const inset = Math.min(bezel * 0.3, half * 0.5);
  const r     = clamp(bezel * 0.45, 3, Math.max(3, half * 0.9));
  const x     = px - key.dirX * inset;
  const y     = py - key.dirY * inset;
  const spec  = ctx.createRadialGradient(x, y, 0, x, y, r);

  spec.addColorStop(0, rgba(color, specPeak));
  spec.addColorStop(1, rgba(color, 0));

  entry.spec = spec;
  entry.specX = x;
  entry.specY = y;
  entry.specR = r;
  entry.specPeak = specPeak;
}

// The rim gradient's value at `along`, -1 on the far side to 1 facing the light
const rimAt = (along: number): number => FAR + (1 - FAR) * Math.max(0, along) ** 1.5;

// Directions around the outline, at the rim band and on the bezel inside it, then the center; fixed, so the flash gate keeps its history
export const GLASS_GRID: ReadonlyArray<readonly [number, number, number]> = Object.freeze([
  ...[0, 1].flatMap((band) => Array.from({ length: 16 }, (_, i) => Object.freeze([Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8), band] as const))),
  Object.freeze([0, 0, 2] as const),
]);

const point: [number, number, number] = [0, 0, 0];

/** The most a drawn lens's glow adds behind the fill: `rgb` at gain 1, on the edge away from (`sunX`, `sunY`), capped per channel at `cap`. */
export interface GlowBound {
  rgb: [number, number, number];
  sunX: number;
  sunY: number;
  cap: RGB | null;
}

// cos(a) − cos(a − δ) ≤ δ, so a sample's direction within 45° of the shader's normal keeps the bound
const GLOW_PAD = 0.8;

/* Writes `glow` from the look's fields; the lens's glow line, with om² and |N.xy| at their maximum of 1 */
export function glowBound (glass: Readonly<GlassRecord>, tint: RGB, key: Readonly<KeyLight>, cap: RGB | null, glow: GlowBound): GlowBound {
  const raking = Math.hypot(key.dirX, key.dirY);
  // The shader drops the glow when the key light has no direction across the screen
  const lit    = raking > 1e-3 ? key.power * glass.glow * 2.6 : 0;

  for (let c = 0; c < 3; c++) glow.rgb[c] = Math.max(0, key.color[c]! * tint[c]! * lit);

  glow.sunX = lit > 0 ? key.dirX / raking : 0;
  glow.sunY = lit > 0 ? key.dirY / raking : 0;
  glow.cap = cap;

  return glow;
}

/** Channel `c` of `back` with the glow added at outward direction (`ux`, `uy`) and `gain`. */
export function glowed (glow: GlowBound | null, back: number, c: number, ux: number, uy: number, gain: number): number {
  if (!glow || gain <= 0 || glow.rgb[c]! <= 0) return back;

  const length = Math.hypot(ux, uy);
  const facing = length > 1e-9 ? -(ux * glow.sunX + uy * glow.sunY) / length : 0;
  const add    = gain * glow.rgb[c]! * clamp(facing + GLOW_PAD, 0, 1);

  return Math.min(back + add, glow.cap ? Math.max(back, glow.cap[c]!) : 1, 1);
}

/** WCAG luminance at each GLASS_GRID point of fill, rim, and specular over `back` and any lens glow, with the light at `gain`; writes `out`. */
export function glassLevels (shade: GlassShade | undefined, bounds: Bounds, tone: RGB, alpha: number, back: RGB, gain: number, out: number[], glow: GlowBound | null = null): number[] {
  const hw   = bounds.w / 2;
  const hh   = bounds.h / 2;
  const cx   = bounds.x + hw;
  const cy   = bounds.y + hh;
  const r    = Math.min(hw, hh) / 2;
  const rimW = shade?.rimWidth ?? 0;

  out.length = GLASS_GRID.length;

  for (let i = 0; i < GLASS_GRID.length; i++) {
    const [ux, uy, band] = GLASS_GRID[i]!;
    const depth = band === 0 ? rimW / 2 : Math.max(rimW * 2, Math.min(hw, hh) * 0.2);
    const x = band === 2 ? cx : cx + Math.sign(ux) * (hw - r) + r * ux - ux * depth;
    const y = band === 2 ? cy : cy + Math.sign(uy) * (hh - r) + r * uy - uy * depth;

    let rimA  = 0;
    let specA = 0;

    if (shade && band === 0 && shade.rim) {
      const along = shade.reachLen > 0 ? ((x - shade.cx) * shade.dirX + (y - shade.cy) * shade.dirY) / shade.reachLen : NaN;

      rimA = RIM_ALPHA * gain * shade.rimPeak * (Number.isNaN(along) ? FLAT : rimAt(clamp(along, -1, 1)));
    }

    if (shade?.spec) specA = gain * shade.specPeak * Math.max(0, 1 - Math.hypot(x - shade.specX, y - shade.specY) / shade.specR);

    for (let c = 0; c < 3; c++) {
      let v = glowed(glow, back[c]!, c, ux, uy, gain) * (1 - alpha) + tone[c]! * alpha;

      if (shade) v = v * (1 - rimA) + shade.rimRgb[c]! * rimA;
      if (shade) v = v * (1 - specA) + shade.specRgb[c]! * specA;
      point[c] = linear(clamp(v, 0, 1));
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

function drawSurface (target: CanvasRenderingContext2D, path: Path2D, fill: string, alpha: number, shade: GlassShade | undefined, span: GlassSpan | undefined, bounds: Bounds, gain: number, base: number, merged: boolean): void {
  target.save();
  target.globalCompositeOperation = 'source-over';

  if (alpha > 0 && !merged) {
    target.globalAlpha = base * alpha;
    target.fillStyle = fill;
    target.fill(path);
  }

  const lit = gain > 0 && !!shade && (!!shade.rim || !!shade.spec);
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

  if (lit && shade.rim && !merged) {
    // Clipped, a stroke keeps only its inner half
    target.strokeStyle = shade.rim;
    target.lineJoin = 'round';
    target.globalAlpha = base * RIM_ALPHA * gain;
    target.lineWidth = shade.rimWidth * 2;
    target.stroke(path);
  }

  if (lit && shade.spec) {
    target.globalAlpha = base * gain;
    target.fillStyle = shade.spec;
    target.fillRect(shade.specX - shade.specR, shade.specY - shade.specR, shade.specR * 2, shade.specR * 2);
  }

  target.restore();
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

/* Fill at `alpha`, the span opaque, then the rim and specular at `gain`, source-over and clipped to path; ctx is in the body's local CSS px. `merged` leaves the fill and rim to the lens */
export function paintGlass (ctx: CanvasRenderingContext2D, path: Path2D, points: PointRing, fill: string, alpha: number, shade: GlassShade | undefined, span: GlassSpan | undefined, bounds: Bounds, gain: number, merged = false): void {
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
        const fresh = key[0] === m.a && key[1] === m.d && key[2] === m.e && key[3] === m.f && key[4] === alpha && key[5] === gain
          && key[6] === (span?.from ?? 0) && key[7] === (span?.to ?? 0) && key[8] === w * 65_536 + h && key[9] === base && key[10] === +merged && shade.layerFill === fill && shade.layerSpan === spanKey;

        if (!fresh || !shade.layer) {
          const layer = (shade.layer ??= (ctx.canvas as HTMLCanvasElement).ownerDocument.createElement('canvas'));
          const lc    = layer.getContext('2d');

          if (!lc) {
            drawSurface(ctx, path, fill, alpha, shade, span, bounds, gain, base, merged);
            return;
          }

          if (layer.width !== w) layer.width = w;
          if (layer.height !== h) layer.height = h;

          lc.setTransform(1, 0, 0, 1, 0, 0);
          lc.clearRect(0, 0, w, h);
          lc.setTransform(m.a, 0, 0, m.d, m.e - x0, m.f - y0);
          // Each step takes the caller's alpha, as the live path applies it, so a faded body looks the same from either
          drawSurface(lc, path, fill, alpha, shade, span, bounds, gain, base, merged);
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
          key[10] = +merged;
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

  drawSurface(ctx, path, fill, alpha, shade, span, bounds, gain, base, merged);
}
