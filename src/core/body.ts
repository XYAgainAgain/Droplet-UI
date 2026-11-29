import { clamp }            from '../utilities/index.js';
import { integrateSpring }  from '../utilities/index.js';
import { DEFAULT_CONFIG }   from './config.js';
import type { DropletConfig } from './config.js';

export interface Point {
  x: number;
  y: number;
}

interface Normal {
  nx: number;
  ny: number;
}

export interface MembranePoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
  d: number;   // outward displacement along the normal
  v: number;   // velocity of d
  z: number;   // depth displacement
  zv: number;  // velocity of z
}

// Deformed, before projection
export interface SurfacePoint {
  x: number;
  y: number;
  z: number;
}

interface DropletState {
  clickDepth: number;
  clickDepthV: number;
  targetClickDepth: number;

  insidePress: number;
  insidePressV: number;
  targetInsidePress: number;

  press: number;
  pressV: number;
  targetPress: number;

  insideCurveHold: number;
  insideCurveHoldV: number;
  targetInsideCurveHold: number;

  rotateZ: number;
  rotateZV: number;

  tiltX: number;
  tiltXV: number;
  tiltY: number;
  tiltYV: number;
  targetTiltX: number;
  targetTiltY: number;

  pointerActive: boolean;
  pointerInsideWeight: number;
  pointerIndex: number;
  pointerLocalX: number;
  pointerLocalY: number;
}

export interface DropletBodyOptions {
  width: number;
  height: number;
  radius?: number;
  config?: Partial<DropletConfig>;
}

// Neighbor coupling makes explicit Euler stiff, so one long frame (a waking tab, a 30 Hz display) injects energy.
// Just above the tuned 60 Hz delta: a 60 fps frame takes one step, slower frames subdivide back to it.
const MAX_STEP = 1 / 58;

// px between rim-wave samples, a ring apart from the membrane's, so a small body needs few steps
const WAVE_SPACING = 6;
// Courant number for its explicit step; at or under 1 a front never outruns one sample a step
const WAVE_CFL = 0.8;
// Wave steps per update; time past them is dropped
const MAX_WAVE_STEPS = 32;
// s; a launch ramps in over at most this long, or a front's transit time over its width when shorter
const WAVE_LAUNCH = 0.05;
// px of launch per unit of strength and insideLocalBulgeImpulse, at full size-aware reach
const WAVE_GAIN = 0.09;
// px; a wave whose peak drops under it ends, so the body can sleep
const WAVE_REST = 0.15;
// Rim px from which waveSpeed holds as set; a shorter rim's lap time follows sqrt(rim), as a gravity wave's does
const WAVE_FULL_RIM = 4096;
// Rim px under which a front narrows with the rim
const WAVE_NARROW_RIM = 340;
// Rim px under which no wave runs, so even 8000 px/s needs under MAX_WAVE_STEPS per update
const WAVE_MIN_RIM = 5;

// The eel pond moon's resting ripple (XYAgain.dev): s per tick, breathing depth and rate, slosh per ripple unit
const IDLE_TICK = 0.09;
const IDLE_MOD = 0.5;
const IDLE_BREATH = 0.9;
const IDLE_SLOSH = 0.0412;
// Hz
const IDLE_SLOSH_RATE = 0.23;

// s between flares and between drift turns, drawn evenly from each range
const FLARE_GAP: readonly [number, number] = [5, 12];
const DRIFT_TURN: readonly [number, number] = [4, 10];
// Share of the gap to its new heading a drift closes per tick, about 2 s to turn
const DRIFT_EASE = 0.045;

// Golden-ratio steps, so controls built together don't ripple in lockstep
let idleSeed = 0;

function smoothstep (edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);

  return t * t * (3 - 2 * t);
}

function wrap (index: number, length: number): number {
  return (index + length) % length;
}

function ringDistance (a: number, b: number, length: number): number {
  const distance = Math.abs(a - b);

  return Math.min(distance, length - distance);
}

function gaussian (distance: number, width: number): number {
  return Math.exp(-(distance * distance) / (2 * width * width));
}

// Periodic and linear, so every value is a blend of two neighbors and no peak grows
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

function knee (excess: number, limit: number): number {
  return limit > 0 ? (limit / 2) * Math.tanh(excess / (limit / 2)) : 0;
}

// Identity within [-dent, bulge]; past an end a tanh knee tops out at 1.5× that limit, so no run of samples pins flat
function softBound (d: number, dent: number, bulge: number): number {
  if (d > bulge) return bulge + knee(d - bulge, bulge);
  if (d < -dent) return -dent - knee(-dent - d, dent);

  return d;
}

// Negative inside; capsules and circles fall out for free
function roundedRectSDF (x: number, y: number, halfW: number, halfH: number, radius: number): number {
  const r  = Math.min(radius, halfW, halfH);
  const qx = Math.abs(x) - (halfW - r);
  const qy = Math.abs(y) - (halfH - r);

  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside  = Math.min(Math.max(qx, qy), 0);

  return outside + inside - r;
}

