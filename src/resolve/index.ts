// One pure function builds every physics record, so attribute order is unobservable

import type { DropletConfig } from '../core/index.js';
import { CONFIG_KEYS, clampToBounds, isConfigKey } from './bounds.js';
import { getPreset } from '../presets/index.js';
// Registers the built-in feels, so every resolver consumer sees gel
import '../presets/feel.js';
import { applyDerived, applyKnobs, isKnob } from './knobs.js';
import type { Knobs } from './knobs.js';
import { DROPLET_MOTION, JELLY_KEYS, JELLY_MOTION } from './profile.js';
import type { MotionProfile } from './profile.js';

export { SAFETY_BOUNDS, clampToBounds, isConfigKey, sameConfig } from './bounds.js';
export { KNOBS, applyDerived, applyKnobs, isKnob, motionGain, readKnob } from './knobs.js';
export type { Knob, Knobs } from './knobs.js';
export { DROPLET_MOTION, JELLY_MOTION } from './profile.js';
export type { MotionProfile } from './profile.js';

export type Quality = 'low' | 'medium' | 'high';
export type Source = 'baseline' | 'profile' | 'feel' | 'knob' | 'raw' | 'quality';

export interface ResolveInputs {
  profile?: Partial<DropletConfig>;
  feel?: string | null;
  knobs?: Knobs | null;
  raw?: Partial<DropletConfig> | null;
  quality?: Quality;
  document?: Document;
  /* A jelly-* tag: Jelly UI 1.1.0's record, with only the profile and Jelly UI's raw keys over it */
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
  readonly motion: MotionProfile;
}

export const DEFAULT_FEEL = 'gel';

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

function freeze (config: DropletConfig, provenance: Record<keyof DropletConfig, Source>, feel: string, quality: Quality, knobs: Knobs, motion: MotionProfile): Resolved {
  return Object.freeze({
    config: Object.freeze(config),
    provenance: Object.freeze(provenance),
    feel,
    quality,
    knobs: Object.freeze(knobs),
    legacy: motion === JELLY_MOTION,
    motion,
  });
}

function jellyKeysOf (layer: Partial<DropletConfig> | null | undefined): Partial<DropletConfig> | null {
  return layer ? Object.fromEntries(Object.entries(layer).filter(([key]) => JELLY_KEYS.has(key))) as Partial<DropletConfig> : null;
}

export function resolveConfig (inputs: ResolveInputs = {}): Resolved {
  const motion = inputs.legacy ? JELLY_MOTION : DROPLET_MOTION;
  const config: DropletConfig = { ...motion.baseline };
  const provenance = {} as Record<keyof DropletConfig, Source>;
  for (const key of CONFIG_KEYS) provenance[key] = 'baseline';

  if (!motion.extras) {
    applyLayer(config, provenance, jellyKeysOf(inputs.profile), 'profile');
    applyLayer(config, provenance, jellyKeysOf(inputs.raw), 'raw');
    return freeze(config, provenance, DEFAULT_FEEL, 'medium', {}, motion);
  }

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
    if (isKnob(name) && typeof value === 'number' && Number.isFinite(value)) knobs[name] = Math.min(1, Math.max(0, value));
  }

  const springBefore = config.membraneSpring;
  const knobbed = applyKnobs(config, knobs, motion.ring);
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

  return freeze(config, provenance, feel, quality, knobs, motion);
}
