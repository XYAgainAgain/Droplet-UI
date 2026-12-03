// The continuous corner of Liquid Glass Studio (MIT, Charles Yin): src/utils/smoothShapeUtils.ts and src/shaders-wgsl/lib/sdf.wgsl
// Mirrored by cornerAt() in material/glass/shader/glsl.ts and wgsl.ts

/** The Studio's `shapeSmoothing` default, 100 %: each transition turns π/4. */
export const SMOOTHING = 1;

const QUARTER = Math.PI / 2;

// Gauss–Legendre on [−1, 1]; the shaders integrate with the same nodes
const NODES = [-0.906179845938664, -0.538469310105683, 0, 0.538469310105683, 0.906179845938664];
const WEIGHTS = [0.236926885056189, 0.478628670499366, 0.568888888888889, 0.478628670499366, 0.236926885056189];

/* A transition cubic in unit-radius coordinates, P0 (0, 0) to P3 (3b + c, d): [b, c, d, its extent past the arc's tangent point]. Curvature runs 0 → 1 */
export function transition (angle: number, out: number[] = [0, 0, 0, 0]): number[] {
  if (!(angle >= 0.0001)) {
    out[0] = out[1] = out[2] = out[3] = 0;
    return out;
  }

  const sine = Math.sin(angle);
  const d = 2 * Math.sin(angle / 2) ** 2;
  const c = d / Math.tan(angle);
  const b = (3 * d * d) / (2 * sine ** 3);

  out[0] = b;
  out[1] = c;
  out[2] = d;
  out[3] = 3 * b + c - sine;
  return out;
}

/* The turn of one axis's transitions, radians: `smoothing` × π/4, or less where the side is too short to hold the extent */
export function transitionAngle (smoothing: number, available: number): number {
  let high = Math.max(0, Math.min(1, smoothing)) * (Math.PI / 4);
  const k = [0, 0, 0, 0];

  if (!(high >= 0.0001) || transition(high, k)[3]! <= available) return high >= 0.0001 ? high : 0;

  let low = 0;

  for (let i = 0; i < 32; i++) {
    const mid = (low + high) / 2;

    if (transition(mid, k)[3]! > available) high = mid;
    else low = mid;
  }

  // transition() is flat below 0.0001, so the arc takes the whole turn there
  return low >= 0.0001 ? low : 0;
}

function speed (k: readonly number[], t: number): number {
  return Math.hypot(6 * k[0]! * (1 - t) + 3 * k[1]! * t * t, 3 * k[2]! * t * t);
}

/* Unit-radius arc length of the cubic from 0 to `t` */
export function transitionLength (k: readonly number[], t: number): number {
  let sum = 0;

  for (let i = 0; i < 5; i++) sum += WEIGHTS[i]! * speed(k, 0.5 * t * (NODES[i]! + 1));

  return 0.5 * t * sum;
}

// The cubic's parameter at unit arc length `s`
function transitionAt (k: readonly number[], total: number, s: number): number {
  let t = total > 0 ? Math.min(1, Math.max(0, s / total)) : 0;

  for (let i = 0; i < 8; i++) {
    const step = (transitionLength(k, t) - s) / Math.max(speed(k, t), 1e-9);

    t = Math.min(1, Math.max(0, t - step));
    if (Math.abs(step) < 1e-10) break;
  }

  return t;
}

export interface RestPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** The nearest point of a quarter's corner: `dist` signed CSS px (negative inside), `s` its arc length from the top end, clamped to the corner. */
export interface CornerHit {
  dist: number;
  s: number;
}

/** A rounded rect at rest whose corners are continuous: straight sides, a transition, an arc, a transition. With no smoothing the corners are circular arcs. */
export class RestShape {

  halfW = 0;
  halfH = 0;
  r = 0;
  // Turns of the top and bottom sides' transitions, then the left and right sides'
  top = 0;
  side = 0;
  kTop = [0, 0, 0, 0];
  kSide = [0, 0, 0, 0];
  // Half lengths of the straight sides
  ax = 0;
  ay = 0;
  // Unit-radius lengths of the two transitions and the arc's turn
  lTop = 0;
  lSide = 0;
  span = QUARTER;
  /** CSS px along one corner. */
  corner = 0;
  perimeter = 0;
  private smoothing = -1;

  /* False when nothing changed */
  set (halfW: number, halfH: number, radius: number, smoothing: number): boolean {
    const r = Math.max(0, Math.min(radius, halfW, halfH)) || 0;

    if (halfW === this.halfW && halfH === this.halfH && r === this.r && smoothing === this.smoothing) return false;

    this.halfW = halfW;
    this.halfH = halfH;
    this.r = r;
    this.smoothing = smoothing;
    this.top = r > 0 ? transitionAngle(smoothing, Math.max(0, halfW / r - 1)) : 0;
    this.side = r > 0 ? transitionAngle(smoothing, Math.max(0, halfH / r - 1)) : 0;
    transition(this.top, this.kTop);
    transition(this.side, this.kSide);
    this.ax = Math.max(0, halfW - r * (1 + this.kTop[3]!));
    this.ay = Math.max(0, halfH - r * (1 + this.kSide[3]!));
    this.lTop = transitionLength(this.kTop, 1);
    this.lSide = transitionLength(this.kSide, 1);
    this.span = Math.max(0, QUARTER - this.top - this.side);
    this.corner = r * (this.lTop + this.span + this.lSide);
    this.perimeter = 4 * (this.ax + this.ay) + 4 * this.corner;
    return true;
  }

