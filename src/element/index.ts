import { DEFAULT_CONFIG }         from '../core/index.js';
import { DropletBody }            from '../core/index.js';
import { engine }               from '../core/index.js';
import { traceSmoothPath }      from '../core/index.js';
import type { DropletComponent }  from '../core/index.js';
import type { DropletConfig }     from '../core/index.js';
import type { SurfacePoint }    from '../core/index.js';

import { clamp }                from '../utilities/index.js';
import { canonicalizeSize }     from '../utilities/index.js';
import { isRTL }                from '../utilities/index.js';
import { prefersReducedMotion } from '../utilities/index.js';
import { triggerHaptic }        from '../utilities/index.js';

import { ensureThemeTokens }    from '../theme/index.js';
import { FOCUS_RING }           from '../theme/index.js';
import { PALETTE }              from '../theme/index.js';
import { hostRelink }           from '../theme/relink.js';

import baseStyles               from '../styles/base.css?inline';

import { installScopeBridge }    from '../cascade/index.js';
import { onScopeChange }         from '../cascade/index.js';
import { readScopedAxis }        from '../cascade/index.js';

import { isConfigKey }           from '../resolve/index.js';
import { KNOBS }                 from '../resolve/index.js';
import { readKnob }              from '../resolve/index.js';
import { motionGain }            from '../resolve/index.js';
import type { Knob }             from '../resolve/index.js';
import type { Knobs }            from '../resolve/index.js';
import { resolveConfig }         from '../resolve/index.js';
import { sameConfig }            from '../resolve/index.js';
import type { Quality }          from '../resolve/index.js';
import type { Resolved }         from '../resolve/index.js';
import type { ResolveInputs }    from '../resolve/index.js';

import { HTMLElementBase }       from './base.js';

import { canonicalizeQualityAttribute } from './configure.js';
import { readNamedAxis }                from './configure.js';
import { readQuality }                  from './configure.js';
import { replayProperties }             from './configure.js';
import { warnUnknownFeel }              from './configure.js';
import { writeNamedAxis }               from './configure.js';
import { writeQuality }                 from './configure.js';

import { claimIdle }             from './idle.js';
import { forgetIdle }            from './idle.js';
import { release as releaseIdle } from './idle.js';
import { watchIdle }             from './idle.js';

import { buildFrame }            from './painter.js';
import type { PainterFrame }     from './painter.js';

import type { RGBA }             from './types.js';
import type { Shape }            from './types.js';
import type { Ring }             from './types.js';
import type { Border }           from './types.js';
import type { PaintOptions }     from './types.js';
import type { WirePressOptions } from './types.js';
import { LOG_PREFIX }            from '../registry/tags.js';
import { isLegacy }              from '../registry/index.js';
import { readToken } from '../theme/token-read.js';
import { syncColorPick } from '../theme/pick.js';
import { onPresetRegistered } from '../presets/index.js';

import { anchored }              from '../light/index.js';
import { defaultRig }            from '../light/index.js';
import { flashGuarded }          from '../light/index.js';
import { forEachLightSubscriber } from '../light/index.js';
import { lightGeneration }       from '../light/index.js';
import { lightsFor }             from '../light/index.js';
import { PLAIN_LIGHTS }          from '../light/index.js';
import { noteUnlit }             from '../light/index.js';
import { plainPending }          from '../light/index.js';
import { surfaceGate }           from '../light/index.js';
import { normalizeLight }        from '../light/index.js';
import { subscribeLights }       from '../light/index.js';
import type { Light }            from '../light/index.js';
import type { ResolvedRegion }   from '../light/index.js';
import { lightSignature }        from '../light/signature.js';
import { forgetRelight }         from '../light/relight.js';
import { relight }               from '../light/relight.js';
import { relightAfter }          from '../light/relight.js';
import { watchRelight }          from '../light/relight.js';

import { causticsOf }            from '../material/index.js';
import { incidences }            from '../material/index.js';
import { capKey }                from '../material/index.js';
import { sampleGrid }            from '../material/index.js';
import { surfaceSampler }        from '../material/index.js';
import { maskRegion }            from '../material/index.js';
import { materialRecord }        from '../material/index.js';
import { MATTE }                 from '../material/index.js';
import { paintShading }          from '../material/index.js';
import type { Caustic }          from '../material/index.js';
import type { ShadePhase }       from '../material/index.js';
import type { Shading }          from '../material/index.js';
import { shade }                 from '../material/index.js';
import type { Bounds }           from '../material/index.js';
import type { MaterialRecord }   from '../material/index.js';
import type { RGB }              from '../material/index.js';

export type { RGBA, Shape, Ring, Border, PaintOptions, WirePressOptions } from './types.js';
export type { PainterFrame } from './painter.js';

// Slotted content a press must not capture away from
const INTERACTIVE = 'a[href], button, input, select, textarea, summary, label, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';

// Per body, since a slider's thumb resolves separately
const appliedRecords = new WeakMap<DropletBody, Resolved>();

const warnedMaterials = new WeakMap<Document, Set<string>>();

