import type { Quality } from '../../resolve/index.js';
import type { Outline } from './outline.js';
import { DARK_FLOOR, LIGHT_CEILING } from './fill.js';
import { lightLevel } from './paint.js';
import { backdropBehind } from './registry.js';
import type { BackdropClip, BackdropFrame } from './registry.js';
import { CORNER_SLOT, FILL_SLOT, JOIN, LABEL_SLOT, LENS_VEC4S, LIGHT_SLOT, LIMIT_SLOT, MATE_CAP, MATE_SLOT, NO_INK, TEXT_HELP } from './shader/glsl.js';

/** Floats per packed lens: the `uLens` block, then the draw box in CSS uv. */
export const LENS_STRIDE = LENS_VEC4S * 4 + 4;

/** Golden-angle blur taps per quality; `low` drops blur and dispersion, and a record with no blur takes none. */
export const LENS_TAPS: Readonly<Record<Quality, number>> = Object.freeze({ low: 0, medium: 8, high: 12 });

const DEGREE = Math.PI / 180;
// CSS px the draw box reaches past the outline's bounds, for the antialiased edge
const PAD = 2;
// CSS px a clip side must sit inside the bounds to count as a cut
const CUT = 0.5;

// A mate counts while the bounding boxes' gap is under the join radius; its pull is 0 there, and a neck forms only under half
const REACH = JOIN;
// CSS px the folded field can sink below the nearest member's, by mate count: the most each owner's draw box grows
const NECK = [0];

for (let m = 1; m <= MATE_CAP; m++) NECK.push(NECK[m - 1]! + (JOIN - NECK[m - 1]!) ** 2 / (4 * JOIN));

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const FAR: readonly number[] = [1e6, 1e6, 1e6, 1e6];

const darkest: [number, number, number] = [0, 0, 0];
const brightest: [number, number, number] = [1, 1, 1];

/** One frame's lenses as uniform blocks, plus the displacement rows they read; grown by doubling and never shrunk. A lens in a group carries up to `MATE_CAP` mates: the nearest packed members of its group at its depth whose bounding boxes lie within `JOIN` CSS px of its own. */
export class LensPack {

  data = new Float32Array(LENS_STRIDE * 4);
  outlines: Array<Outline | null> = [null, null, null, null];
  depths = new Int32Array(4);
  // 1 where the packed lens is pinned (BackdropLens.pinned)
  pinned = new Uint8Array(4);
  count = 0;
  // Per packed lens: its group, whether it bridges, its bounds in canvas uv, and its clip in canvas uv (NaN without one)
  private groups = new Float64Array(4);
  private bridges = new Uint8Array(4);
  private bridged = false;
  // Per packed lens: its chosen mates, MATE_CAP slots each
  private chosen = new Int32Array(4 * MATE_CAP);
  private counts = new Int32Array(4);
  private bounds = new Float64Array(16);
  private clips = new Float64Array(16);
  private near = new Int32Array(MATE_CAP);
  private gaps = new Float64Array(MATE_CAP);

  /* False when the canvas rect is unknown. Skips a lens with no look, a disconnected owner, an unmeasured or degenerate outline, a table wider than `limit`, or nothing left inside its clip; keeps at most `limit` lenses */
  pack (frame: BackdropFrame, limit = Infinity): boolean {
    this.count = 0;

    const view = frame.rect;
    const valid = !!view && view.width > 0 && view.height > 0;

    for (const lens of valid ? frame.lenses : []) {
      const outline = lens.outline;

      if (this.count >= limit) break;
      if (!outline.look || !outline.owner.isConnected || !outline.rect || outline.frameW <= 0 || outline.frameH <= 0 || outline.count + outline.textTexels > limit) continue;

      this.grow(this.count + 1);

      if (this.write(this.count, outline, lens.flatten, lens.quality, lens.clip ?? null, lens.opacity ?? 1, view!)) {
        this.outlines[this.count] = outline;
        this.depths[this.count] = outline.depth;
        this.groups[this.count] = lens.group ?? 0;
        this.bridges[this.count] = lens.bridge ? 1 : 0;
        this.pinned[this.count] = lens.pinned ? 1 : 0;
        this.count += 1;
      }
    }

    for (let i = this.count; i < this.outlines.length && this.outlines[i]; i++) this.outlines[i] = null;
    this.bridged = false;
    for (let i = 0; i < this.count; i++) this.bridged ||= this.bridges[i] === 1;
    for (let i = 0; i < this.count; i++) this.choose(i, view!);
    for (let i = 0; i < this.count; i++) this.mutual(i);
    for (let i = 0; i < this.count; i++) this.mate(i, view!);

    return valid;
  }

