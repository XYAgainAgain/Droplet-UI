// 0–1 dials, each scaling one family of the physics record; 0.5 leaves it as set.
// Damping re-solves from the ratio when stiffness moves, so viscosity never changes bounce.

import type { DropletConfig } from '../core/index.js';
import { SAFETY_BOUNDS } from './bounds.js';

export type Knob = 'softness' | 'bounce' | 'viscosity' | 'spread' | 'depth' | 'intensity';

export const KNOBS: readonly Knob[] = ['softness', 'bounce', 'viscosity', 'spread', 'depth', 'intensity'];

export type Knobs = Partial<Record<Knob, number>>;

type Key = keyof DropletConfig;

// Push size, in three families that answer to stiffness and damping differently
const IMPULSES: readonly Key[] = ['insideLocalBulgeImpulse', 'outsideDentImpulse', 'outsideSideBulgeImpulse', 'outsideOppositeBulgeImpulse'];
const FORCES: readonly Key[] = ['insideLocalHoldBulgeForce', 'outsideHoldForce'];
const TARGETS: readonly Key[] = ['insideHeldBulgeAmount', 'insideHeldHaloAmount', 'outsideHeldDentAmount', 'outsideHeldSideBulgeAmount', 'maxDent', 'maxBulge'];

const SPRINGS: ReadonlyArray<readonly [spring: Key, damping: Key]> = [
  ['membraneSpring', 'membraneDamping'],
  ['pressSpring', 'pressDamping'],
  ['insidePressSpring', 'insidePressDamping'],
  ['clickDepthSpring', 'clickDepthDamping'],
  ['heldCurveSpring', 'heldCurveDamping'],
  ['axisSpring', 'axisDamping'],
  ['depthSpring', 'depthDamping'],
  ['zRotateSpring', 'zRotateDamping'],
];

const SPREAD: readonly Key[] = ['waveCoupling'];
const SPREAD_WIDTHS: readonly Key[] = ['rippleWidth', 'insidePointInfluenceWidth', 'insidePointHaloWidth', 'waveWidth'];

const DEPTH: readonly Key[] = [
  'axisDepth', 'depthImpulse', 'depthBulgeImpulse', 'maxDepthIn', 'maxDepthOut', 'holdPressAmount',
  'insideHeldDepthAmount', 'outsideHeldDepthAmount', 'outsideHoldDepthForce', 'zRotateImpulse', 'pressSink',
];

// Below this damping ratio the integrator rings for seconds; above it, motion goes dead
const MIN_RATIO = 0.18;
const MAX_RATIO = 1.6;

// Where a 1/30 s frame still integrates stably (measured by the sweep tests)
const MAX_SPRING = 420;
const MIN_SPRING = 12;
const MAX_COUPLING = 420;

// At the floor a front crosses once
const MIN_DECAY = 0.05;
const MAX_DECAY = 0.8;

// 0.5 → ×1, 0 → ÷range, 1 → ×range, on a log scale
const gain = (value: number, range: number): number => range ** ((value - 0.5) * 2);

// 4% of gel's press: 0.4 px on a 180×62 button
const FLOOR = 0.04;
// Narrower widths shrink the press itself, which is softness's job
const WIDTH_FLOOR = 1 / 1.6;
// Low enough that bounce 0 reaches MAX_RATIO from gel's ring
const BOUNCE_FLOOR = 0.3;

export function knobValue (value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
}

// gain() above 0.5; below, a log-space cubic to `floor` at 0 matching gain()'s log-slope at both ends
export function dial (value: number, range: number, floor = FLOOR): number {
  const v = knobValue(value);

  if (v >= 0.5) return gain(v, range);

  const a = Math.log(range);
  const u = 1 - 2 * v;

  return Math.exp(-a * u + (Math.log(floor) + a) * u * u * (3 - 2 * u));
}

/* 1 at intensity 0.5 and above, falling to the floor at 0; for motion the physics record doesn't reach */
export function motionGain (intensity: number | null | undefined): number {
  return Math.min(1, dial(knobValue(intensity), 2));
}

