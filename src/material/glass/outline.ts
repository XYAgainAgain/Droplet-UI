import type { PointRing } from '../../element/painter.js';
import type { GlassRecord } from './record.js';

// CSS px a point must move before a capture writes
export const WRITE_THRESHOLD = 0.5;

export interface OutlinePlace {
  centerX: number;
  centerY: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export interface RestPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

export interface RingSource {
  width: number;
  height: number;
  radius: number;
}

/* The point at `fraction` of the perimeter, clockwise from the top edge's left end, as DropletBody samples its membrane */
export function restPoint (halfW: number, halfH: number, radius: number, fraction: number, out: RestPoint): RestPoint {
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  const a = 2 * (halfW - r);
  const b = 2 * (halfH - r);
  const q = (Math.PI / 2) * r;
  const perimeter = 2 * (a + b) + 4 * q;

  let u = (fraction - Math.floor(fraction)) * perimeter;

  // Top, right, bottom, left: each side is its edge, then the corner arc that follows it
  for (let side = 0; side < 4; side++) {
    const edge = side % 2 === 0 ? a : b;
    const nx = side === 1 ? 1 : side === 3 ? -1 : 0;
    const ny = side === 0 ? -1 : side === 2 ? 1 : 0;

    if (u <= edge) {
      out.nx = nx;
      out.ny = ny;
      out.x = nx * halfW - ny * (u - edge / 2);
      out.y = ny * halfH + nx * (u - edge / 2);
      return out;
    }

    u -= edge;

    if (u <= q || side === 3) {
      const angle = (side - 1) * (Math.PI / 2) + (r > 0 ? Math.min(u, q) / r : 0);

      out.nx = Math.cos(angle);
      out.ny = Math.sin(angle);
      out.x = (side < 2 ? 1 : -1) * (halfW - r) + out.nx * r;
      out.y = (side === 0 || side === 3 ? -1 : 1) * (halfH - r) + out.ny * r;
      return out;
    }

    u -= q;
  }

  return out;
}

/** What a host resolved for its lens: the backdrop draws it as written, so the lens and the canvas above it agree. Zero `power`, `rimPeak`, and `specPeak` draw no lens highlight. */
export interface GlassLook {
  // Knobs applied
  glass: Readonly<GlassRecord>;
  // 0–1, sRGB-encoded
  tint: [number, number, number];
  // False under contrast="none": the lens may leave the reported backdrop bounds
  protect: boolean;
  // Unit vector toward the key light in the body's local space, z toward the viewer; zero x and y for no direction
  dirX: number;
  dirY: number;
  dirZ: number;
  // The highlights', sRGB-encoded
  color: [number, number, number];
  power: number;
  ambient: number;
  rimPeak: number;
  specPeak: number;
  // 0–1, the flash gate's hold on every highlight
  gain: number;
}

const rest: RestPoint = { x: 0, y: 0, nx: 0, ny: 0 };
const near: RestPoint = { x: 0, y: 0, nx: 0, ny: 0 };
const nextCorner = { x: 0, y: 0 };
const lastCorner = { x: 0, y: 0 };

/** A glass surface's shape in its frame's CSS px: a rest rounded rect and a displacement table along the rest normal and clockwise tangent. */
export class Outline {

  cx = 0;
  cy = 0;
  halfW = 0;
  halfH = 0;
  radius = 0;
  rotation = 0;
  scaleX = 1;
  scaleY = 1;
  perimeter = 0;
  // Samples at fractions i / count of the perimeter; 0 for a plain rounded rect
  count = 0;
  // Pairs of normal and tangent px; only the first 2 × count entries are live
  table = new Float32Array(0);
  minX = 0;
  minY = 0;
  maxX = 0;
  maxY = 0;
  depth = 0;
  // The nearest merge-group container's id, 0 for none; set by the registry while a backdrop is registered
  group = 0;
  // Rises on each written change of shape
  version = 0;

