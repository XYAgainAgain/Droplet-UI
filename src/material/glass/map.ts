import { RestShape } from '../../core/corner.js';
import { engine } from '../../core/engine.js';
import type { AfterFrameHandle } from '../../core/engine.js';

/** A rest rounded rect in a layer's px, with the glass values that bend it; scale 1, no rotation. */
export interface MapShape {
  // The map's size, whole px; the filter stretches it to the layer's box
  width: number;
  height: number;
  // Multiples of 0.5, so the bake can mirror one quadrant
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  radius: number;
  // The corners' smoothing, 0 for circular arcs
  smoothing: number;
  strength: number;
  bezel: number;
  ior: number;
}

export interface BakedMap {
  data: Uint8ClampedArray;
  // px, to two places as the filter takes it; byte b shifts a sample by scale × (b / 255 − 0.5)
  scale: number;
}

// px past the outline that take the rim's push, under the clip's antialiased edge
const OUTSIDE = 2;

// px; a smaller largest push bends nothing a byte can show
export const MIN_PUSH = 0.01;

// Area past which a layer blurs without a map
export const MAP_MAX_PX = 1_500_000;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));

  return t * t * (3 - 2 * t);
};

/** The Snell edge profile of shade() in shader/glsl.ts: the throw's share at `depth` CSS px into a band `thickness` thick. */
export function edgeAt (depth: number, thickness: number, ior: number): number {
  if (!(thickness > 0) || !(depth < thickness)) return 0;

  const ti = Math.asin(Math.min(1, (1 - Math.max(depth, 0) / thickness) ** 2));
  const tt = Math.asin(Math.min(1, Math.sin(ti) / ior));

  return -Math.tan(tt - ti);
}

/** The largest push in px the lens gives `strength` and `ior`: the outline, where the band is steepest. */
export function maxPush (strength: number, ior: number): number {
  return Math.max(0, strength) * edgeAt(0, 1, Math.max(1, ior) || 1) || 0;
}

const hit = { dist: 0, nx: 0, ny: 0 };

const terms = new Float64Array(5);
const gxs = new Float64Array(5);
const gys = new Float64Array(5);
const rest = new RestShape();
// The top, right, bottom, and left planes' gradients
const PLANE_X = [0, 1, 0, -1, 0];
const PLANE_Y = [-1, 0, 1, 0, 0];
// CSS px of the corner term's central difference
const STEP = 0.125;

// field() in shader/glsl.ts with no displacement table, at body point (px, py), y down; scale 1, so body px are CSS px
function fieldAt (px: number, py: number, hw: number, hh: number, r: number, smooth: boolean): void {
  const bx = smooth ? rest.ax : Math.max(hw - r, 0);
  const by = smooth ? rest.ay : Math.max(hh - r, 0);
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  const qx = Math.abs(px) - bx;
  const qy = Math.abs(py) - by;
  const corner = qx > 0 && qy > 0;

  terms[0] = -py - hh;
  terms[1] = px - hw;
  terms[2] = py - hh;
  terms[3] = -px - hw;
  gxs.set(PLANE_X);
  gys.set(PLANE_Y);
  terms[4] = -1e9;

  if (corner && smooth) {
    terms[4] = rest.sdf(px, py);
    gxs[4] = (rest.sdf(px + STEP, py) - rest.sdf(px - STEP, py)) / (2 * STEP);
    gys[4] = (rest.sdf(px, py + STEP) - rest.sdf(px, py - STEP)) / (2 * STEP);

    // As the shader does, each adjacent plane takes the corner only where it is lower
    for (const i of [sy < 0 ? 0 : 2, sx > 0 ? 1 : 3]) {
      if (terms[4] < terms[i]!) {
        terms[i] = terms[4];
        gxs[i] = gxs[4]!;
        gys[i] = gys[4]!;
      }
    }
  } else if (corner) {
    const ql = Math.hypot(qx, qy);

    terms[4] = ql - r;
    gxs[4] = (sx * qx) / ql;
    gys[4] = (sy * qy) / ql;
  }

  const d0 = Math.max(terms[0]!, terms[1]!, terms[2]!, terms[3]!, terms[4]!);
  const k = 0.5 + 0.5 * Math.max(-d0, 0);
  const arcW = corner ? smoothstep(0, Math.max(0.25 * r, 1e-3), Math.min(qx, qy)) * (smooth ? 1 - smoothstep(0.5 * r, r, -terms[4]) : 1) : 0;
  let gx = 0;
  let gy = 0;
  let lsum = 0;
  let wsum = 0;

  for (let i = 0; i < 5; i++) {
    const w = (i < 4 ? 1 : arcW) * Math.exp((terms[i]! - d0) / k);
    const length = Math.hypot(gxs[i]!, gys[i]!);

    gx += w * gxs[i]!;
    gy += w * gys[i]!;
    lsum += w * length;
    wsum += w;
  }

  const g = Math.hypot(gx, gy);
  const tilt = g > 1e-6 ? Math.sin((Math.PI / 2) * Math.min(g / Math.max(lsum, 1e-6) / 0.7, 1)) / g : 0;

  hit.dist = d0 / Math.max(lsum / wsum, 1e-4);
  hit.nx = gx * tilt;
  hit.ny = gy * tilt;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v)) || 0;

