import { clamp }            from '../utilities/index.js';
import { integrateSpring }  from '../utilities/index.js';
import { DEFAULT_CONFIG }   from './config.js';
import { RestShape, SMOOTHING } from './corner.js';
import { IdleMotion }       from './idle-motion.js';
import { gaussian, ringDistance, wrap } from './ring.js';
import { RimWave }          from './wave.js';
import type { DropletConfig } from './config.js';

export type BodyMode = 'droplet' | 'jelly';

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
  d: number;   // outward along the normal
  v: number;
  z: number;
  zv: number;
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

// s, just over 1/60 so a 60 fps frame is one step; stiff neighbor coupling can't take a longer one
const MAX_STEP = 1 / 58;
// Hz the feels were tuned at: droplet-* bodies step no coarser in frames up to LATE_FRAME, so those rates converge on the same motion
const VOLUME_RATE = 240;
// s of wall time; a longer frame takes the substeps one this long takes, each stretched to at most MAX_STEP
const LATE_FRAME = 1 / 60;
// s of body time one update() advances at most
const MAX_BODY_DT = 0.1;

// CSS px from center past which a body tilts less, so its rim moves as far as a button's
const TILT_REACH = 90;

function smoothstep (edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);

  return t * t * (3 - 2 * t);
}

function knee (excess: number, limit: number): number {
  return limit > 0 ? (limit / 2) * Math.tanh(excess / (limit / 2)) : 0;
}

// Identity within [-dent, bulge]; past either end a tanh knee saturates at 1.5× the limit
function softBound (d: number, dent: number, bulge: number): number {
  if (d > bulge) return bulge + knee(d - bulge, bulge);
  if (d < -dent) return -dent - knee(-dent - d, dent);

  return d;
}

// Negative inside
function roundedRectSDF (x: number, y: number, halfW: number, halfH: number, radius: number): number {
  const r  = Math.min(radius, halfW, halfH);
  const qx = Math.abs(x) - (halfW - r);
  const qy = Math.abs(y) - (halfH - r);

  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside  = Math.min(Math.max(qx, qy), 0);

  return outside + inside - r;
}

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