  // The frame's viewport rect and layout size, read in the light service's measure phase
  rect: DOMRectReadOnly | null = null;
  frameW = 0;
  frameH = 0;
  // Rises when the frame moves or resizes in the viewport; the shape version stays
  placed = 0;
  // The frame size the last capture painted at, CSS px
  paintW = 0;
  paintH = 0;
  // Written by the host, which calls outlineChanged() after each change; the backdrop skips the lens while null
  look: GlassLook | null = null;
  // The canvas fill (sRGB-encoded, alpha last) and rim alpha a host left to the lens; zero while the canvas paints them
  fill: [number, number, number, number] = [0, 0, 0, 0];
  rim = 0;
  // Mates the last pack found, which lensesDrawn() hands the host
  mates = 0;

  private radiusText: string | null = null;
  // Frame px of the last written samples, for the write threshold
  private written = new Float64Array(0);
  private writes = 0;

  /* `measure` reads a plain surface's shape from its frame in the measure phase; canvas bodies capture while painting */
  constructor (readonly owner: Element, readonly frame: Element, readonly measure: boolean = false) {}

  /* False when no point moved WRITE_THRESHOLD px; `ring` is body-local, as projectRing() returns it */
  captureRing (ring: PointRing, body: RingSource, place: OutlinePlace): boolean {
    const n = ring.length;
    const halfW = body.width / 2;
    const halfH = body.height / 2;

    if (n !== this.count || this.written.length < 2 * n) {
      if (this.table.length < 2 * n) this.table = new Float32Array(2 * n);
      if (this.written.length < 2 * n) this.written = new Float64Array(2 * n);
      this.writes = 0;
    }

    if (this.writes > 0 && n === this.count && !this.movedRing(ring, place)) {
      return false;
    }

    this.place(place.centerX, place.centerY, place.rotation, place.scaleX, place.scaleY, halfW, halfH, body.radius);
    this.count = n;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < n; i++) {
      const x = ring.x[i]!;
      const y = ring.y[i]!;
      // traceRing's control points sit within a sixth of the neighbor chord at tension ≤ 1, so these bound the curve
      const hx = (ring.x[(i + 1) % n]! - ring.x[(i + n - 1) % n]!) / 6;
      const hy = (ring.y[(i + 1) % n]! - ring.y[(i + n - 1) % n]!) / 6;

      restPoint(halfW, halfH, this.radius, i / n, rest);

      const dx = x - rest.x;
      const dy = y - rest.y;

      this.table[2 * i] = dx * rest.nx + dy * rest.ny;
      this.table[2 * i + 1] = dy * rest.nx - dx * rest.ny;

      minX = Math.min(minX, x - Math.abs(hx));
      minY = Math.min(minY, y - Math.abs(hy));
      maxX = Math.max(maxX, x + Math.abs(hx));
      maxY = Math.max(maxY, y + Math.abs(hy));
    }

    this.writeBox(minX, minY, maxX, maxY);
    this.storeRing(ring, place);

    return true;
  }

  /* A rounded rect centered at (cx, cy) in frame px, with no displacement */
  captureRect (cx: number, cy: number, halfW: number, halfH: number, radius: number, rotation = 0, scaleX = 1, scaleY = 1): boolean {
    const r = Math.max(0, Math.min(radius, halfW, halfH));

    if (this.writes > 0 && this.count === 0 && !this.movedRect(cx, cy, halfW, halfH, r, rotation, scaleX, scaleY)) {
      return false;
    }

    this.place(cx, cy, rotation, scaleX, scaleY, halfW, halfH, r);
    this.count = 0;
    this.writeBox(-halfW, -halfH, halfW, halfH);
    this.writes += 1;

    return true;
  }

