import { clamp }             from '../utilities/index.js';
import { gaussian, ringLength } from './ring.js';
import type { Point }         from './body.js';
import type { DropletConfig } from './config.js';

// px between rim-wave samples
const WAVE_SPACING = 6;
// At most 1, or the explicit step goes unstable
const WAVE_CFL = 0.8;
// Wave steps per update; time past them is dropped
const MAX_WAVE_STEPS = 32;
// s; launch ramp cap, or a front's transit over its width when shorter
const WAVE_LAUNCH = 0.05;
// px of launch per unit of strength × maxBulge, at full size-aware reach
const WAVE_HEIGHT = 1.4625;
// px
const WAVE_REST = 0.15;
// Rim px from which waveSpeed holds as set; a shorter rim's lap time follows sqrt(rim)
const WAVE_FULL_RIM = 4096;
// Rim px under which a front narrows with the rim
const WAVE_NARROW_RIM = 340;
// Rim px under which no wave runs; keeps 8000 px/s under MAX_WAVE_STEPS
const WAVE_MIN_RIM = 5;

export interface WaveHost {
  readonly config: Pick<DropletConfig, 'waveSpeed' | 'waveWidth' | 'waveDecay' | 'maxBulge'>;
  // 1–6; front width and height scale with it
  readonly reach: number;
  readonly ring: readonly Point[];
}

export interface WaveLaunch {
  shape: Float64Array;
  ramp: number;
  left: number;
}

// Linear, so no resampled peak exceeds the original
function resampleRing (values: Float64Array, n: number): Float64Array {
  const m   = values.length;
  const out = new Float64Array(n);

  for (let j = 0; j < n; j++) {
    const f = j * m / n;
    const i = Math.floor(f);
    const t = f - i;

    out[j] = values[i % m]! * (1 - t) + values[(i + 1) % m]! * t;
  }

  return out;
}

// Velocity damping can't remove a ring's mean, so any left over stays as inflation
function zeroMean (values: Float64Array): Float64Array {
  let mean = 0;

  for (const value of values) mean += value;
  mean /= values.length;
  for (let i = 0; i < values.length; i++) values[i]! -= mean;

  return values;
}

/** A wave field around any closed ring, in outward px; `measure()` after the ring changes. */
export class RimWave {

  readonly host: WaveHost;
  // Outward px and px/s, null until the first launch
  d: Float64Array | null = null;
  v: Float64Array | null = null;
  active = false;
  // `ramp` and `left` in s
  launches: WaveLaunch[] = [];
  // d one fixed step ago; s left over toward the next step, and that as a share of `step`; v's lap time in s
  prev: Float64Array | null = null;
  clock = 0;
  frac = 0;
  step = 0;
  lap = 0;
  // px; cached
  perimeter: number;

  constructor (host: WaveHost) {
    this.host      = host;
    this.perimeter = ringLength(host.ring);
  }

  // A wave in flight carries over
  measure (): void {
    const lap = this.lap || this.perimeter / this.travel;

    this.perimeter = ringLength(this.host.ring);

    if (this.d) {
      this.remap(lap);
    }
  }

  // v rescales with the lap rate, so a front keeps its height and heading
  private remap (lap: number): void {
    const travel = this.travel;

    if (!(this.perimeter >= WAVE_MIN_RIM) || !Number.isFinite(this.perimeter) || !(travel > 0) || !Number.isFinite(travel) || !this.d || !this.v) {
      this.stop();
      return;
    }

    const n    = this.samples();
    const rate = lap / (this.perimeter / travel);

    if (this.d.length !== n) {
      this.d    = zeroMean(resampleRing(this.d, n));
      this.v    = zeroMean(resampleRing(this.v, n));
      this.prev = zeroMean(resampleRing(this.prev ?? this.d, n));

      for (const launch of this.launches) launch.shape = zeroMean(resampleRing(launch.shape, n));
    }

    if (rate !== 1 && Number.isFinite(rate)) {
      for (let i = 0; i < n; i++) this.v[i]! *= rate;
    }

    this.lap = this.perimeter / travel;
  }

  // px/s
  get travel (): number {
    return this.host.config.waveSpeed * Math.min(1, Math.sqrt(this.perimeter / WAVE_FULL_RIM));
  }

  samples (): number {
    return Math.max(24, Math.min(this.host.ring.length, Math.round(this.perimeter / WAVE_SPACING)));
  }

  /** Fronts run both ways from ring sample `index` and rebound. */
  launch (index: number, strength: number): void {
    const c = this.host.config;

    if (!(strength > 0) || !Number.isFinite(c.waveSpeed) || c.waveSpeed <= 0 || !(this.perimeter >= WAVE_MIN_RIM) || !Number.isFinite(this.perimeter)) {
      return;
    }

    const reach  = this.host.reach;
    const n      = this.samples();
    const origin = index / this.host.ring.length * n;

    if (this.d?.length !== n) {
      this.d        = new Float64Array(n);
      this.v        = new Float64Array(n);
      this.prev     = new Float64Array(n);
      this.launches = [];
      this.clock    = 0;
      this.frac     = 0;
      this.step     = 0;
      this.lap      = this.perimeter / this.travel;
    }

    // A launch splits into two half-height fronts, so 2× the headroom keeps a burst of pokes under maxBulge
    let peak = 0;
    for (const value of this.d) peak = Math.max(peak, Math.abs(value));
    for (const launch of this.launches) peak += launch.left / launch.ramp * launch.shape.reduce((a, b) => Math.max(a, b), 0) / 2;

    const amplitude = Math.min(strength * c.maxBulge * WAVE_HEIGHT * reach / 6, Math.max(0, 2 * (c.maxBulge - peak)));

    if (!(amplitude > 0)) {
      return;
    }

    const spacing = this.perimeter / n;
    const sigma   = c.waveWidth * reach * Math.min(1, this.perimeter / WAVE_NARROW_RIM);
    const width   = Math.max(1, sigma / spacing);
    const shape   = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const distance = Math.min(Math.abs(i - origin), n - Math.abs(i - origin));
      shape[i] = amplitude * gaussian(distance, width);
    }

