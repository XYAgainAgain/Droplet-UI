import type { GlassRecord } from './glass/record.js';
import type { RGB } from '../utilities/color.js';

export interface MaterialRecord {
  diffuse: number;
  specular: number;
  sharpness: number;
  rim: number;
  glint: number;
  transmission: number;
  meniscus: number;
  defaultLight: boolean;
  glass?: GlassRecord;
}

export const MATTE: Readonly<MaterialRecord> = Object.freeze({ diffuse: 1, specular: 0, sharpness: 0.5, rim: 0, glint: 0, transmission: 0, meniscus: 0, defaultLight: false });

export type { RGB } from '../utilities/color.js';

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

// dirX and dirY are in the rotated painting space
export interface Incidence {
  rgb: RGB;
  intensity: number;
  softness: number;
  dirX: number;
  dirY: number;
  facing: number;
  raking: number;
}

export interface Caustic {
  rgb: RGB;
  amount: number;
}

// points in painting space, which toViewport maps to viewport px; time in s (0 under reduced motion)
export interface SurfaceExtras {
  points: ReadonlyArray<{ x: number; y: number }>;
  fill: RGB;
  toViewport: DOMMatrix;
  time: number;
  ambient: RGB;
  caustics: Caustic[];
}

export interface Shading {
  multiply: RGB;
  screen: RGB;
  lights: Incidence[];
  lightScale: number;
  darkScale: number;
}

// MAX_DARKEN and MAX_BRIGHTEN cap light's pull on a fill whatever the contrast allows; FLOOR is WCAG AA
export const MAX_DARKEN = 0.6;
export const MAX_BRIGHTEN = 0.5;
export const SHADOW = 0.5;
export const SIDE = 0.5;
export const FLOOR = 4.5;

export const DEG = Math.PI / 180;

export const screen = (a: number, b: number): number => 1 - (1 - a) * (1 - b);

export const css = (rgb: RGB, alpha = 1): string => `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha})`;

// CSS px around a surface's points: the traced curve, the shading's soft edges, and a slid sheen cache stay inside it
export const AREA_PAD = 4;

// CSS px; the caller's mask keeps only the inner half of the stroke
export const RIM_WIDTH = 3;

// The caller masks the result to the surface, so a layer fills its box instead of re-tracing the outline
export function cover (ctx: CanvasRenderingContext2D, bounds: Bounds): void {
  ctx.fillRect(bounds.x - AREA_PAD, bounds.y - AREA_PAD, bounds.w + 2 * AREA_PAD, bounds.h + 2 * AREA_PAD);
}

// A light's sheen on a w × h box: its center's offset from the box center, its radius, and the gradient's knee
export function sheenOf (light: Incidence, w: number, h: number, gloss: number): { dx: number; dy: number; radius: number; knee: number } {
  const offset = 0.55 * light.raking;

  return {
    dx:     light.dirX * offset * w / 2,
    dy:     light.dirY * offset * h / 2,
    radius: Math.max(2, Math.min(w, h) * (0.95 - 0.6 * gloss) + Math.max(w, h) * 0.12 * (1 - gloss)),
    knee:   0.35 + 0.3 * (1 - gloss),
  };
}