// radius = min(w, h) / 2 gives a capsule, or a circle on a square
function createRoundedRectMembrane (width: number, height: number, radius: number, targetSamples: number, blendPasses: number): MembranePoint[] {
  const halfW = width / 2;
  const halfH = height / 2;
  const r     = Math.min(radius, halfW, halfH);

  const dense: Point[] = [];
  const push = (x: number, y: number): void => { dense.push({ x, y }); };

  const edgeSteps = 48;
  const arcSteps  = 48;

  function line (ax: number, ay: number, bx: number, by: number, includeStart: boolean): void {
    for (let i = includeStart ? 0 : 1; i <= edgeSteps; i++) {
      const t = i / edgeSteps;
      push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }

  function arc (cx: number, cy: number, a0: number, a1: number): void {
    for (let i = 1; i <= arcSteps; i++) {
      const a = a0 + (a1 - a0) * (i / arcSteps);
      push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  }

  // Clockwise from the top edge
  line(-halfW + r, -halfH, halfW - r, -halfH, true);
  arc(halfW - r, -halfH + r, -Math.PI / 2, 0);
  line(halfW, -halfH + r, halfW, halfH - r, false);
  arc(halfW - r, halfH - r, 0, Math.PI / 2);
  line(halfW - r, halfH, -halfW + r, halfH, false);
  arc(-halfW + r, halfH - r, Math.PI / 2, Math.PI);
  line(-halfW, halfH - r, -halfW, -halfH + r, false);
  arc(-halfW + r, -halfH + r, Math.PI, Math.PI * 1.5);

  // Cumulative arc length, for resampling at even spacing
  const cumulative: number[] = [0];
  let   perimeter = 0;

  for (let i = 0; i < dense.length; i++) {
    const a = dense[i]!;
    const b = dense[wrap(i + 1, dense.length)]!;

    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
    cumulative.push(perimeter);
  }

  const points: MembranePoint[] = [];
  const sampleCount = Number.isFinite(targetSamples)
    ? Math.max(4, Math.ceil(targetSamples))
    : DEFAULT_CONFIG.samples;

  for (let s = 0; s < sampleCount; s++) {
    const targetDistance = (s / sampleCount) * perimeter;

    let segmentIndex = 0;
    while (segmentIndex < dense.length - 1 && cumulative[segmentIndex + 1]! < targetDistance) {
      segmentIndex += 1;
    }

    const a = dense[segmentIndex]!;
    const b = dense[(segmentIndex + 1) % dense.length]!;

    const segmentStart  = cumulative[segmentIndex]!;
    const segmentEnd    = cumulative[segmentIndex + 1]!;
    const segmentLength = Math.max(segmentEnd - segmentStart, 0.0001);
    const t             = (targetDistance - segmentStart) / segmentLength;

    points.push({
      x:  a.x + (b.x - a.x) * t,
      y:  a.y + (b.y - a.y) * t,
      nx: 0,
      ny: 0,
      d:  0,
      v:  0,
      z:  0,
      zv: 0,
    });
  }

  softenNormals(points, blendPasses);

  return points;
}

function outwardNormalFromNeighbors (points: MembranePoint[], index: number): Normal {
  const length   = points.length;
  const previous = points[wrap(index - 1, length)]!;
  const next     = points[wrap(index + 1, length)]!;

  const tx           = next.x - previous.x;
  const ty           = next.y - previous.y;
  const normalLength = Math.hypot(ty, -tx) || 1;

  return { nx: ty / normalLength, ny: -tx / normalLength };
}

// The resolver's safety bound: 0–6 whole passes
function clampBlendPasses (passes: number): number {
  return Number.isFinite(passes)
    ? Math.round(clamp(passes, 0, 6))
    : DEFAULT_CONFIG.normalBlendPasses;
}

// So corners deform smoothly
function softenNormals (points: MembranePoint[], passes: number): void {
  const length = points.length;

  let normals: Normal[] = points.map((_, index) => outwardNormalFromNeighbors(points, index));

  for (let pass = 0; pass < passes; pass++) {
    normals = normals.map((normal, index) => {
      const previous = normals[wrap(index - 1, length)]!;
      const next     = normals[wrap(index + 1, length)]!;

      const nx           = previous.nx * 0.22 + normal.nx * 0.56 + next.nx * 0.22;
      const ny           = previous.ny * 0.22 + normal.ny * 0.56 + next.ny * 0.22;
      const normalLength = Math.hypot(nx, ny) || 1;

      return { nx: nx / normalLength, ny: ny / normalLength };
    });
  }

  for (let i = 0; i < length; i++) {
    points[i]!.nx = normals[i]!.nx;
    points[i]!.ny = normals[i]!.ny;
  }
}

function ringLength (points: readonly Point[]): number {
  let length = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[wrap(i + 1, points.length)]!;

    length += Math.hypot(b.x - a.x, b.y - a.y);
  }

  return length;
}

function polygonArea (points: readonly Point[]): number {
  let area = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[wrap(i + 1, points.length)]!;

    area += a.x * b.y - b.x * a.y;
  }

  return Math.abs(area) * 0.5;
}

// A closed Catmull-Rom spline as cubic beziers; the caller fills or strokes
export function traceSmoothPath (ctx: CanvasRenderingContext2D | Path2D, points: readonly Point[], tension = DEFAULT_CONFIG.curveTension): void {
  const length = points.length;

  // Path2D implements CanvasPath but not beginPath; a fresh one starts empty
  if ('beginPath' in ctx) {
    ctx.beginPath();
  }

  if (!length) {
    return;
  }

  ctx.moveTo(points[0]!.x, points[0]!.y);

  for (let i = 0; i < length; i++) {
    const p0 = points[wrap(i - 1, length)]!;
    const p1 = points[i]!;
    const p2 = points[wrap(i + 1, length)]!;
    const p3 = points[wrap(i + 2, length)]!;

    const cp1x = p1.x + ((p2.x - p0.x) * tension) / 6;
    const cp1y = p1.y + ((p2.y - p0.y) * tension) / 6;
    const cp2x = p2.x - ((p3.x - p1.x) * tension) / 6;
    const cp2y = p2.y - ((p3.y - p1.y) * tension) / 6;

    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }

  ctx.closePath();
}

