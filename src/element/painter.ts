import { DropletBody, traceSmoothPath } from '../core/index.js';
import type { SurfacePoint } from '../core/index.js';
import { wrap } from '../core/ring.js';

export interface PainterFrame {
  readonly ctx: CanvasRenderingContext2D;
  readonly path: Path2D;
  readonly points: ReadonlyArray<SurfacePoint>;
  readonly resting: boolean;
  readonly dpr: number;
  readonly width: number;
  readonly height: number;
  readonly version: 1;
}

export interface FrameInput {
  ctx: CanvasRenderingContext2D;
  points: readonly SurfacePoint[];
  resting: boolean;
  dpr: number;
  width: number;
  height: number;
  tension?: number;
  path?: Path2D;
}

// Outline samples in parallel arrays; only the first `length` entries are live
export interface PointRing {
  x: Float64Array;
  y: Float64Array;
  length: number;
}

export function buildFrame ({ ctx, points, resting, dpr, width, height, tension, path }: FrameInput): PainterFrame {
  if (!path) {
    path = new Path2D();
    traceSmoothPath(path, points, tension);
  }

  const frame: PainterFrame = {
    ctx,
    path,
    // Copied so freezing never locks the caller's live buffer
    points: Object.freeze(points.slice()),
    resting,
    dpr,
    width,
    height,
    version: 1,
  };

  return Object.freeze(frame);
}

const rings = new WeakMap<DropletBody, PointRing>();

// A per-body scratch ring that the next call overwrites; `objects` also collects each projected point
export function projectRing (body: DropletBody, offset: number, warp: ((point: SurfacePoint) => SurfacePoint) | null, objects: SurfacePoint[] | null): PointRing {
  const proto = DropletBody.prototype;
  // With an override or warp, every point is projected before the ring fills, so a callback that reads the body can't skew it
  const list = warp || body.projectPoint !== proto.projectPoint || body.getSurfacePoints !== proto.getSurfacePoints
    ? body.getSurfacePoints(offset).map((point) => (warp ? warp(body.projectPoint(point)) : body.projectPoint(point)))
    : null;
  const surface = list ? null : body.surfaceInto(offset);
  const n = list ? list.length : surface!.x.length;

  let ring = rings.get(body);

  if (!ring || ring.x.length < n) {
    ring = { x: new Float64Array(n), y: new Float64Array(n), length: 0 };
    rings.set(body, ring);
  }

  ring.length = n;

  if (surface) {
    const { x, y, z } = surface;
    // Inlines projectPoint() term for term, so the outline and any objects stay bit-identical
    const perspective = body.config.perspective;

    for (let i = 0; i < n; i++) {
      const scale = perspective / Math.max(perspective * 0.25, perspective - z[i]!);

      ring.x[i] = x[i]! * scale;
      ring.y[i] = y[i]! * scale;
      objects?.push({ x: ring.x[i]!, y: ring.y[i]!, z: z[i]! });
    }

    return ring;
  }

  for (let i = 0; i < n; i++) {
    const point = list![i]!;

    objects?.push(point);
    ring.x[i] = point.x;
    ring.y[i] = point.y;
  }

  return ring;
}

// Mirrors traceSmoothPath in core/body.ts and edgeOf() in material/glass/paint.ts
export function traceRing (ctx: CanvasRenderingContext2D | Path2D, { x, y, length }: PointRing, tension: number): void {
  if ('beginPath' in ctx) {
    ctx.beginPath();
  }

  if (!length) {
    return;
  }

  ctx.moveTo(x[0]!, y[0]!);

  for (let i = 0; i < length; i++) {
    const i0 = wrap(i - 1, length);
    const i2 = wrap(i + 1, length);
    const i3 = wrap(i + 2, length);

    const cp1x = x[i]! + ((x[i2]! - x[i0]!) * tension) / 6;
    const cp1y = y[i]! + ((y[i2]! - y[i0]!) * tension) / 6;
    const cp2x = x[i2]! - ((x[i3]! - x[i]!) * tension) / 6;
    const cp2y = y[i2]! - ((y[i3]! - y[i]!) * tension) / 6;

    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x[i2]!, y[i2]!);
  }

  ctx.closePath();
}
