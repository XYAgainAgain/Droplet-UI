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

// Steepest bezel slope the lens shader allows
const SLOPE_CAP = 10;

// px; a smaller largest push bends nothing a byte can show
export const MIN_PUSH = 0.01;

// Area past which a layer blurs without a map
export const MAP_MAX_PX = 1_500_000;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));

  return t * t * (3 - 2 * t);
};

const push = { x: 0, y: 0 };

// Mirrors shade() in shader/glsl.ts at rest
function refractAt (depth: number, bezel: number, nx: number, ny: number, strength: number, ior: number): void {
  push.x = 0;
  push.y = 0;

  const x = bezel > 0 ? Math.min(1, Math.max(0, depth / bezel)) : 1;

  if (x >= 1) return;

  const om = 1 - x;
  const slope = Math.min(om * om * om * Math.max(1 - om * om * om * om, 1e-4) ** -0.75, SLOPE_CAP);
  const tx = nx * slope * 0.5;
  const ty = ny * slope * 0.5;
  const length = Math.hypot(tx, ty, 1);
  const nz = 1 / length;
  const eta = 1 / ior;
  const k = 1 - eta * eta * (1 - nz * nz);

  if (k < 0) return;

  // T = eta·I − (eta·(N·I) + √k)·N with I = (0, 0, −1)
  const along = Math.sqrt(k) - eta * nz;
  const tz = -eta - along * nz;
  const reach = strength / Math.max(-tz, 0.25);

  push.x = (-along * tx / length) * reach;
  push.y = (-along * ty / length) * reach;
}

/** The largest push in px the shader gives `strength` and `ior`: the rim, where the slope is capped. */
export function maxPush (strength: number, ior: number): number {
  refractAt(0, 1, 1, 0, strength, Math.max(1, ior) || 1);

  return Math.abs(push.x);
}

const hit = { dist: 0, nx: 0, ny: 0 };

// field() in shader/glsl.ts with no displacement table, at body point (px, py), y down; scale 1, so body px are CSS px
function fieldAt (px: number, py: number, hw: number, hh: number, r: number): void {
  const bx = Math.max(hw - r, 0);
  const by = Math.max(hh - r, 0);
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  const qx = Math.abs(px) - bx;
  const qy = Math.abs(py) - by;
  const corner = qx > 0 && qy > 0;
  const t0 = -py - hh;
  const t1 = px - hw;
  const t2 = py - hh;
  const t3 = -px - hw;
  const ql = Math.hypot(qx, qy);
  const t4 = corner ? ql - r : -1e9;
  const d0 = Math.max(t0, t1, t2, t3, t4);
  const k = 0.5 + 0.5 * Math.max(-d0, 0);
  const arcW = corner ? smoothstep(0, Math.max(0.25 * r, 1e-3), Math.min(qx, qy)) : 0;
  const w0 = Math.exp((t0 - d0) / k);
  const w1 = Math.exp((t1 - d0) / k);
  const w2 = Math.exp((t2 - d0) / k);
  const w3 = Math.exp((t3 - d0) / k);
  const w4 = corner ? arcW * Math.exp((t4 - d0) / k) : 0;
  // Each term's gradient is a unit vector, so lsum is the weight sum and the field stays d0
  const gx = w1 - w3 + (corner ? w4 * sx * qx / ql : 0);
  const gy = w2 - w0 + (corner ? w4 * sy * qy / ql : 0);
  const lsum = w0 + w1 + w2 + w3 + w4;
  const g = Math.hypot(gx, gy);
  const tilt = g > 1e-6 ? smoothstep(0, 0.7, g / Math.max(lsum, 1e-6)) / g : 0;

  hit.dist = d0;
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

/** The rest map: red the x push and green the y push, 128 for none, each sample kept inside the map's box. Null when nothing bends. */
export function bakeMap (shape: Readonly<MapShape>): BakedMap | null {
  const { width, height, cx, cy, strength } = shape;
  const ior = Math.max(1, shape.ior) || 1;
  const hw = shape.halfW;
  const hh = shape.halfH;
  const r = clamp(shape.radius, 0, Math.min(hw, hh));
  const bezel = clamp(shape.bezel, 0, Math.min(hw, hh));
  const most = maxPush(strength, ior);

  if (!(width >= 1 && height >= 1 && width * height <= MAP_MAX_PX && hw > 0 && hh > 0 && bezel > 0 && most > MIN_PUSH)) return null;

  const data = new Uint8ClampedArray(4 * width * height);
  const levels = 127 / most;
  const scale = Math.round(200 * most) / 100;
  const half = scale / 2;
  // Byte 128 shifts a sample by scale / 510, which can carry an edge pixel past the box
  const restX = new Uint8Array(width);
  const restY = new Uint8Array(height);

  for (let col = 0; col < width; col++) restX[col] = inBox(128, col + 0.5, width, half);
  for (let row = 0; row < height; row++) restY[row] = inBox(128, row + 0.5, height, half);

  for (let row = 0, at = 0; row < height; row++) {
    for (let col = 0; col < width; col++, at += 4) {
      data[at] = restX[col]!;
      data[at + 1] = restY[row]!;
      data[at + 3] = 255;
    }
  }

  // A center on a pixel's middle mirrors that column onto itself
  const ox = Math.abs(2 * cx) % 2 === 1 ? 0 : 0.5;
  const oy = Math.abs(2 * cy) % 2 === 1 ? 0 : 0.5;
  const reachX = Math.max(cx, width - cx);
  const reachY = Math.max(cy, height - cy);

  for (let py = oy; py < reachY && py < hh + OUTSIDE; py++) {
    for (let px = ox; px < reachX && px < hw + OUTSIDE; px++) {
      fieldAt(px, py, hw, hh, r);

      if (hit.dist >= OUTSIDE || -hit.dist >= bezel) continue;

      refractAt(Math.max(-hit.dist, 0), bezel, hit.nx, hit.ny, strength, ior);

      const pushX = push.x;
      const pushY = push.y;

      for (let m = 0; m < 4; m++) {
        const fx = m & 1 ? -1 : 1;
        const fy = m & 2 ? -1 : 1;

        if ((fx < 0 && px === 0) || (fy < 0 && py === 0)) continue;

        const x = cx + fx * px;
        const y = cy + fy * py;
        const col = x - 0.5;
        const row = y - 0.5;

        if (col < 0 || row < 0 || col >= width || row >= height) continue;

        // A sample past the box reads transparent, which shows as a hole
        const dx = clamp(x + fx * pushX, 0.5, width - 0.5) - x;
        const dy = clamp(y + fy * pushY, 0.5, height - 0.5) - y;
        const at = 4 * (row * width + col);

        data[at] = inBox(128 + dx * levels, x, width, half);
        data[at + 1] = inBox(128 + dy * levels, y, height, half);
      }
    }
  }

  return { data, scale };
}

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
  return `${shape.width} ${shape.height} ${shape.cx} ${shape.cy} ${shape.halfW} ${shape.halfH} ${shape.radius} ${shape.strength} ${shape.bezel} ${shape.ior}`;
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