    const ramp = clamp(sigma / this.travel, 1e-3, WAVE_LAUNCH);

    this.launches.push({ shape: zeroMean(shape), ramp, left: ramp });
    this.active = true;
  }

  stop (): void {
    this.d        = null;
    this.v        = null;
    this.launches = [];
    this.active   = false;
    this.prev     = null;
    this.clock    = 0;
    this.frac     = 0;
    this.step     = 0;
    this.lap      = 0;
  }

  // px at ring sample `index`; interpolated between samples and between the last two steps, so it lags one step
  at (index: number): number {
    const w = this.d;

    if (!w) {
      return 0;
    }

    const n    = w.length;
    const f    = index / this.host.ring.length * n;
    const i    = Math.floor(f);
    const t    = f - i;
    const now  = w[i % n]! * (1 - t) + w[(i + 1) % n]! * t;
    const p    = this.prev;

    if (!p || p.length !== n) {
      return now;
    }

    const was = p[i % n]! * (1 - t) + p[(i + 1) % n]! * t;

    return was + (now - was) * this.frac;
  }

  /** False when the field was dropped as unworkable; true when it ran or came to rest. */
  update (h: number): boolean {
    const w = this.d;
    const v = this.v;

    if (!w || !v) {
      return true;
    }

    const c = this.host.config;

    // At speed 0 the field is undamped and never settles
    if (!Number.isFinite(c.waveSpeed) || c.waveSpeed <= 0) {
      this.stop();
      return false;
    }

    const n       = w.length;
    const spacing = this.perimeter / n;
    const travel  = this.travel;
    // Fixed, remainder carried: a step that varies frame to frame pumps the shortest wave
    const dt      = WAVE_CFL * spacing / travel;

    if (!(spacing > 0) || !(travel > 0) || !(dt > 0) || !Number.isFinite(dt) || !Number.isFinite(travel)) {
      this.stop();
      return false;
    }

    // A speed change rescales v by the lap rate, as remap() does
    const lap  = this.perimeter / travel;
    const rate = this.lap / lap;

    if (rate !== 1 && rate > 0 && Number.isFinite(rate)) {
      for (let i = 0; i < n; i++) v[i]! *= rate;
    }

    this.lap = lap;

    if (this.step > 0 && dt !== this.step) this.clock *= dt / this.step;

    this.step = dt;

    const due     = Math.floor((this.clock += h) / dt);
    const steps   = Math.min(due, MAX_WAVE_STEPS);
    const speed   = travel;
    const k       = (speed / spacing) ** 2;
    const prev    = this.prev?.length === n ? this.prev : (this.prev = Float64Array.from(w));

    this.clock = due > MAX_WAVE_STEPS ? 0 : this.clock - steps * dt;
    this.frac  = clamp(this.clock / dt, 0, 1);
    // waveDecay is per half lap
    const gamma   = -Math.log(clamp(c.waveDecay, 1e-3, 0.999)) * 2 * speed / this.perimeter;
    const damp    = 1 / (1 + 2 * gamma * dt);

    for (let step = 0; step < steps; step++) {
      prev.set(w);

      for (const launch of this.launches) {
        const share = Math.max(0, Math.min(dt, launch.left)) / launch.ramp;

        launch.left -= dt;
        for (let i = 0; i < n; i++) w[i]! += launch.shape[i]! * share;
      }

      let previous = w[n - 1]!;
      let current  = w[0]!;

      for (let i = 0; i < n; i++) {
        const next = w[(i + 1) % n]!;

        v[i] = (v[i]! + k * (previous + next - 2 * current) * dt) * damp;
        previous = current;
        current  = next;
      }

      for (let i = 0; i < n; i++) w[i]! += v[i]! * dt;
    }

    this.launches = this.launches.filter((launch) => launch.left > 1e-9);

    if (this.launches.length) {
      return true;
    }

    let peak  = 0;
    let swing = 0;

    // at() blends in prev, so it must be at rest too
    for (let i = 0; i < n; i++) {
      peak  = Math.max(peak, Math.abs(w[i]!), Math.abs(prev[i]!));
      swing = Math.max(swing, Math.abs(v[i]!));
    }

    if (peak < WAVE_REST && swing < WAVE_REST * 60) {
      this.stop();
    }

    return true;
  }

  finite (): boolean {
    return !this.d || (this.d.every(Number.isFinite) && (this.v?.every(Number.isFinite) ?? false) && Number.isFinite(this.clock));
  }

}
