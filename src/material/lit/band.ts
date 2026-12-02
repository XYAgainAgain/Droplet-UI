import { DEFAULT_CONFIG } from '../../core/config.js';
import { RIM_WIDTH } from '../common.js';
import type { Bounds, MaterialRecord } from '../index.js';
import type { PointRing } from '../../element/painter.js';

export type BandHost = { readonly dpr: number; readonly resizeObserver: ResizeObserver | null; readonly material: string };

// CSS px past the outline's deepest point that the rim stroke, its antialiasing, and filtering can reach
export const BAND_MARGIN = 2 * RIM_WIDTH;

const BAND_PROBES = 5;
const BAND_COST = 1.5;
const BAND_MEAN = 20;
const BAND_RESIZE = 0.1;

interface BandProbe {
  width: number;
  height: number;
  dpr: number;
  connection: ResizeObserver | null;
  name: string;
  material: Readonly<MaterialRecord>;
  samples: number[];
  band?: boolean;
}

const stretchProbes = new WeakMap<HTMLCanvasElement | OffscreenCanvas, BandProbe>();

export function bandProbeFor (canvas: HTMLCanvasElement | OffscreenCanvas, el: BandHost, material: Readonly<MaterialRecord>): BandProbe {
  const { width, height } = canvas;
  const { dpr, resizeObserver: connection, material: name } = el;
  let probe = stretchProbes.get(canvas);

  if (!probe || probe.dpr !== dpr || probe.connection !== connection || probe.name !== name ||
      Math.abs(width / probe.width - 1) >= BAND_RESIZE || Math.abs(height / probe.height - 1) >= BAND_RESIZE ||
      (probe.material !== material && JSON.stringify(probe.material) !== JSON.stringify(material))) {
    probe = { width, height, dpr, connection, name, material, samples: [] };
    stretchProbes.set(canvas, probe);
  }

  probe.material = material;
  return probe;
}

export function recordBandProbe (probe: BandProbe, elapsed: number): void {
  const { samples } = probe;

  samples.push(elapsed);

  if (samples.length < BAND_PROBES) return;

  // Zero or all-whole-ms samples mean the clock can't time one draw, so the mean of BAND_MEAN draws decides
  const coarse = samples.length > BAND_PROBES || samples.some((ms) => ms === 0) || samples.every(Number.isInteger);

  if (!coarse) {
    probe.band = [...samples].sort((a, b) => a - b)[BAND_PROBES >> 1]! > BAND_COST;
  } else if (samples.length === BAND_MEAN) {
    probe.band = samples.reduce((a, b) => a + b, 0) / BAND_MEAN > BAND_COST;
  }

  if (probe.band !== undefined) samples.length = 0;
}

export function innerBox ({ x, y, length: n }: PointRing, b: Bounds, margin: number): Bounds | null {
  if (n < 3) return null;

  const right = b.x + b.w;
  const bottom = b.y + b.h;
  const tension = DEFAULT_CONFIG.curveTension;
  let depth = 0;

  // Each spline segment stays inside its control hull, which must clear the box on at least one side.
  for (let i = 0; i < n; i++) {
    const i0 = (i + n - 1) % n;
    const i2 = (i + 1) % n;
    const i3 = (i + 2) % n;
    const x1 = x[i]! + ((x[i2]! - x[i0]!) * tension) / 6;
    const y1 = y[i]! + ((y[i2]! - y[i0]!) * tension) / 6;
    const x2 = x[i2]! - ((x[i3]! - x[i]!) * tension) / 6;
    const y2 = y[i2]! - ((y[i3]! - y[i]!) * tension) / 6;

    depth = Math.max(depth, Math.min(
      Math.max(x[i]!, x[i2]!, x1, x2) - b.x,
      right - Math.min(x[i]!, x[i2]!, x1, x2),
      Math.max(y[i]!, y[i2]!, y1, y2) - b.y,
      bottom - Math.min(y[i]!, y[i2]!, y1, y2),
    ));
  }

  const inset = depth + margin;
  const w     = b.w - 2 * inset;
  const h     = b.h - 2 * inset;

  return w > 0 && h > 0 ? { x: b.x + inset, y: b.y + inset, w, h } : null;
}

// Filters only the ring that holds the rim, since a software canvas filters a stretched draw at about 4× (2.4 ms
// against 0.55 ms on the hero card in Firefox); device-px edges keep the passes from overlapping or leaving a seam
export function presentBanded (ctx: CanvasRenderingContext2D, block: HTMLCanvasElement, blockW: number, blockH: number, device: DOMMatrix, path: Path2D, x0: number, y0: number, boxW: number, boxH: number, inner: Bounds): boolean {
  const { a, d, e, f } = device;

  if (a <= 0 || d <= 0) return false;

  const center = device.transformPoint({ x: inner.x + inner.w / 2, y: inner.y + inner.h / 2 });
  if (!ctx.isPointInPath(path, center.x, center.y)) return false;

  const ix0 = Math.ceil(a * inner.x + e);
  const ix1 = Math.floor(a * (inner.x + inner.w) + e);
  const iy0 = Math.ceil(d * inner.y + f);
  const iy1 = Math.floor(d * (inner.y + inner.h) + f);

  if (ix1 - ix0 < 2 || iy1 - iy0 < 2) return false;

  const ox0 = a * x0 + e;
  const ox1 = a * (x0 + boxW) + e;
  const oy0 = d * y0 + f;
  const oy1 = d * (y0 + boxH) + f;
  const sx  = (x: number): number => ((x - e) / a - x0) * blockW / boxW;
  const sy  = (y: number): number => ((y - f) / d - y0) * blockH / boxH;
  const put = (left: number, top: number, right: number, bottom: number): void => {
    if (right > left && bottom > top) {
      ctx.drawImage(block, sx(left), sy(top), sx(right) - sx(left), sy(bottom) - sy(top), left, top, right - left, bottom - top);
    }
  };

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  put(ix0, iy0, ix1, iy1);
  ctx.imageSmoothingEnabled = true;
  ctx.setTransform(device);
  ctx.clip(path);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  put(ox0, oy0, ox1, iy0);
  put(ox0, iy1, ox1, oy1);
  put(ox0, iy0, ix0, iy1);
  put(ix1, iy0, ox1, iy1);
  ctx.restore();

  return true;
}
