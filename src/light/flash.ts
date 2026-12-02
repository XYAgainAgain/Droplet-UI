import { normalizeLight, totalLight } from './model.js';
import { luma } from '../utilities/color.js';
import { prefersReducedMotion } from '../utilities/motion.js';
import type { Light } from './model.js';

// A change above this share of total light is a transition
const TRANSITION = 0.1;
export const WINDOW_MS = 1000;
const MAX_TRANSITIONS = 3;
const MAX_TRANSITIONS_REDUCED = 2;
const MAX_RISE = 1.6;
const MAX_RISE_REDUCED = 1.25;

// A counted rise lands its first step at once, then reaches its target by RAMP_MS in STEP_MS steps
const RAMP_MS = 250;
const RAMP_MS_REDUCED = 500;
const STEP_MS = 50;
const STEP_MS_REDUCED = 125;

interface Ramp {
  start: number;
  // Each rising light's glow at ramp start, and its peak since
  from: Map<string, number>;
  top: Map<string, number>;
}

export interface ScopeState {
  applied: readonly Light[];
  pending: readonly Light[] | null;
  history: number[];
  timer: ReturnType<typeof setTimeout> | undefined;
  flashSafety: boolean;
  clearing: boolean;
  ramp: Ramp | null;
  // performance.now() ms
  due: number;
}

// Sets from scopes with flash safety off; the per-control gate skips them too
const unguarded = new WeakSet<readonly Light[]>();

export function flashGuarded (lights: readonly Light[]): boolean {
  return !unguarded.has(lights);
}

export function markGuarded (lights: readonly Light[], safe: boolean): void {
  if (safe) unguarded.delete(lights);
  else unguarded.add(lights);
}

export function transitionLimit (doc: Document): number {
  return prefersReducedMotion(doc) ? MAX_TRANSITIONS_REDUCED : MAX_TRANSITIONS;
}

const glow = (light: Light): number => light.intensity * luma(light.rgb);

function atGlow (light: Light, target: number): Light {
  const own = glow(light);

  return Object.freeze({ ...light, intensity: own > 0 ? light.intensity * (target / own) : 0 });
}

// Counts rises against WCAG 2.2 SC 2.3.1; a ramp's lights finish uncounted unless they fall mid-ramp
export function admit (state: ScopeState, next: readonly Light[], doc: Document): { lights: readonly Light[]; owed: boolean; wait: number } {
  const before = new Map(state.applied.map((light) => [light.id, glow(light)]));
  const total  = Math.max(totalLight(state.applied), totalLight(next), 0.05);
  const ramp   = state.ramp;

  let climb   = 0;
  let outside = 0;

  // Excursions, not jitter: a light leaves the ramp only by falling a transition below its peak
  for (const light of next) {
    const was   = before.get(light.id) ?? 0;
    const level = glow(light);
    const top   = Math.max(ramp?.top.get(light.id) ?? 0, was);

    climb += Math.max(0, level - was);

    if (ramp?.from.has(light.id) && level < top - TRANSITION * total) {
      ramp.from.delete(light.id);
      ramp.top.delete(light.id);
    } else if (ramp?.from.has(light.id)) {
      ramp.top.set(light.id, top);
    } else {
      outside += Math.max(0, level - was);
    }
  }

  if (ramp) {
    const present = new Set(next.map((light) => light.id));

    for (const id of [...ramp.from.keys()]) {
      if (!present.has(id)) {
        ramp.from.delete(id);
        ramp.top.delete(id);
      }
    }
  }

  const fresh = outside / total > TRANSITION;

  if (!state.flashSafety || climb / total <= TRANSITION) {
    state.ramp = null;
    return { lights: next, owed: false, wait: 0 };
  }

  const now     = performance.now();
  const reduced = prefersReducedMotion(doc);
  const limit   = transitionLimit(doc);

  if (fresh || !ramp) {
    state.history = state.history.filter((time) => now - time < WINDOW_MS);

    // Out of rises this second: rising lights hold, falls land
    if (state.history.length >= limit) {
      state.ramp = null;

      const lights = next.map((light) => {
        const was = before.get(light.id) ?? 0;

        return glow(light) > was ? atGlow(light, was) : light;
      });

      return { lights, owed: true, wait: WINDOW_MS - (now - (state.history[0] ?? now)) };
    }

    state.history.push(now);
    const rising = next.filter((light) => glow(light) > (before.get(light.id) ?? 0)).map((light) => [light.id, before.get(light.id) ?? 0] as const);

    state.ramp = { start: now, from: new Map(rising), top: new Map(rising) };
  }

  // First step: × the rise factor (a new light: that share of the old total), then linear
  const { start, from } = state.ramp!;
  const rise  = reduced ? MAX_RISE_REDUCED : MAX_RISE;
  const floor = (rise - 1) * Math.max(totalLight(state.applied), 0.05);
  const done  = Math.min(1, (now - start) / (reduced ? RAMP_MS_REDUCED : RAMP_MS));

  let owed = false;

  const lights = next.map((light) => {
    const was    = before.get(light.id) ?? 0;
    const target = glow(light);
    const base   = from.get(light.id) ?? was;
    const most   = Math.max(was, base > 0 ? base * rise : floor, base + (target - base) * done);

    if (target <= most) {
      return light;
    }

    owed = true;

    return atGlow(light, most);
  });

  if (!owed) state.ramp = null;

  return { lights, owed, wait: reduced ? STEP_MS_REDUCED : STEP_MS };
}