// The peak an impulse reaches over v0/ω, for damping ratio z
function impulsePeak (z: number): number {
  if (Math.abs(z - 1) < 1e-6) return Math.exp(-1);
  if (z < 1) {
    const w = Math.sqrt(1 - z * z);

    return Math.exp(-z * Math.atan2(w, z) / w);
  }

  // 1 / fast stands in for z − r, which cancels to 0 at a large ratio
  const r    = Math.sqrt(z * z - 1);
  const fast = z + r;
  const t    = Math.log(fast) / r;

  return (Math.exp(-t / fast) - Math.exp(-fast * t)) / (2 * r);
}

export function readKnob (value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;

  const number = typeof value === 'number' ? value : parseFloat(value);

  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : null;
}

// A held force's largest value before stiffness: its bound over viscosity's top stiffness, so the cap binds alike at any viscosity
function heldLimit (key: Key): number {
  return (SAFETY_BOUNDS[key]?.[1] ?? Infinity) / gain(0, 0.5);
}

// Runs after every layer, so a page's ring, pressSize, and reach hold; never overwrites a key in `keep`.
// stiffer is the membrane spring over its value before the dials, so pressSize caps a held force as applyKnobs() does
export function applyDerived (config: DropletConfig, keep: ReadonlySet<string> = new Set(), stiffer = 1): Array<[Key, 'ring' | 'pressSize' | 'reach']> {
  const touched: Array<[Key, 'ring' | 'pressSize' | 'reach']> = [];
  const finite  = (value: number, min: number, max: number, unset: number): number => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : unset);
  const ring    = finite(config.ring, 0, MAX_RATIO, 0);
  const press   = finite(config.pressSize, 0, 4, 1);
  const reach   = finite(config.reach, 0.25, 4, 1);

  if (ring > 0) {
    // Floored at MIN_RATIO, since a lower ratio rings for minutes and holds the engine awake
    const ratio  = Math.max(MIN_RATIO, ring);
    const before = config.membraneDamping / (2 * Math.sqrt(config.membraneSpring));

    for (const [spring, damping] of SPRINGS) {
      if (!(config[spring] > 0) || keep.has(damping)) continue;
      config[damping] = 2 * ratio * Math.sqrt(config[spring]);
      touched.push([damping, 'ring']);
    }

    // Amplitude-neutral like bounce: an impulse peaks by impulsePeak(ratio), and the resting push answers inversely
    if (Number.isFinite(before) && before >= 0 && !keep.has('membraneDamping') && config.membraneSpring > 0) {
      const lift = impulsePeak(before) / impulsePeak(ratio);
      // The resting push rides insideLocalBulgeImpulse, so idleRipple answers the lift that bound actually allows
      let realized = 1;

      for (const key of IMPULSES) {
        if (keep.has(key)) continue;
        const from = config[key];

        config[key] = Math.min(from * lift, SAFETY_BOUNDS[key]?.[1] ?? Infinity);
        if (key === 'insideLocalBulgeImpulse' && from > 0) realized = config[key] / from;
        touched.push([key, 'ring']);
      }
      if (!keep.has('idleRipple') && realized !== 1) {
        config.idleRipple = config.idleRipple / realized;
        touched.push(['idleRipple', 'ring']);
      }
    }
  }

  for (const [keys, factor, from] of [[[...IMPULSES, ...FORCES, ...TARGETS], press, 'pressSize'], [SPREAD_WIDTHS, reach, 'reach']] as const) {
    if (factor === 1) continue;
    for (const key of keys) {
      if (keep.has(key)) continue;
      config[key] = FORCES.includes(key) ? Math.min(config[key] * factor, Math.max(config[key], heldLimit(key) * stiffer)) : config[key] * factor;
      touched.push([key, from]);
    }
  }

  return touched;
}