  /* Frame px of the shape at `fraction` of the perimeter, the table read with linear filtering as a GPU texture would */
  point (fraction: number, out: { x: number; y: number }): { x: number; y: number } {
    restPoint(this.halfW, this.halfH, this.radius, fraction, rest);

    let x = rest.x;
    let y = rest.y;

    if (this.count > 0) {
      const at = (fraction - Math.floor(fraction)) * this.count;
      const i0 = Math.floor(at) % this.count;
      const i1 = (i0 + 1) % this.count;
      const t = at - Math.floor(at);
      // Each neighbor decodes in its own rest frame first, so a square corner's normal flip can't swing the blend
      restPoint(this.halfW, this.halfH, this.radius, i0 / this.count, near);

      const x0 = this.table[2 * i0]! * near.nx - this.table[2 * i0 + 1]! * near.ny;
      const y0 = this.table[2 * i0]! * near.ny + this.table[2 * i0 + 1]! * near.nx;

      restPoint(this.halfW, this.halfH, this.radius, i1 / this.count, near);

      const x1 = this.table[2 * i1]! * near.nx - this.table[2 * i1 + 1]! * near.ny;
      const y1 = this.table[2 * i1]! * near.ny + this.table[2 * i1 + 1]! * near.nx;

      x += x0 + (x1 - x0) * t;
      y += y0 + (y1 - y0) * t;
    }

    return this.toFrame(x, y, out);
  }

  /* Body-local px → frame px */
  toFrame (x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    const sx = x * this.scaleX;
    const sy = y * this.scaleY;

    out.x = this.cx + sx * cos - sy * sin;
    out.y = this.cy + sx * sin + sy * cos;

    return out;
  }

  /* Reads the frame's rect, and a plain surface's shape; true when either changed. `restyle` false reuses the last computed radius */
  measureFrame (restyle = true): boolean {
    const frame = this.frame as HTMLElement;
    const rect = frame.getBoundingClientRect();
    const width = frame.offsetWidth ?? rect.width;
    const height = frame.offsetHeight ?? rect.height;
    const last = this.rect;

    let changed = false;

    // Layout px change by whole steps, so a sub-threshold rect change can still resize the frame
    if (!last || width !== this.frameW || height !== this.frameH || (rect.width > 0 && rect.height > 0) !== (last.width > 0 && last.height > 0)
      || Math.abs(rect.left - last.left) > WRITE_THRESHOLD || Math.abs(rect.top - last.top) > WRITE_THRESHOLD
      || Math.abs(rect.width - last.width) > WRITE_THRESHOLD || Math.abs(rect.height - last.height) > WRITE_THRESHOLD) {
      this.rect = rect;
      this.frameW = width;
      this.frameH = height;
      this.placed += 1;
      changed = true;
    }

    if (this.measure) {
      if (restyle || this.radiusText === null) this.radiusText = getComputedStyle(frame).borderTopLeftRadius;

      // A percentage resolves against the size just read
      const radius = readRadius(this.radiusText, width, height);

      changed = this.captureRect(width / 2, height / 2, width / 2, height / 2, radius) || changed;
    }

    return changed;
  }

  private place (cx: number, cy: number, rotation: number, scaleX: number, scaleY: number, halfW: number, halfH: number, radius: number): void {
    this.cx = cx;
    this.cy = cy;
    this.rotation = rotation;
    this.scaleX = scaleX;
    this.scaleY = scaleY;
    this.halfW = halfW;
    this.halfH = halfH;
    this.radius = Math.max(0, Math.min(radius, halfW, halfH));
    this.perimeter = 4 * (halfW + halfH - 2 * this.radius) + 2 * Math.PI * this.radius;
  }

  private writeBox (minX: number, minY: number, maxX: number, maxY: number): void {
    this.minX = minX;
    this.minY = minY;
    this.maxX = maxX;
    this.maxY = maxY;
    this.version += 1;
  }

  private storeRing (ring: PointRing, place: OutlinePlace): void {
    const cos = Math.cos(place.rotation);
    const sin = Math.sin(place.rotation);

    for (let i = 0; i < ring.length; i++) {
      const sx = ring.x[i]! * place.scaleX;
      const sy = ring.y[i]! * place.scaleY;

      this.written[2 * i] = place.centerX + sx * cos - sy * sin;
      this.written[2 * i + 1] = place.centerY + sx * sin + sy * cos;
    }

    this.writes += 1;
  }

