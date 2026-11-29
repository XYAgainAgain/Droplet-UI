// Apart from the resolver so presets can validate against it without an import cycle

import { DEFAULT_CONFIG } from '../core/index.js';
import type { DropletConfig } from '../core/index.js';

// A bound may narrow as the integrator's stable region is measured, never widen
export const SAFETY_BOUNDS: Readonly<Partial<Record<keyof DropletConfig, readonly [min: number, max: number]>>> = Object.freeze({
  samples: Object.freeze([24, 480]) as readonly [number, number],
  normalBlendPasses: Object.freeze([0, 6]) as readonly [number, number],
  // Past 8000 px/s the wave's step cap binds on mid-size rims, and a decay near 1 never lets a body sleep
  waveSpeed: Object.freeze([0, 8000]) as readonly [number, number],
  waveDecay: Object.freeze([0, 0.95]) as readonly [number, number],
  waveWidth: Object.freeze([1, 400]) as readonly [number, number],
  pokeWave: Object.freeze([0, 4]) as readonly [number, number],
  idleRipple: Object.freeze([0, 2]) as readonly [number, number],
  idleSpin: Object.freeze([0, 4]) as readonly [number, number],
  idleFlare: Object.freeze([0, 2]) as readonly [number, number],
  idleDrift: Object.freeze([0, 1]) as readonly [number, number],
  pressSink: Object.freeze([0, 40]) as readonly [number, number],
  idleFlareRise: Object.freeze([0, 4]) as readonly [number, number],
  idleFlareGapMin: Object.freeze([0.5, 30]) as readonly [number, number],
  idleFlareGapMax: Object.freeze([0.5, 60]) as readonly [number, number],
  idleDriftTurnMin: Object.freeze([0.5, 60]) as readonly [number, number],
  idleDriftTurnMax: Object.freeze([0.5, 120]) as readonly [number, number],
  tempo: Object.freeze([0.1, 4]) as readonly [number, number],
  ring: Object.freeze([0, 1.6]) as readonly [number, number],
  pressSize: Object.freeze([0, 4]) as readonly [number, number],
  reach: Object.freeze([0.25, 4]) as readonly [number, number],
  // 4× the record's push at full softness and intensity; impulse and force caps leave room for viscosity and bounce
  maxBulge: Object.freeze([0, 96]) as readonly [number, number],
  maxDent: Object.freeze([0, 32]) as readonly [number, number],
  insideHeldBulgeAmount: Object.freeze([0, 44]) as readonly [number, number],
  insideHeldHaloAmount: Object.freeze([0, 11]) as readonly [number, number],
  insideLocalBulgeImpulse: Object.freeze([0, 4000]) as readonly [number, number],
  insideLocalHoldBulgeForce: Object.freeze([0, 400]) as readonly [number, number],
  outsideDentImpulse: Object.freeze([0, 3000]) as readonly [number, number],
  outsideSideBulgeImpulse: Object.freeze([0, 650]) as readonly [number, number],
  outsideOppositeBulgeImpulse: Object.freeze([0, 900]) as readonly [number, number],
  outsideHoldForce: Object.freeze([0, 250]) as readonly [number, number],
  outsideHeldDentAmount: Object.freeze([0, 30]) as readonly [number, number],
  outsideHeldSideBulgeAmount: Object.freeze([0, 7]) as readonly [number, number],
  rippleWidth: Object.freeze([0.5, 64]) as readonly [number, number],
  insidePointInfluenceWidth: Object.freeze([2, 300]) as readonly [number, number],
  insidePointHaloWidth: Object.freeze([4, 560]) as readonly [number, number],
  axisDepth: Object.freeze([0, 120]) as readonly [number, number],
  perspective: Object.freeze([120, 4000]) as readonly [number, number],
  pressTilt: Object.freeze([0, 1]) as readonly [number, number],
});

export const CONFIG_KEYS = Object.keys(DEFAULT_CONFIG) as Array<keyof DropletConfig>;

const CONFIG_KEY_SET: ReadonlySet<string> = new Set<string>(CONFIG_KEYS);

export function isConfigKey (key: string): key is keyof DropletConfig {
  return CONFIG_KEY_SET.has(key);
}

// The body rounds these, so the record must too or it never matches body.config
export const INTEGER_KEYS: ReadonlySet<string> = new Set<string>(['normalBlendPasses', 'samples']);

// Non-finite values fall back to the baseline
export function clampToBounds (key: keyof DropletConfig, value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CONFIG[key];
  const rounded = INTEGER_KEYS.has(key) ? Math.round(value) : value;
  const bound = SAFETY_BOUNDS[key];
  if (!bound) return rounded;
  return Math.min(Math.max(rounded, bound[0]), bound[1]);
}

// Field-by-field, because a record is rebuilt from scratch on every input change
export function sameConfig (a: Readonly<DropletConfig>, b: Readonly<DropletConfig>): boolean {
  return CONFIG_KEYS.every((key) => Object.is(a[key], b[key]));
}