// WCAG 2.2's general flash: opposing changes of 0.1 relative luminance where the darker side is below 0.8
const FLASH_STEP = 0.1;
const FLASH_DARK = 0.8;

interface Received {
  shown: number;
  trough: number;
  peak: number;
  counted: boolean;
  history: number[];
}

interface Surface {
  // Fractions of the half-extents, parallel to points
  at: ReadonlyArray<readonly [number, number, number]>;
  points: Received[];
  gain: number;
  epoch: number;
}

interface ControlRecord {
  surfaces: WeakMap<object, Surface>;
  // Surfaces whose last paint was lit or held short of plain, keyed to when
  pending: Map<object, number>;
  latest: number;
  // Whether every record of the open paint pass landed plain (null with none open), and of the last closed pass
  pass: boolean | null;
  settled: boolean;
  // Bumped each time the control resolves to unlit, so a surface recorded before re-reads its plain levels
  epoch: number;
}

const records = new WeakMap<object, ControlRecord>();

const unlit = new WeakSet<object>();

export function noteUnlit (control: object): void {
  const record = records.get(control);

  if (record) record.epoch++;

  unlit.add(control);
}

// Stands in for no lights while a lit control returns to its plain fill, so that change is gated too
export const PLAIN_LIGHTS: readonly Light[] = Object.freeze([normalizeLight({ kind: 'ambient', intensity: 1, id: '~plain' })]);

// True until every surface lands plain; one unpainted for WINDOW_MS expires, timed by later paints or, once settled, the clock
export function plainPending (control: object): boolean {
  const record = records.get(control);

  if (!record) return false;

  const clock = record.settled ? performance.now() : record.latest;

  for (const [surface, at] of record.pending) {
    if (clock - at >= WINDOW_MS) record.pending.delete(surface);
  }

  return record.pending.size > 0;
}

export interface SurfaceGate {
  readonly gain: number;
  check (levels: readonly number[]): { ok: boolean; wait: number; blocked: boolean[] };
  // What was painted, never what was asked for, so a dip the hold causes counts as a fall
  record (levels: readonly number[], gain: number, plain: boolean, held: boolean): void;
}