  /* Widest displacement table among the packed lenses, in samples */
  tableWidth (): number {
    let width = 0;

    for (let i = 0; i < this.count; i++) width = Math.max(width, this.outlines[i]!.count + this.outlines[i]!.textTexels);

    return width;
  }

  private grow (n: number): void {
    if (n <= this.depths.length) {
      return;
    }

    let size = this.depths.length;

    while (size < n) size *= 2;

    const data = new Float32Array(LENS_STRIDE * size);
    const depths = new Int32Array(size);
    const groups = new Float64Array(size);
    const bridges = new Uint8Array(size);
    const pinned = new Uint8Array(size);
    const chosen = new Int32Array(size * MATE_CAP);
    const counts = new Int32Array(size);
    const bounds = new Float64Array(4 * size);
    const clips = new Float64Array(4 * size);

    data.set(this.data);
    depths.set(this.depths);
    groups.set(this.groups);
    bridges.set(this.bridges);
    pinned.set(this.pinned);
    chosen.set(this.chosen);
    counts.set(this.counts);
    bounds.set(this.bounds);
    clips.set(this.clips);
    this.data = data;
    this.depths = depths;
    this.groups = groups;
    this.bridges = bridges;
    this.pinned = pinned;
    this.chosen = chosen;
    this.counts = counts;
    this.bounds = bounds;
    this.clips = clips;

    while (this.outlines.length < size) this.outlines.push(null);
  }

