import { RestShape, SMOOTHING } from '../../core/corner.js';
import type { RestPoint } from '../../core/corner.js';
import type { PointRing } from '../../element/painter.js';
import type { GlassInk, GlassRecord } from './record.js';

// CSS px a point must move before a capture writes
export const WRITE_THRESHOLD = 0.5;

export interface OutlinePlace {
  centerX: number;
  centerY: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export interface RingSource {
  width: number;
  height: number;
  radius: number;
  // 0 for circular corners
  smoothing?: number;
}

/** What a host resolved for its lens; the backdrop draws it as written. */
export interface GlassLook {
  // Knobs applied
  glass: Readonly<GlassRecord>;
  // 0–1, sRGB-encoded
  tint: [number, number, number];
  // False under contrast="none" or "halo": the lens may leave the reported backdrop bounds
  protect: boolean;
  // Unit vector toward the key light in the body's local space, z toward the viewer; zero x and y for no direction
  dirX: number;
  dirY: number;
  dirZ: number;
  // The highlights', sRGB-encoded
  color: [number, number, number];
  power: number;
  ambient: number;
  // The key light comes from a declared scope; otherwise the glare takes the record's angle
  declared: boolean;
  // The host's ink needs more than the fill's floor against the bounds, so the lens flattens what it shows
  guard: boolean;
  // Sets the light cap on protected glass: light ink caps luminance at its limit, dark ink leaves brightening free
  ink: GlassInk | null;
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
  // The corners' smoothing, 0 for circular arcs; `rest` holds the shape it gives
  smoothing = 0;
  readonly rest = new RestShape();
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
  // The canvas fill (sRGB-encoded, alpha last) a host left to the lens with its highlights; zero while the canvas paints them
  fill: [number, number, number, number] = [0, 0, 0, 0];
  handed = false;
  // Where the host's label can sit, the content box: in frame px as measured, and in body px for the lens; null is the whole body
  labelBox: [number, number, number, number] | null = null;
  label: [number, number, number, number] | null = null;
  // A canvas host repaints on it, since its light reads the label region
  onLabel: (() => void) | null = null;
  // The element whose content box holds the label; a panel's own, or the owner, when null
  labelEl: Element | null = null;
  // Mates the last pack found, which lensesDrawn() hands the host
  mates = 0;

  private radiusText: string | null = null;
  // CSS px of border and padding on the label's element: left, top, right, bottom
  private insets: [number, number, number, number] | null = null;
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

    if (this.writes > 0 && n === this.count && (body.smoothing ?? 0) === this.smoothing && !this.movedRing(ring, place)) {
      return false;
    }

    this.place(place.centerX, place.centerY, place.rotation, place.scaleX, place.scaleY, halfW, halfH, body.radius, body.smoothing ?? 0);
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

      this.rest.at(i / n, rest);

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
  captureRect (cx: number, cy: number, halfW: number, halfH: number, radius: number, rotation = 0, scaleX = 1, scaleY = 1, smoothing = 0): boolean {
    const r = Math.max(0, Math.min(radius, halfW, halfH));

    if (this.writes > 0 && this.count === 0 && smoothing === this.smoothing && !this.movedRect(cx, cy, halfW, halfH, r, rotation, scaleX, scaleY)) {
      return false;
    }

    this.place(cx, cy, rotation, scaleX, scaleY, halfW, halfH, r, smoothing);
    this.count = 0;
    this.writeBox(-halfW, -halfH, halfW, halfH);
    this.writes += 1;

    return true;
  }