// The byte nearest `ideal` whose sample at `pos` lands in [0.5, size − 0.5], with `most` = scale / 2
function inBox (ideal: number, pos: number, size: number, most: number): number {
  const lo = Math.max(0, Math.ceil(127.5 * (1 + (0.5 - pos) / most)));
  const hi = Math.min(255, Math.floor(127.5 * (1 + (size - 0.5 - pos) / most)));

  // A box narrower than one byte's step has no such byte
  if (lo > hi) return Math.round((lo + hi) / 2);

  return Math.min(hi, Math.max(lo, Math.round(ideal)));
}

// The push at one quadrant sample, before each mirror's box clamp; NaN past the band
let pushes = new Float32Array(0);

/** The rest map: red the x push and green the y push, 127.5 for none, each sample kept inside the map's box. Null when nothing bends. */
export function bakeMap (shape: Readonly<MapShape>): BakedMap | null {
  const { width, height, cx, cy, strength } = shape;
  const ior = Math.max(1, shape.ior) || 1;
  const hw = shape.halfW;
  const hh = shape.halfH;
  const r = clamp(shape.radius, 0, Math.min(hw, hh));
  const smooth = shape.smoothing > 0 && r > 0;

  rest.set(hw, hh, r, shape.smoothing);
  // Unclamped, as pack.ts writes the lens's thickness: a control under twice the band is all band
  const bezel = Math.max(0, shape.bezel) || 0;

  if (!(width >= 1 && height >= 1 && width * height <= MAP_MAX_PX && hw > 0 && hh > 0 && bezel > 0 && maxPush(strength, ior) > MIN_PUSH)) return null;

  // A center on a pixel's middle mirrors that column onto itself
  const ox = Math.abs(2 * cx) % 2 === 1 ? 0 : 0.5;
  const oy = Math.abs(2 * cy) % 2 === 1 ? 0 : 0.5;
  const cols = Math.max(0, Math.ceil(Math.min(Math.max(cx, width - cx), hw + OUTSIDE) - ox));
  const rows = Math.max(0, Math.ceil(Math.min(Math.max(cy, height - cy), hh + OUTSIDE) - oy));

  if (pushes.length < 2 * cols * rows) pushes = new Float32Array(2 * cols * rows);

  // The scale spans the largest push a mirror keeps after its clamp, so a box the throw overshoots keeps its precision
  let most = 0;

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const px = ox + i;
      const py = oy + j;
      const k = 2 * (j * cols + i);

      fieldAt(px, py, hw, hh, r, smooth && (rest.top > 0 || rest.side > 0));

      const edge = hit.dist < OUTSIDE ? edgeAt(-hit.dist, bezel, ior) : 0;

      if (!(edge > 0)) {
        pushes[k] = Number.NaN;
        continue;
      }

      pushes[k] = -hit.nx * edge * strength;
      pushes[k + 1] = -hit.ny * edge * strength;

      for (let m = 0; m < 4; m++) {
        const x = cx + (m & 1 ? -px : px);
        const y = cy + (m & 2 ? -py : py);

        if (x < 0.5 || y < 0.5 || x > width - 0.5 || y > height - 0.5) continue;

        most = Math.max(most, Math.abs(kept(x, (m & 1 ? -1 : 1) * pushes[k]!, width)), Math.abs(kept(y, (m & 2 ? -1 : 1) * pushes[k + 1]!, height)));
      }
    }
  }

  if (!(most > MIN_PUSH)) return null;

  const data = new Uint8ClampedArray(4 * width * height);
  // Rounded up, so the largest push fits a byte
  const scale = Math.ceil(200 * most) / 100;
  const levels = 255 / scale;
  const half = scale / 2;
  const restX = new Uint8Array(width);
  const restY = new Uint8Array(height);

  for (let col = 0; col < width; col++) restX[col] = inBox(127.5, col + 0.5, width, half);
  for (let row = 0; row < height; row++) restY[row] = inBox(127.5, row + 0.5, height, half);

  for (let row = 0, at = 0; row < height; row++) {
    for (let col = 0; col < width; col++, at += 4) {
      data[at] = restX[col]!;
      data[at + 1] = restY[row]!;
      data[at + 3] = 255;
    }
  }

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = 2 * (j * cols + i);

      if (Number.isNaN(pushes[k]!)) continue;

      const px = ox + i;
      const py = oy + j;

      for (let m = 0; m < 4; m++) {
        const fx = m & 1 ? -1 : 1;
        const fy = m & 2 ? -1 : 1;

        if ((fx < 0 && px === 0) || (fy < 0 && py === 0)) continue;

        const x = cx + fx * px;
        const y = cy + fy * py;
        const col = x - 0.5;
        const row = y - 0.5;

        if (col < 0 || row < 0 || col >= width || row >= height) continue;

        const at = 4 * (row * width + col);

        data[at] = inBox(127.5 + kept(x, fx * pushes[k]!, width) * levels, x, width, half);
        data[at + 1] = inBox(127.5 + kept(y, fy * pushes[k + 1]!, height) * levels, y, height, half);
      }
    }
  }

  return { data, scale };
}