  private write (index: number, o: Outline, flatten: number, quality: Quality, clip: BackdropClip | null, opacity: number, view: DOMRectReadOnly): boolean {
    const box = o.rect!;
    const look = o.look!;
    const glass = look.glass;
    const kx = box.width / o.frameW;
    const ky = box.height / o.frameH;
    const cos = Math.cos(o.rotation);
    const sin = Math.sin(o.rotation);
    // Body px → CSS uv of the canvas
    const a00 = (kx / view.width) * cos * o.scaleX;
    const a01 = -(kx / view.width) * sin * o.scaleY;
    const a10 = (ky / view.height) * sin * o.scaleX;
    const a11 = (ky / view.height) * cos * o.scaleY;
    const det = a00 * a11 - a01 * a10;

    if (!(Math.abs(det) > 1e-12) || o.halfW <= 0 || o.halfH <= 0) {
      return false;
    }

    const tx = (box.left + o.cx * kx - view.left) / view.width;
    const ty = (box.top + o.cy * ky - view.top) / view.height;
    // Half sizes in viewport CSS px, and the body's mean scale into them
    const hw = o.halfW * Math.abs(o.scaleX) * Math.hypot(kx * cos, ky * sin);
    const hh = o.halfH * Math.abs(o.scaleY) * Math.hypot(kx * sin, ky * cos);
    const scale = Math.sqrt((hw * hh) / (o.halfW * o.halfH));
    // The flat top's bezel is clamped to half the short side, as paint.ts clamps it; the band's thickness is not
    const bezel = clamp(glass.bezel, 0, Math.min(o.halfW, o.halfH)) || 0;
    const thickness = Math.max(0, glass.bezel * scale) || 0;
    const taps = glass.blur > 0 ? LENS_TAPS[quality] ?? LENS_TAPS.medium : 0;
    const radius = o.rest.r;
    const perimeter = o.rest.perimeter;

    // The glare faces a declared key light, mapped from body to screen; otherwise the record's angle, clockwise from up
    const raking = Math.hypot(look.dirX, look.dirY);
    let dirX = Math.sin(glass.glareAngle * DEGREE);
    let dirY = -Math.cos(glass.glareAngle * DEGREE);

    if (look.declared && raking > 1e-6) {
      const ux = look.dirX / raking;
      const uy = look.dirY / raking;
      const sx = kx * (cos * o.scaleX * ux - sin * o.scaleY * uy);
      const sy = ky * (sin * o.scaleX * ux + cos * o.scaleY * uy);
      const length = Math.hypot(sx, sy);

      if (length > 1e-9) {
        dirX = sx / length;
        dirY = sy / length;
      }
    }

    // Corners of the bounds in uv, for the draw box
    let minU = Infinity;
    let minV = Infinity;
    let maxU = -Infinity;
    let maxV = -Infinity;

    for (let c = 0; c < 4; c++) {
      const px = c & 1 ? o.maxX : o.minX;
      const py = c & 2 ? o.maxY : o.minY;
      const u = tx + a00 * px + a01 * py;
      const v = ty + a10 * px + a11 * py;

      minU = Math.min(minU, u);
      minV = Math.min(minV, v);
      maxU = Math.max(maxU, u);
      maxV = Math.max(maxV, v);
    }

    const b = 4 * index;

    this.bounds[b] = minU;
    this.bounds[b + 1] = minV;
    this.bounds[b + 2] = maxU;
    this.bounds[b + 3] = maxV;
    this.clips[b] = NaN;

    if (clip) {
      const left = clip.x / view.width;
      const top = clip.y / view.height;
      const right = (clip.x + clip.width) / view.width;
      const bottom = (clip.y + clip.height) / view.height;

      if (!(right > left && bottom > top)) {
        return false;
      }

      this.clips[b] = left;
      this.clips[b + 1] = top;
      this.clips[b + 2] = right;
      this.clips[b + 3] = bottom;
    }

    if (!this.place(index, PAD, view)) {
      return false;
    }

    // The clamp needs a report; the ink's limit holds per pixel without one
    const protect = look.protect && backdropBehind(o, darkest, brightest);
    const d = this.data;
    const at = index * LENS_STRIDE;

    d[at] = a11 / det;
    d[at + 1] = -a01 / det;
    d[at + 2] = -a10 / det;
    d[at + 3] = a00 / det;
    d[at + 4] = tx;
    d[at + 5] = ty;
    d[at + 6] = view.width;
    d[at + 7] = view.height;
    d[at + 8] = o.halfW;
    d[at + 9] = o.halfH;
    d[at + 10] = radius;
    d[at + 11] = thickness;
    d[at + 12] = Math.max(0, glass.strength) || 0;
    d[at + 13] = Math.max(1, glass.ior) || 1;
    d[at + 14] = quality === 'low' ? 0 : Math.max(0, glass.dispersion) || 0;
    d[at + 15] = taps > 0 ? glass.blur : 0;
    d[at + 16] = look.tint[0];
    d[at + 17] = look.tint[1];
    d[at + 18] = look.tint[2];
    d[at + 19] = glass.tint;
    d[at + 20] = glass.body;
    d[at + 21] = glass.blurEdge;
    d[at + 22] = glass.fresnel;
    d[at + 23] = glass.glare;
    d[at + 24] = 0;
    // The flatten follows text shares, which the shaders zero with TEXT_HELP off; 0 also skips the mean pass
    d[at + 25] = TEXT_HELP && look.guard ? clamp(flatten, 0, 1) || 0 : 0;
    d[at + 26] = o.count;
    d[at + 27] = index;
    d[at + 28] = dirX;
    d[at + 29] = dirY;
    d[at + 30] = clamp(opacity, 0, 1) || 0;
    d[at + 31] = perimeter;
    d[at + 32] = Math.max(1, glass.fresnelRange) || 1;
    d[at + 33] = glass.fresnelHardness;
    d[at + 34] = Math.max(1, glass.glareRange) || 1;
    d[at + 35] = glass.glareHardness;
    d[at + 36] = glass.glareConvergence;
    d[at + 37] = glass.glareOpposite;
    d[at + 38] = 0;
    d[at + 39] = 0;
    d[at + 40] = taps;
    d[at + 41] = index;
    // The flat top, or the middle half where the bezel covers it
    d[at + 42] = Math.max(o.halfW - bezel, o.halfW * 0.5);
    d[at + 43] = Math.max(o.halfH - bezel, o.halfH * 0.5);
    d[at + 44] = a00;
    d[at + 45] = a01;
    d[at + 46] = a10;
    d[at + 47] = a11;
    d[at + 48] = darkest[0];
    d[at + 49] = darkest[1];
    d[at + 50] = darkest[2];
    d[at + 51] = protect ? 1 : 0;
    d[at + 52] = brightest[0];
    d[at + 53] = brightest[1];
    d[at + 54] = brightest[2];
    d[at + 55] = 0;
    d.fill(0, at + 4 * MATE_SLOT, at + 4 * LENS_VEC4S);
    d[at + 4 * LIMIT_SLOT] = !look.protect || !TEXT_HELP ? 0 : !look.ink ? NO_INK : look.ink === 'light' ? LIGHT_CEILING : -DARK_FLOOR;
    d[at + 4 * CORNER_SLOT] = o.rest.top;
    d[at + 4 * CORNER_SLOT + 1] = o.rest.side;
    d[at + 4 * CORNER_SLOT + 2] = o.rest.lTop;
    d[at + 4 * CORNER_SLOT + 3] = o.rest.lSide;

    // With no text, or none measured yet, a box far off, which no pixel is near
    const bounds = o.textBounds ?? FAR;

    for (let c = 0; c < 4; c++) d[at + 4 * LABEL_SLOT + c] = bounds[c]!;

    // Only while the host leaves them to the lens; until then the canvas paints the fill and its own highlights
    if (o.handed) {
      for (let c = 0; c < 4; c++) d[at + 4 * FILL_SLOT + c] = clamp(o.fill[c]!, 0, 1) || 0;

      d[at + 4 * LIGHT_SLOT] = (clamp(look.gain, 0, 1) || 0) * lightLevel(look.ambient, look.power);
    }

    return true;
  }

