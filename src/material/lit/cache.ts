import type { Bounds, Caustic, RGB, Shading } from '../index.js';

import { armSweep, liveLayers } from './scratch.js';

// CSS px the cached sheen slides at full tilt
export const SHEEN_SHIFT = 3;

export interface Shaded {
  shading: Shading;
  ambient: RGB;
  caustics: Caustic[];
}

// Per body: steady-light shading, kept while light, color, and material hold and the size stays within the stretch bounds
export interface ShadeEntry extends Shaded {
  key: string;
  canvas: HTMLCanvasElement;
  bounds: Bounds;
  live: HTMLCanvasElement | null;
  liveOk: boolean;
  liveKey: string;
  // Device px the live layer was last rendered at: the draw's source rectangle
  liveW: number;
  liveH: number;
  liveTouched: number;
  // Layout size at shading, the latest size seen, and when that last changed
  shadedW: number;
  shadedH: number;
  seenW: number;
  seenH: number;
  changedAt: number;
}

// Device px: a live layer past either bound falls back to the scratch path
export const LIVE_SIDE = 8192;
export const LIVE_PIXELS = 16_777_216;

export const shadeCaches = new WeakMap<object, ShadeEntry>();

// How far a body may stretch from its cached size before the shading is redrawn, at rest and mid-run
export const SHADE_STRETCH = 0.15;
export const RUN_STRETCH = 0.35;
// ms a size must hold before a stretched cache re-shades, and the stretch under which a draw counts as cache-sized
export const SHADE_SETTLE = 120;
export const SHARP_STRETCH = 0.02;

// Per glass body: rim and specular gradients in the body's local CSS px, reused under the same stretch and settle rule as a ShadeEntry
export interface GlassShade {
  bounds: Bounds;
  lights: readonly object[] | null;
  glass: object;
  turn: number;
  spot: number;
  reach: number;
  rim: CanvasGradient | string | null;
  rimWidth: number;
  spec: CanvasGradient | null;
  specX: number;
  specY: number;
  specR: number;
  // What the flash gate samples: the rim gradient runs along (dirX, dirY) over ±reachLen from (cx, cy)
  rimPeak: number;
  rimRgb: RGB;
  dirX: number;
  dirY: number;
  reachLen: number;
  cx: number;
  cy: number;
  specPeak: number;
  specRgb: RGB;
  shadedW: number;
  shadedH: number;
  seenW: number;
  seenH: number;
  changedAt: number;
  // When the layout first left the shaded size; Infinity while it holds that size
  pendingAt: number;
  // The whole surface drawn once at device px, valid while every number in layerKey and the fill and span hold
  layer: HTMLCanvasElement | null;
  layerKey: Float64Array;
  layerFill: string;
  layerSpan: string;
  layerX: number;
  layerY: number;
  // The last outline painted; an unmoved one draws from the layer
  lastX: Float64Array;
  lastY: Float64Array;
  lastLength: number;
}

export const glassShades = new WeakMap<object, GlassShade>();

export type Reuse = 'miss' | 'hit' | 'pending';

// ms
export const GLASS_PENDING_MAX = 500;

/* 'pending' keeps the entry, but the caller stays awake until the size holds and it re-shades */
export function reuseShade (entry: GlassShade | undefined, same: boolean, w: number, h: number, layoutW: number, layoutH: number, now: number): Reuse {
  if (!entry) return 'miss';

  if (layoutW !== entry.seenW || layoutH !== entry.seenH) {
    entry.changedAt = now;
    entry.seenW = layoutW;
    entry.seenH = layoutH;
  }

  const stretch = Math.max(Math.abs(w / entry.bounds.w - 1), Math.abs(h / entry.bounds.h - 1));
  const running = now - entry.changedAt < SHADE_SETTLE;
  const pending = layoutW !== entry.shadedW || layoutH !== entry.shadedH;

  // A flip back through the shaded size keeps the deadline; only settling there clears it
  if (pending && entry.pendingAt === Infinity) entry.pendingAt = now;
  else if (!pending && !running) entry.pendingAt = Infinity;

  const overdue = pending && now - entry.pendingAt > GLASS_PENDING_MAX;

  if (!same || overdue || !(stretch < (running ? RUN_STRETCH : SHADE_STRETCH)) || (!running && pending)) return 'miss';

  return pending ? 'pending' : 'hit';
}

// Sized liveW × liveH device px and redrawn only when tail or the size changes; null when it can't be made
export function liveLayer (doc: Document, entry: ShadeEntry, liveW: number, liveH: number, exact: boolean, settled: boolean, now: number, draw: (lc: CanvasRenderingContext2D) => void, tail: string, shiftX = 0, shiftY = 0): HTMLCanvasElement | null {
  const live = (entry.live ??= doc.createElement('canvas'));
  const lc   = live.getContext('2d');
  const key  = `${entry.key}#${tail}#${liveW}x${liveH}`;

  if (!lc) {
    return null;
  }

  entry.liveTouched = now;
  liveLayers.add(entry);
  armSweep();

  // Settled, a layer with mid-run headroom falls through to be resized and redrawn
  if (entry.liveKey === key && (!settled || (live.width === liveW && live.height === liveH))) {
    return live;
  }

  // Mid-run it grows in steps so a run rarely reallocates; settled, it's exact, since WebKit draws an oversized layer slower
  const step   = (need: number): number => Math.min(LIVE_SIDE, Math.ceil(need * 1.25 / 64) * 64);
  const grow   = (have: number, need: number): number => (have >= need ? have : exact ? need : step(need));
  const shrink = settled || live.width * live.height > 2 * step(liveW) * step(liveH);
  let   allocW = shrink ? liveW : grow(live.width, liveW);
  let   allocH = shrink ? liveH : grow(live.height, liveH);

  if (allocW * allocH > LIVE_PIXELS) {
    allocW = liveW;
    allocH = liveH;
  }

  if (live.width !== allocW)  live.width  = allocW;
  if (live.height !== allocH) live.height = allocH;

  lc.setTransform(1, 0, 0, 1, 0, 0);
  lc.globalCompositeOperation = 'source-over';
  lc.globalAlpha = 1;

  // paintLit caches only a fully opaque surface, so each copy replaces the last without a clear. The fixed layer
  // is smooth shading, so unfiltered stays within half a cached pixel; Firefox filters a sheen's fractional shift per pixel
  lc.imageSmoothingEnabled = false;

  if (exact) {
    lc.drawImage(entry.canvas, shiftX, shiftY);
  } else {
    lc.drawImage(entry.canvas, shiftX, shiftY, liveW, liveH);
  }

  lc.imageSmoothingEnabled = true;

  draw(lc);
  entry.liveKey = key;
  entry.liveW   = liveW;
  entry.liveH   = liveH;

  return live;
}
