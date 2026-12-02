import { linear, luma, luminance } from '../utilities/color.js';
import { cover, css, DEG, FLOOR, MAX_BRIGHTEN, MAX_DARKEN, RIM_WIDTH, screen, sheenOf, SHADOW, SIDE } from './common.js';
import type { Bounds, Incidence, MaterialRecord, RGB, Shading, SurfaceExtras } from './common.js';
import { paintCaustics } from './caustics.js';
import { paintWater, waterLights } from './water.js';

export function contrast (a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);

  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Max OKLCH hue turn in degrees; fills under CHROMA_FREE take any tint, the full cap applies from CHROMA_CAPPED
const HUE_CAP = 8;
const CHROMA_FREE = 0.02;
const CHROMA_CAPPED = 0.08;

function oklch (rgb: RGB): { c: number; h: number } {
  const lin = rgb.map(linear);
  const l = Math.cbrt(0.4122214708 * lin[0]! + 0.5363325363 * lin[1]! + 0.0514459929 * lin[2]!);
  const m = Math.cbrt(0.2119034982 * lin[0]! + 0.6806995451 * lin[1]! + 0.1073969566 * lin[2]!);
  const s = Math.cbrt(0.0883024619 * lin[0]! + 0.2817188376 * lin[1]! + 0.6299787005 * lin[2]!);
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;

  return { c: Math.hypot(a, b), h: Math.atan2(b, a) / DEG };
}

const flat = (fill: RGB, multiply: RGB, over: RGB): RGB => fill.map((c, i) => screen(c * multiply[i]!, over[i]!)) as unknown as RGB;

// A tint mixes toward its luma-matched grey until the fill's hue turns no further than the cap
function keepHue (fill: RGB, multiply: RGB, over: RGB): [RGB, RGB] {
  const base  = oklch(fill);
  const reach = Math.min(1, Math.max(0, (CHROMA_CAPPED - base.c) / (CHROMA_CAPPED - CHROMA_FREE)));
  const cap   = HUE_CAP + (180 - HUE_CAP) * reach;

  const turn = (m: RGB, o: RGB): number => {
    const seen = oklch(flat(fill, m, o));

    return seen.c < 1e-3 ? 0 : Math.abs(((seen.h - base.h + 540) % 360) - 180);
  };

  if (cap >= 180 || turn(multiply, over) <= cap) return [multiply, over];

  const mass   = luma(fill) || 1;
  const grey   = luma([fill[0] * multiply[0], fill[1] * multiply[1], fill[2] * multiply[2]]) / mass;
  const lift   = luma(over);
  const mix    = (t: number): [RGB, RGB] => [
    multiply.map((m) => grey + t * (m - grey)) as unknown as RGB,
    over.map((o) => lift + t * (o - lift)) as unknown as RGB,
  ];

  const [m, o] = mix(bisect((t) => turn(...mix(t)) <= cap));

  if (turn(m, o) <= cap) return [m, o];

  // Even a neutral screen or multiply turns some hues (blue toward violet): shrink the screen, then the multiply
  const scaled = (k: number): RGB => o.map((v) => v * k) as unknown as RGB;
  const k      = bisect((x) => turn(m, scaled(x)) <= cap);

  if (turn(m, scaled(k)) <= cap) return [m, scaled(k)];

  const none: RGB = [0, 0, 0];
  const toward = (j: number): RGB => m.map((v) => 1 - j * (1 - v)) as unknown as RGB;

  return [toward(bisect((j) => turn(toward(j), none) <= cap)), none];
}

function exposureOf (ambient: RGB, lights: readonly Incidence[]): RGB {
  const exposure: [number, number, number] = [ambient[0], ambient[1], ambient[2]];

  for (const light of lights) {
    for (let i = 0; i < 3; i++) exposure[i]! += light.rgb[i]! * light.intensity * light.facing;
  }

  return exposure;
}

function flatLayers (fill: RGB, exposure: RGB, material: Readonly<MaterialRecord>): [RGB, RGB] {
  const blend = (e: number): number => 1 + material.diffuse * (e - 1);

  return keepHue(
    fill,
    exposure.map((e) => Math.max(1 - MAX_DARKEN, Math.min(1, blend(e)))) as unknown as RGB,
    exposure.map((e) => Math.min(MAX_BRIGHTEN, Math.max(0, blend(e) - 1))) as unknown as RGB,
  );
}