// Pure physics in local coordinates
export class DropletBody {

  width: number;
  height: number;
  radius: number;
  config: DropletConfig;
  lean: number;
  leanAmount: number;
  membrane: MembranePoint[];
  state: DropletState;
  baseArea: number;
  sizeAwareReach = true;
  // False keeps the hard maxBulge and maxDent clamp, which pins every sample that reaches it into a flat run
  softLimits = true;
  // update() returns at once, so a same-frame repaint paints the shape the last step left
  frozen = false;
  // Counts update() calls that stepped, so a caller can tell whether a frame integrated this body
  stepCount = 0;

  // The rim wave's ring, null until the first wave(); outward px and px/s, apart from the membrane
  waveD: Float64Array | null = null;
  waveV: Float64Array | null = null;
  waveActive = false;
  // Launch shapes ramping in, each with its ramp and the s of it left
  waveLaunches: Array<{ shape: Float64Array; ramp: number; left: number }> = [];
  // waveD one fixed step ago; the s carried toward the next step and its share of waveStep; waveV's lap time
  wavePrev: Float64Array | null = null;
  waveClock = 0;
  waveFrac = 0;
  waveStep = 0;
  waveLap = 0;
  rimLength = 0;

  idleClock = 0;
  idleNext = 0;
  idlePhase = 0;
  // mulberry32 state for flare and drift timing; set it to replay a sequence
  idleRandom = 0;
  flareNext = 0;
  driftNext = 0;
  driftHeading = 0;
  driftTarget = 0;

  constructor ({ width, height, radius, config }: DropletBodyOptions) {
    this.width  = width;
    this.height = height;
    this.radius = radius ?? Math.min(width, height) / 2;
    this.config = { ...DEFAULT_CONFIG, ...(config ?? {}) };
    this.config.normalBlendPasses = clampBlendPasses(this.config.normalBlendPasses);

    // lean in [-1, 1] bulges one end and tucks in the other; leanAmount is that depth in px, 0 at rest
    this.lean       = 0;
    this.leanAmount = 0;

    this.membrane = createRoundedRectMembrane(width, height, this.radius, this.config.samples, this.config.normalBlendPasses);

    this.state = {
      clickDepth:            0,
      clickDepthV:           0,
      targetClickDepth:      0,

      insidePress:           0,
      insidePressV:          0,
      targetInsidePress:     0,

      press:                 0,
      pressV:                0,
      targetPress:           0,

      insideCurveHold:       0,
      insideCurveHoldV:      0,
      targetInsideCurveHold: 0,

      rotateZ:               0,
      rotateZV:              0,

      tiltX:                 0,
      tiltXV:                0,
      tiltY:                 0,
      tiltYV:                0,
      targetTiltX:           0,
      targetTiltY:           0,

      pointerActive:         false,
      pointerInsideWeight:   0,
      pointerIndex:          0,
      pointerLocalX:         0,
      pointerLocalY:         0,
    };

    this.baseArea  = polygonArea(this.getSurfacePoints());
    this.rimLength = ringLength(this.membrane);

    idleSeed += 1;
    this.idlePhase = (idleSeed * 0.6180339887) % 1;
    this.idleClock = this.idlePhase * 7;
    this.idleRandom = Math.imul(idleSeed, 0x9e3779b1) >>> 0;
    this.driftTarget = this.nextRandom() < 0.5 ? -1 : 1;
  }

  // Membrane motion is lost in the rebuild; the whole-body springs and a rim wave carry on
  resize (width: number, height: number, radius?: number): void {
    const lap = this.waveLap || this.rimLength / this.waveTravel;

    this.width  = width;
    this.height = height;
    this.radius = radius ?? Math.min(width, height) / 2;

    // config is publicly mutable, so re-bound the pass count instead of trusting it
    this.config.normalBlendPasses = clampBlendPasses(this.config.normalBlendPasses);

    this.membrane = createRoundedRectMembrane(width, height, this.radius, this.config.samples, this.config.normalBlendPasses);
    // The rest outline: getSurfacePoints() mid-press would bake the held bulge into the pressure target
    this.baseArea  = polygonArea(this.membrane);
    this.rimLength = ringLength(this.membrane);

    if (this.waveD) {
      this.remapWave(lap);
    }
  }

  // Resamples the wave by rim fraction; v rescales with the lap rate, so a front keeps its height and heading
  remapWave (lap: number): void {
    const travel = this.waveTravel;

    if (!(this.rimLength >= WAVE_MIN_RIM) || !Number.isFinite(this.rimLength) || !(travel > 0) || !Number.isFinite(travel) || !this.waveD || !this.waveV) {
      this.stopWave();
      return;
    }

    const n    = this.waveSamples();
    const rate = lap / (this.rimLength / travel);

    if (this.waveD.length !== n) {
      this.waveD = zeroMean(resampleRing(this.waveD, n));
      this.waveV = zeroMean(resampleRing(this.waveV, n));
      this.wavePrev = zeroMean(resampleRing(this.wavePrev ?? this.waveD, n));

      for (const launch of this.waveLaunches) launch.shape = zeroMean(resampleRing(launch.shape, n));
    }

    if (rate !== 1 && Number.isFinite(rate)) {
      for (let i = 0; i < n; i++) this.waveV[i]! *= rate;
    }

    this.waveLap = this.rimLength / travel;
  }