  /* Writes the draw box, `pad` CSS px past the bounds and inside the clip; false when nothing is left. It is not cut at the
     scene's edge, so a page layer's overscan rows draw the part past it; the rasterizer cuts it at each target's edge */
  private place (index: number, pad: number, view: DOMRectReadOnly): boolean {
    const b = 4 * index;
    const minU = this.bounds[b]!;
    const minV = this.bounds[b + 1]!;
    const maxU = this.bounds[b + 2]!;
    const maxV = this.bounds[b + 3]!;
    const padU = pad / view.width;
    const padV = pad / view.height;
    let u0 = Math.max(-1, minU - padU);
    let v0 = Math.max(-1, minV - padV);
    let u1 = Math.min(2, maxU + padU);
    let v1 = Math.min(2, maxV + padV);

    if (!Number.isNaN(this.clips[b]!)) {
      const nearU = CUT / view.width;
      const nearV = CUT / view.height;

      // A clip side on the bounds is no cut, so that side keeps its pad
      if (this.clips[b]! > minU + nearU) u0 = Math.max(u0, this.clips[b]!);
      if (this.clips[b + 1]! > minV + nearV) v0 = Math.max(v0, this.clips[b + 1]!);
      if (this.clips[b + 2]! < maxU - nearU) u1 = Math.min(u1, this.clips[b + 2]!);
      if (this.clips[b + 3]! < maxV - nearV) v1 = Math.min(v1, this.clips[b + 3]!);
    }

    if (!(u1 > u0 && v1 > v0)) {
      return false;
    }

    const at = index * LENS_STRIDE + 4 * LENS_VEC4S;

    this.data[at] = u0;
    this.data[at + 1] = v0;
    this.data[at + 2] = u1;
    this.data[at + 3] = v1;

    return true;
  }