// A sample past the box reads transparent, which shows as a hole
const kept = (pos: number, push: number, size: number): number => clamp(pos + push, 0.5, size - 0.5) - pos;

// Encoded as a url("…") value: only what a data: URL or a quoted CSS string can't hold
const escape = (svg: string): string => svg.replace(/[%#<>"]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/* The map stretches over the element's box; sRGB interpolation keeps the bytes as baked */
export function filterTerm (png: string, scale: number): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg'><filter id='d' x='0' y='0' width='1' height='1' primitiveUnits='userSpaceOnUse' color-interpolation-filters='sRGB'><feImage href='${png}' preserveAspectRatio='none' result='m'/><feDisplacementMap in='SourceGraphic' in2='m' scale='${scale.toFixed(2)}' xChannelSelector='R' yChannelSelector='G'/></filter></svg>`;

  return `url("data:image/svg+xml,${escape(svg)}#d")`;
}

// PNG data URL; null without OffscreenCanvas, which every engine that gets the term has
async function encode (map: BakedMap, width: number, height: number): Promise<string | null> {
  if (typeof OffscreenCanvas !== 'function' || typeof FileReader !== 'function') return null;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');

  if (!ctx) return null;

  ctx.putImageData(new ImageData(map.data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);

  const blob = await canvas.convertToBlob({ type: 'image/png' });

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/* Shapes that round alike share a bake and a term string */
export function mapKey (shape: Readonly<MapShape>): string {
  return `${shape.width} ${shape.height} ${shape.cx} ${shape.cy} ${shape.halfW} ${shape.halfH} ${shape.radius} ${shape.smoothing} ${shape.strength} ${shape.bezel} ${shape.ior}`;
}

const QUEUED = 0;
const ENCODING = 1;
const READY = 2;
const FAILED = 3;

interface Entry {
  key: string;
  shape: MapShape;
  state: number;
  term: string | null;
  image: MapImage | null;
  users: number;
  // The tick it was last asked for
  asked: number;
  waiters: Set<(term: string | null) => void>;
}

/** The encoded map and the scale its filter takes, for a filter built outside `filterTerm()`. */
export interface MapImage {
  readonly png: string;
  readonly scale: number;
}

/** A layer's hold on one map; `term` is null until the map lands, and `failed` is true once it never will. */
export interface MapTicket {
  readonly key: string;
  readonly term: string | null;
  readonly image: MapImage | null;
  readonly failed: boolean;
  release (): void;
}

/** The cache's cap on kept maps, and a count of bakes, which tests read. */
export const mapCache = { cap: 24, bakes: 0, size: (): number => entries.size, held: (): number => [...entries.values()].reduce((sum, entry) => sum + entry.users, 0) };

// In last-use order, oldest first
const entries = new Map<string, Entry>();
const queue: Entry[] = [];
let ticker: AfterFrameHandle | null = null;
let tick = 0;

/* `ready` runs once while the ticket is held: with the term when the map lands, null when its bake fails. A map already settled comes back in `term` or `failed` */
export function takeMap (shape: Readonly<MapShape>, ready: (term: string | null) => void): MapTicket {
  const key = mapKey(shape);
  let entry = entries.get(key);

  if (entry) entries.delete(key);
  else entry = { key, shape: { ...shape }, state: QUEUED, term: null, image: null, users: 0, asked: tick, waiters: new Set() };

  entries.set(key, entry);
  entry.users += 1;

  const held = entry;
  let live = true;

  if (held.state === QUEUED) {
    held.waiters.add(ready);
    if (!queue.includes(held)) queue.push(held);
    ticker ??= engine.afterFrame(run);
    ticker.request();
  } else if (held.state === ENCODING) {
    held.waiters.add(ready);
  }

  evict();

  return {
    key,
    get term () {
      return live ? held.term : null;
    },
    get image () {
      return live ? held.image : null;
    },
    get failed () {
      return live && held.state === FAILED;
    },
    release () {
      if (!live) return;

      live = false;
      held.users -= 1;
      held.waiters.delete(ready);
      evict();
    },
  };
}

// One bake a tick, for a map asked for before this tick's paints and held through them, so a moving shape never bakes
function run (): boolean {
  tick += 1;

  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i]!;

    if (entry.users <= 0) {
      queue.splice(i--, 1);
      entries.delete(entry.key);
      continue;
    }

    if (entry.asked >= tick - 1) continue;

    queue.splice(i, 1);
    bake(entry);
    break;
  }

  if (queue.length > 0) return true;

  ticker?.remove();
  ticker = null;

  return false;
}

function bake (entry: Entry): void {
  const shape = entry.shape;
  const map = bakeMap(shape);

  mapCache.bakes += 1;

  if (!map) {
    settle(entry, null);
    return;
  }

  entry.state = ENCODING;
  encode(map, shape.width, shape.height).then((png) => {
    if (png) entry.image = { png, scale: map.scale };
    settle(entry, png ? filterTerm(png, map.scale) : null);
  }, () => settle(entry, null));
}

function settle (entry: Entry, term: string | null): void {
  entry.state = term ? READY : FAILED;
  entry.term = term;

  const waiters = [...entry.waiters];

  entry.waiters.clear();
  for (const ready of waiters) ready(term);

  evict();
}

function evict (): void {
  if (entries.size <= mapCache.cap) return;

  for (const entry of entries.values()) {
    if (entries.size <= mapCache.cap) return;
    if (entry.users > 0 || entry.state === QUEUED || entry.state === ENCODING) continue;

    entries.delete(entry.key);
  }
}
