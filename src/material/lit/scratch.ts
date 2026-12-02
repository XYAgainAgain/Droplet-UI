import type { ShadeEntry } from './cache.js';
import { AREA_PAD } from '../common.js';
import type { Bounds } from '../index.js';

// Pooled, never per paint: slot 0 isolates a lit surface, slot 1 renders a zone pass or alpha map
const scratches: (HTMLCanvasElement | null)[] = [null, null];

// ms an oversized scratch outlives its last large paint, so mixed sizes don't reallocate each frame
const SCRATCH_HOLD = 2000;
const scratchUsed = [0, 0];
const scratchTouched = [0, 0];

let scratchSweep = 0;

function sweepScratches (): void {
  scratchSweep = 0;

  const now = performance.now();

  scratches.forEach((canvas, slot) => {
    if (canvas && canvas.width > 0 && now - scratchTouched[slot]! >= SCRATCH_HOLD) {
      canvas.width  = 0;
      canvas.height = 0;
    }
  });

  for (const entry of liveLayers) {
    if (now - entry.liveTouched < SCRATCH_HOLD || !entry.live) continue;

    entry.live.width  = 0;
    entry.live.height = 0;
    entry.liveKey = '';
    liveLayers.delete(entry);
  }

  if (liveLayers.size || scratches.some((canvas) => canvas && canvas.width > 0)) {
    scratchSweep = setTimeout(sweepScratches, SCRATCH_HOLD) as unknown as number;
  }
}

// The scratch's origin is area's corner, so (0, 0, area.w, area.h) is all that's cleared and read back
export function scratchFor (slot: 0 | 1, area: Area, device: DOMMatrix): CanvasRenderingContext2D | null {
  const canvas = (scratches[slot] ??= document.createElement('canvas'));
  const now    = performance.now();
  const fits   = canvas.width >= area.w && canvas.height >= area.h;
  const roomy  = canvas.width * canvas.height > 4 * area.w * area.h;

  if (!roomy) scratchUsed[slot] = now;

  scratchTouched[slot] = now;
  armSweep();

  const stale  = fits && roomy && now - scratchUsed[slot]! > SCRATCH_HOLD;
  const w      = stale ? area.w : Math.max(canvas.width, area.w);
  const h      = stale ? area.h : Math.max(canvas.height, area.h);

  if (canvas.width !== w)  canvas.width  = w;
  if (canvas.height !== h) canvas.height = h;

  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, area.w, area.h);
    ctx.setTransform(device.a, device.b, device.c, device.d, device.e - area.x, device.f - area.y);
  }

  return ctx;
}

// Released by the scratch sweep after SCRATCH_HOLD untouched
export const liveLayers = new Set<ShadeEntry>();

export function armSweep (): void {
  scratchSweep ||= setTimeout(sweepScratches, SCRATCH_HOLD) as unknown as number;
}

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Device px a surface's lit paint can touch, clamped to the canvas
export function deviceArea (m: DOMMatrix, b: Bounds, width: number, height: number): Area {
  const corners = [
    [b.x - AREA_PAD, b.y - AREA_PAD], [b.x + b.w + AREA_PAD, b.y - AREA_PAD],
    [b.x - AREA_PAD, b.y + b.h + AREA_PAD], [b.x + b.w + AREA_PAD, b.y + b.h + AREA_PAD],
  ] as const;

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const [x, y] of corners) {
    const px = m.a * x + m.c * y + m.e;
    const py = m.b * x + m.d * y + m.f;

    x0 = Math.min(x0, px);
    y0 = Math.min(y0, py);
    x1 = Math.max(x1, px);
    y1 = Math.max(y1, py);
  }

  const x = Math.max(0, Math.floor(x0));
  const y = Math.max(0, Math.floor(y0));

  return { x, y, w: Math.min(width, Math.ceil(x1)) - x, h: Math.min(height, Math.ceil(y1)) - y };
}

// Eight 2 device px offsets turn a capsule's antialiased edge pixels opaque; [0, 0] goes last so inner colors stay exact
export const DILATE = [
  [2, 0], [1.414, 1.414], [0, 2], [-1.414, 1.414], [-2, 0], [-1.414, -1.414], [0, -2], [1.414, -1.414], [0, 0],
] as const;

// Self-overdraw keeps the color and roughly doubles a small alpha, so eleven rounds take 1/255 to opaque
export function thicken (target: CanvasRenderingContext2D, area: Area): void {
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalAlpha = 1;
  target.globalCompositeOperation = 'source-over';

  for (let i = 0; i < 11; i++) target.drawImage(target.canvas, 0, 0, area.w, area.h, 0, 0, area.w, area.h);

  target.restore();
}
