import { luma } from '../utilities/color.js';

export type LightKind = 'point' | 'directional' | 'ambient';

// A CSS color, or an [r, g, b] triple in 0–1 from a shader uniform
export type LightColor = string | readonly [number, number, number];

// Viewport CSS px; a missing edge is unbounded
export interface LightRegion {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
  feather?: number;
}

export interface DropletLight {
  kind: LightKind;
  x?: number;
  y?: number;
  height?: number;
  angle?: number;
  elevation?: number;
  color?: LightColor;
  intensity?: number;
  softness?: number;
  region?: LightRegion | null;
  // 0–1
  caustics?: number;
  id?: string;
}

export interface LightOptions {
  scope?: Element | Document;
  flashSafety?: boolean;
}

export interface ResolvedRegion {
  top: number;
  right: number;
  bottom: number;
  left: number;
  feather: number;
}

export interface Light {
  readonly kind: LightKind;
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly angle: number;
  readonly elevation: number;
  readonly rgb: readonly [number, number, number];
  readonly intensity: number;
  readonly softness: number;
  readonly region: ResolvedRegion | null;
  readonly caustics: number;
  readonly id: string;
}

export const MAX_LIGHTS_PER_CONTROL = 4;
export const MAX_LIGHTS_PER_SCOPE = 16;

const DEFAULT_POINT_HEIGHT = 400;
const DEFAULT_ELEVATION = 45;
const DEFAULT_FEATHER = 3;

// Keeps sums finite
const MAX_INTENSITY = 1000;

const colorCache = new Map<string, readonly [number, number, number]>();

let colorCtx: CanvasRenderingContext2D | null | undefined;

// Canvas normalizes any CSS color the engine knows, oklch() and named colors included
function lightRgb (color: LightColor | undefined): readonly [number, number, number] {
  if (color === undefined) {
    return [1, 1, 1];
  }

  if (typeof color !== 'string') {
    return [clamp01(color[0]), clamp01(color[1]), clamp01(color[2])];
  }

  const cached = colorCache.get(color);

  if (cached) {
    return cached;
  }

  if (colorCtx === undefined) {
    colorCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  }

  if (!colorCtx) {
    return [1, 1, 1];
  }

  colorCtx.canvas.width = colorCtx.canvas.height = 1;
  colorCtx.clearRect(0, 0, 1, 1);
  colorCtx.fillStyle = '#fff';
  colorCtx.fillStyle = color;
  colorCtx.fillRect(0, 0, 1, 1);

  const [r = 255, g = 255, b = 255] = colorCtx.getImageData(0, 0, 1, 1).data;
  const rgb = [r / 255, g / 255, b / 255] as const;

  colorCache.set(color, rgb);

  return rgb;
}

function clamp01 (value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function finite (value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeRegion (region: LightRegion | null | undefined): ResolvedRegion | null {
  if (!region) {
    return null;
  }

  return {
    top:     finite(region.top, -Infinity),
    right:   finite(region.right, Infinity),
    bottom:  finite(region.bottom, Infinity),
    left:    finite(region.left, -Infinity),
    feather: Math.max(0, finite(region.feather, DEFAULT_FEATHER)),
  };
}

export function normalizeLight (light: DropletLight, index = 0): Light {
  const kind: LightKind = light.kind === 'point' || light.kind === 'ambient' ? light.kind : 'directional';

  // A shader's HDR color above 1 folds its excess into intensity
  const raw   = typeof light.color === 'string' || light.color === undefined ? null : light.color;
  const peak  = raw ? Math.max(finite(raw[0], 0), finite(raw[1], 0), finite(raw[2], 0)) : 0;
  const color = raw && peak > 1 ? [raw[0] / peak, raw[1] / peak, raw[2] / peak] as const : light.color;
  const boost = raw && peak > 1 ? peak : 1;

  // A point light with an elevation keeps that angle at every control; NaN means "from height"
  const elevation = kind === 'point' && light.elevation === undefined
    ? NaN
    : Math.min(90, Math.max(0, finite(light.elevation, DEFAULT_ELEVATION)));

  return Object.freeze({
    kind,
    x:         finite(light.x, 0),
    y:         finite(light.y, 0),
    height:    Math.max(1, finite(light.height, DEFAULT_POINT_HEIGHT)),
    angle:     finite(light.angle, 0),
    elevation,
    rgb:       lightRgb(color),
    intensity: Math.min(MAX_INTENSITY, Math.max(0, finite(light.intensity, 1)) * boost),
    softness:  clamp01(finite(light.softness, 0.5)),
    region:    normalizeRegion(light.region),
    caustics:  clamp01(finite(light.caustics, 0)),
    id:        light.id ?? `light-${index}`,
  });
}

export function totalLight (lights: readonly Light[]): number {
  let sum = 0;

  for (const light of lights) {
    sum += light.intensity * luma(light.rgb);
  }

  return sum;
}