  /* Frame px of the shape at `fraction` of the perimeter, the table read with linear filtering as a GPU texture would */
  point (fraction: number, out: { x: number; y: number }): { x: number; y: number } {
    this.rest.at(fraction, rest);

    let x = rest.x;
    let y = rest.y;

    if (this.count > 0) {
      const at = (fraction - Math.floor(fraction)) * this.count;
      const i0 = Math.floor(at) % this.count;
      const i1 = (i0 + 1) % this.count;
      const t = at - Math.floor(at);
      // Each neighbor decodes in its own rest frame first, so a square corner's normal flip can't swing the blend
      this.rest.at(i0 / this.count, near);

      const x0 = this.table[2 * i0]! * near.nx - this.table[2 * i0 + 1]! * near.ny;
      const y0 = this.table[2 * i0]! * near.ny + this.table[2 * i0 + 1]! * near.nx;

      this.rest.at(i1 / this.count, near);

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

    changed = this.measureLabel(restyle, rect, width, height) || changed;

    if (this.measure) {
      if (restyle || this.radiusText === null) this.radiusText = getComputedStyle(frame).borderTopLeftRadius;

      // A percentage resolves against the size just read
      const radius = readRadius(this.radiusText, width, height);

      // The lens draws a panel's corners once it owns the fill and rim, and leaves the panel itself clear
      changed = this.captureRect(width / 2, height / 2, width / 2, height / 2, radius, 0, 1, 1, SMOOTHING) || changed;
    }

    return changed;
  }

  /* A panel's own content box, or the owner's for a canvas body; true when it moved WRITE_THRESHOLD px in the frame */
  private measureLabel (restyle: boolean, rect: DOMRectReadOnly, width: number, height: number): boolean {
    const el = (this.labelEl?.isConnected ? this.labelEl : this.measure ? this.frame : this.owner) as HTMLElement;

    if (restyle || !this.insets) {
      const style = getComputedStyle(el);
      const px = (a: string, b: string): number => (parseFloat(a) || 0) + (parseFloat(b) || 0);

      this.insets = [
        px(style.borderLeftWidth, style.paddingLeft), px(style.borderTopWidth, style.paddingTop),
        px(style.borderRightWidth, style.paddingRight), px(style.borderBottomWidth, style.paddingBottom),
      ];
    }

    const box = el === this.frame ? rect : el.getBoundingClientRect();
    // Viewport px into frame px, and the label element's own layout px into viewport px
    const kx = rect.width > 0 ? width / rect.width : 1;
    const ky = rect.height > 0 ? height / rect.height : 1;
    const ex = el.offsetWidth > 0 ? box.width / el.offsetWidth : 1;
    const ey = el.offsetHeight > 0 ? box.height / el.offsetHeight : 1;
    const [l, t, r, b] = this.insets;
    const x0 = (box.left - rect.left + l * ex) * kx;
    const y0 = (box.top - rect.top + t * ey) * ky;
    const x1 = (box.right - rect.left - r * ex) * kx;
    const y1 = (box.bottom - rect.top - b * ey) * ky;
    const last = this.labelBox;

    if (last && Math.abs(last[0] - x0) <= WRITE_THRESHOLD && Math.abs(last[1] - y0) <= WRITE_THRESHOLD && Math.abs(last[2] - x1) <= WRITE_THRESHOLD && Math.abs(last[3] - y1) <= WRITE_THRESHOLD) return false;

    this.labelBox = Number.isFinite(x0 + y0 + x1 + y1) ? [x0, y0, Math.max(x0, x1), Math.max(y0, y1)] : null;
    this.relabel();
    this.onLabel?.();
    return true;
  }

  // The frame box in body px, bounding its corners through the inverse placement
  private relabel (): void {
    const box = this.labelBox;

    if (!box) {
      this.label = null;
      return;
    }

    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    const label = (this.label ??= [0, 0, 0, 0]);

    label[0] = label[1] = Infinity;
    label[2] = label[3] = -Infinity;

    for (let c = 0; c < 4; c++) {
      const dx = (c & 1 ? box[2] : box[0]) - this.cx;
      const dy = (c & 2 ? box[3] : box[1]) - this.cy;
      const x = (dx * cos + dy * sin) / (this.scaleX || 1);
      const y = (dy * cos - dx * sin) / (this.scaleY || 1);

      label[0] = Math.min(label[0], x);
      label[1] = Math.min(label[1], y);
      label[2] = Math.max(label[2], x);
      label[3] = Math.max(label[3], y);
    }
  }

  private place (cx: number, cy: number, rotation: number, scaleX: number, scaleY: number, halfW: number, halfH: number, radius: number, smoothing: number): void {
    this.cx = cx;
    this.cy = cy;
    this.rotation = rotation;
    this.scaleX = scaleX;
    this.scaleY = scaleY;
    this.halfW = halfW;
    this.halfH = halfH;
    this.radius = Math.max(0, Math.min(radius, halfW, halfH));
    this.smoothing = smoothing;
    this.rest.set(halfW, halfH, this.radius, smoothing);
    this.perimeter = this.rest.perimeter;
    this.relabel();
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