  // px/s
  get waveTravel (): number {
    return this.config.waveSpeed * Math.min(1, Math.sqrt(this.rimLength / WAVE_FULL_RIM));
  }

  waveSamples (): number {
    return Math.max(24, Math.min(this.membrane.length, Math.round(this.rimLength / WAVE_SPACING)));
  }

  // sqrt of reach over its cap, so the resting ripple eases off on small bodies
  get motionScale (): number {
    return Math.sqrt(this.reach / 6);
  }

  /** Two fronts run both ways from `at` (radians from the center, 0 at the right and clockwise, or a shape-centered point), meet opposite, and rebound home. */
  wave (at: number | Point, strength = 1): void {
    const c = this.config;

    if (!(strength > 0) || !Number.isFinite(c.waveSpeed) || c.waveSpeed <= 0 || !(this.rimLength >= WAVE_MIN_RIM) || !Number.isFinite(this.rimLength)) {
      return;
    }

    const n      = this.waveSamples();
    const origin = (typeof at === 'number' ? this.angleIndex(at) : this.nearestMembraneIndex(at.x, at.y)) / this.membrane.length * n;

    if (this.waveD?.length !== n) {
      this.waveD = new Float64Array(n);
      this.waveV = new Float64Array(n);
      this.wavePrev = new Float64Array(n);
      this.waveLaunches = [];
      this.waveClock = 0;
      this.waveFrac = 0;
      this.waveStep = 0;
      this.waveLap = this.rimLength / this.waveTravel;
    }

    // A launch splits into two half-height fronts, so twice the bulge headroom keeps a burst of pokes under the limit
    let peak = 0;
    for (const value of this.waveD) peak = Math.max(peak, Math.abs(value));
    for (const launch of this.waveLaunches) peak += launch.left / launch.ramp * launch.shape.reduce((a, b) => Math.max(a, b), 0) / 2;

    // Linear in reach, whose floor of 1 keeps a front legible on a body under 64 px
    const amplitude = Math.min(strength * c.insideLocalBulgeImpulse * WAVE_GAIN * this.reach / 6, Math.max(0, 2 * (c.maxBulge - peak)));

    if (!(amplitude > 0)) {
      return;
    }

    const spacing = this.rimLength / n;
    const sigma   = c.waveWidth * this.reach * Math.min(1, this.rimLength / WAVE_NARROW_RIM);
    const width   = Math.max(1, sigma / spacing);
    const shape   = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const distance = Math.min(Math.abs(i - origin), n - Math.abs(i - origin));
      shape[i] = amplitude * gaussian(distance, width);
    }

    const ramp = clamp(sigma / this.waveTravel, 1e-3, WAVE_LAUNCH);