// Bisects light and shadow budgets until the label holds WCAG AA (or no worse than it started) at both extremes
export function shade (fill: RGB, text: RGB | null, ambient: RGB, lights: Incidence[], material: Readonly<MaterialRecord>): Shading {
  const [multiply, over] = flatLayers(fill, exposureOf(ambient, lights), material);

  // Upper bounds on what paintShading lays down, every layer's peak stacked at one point
  const raking = (light: Incidence): number => light.intensity * light.raking * (1 - 0.6 * light.softness) * SIDE;
  const glossy = (light: Incidence): number => light.intensity * (1 - 0.4 * light.softness);
  const shown  = lights.slice(0, 2);

  const darkest = (k: number): RGB => fill.map((c, i) => {
    let value = c * (1 - k * (1 - multiply[i]!));

    for (const light of lights) value *= 1 - k * Math.min(MAX_DARKEN, raking(light) * SHADOW);

    return value;
  }) as unknown as RGB;

  const brightest = (k: number): RGB => fill.map((c, i) => {
    let value = screen(c * multiply[i]!, Math.min(MAX_BRIGHTEN, k * over[i]!));

    for (const light of lights) value = screen(value, Math.min(MAX_BRIGHTEN, light.rgb[i]! * raking(light) * k));

    for (const light of shown) {
      value = screen(value, light.rgb[i]! * Math.min(MAX_BRIGHTEN, material.specular * glossy(light) * k));
      value = screen(value, light.rgb[i]! * Math.min(MAX_BRIGHTEN, material.rim * glossy(light) * k * light.raking));
    }

    return value;
  }) as unknown as RGB;

  let lightScale = 1;
  let darkScale  = 1;

  if (text) {
    // Staying on the fill's side of the text keeps every in-between shade above the floor too
    const floor   = Math.min(FLOOR, contrast(fill, text));
    const lighter = luminance(fill) >= luminance(text);
    const fits    = (color: RGB): boolean => contrast(color, text) >= floor - 1e-6 && (luminance(color) >= luminance(text)) === lighter;

    if (!fits(darkest(1))) darkScale = bisect((k) => fits(darkest(k)));
    if (!fits(brightest(1))) lightScale = bisect((k) => fits(brightest(k)));
  }

  return {
    multiply: multiply.map((m) => 1 - darkScale * (1 - m)) as unknown as RGB,
    screen:   over.map((o) => o * lightScale) as unknown as RGB,
    lights,
    lightScale,
    darkScale,
  };
}

// The largest k in 0–1 that passes; passing at 0 is guaranteed by the floor
function bisect (passes: (k: number) => boolean): number {
  let lo = 0;
  let hi = 1;

  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;

    if (passes(mid)) lo = mid;
    else hi = mid;
  }

  return lo;
}

const wet = (material: Readonly<MaterialRecord>): boolean => material.glint > 0 || material.transmission > 0 || material.meniscus > 0;

// Whether paintShading's live phase paints anything, given the count of caustics
export function hasLiveLayers (material: Readonly<MaterialRecord>, caustics: number): boolean {
  return caustics > 0 || material.rim > 0 || wet(material);
}

// Whether the rim stroke is all the live phase paints
export function isRimOnlyLive (material: Readonly<MaterialRecord>, caustics: number): boolean {
  return caustics === 0 && !wet(material);
}

// fixed: what a steady light paints, which the shading cache can stretch; live follows the membrane or the clock
export type ShadePhase = 'all' | 'fixed' | 'live';

