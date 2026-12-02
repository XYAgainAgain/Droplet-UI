import type { Light } from '../light/index.js';

import { luminance } from '../utilities/color.js';
import { MAX_BRIGHTEN, MAX_DARKEN, screen, sheenOf, SHADOW, SIDE } from './common.js';
import type { Incidence, MaterialRecord, RGB, Shading } from './common.js';
import { incidences } from './incidence.js';
import { shade } from './shade.js';

// Viewport px between sample columns and rows: a full-height unsampled strip on a surface up to 580 px tall stays under
// WCAG's small-area allowance (341×256 px of a 1024×768 screen); past SAMPLE_MAX per side they spread wider
const SAMPLE_STEP = 150;
const SAMPLE_MAX = 8;

export type SampleGrid = ReadonlyArray<readonly [x: number, y: number, fill: number]>;

const grids = new Map<string, SampleGrid>();

// Fractions of the half-extents, sized from the canvas so a wobble never changes the grid;
// one layer per fill, so a bright fill can't hide a dim one's flash
export function sampleGrid (width: number, height: number, fills = 1): SampleGrid {
  const nx  = Math.min(SAMPLE_MAX, Math.max(3, Math.ceil((0.9 * width) / SAMPLE_STEP) + 1));
  const ny  = Math.min(SAMPLE_MAX, Math.max(3, Math.ceil((0.9 * height) / SAMPLE_STEP) + 1));
  const key = `${nx}x${ny}x${fills}`;

  let grid = grids.get(key);

  if (!grid) {
    const out: [number, number, number][] = [];

    for (let f = 0; f < fills; f++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) out.push([-0.9 + (1.8 * i) / (nx - 1), -0.9 + (1.8 * j) / (ny - 1), f]);
      }
    }

    grids.set(key, grid = Object.freeze(out));
  }

  return grid;
}

const NEUTRAL: { ambient: RGB; lights: Incidence[] } = { ambient: [1, 1, 1], lights: [] };

export interface Sampler {
  // Bit i set where lights[i] reaches the point
  masks: number[];
  // gain scales the lights in only (a bitmask over lights); without only, every light and the plain fill
  levels (gain: number, only?: number): number[];
}

// Center (x, y) in viewport px; extents and sample offsets in the painter's local space, which toView (2×2, row-major)
// maps to viewport px for region tests; rotation in radians
export interface SampleBox {
  x: number;
  y: number;
  ex: number;
  ey: number;
  rotation?: number;
  toView?: readonly [number, number, number, number];
}

// WCAG luminance at each grid point for its layer's fill, lit by the lights whose regions hold it
export function surfaceSampler (fills: readonly RGB[], text: RGB | null, lights: readonly Light[], material: Readonly<MaterialRecord>, gloss: number, box: SampleBox, grid: SampleGrid): Sampler {
  const [m0, m1, m2, m3] = box.toView ?? [1, 0, 0, 1];

  const masks = grid.map(([fx, fy]) => {
    const dx = fx * box.ex;
    const dy = fy * box.ey;
    const px = box.x + m0 * dx + m1 * dy;
    const py = box.y + m2 * dx + m3 * dy;

    let mask = 0;

    lights.forEach((light, i) => {
      const r = light.region;

      if (!r || (py >= r.top && py <= r.bottom && px >= r.left && px <= r.right)) mask |= 1 << i;
    });

    return mask;
  });

  const hitsFor = (set: readonly Light[]): Map<number, { ambient: RGB; lights: Incidence[] }> => {
    const out = new Map<number, { ambient: RGB; lights: Incidence[] }>();

    for (const mask of masks) {
      if (!out.has(mask)) out.set(mask, mask ? incidences(set.filter((_, i) => mask & (1 << i)), box.x, box.y, box.rotation) : NEUTRAL);
    }

    return out;
  };

  const steady = hitsFor(lights);

  // The canvas shades every fill with the first fill's shading, hue cap and label contrast included
  const sample = (hits: Map<number, { ambient: RGB; lights: Incidence[] }>, gain: number): number[] => {
    const shadings = new Map<number, Shading>();

    return grid.map(([fx, fy, f], i) => {
      const mask = masks[i]!;

      let shading = shadings.get(mask);

      if (!shading) {
        const hit     = hits.get(mask)!;
        const ambient = gain === 1 ? hit.ambient : hit.ambient.map((a) => a * gain) as unknown as RGB;
        const seen    = gain === 1 ? hit.lights : hit.lights.map((light) => ({ ...light, intensity: light.intensity * gain }));

        shadings.set(mask, shading = shade(fills[0]!, text, ambient, seen, material));
      }

      return pointLevel(fills[f]!, shading, material, gloss, fx * box.ex, fy * box.ey, box.ex, box.ey);
    });
  };

  return {
    masks,
    levels (gain, only) {
      if (only === undefined || gain === 1) return sample(steady, gain);

      return sample(hitsFor(lights.map((light, i) => (only & (1 << i) ? { ...light, intensity: light.intensity * gain } : light))), 1);
    },
  };
}

function pointLevel (fill: RGB, { multiply, screen: over, lights, lightScale, darkScale }: Shading, material: Readonly<MaterialRecord>, gloss: number, dx: number, dy: number, ex: number, ey: number): number {
  const color = fill.map((c, i) => c * multiply[i]!);

  for (const light of lights) {
    const reach  = Math.abs(light.dirX) * ex + Math.abs(light.dirY) * ey || 1;
    const t      = (dx * light.dirX + dy * light.dirY) / reach;
    const amount = light.intensity * light.raking * (1 - 0.6 * light.softness) * SIDE;

    for (let i = 0; i < 3; i++) {
      color[i] = t > 0
        ? screen(color[i]!, Math.min(MAX_BRIGHTEN, light.rgb[i]! * amount * lightScale) * t)
        : color[i]! * (1 + darkScale * Math.min(MAX_DARKEN, amount * SHADOW) * t);
    }
  }

  for (let i = 0; i < 3; i++) color[i] = screen(color[i]!, over[i]!);

  if (material.specular > 0) {
    for (const light of lights.slice(0, 2)) {
      const { knee, ...sheen } = sheenOf(light, 2 * ex, 2 * ey, gloss);
      const peak  = Math.min(MAX_BRIGHTEN, material.specular * light.intensity * (1 - 0.4 * light.softness) * lightScale);
      const d     = Math.hypot(dx - sheen.dx, dy - sheen.dy) / sheen.radius;
      const v     = d <= knee ? peak * (1 - 0.65 * d / knee) : d < 1 ? peak * 0.35 * (1 - d) / (1 - knee) : 0;

      for (let i = 0; i < 3; i++) color[i] = screen(color[i]!, light.rgb[i]! * v);
    }
  }

  return luminance(color as unknown as RGB);
}