  /* Picks the nearest members of the lens's group at its depth, nearest first and the lower index on a tie; a bridge pairs with every lens at its depth */
  private choose (index: number, view: DOMRectReadOnly): void {
    const group = this.groups[index]!;
    const bridge = this.bridges[index] === 1;
    let found = 0;

    if (group !== 0 || this.bridged) {
      const b = 4 * index;

      for (let j = 0; j < this.count; j++) {
        if (j === index || this.depths[j] !== this.depths[index]) continue;
        if (!(bridge || this.bridges[j] === 1 || (group !== 0 && this.groups[j] === group))) continue;

        const c = 4 * j;
        const gx = Math.max(0, this.bounds[c]! - this.bounds[b + 2]!, this.bounds[b]! - this.bounds[c + 2]!) * view.width;
        const gy = Math.max(0, this.bounds[c + 1]! - this.bounds[b + 3]!, this.bounds[b + 1]! - this.bounds[c + 3]!) * view.height;
        const gap = Math.hypot(gx, gy);

        if (!(gap < REACH)) continue;

        let k = Math.min(found, MATE_CAP - 1);

        if (found === MATE_CAP && !(gap < this.gaps[k]!)) continue;

        for (; k > 0 && gap < this.gaps[k - 1]!; k--) {
          this.near[k] = this.near[k - 1]!;
          this.gaps[k] = this.gaps[k - 1]!;
        }

        this.near[k] = j;
        this.gaps[k] = gap;
        found = Math.min(found + 1, MATE_CAP);
      }
    }

    this.counts[index] = found;
    for (let m = 0; m < found; m++) this.chosen[index * MATE_CAP + m] = this.near[m]!;
  }

  /* Keeps a mate only when it picked this lens too: a member gives up the pixels a mate's field wins, so that mate must evaluate it there */
  private mutual (index: number): void {
    let kept = 0;

    for (let m = 0; m < this.counts[index]!; m++) {
      const j = this.chosen[index * MATE_CAP + m]!;
      let back = false;

      for (let n = 0; n < this.counts[j]! && !back; n++) back = this.chosen[j * MATE_CAP + n] === index;
      if (back) this.chosen[index * MATE_CAP + kept++] = j;
    }

    this.counts[index] = kept;
  }

  /* Copies the chosen mates into the lens's mate slots and grows its draw box by the neck */
  private mate (index: number, view: DOMRectReadOnly): void {
    const bridge = this.bridges[index] === 1;
    const found = this.counts[index]!;

    this.outlines[index]!.mates = 0;

    for (let m = 0; m < found; m++) this.near[m] = this.chosen[index * MATE_CAP + m]!;

    if (found === 0) {
      return;
    }

    const d = this.data;
    const at = index * LENS_STRIDE + 4 * MATE_SLOT;

    // A negative count marks a bridge, which the shaders read as its sign
    d[at] = bridge ? -found : found;
    this.outlines[index]!.mates = found;

    for (let m = 0; m < found; m++) {
      const from = this.near[m]! * LENS_STRIDE;
      const to = at + 4 + 16 * m;

      d.copyWithin(to, from, from + 6);
      d[to + 6] = d[from + 8]!;
      d[to + 7] = d[from + 9]!;
      d[to + 8] = d[from + 10]!;
      d[to + 9] = d[from + 26]!;
      d[to + 10] = d[from + 27]!;
      d[to + 11] = d[from + 31]!;
      d.copyWithin(to + 12, from + 4 * FILL_SLOT, from + 4 * FILL_SLOT + 4);
      d[index * LENS_STRIDE + 4 * LIGHT_SLOT + 1 + m] = d[from + 4 * LIGHT_SLOT]!;
      d[index * LENS_STRIDE + 4 * LIMIT_SLOT + 1 + m] = d[from + 4 * LIMIT_SLOT]!;
      d.copyWithin(index * LENS_STRIDE + 4 * (CORNER_SLOT + 1 + m), from + 4 * CORNER_SLOT, from + 4 * CORNER_SLOT + 4);
      d.copyWithin(index * LENS_STRIDE + 4 * (LABEL_SLOT + 1 + m), from + 4 * LABEL_SLOT, from + 4 * LABEL_SLOT + 4);
      d[at + 1 + m] = d[from + 30]!;
    }

    this.place(index, PAD + NECK[found]!, view);
  }

}
