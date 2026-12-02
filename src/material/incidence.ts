import { MAX_LIGHTS_PER_CONTROL } from '../light/index.js';
import type { Light } from '../light/index.js';

import { luma } from '../utilities/color.js';
import { DEG } from './common.js';
import type { Incidence, RGB } from './common.js';

const order = (a: number | string, b: number | string): number => (a < b ? -1 : a > b ? 1 : 0);
const bare  = (id: string): string => id.replace(/(~\d+)+$/, '');

// NaN sorts as -1, since NaN compares unequal to everything
const fieldsOf = (light: Light): Array<number | string> => {
  const r = light.region;

  return [
    light.kind, light.intensity, light.x, light.y, light.height, light.angle, Number.isNaN(light.elevation) ? -1 : light.elevation,
    ...light.rgb, light.softness, light.caustics, r ? 1 : 0, r?.top ?? 0, r?.right ?? 0, r?.bottom ?? 0, r?.left ?? 0, r?.feather ?? 0,
  ];
};

// Ties fall to the id, so painters and capKey see one order; lights sharing an id compare fields first
const brighter = (a: Light, b: Light): number => {
  const by = b.intensity * luma(b.rgb) - a.intensity * luma(a.rgb) || order(bare(a.id), bare(b.id));

  if (by) return by;

  const p = fieldsOf(a);
  const q = fieldsOf(b);

  for (let i = 0; i < p.length; i++) {
    const c = order(p[i]!, q[i]!);

    if (c) return c;
  }

  return order(a.id, b.id);
};

// Every ambient light (position-free, so their sum is exact), then the strongest positional ones
export function strongest (lights: readonly Light[]): Light[] {
  const ambient: Light[] = [];
  const positional: Light[] = [];

  for (const light of lights) (light.kind === 'ambient' ? ambient : positional).push(light);

  positional.sort(brighter);

  return [...ambient, ...positional.slice(0, MAX_LIGHTS_PER_CONTROL)];
}

// (cx, cy) in viewport px; angles run clockwise from 0° up
export function incidences (lights: readonly Light[], cx: number, cy: number, rotation = 0): { ambient: RGB; lights: Incidence[] } {
  const ambient: [number, number, number] = [0, 0, 0];
  const out: Incidence[] = [];

  for (const light of strongest(lights)) {
    if (light.kind === 'ambient') {
      for (let i = 0; i < 3; i++) ambient[i]! += light.rgb[i]! * light.intensity;
      continue;
    }

    let dx: number;
    let dy: number;
    let elevation: number;

    if (light.kind === 'point') {
      dx = light.x - cx;
      dy = light.y - cy;

      const distance = Math.hypot(dx, dy);

      elevation = Number.isNaN(light.elevation) ? Math.atan2(light.height, distance) : light.elevation * DEG;
    } else {
      dx = Math.sin(light.angle * DEG);
      dy = -Math.cos(light.angle * DEG);
      elevation = light.elevation * DEG;
    }

    const length = Math.hypot(dx, dy);
    const cos    = Math.cos(-rotation);
    const sin    = Math.sin(-rotation);
    const ux     = length > 1e-6 ? dx / length : 0;
    const uy     = length > 1e-6 ? dy / length : 0;

    out.push({
      rgb:       light.rgb,
      intensity: light.intensity,
      softness:  light.softness,
      dirX:      ux * cos - uy * sin,
      dirY:      ux * sin + uy * cos,
      facing:    Math.sin(elevation),
      raking:    length > 1e-6 ? Math.cos(elevation) : 0,
    });
  }

  return { ambient, lights: out };
}

// Order-free key of the kept lights and sheen pair, so near-equal lights trading places don't change it;
// `zoned` (lights reaching only part of the control) keys the whole order, since each zone caps its subset
export function capKey (lights: readonly Light[], zoned = false): string {
  let positional = 0;

  for (const light of lights) if (light.kind !== 'ambient') positional++;

  // With two or fewer the sheen pair can't change, and with four or fewer every light is kept
  if (positional <= 2) return '';

  if (zoned) return lights.filter((light) => light.kind !== 'ambient').sort(brighter).map((light) => light.id).join('>');

  const kept = strongest(lights).filter((light) => light.kind !== 'ambient').map((light) => light.id);
  const pair = kept.slice(0, 2).sort().join(',');

  return positional > MAX_LIGHTS_PER_CONTROL ? `${[...kept].sort().join(',')}/${pair}` : pair;
}
