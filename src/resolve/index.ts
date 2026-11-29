// One pure function builds every physics record, so attribute order is unobservable

import { DEFAULT_CONFIG } from '../core/index.js';
import type { DropletConfig } from '../core/index.js';
import { CONFIG_KEYS, clampToBounds, isConfigKey } from './bounds.js';
import { getPreset } from '../presets/index.js';
// Registers the built-in feels, so every resolver consumer sees gel
import '../presets/feel.js';
import { applyDerived, applyKnobs } from './knobs.js';
import type { Knobs } from './knobs.js';

export { SAFETY_BOUNDS, clampToBounds, isConfigKey, sameConfig } from './bounds.js';
export { KNOBS, applyDerived, applyKnobs, motionGain, readKnob } from './knobs.js';
export type { Knob, Knobs } from './knobs.js';

export type Quality = 'low' | 'medium' | 'high';
export type Source = 'baseline' | 'profile' | 'feel' | 'knob' | 'raw' | 'quality';

export interface ResolveInputs {
  profile?: Partial<DropletConfig>;
  feel?: string | null;
  knobs?: Knobs | null;
  raw?: Partial<DropletConfig> | null;
  quality?: Quality;
  document?: Document;
  /* A jelly-* tag naming no feel: no gel ring and no press depth, so with no dials set Jelly UI's record stands */
  legacy?: boolean;
}

export interface Resolved {
  readonly config: Readonly<DropletConfig>;
  readonly provenance: Readonly<Record<keyof DropletConfig, Source>>;
  readonly feel: string;
  readonly quality: Quality;
  /* The feel's bundle with the element's knobs over it */
  readonly knobs: Readonly<Knobs>;
  readonly legacy: boolean;
}

export const DEFAULT_FEEL = 'gel';

// Press depth for droplet-* tags; the depth dial scales the sink, and axisDepth the tilt
const DROPLET_BASELINE: Partial<DropletConfig> = { pressSink: 3, pressTilt: 0.5 };
// Gel's jiggle, matching bounce 0.85's loosening, so 0.5 on every dial is gel
const DROPLET_RING = 2.2 ** 0.7;

const QUALITY_CAPS: Readonly<Record<Quality, Readonly<Partial<Record<keyof DropletConfig, number>>>>> = Object.freeze({
  low: Object.freeze({ samples: 120, normalBlendPasses: 2 }),
  medium: Object.freeze({}),
  high: Object.freeze({}),
});

const QUALITY_ALIASES: Readonly<Record<string, Quality>> = Object.freeze({
  low: 'low', lo: 'low',
  medium: 'medium', med: 'medium', md: 'medium',
  high: 'high', hi: 'high',
});

export function parseQuality (value: string | null | undefined): Quality {
  if (typeof value !== 'string') return 'medium';
  const key = value.trim().toLowerCase();
  return Object.hasOwn(QUALITY_ALIASES, key) ? QUALITY_ALIASES[key]! : 'medium';
}

// Bounds bind every layer above the baseline; a clamped value keeps its layer's provenance
function applyLayer (
  config: DropletConfig,
  provenance: Record<keyof DropletConfig, Source>,
  layer: Partial<DropletConfig> | null | undefined,
  source: Source,
): void {
  if (!layer) return;
  for (const [key, value] of Object.entries(layer)) {
    if (!isConfigKey(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    config[key] = clampToBounds(key, value);
    provenance[key] = source;
  }
}

export function resolveConfig (inputs: ResolveInputs = {}): Resolved {
  const config: DropletConfig = { ...DEFAULT_CONFIG };
  const provenance = {} as Record<keyof DropletConfig, Source>;
  for (const key of CONFIG_KEYS) provenance[key] = 'baseline';
  if (!inputs.legacy) Object.assign(config, DROPLET_BASELINE);

  applyLayer(config, provenance, inputs.profile, 'profile');

  // Exact lookup: mixed case never matches
  const requested = typeof inputs.feel === 'string' ? inputs.feel.trim() : '';
  const found = requested === '' ? null : getPreset<Partial<DropletConfig>>('feel', requested, inputs.document);
  // An unknown feel becomes gel, overlay included (a document may override gel); the element warns
  const feel = found === null ? DEFAULT_FEEL : requested;
  const preset = found ?? getPreset<Partial<DropletConfig> & { knobs?: Knobs }>('feel', DEFAULT_FEEL, inputs.document);
  applyLayer(config, provenance, preset, 'feel');

  // The preset's knob bundle, then the element's finite dials over it
  const knobs: Knobs = { ...(preset as { knobs?: Knobs } | null)?.knobs };
  for (const [name, value] of Object.entries(inputs.knobs ?? {})) {
    if (typeof value === 'number' && Number.isFinite(value)) knobs[name as keyof Knobs] = Math.min(1, Math.max(0, value));
  }

  // A jelly-* tag gets press depth only from the depth dial, never from a preset bundle a document registered
  if (inputs.legacy) {
    const asked = Number.isFinite(inputs.knobs?.depth);

    config.pressSink = asked ? DROPLET_BASELINE.pressSink! : 0;
    config.pressTilt = asked ? DROPLET_BASELINE.pressTilt! : 0;
  }

  const springBefore = config.membraneSpring;
  const knobbed = applyKnobs(config, knobs, inputs.legacy ? 1 : DROPLET_RING);
  for (const key of knobbed) provenance[key] = 'knob';
  // The ratio the dials made, before a raw membraneSpring replaces it
  const stiffer = springBefore > 0 && config.membraneSpring > 0 ? config.membraneSpring / springBefore : 1;

  applyLayer(config, provenance, inputs.raw, 'raw');

  // A key the page set in raw wins over a derived setting from any layer
  const derived = applyDerived(config, new Set(CONFIG_KEYS.filter((key) => provenance[key] === 'raw')), stiffer);
  for (const [key, from] of derived) provenance[key] = provenance[from];
  // Clamped after the derived settings, so ring lifts a knob's value before any bound cuts it
  for (const key of [...knobbed, ...derived.map(([key]) => key)]) config[key] = clampToBounds(key, config[key]);

  const quality = parseQuality(inputs.quality);
  for (const [key, cap] of Object.entries(QUALITY_CAPS[quality])) {
    if (typeof cap !== 'number' || !isConfigKey(key)) continue;
    const capped = Math.min(config[key], cap);
    if (capped === config[key]) continue;
    config[key] = capped;
    provenance[key] = 'quality';
  }

  return Object.freeze({
    config: Object.freeze(config),
    provenance: Object.freeze(provenance),
    feel,
    quality,
    knobs: Object.freeze(knobs),
    legacy: inputs.legacy === true,
  });
}
