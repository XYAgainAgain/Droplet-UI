import { linear, luma } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import { FLOOR } from '../common.js';
import { INK_LUMINANCE } from './ink.js';
import type { GlassInk } from './record.js';

export interface GlassFillRecord {
  readonly ink: GlassInk;
  readonly fill: number;
}

// Half a byte against the ink per channel, so an 8-bit composite still passes
const ROUNDING = 0.5 / 255;
// A saturated pixel rounds each channel, which can move its luminance past half a grey step
const HEADROOM = 1 / 255;

// A tone near FLOOR swings the fill from its floor toward 1 across a few bytes of backdrop
const TONE_TARGET = 6;

// Alpha per second; a fill thinner than its target is the direction that fails AA, so it rises faster
export const FILL_RISE = 16;
export const FILL_FALL = 1;

// s, so a stalled frame steps at most FILL_RISE × MAX_DT
const MAX_DT = 1 / 30;

const WHITE: RGB = [1, 1, 1];
const BLACK: RGB = [0, 0, 0];

const scratch: [number, number, number] = [0, 0, 0];
const scratchGrey: [number, number, number] = [0, 0, 0];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

// Light ink needs the composite under a luminance ceiling, dark ink over a floor
function limitOf (ink: GlassInk, target: number): number {
  const li = INK_LUMINANCE[ink];

  return ink === 'light' ? (li + 0.05) / target - 0.05 : target * (li + 0.05) - 0.05;
}

/** WCAG's contrast floor for large text: 24 px and up, or 18.66 px bold. */
export const LARGE_FLOOR = 3;

const LIMIT: Readonly<Record<GlassInk, number>> = { light: limitOf('light', FLOOR), dark: limitOf('dark', FLOOR) };
const LARGE_LIMIT: Readonly<Record<GlassInk, number>> = { light: limitOf('light', LARGE_FLOOR), dark: limitOf('dark', LARGE_FLOOR) };

/** The highest relative luminance under light ink that still passes once the composite rounds to 8 bits. */
export const LIGHT_CEILING = linear(encode(LIMIT.light) - HEADROOM);

/** The lowest relative luminance under dark ink that still passes once the composite rounds to 8 bits. */
export const DARK_FLOOR = linear(encode(LIMIT.dark) + HEADROOM);

/** LIGHT_CEILING for large text. */
export const LIGHT_CEILING_LARGE = linear(encode(LARGE_LIMIT.light) - HEADROOM);

/** DARK_FLOOR for large text. */
export const DARK_FLOOR_LARGE = linear(encode(LARGE_LIMIT.dark) + HEADROOM);

// sRGB-encoded blending, as CSS and canvas 2D composite; the clamp at 0 keeps luminance convex in alpha
function compositeLuminance (ink: GlassInk, tone: RGB, back: RGB, alpha: number): number {
  const bias = ink === 'light' ? ROUNDING : -ROUNDING;

  for (let i = 0; i < 3; i++) scratch[i] = linear(Math.max(0, alpha * tone[i]! + (1 - alpha) * back[i]! + bias));

  return luma(scratch);
}

const clears = (ink: GlassInk, lum: number, limit = LIMIT[ink]): boolean => (ink === 'light' ? lum <= limit : lum >= limit);

const passesAt = (ink: GlassInk, tone: RGB, back: RGB, alpha: number, limit = LIMIT[ink]): boolean => clears(ink, compositeLuminance(ink, tone, back, alpha), limit);

// Infinity when no alpha passes
function need (ink: GlassInk, floor: number, tone: RGB, backdrop: RGB, limit = LIMIT[ink]): number {
  let lo = clamp01(floor);

  if (passesAt(ink, tone, backdrop, lo, limit)) return lo;
  if (!passesAt(ink, tone, backdrop, 1, limit)) return Infinity;

  // Composite luminance is convex in alpha, so past a failing floor the passing alphas form one interval ending at 1
  let hi = 1;

  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;

    if (clears(ink, compositeLuminance(ink, tone, backdrop, mid), limit)) hi = mid;
    else lo = mid;
  }

  return hi;
}