  /* The point at `fraction` of the perimeter, clockwise from the top side's left end, y down */
  at (fraction: number, out: RestPoint): RestPoint {
    let u = (fraction - Math.floor(fraction)) * this.perimeter;

    // Top, right, bottom, left: each side is its straight part, then the corner that follows it
    for (let side = 0; side < 4; side++) {
      const edge = 2 * (side % 2 === 0 ? this.ax : this.ay);
      const nx = side === 1 ? 1 : side === 3 ? -1 : 0;
      const ny = side === 0 ? -1 : side === 2 ? 1 : 0;

      if (u <= edge) {
        out.nx = nx;
        out.ny = ny;
        out.x = nx * this.halfW - ny * (u - edge / 2);
        out.y = ny * this.halfH + nx * (u - edge / 2);
        return out;
      }

      u -= edge;

      if (u <= this.corner || side === 3) {
        const s = Math.min(u, this.corner);
        const sx = side < 2 ? 1 : -1;
        const sy = side === 0 || side === 3 ? -1 : 1;

        // The quarter runs from its top end, so the corners after the right and left sides walk it backward
        this.quarter(side % 2 === 0 ? s : this.corner - s, out);
        out.x *= sx;
        out.y *= sy;
        out.nx *= sx;
        out.ny *= sy;
        return out;
      }

      u -= this.corner;
    }

    return out;
  }

  /* The top right corner at arc length `s` from its top end, in |x|, |y| with y up */
  quarter (s: number, out: RestPoint): RestPoint {
    const r = this.r;
    const sTop = r * this.lTop;
    const sArc = sTop + r * this.span;

    if (r > 0 && s < sTop) {
      const k = this.kTop;
      const t = transitionAt(k, this.lTop, s / r);
      const tx = 6 * k[0]! * (1 - t) + 3 * k[1]! * t * t;
      const ty = -3 * k[2]! * t * t;
      const length = Math.hypot(tx, ty) || 1;

      out.x = this.ax + r * (k[0]! * (6 * t - 3 * t * t) + k[1]! * t ** 3);
      out.y = this.halfH - r * k[2]! * t ** 3;
      out.nx = -ty / length;
      out.ny = tx / length;
      return out;
    }

    if (r > 0 && s > sArc && this.lSide > 0) {
      const k = this.kSide;
      const t = transitionAt(k, this.lSide, (this.corner - s) / r);
      const tx = -3 * k[2]! * t * t;
      const ty = 6 * k[0]! * (1 - t) + 3 * k[1]! * t * t;
      const length = Math.hypot(tx, ty) || 1;

      out.x = this.halfW - r * k[2]! * t ** 3;
      out.y = this.ay + r * (k[0]! * (6 * t - 3 * t * t) + k[1]! * t ** 3);
      out.nx = ty / length;
      out.ny = -tx / length;
      return out;
    }

    const angle = QUARTER - this.top - (r > 0 ? Math.min(Math.max(s - sTop, 0), r * this.span) / r : 0);

    out.nx = Math.cos(angle);
    out.ny = Math.sin(angle);
    out.x = this.halfW - r + r * out.nx;
    out.y = this.halfH - r + r * out.ny;
    return out;
  }

  /* The corner's nearest point to (x, y) in |x|, |y| with y up */
  nearest (x: number, y: number, out: CornerHit): CornerHit {
    const r = this.r;

    if (!(r > 0)) {
      const dx = x - this.halfW;
      const dy = y - this.halfH;

      out.dist = Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
      out.s = 0;
      return out;
    }

    const px = x / r;
    const py = y / r;
    const hx = this.halfW / r;
    const hy = this.halfH / r;
    const sx = this.ax / r;
    const sy = this.ay / r;
    let best: number;
    let sign: number;
    let s: number;

    const topX = px - Math.min(Math.max(px, 0), sx);
    const topY = py - hy;

    best = topX * topX + topY * topY;
    sign = topY;
    s = 0;

    const sideX = px - hx;
    const sideY = py - Math.min(Math.max(py, 0), sy);
    const sideD = sideX * sideX + sideY * sideY;

    if (sideD < best) {
      best = sideD;
      sign = sideX;
      s = this.corner;
    }

    const rx = px - (hx - 1);
    const ry = py - (hy - 1);
    const to = QUARTER - this.top;
    const radial = Math.hypot(rx, ry);
    let cx = radial > 1e-12 ? rx / radial : Math.cos(this.side);
    let cy = radial > 1e-12 ? ry / radial : Math.sin(this.side);

    // Past either end of its turn, the arc's nearest point is that end
    if (Math.cos(this.side) * ry - Math.sin(this.side) * rx < 0) {
      cx = Math.cos(this.side);
      cy = Math.sin(this.side);
    } else if (rx * Math.sin(to) - ry * Math.cos(to) < 0) {
      cx = Math.cos(to);
      cy = Math.sin(to);
    }

    const ox = rx - cx;
    const oy = ry - cy;
    const arcD = ox * ox + oy * oy;

    if (arcD < best) {
      best = arcD;
      sign = ox * cx + oy * cy;
      s = r * (this.lTop + Math.min(Math.max(to - Math.atan2(cy, cx), 0), this.span));
    }

    if (this.kTop[2]! > 0 && boxGap(px - sx, hy - py, this.kTop) < best) {
      const hit = transitionNearest(px - sx, hy - py, this.kTop);

      if (hit[0]! < best) {
        best = hit[0]!;
        sign = hit[1]!;
        s = r * transitionLength(this.kTop, hit[2]!);
      }
    }

    if (this.kSide[2]! > 0 && boxGap(py - sy, hx - px, this.kSide) < best) {
      const hit = transitionNearest(py - sy, hx - px, this.kSide);

      if (hit[0]! < best) {
        best = hit[0]!;
        sign = hit[1]!;
        s = this.corner - r * transitionLength(this.kSide, hit[2]!);
      }
    }

    out.dist = Math.sqrt(Math.max(best, 0)) * (sign < 0 ? -1 : 1) * r;
    out.s = s;
    return out;
  }

