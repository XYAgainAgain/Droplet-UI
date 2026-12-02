import { DEFAULT_CONFIG } from '../core/config.js';
import type { DropletConfig } from '../core/config.js';
import type { BodyMode } from '../core/body.js';
import { JELLY_CONFIG } from '../core/jelly.js';

export interface MotionProfile {
  readonly body: BodyMode;
  /* False: feels, knobs, quality, scopes, and Droplet-only config keys never reach the record */
  readonly extras: boolean;
  readonly baseline: Readonly<DropletConfig>;
  /* Damping looseness under the bounce knob */
  readonly ring: number;
  readonly pressWave: boolean;
  readonly idle: boolean;
  readonly pressCues: boolean;
  readonly lit: boolean;
}

// Gel's jiggle matches bounce 0.85's loosening, so 0.5 on every dial is gel; the depth dial scales the sink
export const DROPLET_MOTION: MotionProfile = Object.freeze({
  body: 'droplet',
  extras: true,
  baseline: Object.freeze({ ...DEFAULT_CONFIG, pressSink: 3, pressTilt: 0.5 }),
  ring: 2.2 ** 0.7,
  pressWave: true,
  idle: true,
  pressCues: true,
  lit: true,
});

// Every Droplet-only key at its off value, so retuning DEFAULT_CONFIG never moves a jelly-* tag
export const JELLY_MOTION: MotionProfile = Object.freeze({
  body: 'jelly',
  extras: false,
  baseline: Object.freeze({
    ...DEFAULT_CONFIG,
    ...JELLY_CONFIG,
    pressSink: 0, pressTilt: 0, pokeWave: 0, idleRipple: 0, idleFlare: 0, idleDrift: 0,
    tempo: 1, ring: 0, pressSize: 1, reach: 1,
  }),
  ring: 1,
  pressWave: false,
  idle: false,
  pressCues: false,
  lit: false,
});

export const JELLY_KEYS: ReadonlySet<string> = new Set(Object.keys(JELLY_CONFIG));