/** Smallest alpha at or above the record's fill where its ink passes; 1 when nothing does, which a boundTone tone rules out. */
export function fillOver ({ ink, fill }: GlassFillRecord, tone: RGB, backdrop: RGB): number {
  return Math.min(1, need(ink, fill, tone, backdrop));
}

/** Reads the backdrop as the grey of that relative luminance. */
export function fillOverLuminance (glass: GlassFillRecord, tone: RGB, backdropLuminance: number): number {
  const grey = encode(clamp01(backdropLuminance));

  scratchGrey[0] = scratchGrey[1] = scratchGrey[2] = grey;

  return fillOver(glass, tone, scratchGrey);
}

/** The fill with no light declared; every backdrop lies between black and white channel by channel, so both bound it. */
export function fillBlind (glass: GlassFillRecord, tone: RGB): number {
  return Math.max(fillOver(glass, tone, WHITE), fillOver(glass, tone, BLACK));
}

const stepOf = (dtSeconds: number): number => (dtSeconds > 0 ? Math.min(MAX_DT, dtSeconds) : 0);

export function easeFill (current: number, target: number, dtSeconds: number): number {
  const dt = stepOf(dtSeconds);
  const to = clamp01(target);

  return to > current ? Math.min(to, current + FILL_RISE * dt) : Math.max(to, current - FILL_FALL * dt);
}

/** One eased step toward fillOver(). Dark ink over a saturated backdrop can fail between two passing alphas, so a thinning step that fails falls at FILL_RISE. */
export function stepFill (glass: GlassFillRecord, tone: RGB, backdrop: RGB, current: number, dtSeconds: number): number {
  return stepToward(glass.ink, fillOver(glass, tone, backdrop), tone, backdrop, current, dtSeconds);
}

function stepToward (ink: GlassInk, target: number, tone: RGB, backdrop: RGB, current: number, dtSeconds: number): number {
  const next = easeFill(current, target, dtSeconds);

  if (next >= current || passesAt(ink, tone, backdrop, next)) return next;

  return Math.max(target, current - FILL_RISE * stepOf(dtSeconds));
}

export interface GlassInkState {
  ink: GlassInk;
  fill: number;
}

// Per channel; the other ink takes over only if it wins with the backdrop this far toward its failing side
export const INK_HYSTERESIS = 4 / 255;

const scratchShift: [number, number, number] = [0, 0, 0];

const otherInk = (ink: GlassInk): GlassInk => (ink === 'light' ? 'dark' : 'light');

// A composite is monotone per channel, so per-channel bounds cover every color between them, saturated ones included
const backFor = (ink: GlassInk, darkest: RGB, brightest: RGB): RGB => (ink === 'light' ? brightest : darkest);

function shifted (back: RGB, by: number): RGB {
  for (let i = 0; i < 3; i++) scratchShift[i] = clamp01(back[i]! + by);

  return scratchShift;
}

/** The least alpha of the shadow color `halo` over `back` that holds `ink` at 4.5:1, or at LARGE_FLOOR for large text; 1 when full strength falls short. `back` moves `margin` toward the ink's failing side, past a byte of headroom. */
export function shadeAlpha (ink: GlassInk, halo: RGB, back: RGB, large: boolean, margin = 0): number {
  const by = margin + HEADROOM;

  return Math.min(1, need(ink, 0, halo, shifted(back, ink === 'light' ? by : -by), large ? LARGE_LIMIT[ink] : LIMIT[ink]));
}

/** True when `ink` passes at the fill `fill` over `back`, with `back` moved `margin` toward that ink's failing side; 3:1 for `large` text, else 4.5:1. */
export function passesBare (ink: GlassInk, fill: number, tone: RGB, back: RGB, margin = 0, large = false): boolean {
  const floor = clamp01(fill);

  return need(ink, floor, tone, shifted(back, ink === 'light' ? margin : -margin), large ? LARGE_LIMIT[ink] : LIMIT[ink]) <= floor;
}

