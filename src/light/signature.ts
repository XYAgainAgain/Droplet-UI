import type { Light } from './index.js';

// Coarse mode rounds to what a repaint could show: 1 px, 1°, 1% intensity, one color step
export function lightSignature (lights: readonly Light[] | null, coarse = false): string {
  if (!lights) {
    return '';
  }

  const r = (value: number, step: number): number => (coarse ? Math.round(value / step) : value);

  return lights.map((light) => [
    light.kind, r(light.x, 1), r(light.y, 1), r(light.height, 1), r(light.angle, 1), r(light.elevation, 1),
    r(light.intensity, 0.01), r(light.softness, 0.01), r(light.caustics, 0.01), light.rgb.map((c) => r(c, 1 / 255)).join(','),
    light.region ? [light.region.top, light.region.right, light.region.bottom, light.region.left, light.region.feather].map((v) => r(v, 1)).join(',') : '',
    // Any caustic keeps the engine stepping, even one too faint to round above 0
    coarse && light.caustics > 0 && light.intensity > 0 ? '~' : '',
  ].join(':')).join('|');
}

// Exact, not within signature steps: a sub-step change can reorder the per-control light cap or cross the flash threshold
export function sameLights (a: readonly Light[], b: readonly Light[]): boolean {
  return a.length === b.length && a.every((light, i) => sameLight(light, b[i]!));
}

const SCALARS = ['kind', 'x', 'y', 'height', 'angle', 'elevation', 'intensity', 'softness', 'caustics', 'id'] as const;
const EDGES   = ['top', 'right', 'bottom', 'left', 'feather'] as const;

// Object.is, since elevation can be NaN
function sameLight (a: Light, b: Light): boolean {
  return SCALARS.every((key) => Object.is(a[key], b[key]))
    && a.rgb.every((channel, i) => Object.is(channel, b.rgb[i]))
    && (a.region === b.region || (!!a.region && !!b.region && EDGES.every((key) => Object.is(a.region![key], b.region![key]))));
}
