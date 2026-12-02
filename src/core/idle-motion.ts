import type { Point }         from './body.js';
import type { DropletConfig } from './config.js';

// From XYAgain.dev's eel pond moon: s per tick, breath depth and rate, slosh per ripple unit
const IDLE_TICK = 0.09;
const MAX_IDLE_TICKS = 4;
const IDLE_MOD = 0.5;
const IDLE_BREATH = 0.9;
const IDLE_SLOSH = 0.0412;
// Hz
const IDLE_SLOSH_RATE = 0.23;

// Share of the heading gap a drift closes per tick
const DRIFT_EASE = 0.045;

// Golden-ratio steps, so controls built together don't ripple in lockstep
let idleSeed = 0;

export interface IdleHost {
  readonly config: DropletConfig;
  readonly membrane: readonly Point[];
  readonly frozen: boolean;
  readonly timeScale: number;
  readonly reach: number;
  addMembraneImpulse (index: number, amount: number, width: number): void;
  stretchAlong (dirX: number, dirY: number, strength: number): void;
  wave (at: Point, strength: number): void;
}

export interface FlareRamp {
  index: number;
  ticks: number;
  share: number;
  point: Point;
  strength: number;
}

export class IdleMotion {

  readonly host: IdleHost;
  clock: number;
  next: number;
  phase: number;
  // mulberry32 state for flare and drift timing; set it to replay a sequence
  random: number;
  flareNext = 0;
  // Impulse left to spread over the coming ticks, then the flare's rim wave
  flareRamp: FlareRamp | null = null;
  driftNext = 0;
  driftHeading = 0;
  driftTarget: number;

  constructor (host: IdleHost) {
    this.host = host;

    idleSeed += 1;
    this.phase  = (idleSeed * 0.6180339887) % 1;
    this.clock  = this.phase * 7;
    this.next   = this.clock;
    this.random = Math.imul(idleSeed, 0x9e3779b1) >>> 0;
    this.driftTarget = this.nextRandom() < 0.5 ? -1 : 1;
  }

  // At most 1; eases the resting ripple off on small bodies
  get scale (): number {
    return Math.sqrt(this.host.reach / 6);
  }

  /** `dt` in s; `gain` multiplies `config.idleRipple`, and 0 does nothing. */
  step (dt: number, gain = 1): void {
    const amount = this.host.config.idleRipple * gain;

    if (!(amount > 0)) {
      this.flareRamp = null;
      return;
    }

    // A frozen body doesn't integrate, so impulses would bank into one jolt
    if (!(dt > 0) || !Number.isFinite(dt) || this.host.frozen) {
      return;
    }

    this.clock += dt * this.host.timeScale;

    // Whole ticks of body time hold the cadence at any tempo or frame rate; a long stall re-bases
    for (let due = 0; this.clock >= this.next && due < MAX_IDLE_TICKS; due++) {
      this.tick(this.next, amount, gain);
      this.next += IDLE_TICK;
    }

    if (this.clock >= this.next) this.next = this.clock + IDLE_TICK;
  }

  tick (t: number, amount: number, gain: number): void {
    const host  = this.host;
    const c     = host.config;
    const n     = host.membrane.length;
    const scale = amount * this.scale;
    const pulse = scale * (1 - IDLE_MOD / 2 + (IDLE_MOD / 2) * Math.sin(t * IDLE_BREATH));
    const unit  = c.insideLocalBulgeImpulse * 0.5;

    if (c.idleDrift > 0) {
      this.drift(t);
    } else {
      this.phase = (this.phase + c.idleSpin * IDLE_TICK) % 1;
    }

    const index = Math.floor(this.phase * n) % n;

    host.addMembraneImpulse(index, unit * pulse, c.rippleWidth * 1.6);
    host.addMembraneImpulse((index + (n >> 1)) % n, unit * pulse * 0.7, c.rippleWidth * 1.6);

    const angle = t * IDLE_SLOSH_RATE * Math.PI * 2;
    host.stretchAlong(Math.cos(angle), Math.sin(angle), IDLE_SLOSH * scale);

    if (c.idleFlare > 0) {
      this.flare(unit, c.idleFlare * gain, t);
    } else {
      this.flareRamp = null;
    }
  }

  // [0, 1); per body, so a page's bodies stay out of step
  nextRandom (): number {
    let x = this.random = (this.random + 0x6d2b79f5) >>> 0;

    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);

    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }

  // now: the tick's time, which trails clock when one call fires several ticks
  drift (now: number): void {
    const c = this.host.config;

    this.driftNext = Math.min(this.driftNext, now + c.idleDriftTurnMax);

    if (now >= this.driftNext) {
      this.driftTarget = (this.driftTarget > 0 ? -1 : 1) * (0.35 + 0.65 * this.nextRandom());
      this.driftNext   = now + c.idleDriftTurnMin + Math.max(0, c.idleDriftTurnMax - c.idleDriftTurnMin) * this.nextRandom();
    }

    this.driftHeading += (this.driftTarget - this.driftHeading) * DRIFT_EASE;
    this.phase = ((this.phase + c.idleDrift * this.driftHeading * IDLE_TICK) % 1 + 1) % 1;
  }

  // The first flare comes a random share of one gap in
  flare (unit: number, strength: number, now: number): void {
    const host = this.host;
    const c    = host.config;
    const gap  = (): number => c.idleFlareGapMin + Math.max(0, c.idleFlareGapMax - c.idleFlareGapMin) * this.nextRandom();
    const ramp = this.flareRamp;

    if (ramp) {
      host.addMembraneImpulse(ramp.index, ramp.share, c.rippleWidth);
      ramp.ticks -= 1;

      if (ramp.ticks <= 0) {
        this.flareRamp = null;
        host.wave(ramp.point, ramp.strength);
      }

      return;
    }

    // Pulls in a timer set before the gap range shrank
    if (this.flareNext > now + c.idleFlareGapMax) this.flareNext = now + c.idleFlareGapMax;

    if (this.flareNext === 0) {
      this.flareNext = now + gap() * this.nextRandom();
      return;
    }

    if (now < this.flareNext) {
      return;
    }

    this.flareNext = now + gap();

    const index = Math.floor(this.nextRandom() * host.membrane.length) % host.membrane.length;
    const point = host.membrane[index]!;

    const total = unit * strength * this.scale;

    if (c.idleFlareRise > IDLE_TICK) {
      const ticks = Math.ceil(c.idleFlareRise / IDLE_TICK);

      this.flareRamp = { index, ticks, share: total / ticks, point: { x: point.x, y: point.y }, strength };
      return;
    }

    host.addMembraneImpulse(index, total, c.rippleWidth);
    host.wave(point, strength);
  }

}