/** True on the frame the ink flips, so the host writes INK_ATTRIBUTE then only. `darkest` and `brightest` bound what is behind the glass per channel; with nothing known, pass black and white. */
export function stepInk (glass: GlassFillRecord, tone: RGB, darkest: RGB, brightest: RGB, state: GlassInkState, dtSeconds: number, protect = true): boolean {
  const floor = clamp01(glass.fill);
  const held  = need(state.ink, floor, tone, backFor(state.ink, darkest, brightest));
  const rival = otherInk(state.ink);
  const rivalBack = backFor(rival, darkest, brightest);
  const wins  = need(rival, floor, tone, shifted(rivalBack, rival === 'light' ? INK_HYSTERESIS : -INK_HYSTERESIS));

  // Both inks passing at the floor takes inks 20.25:1 apart, and these are 18:1, so the preference clause guards a future ink
  const flip = wins < held || (wins === floor && rival === glass.ink) || (held === Infinity && need(rival, floor, tone, rivalBack) < Infinity);

  if (flip) state.ink = rival;

  const back = backFor(state.ink, darkest, brightest);

  if (!protect) state.fill = easeFill(state.fill, floor, dtSeconds);
  else {
    const target = Math.min(1, need(state.ink, floor, tone, back));

    // The one step past FILL_RISE: the new ink passes on the frame it appears
    state.fill = flip && !passesAt(state.ink, tone, back, state.fill) ? target : stepToward(state.ink, target, tone, back, state.fill, dtSeconds);
  }

  return flip;
}

/** Seeds `state` for a host's first frame, with no easing and no bias toward the ink it holds. */
export function settleInk (glass: GlassFillRecord, tone: RGB, darkest: RGB, brightest: RGB, state: GlassInkState, protect = true): void {
  const floor = clamp01(glass.fill);
  const alt   = otherInk(glass.ink);
  const own   = need(glass.ink, floor, tone, backFor(glass.ink, darkest, brightest));
  const other = need(alt, floor, tone, backFor(alt, darkest, brightest));

  state.ink  = other < own ? alt : glass.ink;
  state.fill = protect ? Math.min(1, own, other) : floor;
}

// Inverse of linear() from utilities/color, for 0–1
function encode (c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

// Björn Ottosson's matrices; shade.ts keeps a private forward-only copy
function toOklab (rgb: RGB): [number, number, number] {
  const r = linear(rgb[0]);
  const g = linear(rgb[1]);
  const b = linear(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

// Linear sRGB, unclamped
function fromOklab (L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

const EPSILON = 1e-6;
const inGamut = (lin: readonly number[]): boolean => lin.every((c) => c >= -EPSILON && c <= 1 + EPSILON);

// The color at lightness L on the tint's hue, with chroma cut only as far as sRGB requires
function toneAt (L: number, a: number, b: number): RGB {
  let k = 1;

  if (!inGamut(fromOklab(L, a, b))) {
    let lo = 0;

    for (let i = 0; i < 20; i++) {
      const mid = (lo + k) / 2;

      if (inGamut(fromOklab(L, a * mid, b * mid))) lo = mid;
      else k = mid;
    }

    k = lo;
  }

  return fromOklab(L, a * k, b * k).map((c) => encode(clamp01(c))) as unknown as RGB;
}

const toneClears = (ink: GlassInk, tone: RGB): boolean => {
  const lum = luma(tone.map(linear) as unknown as RGB);

  return ink === 'light' ? lum <= limitOf('light', TONE_TARGET) : lum >= limitOf('dark', TONE_TARGET);
};

/** The tint itself when either ink passes on it at full alpha, so an accent keeps its color; otherwise `boundTone()`. */
export function accentTone (ink: GlassInk, tint: RGB): RGB {
  const start: RGB = [clamp01(tint[0]), clamp01(tint[1]), clamp01(tint[2])];

  return toneClears('light', start) || toneClears('dark', start) ? start : boundTone(ink, start);
}

/** Nearest OKLab lightness on the tint's hue where the ink passes at full alpha; allocates, so call it on tint change only. */
export function boundTone (ink: GlassInk, tint: RGB): RGB {
  const start: RGB = [clamp01(tint[0]), clamp01(tint[1]), clamp01(tint[2])];

  if (toneClears(ink, start)) return start;

  const [L, a, b] = toOklab(start);
  let pass = ink === 'light' ? 0 : 1;
  let fail = L;

  for (let i = 0; i < 24; i++) {
    const mid = (pass + fail) / 2;

    if (toneClears(ink, toneAt(mid, a, b))) pass = mid;
    else fail = mid;
  }

  return toneAt(pass, a, b);
}
