import '../presets/material.js';

import { getPreset } from '../presets/index.js';
import { isDarkMode } from '../theme/runtime.js';

import { MATTE } from './common.js';
import type { MaterialRecord } from './common.js';
import { completeGlass } from './glass/record.js';

export { MATTE } from './common.js';
export { luminance } from '../utilities/color.js';
export type { Bounds, Caustic, Incidence, MaterialRecord, RGB, Shading, SurfaceExtras } from './common.js';
export { capKey, incidences, strongest } from './incidence.js';
export { causticsOf } from './caustics.js';
export { contrast, hasLiveLayers, isRimOnlyLive, paintShading, shade } from './shade.js';
export type { ShadePhase } from './shade.js';
export { sampleGrid, surfaceSampler } from './sample.js';
export type { SampleBox, SampleGrid, Sampler } from './sample.js';
export { maskRegion } from '../light/mask.js';

export function resolveMaterialName (name: string, doc?: Document): string {
  if (name !== 'glass') return name;

  return isDarkMode(doc) ? 'smoked' : 'lagoon';
}

export function materialRecord (name: string, doc?: Document): Readonly<MaterialRecord> | null {
  const record = getPreset<Partial<MaterialRecord>>('material', resolveMaterialName(name, doc), doc);

  if (!record) return null;

  const { glass, ...rest } = record;

  return glass ? { ...MATTE, ...rest, glass: completeGlass(glass) } : { ...MATTE, ...rest };
}