// bounds is in ctx's current space; the caller restores ctx state and masks the result to the surface
export function paintShading (ctx: CanvasRenderingContext2D, path: Path2D, bounds: Bounds, shading: Shading, material: Readonly<MaterialRecord>, gloss: number, extras?: SurfaceExtras, phase: ShadePhase = 'all'): void {
  const { multiply, screen: over, lights, lightScale, darkScale } = shading;
  const cx    = bounds.x + bounds.w / 2;
  const cy    = bounds.y + bounds.h / 2;
  const fixed = phase !== 'live';
  const live  = phase !== 'fixed';

  if (fixed && multiply.some((m) => m < 0.999)) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = css(multiply);
    cover(ctx, bounds);
  }

  for (const light of fixed ? lights : []) {
    if (light.raking < 1e-3) continue;

    // Half-extent of the box along the light's direction
    const reach  = Math.abs(light.dirX) * bounds.w / 2 + Math.abs(light.dirY) * bounds.h / 2 || 1;
    const amount = light.intensity * light.raking * (1 - 0.6 * light.softness) * SIDE;
    const x0     = cx + light.dirX * reach;
    const y0     = cy + light.dirY * reach;
    const x1     = cx - light.dirX * reach;
    const y1     = cy - light.dirY * reach;

    const lit = ctx.createLinearGradient(x0, y0, x1, y1);

    lit.addColorStop(0, css(light.rgb.map((c) => Math.min(MAX_BRIGHTEN, c * amount * lightScale)) as unknown as RGB));
    lit.addColorStop(0.5, 'rgba(0, 0, 0, 1)');
    lit.addColorStop(1, 'rgba(0, 0, 0, 1)');

    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = lit;
    cover(ctx, bounds);

    const dark = ctx.createLinearGradient(x0, y0, x1, y1);
    const far  = 1 - darkScale * Math.min(MAX_DARKEN, amount * SHADOW);

    dark.addColorStop(0, 'rgba(255, 255, 255, 1)');
    dark.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
    dark.addColorStop(1, css([far, far, far]));

    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = dark;
    cover(ctx, bounds);
  }

  if (fixed && over.some((o) => o > 0.001)) {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = css(over);
    cover(ctx, bounds);
  }

  if ((fixed && material.specular > 0) || (live && material.rim > 0)) {
    paintGloss(ctx, path, bounds, lights.slice(0, 2), material, gloss, lightScale, phase);
  }

  // Caustics and the gloss sheen are both screens, which commute, so the split keeps the result
  if (live && !isRimOnlyLive(material, extras?.caustics.length ?? 0)) {
    if (extras?.caustics.length) {
      paintCaustics(ctx, bounds, extras, lightScale);
    }

    if (wet(material)) {
      paintWater(ctx, bounds, waterLights(lights, extras?.ambient), material, extras);
    }
  }

  ctx.globalCompositeOperation = 'source-over';
}

// The sheen is fixed (it stretches with the body); the rim is live
function paintGloss (ctx: CanvasRenderingContext2D, path: Path2D, bounds: Bounds, lights: Incidence[], material: Readonly<MaterialRecord>, gloss: number, lightScale: number, phase: ShadePhase): void {
  const cx      = bounds.x + bounds.w / 2;
  const cy      = bounds.y + bounds.h / 2;

  ctx.globalCompositeOperation = 'screen';

  for (const light of lights) {
    const strength = light.intensity * (1 - 0.4 * light.softness) * lightScale;

    if (strength < 1e-3) continue;

    const peak = Math.min(MAX_BRIGHTEN, material.specular * strength);

    if (phase !== 'live' && peak > 0) {
      const { dx, dy, radius, knee } = sheenOf(light, bounds.w, bounds.h, gloss);
      const sheen = ctx.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, radius);

      sheen.addColorStop(0, css(light.rgb.map((c) => c * peak) as unknown as RGB));
      sheen.addColorStop(knee, css(light.rgb.map((c) => c * peak * 0.35) as unknown as RGB));
      sheen.addColorStop(1, 'rgba(0, 0, 0, 1)');

      ctx.fillStyle = sheen;
      cover(ctx, bounds);
    }

    if (phase !== 'fixed' && material.rim > 0 && light.raking > 1e-3) {
      const reach = Math.abs(light.dirX) * bounds.w / 2 + Math.abs(light.dirY) * bounds.h / 2 || 1;
      const rim   = ctx.createLinearGradient(cx + light.dirX * reach, cy + light.dirY * reach, cx, cy);
      const level = Math.min(MAX_BRIGHTEN, material.rim * strength * light.raking);

      rim.addColorStop(0, css(light.rgb.map((c) => c * level) as unknown as RGB));
      rim.addColorStop(0.6, 'rgba(0, 0, 0, 1)');
      rim.addColorStop(1, 'rgba(0, 0, 0, 1)');

      ctx.lineWidth   = RIM_WIDTH;
      ctx.lineJoin    = 'round';
      ctx.strokeStyle = rim;
      ctx.stroke(path);
    }
  }
}