    this.waveLaunches.push({ shape: zeroMean(shape), ramp, left: ramp });
    this.waveActive = true;
  }

  stopWave (): void {
    this.waveD        = null;
    this.waveV        = null;
    this.waveLaunches = [];
    this.waveActive   = false;
    this.wavePrev     = null;
    this.waveClock    = 0;
    this.waveFrac     = 0;
    this.waveStep     = 0;
    this.waveLap      = 0;
  }

  // The sample whose bearing from the center is nearest the angle, so a diagonal lands on the corner it points at
  angleIndex (angle: number): number {
    let nearest = 0;
    let best    = Infinity;

    for (let i = 0; i < this.membrane.length; i++) {
      const p       = this.membrane[i]!;
      const bearing = Math.atan2(p.y, p.x) - angle;
      const delta   = Math.abs(Math.atan2(Math.sin(bearing), Math.cos(bearing)));

      if (delta < best) {
        best    = delta;
        nearest = i;
      }
    }

    return nearest;
  }

  // px at a membrane sample, linear between the ring's samples and between its last two steps, one step behind
  waveAt (index: number): number {
    const w = this.waveD;

    if (!w) {
      return 0;
    }

    const n    = w.length;
    const f    = index / this.membrane.length * n;
    const i    = Math.floor(f);
    const t    = f - i;
    const now  = w[i % n]! * (1 - t) + w[(i + 1) % n]! * t;
    const p    = this.wavePrev;

    if (!p || p.length !== n) {
      return now;
    }

    const was = p[i % n]! * (1 - t) + p[(i + 1) % n]! * t;

    return was + (now - was) * this.waveFrac;
  }

  updateWave (h: number): void {
    const w = this.waveD;
    const v = this.waveV;

    if (!w || !v) {
      return;
    }

    // A speed of 0 has no fronts to carry, and its undamped field would drift forever
    if (!Number.isFinite(this.config.waveSpeed) || this.config.waveSpeed <= 0) {
      this.stopWave();
      return;
    }

    const c       = this.config;
    const n       = w.length;
    const spacing = this.rimLength / n;
    const travel  = this.waveTravel;
    // A fixed step, remainder carried: a step that changes frame to frame pumps the shortest wave
    const dt      = WAVE_CFL * spacing / travel;

    if (!(spacing > 0) || !(travel > 0) || !(dt > 0) || !Number.isFinite(dt) || !Number.isFinite(travel)) {
      this.stopWave();
      return;
    }

    // A speed change rescales v by the lap rate as a resize does, so the step stays fixed in lap time
    const lap  = this.rimLength / travel;
    const rate = this.waveLap / lap;

    if (rate !== 1 && rate > 0 && Number.isFinite(rate)) {
      for (let i = 0; i < n; i++) v[i]! *= rate;
    }

    this.waveLap = lap;

    // The remainder is progress through a step, so it keeps its share when the step's length changes
    if (this.waveStep > 0 && dt !== this.waveStep) this.waveClock *= dt / this.waveStep;

    this.waveStep = dt;

    const due     = Math.floor((this.waveClock += h) / dt);
    const steps   = Math.min(due, MAX_WAVE_STEPS);
    const speed   = travel;
    const k       = (speed / spacing) ** 2;
    const prev    = this.wavePrev?.length === n ? this.wavePrev : (this.wavePrev = Float64Array.from(w));

    this.waveClock = due > MAX_WAVE_STEPS ? 0 : this.waveClock - steps * dt;
    this.waveFrac  = clamp(this.waveClock / dt, 0, 1);
    // Amplitude kept per half lap, so bounce reads as a rebound count on any size
    const gamma   = -Math.log(clamp(c.waveDecay, 1e-3, 0.999)) * 2 * speed / this.rimLength;
    const damp    = 1 / (1 + 2 * gamma * dt);

    for (let step = 0; step < steps; step++) {
      prev.set(w);

      for (const launch of this.waveLaunches) {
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

    this.waveLaunches = this.waveLaunches.filter((launch) => launch.left > 1e-9);

    if (this.waveLaunches.length) {
      return;
    }

    let peak  = 0;
    let swing = 0;

    // waveAt() blends in the previous step, so that must be at rest too
    for (let i = 0; i < n; i++) {
      peak  = Math.max(peak, Math.abs(w[i]!), Math.abs(prev[i]!));
      swing = Math.max(swing, Math.abs(v[i]!));
    }

    if (peak < WAVE_REST && swing < WAVE_REST * 60) {
      this.stopWave();
    }
  }

  /** Advances the resting ripple by `dt` s; `gain` multiplies `config.idleRipple`, and 0 does nothing. */
  idle (dt: number, gain = 1): void {
    const c      = this.config;
    const amount = c.idleRipple * gain;

    // A frozen body integrates nothing, so impulses would bank up and land as one jolt
    if (!(amount > 0) || !(dt > 0) || this.frozen) {
      return;
    }

    this.idleClock += dt;

    if (this.idleClock < this.idleNext) {
      return;
    }

    this.idleNext = this.idleClock + IDLE_TICK;

    const t     = this.idleClock;
    const n     = this.membrane.length;
    const scale = amount * this.motionScale;
    const pulse = scale * (1 - IDLE_MOD / 2 + (IDLE_MOD / 2) * Math.sin(t * IDLE_BREATH));
    const unit  = c.insideLocalBulgeImpulse * 0.5;

    if (c.idleDrift > 0) {
      this.drift();
    } else {
      this.idlePhase = (this.idlePhase + c.idleSpin * IDLE_TICK) % 1;
    }

    const index = Math.floor(this.idlePhase * n) % n;

    this.addMembraneImpulse(index, unit * pulse, c.rippleWidth * 1.6);
    this.addMembraneImpulse((index + (n >> 1)) % n, unit * pulse * 0.7, c.rippleWidth * 1.6);

    const angle = t * IDLE_SLOSH_RATE * Math.PI * 2;
    this.stretchAlong(Math.cos(angle), Math.sin(angle), IDLE_SLOSH * scale);

    if (c.idleFlare > 0) {
      this.flare(unit, c.idleFlare * gain);
    }
  }

  // [0, 1); per body, so a page's bodies stay out of step
  nextRandom (): number {
    let x = this.idleRandom = (this.idleRandom + 0x6d2b79f5) >>> 0;

    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);

    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }

  // The ripple's heading eases toward a target that flips sign at each turn
  drift (): void {
    if (this.idleClock >= this.driftNext) {
      this.driftTarget = (this.driftTarget > 0 ? -1 : 1) * (0.35 + 0.65 * this.nextRandom());
      this.driftNext   = this.idleClock + DRIFT_TURN[0] + (DRIFT_TURN[1] - DRIFT_TURN[0]) * this.nextRandom();
    }

    this.driftHeading += (this.driftTarget - this.driftHeading) * DRIFT_EASE;
    this.idlePhase = ((this.idlePhase + this.config.idleDrift * this.driftHeading * IDLE_TICK) % 1 + 1) % 1;
  }

  // A bulge at one rim point that throws off a rim wave; the first is a random share of a gap away
  flare (unit: number, strength: number): void {
    const gap = (): number => FLARE_GAP[0] + (FLARE_GAP[1] - FLARE_GAP[0]) * this.nextRandom();

    if (this.flareNext === 0) {
      this.flareNext = this.idleClock + gap() * this.nextRandom();
      return;
    }

    if (this.idleClock < this.flareNext) {
      return;
    }

    this.flareNext = this.idleClock + gap();

    const index = Math.floor(this.nextRandom() * this.membrane.length) % this.membrane.length;
    const point = this.membrane[index]!;

    this.addMembraneImpulse(index, unit * strength * this.motionScale, this.config.rippleWidth);
    this.wave(point, strength);
  }

  get reach (): number {
    if (!this.sizeAwareReach) {
      return 1;
    }

    const reach = Math.min(this.width, this.height) / 64;

    return reach > 1 ? Math.min(reach, 6) : 1;
  }

  sdf (x: number, y: number): number {
    return roundedRectSDF(x, y, this.width / 2, this.height / 2, this.radius);
  }

  nearestMembraneIndex (x: number, y: number): number {
    let nearest         = 0;
    let nearestDistance = Infinity;

    for (let i = 0; i < this.membrane.length; i++) {
      const p        = this.membrane[i]!;
      const dx       = x - p.x;
      const dy       = y - p.y;
      const distance = dx * dx + dy * dy;

      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest         = i;
      }
    }

    return nearest;
  }

  addMembraneImpulse (index: number, amount: number, width: number): void {
    const length = this.membrane.length;

    for (let i = 0; i < length; i++) {
      const distance = ringDistance(i, index, length);
      this.membrane[i]!.v += amount * gaussian(distance, width);
    }
  }

  addDepthImpulse (index: number, amount: number, width: number): void {
    const length = this.membrane.length;

    for (let i = 0; i < length; i++) {
      const distance = ringDistance(i, index, length);
      this.membrane[i]!.zv += amount * gaussian(distance, width);
    }
  }

  // Bulge the membrane around the pointer with a softer counter-halo
  addInsidePointImpulse (amount: number): void {
    for (let i = 0; i < this.membrane.length; i++) {
      const influence = this.insidePointInfluence(i);
      this.membrane[i]!.v += amount * (influence.local - influence.halo * 0.18);
    }
  }

  smoothedMembraneValue (index: number, key: 'd' | 'z'): number {
    const length = this.membrane.length;

    const p0 = this.membrane[wrap(index - 2, length)]![key];
    const p1 = this.membrane[wrap(index - 1, length)]![key];
    const p2 = this.membrane[index]![key];
    const p3 = this.membrane[wrap(index + 1, length)]![key];
    const p4 = this.membrane[wrap(index + 2, length)]![key];

    return p0 * 0.06 + p1 * 0.2 + p2 * 0.48 + p3 * 0.2 + p4 * 0.06;
  }

  insidePointInfluence (index: number): { local: number; halo: number } {
    const point = this.membrane[index]!;

    const dx                = point.x - this.state.pointerLocalX;
    const dy                = point.y - this.state.pointerLocalY;
    const distanceFromClick = Math.hypot(dx, dy);

    const reach = this.reach;
    const local = gaussian(distanceFromClick, this.config.insidePointInfluenceWidth * reach);
    const halo  = gaussian(distanceFromClick, this.config.insidePointHaloWidth * reach);

    const pointerRadius = clamp(
      Math.hypot(
        this.state.pointerLocalX / (this.width / 2 || 1),
        this.state.pointerLocalY / (this.height / 2 || 1),
      ),
      0,
      1,
    );

    const edgeBoost = 1 + smoothstep(0.12, 0.82, pointerRadius) * this.config.insidePointEdgeBoost;

    return {
      local: local * edgeBoost,
      halo:  Math.max(halo - local * 0.34, 0),
    };
  }

  heldMembraneOffsets (index: number): { d: number; z: number } {
    const insidePoint = this.insidePointInfluence(index);
    const heldScale   = Math.sqrt(this.reach);

    return {
      d: this.state.insideCurveHold *
         (this.config.insideHeldBulgeAmount * heldScale * insidePoint.local -
          this.config.insideHeldHaloAmount * heldScale * insidePoint.halo),
      z: -this.state.insideCurveHold *
         this.config.insideHeldDepthAmount *
         insidePoint.local,
    };
  }

  smoothArrayValue (values: number[], index: number): number {
    const length = values.length;

    return (
      values[wrap(index - 2, length)]! * 0.06 +
      values[wrap(index - 1, length)]! * 0.2 +
      values[index]! * 0.48 +
      values[wrap(index + 1, length)]! * 0.2 +
      values[wrap(index + 2, length)]! * 0.06
    );
  }

  // `offset` pushes every point out along its normal, so a focus ring follows the jiggle
  getSurfacePoints (offset = 0): SurfacePoint[] {
    const points: SurfacePoint[] = [];
    const length = this.membrane.length;
    const totalD: number[] = new Array(length);
    const totalZ: number[] = new Array(length);

    for (let i = 0; i < length; i++) {
      const held = this.heldMembraneOffsets(i);

      totalD[i] = this.smoothedMembraneValue(i, 'd') + held.d;
      totalZ[i] = this.smoothedMembraneValue(i, 'z') + held.z;
    }

    // Skipped, not added as zeros, so a body that never waved stays bit-identical
    if (this.waveActive && this.waveD) {
      for (let i = 0; i < length; i++) totalD[i]! += this.waveAt(i);
    }

    for (let i = 0; i < length; i++) {
      const p = this.membrane[i]!;

      const smoothedD = this.smoothArrayValue(totalD, i);
      const smoothedZ = this.smoothArrayValue(totalZ, i);

      const prevD    = this.smoothArrayValue(totalD, wrap(i - 1, length));
      const nextD    = this.smoothArrayValue(totalD, wrap(i + 1, length));
      const gradient = nextD - prevD;

      const tx           = -p.ny;
      const ty           = p.nx;
      const tangentSlide = gradient * 0.05;

      // Antisymmetric in x, so the area stays roughly constant
      const leanBias = this.leanAmount === 0
        ? 0
        : this.lean * clamp(p.x / (this.width / 2 || 1), -1, 1) * this.leanAmount;

      const x = p.x + p.nx * (smoothedD + offset + leanBias) + tx * tangentSlide;
      const y = p.y + p.ny * (smoothedD + offset + leanBias) + ty * tangentSlide;

      const xNorm = clamp(x / (this.width / 2 || 1), -1, 1);
      const yNorm = clamp(y / (this.height / 2 || 1), -1, 1);

      const planeDepth = -(xNorm * this.state.tiltY + yNorm * this.state.tiltX) * this.config.axisDepth;

      points.push({ x, y, z: planeDepth + smoothedZ });
    }

    return points;
  }

  projectPoint (point: SurfacePoint): SurfacePoint {
    const perspective = this.config.perspective / (this.config.perspective - point.z);

    return { x: point.x * perspective, y: point.y * perspective, z: point.z };
  }

  updatePressTargets (localX: number, localY: number, influence = 1): { insideWeight: number } {
    this.state.pointerLocalX = localX;
    this.state.pointerLocalY = localY;

    const signedDistance = this.sdf(localX, localY);
    const insideWeight   = (1 - smoothstep(-2, 5, signedDistance)) * influence;

    this.state.pointerInsideWeight   = insideWeight;
    this.state.targetClickDepth      = insideWeight;
    this.state.targetInsidePress     = insideWeight;
    this.state.targetPress           = insideWeight * this.config.holdPressAmount;
    this.state.targetInsideCurveHold = insideWeight;

    return { insideWeight };
  }

  // Local means shape-centered
  pressAtLocal (localX: number, localY: number, strength = 1, influence = 1): void {
    const index = this.nearestMembraneIndex(localX, localY);

    this.state.pointerIndex  = index;
    this.state.pointerActive = true;

    const { insideWeight } = this.updatePressTargets(localX, localY, influence);
    const force            = strength * 1.15 * influence;

    if (insideWeight > 0.01) {
      this.addInsidePointImpulse(this.config.insideLocalBulgeImpulse * insideWeight * force);
      this.state.pressV += 1.9 * insideWeight * force;
    }
  }

  moveToLocal (localX: number, localY: number, influence = 1): void {
    this.state.pointerIndex = this.nearestMembraneIndex(localX, localY);
    this.updatePressTargets(localX, localY, influence);
  }

  // Keyboard activation
  centerPulse (strength = 1): void {
    // Radial, like a pointer at center; one nearest sample would bulge a symmetric shape toward one side
    this.pressAtLocal(0, 0, strength);
  }

  // Unlike centerPulse it sets no held target, so the body returns to rest and can sleep
  centerPop (strength = 1): void {
    this.state.pointerLocalX = 0;
    this.state.pointerLocalY = 0;

    // Radial, as in centerPulse
    this.addInsidePointImpulse(this.config.insideLocalBulgeImpulse * 0.5 * strength);

    this.state.pressV += 0.9 * strength;
  }

  // One-shot: the leading edge bulges out and the trailing edge tucks in
  stretchAlong (dirX: number, dirY: number, strength = 1): void {
    const length = Math.hypot(dirX, dirY) || 1;
    const dx     = dirX / length;
    const dy     = dirY / length;
    const amount = this.config.insideLocalBulgeImpulse * 0.42 * strength;

    for (const p of this.membrane) {
      const align = p.nx * dx + p.ny * dy;
      p.v += amount * align;
    }
  }

  // One-shot, with no hold
  pulseAt (localX: number, localY: number, strength = 1): void {
    const index = this.nearestMembraneIndex(localX, localY);

    this.state.pointerLocalX = localX;
    this.state.pointerLocalY = localY;

    this.addMembraneImpulse(
      index,
      this.config.insideLocalBulgeImpulse * 0.5 * strength,
      this.config.rippleWidth * 1.6,
    );
  }

  release (): void {
    this.state.pointerActive         = false;
    this.state.targetClickDepth      = 0;
    this.state.targetInsidePress     = 0;
    this.state.targetPress           = 0;
    this.state.targetInsideCurveHold = 0;
    this.state.targetTiltX           = 0;
    this.state.targetTiltY           = 0;
    this.state.pointerInsideWeight   = 0;

    this.state.pressV -= 0.55;
  }

  updateGlobal (dt: number): void {
    const s = this.state;
    const c = this.config;

    [s.clickDepth, s.clickDepthV] = integrateSpring(
      s.clickDepth, s.clickDepthV, s.targetClickDepth,
      c.clickDepthSpring, c.clickDepthDamping, dt);

    [s.insidePress, s.insidePressV] = integrateSpring(
      s.insidePress, s.insidePressV, s.targetInsidePress,
      c.insidePressSpring, c.insidePressDamping, dt);

    [s.press, s.pressV] = integrateSpring(
      s.press, s.pressV, s.targetPress,
      c.pressSpring, c.pressDamping, dt);

    [s.insideCurveHold, s.insideCurveHoldV] = integrateSpring(
      s.insideCurveHold, s.insideCurveHoldV, s.targetInsideCurveHold,
      c.heldCurveSpring, c.heldCurveDamping, dt);

    // rotateZ has no target; it springs back to zero
    [s.rotateZ, s.rotateZV] = integrateSpring(
      s.rotateZ, s.rotateZV, 0, c.zRotateSpring, c.zRotateDamping, dt);

    [s.tiltX, s.tiltXV] = integrateSpring(
      s.tiltX, s.tiltXV, s.targetTiltX, c.axisSpring, c.axisDamping, dt);
    [s.tiltY, s.tiltYV] = integrateSpring(
      s.tiltY, s.tiltYV, s.targetTiltY, c.axisSpring, c.axisDamping, dt);

    s.clickDepth      = clamp(s.clickDepth, 0, 1);
    s.insidePress     = clamp(s.insidePress, 0, 1);
    s.press           = clamp(s.press, -0.025, 0.085);
    s.insideCurveHold = clamp(s.insideCurveHold, 0, 1);
    s.rotateZ         = clamp(s.rotateZ, -0.018, 0.018);
    s.tiltX           = clamp(s.tiltX, -1, 1);
    s.tiltY           = clamp(s.tiltY, -1, 1);
  }

  updateMembrane (dt: number): void {
    const length   = this.membrane.length;
    const c        = this.config;

    const points    = this.getSurfacePoints();
    const area      = polygonArea(points);
    const areaError = this.baseArea > 0 ? clamp((this.baseArea - area) / this.baseArea, -0.08, 0.08) : 0;

    const membraneAccel: number[] = new Array(length);
    const depthAccel: number[]    = new Array(length);

    for (let i = 0; i < length; i++) {
      const p    = this.membrane[i]!;
      const prev = this.membrane[wrap(i - 1, length)]!;
      const next = this.membrane[wrap(i + 1, length)]!;

      const membraneLap = prev.d + next.d - 2 * p.d;
      const depthLap    = prev.z + next.z - 2 * p.z;

      membraneAccel[i] =
        -p.d * c.membraneSpring +
        membraneLap * c.waveCoupling -
        p.v * c.membraneDamping +
        areaError * c.pressure;

      depthAccel[i] =
        -p.z * c.depthSpring +
        depthLap * c.depthCoupling -
        p.zv * c.depthDamping;
    }

    if (this.state.pointerActive && this.state.pointerInsideWeight > 0.02) {
      for (let i = 0; i < length; i++) {
        const influence = this.insidePointInfluence(i);

        membraneAccel[i]! += c.insideLocalHoldBulgeForce * influence.local * this.state.pointerInsideWeight;
        membraneAccel[i]! -= c.insideLocalHoldBulgeForce * 0.18 * influence.halo * this.state.pointerInsideWeight;
      }
    }

    for (let i = 0; i < length; i++) {
      const p = this.membrane[i]!;

      p.v  += membraneAccel[i]! * dt;
      p.d  += p.v * dt;
      p.zv += depthAccel[i]! * dt;
      p.z  += p.zv * dt;

      p.d  = this.softLimits ? softBound(p.d, c.maxDent, c.maxBulge) : clamp(p.d, -c.maxDent, c.maxBulge);
      p.v  = clamp(p.v, -410, 410);
      p.z  = clamp(p.z, c.maxDepthIn, c.maxDepthOut);
      p.zv = clamp(p.zv, -600, 600);
    }

    // Bleeds off net inflation so the blob keeps its size
    let average = 0;
    for (const p of this.membrane) {
      average += p.d;
    }
    average /= length;
    for (const p of this.membrane) {
      p.d -= average * c.volumeCorrection;
    }
  }

  update (dt: number): void {
    if (this.frozen) {
      return;
    }

    this.stepCount += 1;

    const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
    const h     = dt / steps;

    for (let i = 0; i < steps; i++) {
      this.updateGlobal(h);
      this.updateMembrane(h);

      if (this.waveActive) {
        this.updateWave(h);
      }
    }

    this.recoverIfUnstable();
  }

  // Backstop: a non-finite value resets all motion, so the simulation never wedges the UI
  recoverIfUnstable (): void {
    const s = this.state;

    let healthy = Number.isFinite(s.press) && Number.isFinite(s.clickDepth) && Number.isFinite(s.rotateZ) &&
      Number.isFinite(s.insidePress) && Number.isFinite(s.insideCurveHold) && Number.isFinite(s.tiltX) && Number.isFinite(s.tiltY);

    if (healthy) {
      for (const p of this.membrane) {
        if (!Number.isFinite(p.d) || !Number.isFinite(p.v) || !Number.isFinite(p.z) || !Number.isFinite(p.zv)) {
          healthy = false;
          break;
        }
      }
    }

    if (healthy && this.waveD && (!this.waveD.every(Number.isFinite) || !this.waveV?.every(Number.isFinite) || !Number.isFinite(this.waveClock))) {
      healthy = false;
    }

    if (healthy) {
      return;
    }

    this.stopWave();

    for (const p of this.membrane) {
      p.d  = 0;
      p.v  = 0;
      p.z  = 0;
      p.zv = 0;
    }

    s.clickDepth      = 0; s.clickDepthV      = 0;
    s.insidePress     = 0; s.insidePressV     = 0;
    s.press           = 0; s.pressV           = 0;
    s.insideCurveHold = 0; s.insideCurveHoldV = 0;
    s.rotateZ         = 0; s.rotateZV         = 0;
    s.tiltX           = 0; s.tiltXV           = 0;
    s.tiltY           = 0; s.tiltYV           = 0;
  }

  isResting (): boolean {
    const s = this.state;

    if (s.pointerActive || this.waveActive) {
      return false;
    }

    if (
      Math.abs(s.clickDepth) > 1e-3 ||
      Math.abs(s.insidePress) > 1e-3 ||
      Math.abs(s.insideCurveHold) > 1e-3 ||
      Math.abs(s.rotateZ) > 1e-4 ||
      Math.abs(s.tiltX) > 1e-3 ||
      Math.abs(s.tiltY) > 1e-3
    ) {
      return false;
    }

    for (const p of this.membrane) {
      if (Math.abs(p.d) > 0.03 || Math.abs(p.v) > 0.05 || Math.abs(p.z) > 0.03 || Math.abs(p.zv) > 0.05) {
        return false;
      }
    }

    return true;
  }

}
