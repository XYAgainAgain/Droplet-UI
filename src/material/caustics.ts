import { MAX_LIGHTS_PER_CONTROL } from '../light/index.js';
import type { Light } from '../light/index.js';

import { css } from './common.js';
import type { Bounds, Caustic, RGB, SurfaceExtras } from './common.js';
import { strongest } from './incidence.js';

// One screen pass each, so capped like positional lights
export function causticsOf (lights: readonly Light[]): Caustic[] {
  const out: Caustic[] = [];

  for (const light of strongest(lights)) {
    if (light.caustics > 0 && light.intensity > 0) out.push({ rgb: light.rgb, amount: light.caustics * Math.min(1, light.intensity * 8) });
  }

  return out.sort((a, b) => b.amount - a.amount).slice(0, MAX_LIGHTS_PER_CONTROL);
}

// Caustics: a tileable loop after joltz0r's water caustic, cached per tint

const CAUSTIC_TILE   = 128;
const CAUSTIC_FRAMES = 16;
const CAUSTIC_CELL   = 340;  // viewport px per tile
const CAUSTIC_RATE   = 5;    // loop frames per second
const CAUSTIC_MAX    = 0.6;
const CAUSTIC_RATES  = [-2, -1, 1, 1, 2];  // whole numbers, so the loop closes at 2π
const CAUSTIC_DEPTH  = Math.PI - 250;      // the original's mean offset, constant so the tile repeats exactly

const baseTiles: (HTMLCanvasElement | null | undefined)[] = [];
const tintedTiles = new Map<string, (HTMLCanvasElement | null | undefined)[]>();
const blendedTiles = new Map<string, { stamp: string; canvas: HTMLCanvasElement | null }>();

function causticAt (u: number, v: number, time: number): number {
  const px = u * 2 * Math.PI - 250;
  const py = v * 2 * Math.PI - 250;

  let ix = px;
  let iy = py;
  let c  = 1;

  for (const rate of CAUSTIC_RATES) {
    const t  = time * rate;
    const nx = px + Math.cos(t - ix) + Math.sin(t + iy);
    const ny = py + Math.sin(t - iy) + Math.cos(t + ix);

    ix = nx;
    iy = ny;
    c += 1 / Math.hypot(CAUSTIC_DEPTH / (Math.sin(ix + t) / 0.005), CAUSTIC_DEPTH / (Math.cos(iy + t) / 0.005));
  }

  c = 1.17 - (c / CAUSTIC_RATES.length) ** 1.4;

  return Math.min(1, Math.abs(c) ** 8);
}

function tileCanvas (doc: Document): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const canvas = doc.createElement('canvas');

  canvas.width  = CAUSTIC_TILE;
  canvas.height = CAUSTIC_TILE;

  return [canvas, canvas.getContext('2d')];
}

function baseTile (doc: Document, index: number): HTMLCanvasElement | null {
  const cached = baseTiles[index];

  if (cached !== undefined) return cached;

  const [canvas, c] = tileCanvas(doc);

  if (!c) return (baseTiles[index] = null);

  const image = c.createImageData(CAUSTIC_TILE, CAUSTIC_TILE);
  const time  = (index / CAUSTIC_FRAMES) * 2 * Math.PI;

  for (let y = 0; y < CAUSTIC_TILE; y++) {
    for (let x = 0; x < CAUSTIC_TILE; x++) {
      const value = Math.round(255 * causticAt(x / CAUSTIC_TILE, y / CAUSTIC_TILE, time));
      const i     = (y * CAUSTIC_TILE + x) * 4;

      image.data[i]     = value;
      image.data[i + 1] = value;
      image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }

  c.putImageData(image, 0, 0);

  return (baseTiles[index] = canvas);
}

function causticTile (doc: Document, index: number, rgb: RGB): HTMLCanvasElement | null {
  const steps = rgb.map((c) => Math.round(c * 16));
  const key   = steps.join(',');

  let set = tintedTiles.get(key);

  if (!set) {
    if (tintedTiles.size >= 4) tintedTiles.delete(tintedTiles.keys().next().value!);

    set = [];
    tintedTiles.set(key, set);
  }

  const cached = set[index];

  if (cached !== undefined) return cached;

  const base        = baseTile(doc, index);
  const [canvas, c] = tileCanvas(doc);

  if (!base || !c) return (set[index] = null);

  c.drawImage(base, 0, 0);
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = css(steps.map((s) => s / 16) as unknown as RGB);
  c.fillRect(0, 0, CAUSTIC_TILE, CAUSTIC_TILE);

  return (set[index] = canvas);
}

// Mixes two loop frames in the tile, so one screen pass keeps the brightness exact; a frame's controls share it
function blendedTile (doc: Document, first: number, second: number, mix: number, rgb: RGB): HTMLCanvasElement | null {
  const tint  = rgb.map((c) => Math.round(c * 16)).join(',');
  const stamp = `${first}:${Math.round(mix * 32)}`;
  const entry = blendedTiles.get(tint);

  if (entry?.stamp === stamp) return entry.canvas;

  const a = causticTile(doc, first, rgb);
  const b = causticTile(doc, second, rgb);
  const canvas = entry?.canvas ?? tileCanvas(doc)[0];
  const c      = canvas.getContext('2d');

  if (!a || !b || !c) return null;

  c.globalAlpha = 1;
  c.drawImage(a, 0, 0);
  c.globalAlpha = Math.round(mix * 32) / 32;
  c.drawImage(b, 0, 0);

  if (blendedTiles.size >= 4 && !entry) blendedTiles.delete(blendedTiles.keys().next().value!);

  blendedTiles.set(tint, { stamp, canvas });

  return canvas;
}

export function paintCaustics (ctx: CanvasRenderingContext2D, bounds: Bounds, extras: SurfaceExtras, lightScale: number): void {
  const doc = 'ownerDocument' in ctx.canvas ? ctx.canvas.ownerDocument : null;

  if (!doc || typeof DOMMatrix === 'undefined') return;

  const phase  = extras.time * CAUSTIC_RATE;
  const first  = Math.floor(phase) % CAUSTIC_FRAMES;
  const second = (first + 1) % CAUSTIC_FRAMES;
  const mix    = phase - Math.floor(phase);
  const matrix = extras.toViewport.inverse().translateSelf(extras.time * 6, extras.time * 3.5).scaleSelf(CAUSTIC_CELL / CAUSTIC_TILE);
  const alpha  = ctx.globalAlpha;

  if (![matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].every(Number.isFinite)) return;

  ctx.globalCompositeOperation = 'screen';

  for (const caustic of extras.caustics) {
    const amount = Math.min(CAUSTIC_MAX, caustic.amount * CAUSTIC_MAX) * lightScale;

    if (amount < 0.01) continue;

    const tile    = blendedTile(doc, first, second, mix, caustic.rgb);
    const pattern = tile ? ctx.createPattern(tile, 'repeat') : null;

    if (!pattern) continue;

    pattern.setTransform(matrix);
    ctx.globalAlpha = alpha * amount;
    ctx.fillStyle   = pattern;
    ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
  }

  ctx.globalAlpha = alpha;
}