// Scales in place relative to the record, so a knob reads alike everywhere; `ring` loosens damping before bounce
export function applyKnobs (config: DropletConfig, knobs: Knobs, ring = 1): Key[] {
  const touched: Key[] = [];
  const scale = (keys: readonly Key[], factor: number): void => {
    if (factor === 1) return;

    for (const key of keys) {
      config[key] = config[key] * factor;
      touched.push(key);
    }
  };

  const intensity = knobValue(knobs.intensity);
  const spread    = knobValue(knobs.spread);
  const stiffness = gain(knobValue(knobs.viscosity), 0.5);
  const looseness = ring * dial(knobValue(knobs.bounce), 2.2, BOUNCE_FLOOR);
  const amount    = dial(knobValue(knobs.softness), 2) * dial(intensity, 2);

  // The membrane pair before the dials, to scale pushes by what the springs became
  const membrane = { k: config.membraneSpring, z: config.membraneDamping / (2 * Math.sqrt(config.membraneSpring)) };

  if (stiffness !== 1 || looseness !== 1) {
    for (const [spring, damping] of SPRINGS) {
      const before = config[spring];

      // A disabled spring has no ratio to keep
      if (before <= 0) continue;

      const ratio  = config[damping] / (2 * Math.sqrt(before));
      // A dial at its middle leaves its half alone, so a profile outside the clamps survives it
      const after  = stiffness === 1 ? before : Math.min(MAX_SPRING, Math.max(MIN_SPRING, before * stiffness));
      const target = looseness === 1 ? ratio : Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio / looseness));

      const next = 2 * target * Math.sqrt(after);

      if (after !== before) touched.push(spring);
      if (next !== config[damping]) touched.push(damping);
      config[spring]  = after;
      config[damping] = next;
    }
  }

  // An impulse lifts by v0/ω × impulsePeak(ratio) and a held force by F/k, so each undoes the springs' change
  const sprung  = membrane.k > 0;
  const valid   = sprung && membrane.z >= 0 && Number.isFinite(membrane.z);
  const stiffer = sprung ? config.membraneSpring / membrane.k : 1;
  const landed  = valid ? config.membraneDamping / (2 * Math.sqrt(config.membraneSpring)) : membrane.z;
  const kick    = !valid || (stiffer === 1 && landed === membrane.z) ? 1 : Math.sqrt(stiffer) * impulsePeak(membrane.z) / impulsePeak(landed);

  scale(IMPULSES, amount * kick);
  // The limit bounds only what the dials add, so a record's value stands at neutral and nothing steps past it
  if (amount !== 1 || stiffer !== 1) {
    for (const key of FORCES) {
      config[key] = Math.min(config[key] * amount, Math.max(config[key], heldLimit(key))) * stiffer;
      touched.push(key);
    }
  }
  scale(TARGETS, amount);
  scale(DEPTH, dial(knobValue(knobs.depth), 2) * dial(intensity, 2));

  if (spread !== 0.5) {
    scale(SPREAD, dial(spread, 2));
    scale(SPREAD_WIDTHS, dial(spread, 1.6, WIDTH_FLOOR));
    config.waveCoupling = Math.min(MAX_COUPLING, config.waveCoupling);
  }

  if (stiffness !== 1) {
    scale(['waveSpeed', 'idleSpin', 'idleDrift'], Math.sqrt(stiffness));
  }

  // idle() pushes insideLocalBulgeImpulse × idleRipple at a fixed tick, so the product moves as a held force would
  scale(['idleRipple'], stiffer / kick);

  const carry = looseness * stiffness * dial(spread, 1.4);

  if (carry !== 1) {
    config.waveDecay = Math.min(MAX_DECAY, Math.max(MIN_DECAY, config.waveDecay ** (1 / carry)));
    touched.push('waveDecay');
  }

  // Below 0.5 the resting ripple and flares fade to nothing, on top of intensity's gain on their impulse
  if (intensity < 0.5) {
    scale(['idleRipple', 'idleFlare'], intensity * 2);
  }

  return touched;
}