  /* Signed distance to the whole outline at body point (x, y), y down; negative inside */
  sdf (x: number, y: number): number {
    return this.nearest(Math.abs(x), Math.abs(y), hit).dist;
  }

}

const hit: CornerHit = { dist: 0, s: 0 };
const found = [0, 0, 0];

function position (t: number, k: readonly number[], out: number[]): number[] {
  out[0] = k[0]! * (6 * t - 3 * t * t) + k[1]! * t * t * t;
  out[1] = k[2]! * t * t * t;
  return out;
}

const a = [0, 0];
const b = [0, 0];

// Squared distance from (px, py) to the cubic's bounding box, which the cubic can't beat
function boxGap (px: number, py: number, k: readonly number[]): number {
  const x = Math.max(-px, px - 3 * k[0]! - k[1]!, 0);
  const y = Math.max(-py, py - k[2]!, 0);

  return x * x + y * y;
}

/* [squared distance, outward signed projection, t] from the cubic to (px, py) in its local frame: along the side, then inward */
export function transitionNearest (px: number, py: number, k: readonly number[]): number[] {
  const ex = 3 * k[0]! + k[1]!;
  const ey = k[2]!;
  let low = 0;
  let high = 1;
  let t = 0;
  let best = Infinity;
  let px0 = 0;
  let py0 = 0;

  // A coarse search first, since one derivative can miss the nearest stationary point inside the evolute
  for (let i = 0; i < 8; i++) {
    const start = i / 8;
    const next = position(start + 0.125, k, a);
    const edgeX = next[0]! - px0;
    const edgeY = next[1]! - py0;
    const along = Math.min(Math.max(((px - px0) * edgeX + (py - py0) * edgeY) / Math.max(edgeX * edgeX + edgeY * edgeY, 1e-12), 0), 1);
    const dx = px - (px0 + edgeX * along);
    const dy = py - (py0 + edgeY * along);
    const distance = dx * dx + dy * dy;

    if (distance < best) {
      best = distance;
      t = start + along / 8;
      low = Math.max(0, start - 0.125);
      high = Math.min(1, start + 0.25);
    }

    px0 = next[0]!;
    py0 = next[1]!;
  }

  for (let i = 0; i < 10; i++) {
    position(t, k, a);
    const ox = a[0]! - px;
    const oy = a[1]! - py;
    const tx = 6 * k[0]! * (1 - t) + 3 * k[1]! * t * t;
    const ty = 3 * k[2]! * t * t;
    const f = ox * tx + oy * ty;

    if (f > 0) high = t;
    else low = t;

    const derivative = tx * tx + ty * ty + ox * (-6 * k[0]! + 6 * k[1]! * t) + oy * (6 * k[2]! * t);
    let next = t - f / Math.max(derivative, 1e-8);

    if (Math.abs(next - t) < 5e-7) break;
    if (next <= low || next >= high || derivative <= 0) next = 0.5 * (low + high);
    t = next;
  }

  position(t, k, b);

  const ox = px - b[0]!;
  const oy = py - b[1]!;
  const tx = 6 * k[0]! * (1 - t) + 3 * k[1]! * t * t;
  const ty = 3 * k[2]! * t * t;

  found[0] = ox * ox + oy * oy;
  found[1] = ox * ty - oy * tx;
  found[2] = t;

  if (px * px + py * py < found[0]!) {
    found[0] = px * px + py * py;
    found[1] = -py;
    found[2] = 0;
  }

  const endX = px - ex;
  const endY = py - ey;

  if (endX * endX + endY * endY < found[0]!) {
    found[0] = endX * endX + endY * endY;
    found[1] = endX * k[2]! - endY * k[1]!;
    found[2] = 1;
  }

  return found;
}