function createContinuousMembrane (rest: RestShape, targetSamples: number, blendPasses: number): MembranePoint[] {
  const sampleCount = Number.isFinite(targetSamples) ? Math.max(4, Math.ceil(targetSamples)) : DEFAULT_CONFIG.samples;
  const at = { x: 0, y: 0, nx: 0, ny: 0 };
  const points: MembranePoint[] = [];

  for (let s = 0; s < sampleCount; s++) {
    rest.at(s / sampleCount, at);
    points.push({ x: at.x, y: at.y, nx: 0, ny: 0, d: 0, v: 0, z: 0, zv: 0 });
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

// Mirrors SAFETY_BOUNDS.normalBlendPasses
function clampBlendPasses (passes: number): number {
  return Number.isFinite(passes)
    ? Math.round(clamp(passes, 0, 6))
    : DEFAULT_CONFIG.normalBlendPasses;
}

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

function polygonArea (points: readonly Point[]): number {
  let area = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[wrap(i + 1, points.length)]!;

    area += a.x * b.y - b.x * a.y;
  }

  return Math.abs(area) * 0.5;
}

// A closed Catmull-Rom spline as cubic beziers; the caller fills or strokes. Mirrors traceRing in element/painter.ts
export function traceSmoothPath (ctx: CanvasRenderingContext2D | Path2D, points: readonly Point[], tension = DEFAULT_CONFIG.curveTension): void {
  const length = points.length;

  // Path2D has no beginPath; a fresh one starts empty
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

function sameKey (a: Float64Array, b: Float64Array, length: number): boolean {
  for (let i = 0; i < length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }

  return true;
}

type NumberKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

// Read by name, so the rest key covers a non-enumerable field; the Record type fails the build on a missing field
const STATE_KEYS = Object.keys({
  clickDepth: 0, clickDepthV: 0, targetClickDepth: 0, insidePress: 0, insidePressV: 0, targetInsidePress: 0,
  press: 0, pressV: 0, targetPress: 0, insideCurveHold: 0, insideCurveHoldV: 0, targetInsideCurveHold: 0,
  rotateZ: 0, rotateZV: 0, tiltX: 0, tiltXV: 0, tiltY: 0, tiltYV: 0, targetTiltX: 0, targetTiltY: 0,
  pointerInsideWeight: 0, pointerIndex: 0, pointerLocalX: 0, pointerLocalY: 0,
} satisfies Record<NumberKey<DropletState>, 0>) as Array<NumberKey<DropletState>>;
const CONFIG_KEYS = Object.keys(DEFAULT_CONFIG) as Array<keyof DropletConfig>;

export class DropletBody {

  width: number;
  height: number;
  radius: number;
  config: DropletConfig;
  lean: number;
  leanAmount: number;
  leanGain: number;
  membrane: MembranePoint[];
  state: DropletState;
  baseArea: number;
  // The continuous-cornered outline of a droplet-* body
  readonly rest = new RestShape();
  influenceLocal = 0;
  influenceHalo = 0;
  influenceLocalWidth = 0;
  influenceHaloWidth = 0;
  influenceBoost = 1;
  heldD = 0;
  heldZ = 0;
  scratchRing: { x: Float64Array; y: Float64Array; z: Float64Array; d: Float64Array; dz: Float64Array; a: Float64Array; az: Float64Array } | null = null;
  // update() no-ops, so a repaint shows the last stepped shape
  frozen = false;
  stepCount = 0;
  // update() calls with dt > 0; a held release waits for the first one after its press
  private timedSteps = 0;
  private pressStep = -1;
  private releaseDue = false;
  // Rest keys, swapped, never reallocated: the proving step's, the previous step's, and a scratch
  private proofKey   = new Float64Array(0);
  private beforeKey  = new Float64Array(0);
  private scratchKey = new Float64Array(0);
  // -1 when there's no proof
  private proofLength = -1;
  private proofMembrane: MembranePoint[] | null = null;
  private proofMode: BodyMode = 'droplet';

  readonly rim: RimWave;
  readonly idleMotion: IdleMotion;
  private bodyMode: BodyMode = 'droplet';

  constructor ({ width, height, radius, config }: DropletBodyOptions) {
    this.width  = width;
    this.height = height;
    this.radius = radius ?? Math.min(width, height) / 2;
    this.config = { ...DEFAULT_CONFIG, ...(config ?? {}) };
    this.config.normalBlendPasses = clampBlendPasses(this.config.normalBlendPasses);

    // lean in [-1, 1] bulges one end and tucks the other; leanAmount is its depth in px
    this.lean       = 0;
    this.leanAmount = 0;
    this.leanGain   = 1;

    this.membrane = this.restMembrane();

    const body = this;

    this.rim = new RimWave({
      get config () { return body.config; },
      get reach () { return body.reach; },
      get ring () { return body.membrane; },
    });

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

    this.baseArea   = polygonArea(this.getSurfacePoints());
    this.idleMotion = new IdleMotion(this);
  }

  // Drops membrane motion; the whole-body springs and the rim wave carry over
  resize (width: number, height: number, radius?: number): void {
    this.width  = width;
    this.height = height;
    this.radius = radius ?? Math.min(width, height) / 2;

    this.config.normalBlendPasses = clampBlendPasses(this.config.normalBlendPasses);

    this.membrane = this.restMembrane();
    // Not getSurfacePoints(): mid-press it bakes the held bulge into the pressure target
    this.baseArea = polygonArea(this.membrane);

    this.clearFlare();
    this.rim.measure();
  }

  // 'jelly': Jelly UI's circular corners, fixed reach, hard maxBulge and maxDent clamp, 1/58 s step, and per-call volume correction
  get mode (): BodyMode {
    return this.bodyMode;
  }

  // A body is built droplet, so a change rebuilds the rest membrane as the constructor does
  set mode (mode: BodyMode) {
    if (mode === this.bodyMode) return;

    this.bodyMode = mode;
    this.membrane = this.restMembrane();
    this.baseArea = polygonArea(this.getSurfacePoints());
    this.rim.measure();
  }

  /** The corner smoothing the outline is built with: the Studio's default on droplet-* bodies, 0 (circular arcs) on jelly-*. */
  get smoothing (): number {
    return this.bodyMode === 'droplet' ? SMOOTHING : 0;
  }

  private restMembrane (): MembranePoint[] {
    if (this.bodyMode === 'jelly') {
      return createRoundedRectMembrane(this.width, this.height, this.radius, this.config.samples, this.config.normalBlendPasses);
    }

    this.rest.set(this.width / 2, this.height / 2, this.radius, SMOOTHING);

    return createContinuousMembrane(this.rest, this.config.samples, this.config.normalBlendPasses);
  }

  /** Fronts run both ways from `at` (radians clockwise from the right, or a shape-centered point) and rebound. */
  wave (at: number | Point, strength = 1): void {
    this.rim.launch(typeof at === 'number' ? this.angleIndex(at) : this.nearestMembraneIndex(at.x, at.y), strength);
  }

  stopWave (): void {
    this.rim.stop();
    this.clearFlare();
  }

  get waveActive (): boolean {
    return this.rim.active;
  }

  clearFlare (): void {
    this.idleMotion.flareRamp = null;
  }

  // By bearing from center, so a diagonal lands on the corner it points at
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

  // px; lags one step
  waveAt (index: number): number {
    return this.rim.at(index);
  }

  /** `dt` in s; `gain` multiplies `config.idleRipple`, and 0 does nothing. */
  idle (dt: number, gain = 1): void {
    this.idleMotion.step(dt, gain);
  }

  get timeScale (): number {
    const tempo = this.config.tempo;

    // Mirrors SAFETY_BOUNDS.tempo, since config is publicly mutable
    return Number.isFinite(tempo) ? clamp(tempo, 0.1, 4) : 1;
  }

  get reach (): number {
    if (this.mode === 'jelly') {
      return 1;
    }

    const reach = Math.min(this.width, this.height) / 64;

    return reach > 1 ? Math.min(reach, 6) : 1;
  }

  sdf (x: number, y: number): number {
    if (this.bodyMode === 'jelly') return roundedRectSDF(x, y, this.width / 2, this.height / 2, this.radius);

    this.rest.set(this.width / 2, this.height / 2, this.radius, SMOOTHING);

    return this.rest.sdf(x, y);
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
    this.influencePrep();
    this.influenceAt(index);

    return { local: this.influenceLocal, halo: this.influenceHalo };
  }

  // The pointer's widths and edge boost, which influenceAt() reads for every sample of one pass
  influencePrep (): void {
    const reach = this.reach;

    const pointerRadius = clamp(
      Math.hypot(
        this.state.pointerLocalX / (this.width / 2 || 1),
        this.state.pointerLocalY / (this.height / 2 || 1),
      ),
      0,
      1,
    );

    this.influenceLocalWidth = this.config.insidePointInfluenceWidth * reach;
    this.influenceHaloWidth  = this.config.insidePointHaloWidth * reach;
    this.influenceBoost      = 1 + smoothstep(0.12, 0.82, pointerRadius) * this.config.insidePointEdgeBoost;
  }

  // Writes influenceLocal and influenceHalo, so the per-substep loops allocate nothing; call influencePrep() first
  influenceAt (index: number): void {
    const point = this.membrane[index]!;

    const dx                = point.x - this.state.pointerLocalX;
    const dy                = point.y - this.state.pointerLocalY;
    const distanceFromClick = Math.hypot(dx, dy);

    const local = gaussian(distanceFromClick, this.influenceLocalWidth);
    const halo  = gaussian(distanceFromClick, this.influenceHaloWidth);

    this.influenceLocal = local * this.influenceBoost;
    this.influenceHalo  = Math.max(halo - local * 0.34, 0);
  }

  heldMembraneOffsets (index: number): { d: number; z: number } {
    this.influencePrep();
    this.heldAt(index);

    return { d: this.heldD, z: this.heldZ };
  }

  // Call influencePrep() first
  heldAt (index: number): void {
    if (this.state.insideCurveHold === 0) {
      this.heldD = 0;
      this.heldZ = 0;
      return;
    }

    this.influenceAt(index);
    const heldScale = Math.sqrt(this.reach);

    this.heldD = this.state.insideCurveHold *
      (this.config.insideHeldBulgeAmount * heldScale * this.influenceLocal -
       this.config.insideHeldHaloAmount * heldScale * this.influenceHalo);
    this.heldZ = -this.state.insideCurveHold *
      this.config.insideHeldDepthAmount *
      this.influenceLocal;
  }

  smoothArrayValue (values: ArrayLike<number>, index: number): number {
    const length = values.length;

    return (
      values[wrap(index - 2, length)]! * 0.06 +
      values[wrap(index - 1, length)]! * 0.2 +
      values[index]! * 0.48 +
      values[wrap(index + 1, length)]! * 0.2 +
      values[wrap(index + 2, length)]! * 0.06
    );
  }

  // `offset` px out along each normal, so a focus ring follows the jiggle
  getSurfacePoints (offset = 0): SurfacePoint[] {
    const { x, y, z } = this.surfaceInto(offset);
    const points: SurfacePoint[] = [];

    for (let i = 0; i < x.length; i++) points.push({ x: x[i]!, y: y[i]!, z: z[i]! });

    return points;
  }

  // Reused until the ring length changes
  scratch (length: number): { x: Float64Array; y: Float64Array; z: Float64Array; d: Float64Array; dz: Float64Array; a: Float64Array; az: Float64Array } {
    if (this.scratchRing?.x.length !== length) {
      const make = (): Float64Array => new Float64Array(length);

      this.scratchRing = { x: make(), y: make(), z: make(), d: make(), dz: make(), a: make(), az: make() };
    }

    return this.scratchRing;
  }

  // The surface getSurfacePoints() builds, written into scratch arrays that the next call overwrites
  surfaceInto (offset: number): { x: Float64Array; y: Float64Array; z: Float64Array } {
    const length = this.membrane.length;
    const ring   = this.scratch(length);
    const totalD = ring.d;
    const totalZ = ring.dz;

    this.influencePrep();

    for (let i = 0; i < length; i++) {
      this.heldAt(i);

      totalD[i] = this.smoothedMembraneValue(i, 'd') + this.heldD;
      totalZ[i] = this.smoothedMembraneValue(i, 'z') + this.heldZ;
    }

    const half  = Math.max(this.width, this.height) / 2 || 1;
    const tip   = this.config.axisDepth * Math.min(1, TILT_REACH / half);
    const sink  = this.config.pressSink > 0 ? -this.state.clickDepth * this.config.pressSink * this.config.perspective / half : 0;

    // Skipped rather than adding zeros, so an unwaved body stays bit-identical
    if (this.rim.active && this.rim.d) {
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
        : this.lean * clamp(p.x / (this.width / 2 || 1), -1, 1) * this.leanAmount * this.leanGain;

      const x = p.x + p.nx * (smoothedD + offset + leanBias) + tx * tangentSlide;
      const y = p.y + p.ny * (smoothedD + offset + leanBias) + ty * tangentSlide;

      const xNorm = clamp(x / (this.width / 2 || 1), -1, 1);
      const yNorm = clamp(y / (this.height / 2 || 1), -1, 1);

      const planeDepth = -(xNorm * this.state.tiltY + yNorm * this.state.tiltX) * tip + sink;

      ring.x[i] = x;
      ring.y[i] = y;
      ring.z[i] = planeDepth + smoothedZ;
    }

    return ring;
  }

  projectPoint (point: SurfacePoint): SurfacePoint {
    // Floored so a deep tilt plus sink never crosses the eye and inverts the outline
    const perspective = this.config.perspective / Math.max(this.config.perspective * 0.25, this.config.perspective - point.z);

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

    // Written at weight 0 too, so a press dragged off the body levels out
    if (this.config.pressTilt > 0) {
      const tilt = this.config.pressTilt * insideWeight;

      this.state.targetTiltY = clamp(localX / (this.width / 2 || 1), -1, 1) * tilt;
      this.state.targetTiltX = clamp(localY / (this.height / 2 || 1), -1, 1) * tilt;
    } else {
      this.state.targetTiltY = 0;
      this.state.targetTiltX = 0;
    }

    return { insideWeight };
  }

  pressAtLocal (localX: number, localY: number, strength = 1, influence = 1): void {
    const index = this.nearestMembraneIndex(localX, localY);

    this.state.pointerIndex  = index;
    this.state.pointerActive = true;
    this.pressStep           = this.timedSteps;
    this.releaseDue          = false;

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

  centerPulse (strength = 1): void {
    // Radial like a pointer at center; a nearest-sample impulse pushes a symmetric shape sideways
    this.pressAtLocal(0, 0, strength);
  }

  // No held target, so the body returns to rest and can sleep
  centerPop (strength = 1): void {
    this.state.pointerLocalX = 0;
    this.state.pointerLocalY = 0;

    this.addInsidePointImpulse(this.config.insideLocalBulgeImpulse * 0.5 * strength);

    this.state.pressV += 0.9 * strength;
  }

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

  release (hold = true): void {
    // A cancel with nothing pressed clears the targets without the release kick
    const idle = !hold && this.mode === 'droplet' && !this.releaseDue && !this.state.pointerActive;

    // A tap whose up lands before the first step keeps the held dent for that step, so its press paints
    const held = hold && (this.releaseDue || (this.mode === 'droplet' && !this.frozen && this.state.pointerActive && this.pressStep === this.timedSteps));

    this.state.pointerActive       = false;
    this.state.pointerInsideWeight = 0;
    this.releaseDue                = held;

    if (!held) {
      this.releaseTargets(!idle);
    }
  }

  private releaseTargets (kick = true): void {
    this.releaseDue                  = false;
    this.state.targetClickDepth      = 0;
    this.state.targetInsidePress     = 0;
    this.state.targetPress           = 0;
    this.state.targetInsideCurveHold = 0;
    this.state.targetTiltX           = 0;
    this.state.targetTiltY           = 0;

    if (kick) this.state.pressV -= 0.55;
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

    [s.rotateZ, s.rotateZV] = integrateSpring(
      s.rotateZ, s.rotateZV, 0, c.zRotateSpring, c.zRotateDamping, dt);

    [s.tiltX, s.tiltXV] = integrateSpring(
      s.tiltX, s.tiltXV, s.targetTiltX, c.axisSpring, c.axisDamping, dt);
    [s.tiltY, s.tiltYV] = integrateSpring(
      s.tiltY, s.tiltYV, s.targetTiltY, c.axisSpring, c.axisDamping, dt);

    s.clickDepth      = clamp(s.clickDepth, 0, 1);
    if ((s.clickDepth === 0 && s.clickDepthV < 0) || (s.clickDepth === 1 && s.clickDepthV > 0)) s.clickDepthV = 0;
    s.insidePress     = clamp(s.insidePress, 0, 1);
    if ((s.insidePress === 0 && s.insidePressV < 0) || (s.insidePress === 1 && s.insidePressV > 0)) s.insidePressV = 0;
    s.press           = clamp(s.press, -0.025, 0.085);
    s.insideCurveHold = clamp(s.insideCurveHold, 0, 1);
    if ((s.insideCurveHold === 0 && s.insideCurveHoldV < 0) || (s.insideCurveHold === 1 && s.insideCurveHoldV > 0)) s.insideCurveHoldV = 0;
    s.rotateZ         = clamp(s.rotateZ, -0.018, 0.018);
    s.tiltX           = clamp(s.tiltX, -1, 1);
    s.tiltY           = clamp(s.tiltY, -1, 1);
  }

  updateMembrane (dt: number): void {
    const length   = this.membrane.length;
    const c        = this.config;

    this.membraneForces(length);

    const membraneAccel = this.scratch(length).a;
    const depthAccel    = this.scratch(length).az;

    for (let i = 0; i < length; i++) {
      const p = this.membrane[i]!;

      p.v  += membraneAccel[i]! * dt;
      p.d  += p.v * dt;
      p.zv += depthAccel[i]! * dt;
      p.z  += p.zv * dt;

      p.d  = this.mode === 'droplet' ? softBound(p.d, c.maxDent, c.maxBulge) : clamp(p.d, -c.maxDent, c.maxBulge);
      p.v  = clamp(p.v, -410, 410);
      p.z  = clamp(p.z, c.maxDepthIn, c.maxDepthOut);
      p.zv = clamp(p.zv, -600, 600);
    }

    let average = 0;
    for (const p of this.membrane) {
      average += p.d;
    }
    average /= length;

    // Per 1/240 s of body time, the rate the feels were tuned at; Jelly UI takes it once per call
    const bleed = this.mode === 'droplet' ? 1 - (1 - clamp(c.volumeCorrection, 0, 1)) ** (dt * VOLUME_RATE) : c.volumeCorrection;

    for (const p of this.membrane) {
      p.d -= average * bleed;
    }
  }

  // Writes each point's membrane and depth acceleration into scratch a and az; reads no dt
  private membraneForces (length: number): void {
    const c         = this.config;
    const surface   = this.surfaceInto(0);
    let twice       = 0;

    for (let i = 0; i < length; i++) {
      const j = wrap(i + 1, length);

      twice += surface.x[i]! * surface.y[j]! - surface.x[j]! * surface.y[i]!;
    }

    const area      = Math.abs(twice) * 0.5;
    const areaError = this.baseArea > 0 ? clamp((this.baseArea - area) / this.baseArea, -0.08, 0.08) : 0;

    const membraneAccel = this.scratch(length).a;
    const depthAccel    = this.scratch(length).az;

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
      this.influencePrep();

      for (let i = 0; i < length; i++) {
        this.influenceAt(i);

        membraneAccel[i]! += c.insideLocalHoldBulgeForce * this.influenceLocal * this.state.pointerInsideWeight;
        membraneAccel[i]! -= c.insideLocalHoldBulgeForce * 0.18 * this.influenceHalo * this.state.pointerInsideWeight;
      }
    }
  }

  // Freezes the body so update(0)'s volume pass and soft knee can't reshape a repaint; the undo restores impulses too
  hold (): () => void {
    const { frozen, lean, leanAmount, membrane } = this;
    const state  = { ...this.state };
    const values = membrane.map((p) => [p.d, p.v, p.z, p.zv] as const);

    this.frozen = true;

    return () => {
      this.frozen = frozen;
      Object.assign(this.state, state);
      this.lean       = lean;
      this.leanAmount = leanAmount;
      this.membrane   = membrane;

      membrane.forEach((p, i) => {
        [p.d, p.v, p.z, p.zv] = values[i]!;
      });
    };
  }

  update (dt: number): void {
    if (this.frozen || !(dt >= 0) || !Number.isFinite(dt)) {
      return;
    }

    if (this.restsExactly()) {
      this.stepCount += 1;
      if (dt > 0) this.timedSteps += 1;
      return;
    }

    const before = this.settled() ? this.writeRestKey() : -1;

    if (before >= 0) {
      const key = this.beforeKey;

      this.beforeKey  = this.scratchKey;
      this.scratchKey = key;
    }

    const wall = dt;

    // A long frame or a tab wake advances at most MAX_BODY_DT, so a droplet-* body's substeps stay bounded
    dt = this.mode === 'droplet' ? Math.min(dt * this.timeScale, MAX_BODY_DT) : dt * this.timeScale;

    this.stepCount += 1;
    if (dt > 0) this.timedSteps += 1;

    const steps = this.substeps(wall, dt);
    const h     = dt / steps;

    for (let i = 0; i < steps; i++) {
      this.updateGlobal(h);
      this.updateMembrane(h);

      // A wave dropped as unworkable takes its pending flare with it; one that came to rest doesn't
      if (this.rim.active && !this.rim.update(h)) {
        this.clearFlare();
      }
    }

    this.recoverIfUnstable();

    if (dt > 0 && this.releaseDue) {
      this.releaseTargets();
    }

    // At a zero or tiny dt a nonzero acceleration × dt is 0, so an unchanged key also needs forcesVanish()
    const after = dt > 0 && before >= 0 && this.settled() ? this.writeRestKey() : -1;

    this.proofLength = -1;

    if (after >= 0 && after === before && sameKey(this.scratchKey, this.beforeKey, after) && this.forcesVanish()) {
      const key = this.proofKey.length >= after ? this.proofKey : new Float64Array(after);

      this.proofKey      = this.scratchKey;
      this.scratchKey    = key;
      this.proofLength   = after;
      this.proofMembrane = this.membrane;
      this.proofMode     = this.bodyMode;
    }
  }

  // With every force exactly 0, a step's result doesn't depend on its dt or substep count.
  // settled() leaves each spring an acceleration of 0 or NaN at any dt, so only the membrane's need a check
  private forcesVanish (): boolean {
    const c      = this.config;
    const length = this.membrane.length;

    // A bound that excludes 0 moves d, and then the droplet volume pass scales it by a dt-dependent bleed
    if (!(c.maxDent >= 0 && c.maxBulge >= 0)) return false;

    this.membraneForces(length);

    const { a, az } = this.scratch(length);

    for (let i = 0; i < length; i++) {
      if (a[i] !== 0 || az[i] !== 0) return false;
    }

    return true;
  }

  // True when a timed step left this exact state and these exact inputs unchanged with every force at 0
  restsExactly (): boolean {
    return this.proofLength >= 0 && this.proofMembrane === this.membrane && this.proofMode === this.bodyMode && this.settled()
      && this.writeRestKey() === this.proofLength && sameKey(this.scratchKey, this.proofKey, this.proofLength);
  }

  // Springs at their targets and a flat membrane, with nothing pending; the exact comparison is restsExactly()'s
  private settled (): boolean {
    const s = this.state;

    if (s.pointerActive || this.releaseDue || this.rim.active || this.idleMotion.flareRamp
      || s.clickDepthV !== 0 || s.insidePressV !== 0 || s.pressV !== 0 || s.insideCurveHoldV !== 0 || s.rotateZV !== 0 || s.tiltXV !== 0 || s.tiltYV !== 0
      || s.clickDepth !== s.targetClickDepth || s.insidePress !== s.targetInsidePress || s.press !== s.targetPress
      || s.insideCurveHold !== s.targetInsideCurveHold || s.rotateZ !== 0 || s.tiltX !== s.targetTiltX || s.tiltY !== s.targetTiltY) {
      return false;
    }

    const membrane = this.membrane;

    for (let i = 0; i < membrane.length; i++) {
      const p = membrane[i]!;

      if (!Object.is(p.d, 0) || !Object.is(p.v, 0) || !Object.is(p.z, 0) || !Object.is(p.zv, 0)) return false;
    }

    return true;
  }

  // Writes every number a step reads into scratchKey and returns the count, or -1 when one isn't a number.
  // config and the membrane's geometry are publicly mutable, so they're compared by value
  private writeRestKey (): number {
    const s        = this.state as unknown as Record<string, unknown>;
    const c        = this.config as Record<string, unknown>;
    const membrane = this.membrane;
    const length   = 7 + STATE_KEYS.length + CONFIG_KEYS.length + membrane.length * 4;

    if (this.scratchKey.length < length) this.scratchKey = new Float64Array(length);

    const key = this.scratchKey;
    let i     = 0;

    key[i++] = this.baseArea;
    key[i++] = this.lean;
    key[i++] = this.leanAmount;
    key[i++] = this.leanGain;
    key[i++] = this.width;
    key[i++] = this.height;
    key[i++] = this.radius;

    for (let j = 0; j < STATE_KEYS.length; j++) {
      const value = s[STATE_KEYS[j]!];

      if (typeof value !== 'number') return -1;
      key[i++] = value;
    }

    for (let j = 0; j < CONFIG_KEYS.length; j++) {
      const value = c[CONFIG_KEYS[j]!];

      if (typeof value !== 'number') return -1;
      key[i++] = value;
    }

    for (let j = 0; j < membrane.length; j++) {
      const p = membrane[j]!;

      key[i++] = p.x;
      key[i++] = p.y;
      key[i++] = p.nx;
      key[i++] = p.ny;
    }

    return length;
  }

  // A late frame's work stays flat, or it makes the next frame later
  private substeps (wall: number, dt: number): number {
    const fine = Math.max(1, Math.ceil(dt / (this.mode === 'droplet' ? 1 / VOLUME_RATE : MAX_STEP) - 1e-9));

    if (this.mode !== 'droplet' || !(wall > LATE_FRAME)) return fine;

    const held = Math.ceil(LATE_FRAME * this.timeScale * VOLUME_RATE - 1e-9);

    return Math.min(fine, Math.max(held, Math.ceil(dt / MAX_STEP - 1e-9)));
  }

  // Backstop: any non-finite value resets all motion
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

    if (healthy && !this.rim.finite()) {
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

    if (s.pointerActive || this.rim.active || this.idleMotion.flareRamp) {
      return false;
    }

    if (
      Math.abs(s.clickDepth) > 1e-3 ||
      Math.abs(s.insidePress) > 1e-3 ||
      Math.abs(s.insideCurveHold) > 1e-3 ||
      Math.abs(s.rotateZ) > 1e-4 ||
      Math.abs(s.tiltX) > 1e-3 ||
      Math.abs(s.tiltY) > 1e-3 ||
      Math.abs(s.clickDepthV) > 1e-2 ||
      Math.abs(s.insidePressV) > 1e-2 ||
      Math.abs(s.insideCurveHoldV) > 1e-2 ||
      Math.abs(s.rotateZV) > 1e-3 ||
      Math.abs(s.tiltXV) > 1e-2 ||
      Math.abs(s.tiltYV) > 1e-2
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