  private movedRing (ring: PointRing, place: OutlinePlace): boolean {
    const cos = Math.cos(place.rotation);
    const sin = Math.sin(place.rotation);
    const limit = WRITE_THRESHOLD * WRITE_THRESHOLD;

    for (let i = 0; i < ring.length; i++) {
      const sx = ring.x[i]! * place.scaleX;
      const sy = ring.y[i]! * place.scaleY;
      const dx = place.centerX + sx * cos - sy * sin - this.written[2 * i]!;
      const dy = place.centerY + sx * sin + sy * cos - this.written[2 * i + 1]!;

      if (dx * dx + dy * dy > limit) return true;
    }

    return false;
  }

  // Corners and edge midpoints bound how far any point of a rounded rect moves
  private movedRect (cx: number, cy: number, halfW: number, halfH: number, radius: number, rotation: number, scaleX: number, scaleY: number): boolean {
    // A corner point moves less than the radius change, scaled into frame px, on top of its box's move
    const reach = WRITE_THRESHOLD - Math.abs(radius - this.radius) * Math.max(Math.abs(scaleX), Math.abs(scaleY));

    if (reach < 0) {
      return true;
    }

    const next = nextCorner;
    const last = lastCorner;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const limit = reach * reach;

    for (let i = 0; i < 8; i++) {
      const ux = i < 4 ? (i & 1 ? 1 : -1) : (i === 4 ? 1 : i === 5 ? -1 : 0);
      const uy = i < 4 ? (i & 2 ? 1 : -1) : (i === 6 ? 1 : i === 7 ? -1 : 0);
      const sx = ux * halfW * scaleX;
      const sy = uy * halfH * scaleY;

      next.x = cx + sx * cos - sy * sin;
      next.y = cy + sx * sin + sy * cos;
      this.toFrame(ux * this.halfW, uy * this.halfH, last);

      const dx = next.x - last.x;
      const dy = next.y - last.y;

      if (dx * dx + dy * dy > limit) return true;
    }

    return false;
  }

}

/* A computed corner radius as one length: an ellipse takes its shorter axis, and calc() is the sum of its px and % terms */
export function readRadius (text: string, width: number, height: number): number {
  // [px, %] for the horizontal axis, then the vertical one
  let px0 = 0;
  let pct0 = 0;
  let px1 = 0;
  let pct1 = 0;
  let axis = 0;
  let depth = 0;
  let sign = 1;
  let seen = false;
  let i = 0;

  while (i < text.length) {
    const c = text.charCodeAt(i);

    if (c === 40) depth += 1;
    else if (c === 41) depth -= 1;
    else if (c === 45) sign = -sign;
    else if (c === 32 && depth === 0 && seen) axis = 1;
    else if ((c >= 48 && c <= 57) || c === 46) {
      let end = i;
      let whole = 0;
      let scale = 0;

      for (let d = c; end < text.length && ((d >= 48 && d <= 57) || d === 46); d = text.charCodeAt(++end)) {
        if (d === 46) scale = 1;
        else if (scale) whole += (d - 48) / (scale *= 10);
        else whole = whole * 10 + d - 48;
      }

      const value = sign * whole;
      const percent = text.charCodeAt(end) === 37;

      if (axis === 0) {
        if (percent) pct0 += value;
        else px0 += value;
      } else if (percent) {
        pct1 += value;
      } else {
        px1 += value;
      }

      sign = 1;
      seen = true;
      i = end;
      continue;
    }

    i += 1;
  }

  const horizontal = px0 + (pct0 / 100) * width;
  const vertical = axis === 1 ? px1 + (pct1 / 100) * height : px0 + (pct0 / 100) * height;
  const radius = Math.min(horizontal, vertical);

  return Number.isFinite(radius) ? Math.max(0, radius) : 0;
}