// A material registered or replaced after use repaints the controls wearing it
onPresetRegistered((axis) => {
  if (axis !== 'material') return;

  forEachLightSubscriber((subscriber) => {
    if (subscriber instanceof DropletElement) subscriber.refreshMaterial();
  });
});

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
function scratchFor (slot: 0 | 1, area: Area, device: DOMMatrix): CanvasRenderingContext2D | null {
  const canvas = (scratches[slot] ??= document.createElement('canvas'));
  const now    = performance.now();
  const fits   = canvas.width >= area.w && canvas.height >= area.h;
  const roomy  = canvas.width * canvas.height > 4 * area.w * area.h;

  if (!roomy) scratchUsed[slot] = now;

  scratchTouched[slot] = now;
  scratchSweep ||= setTimeout(sweepScratches, SCRATCH_HOLD) as unknown as number;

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

interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

// CSS px around a surface's points: the traced curve and the shading's soft edges stay inside it
const AREA_PAD = 4;
// CSS px the cached sheen slides at full tilt
const SHEEN_SHIFT = 3;

// Device px a surface's lit paint can touch, clamped to the canvas
function deviceArea (m: DOMMatrix, b: Bounds, width: number, height: number): Area {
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
const DILATE = [
  [2, 0], [1.414, 1.414], [0, 2], [-1.414, 1.414], [-2, 0], [-1.414, -1.414], [0, -2], [1.414, -1.414], [0, 0],
] as const;

interface Shaded {
  shading: Shading;
  ambient: RGB;
  caustics: Caustic[];
}

// Per body: steady-light shading, kept while light, color, and material hold and the size stays within the stretch bounds
interface ShadeEntry extends Shaded {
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

// Released by the scratch sweep after SCRATCH_HOLD untouched
const liveLayers = new Set<ShadeEntry>();

// Device px: a live layer past either bound falls back to the scratch path
const LIVE_SIDE = 8192;
const LIVE_PIXELS = 16_777_216;

const shadeCaches = new WeakMap<object, ShadeEntry>();

// How far a body may stretch from its cached size before the shading is redrawn, at rest and mid-run
const SHADE_STRETCH = 0.15;
const RUN_STRETCH = 0.35;
// ms a size must hold before a stretched cache re-shades, and the stretch under which a draw counts as cache-sized
const SHADE_SETTLE = 120;
const SHARP_STRETCH = 0.02;

interface PointerGeometry {
  screenX: number;
  screenY: number;
  inverse?: [number, number, number, number];
  sx: number;
  sy: number;
}

const probeSets = new WeakMap<Element, { layer: HTMLElement; points: HTMLElement[] }>();

function pointerGeometry (el: DropletElement): PointerGeometry {
  const root = el.shadowRoot;
  let probes = probeSets.get(el);

  if (root && probes?.layer.parentNode !== root) {
    const layer = el.ownerDocument.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'all:initial;display:block;position:absolute;inset:0;visibility:hidden;pointer-events:none;overflow:hidden';
    const points = [[0, 0], [100, 0], [0, 100]].map(([x, y]) => {
      const span = el.ownerDocument.createElement('span');
      span.style.cssText = `all:initial;display:block;position:absolute;left:${x}%;top:${y}%;width:0;height:0;visibility:hidden;pointer-events:none`;
      layer.append(span);
      return span;
    });
    root.append(layer);
    probes = { layer, points };
    probeSets.set(el, probes);
  }

  const box = el.jellyBox();
  const rect = el.getBoundingClientRect();
  const sx = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
  const sy = el.offsetHeight > 0 ? rect.height / el.offsetHeight : 1;
  const geometry: PointerGeometry = { screenX: box.screenX, screenY: box.screenY, sx: sx > 0.001 ? sx : 1, sy: sy > 0.001 ? sy : 1 };

  if (probes) {
    const style = getComputedStyle(probes.layer);
    const width = parseFloat(style.width);
    const height = parseFloat(style.height);
    const [o, x, y] = probes.points.map((probe) => probe.getBoundingClientRect());
    const ax = (x!.left - o!.left) / width;
    const ay = (x!.top - o!.top) / width;
    const bx = (y!.left - o!.left) / height;
    const by = (y!.top - o!.top) / height;
    const det = ax * by - bx * ay;
    const deviation = Math.max(Math.abs(ax - 1), Math.abs(ay), Math.abs(bx), Math.abs(by - 1));

    if (Math.abs(det) > 1e-6 && deviation > 1e-4) {
      geometry.inverse = [by / det, -bx / det, -ay / det, ax / det];
    }
  }

  return geometry;
}

// CSS px past the outline's deepest point that the rim stroke (3 px wide), its antialiasing, and filtering can reach
const BAND_MARGIN = 6;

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

function bandProbeFor (canvas: HTMLCanvasElement | OffscreenCanvas, el: DropletElement, material: Readonly<MaterialRecord>): BandProbe {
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

function recordBandProbe (probe: BandProbe, elapsed: number): void {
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

function innerBox (points: ReadonlyArray<{ x: number; y: number }>, b: Bounds, margin: number): Bounds | null {
  const n = points.length;
  if (n < 3) return null;

  const right = b.x + b.w;
  const bottom = b.y + b.h;
  const tension = DEFAULT_CONFIG.curveTension;
  let depth = 0;

  // Each spline segment stays inside its control hull, which must clear the box on at least one side.
  for (let i = 0; i < n; i++) {
    const p0 = points[(i + n - 1) % n]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    const x1 = p1.x + ((p2.x - p0.x) * tension) / 6;
    const y1 = p1.y + ((p2.y - p0.y) * tension) / 6;
    const x2 = p2.x - ((p3.x - p1.x) * tension) / 6;
    const y2 = p2.y - ((p3.y - p1.y) * tension) / 6;

    depth = Math.max(depth, Math.min(
      Math.max(p1.x, p2.x, x1, x2) - b.x,
      right - Math.min(p1.x, p2.x, x1, x2),
      Math.max(p1.y, p2.y, y1, y2) - b.y,
      bottom - Math.min(p1.y, p2.y, y1, y2),
    ));
  }

  const inset = depth + margin;
  const w     = b.w - 2 * inset;
  const h     = b.h - 2 * inset;

  return w > 0 && h > 0 ? { x: b.x + inset, y: b.y + inset, w, h } : null;
}

// Filters only the ring that holds the rim, since a software canvas filters a stretched draw at about 4× (2.4 ms
// against 0.55 ms on the hero card in Firefox); device-px edges keep the passes from overlapping or leaving a seam
function presentBanded (ctx: CanvasRenderingContext2D, block: HTMLCanvasElement, blockW: number, blockH: number, device: DOMMatrix, path: Path2D, x0: number, y0: number, boxW: number, boxH: number, inner: Bounds): boolean {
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

// CSS px: antialiasing clearance from the canvas edge, and the overhang ceiling; MAX_CANVAS_PX is device px per canvas side
const OVERHANG_MARGIN = 2;
const MAX_OVERHANG = 512;
const MAX_CANVAS_PX = 8192;

// Resting-ripple gain while a mouse or pen hovers
const IDLE_HOVER = 1.25;

// ms a grown overhang outlasts the motion, so back-to-back presses don't reallocate the canvas
const OVERHANG_SHRINK_DELAY = 1500;

// Freezes bodies so update(0)'s volume pass and soft knee can't reshape the repaint; the undo restores impulses too
function holdPhysics (bodies: Iterable<DropletBody>): () => void {
  const saved = [...bodies].map((body) => ({
    frozen:     body.frozen,
    body,
    state:      { ...body.state },
    lean:       body.lean,
    leanAmount: body.leanAmount,
    membrane:   body.membrane,
    values:     body.membrane.map((p) => [p.d, p.v, p.z, p.zv] as const),
  }));

  for (const { body } of saved) {
    body.frozen = true;
  }

  return () => {
    for (const { body, frozen, state, lean, leanAmount, membrane, values } of saved) {
      body.frozen = frozen;
      Object.assign(body.state, state);
      body.lean       = lean;
      body.leanAmount = leanAmount;
      body.membrane   = membrane;

      membrane.forEach((p, i) => {
        [p.d, p.v, p.z, p.zv] = values[i]!;
      });
    }
  };
}

// Out-of-gamut color(srgb) channels serialize negative or above 1, and Chromium writes tiny ones as 3.9e-8
const COLOR_NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

const unit = (channel: number): number => Math.max(0, Math.min(1, channel));

const COLOR_PROBES = 12;

// Exactly colorString's two outputs
const CANVAS_RGB  = /^rgb\((\d+), (\d+), (\d+)\)$/;
const CANVAS_RGBA = /^rgba\((\d+), (\d+), (\d+), (\d*\.?\d+)\)$/;

// An instant control reads its raw token, so a hex fill reaches here unconverted
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function rgbOf (color: string): RGB {
  const text = color.trim();

  if (text.startsWith('#')) {
    if (!HEX_COLOR.test(text)) return [0, 0, 0];

    const digits  = text.length <= 5 ? [...text.slice(1)].map((c) => c + c).join('') : text.slice(1);
    const channel = (i: number): number => parseInt(digits.slice(i, i + 2), 16) / 255;

    return [channel(0), channel(2), channel(4)];
  }

  const [r = 0, g = 0, b = 0] = (text.match(COLOR_NUMBER) ?? []).map(Number);

  return text.startsWith('color(') ? [unit(r), unit(g), unit(b)] : [r / 255, g / 255, b / 255];
}

// Self-overdraw keeps the color and roughly doubles a small alpha, so eleven rounds take 1/255 to opaque
function thicken (target: CanvasRenderingContext2D, area: Area): void {
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalAlpha = 1;
  target.globalCompositeOperation = 'source-over';

  for (let i = 0; i < 11; i++) target.drawImage(target.canvas, 0, 0, area.w, area.h, 0, 0, area.w, area.h);

  target.restore();
}

function regionKey (region: ResolvedRegion): string {
  return `${region.top},${region.right},${region.bottom},${region.left}`;
}

function contains (region: ResolvedRegion, x: number, y: number): boolean {
  return y >= region.top && y < region.bottom && x >= region.left && x < region.right;
}

type Box = { left: number; top: number; right: number; bottom: number };

function covers (region: ResolvedRegion, box: Box): boolean {
  return region.left <= box.left && region.right >= box.right && region.top <= box.top && region.bottom >= box.bottom;
}

// Whether the parts of box outside region each sit wholly inside one of the others
function remainderCovered (region: ResolvedRegion, others: ResolvedRegion[], box: Box): boolean {
  const middleTop    = Math.max(box.top, region.top);
  const middleBottom = Math.min(box.bottom, region.bottom);

  const rest: Box[] = [
    { left: box.left, right: box.right, top: box.top, bottom: Math.min(box.bottom, region.top) },
    { left: box.left, right: box.right, top: Math.max(box.top, region.bottom), bottom: box.bottom },
    { left: box.left, right: Math.min(box.right, region.left), top: middleTop, bottom: middleBottom },
    { left: Math.max(box.left, region.right), right: box.right, top: middleTop, bottom: middleBottom },
  ].filter((part) => part.right > part.left && part.bottom > part.top);

  return rest.every((part) => others.some((other) => covers(other, part)));
}

function overlaps (region: ResolvedRegion, box: Box): boolean {
  return box.right > region.left && box.left < region.right && box.bottom > region.top && box.top < region.bottom;
}

function meet (a: ResolvedRegion, b: ResolvedRegion): ResolvedRegion | null {
  const region = {
    top:     Math.max(a.top, b.top),
    right:   Math.min(a.right, b.right),
    bottom:  Math.min(a.bottom, b.bottom),
    left:    Math.max(a.left, b.left),
    feather: Math.max(a.feather, b.feather),
  };

  return region.top < region.bottom && region.left < region.right ? region : null;
}

// Overlap passes past this drop, zone passes never; real scenes cross a control with one or two regions
const MAX_ZONE_PASSES = 16;

export class DropletElement extends HTMLElementBase implements DropletComponent {

  // CSS px of canvas past the shape at rest
  static PAD = 48;

  // False keeps the plain connect path, with no resolver
  static usesResolver = false;

  // False for a class with nothing focusable inside, so an authored tabindex focuses the host itself
  static delegatesFocus = true;

  // False on an element newer than Jelly UI, whose canvas then answers to ::part(droplet) alone
  static legacyPart = true;

  // Replayed through setters on upgrade; subclasses spread it so a new axis reaches every component
  static REPLAYED: readonly string[] = ['feel', 'quality', 'palette', 'material', 'idle', ...KNOBS, 'config'];

  static AXIS_ATTRIBUTES: readonly string[] = ['feel', 'quality', 'material', 'gloss', 'color', 'idle', ...KNOBS];

  // Text sits on the fill, so light must keep it readable
  static textOnFill = true;

  body: DropletBody | null = null;
  built = false;
  // The backing store's px per CSS px, below deviceDpr only where MAX_CANVAS_PX caps it
  dpr = 1;
  deviceDpr = 1;
  canvasSize = '';
  cssW = 0;
  cssH = 0;

  // CSS px; the grown overhang while a moving outline needs more than PAD, else 0
  grownPad = 0;
  shapeSize = { width: 0, height: 0 };
  boxOffset = { x: 0, y: 0 };
  shrinkTimer = 0;
  overflows = new Map<CanvasRenderingContext2D, number>();
  paintedBodies = new Set<DropletBody>();

  rawConfig: Partial<DropletConfig> | undefined = undefined;

  resolvedRecord: Resolved | undefined = undefined;
  configWarned: Set<string> | undefined = undefined;
  scopeUnsubscribe: (() => void) | null = null;

  refreshMaterial (): void {
    const name   = this.material;
    let record   = materialRecord(name, this.ownerDocument);

    if (!record) {
      let seen = warnedMaterials.get(this.ownerDocument);

      if (!seen) {
        seen = new Set();
        warnedMaterials.set(this.ownerDocument, seen);
      }

      if (!seen.has(name)) {
        seen.add(name);
        console.warn(`${LOG_PREFIX} unknown material "${name}"; painting as matte`, this);
      }

      record = MATTE;
    }

    const knob   = parseFloat(this.getAttribute('gloss') ?? '');
    const gloss  = Number.isFinite(knob) ? Math.min(1, Math.max(0, knob)) : record.sharpness;
    const before = lightSignature(this.litLights());

    const changed = gloss !== this.glossKnob || JSON.stringify(record) !== JSON.stringify(this.materialRecordCache);

    this.materialRecordCache = record;
    this.glossKnob           = gloss;
    this.litGeneration       = -1;
    this.textColorCache      = undefined;

    // A scope change re-resolves every control; one whose look is unchanged stays parked
    if (changed || lightSignature(this.litLights()) !== before) {
      this.requestFrame();
    }
  }

  extraBodies = new Map<DropletBody, Partial<DropletConfig>>();

  materialRecordCache: Readonly<MaterialRecord> = MATTE;
  glossKnob = MATTE.sharpness;

  // Viewport rects from the light service's read phase
  lightRects = new WeakMap<HTMLCanvasElement, DOMRect>();
  litGeneration = -1;
  litCache: readonly Light[] | null = null;
  litSignature = '';

  // The label color for the contrast floor; anything that can restyle the control clears it
  textColorCache: RGB | null | undefined = undefined;
  lightUnsubscribe: (() => void) | null = null;

  // Frozen, so editing in place can't skip validation; resolvedConfig holds the resolved record
  get config (): Partial<DropletConfig> | undefined {
    return this.rawConfig;
  }

  set config (value: Partial<DropletConfig> | null | undefined) {
    if (!this.usesResolver) {
      this.rawConfig = value ?? undefined;
      return;
    }

    this.rawConfig = value ? Object.freeze(this.validateConfig(value)) : undefined;
    this.resolve();
  }

  get usesResolver (): boolean {
    return (this.constructor as typeof DropletElement).usesResolver;
  }

  // After the cascade and the unknown-name fallback, never the raw attribute
  get feel (): string {
    return this.resolution().feel;
  }

  set feel (value: string | null | undefined) {
    if (value === null || value === undefined) {
      this.removeAttribute('feel');
    } else {
      this.setAttribute('feel', value);
    }
  }

  get quality (): Quality {
    return readQuality(this);
  }

  set quality (value: Quality | string | null | undefined) {
    writeQuality(this, value);
  }

  // "none" stills the resting motion; anything else leaves the feel in charge
  get idle (): 'auto' | 'none' {
    return this.getAttribute('idle')?.trim().toLowerCase() === 'none' ? 'none' : 'auto';
  }

  set idle (value: string | null | undefined) {
    if (value === null || value === undefined || value === 'auto') {
      this.removeAttribute('idle');
    } else {
      this.setAttribute('idle', value);
    }
  }

  // Parsed and reported only
  get palette (): string | null {
    return readNamedAxis(this, 'palette');
  }

  set palette (value: string | null | undefined) {
    writeNamedAxis(this, 'palette', value);
  }

  get material (): string {
    return readNamedAxis(this, 'material') ?? 'matte';
  }

  set material (value: string | null | undefined) {
    writeNamedAxis(this, 'material', value);
  }

  // 0–1, where 0.5 keeps the feel preset's value; null when unset
  get softness (): number | null { return this.knob('softness'); }
  set softness (value: number | string | null) { this.setKnob('softness', value); }
  get bounce (): number | null { return this.knob('bounce'); }
  set bounce (value: number | string | null) { this.setKnob('bounce', value); }
  get viscosity (): number | null { return this.knob('viscosity'); }
  set viscosity (value: number | string | null) { this.setKnob('viscosity', value); }
  get spread (): number | null { return this.knob('spread'); }
  set spread (value: number | string | null) { this.setKnob('spread', value); }
  get depth (): number | null { return this.knob('depth'); }
  set depth (value: number | string | null) { this.setKnob('depth', value); }
  get intensity (): number | null { return this.knob('intensity'); }
  set intensity (value: number | string | null) { this.setKnob('intensity', value); }

  /* Intensity's share of the motion outside the physics record (lean, travel overshoot); 1 at 0.5 and above */
  get motionGain (): number {
    return motionGain(this.resolvedRecord?.knobs.intensity);
  }

  knob (name: Knob): number | null {
    return readKnob(this.getAttribute(name));
  }

  setKnob (name: Knob, value: number | string | null | undefined): void {
    if (value === null || value === undefined) {
      this.removeAttribute(name);
    } else {
      this.setAttribute(name, String(value));
    }
  }

  get resolvedConfig (): Readonly<DropletConfig> {
    return this.resolution().config;
  }

  // Sits below any feel preset
  profile (): Partial<DropletConfig> {
    return {};
  }

  // Warns once per element per key, so a bad value in a frame loop can't spam
  validateConfig (value: Partial<DropletConfig>): Partial<DropletConfig> {
    const copy: Record<string, number> = {};

    for (const [key, entry] of Object.entries(value)) {
      if (isConfigKey(key) && typeof entry === 'number' && Number.isFinite(entry)) {
        copy[key] = entry;
        continue;
      }

      if (!this.configWarned) {
        this.configWarned = new Set();
      }

      if (!this.configWarned.has(key)) {
        this.configWarned.add(key);
        console.warn(`${LOG_PREFIX} config.${key} is not a finite DropletConfig field; ignoring`, this);
      }
    }

    return copy as Partial<DropletConfig>;
  }

  // Recomputes from canonical inputs on every change, so attribute order is unobservable
  resolve (): Resolved {
    this.refreshMaterial();

    const inputs = this.axisInputs();
    const next   = resolveConfig({ profile: this.profile(), ...inputs });
    const before = this.resolvedRecord?.quality;

    this.resolvedRecord = next;

    // quality="low" stills the resting ripple even where its caps leave the config alone
    if (before !== undefined && before !== next.quality) {
      this.requestFrame();
    }

    // Reading feel on an unconverted component must stay side-effect free
    if (!this.usesResolver) {
      return next;
    }

    // A supplied name that resolved to something else is invalid, feel="" included
    if (inputs.feel !== null && next.feel !== inputs.feel) {
      warnUnknownFeel(inputs.feel, this.ownerDocument);
    }

    this.applyResolved(next);

    for (const [body, profile] of this.extraBodies) {
      this.applyResolved(this.resolveFor(profile), body);
    }

    return next;
  }

  // True when the change was an axis and is fully handled
  axisAttributeChanged (name: string): boolean {
    if (name === 'material' || name === 'gloss') {
      this.refreshMaterial();
      return true;
    }

    if (name === 'color') {
      syncColorPick(this);
      this.textColorCache = undefined;
      this.requestFrame();
      return true;
    }

    if (name === 'idle') {
      this.requestFrame();
      return true;
    }

    if (name !== 'feel' && name !== 'quality' && !(KNOBS as readonly string[]).includes(name)) {
      return false;
    }

    if (name === 'quality') {
      canonicalizeQualityAttribute(this);
    }

    this.resolve();
    return true;
  }

  // Re-resolved with the main body; profile is its layer, like profile() for the main body
  createBody (shape: Shape, profile: Partial<DropletConfig> = {}): DropletBody {
    if (!this.usesResolver) {
      return this.adoptBody(new DropletBody({ ...shape, config: { ...profile } }));
    }

    const record = this.resolveFor(profile);
    const body   = this.adoptBody(new DropletBody({ ...shape, config: { ...record.config } }));

    this.seedResolved(body, record);
    this.extraBodies.set(body, profile);

    return body;
  }

  // Call on every body built outside createBody; a jelly-* tag keeps Jelly UI's fixed reach, hard clamp, and per-call step
  adoptBody (body: DropletBody): DropletBody {
    body.leanGain = this.motionGain;

    if (isLegacy(this)) {
      body.sizeAwareReach = false;
      body.softLimits     = false;
      body.tunedRate    = false;
    }

    return body;
  }

  resolution (): Resolved {
    return this.resolvedRecord ?? this.resolve();
  }

  // Shared by every body, so a multi-membrane component can't drift between them
  axisInputs (): Omit<ResolveInputs, 'profile'> & { feel: string | null } {
    const attribute = this.getAttribute('feel');
    // Trimmed like the scope path, whose custom property the CSS engine trims
    const feel = attribute === null ? readScopedAxis(this, 'feel') : attribute.trim();

    const knobs: Knobs = {};

    for (const knob of KNOBS) {
      const value = readKnob(this.getAttribute(knob));

      if (value !== null) knobs[knob] = value;
    }

    return {
      feel,
      knobs,
      raw:      this.rawConfig,
      quality:  this.quality,
      document: this.ownerDocument,
      // Provisional: a jelly-* tag that names a feel has opted into the fork, so it resolves as droplet-* does
      legacy:   isLegacy(this) && !feel,
    };
  }

  resolveFor (profile: Partial<DropletConfig>): Resolved {
    const inputs = this.axisInputs();

    return resolveConfig({ profile: inputs.legacy ? this.legacyProfile(profile) : profile, ...inputs });
  }

  /* The profile a jelly-* record takes, for a component whose profile has moved off Jelly UI's */
  legacyProfile (profile: Partial<DropletConfig>): Partial<DropletConfig> {
    return profile;
  }

  // So the next applyResolved compares against it instead of rebuilding a matching membrane
  seedResolved (body: DropletBody, resolved: Resolved): void {
    appliedRecords.set(body, resolved);
    body.sizeAwareReach = !resolved.legacy;
    body.softLimits     = !resolved.legacy;
    body.tunedRate    = !resolved.legacy;
  }

  applyResolved (resolved: Resolved, body: DropletBody | null = this.body): void {
    if (!body) {
      return;
    }

    body.leanGain = this.motionGain;
    // A jelly-* tag that names a feel resolves as droplet-*, reach, clamp, and time step included
    body.sizeAwareReach = !resolved.legacy;
    body.softLimits     = !resolved.legacy;
    body.tunedRate    = !resolved.legacy;

    const next = resolved.config;
    // Not body.config, which the body rewrites as it stores, so that comparison never settles
    const previous = appliedRecords.get(body)?.config;

    appliedRecords.set(body, resolved);

    // An unchanged record must not wake a body parked at rest
    if (previous && sameConfig(previous, next)) {
      return;
    }

    const rebuild  = !previous
      || previous.samples !== next.samples
      || previous.normalBlendPasses !== next.normalBlendPasses;

    body.config = { ...next };

    if (rebuild) {
      body.resize(body.width, body.height, body.radius);
    }

    this.requestFrame();
  }

  // Populated in build(); ctx stays unset when getContext('2d') returns null
  canvas!: HTMLCanvasElement;
  ctx!: CanvasRenderingContext2D;
  overhang!: SVGForeignObjectElement;

  // Canvas is decoration: false makes every paint path no-op instead of throwing
  hasContext = false;
  contextLost = false;

  painterFailed = false;
  asyncPainterWarned = false;

  resizeObserver: ResizeObserver | null = null;
  attributeObserver: MutationObserver | null = null;

  focusVisible = false;
  frameDt = 0;
  wakeDt: number | undefined = undefined;
  deferrable = false;
  colorEasing = false;
  lightMoving = false;
  eased: Record<string, RGBA | undefined> = {};
  colorProbes?: Map<string, { span: HTMLSpanElement; style: CSSStyleDeclaration }>;
  probe?: HTMLSpanElement;
  hostFocusTarget?: HTMLElement | null;
  hostFocusHandler?: (event: FocusEvent) => void;
  pressPointerId: number | null = null;
  keyboardActive = false;
  idleWatched = false;
  idleHover: boolean | undefined = undefined;
  // True while a wave may be traveling, so runFrame scans for one only then
  waving = false;
  private activationTarget?: HTMLElement;
  private pressDisabled?: () => boolean;
  activationPointerId: number | null = null;
  cancelPointerClick = false;
  cancelExpiry = 0;
  // Windows it hears droplet-motion-change from, so a document move unsubscribes the right ones
  motionViews: Window[] = [];

  // Base listeners are bound fields, which leaves handleEvent to subclasses

  // A theme or direction change can move the box without a resize the observer would catch
  onThemeChange = (): void => {
    this.textColorCache = undefined;
    this.litGeneration  = -1;
    syncColorPick(this);

    if (this.built) {
      this.applyShape();
      this.onShape();
    }

    this.requestFrame();
  };

  // An in-page reduced-motion preview changes without the OS media query firing
  onMotionChange = (): void => this.requestFrame();

  onWindowResize = (): void => this.applyShape();

  // No preventDefault: the browser only attempts a restore if the event goes unhandled
  onContextLost = (): void => {
    this.contextLost = true;
    this.setAttribute('data-droplet-nocanvas', '');
    engine.drop(this);
    forgetIdle(this);
    this.idleWatched = false;
  };

  // The restored context comes back untransformed
  onContextRestored = (): void => {
    this.contextLost = false;
    this.removeAttribute('data-droplet-nocanvas');
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // A resize during the loss lands here; applyShape skips the repaint on an unchanged size
    this.applyShape();
    this.requestFrame();
  };

  constructor () {
    super();

    this.attachShadow({ mode: 'open', delegatesFocus: isLegacy(this) || (this.constructor as typeof DropletElement).delegatesFocus });
  }

  // Subclass hooks

  styles (): string {
    return '';
  }

  // Interactive markup above the canvas
  content (): string {
    return '<slot></slot>';
  }

  shape (width: number, height: number): Shape {
    return { width, height, radius: Math.min(width, height) / 2 };
  }

  fill (): string {
    const custom = readToken(getComputedStyle(this), 'fill').trim();

    return custom || PALETTE['background-accent']!;
  }

  // Once, after the shadow DOM and canvas exist; wire events here
  onBuilt (): void {}

  onShape (): void {}

  // Return true to keep animating
  frame (dt: number): boolean {
    return this.defaultFrame(dt);
  }

  // fillStyle arrives eased and globalAlpha set
  paintSurface (frame: PainterFrame): void {
    frame.ctx.fill(frame.path);
  }

  // Lifecycle

  connectedCallback (): void {
    if (this.usesResolver) {
      this.connectResolver();
    }

    ensureThemeTokens(this.ownerDocument);
    canonicalizeSize(this);
    syncColorPick(this);

    // A painter disabled by a throw gets one more chance per reconnect
    this.painterFailed = false;

    if (!this.built) {
      this.build();
    }

    // The attribute observer is off while detached, so a tabindex change then lands here
    if (!isLegacy(this)) {
      this.syncTabStops();
    }

    this.observeResize();

    // Any host attribute can restyle, observed or not
    if (!this.attributeObserver) {
      this.attributeObserver = new MutationObserver((records) => {
        this.textColorCache = undefined;

        if (this.pressDisabled?.()) this.cancelPress();

        // A color= expression can lean on inline tokens or classes, so its on-color follows them
        if (this.hasAttribute('color') && records.some((record) => record.attributeName === 'style' || record.attributeName === 'class')) {
          syncColorPick(this);
        }

        if (!isLegacy(this) && records.some((record) => record.attributeName === 'tabindex')) {
          this.syncTabStops();
        }

        this.requestFrame();
      });
      this.attributeObserver.observe(this, { attributes: true });
    }

    window.addEventListener('droplet-theme-change', this.onThemeChange);
    // The runtime dispatches on the owner's window; a page may also dispatch on the one that loaded the library
    const owner = this.ownerDocument.defaultView;
    this.motionViews = owner && owner !== window ? [owner, window] : [window];
    for (const view of this.motionViews) view.addEventListener('droplet-motion-change', this.onMotionChange);
    // Zoom changes the DPR without firing the ResizeObserver
    window.addEventListener('resize', this.onWindowResize, { passive: true });

    this.lightUnsubscribe ??= subscribeLights(this);

    if (this.litLights()) {
      watchRelight(this);
    }

    this.requestFrame();
  }

  // Runs before build, so the first membrane is seeded from the record it keeps
  connectResolver (): void {
    installScopeBridge(this.ownerDocument);

    replayProperties(this, (this.constructor as typeof DropletElement).REPLAYED);
    canonicalizeQualityAttribute(this);
    this.resolve();

    if (!this.scopeUnsubscribe) {
      this.scopeUnsubscribe = onScopeChange(this.ownerDocument, () => this.resolve());
    }
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  disconnectedCallback (): void {
    if (this.body) this.body.flareRamp = null;

    // Capture loss lands on the document, so a press held at removal would block the next one after reinsertion
    if (this.pressPointerId !== null || this.keyboardActive || this.body?.state.pointerActive) {
      this.pressPointerId = null;
      this.keyboardActive = false;
      this.body?.release(false);
    } else if (this.body?.tunedRate) {
      this.body.release(false);
    }
    this.activationPointerId = null;
    this.cancelPointerClick = false;
    clearTimeout(this.cancelExpiry);

    engine.drop(this);

    forgetIdle(this);
    this.idleWatched = false;

    this.scopeUnsubscribe?.();
    this.scopeUnsubscribe = null;

    window.removeEventListener('droplet-theme-change', this.onThemeChange);
    for (const view of this.motionViews) view.removeEventListener('droplet-motion-change', this.onMotionChange);
    this.motionViews = [];
    window.removeEventListener('resize', this.onWindowResize);

    this.lightUnsubscribe?.();
    this.lightUnsubscribe = null;
    forgetRelight(this);

    // A detached control holds no grown canvas, and its reconnect lands on the resting size
    this.shrinkOverhang();

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.attributeObserver) {
      this.attributeObserver.disconnect();
      this.attributeObserver = null;
    }
  }

  get canPaint (): boolean {
    return this.hasContext && !this.contextLost;
  }

  get reducedMotion (): boolean {
    return prefersReducedMotion(this.ownerDocument);
  }

  // SVG overflow is ink overflow in every engine, so the overhang paints but never scrolls an ancestor
  build (): void {
    this.shadowRoot!.innerHTML =
      `<style>${baseStyles}${hostRelink(this.ownerDocument)}${this.styles()}</style>` +
      `<svg class="droplet-overhang" aria-hidden="true"><foreignObject>` +
      `<canvas class="droplet-canvas" part="${(this.constructor as typeof DropletElement).legacyPart ? 'droplet jelly' : 'droplet'}" aria-hidden="true"></canvas>` +
      `</foreignObject></svg>` +
      `<div class="droplet-content">${this.content()}</div>`;

    this.canvas   = this.shadowRoot!.querySelector<HTMLCanvasElement>('.droplet-canvas')!;
    this.overhang = this.shadowRoot!.querySelector<SVGForeignObjectElement>('.droplet-overhang > foreignObject')!;
    this.built    = true;

    const ctx = this.canvas.getContext('2d');

    if (ctx) {
      this.ctx        = ctx;
      this.hasContext = true;

      this.canvas.addEventListener('contextlost', this.onContextLost);
      this.canvas.addEventListener('contextrestored', this.onContextRestored);
    } else {
      this.setAttribute('data-droplet-nocanvas', '');
    }

    this.onBuilt();
  }

  observeResize (): void {
    if (this.resizeObserver) {
      return;
    }

    this.resizeObserver = new ResizeObserver(() => this.applyShape());
    this.resizeObserver.observe(this);

    this.applyShape();
  }

  // Host-local px; an inner `data-droplet-box` element narrows it
  dropletBox (): { width: number; height: number; offsetX: number; offsetY: number; screenX: number; screenY: number } {
    const hostRect = this.getBoundingClientRect();

    // Divides out ancestor transforms, so a body built mid-animation keeps its aspect
    const sx   = this.offsetWidth > 0 ? hostRect.width / this.offsetWidth : 1;
    const sy   = this.offsetHeight > 0 ? hostRect.height / this.offsetHeight : 1;
    const invX = sx > 0.001 ? 1 / sx : 1;
    const invY = sy > 0.001 ? 1 / sy : 1;

    const boxEl = this.shadowRoot!.querySelector('[data-droplet-box]');
    const b     = boxEl ? boxEl.getBoundingClientRect() : hostRect;

    return {
      width:   b.width * invX,
      height:  b.height * invY,
      offsetX: (b.left + b.width / 2 - hostRect.left) * invX,
      offsetY: (b.top + b.height / 2 - hostRect.top) * invY,

      screenX: b.left + b.width / 2,
      screenY: b.top + b.height / 2,
    };
  }

  // Jelly UI 1.1.0's name; library code calls this, so a subclass overriding either name takes effect
  jellyBox (): ReturnType<DropletElement['dropletBox']> {
    return this.dropletBox();
  }

  applyShape (): void {
    if (!this.built || !this.canPaint) {
      return;
    }

    const box = this.jellyBox();

    if (box.width < 1 || box.height < 1) {
      return;
    }

    const shape = this.shape(box.width, box.height);

    this.shapeSize = { width: shape.width, height: shape.height };
    this.boxOffset = { x: box.offsetX, y: box.offsetY };

    // Resizing clears the canvas and rebuilds the membrane, so a sub-pixel reflow must not
    if (!this.sizeCanvas(Math.min(window.devicePixelRatio || 1, 3), !this.body)) {
      return;
    }

    if (!this.body) {
      // Seeded so the membrane is born with its final sample count, not rebuilt after
      const resolved = this.usesResolver ? this.resolution() : null;

      this.body = this.adoptBody(new DropletBody({
        width:  shape.width,
        height: shape.height,
        radius: shape.radius,
        config: resolved ? { ...resolved.config } : this.config,
      }));

      if (resolved) {
        this.seedResolved(this.body, resolved);
      }
    } else {
      this.body.resize(shape.width, shape.height, shape.radius);
    }

    this.onShape();

    // Repaint in this frame, or a fast size transition flashes blank
    this.overflows.clear();

    try {
      this.frame(0);
    } catch (error) {
      console.error(`${LOG_PREFIX} paint error`, error);
    }

    this.settleOverhang();
    this.requestFrame();
  }

  get pad (): number {
    return Math.max((this.constructor as typeof DropletElement).PAD, this.grownPad);
  }

  padCeiling (width: number, height: number, dpr: number): number {
    return Math.min(MAX_OVERHANG, Math.floor((MAX_CANVAS_PX / dpr - Math.max(width, height)) / 2));
  }

  // The pad gives way first, then the backing store's scale, so neither side passes MAX_CANVAS_PX device px
  fitCanvas (width: number, height: number, pad: number, dpr: number): { pad: number; scale: number } {
    const side = Math.max(width, height);
    const fit  = Math.max(0, Math.min(pad, Math.floor((MAX_CANVAS_PX / dpr - side) / 2)));

    return { pad: fit, scale: Math.min(dpr, MAX_CANVAS_PX / Math.max(1, side + fit * 2)) };
  }

  // dpr is the display's; true when it reallocated the canvas
  sizeCanvas (dpr: number, force = false): boolean {
    const { width, height } = this.shapeSize;
    const { pad, scale }    = this.fitCanvas(width, height, this.pad, dpr);

    this.deviceDpr = dpr;

    if (this.grownPad > pad) {
      this.grownPad = pad > (this.constructor as typeof DropletElement).PAD ? pad : 0;
    }

    const cssW    = width + pad * 2;
    const cssH    = height + pad * 2;
    const pxW     = Math.max(1, Math.round(cssW * scale));
    const pxH     = Math.max(1, Math.round(cssH * scale));
    // The uncapped size, so a capped canvas follows its shape while a sub-pixel reflow stays put
    const wanted  = `${Math.round(cssW * dpr)}x${Math.round(cssH * dpr)}@${scale}`;
    const realloc = force || this.canvas.width !== pxW || this.canvas.height !== pxH || wanted !== this.canvasSize;

    this.canvasSize = wanted;

    if (realloc) {
      this.dpr  = scale;
      this.cssW = cssW;
      this.cssH = cssH;

      this.canvas.style.width  = `${this.cssW}px`;
      this.canvas.style.height = `${this.cssH}px`;
    }

    // Repositioning never clears the canvas; SVG user units are the host's CSS px, origin at its padding box
    this.overhang.setAttribute('x',      String(this.boxOffset.x - this.cssW / 2));
    this.overhang.setAttribute('y',      String(this.boxOffset.y - this.cssH / 2));
    this.overhang.setAttribute('width',  String(this.cssW));
    this.overhang.setAttribute('height', String(this.cssH));

    // Positions read before this move are stale for point lights and regions
    this.lightRects = new WeakMap();

    if (!realloc) {
      return false;
    }

    this.canvas.width  = pxW;
    this.canvas.height = pxH;

    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);

    return true;
  }

  // The engine's entry: frame(), then a same-frame repaint into a grown canvas when an outline neared its edge
  runFrame (dt: number): boolean {
    // A plain jelly-* body keeps Jelly UI 1.1.0's step: the time since the wake, however short
    if (this.wakeDt !== undefined && this.body?.tunedRate) dt = Math.max(dt, this.wakeDt);

    this.overflows.clear();
    this.paintedBodies.clear();

    const stepped = this.body?.stepCount;
    let keep: boolean;

    // Reduced motion stills a traveling wave as well as blocking new launches
    if (this.waving) {
      const targets = this.waveTargets();

      if (this.reducedMotion) {
        for (const { body } of targets) body.stopWave();
      }

      // A body nobody steps holds its wave frozen until it's stopped
      if (this.body?.waveActive && !targets.some(({ body }) => body === this.body)) {
        this.body.stopWave();
      }

      this.waving = targets.some(({ body }) => body.waveActive);
    }

    // The engine drops a control whose frame throws, so its idle slot goes back to the queue first
    try {
      keep = this.frame(dt);
    } catch (error) {
      forgetIdle(this);
      this.idleWatched = false;
      throw error;
    }

    const crowded = this.overflows.size > 0;
    // After frame(), and only when it stepped and painted this.body; a thumb-only or SVG mode would bank the impulses
    const idling  = this.idleStep(dt, !!this.body && this.body.stepCount !== stepped && this.paintedBodies.has(this.body));

    this.settleOverhang();

    // Resting motion alone never holds a grown canvas open
    const body = this.body;
    const busy = keep && !(idling && !crowded && body && !body.state.pointerActive && !body.waveActive);

    this.deferrable = !!body?.tunedRate && idling && !busy && !this.colorEasing && !this.lightMoving;

    if (busy || this.colorEasing || this.lightMoving) {
      clearTimeout(this.shrinkTimer);
      this.shrinkTimer = 0;
    } else if (this.overhangGrown() && !this.shrinkTimer) {
      this.shrinkTimer = window.setTimeout(() => this.shrinkOverhang(true), OVERHANG_SHRINK_DELAY);
    }

    return keep || idling;
  }

  // True when the feel asks for resting motion; on screen, motion, and the budget are checked after
  idleConfigured (): boolean {
    return (this.body?.config.idleRipple ?? 0) > 0 && this.isConnected && this.usesResolver && !isLegacy(this)
      && this.idle !== 'none' && this.resolution().quality !== 'low';
  }

  // True while it holds the engine awake; its impulses land in the next step
  idleStep (dt: number, integrated: boolean): boolean {
    const idling = this.idleAdvance(dt, integrated);

    // A flare left rising when resting motion stops would hold the body awake with nothing to finish it
    if (!idling && this.body) this.body.flareRamp = null;

    return idling;
  }

  idleAdvance (dt: number, integrated: boolean): boolean {
    // A body parked by reduced motion stays watched, so restored motion wakes it; one never stepped is never watched
    if (!this.idleConfigured() || (!integrated && !(this.reducedMotion && this.stepsBody()))) {
      if (this.idleWatched) {
        forgetIdle(this);
        this.idleWatched = false;
      }

      return false;
    }

    if (!this.idleWatched) {
      watchIdle(this);
      this.idleWatched = true;
      this.wireIdleHover();
    }

    // A queued control keeps its place in line
    if (this.reducedMotion) {
      releaseIdle(this);
      return false;
    }

    if (!claimIdle(this)) {
      return false;
    }

    this.body!.idle(dt, this.idleHover ? IDLE_HOVER : 1);

    // A flare launches a rim wave, which reduced motion has to find
    this.waving ||= this.body!.waveActive;

    return true;
  }

  // Touch fires pointerleave on lift, but a tap is no hover, so only mouse and pen count
  wireIdleHover (): void {
    if (this.idleHover !== undefined) {
      return;
    }

    this.idleHover = false;
    this.addEventListener('pointerenter', (event) => { this.idleHover = event.pointerType !== 'touch'; });
    this.addEventListener('pointerleave', () => { this.idleHover = false; });
  }

  // One grow and repaint per call, so a canvas held at its ceiling can't loop
  settleOverhang (): void {
    let grew = false;

    for (const [ctx, need] of this.overflows) {
      grew = this.growCanvas(ctx, need) || grew;
    }

    this.overflows.clear();

    if (grew) {
      this.repaint();
      this.overflows.clear();
    }
  }

  // need is CSS px past the edge; a subclass with a second canvas grows that one and returns true
  growCanvas (ctx: CanvasRenderingContext2D, need: number): boolean {
    if (ctx !== this.ctx) {
      return false;
    }

    const pad  = this.pad;
    const next = this.nextOverhang(pad, need, this.padCeiling(this.shapeSize.width, this.shapeSize.height, this.deviceDpr));

    if (next <= pad) {
      return false;
    }

    this.grownPad = next;

    return this.sizeCanvas(this.deviceDpr);
  }

  // Geometric steps, so a swelling press reallocates a few times, not every frame
  nextOverhang (pad: number, need: number, ceiling = MAX_OVERHANG): number {
    return Math.min(ceiling, MAX_OVERHANG, Math.ceil(Math.max(pad + need + 16, pad * 1.5) / 16) * 16);
  }

  overhangGrown (): boolean {
    return this.grownPad > 0;
  }

  shrinkOverhang (paint = false): void {
    clearTimeout(this.shrinkTimer);
    this.shrinkTimer = 0;

    if (!this.overhangGrown() || !this.built || !this.canPaint) {
      return;
    }

    if (this.shrinkCanvases() && paint) {
      this.repaint();
      this.settleOverhang();
    }
  }

  // True when it reallocated a canvas; a subclass with a second canvas shrinks that one too
  shrinkCanvases (): boolean {
    if (this.grownPad === 0) {
      return false;
    }

    this.grownPad = 0;

    return this.sizeCanvas(this.deviceDpr);
  }

  repaint (): void {
    const restore = holdPhysics(new Set([...this.paintedBodies, ...(this.body ? [this.body] : []), ...this.extraBodies.keys()]));

    this.overflows.clear();
    this.frameDt = 0;

    try {
      this.frame(0);
    } catch (error) {
      console.error(`${LOG_PREFIX} paint error`, error);
    } finally {
      restore();
    }
  }

  // For a shape change that keeps the box size, where applyShape early-returns
  reshapeMembrane (): void {
    if (!this.built || !this.body) {
      return;
    }

    const box = this.jellyBox();

    if (box.width < 1 || box.height < 1) {
      return;
    }

    const next = this.shape(box.width, box.height);

    this.body.resize(next.width, next.height, next.radius);
    this.requestFrame();
  }

  // Rendering

  clearCanvas (): void {
    if (!this.canPaint) {
      return;
    }

    this.ctx.clearRect(0, 0, this.cssW, this.cssH);
  }

  paintBody (body: DropletBody, options: PaintOptions = {}): void {
    if (!this.canPaint) {
      return;
    }

    const {
      fill   = this.fill(),
      cx     = 0,
      cy     = 0,
      alpha  = 1,
      ctx    = this.ctx,
      cssW   = this.cssW,
      cssH   = this.cssH,
      ring   = null,
      scaleX = 1,
      scaleY = 1,
      border = null,

      // A post-projection deform the physics shouldn't carry
      warp   = null,

      // Bodies painted in one frame pass distinct easeKeys so their colors don't share a track
      ease    = true,
      easeKey = 'body',
    } = options;

    // Ring and border stay exact
    const surface = ease ? this.easeColor(easeKey, fill, this.frameDt || 0) : fill;

    const centerX = cssW / 2 + cx;
    const centerY = cssH / 2 + cy;
    const project: (point: SurfacePoint) => SurfacePoint = warp
      ? (point) => warp(body.projectPoint(point))
      : (point) => body.projectPoint(point);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(centerX, centerY);
    ctx.rotate(body.state.rotateZ);

    if (scaleX !== 1 || scaleY !== 1) {
      ctx.scale(scaleX, scaleY);
    }

    this.paintedBodies.add(body);

    if (ring) {
      const ringPoints = body.getSurfacePoints(ring.gap + ring.width / 2).map(project);

      this.noteReach(ctx, ringPoints, ring.width / 2, cssW);
      traceSmoothPath(ctx, ringPoints);
      ctx.lineWidth   = ring.width;
      ctx.strokeStyle = ring.color;
      ctx.lineJoin    = 'round';
      ctx.stroke();
    }

    const points = body.getSurfacePoints().map(project);

    this.noteReach(ctx, points, border ? border.width / 2 : 0, cssW);

    const frame = buildFrame({
      ctx,
      points,
      resting: body.isResting(),
      dpr:     ctx === this.ctx || cssW <= 0 ? this.dpr : ctx.canvas.width / cssW,
      width:   cssW,
      height:  cssH,
    });

    ctx.fillStyle = surface;

    const lights = this.litLights();

    // A lit surface is painted entirely by paintLit, so the painter and matte fill sit out here
    const isolate = lights !== null;

    let painted = isolate;

    if (!isolate && !this.painterFailed) {
      // A custom painter must not leak state into the border pass, another body, or the next frame
      ctx.save();

      try {
        this.warnIfAsync(this.paintSurface(frame));
        painted = true;
      } catch (error) {
        this.painterFailed = true;
        console.error(`${LOG_PREFIX} painter error`, error);
      } finally {
        ctx.restore();
      }
    }

    // Outside the save/restore, so a failed painter's half-applied clip can't distort the matte fill
    if (!painted) {
      ctx.fill(frame.path);
    }

    if (lights) {
      // The cached sheen slides with the press tilt, inside AREA_PAD so it covers the outline
      const lean  = SHEEN_SHIFT * body.config.axisDepth / DEFAULT_CONFIG.axisDepth;
      const sheen = { x: clamp(-body.state.tiltY * lean, 1 - AREA_PAD, AREA_PAD - 1), y: clamp(-body.state.tiltX * lean, 1 - AREA_PAD, AREA_PAD - 1) };
      const place = { centerX, centerY, cssW, cssH, rotation: body.state.rotateZ, scaleX, scaleY, sheen };

      this.paintLit(ctx, frame.path, frame.points, lights, surface, place, (target) => {
        target.fillStyle = surface;

        if (this.painterFailed) {
          target.fill(frame.path);
          return;
        }

        target.save();

        try {
          this.warnIfAsync(this.paintSurface(Object.freeze({ ...frame, ctx: target })));
        } catch (error) {
          this.painterFailed = true;
          console.error(`${LOG_PREFIX} painter error`, error);
          target.restore();
          target.save();
          target.fill(frame.path);
        } finally {
          target.restore();
        }
      }, !isolate, this.painterFailed || this.paintSurface === DropletElement.prototype.paintSurface, body);
    }

    if (border) {
      ctx.lineWidth   = border.width;
      ctx.strokeStyle = border.color;
      ctx.lineJoin    = 'round';
      ctx.stroke(frame.path);
    }

    ctx.restore();
  }

  // points are in ctx's current space; records the CSS px the curve, half its stroke, and OVERHANG_MARGIN need past the edge
  noteReach (ctx: CanvasRenderingContext2D, points: ReadonlyArray<{ x: number; y: number }>, stroke: number, cssW: number): void {
    const m    = ctx.getTransform();
    const w    = ctx.canvas.width;
    const h    = ctx.canvas.height;
    const unit = cssW > 0 ? w / cssW : 1;
    const n    = points.length;

    // Control points can overshoot the samples, so bound them the way innerBox() does
    const t = DEFAULT_CONFIG.curveTension / 6;

    let slack = Infinity;

    const reach = (x: number, y: number): void => {
      const px = m.a * x + m.c * y + m.e;
      const py = m.b * x + m.d * y + m.f;

      slack = Math.min(slack, px, w - px, py, h - py);
    };

    for (let i = 0; i < n; i++) {
      const p0 = points[(i - 1 + n) % n]!;
      const p1 = points[i]!;
      const p2 = points[(i + 1) % n]!;
      const p3 = points[(i + 2) % n]!;

      reach(p1.x, p1.y);
      reach(p1.x + (p2.x - p0.x) * t, p1.y + (p2.y - p0.y) * t);
      reach(p2.x - (p3.x - p1.x) * t, p2.y - (p3.y - p1.y) * t);
    }

    const widest = Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)) / unit;
    const need   = OVERHANG_MARGIN + stroke * widest - slack / unit;

    if (need > 0) {
      this.overflows.set(ctx, Math.max(need, this.overflows.get(ctx) ?? 0));
    }
  }

  // Light service hooks: light/index.ts measures every control before any repaints

  lightCanvases (): HTMLCanvasElement[] {
    return this.canvas ? [this.canvas] : [];
  }

  // A hidden canvas measures as an empty rect, which says nothing about where it will paint
  measureLight (): void {
    for (const canvas of this.lightCanvases()) {
      const rect = canvas.isConnected ? canvas.getBoundingClientRect() : null;

      if (rect && rect.width > 0 && rect.height > 0) {
        this.lightRects.set(canvas, rect);
      } else {
        this.lightRects.delete(canvas);
      }
    }
  }

  // A control whose light barely moved keeps sleeping, so a scene can push light every frame
  lightsChanged (): void {
    this.litGeneration = -1;

    const lights = this.litLights();

    // Point lights and regions care where the control sits, so a scroll counts
    const where = lights?.some(anchored)
      ? this.lightCanvases().map((canvas) => {
        const rect = this.lightRects.get(canvas);

        return rect ? `${Math.round(rect.left)},${Math.round(rect.top)}` : '';
      }).join(';')
      : '';

    // The cap and sheen pair come from the lights that reach the control; an unmeasured canvas counts as partly reached
    let capped = '';

    if (lights) {
      const rects = this.lightCanvases().map((canvas) => this.lightRects.get(canvas));
      const reach = lights.filter((light) => !light.region || rects.some((rect) => !rect || overlaps(light.region!, rect)));

      capped = capKey(reach, reach.some((light) => light.kind !== 'ambient' && light.region && rects.some((rect) => !rect || !covers(light.region!, rect))));
    }

    const signature = `${lightSignature(lights, true)}@${where}#${capped}${lights === PLAIN_LIGHTS ? '#plain' : ''}`;

    if (signature === this.litSignature) {
      return;
    }

    this.litSignature = signature;
    relight(this);
  }

  // null paints as unlit; a material's default rig stands in on a page with no lights
  litLights (): readonly Light[] | null {
    const generation = lightGeneration();

    if (this.litGeneration !== generation) {
      this.litGeneration = generation;

      const page = this.isConnected ? lightsFor(this) : null;

      this.litCache = page === null && this.materialRecordCache.defaultLight ? defaultRig(isRTL(this)) : page;
    }

    if (this.litCache && this.litCache.length > 0) return this.litCache;

    if (plainPending(this)) return PLAIN_LIGHTS;

    noteUnlit(this);

    return null;
  }

  materialText (): RGB | null {
    if (!(this.constructor as typeof DropletElement).textOnFill) {
      return null;
    }

    // The label token where a control sets one, else the inherited text color
    if (this.textColorCache === undefined) {
      this.textColorCache = this.shadowRoot ? rgbOf(this.resolveColor('var(--jelly-label, var(--droplet-label, currentColor))')) : null;
    }

    return this.textColorCache;
  }

  // With painted false, redraw draws the body; solid says it only fills path with surface; points are in ctx's current space
  paintLit (
    ctx: CanvasRenderingContext2D,
    path: Path2D,
    points: ReadonlyArray<{ x: number; y: number }>,
    lights: readonly Light[],
    surface: string,
    place: { centerX: number; centerY: number; cssW: number; cssH: number; rotation: number; scaleX: number; scaleY: number; sheen?: { x: number; y: number } },
    redraw: (target: CanvasRenderingContext2D) => void,
    painted = true,
    solid = false,
    owner: object | null = null,
    extra: readonly string[] = [],
  ): void {
    if (!points.length) {
      if (!painted) redraw(ctx);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const point of points) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }

    const bounds: Bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };

    const { centerX, centerY, cssW, cssH, rotation, scaleX, scaleY } = place;

    const positional = lights.some(anchored);
    const canvas     = 'getBoundingClientRect' in ctx.canvas ? ctx.canvas as HTMLCanvasElement : null;

    let rect = canvas ? this.lightRects.get(canvas) : undefined;

    if (!rect && positional && canvas) {
      const measured = canvas.getBoundingClientRect();

      if (measured.width > 0 && measured.height > 0) {
        rect = measured;
        this.lightRects.set(canvas, rect);
      }
    }

    // Canvas CSS px to viewport px per axis (an ancestor transform can scale the canvas)
    const unitX = rect && cssW > 0 ? rect.width / cssW : 1;
    const unitY = rect && cssH > 0 ? rect.height / cssH : 1;
    const cos   = Math.cos(rotation);
    const sin   = Math.sin(rotation);
    const bx    = (bounds.x + bounds.w / 2) * scaleX;
    const by    = (bounds.y + bounds.h / 2) * scaleY;
    const hw    = (bounds.w / 2) * scaleX;
    const hh    = (bounds.h / 2) * scaleY;
    const vx    = (rect?.left ?? 0) + (centerX + cos * bx - sin * by) * unitX;
    const vy    = (rect?.top ?? 0) + (centerY + sin * bx + cos * by) * unitY;
    const ex    = (Math.abs(cos) * hw + Math.abs(sin) * hh) * unitX;
    const ey    = (Math.abs(sin) * hw + Math.abs(cos) * hh) * unitY;
    const box   = { left: vx - ex, right: vx + ex, top: vy - ey, bottom: vy + ey };

    const everywhere: Light[] = [];
    const zones = new Map<string, { region: ResolvedRegion; lights: Light[] }>();

    for (const light of lights) {
      const region = light.region;

      if (!region || covers(region, box)) {
        everywhere.push(light);
        continue;
      }

      if (!overlaps(region, box)) continue;

      const key  = regionKey(region);
      const zone = zones.get(key) ?? { region, lights: [] };

      zone.lights.push(light);
      zones.set(key, zone);
    }

    // The center zone paints unmasked when the others cover the rest, so complementary regions meet seamlessly
    let baseKey: string | null = null;

    for (const [key, zone] of zones) {
      const others = [...zones.values()].filter((other) => other !== zone).map((other) => other.region);

      if (contains(zone.region, vx, vy) && remainderCovered(zone.region, others, box)) {
        baseKey = key;
        break;
      }
    }

    // With easing off a raw token or keyword arrives, so its alpha is resolved
    const opacity  = this.rgbaTuple(surface)[3];
    const fill     = rgbOf(surface);
    const material = this.materialRecordCache;

    const gloss    = this.glossKnob;
    const text     = this.materialText();

    let hold: Light | null = null;

    if (flashGuarded(lights)) {
      const fills   = [fill, ...extra.map(rgbOf)];
      // The painter's local frame, so the samples see the rotated body's gradients
      const box     = {
        x: vx, y: vy, ex: bounds.w / 2, ey: bounds.h / 2, rotation,
        toView: [unitX * cos * scaleX, -unitX * sin * scaleY, unitY * sin * scaleX, unitY * cos * scaleY] as const,
      };
      const grid    = sampleGrid(cssW * unitX, cssH * unitY, fills.length);
      const sampler = surfaceSampler(fills, text, lights, material, gloss, box, grid);
      const plainly = (): number[] => surfaceSampler(fills, text, [], material, gloss, box, grid).levels(1);
      const gate    = surfaceGate(this, owner ?? this, grid, this.ownerDocument, performance.now(), plainly);
      const full    = sampler.levels(1);
      const asked   = gate.check(full);

      let gain    = 1;
      let only: number | undefined;
      let showing = full;

      if (!asked.ok) {
        relightAfter(this, asked.wait);

        // Side-light shadow brightens as gain falls, so a bisected gain can miss; the last held gain, then 0, back it up
        const search = (mask?: number): number | null => {
          const fits = (g: number): boolean => gate.check(sampler.levels(g, mask)).ok;

          // A hold keeps its gain until a slot frees, which spares the search and can't oscillate
          if (mask === undefined && gate.gain < 1 && fits(gate.gain)) return gate.gain;

          let lo = 0;
          let hi = 1;

          for (let i = 0; i < 10; i++) {
            const mid = (lo + hi) / 2;

            if (fits(mid)) lo = mid;
            else hi = mid;
          }

          return [lo, gate.gain, 0].find(fits) ?? null;
        };

        // Lights that reach held points only dim alone, so the rest of the surface keeps its light
        let alone = 0;

        lights.forEach((_, i) => {
          const bit = 1 << i;

          if (sampler.masks.some((mask) => mask & bit) && sampler.masks.every((mask, p) => !(mask & bit) || asked.blocked[p])) alone |= bit;
        });

        const part = alone ? search(alone) : null;

        if (part !== null) {
          gain = part;
          only = alone;
        } else {
          gain = search() ?? 0;
        }

        showing = sampler.levels(gain, only);
      }

      gate.record(showing, only === undefined ? gain : 1, lights === PLAIN_LIGHTS, gain < 1);

      if (gain < 1) {
        const dimmed = new Set(lights.filter((_, i) => only === undefined || only & (1 << i)));
        const dim    = (list: Light[]): Light[] => list.map((light) => (dimmed.has(light) ? Object.freeze({ ...light, intensity: light.intensity * gain }) : light));

        everywhere.splice(0, everywhere.length, ...dim(everywhere));

        for (const zone of zones.values()) zone.lights = dim(zone.lights);

        if (only === undefined) hold = normalizeLight({ kind: 'ambient', intensity: gain, id: '~hold' });
      }

      // A plain transition that lands draws as unlit does, so its last frame matches the unlit path exactly
      if (lights === PLAIN_LIGHTS && gain === 1) {
        if (!painted) redraw(ctx);
        return;
      }
    }

    // The painting space to viewport px, so caustics run continuously across controls
    const toViewport = new DOMMatrix()
      .translateSelf(rect?.left ?? 0, rect?.top ?? 0)
      .scaleSelf(unitX, unitY)
      .translateSelf(centerX, centerY)
      .rotateSelf((rotation * 180) / Math.PI)
      .scaleSelf(scaleX, scaleY);
    const still = this.reducedMotion;
    const time  = still ? 0 : performance.now() / 1000;

    const shadingFor = (zoneLights: Light[]): Shaded => {
      const seen = incidences(zoneLights, vx, vy, rotation);

      return { shading: shade(fill, text, seen.ambient, seen.lights, material), ambient: seen.ambient, caustics: causticsOf(zoneLights) };
    };

    const shadeInto = (target: CanvasRenderingContext2D, zoneLights: Light[], phase: ShadePhase = 'all', known: Shaded | null = null): void => {
      if (!zoneLights.length) return;

      const { shading, ambient, caustics } = known ?? shadingFor(zoneLights);

      if (caustics.length && !still && phase !== 'fixed') this.lightMoving = true;

      target.save();
      paintShading(target, path, bounds, shading, material, gloss, { points, fill, toViewport, time, ambient, caustics }, phase);
      target.restore();
    };

    const device = ctx.getTransform();
    const pxW    = ctx.canvas.width;
    const pxH    = ctx.canvas.height;
    const area   = deviceArea(device, bounds, pxW, pxH);

    if (area.w <= 0 || area.h <= 0) {
      if (!painted) redraw(ctx);
      return;
    }

    // A blend over a partly covered pixel paints its neutral color (screen's black, multiply's white) into
    // the uncovered part, a fringe on every edge; so light shades an opaque copy that takes its alpha back
    const faint = ctx.globalAlpha < 0.999 || opacity < 1;
    const plain = solid && !faint;

    // A wobbling or sliding body under steady light reuses its shading, stretched; only the live layers repaint
    const cachedShade = (key: object, zoneLights: Light[]): ShadeEntry | null => {
      const scale = Math.hypot(device.a, device.b) || 1;
      const sig   = [
        surface, text?.join(',') ?? '', material.diffuse, material.specular, material.sharpness, material.rim, gloss,
        lightSignature(zoneLights, true), capKey(zoneLights), Math.round(rotation * 100), Math.round(scale * 20),
        zoneLights.some((light) => light.kind === 'point') ? `${Math.round(vx / 2)},${Math.round(vy / 2)}` : '',
      ].join('|');

      const entry   = shadeCaches.get(key);
      const stretch = entry ? Math.max(Math.abs(bounds.w / entry.bounds.w - 1), Math.abs(bounds.h / entry.bounds.h - 1)) : Infinity;
      const now     = performance.now();

      // The body's layout size, which a resize sets exactly and the outline's ripple or wave never moves
      const layout  = key as { width?: number; height?: number };
      const layoutW = layout.width ?? bounds.w;
      const layoutH = layout.height ?? bounds.h;

      if (entry && (layoutW !== entry.seenW || layoutH !== entry.seenH)) {
        entry.changedAt = now;
        entry.seenW = layoutW;
        entry.seenH = layoutH;
      }

      const running = !!entry && now - entry.changedAt < SHADE_SETTLE;
      const pending = !!entry && (layoutW !== entry.shadedW || layoutH !== entry.shadedH);

      if (entry && entry.key === sig && stretch < (running ? RUN_STRETCH : SHADE_STRETCH) && (running || !pending)) {
        // Awake until the size holds, so the settled frame re-shades at the size it landed on
        if (pending) this.lightMoving = true;

        return entry;
      }

      const boxW   = bounds.w + 2 * AREA_PAD;
      const boxH   = bounds.h + 2 * AREA_PAD;
      const canvas = entry?.canvas ?? ctx.canvas.ownerDocument.createElement('canvas');
      const w      = Math.max(1, Math.ceil(boxW * scale));
      const h      = Math.max(1, Math.ceil(boxH * scale));

      if (canvas.width !== w)  canvas.width  = w;
      if (canvas.height !== h) canvas.height = h;

      const c = canvas.getContext('2d');

      if (!c) return null;

      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.clearRect(0, 0, w, h);
      c.setTransform(w / boxW, 0, 0, h / boxH, -(bounds.x - AREA_PAD) * (w / boxW), -(bounds.y - AREA_PAD) * (h / boxH));
      c.fillStyle = surface;
      c.fillRect(bounds.x - AREA_PAD, bounds.y - AREA_PAD, boxW, boxH);

      const known = shadingFor(zoneLights);

      shadeInto(c, zoneLights, 'fixed', known);

      // Decided once per entry: the stretch stays under RUN_STRETCH until the next rebuild, so the path never flips mid-run
      const reach  = 1 + RUN_STRETCH + 0.01;
      const liveOk = w * reach <= LIVE_SIDE && h * reach <= LIVE_SIDE && w * h * reach * reach <= LIVE_PIXELS;
      const live   = liveOk ? entry?.live ?? null : null;

      if (entry?.live && !live) {
        entry.live.width  = 0;
        entry.live.height = 0;
      }

      const fresh: ShadeEntry = {
        key: sig, canvas, bounds: { ...bounds }, ...known,
        live, liveOk, liveKey: '', liveW: 0, liveH: 0, liveTouched: now,
        shadedW: layoutW, shadedH: layoutH, seenW: layoutW, seenH: layoutH, changedAt: entry?.changedAt ?? -Infinity,
      };

      if (entry) liveLayers.delete(entry);
      if (live) liveLayers.add(fresh);

      shadeCaches.set(key, fresh);

      return fresh;
    };

    const lit        = baseKey ? [...everywhere, ...zones.get(baseKey)!.lights] : everywhere;
    const baseLights = lit.length || !hold ? lit : [hold];
    const zoned      = rect !== undefined && zones.size > (baseKey ? 1 : 0);
    const cached     = plain && !painted && !zoned && owner && baseLights.length ? cachedShade(owner, baseLights) : null;

    // One opaque, pre-shaded draw through the outline's clip: no blend touches an edge pixel, and a second draw
    // would apply the edge coverage twice. Not a pattern: a per-frame pattern from the live canvas stalls Firefox 90–270 ms
    if (cached) {
      const w     = cached.canvas.width;
      const h     = cached.canvas.height;
      const boxW  = bounds.w + 2 * AREA_PAD;
      const boxH  = bounds.h + 2 * AREA_PAD;
      const now   = performance.now();
      const scale = Math.hypot(device.a, device.b) || 1;

      // The live layers redraw only when the outline moves (or caustics play), so a resting body is one draw
      const moving = cached.caustics.length > 0 || material.rim > 0 || material.glint > 0 || material.transmission > 0 || material.meniscus > 0;

      // While a resize runs, a layer stretched past SHARP_STRETCH is built at the outline's size
      const fitW  = Math.max(1, Math.ceil(boxW * scale));
      const fitH  = Math.max(1, Math.ceil(boxH * scale));
      const sizing = now - cached.changedAt < SHADE_SETTLE || cached.shadedW !== cached.seenW || cached.shadedH !== cached.seenH;
      // Only a resize takes that route: a wobble keeps the cached size, which measures cheaper in Chromium and WebKit
      const nearW  = Math.abs(fitW / w - 1) < SHARP_STRETCH;
      const nearH  = Math.abs(fitH / h - 1) < SHARP_STRETCH;
      const exact  = !sizing || (nearW && nearH);
      // Firefox resamples a canvas scaled on both axes per pixel (1.6–2.1 ms at 1369 × 803) and on one in 0.3–0.45 ms, so a near axis keeps the cache's size
      const liveW = exact || nearW ? w : fitW;
      const liveH = exact || nearH ? h : fitH;

      const sheenX = place.sheen?.x ?? 0;
      const sheenY = place.sheen?.y ?? 0;

      let block: HTMLCanvasElement | null = cached.canvas;
      let blockW = w;
      let blockH = h;

      // A frame that reuses the caustics keeps the engine awake for the next one
      if (cached.caustics.length && !still) this.lightMoving = true;

      if (moving) {
        block = cached.liveOk ? this.liveLayer(cached, liveW, liveH, exact, !sizing, now, (lc) => {
          lc.setTransform(liveW / boxW, 0, 0, liveH / boxH, -(bounds.x - AREA_PAD) * (liveW / boxW), -(bounds.y - AREA_PAD) * (liveH / boxH));
          shadeInto(lc, baseLights, 'live', cached);
        }, [
          `${material.glint},${material.transmission},${material.meniscus}`,
          points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 12)) === 0).map((p) => `${Math.round(p.x * 4)},${Math.round(p.y * 4)}`).join(';'),
          `${Math.round(bounds.x)},${Math.round(bounds.y)},${Math.round(bounds.w)},${Math.round(bounds.h)}`,
          cached.caustics.length ? `${Math.round(toViewport.e)},${Math.round(toViewport.f)},${still ? '' : Math.round(time * 30)}` : '',
          `${Math.round(sheenX * 4)},${Math.round(sheenY * 4)}`,
        ].join('#'), sheenX * liveW / boxW, sheenY * liveH / boxH) : null;

        blockW = cached.liveW;
        blockH = cached.liveH;
      }

      if (block) {
        // Firefox's software canvas filters a fractionally placed image per pixel; near its cached size,
        // or stretched with nothing crisp in it, unfiltered sampling stays within half a pixel
        const axisAligned = Math.abs(device.b) < 1e-6 && Math.abs(device.c) < 1e-6;
        const near        = Math.abs(device.a * boxW / blockW - 1) < SHARP_STRETCH && Math.abs(device.d * boxH / blockH - 1) < SHARP_STRETCH;
        // Mirrors paintShading's live phase in material/index.ts
        const rimOnly     = !cached.caustics.length && !material.glint && !material.transmission && !material.meniscus;

        const stretched = axisAligned && !near && rimOnly && block !== cached.canvas && points.length >= 3;
        const probe = stretched ? bandProbeFor(ctx.canvas, this, material) : null;

        if (probe?.band) {
          const inner = innerBox(points, bounds, BAND_MARGIN);

          if (inner && presentBanded(ctx, block, blockW, blockH, device, path, bounds.x - AREA_PAD, bounds.y - AREA_PAD, boxW, boxH, inner)) {
            return;
          }
        }

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.clip(path);

        if (axisAligned && (near || block === cached.canvas)) {
          ctx.imageSmoothingEnabled = false;
        }

        // A live layer took the sheen under its rim; the bare cache slides whole
        const slide = block === cached.canvas;
        const sampling = probe !== null && probe.band === undefined;
        const start = sampling ? performance.now() : 0;

        ctx.drawImage(block, 0, 0, blockW, blockH, bounds.x - AREA_PAD + (slide ? sheenX : 0), bounds.y - AREA_PAD + (slide ? sheenY : 0), boxW, boxH);
        const elapsed = sampling ? performance.now() - start : 0;
        ctx.restore();

        if (sampling) recordBandProbe(probe, elapsed);
        return;
      }
    }

    const work  = scratchFor(0, area, device);

    if (!work) {
      if (!painted) redraw(ctx);
      return;
    }

    const base = (target: CanvasRenderingContext2D): void => {
      // A plain fill needs no edge at all: the mask cuts the shape out of an opaque block
      if (plain) {
        target.fillStyle = surface;
        target.fillRect(bounds.x - AREA_PAD, bounds.y - AREA_PAD, bounds.w + 2 * AREA_PAD, bounds.h + 2 * AREA_PAD);
        return;
      }

      if (faint) {
        redraw(target);
        thicken(target, area);
        return;
      }

      // Opaque but not plain: dilate, then draw the original over it
      const m = target.getTransform();

      for (const [dx, dy] of DILATE) {
        target.setTransform(m.a, m.b, m.c, m.d, m.e + dx, m.f + dy);
        redraw(target);
      }

      target.setTransform(m);
    };

    base(work);
    shadeInto(work, baseLights);

    if (rect && zoned) {
      const dprX  = cssW > 0 ? pxW / cssW : 1;
      const dprY  = cssH > 0 ? pxH / cssH : 1;
      const parts = [...zones.entries()];

      // Every non-base zone gets a pass, then overlaps one size at a time, so larger overlaps paint over their zones
      type Pass = { region: ResolvedRegion; lights: Light[]; last: number };

      const passes: Pass[] = [];

      let level: Pass[] = parts.map(([, zone], i) => ({ region: zone.region, lights: zone.lights, last: i }));

      level.forEach((pass, i) => {
        if (parts[i]![0] !== baseKey) passes.push(pass);
      });

      while (level.length && passes.length < MAX_ZONE_PASSES) {
        const next: Pass[] = [];

        for (const pass of level) {
          for (let i = pass.last + 1; i < parts.length && passes.length < MAX_ZONE_PASSES; i++) {
            const shared = meet(pass.region, parts[i]![1].region);

            if (!shared || !overlaps(shared, box)) continue;

            const grown = { region: shared, lights: [...pass.lights, ...parts[i]![1].lights], last: i };

            next.push(grown);
            passes.push(grown);
          }
        }

        level = next;
      }

      for (const pass of passes) {
        const side = scratchFor(1, area, device);

        if (!side) break;

        side.globalAlpha = work.globalAlpha;

        base(side);
        shadeInto(side, [...everywhere, ...pass.lights]);

        // The mask works in this canvas's CSS px, not viewport px
        const r = pass.region;

        side.setTransform(dprX, 0, 0, dprY, -area.x, -area.y);
        side.globalAlpha = 1;
        maskRegion(side, {
          top:     (r.top - rect.top) / unitY,
          bottom:  (r.bottom - rect.top) / unitY,
          left:    (r.left - rect.left) / unitX,
          right:   (r.right - rect.left) / unitX,
          feather: (2 * r.feather) / (unitX + unitY),
        }, cssW, cssH);

        work.save();
        work.setTransform(1, 0, 0, 1, 0, 0);
        work.globalAlpha = 1;
        work.globalCompositeOperation = 'source-over';
        work.drawImage(side.canvas, 0, 0, area.w, area.h, 0, 0, area.w, area.h);
        work.restore();
      }
    }

    // An unpainted body takes back its alpha map (coverage, fill alpha, and the body's alpha)
    if (!painted) {
      work.save();
      work.setTransform(1, 0, 0, 1, 0, 0);
      work.beginPath();
      work.rect(0, 0, area.w, area.h);
      work.clip();
      work.globalCompositeOperation = 'destination-in';

      if (plain) {
        work.setTransform(device.a, device.b, device.c, device.d, device.e - area.x, device.f - area.y);
        work.globalAlpha = ctx.globalAlpha;
        work.fillStyle   = surface;
        work.fill(path);
      } else {
        const mask = scratchFor(1, area, device);

        if (mask) {
          mask.globalAlpha = ctx.globalAlpha;
          redraw(mask);
          work.drawImage(mask.canvas, 0, 0, area.w, area.h, 0, 0, area.w, area.h);
        }
      }

      work.restore();
    }

    // A painted surface (a track) is the bottom layer of its canvas, so atop is exact
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = painted ? 'source-atop' : 'source-over';
    ctx.drawImage(work.canvas, 0, 0, area.w, area.h, area.x, area.y, area.w, area.h);
    ctx.restore();
  }

  // The live layer at liveW × liveH device px, redrawn only when tail or the size changes; null when it can't be made
  liveLayer (entry: ShadeEntry, liveW: number, liveH: number, exact: boolean, settled: boolean, now: number, draw: (lc: CanvasRenderingContext2D) => void, tail: string, shiftX = 0, shiftY = 0): HTMLCanvasElement | null {
    const live = (entry.live ??= this.ownerDocument.createElement('canvas'));
    const lc   = live.getContext('2d');
    const key  = `${entry.key}#${tail}#${liveW}x${liveH}`;

    if (!lc) {
      return null;
    }

    entry.liveTouched = now;
    liveLayers.add(entry);
    scratchSweep ||= setTimeout(sweepScratches, SCRATCH_HOLD) as unknown as number;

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

  // A capsule track painted outside paintBody (slider, range); accents are redraw's other colors, for flash safety
  shadeTrack (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, surface: string, redraw: (target: CanvasRenderingContext2D) => void, accents?: () => string[]): void {
    const lights = this.litLights();

    if (!lights) {
      return;
    }

    const path = new Path2D();

    path.roundRect(x, y, width, height, height / 2);

    const place = { centerX: 0, centerY: 0, cssW: this.cssW, cssH: this.cssH, rotation: 0, scaleX: 1, scaleY: 1 };

    this.paintLit(ctx, path, [{ x, y }, { x: x + width, y: y + height }], lights, surface, place, redraw, true, false, null, accents?.() ?? []);
  }

  // Painting is synchronous: whatever a returned promise draws lands on a cleared canvas
  warnIfAsync (result: unknown): void {
    if (this.asyncPainterWarned || !result || typeof (result as PromiseLike<unknown>).then !== 'function') {
      return;
    }

    this.asyncPainterWarned = true;
    console.warn(`${LOG_PREFIX} paintSurface() is synchronous; the returned promise is ignored`, this);
  }

  defaultFrame (dt: number): boolean {
    const body = this.body;

    if (!body || !this.canPaint) {
      return false;
    }

    body.update(dt);

    this.clearCanvas();
    this.paintBody(body, { ring: this.focusRing(), border: this.surfaceBorder() });

    return !body.isResting();
  }

  surfaceBorder (): Border | null {
    return null;
  }

  // Focus ring

  focusRing (): Ring | null {
    if (!this.focusVisible) {
      return null;
    }

    const styles = getComputedStyle(this);
    const width  = parseFloat(readToken(styles, 'ring-width')) || FOCUS_RING.width;
    const gap    = parseFloat(readToken(styles, 'ring-gap'));

    return { color: this.ringColor(styles), width, gap: Number.isFinite(gap) ? gap : FOCUS_RING.gap };
  }

  // --droplet-ring (usually the fill hue), softened, so the ring reads as part of the control
  ringColor (styles: CSSStyleDeclaration = getComputedStyle(this)): string {
    const [r, g, b, a] = this.rgbaTuple(
      `var(--jelly-ring, var(--droplet-ring, var(--jelly-color-border-focus, var(--droplet-color-border-focus, ${PALETTE['border-focus']}))))`,
    );

    // Canvas strokeStyle support for color(srgb … / .5) is inconsistent, so emit legacy rgba()
    return this.colorString([r, g, b, a * this.ringAlpha(styles)], { forceAlpha: true });
  }

  ringAlpha (styles: CSSStyleDeclaration = getComputedStyle(this)): number {
    const raw   = readToken(styles, 'ring-alpha');
    const alpha = parseFloat(raw) / (raw.endsWith('%') ? 100 : 1);

    return Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : FOCUS_RING.alpha;
  }

  // One track per key; frame-rate independent, with a 0.1 s time constant
  easeColor (key: string, expr: string, dt: number): string {
    const target = this.rgbaTuple(expr);

    const current = this.eased[key];

    if (!current || this.reducedMotion) {
      this.eased[key] = target;
      return this.colorString(target);
    }

    const settled =
      Math.abs(target[0] - current[0]) <= 0.4 &&
      Math.abs(target[1] - current[1]) <= 0.4 &&
      Math.abs(target[2] - current[2]) <= 0.4 &&
      Math.abs(target[3] - current[3]) <= 0.002;

    if (settled) {
      this.eased[key] = target;
      return this.colorString(target);
    }

    // The first frame after a park can arrive with dt = 0, which must hold the color, not snap it
    this.colorEasing = true;

    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10);

      for (const i of [0, 1, 2, 3] as const) {
        current[i] += (target[i] - current[i]) * k;
      }
    }

    return this.colorString(current);
  }

  // Keeping alpha stops short hex colors such as #fff0 from turning opaque through canvas animation
  rgbaTuple (expr: string): RGBA {
    const resolved = this.resolveColor(String(expr));
    const match    = resolved.match(COLOR_NUMBER);

    if (!match) {
      return [0, 0, 0, 1];
    }

    const triple = match.slice(0, 3).map(Number);
    const alpha  = Math.max(0, Math.min(1, Number(match[3] ?? 1)));
    const rgb    = resolved.startsWith('color(')
      ? triple.map((channel) => Math.round(unit(channel) * 255))
      : triple;

    return [rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, alpha];
  }

  rgbTriple (expr: string): number[] {
    return this.rgbaTuple(expr).slice(0, 3);
  }

  colorString ([r = 0, g = 0, b = 0, a = 1]: number[], { forceAlpha = false }: { forceAlpha?: boolean } = {}): string {
    const red   = Math.round(r);
    const green = Math.round(g);
    const blue  = Math.round(b);
    const alpha = Math.max(0, Math.min(1, a));

    if (!forceAlpha && alpha >= 0.9995) {
      return `rgb(${red}, ${green}, ${blue})`;
    }

    return `rgba(${red}, ${green}, ${blue}, ${Number(alpha.toFixed(4))})`;
  }

  mixColor (from: string, to: string, amount: number): string {
    const start = this.rgbaTuple(from);
    const end   = this.rgbaTuple(to);
    const t     = Math.max(0, Math.min(1, amount));
    const mixed = start.map((channel, index) => channel + ((end[index] ?? channel) - channel) * t);

    return this.colorString(mixed);
  }

  // Computed style keeps oklch() as oklch(), which rgbaTuple would misread, so color-mix forces sRGB.
  // A probe per expression keeps its color fixed, so a read never dirties style and stays live with no cache.
  resolveColor (expr: string): string {
    // colorString's output needs no probe, so a tween's per-frame strings can't flush the token probes
    const literal = CANVAS_RGB.exec(expr) ?? CANVAS_RGBA.exec(expr);

    if (literal && literal.slice(1, 4).every((channel) => Number(channel) <= 255) && Number(literal[4] ?? 1) <= 1) {
      return expr;
    }

    const probes = (this.colorProbes ??= new Map());

    let probe = probes.get(expr);

    if (probe) {
      probes.delete(expr);
    }

    // A shadow innerHTML rewrite drops the span; a disconnected host keeps it
    if (probe?.span.parentNode !== this.shadowRoot) {
      probe?.span.remove();
      probe = undefined;

      // color= values and theme token values make the set open-ended, so a full map recolors its least recently used probe
      const oldest = probes.size >= COLOR_PROBES ? probes.entries().next().value : undefined;

      if (oldest) {
        probes.delete(oldest[0]);

        if (oldest[1].span.parentNode === this.shadowRoot) probe = oldest[1];
        else oldest[1].span.remove();
      }

      if (!probe) {
        const span = document.createElement('span');

        span.setAttribute('aria-hidden', 'true');
        span.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none';
        this.shadowRoot!.appendChild(span);

        probe = { span, style: getComputedStyle(span) };
      }

      probe.span.style.color = `color-mix(in srgb, ${expr} 100%, transparent)`;
    }

    probes.set(expr, probe);

    // Jelly UI 1.1.0 declares probe, so the span last read stays reachable there
    this.probe = probe.span;

    return probe.style.color;
  }

  trackFocus (el: HTMLElement): void {
    el.addEventListener('focus', () => {
      this.focusVisible = el.matches(':focus-visible') || this.matches(':focus-visible');
      this.requestFrame();
    });

    el.addEventListener('blur', () => {
      this.focusVisible = false;
      this.requestFrame();
    });
  }

  useHostFocusTarget (el: HTMLElement | null): void {
    if (!el) {
      return;
    }

    this.hostFocusTarget = el;
    this.syncHostFocusTarget();

    if (!this.hostFocusHandler) {
      this.hostFocusHandler = (event: FocusEvent): void => {
        // An inner control holding focus keeps it, or a chip's remove button would bounce to the primary
        if (
          event.target !== this ||
          !this.hostFocusTarget ||
          this.shadowRoot?.activeElement
        ) {
          return;
        }
        this.hostFocusTarget.focus({ preventScroll: true });
      };

      this.addEventListener('focus', this.hostFocusHandler);
    }
  }

  syncHostFocusTarget (): void {
    if (!this.hostFocusTarget) {
      return;
    }

    this.hostFocusTarget.tabIndex = this.innerTabIndex(this.hasAttribute('disabled'));
  }

  // Re-run when the host tabindex changes; a control with a private inner tab stop overrides it
  syncTabStops (): void {
    this.syncHostFocusTarget();
  }

  // The host attribute places the shadow scope in page order, so the inner stop only opts in or out; jelly-* tags discard it
  innerTabIndex (disabled: boolean): number {
    if (isLegacy(this)) {
      this.removeAttribute('tabindex');
      return disabled ? -1 : 0;
    }

    return disabled || parseInt(this.getAttribute('tabindex') ?? '', 10) < 0 ? -1 : 0;
  }

  // Interaction helpers

  requestFrame (): void {
    if (!this.canPaint) {
      return;
    }

    engine.wake(this);
  }

  toLocal (clientX: number, clientY: number, body: DropletBody | null = this.body, g = pointerGeometry(this)): { x: number; y: number } {
    const vx = clientX - g.screenX;
    const vy = clientY - g.screenY;
    const m = g.inverse;
    const dx = m ? m[0] * vx + m[1] * vy : vx / g.sx;
    const dy = m ? m[2] * vx + m[3] * vy : vy / g.sy;

    const a   = -(body ? body.state.rotateZ : 0);
    const cos = Math.cos(a);
    const sin = Math.sin(a);

    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  pressAt (clientX: number, clientY: number, strength = 1.12, local?: { x: number; y: number }): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    local ??= this.toLocal(clientX, clientY);
    const poke = isLegacy(this) || !this.stepsBody() ? 0 : this.body.config.pokeWave;

    this.body.pressAtLocal(local.x, local.y, strength);

    // Scaled so pressAt's default strength launches pokeWave as set
    if (poke > 0) {
      this.body.wave(local, poke * strength / 1.12);
      this.waving = true;
    }

    this.requestFrame();
    if (this.body.tunedRate) engine.prioritize(this);
  }

  /** Sends a wave around the rim from `at`, and the wave rebounds. `at` is radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. On a slider or range the thumb carries the wave, and a point picks the nearer thumb. It does nothing under reduced motion, or on a control with no stepped body (checkbox, radio, dots spinner). A feel with no `pokeWave` (gel, solid, goo) needs a `strength`, as in `ripple(undefined, 1)`. */
  ripple (at: number | { x: number; y: number } = -Math.PI / 2, strength?: number): void {
    const given   = strength !== undefined;
    const targets = this.reducedMotion || (given && !(Number.isFinite(strength) && strength > 0)) ? [] : this.waveTargets().filter((target) => given || target.body.config.pokeWave > 0);

    if (!targets.length) {
      return;
    }

    if (typeof at === 'number') {
      for (const target of targets) target.body.wave(at, strength ?? 1);
    } else {
      let nearest: { x: number; y: number; body: DropletBody } | null = null;
      let gap = Infinity;
      const geometry = pointerGeometry(this);

      for (const { body, cx } of targets) {
        const local = this.toLocal(at.x, at.y, body, geometry);

        if (Math.abs(local.x - cx) < gap) {
          gap     = Math.abs(local.x - cx);
          nearest = { x: local.x - cx, y: local.y, body };
        }
      }

      nearest!.body.wave(nearest!, strength ?? 1);
    }

    this.waving = true;
    this.requestFrame();
  }

  // The bodies frame() steps, with x offsets from the host center in CSS px; a wave on any other body never moves
  waveTargets (): Array<{ body: DropletBody; cx: number }> {
    return this.body ? [{ body: this.body, cx: 0 }] : [];
  }

  stepsBody (): boolean {
    return this.waveTargets().some((target) => target.body === this.body);
  }

  moveAt (clientX: number, clientY: number): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    const local = this.toLocal(clientX, clientY);

    this.body.moveToLocal(local.x, local.y);
    this.requestFrame();
    if (this.body.tunedRate) engine.prioritize(this);
  }

  releaseBody (hold = true): void {
    if (!this.body) {
      return;
    }

    this.body.release(hold);
    this.requestFrame();
    if (this.body.tunedRate) engine.prioritize(this);
  }

  centerPulse (strength = 1): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    const body = this.body;
    const poke = isLegacy(this) || !this.stepsBody() ? 0 : body.config.pokeWave;

    body.centerPulse(strength);

    // A wave from the center reaches the two rim points nearest it first, so it starts there at half strength each
    if (poke > 0) {
      const across = body.width >= body.height ? Math.PI / 2 : 0;

      body.wave(across, poke * strength / 2.24);
      body.wave(across - Math.PI, poke * strength / 2.24);
      this.waving = true;
    }

    this.requestFrame();
    if (this.body.tunedRate) engine.prioritize(this);
  }

  centerPop (strength = 1): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    this.body.centerPop(strength);
    this.requestFrame();
  }

  // Capture retargets the click, so a press on a slotted control stays uncaptured; nodeType, since an iframe's nodes fail instanceof
  pressStartsOnControl (event: Event, surface: Element): boolean {
    const path = event.composedPath();

    return path.slice(0, path.indexOf(surface)).some((node) => (node as Node).nodeType === 1 && (node as Element).matches(INTERACTIVE));
  }

  // wirePress's capture lets a release outside the button click it, so that click is cancelled
  preventReleaseOutsideActivation (button: HTMLElement): void {
    this.activationTarget = button;

    // detail is 0 on a keyboard or click() activation, and a click outside the button isn't the released one
    const cancelOutsideRelease = (event: Event): void => {
      if (!this.cancelPointerClick || (event as MouseEvent).detail === 0 || !event.composedPath().includes(button)) {
        return;
      }

      this.cancelPointerClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    // The click is composed, so the host needs the guard too
    button.addEventListener('click', cancelOutsideRelease);
    this.addEventListener('click', cancelOutsideRelease, { capture: true });
  }

  protected armPointerActivation (element: HTMLElement, event: PointerEvent): void {
    if (element !== this.activationTarget || event.button !== 0) return;

    this.activationPointerId = event.pointerId;
    this.cancelPointerClick = false;
    clearTimeout(this.cancelExpiry);
  }

  protected finishPointerActivation (event?: PointerEvent): void {
    const element = this.activationTarget;
    if (!element || this.activationPointerId === null || (event && event.pointerId !== this.activationPointerId)) return;

    this.activationPointerId = null;
    this.cancelPointerClick = false;

    if (event?.type !== 'pointerup' || event.button !== 0) return;

    const rect = element.getBoundingClientRect();
    this.cancelPointerClick = event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom;

    // A release without a click must not suppress a later gesture.
    if (this.cancelPointerClick) {
      this.cancelExpiry = window.setTimeout(() => { this.cancelPointerClick = false; }, 0);
    }
  }

  protected cancelPress (keepGuard = false): void {
    const held = this.keyboardActive || this.pressPointerId !== null;
    this.keyboardActive = false;
    this.pressPointerId = null;
    if (!keepGuard) this.finishPointerActivation();

    if (held) this.releaseBody(false);
  }

  // One pointer at a time; capture loss or blur mid-press releases
  wirePress (element: HTMLElement, { keyboard = true, disabled = () => this.hasAttribute('disabled'), native = true }: WirePressOptions = {}): void {
    this.pressPointerId = null;
    this.pressDisabled = disabled;

    element.addEventListener('pointerdown', (event) => {
      if (disabled() || this.pressPointerId !== null) {
        return;
      }

      this.pressPointerId = event.pointerId;
      this.armPointerActivation(element, event);

      if (native || !this.pressStartsOnControl(event, element)) {
        try {
          element.setPointerCapture(event.pointerId);
        } catch {
          // Pointer gone
        }
      }

      this.pressAt(event.clientX, event.clientY);
      triggerHaptic();
    });

    element.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pressPointerId) {
        this.moveAt(event.clientX, event.clientY);
      }
    });

    const endPress = (event: PointerEvent): void => {
      const hold = event.type === 'pointerup' && !disabled();

      // A blur keeps the activation guard up, so the release that follows must reach it
      if (event.pointerId !== this.pressPointerId) {
        if (event.type !== 'pointerleave') this.finishPointerActivation(event);
        return;
      }

      this.pressPointerId = null;
      this.finishPointerActivation(hold ? event : undefined);
      this.releaseBody(hold);
    };

    element.addEventListener('pointerup', endPress);
    element.addEventListener('pointercancel', endPress);
    element.addEventListener('lostpointercapture', endPress);

    // An uncaptured press has no capture to lose
    if (!native) {
      element.addEventListener('pointerleave', endPress);
    }

    if (!keyboard) {
      return;
    }

    element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }

      if (!native) {
        if (event.target !== element || disabled()) {
          return;
        }

        event.preventDefault();
      }

      if (this.keyboardActive || event.repeat || disabled()) {
        return;
      }

      this.keyboardActive = true;
      // Matches pressAt()'s default, so a keypress deforms like a center pointer press
      this.centerPulse(1.12);
      triggerHaptic();
    });

    // release() kicks the body, so a keyup with nothing held skips it
    element.addEventListener('keyup', (event) => {
      if ((event.key !== 'Enter' && event.key !== ' ') || !this.keyboardActive) {
        return;
      }

      this.keyboardActive = false;
      this.releaseBody(!disabled());
    });

    element.addEventListener('blur', () => {
      const held = this.keyboardActive || this.pressPointerId !== null;
      this.cancelPress(true);

      if (native && !held) this.releaseBody(false);
    });
  }

}