// One per painted surface (a body or a track); `seed` gives its plain-fill levels
export function surfaceGate (control: object, surface: object, at: ReadonlyArray<readonly [number, number, number]>, doc: Document, now: number, seed: () => readonly number[]): SurfaceGate {
  let record = records.get(control);

  if (!record) records.set(control, record = { surfaces: new WeakMap(), pending: new Map(), latest: now, epoch: 0, pass: null, settled: false });

  const owner = record;
  const was   = owner.surfaces.get(surface);

  const fresh = (value: number): Received => ({ shown: value, trough: value, peak: value, counted: false, history: [] });
  const far   = (p: readonly number[], q: readonly number[]): number => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!) + 10 * Math.abs(p[2]! - q[2]!);

  // A new grid takes each point's history from the nearest old point of its fill, so a resize keeps the envelope
  const remap = (old: Surface): Received[] => at.map((point) => {
    let best = 0;

    old.at.forEach((spot, i) => {
      if (far(spot, point) < far(old.at[best]!, point)) best = i;
    });

    const from = old.points[best]!;

    return { ...from, history: [...from.history] };
  });

  // A new surface of a control that painted unlit starts from its plain fill, so its first lit paint is checked
  let points = was ? (was.at === at ? was.points : remap(was)) : unlit.has(control) ? seed().map(fresh) : null;

  // Unlit paints since the last record showed the plain fill; a point keeps its rise history,
  // and its trough while a rise is in the window, since the unlit move may be half of one
  if (was && points && was.epoch !== owner.epoch) {
    const plain = seed();

    points = points.map((state, i) => {
      const value = plain[i]!;

      if (Math.abs(state.shown - value) < 1e-9) return state;

      if (!state.history.some((time) => now - time < WINDOW_MS)) return { ...fresh(value), history: state.history };

      // The unlit move is never charged, but it ends or continues a counted rise as a lit one would
      if (value < state.shown && state.peak - value >= FLASH_STEP) return { ...fresh(value), history: state.history };

      return { ...state, shown: value, trough: Math.min(state.trough, value), peak: Math.max(state.peak, value) };
    });
  }

  let limit: number | undefined;

  const blocked = (state: Received, value: number): number => {
    if (value <= state.shown || state.counted || value - state.trough < FLASH_STEP || state.trough >= FLASH_DARK) return 0;

    limit ??= transitionLimit(doc);
    state.history = state.history.filter((time) => now - time < WINDOW_MS);

    return state.history.length < limit ? 0 : Math.max(1, WINDOW_MS - (now - state.history[0]!));
  };

  return {
    gain: was?.gain ?? 1,

    check (levels) {
      let wait = 0;

      const held = levels.map((value, i) => {
        const free = points ? blocked(points[i]!, value) : 0;

        if (free) wait = wait ? Math.min(wait, free) : free;

        return free > 0;
      });

      return { ok: wait === 0, wait, blocked: held };
    },

    record (levels, gain, plain, held) {
      const states = points ?? levels.map(fresh);

      levels.forEach((value, i) => {
        const state = states[i]!;

        if (value <= state.shown) {
          state.trough = Math.min(state.trough, value);

          if (state.peak - value >= FLASH_STEP) {
            state.counted = false;
            state.peak    = value;
            state.trough  = value;
          }
        } else {
          if (!state.counted && value - state.trough >= FLASH_STEP && state.trough < FLASH_DARK) {
            state.history.push(now);
            state.counted = true;
          }

          state.peak = Math.max(state.peak, value);
        }

        state.shown = value;
      });

      owner.surfaces.set(surface, { at, points: states, gain, epoch: owner.epoch });
      owner.latest = now;

      const landed = plain && !held;

      if (landed) {
        owner.pending.delete(surface);
      } else {
        owner.pending.set(surface, now);
        owner.settled = false;
      }

      // A control paints every surface of a pass in one task
      if (owner.pass === null) {
        owner.pass = landed;
        queueMicrotask(() => {
          owner.settled = owner.pass ?? false;
          owner.pass    = null;
        });
      } else {
        owner.pass &&= landed;
      }
    },
  };
}

export function rises (from: readonly Light[], to: readonly Light[]): boolean {
  const before = totalLight(from);
  const after  = totalLight(to);

  return after - before > TRANSITION * Math.max(before, after, 0.05);
}
