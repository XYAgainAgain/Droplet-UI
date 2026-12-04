import type { RenderingTier } from '../../element/glass.js';
import { prefersReducedMotion } from '../../utilities/motion.js';
import { backdropProperty, engineOf } from './capability.js';
import { claimSlot, filteredLayers, releaseSlot, trackFilter } from './guard.js';
import { MAP_MAX_PX, maxPush, MIN_PUSH, takeMap } from './map.js';
import type { MapShape, MapTicket } from './map.js';
import { Mirror } from './mirror.js';
import { readRadius } from './outline.js';
import type { Outline } from './outline.js';
import type { GlassRecord } from './record.js';
import { causeTier } from './tier.js';

// px a clip chord may stray from the outline, and the sag allowed between arc candidates
const CLIP_TOLERANCE = 0.3;
const ARC_SAG = 0.1;
// px every candidate must move before the clip writes again
const CLIP_SKIP = 0.25;

// ms
const FADE_MS = 180;

/** Set on the layer; the filter chain reads them. */
export const LAYER_BLUR = '--droplet-glass-blur';
// A url() term for refraction joins the chain here, ahead of the blur
export const LAYER_REFRACT = '--droplet-glass-refract';

const CHAIN = `var(${LAYER_REFRACT},) blur(var(${LAYER_BLUR}, 0px))`;

const PANEL_CSS = 'position:absolute;inset:0;border-radius:inherit;z-index:-1;pointer-events:none;opacity:0';
// Sticky at the scrollport's edge, with no height in the flow; fit() sizes it
const PINNED_CSS = 'position:sticky;display:block;border-radius:inherit;z-index:-1;pointer-events:none;opacity:0;width:0;height:0';
const CANVAS_CSS = 'position:absolute;left:0;top:0;z-index:0;pointer-events:none;opacity:0';

/* CSS px σ; the lens blurs over a disk of radius `blur`, whose per-axis σ is half the radius */
export function layerBlur (glass: Readonly<GlassRecord>): number {
  return glass.blur / 2;
}

/** The candidates a clip last wrote, which the next one compares against. */
export class ClipStore {
  count = 0;
  points = new Float64Array(0);
}

let fractions = new Float64Array(512);
let xs = new Float64Array(512);
let ys = new Float64Array(512);
const at = { x: 0, y: 0 };

function addFraction (n: number, value: number): number {
  if (n === fractions.length) {
    const grown = new Float64Array(2 * n);

    grown.set(fractions);
    fractions = grown;
  }

  fractions[n] = value;

  return n + 1;
}

// Every displacement sample, each straight edge's ends, and corners fine enough to sag ARC_SAG px at most; a corner
// curves no tighter than its radius, so it takes the samples an arc of its length would
function candidates (outline: Outline): number {
  const rest = outline.rest;
  const r = rest.r;
  const a = 2 * rest.ax;
  const b = 2 * rest.ay;
  const q = rest.corner;
  const perimeter = rest.perimeter;
  const frameR = r * Math.max(Math.abs(outline.scaleX), Math.abs(outline.scaleY));
  let n = 0;

  if (!(perimeter > 0) || !Number.isFinite(frameR)) return 0;

  const arcs = frameR > ARC_SAG ? Math.ceil((q / r) / (2 * Math.acos(1 - ARC_SAG / frameR))) : 1;

  for (let i = 0; i < outline.count; i++) n = addFraction(n, i / outline.count);

  let u = 0;

  for (let side = 0; side < 4; side++) {
    n = addFraction(n, u / perimeter);
    u += side % 2 === 0 ? a : b;

    for (let j = 0; j < arcs; j++) n = addFraction(n, (u + (j * q) / arcs) / perimeter);

    u += q;
  }

  const sorted = fractions.subarray(0, n).sort();
  let kept = 0;

  for (let i = 0; i < n; i++) {
    if (kept === 0 || sorted[i]! - sorted[kept - 1]! > 1e-9) sorted[kept++] = sorted[i]!;
  }

  return kept;
}

// Squared distance from (px, py) to the segment a–b
function offSegment (px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  const ex = px - ax - t * dx;
  const ey = py - ay - t * dy;

  return ex * ex + ey * ey;
}

/* A path() within CLIP_TOLERANCE px of the outline, in its frame's px; null when no candidate moved CLIP_SKIP px since `store` or one is not finite */
export function membraneClip (outline: Outline, store: ClipStore): string | null {
  const n = candidates(outline);

  if (n < 3) return null;

  if (xs.length < n + 1) {
    xs = new Float64Array(2 * n + 2);
    ys = new Float64Array(2 * n + 2);
  }

  let moved = store.count !== n;

  for (let i = 0; i < n; i++) {
    outline.point(fractions[i]!, at);
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return null;

    xs[i] = at.x;
    ys[i] = at.y;
    const ex = at.x - store.points[2 * i]!;
    const ey = at.y - store.points[2 * i + 1]!;

    // NaN from an empty store fails the test, so it writes
    moved ||= !(ex * ex + ey * ey <= CLIP_SKIP * CLIP_SKIP);
  }

  if (!moved) return null;

  if (store.points.length < 2 * n) store.points = new Float64Array(2 * n);

  for (let i = 0; i < n; i++) {
    store.points[2 * i] = xs[i]!;
    store.points[2 * i + 1] = ys[i]!;
  }

  store.count = n;
  xs[n] = xs[0]!;
  ys[n] = ys[0]!;

  // Greedy: each chord reaches as far as every candidate it skips stays within tolerance
  let d = `M${xs[0]!.toFixed(1)} ${ys[0]!.toFixed(1)}`;
  let anchor = 0;

  while (anchor < n) {
    let end = anchor + 1;

    for (let next = anchor + 2; next <= n; next++) {
      let fits = true;

      for (let k = anchor + 1; k < next && fits; k++) fits = offSegment(xs[k]!, ys[k]!, xs[anchor]!, ys[anchor]!, xs[next]!, ys[next]!) <= CLIP_TOLERANCE * CLIP_TOLERANCE;

      if (!fits) break;

      end = next;
    }

    if (end < n) d += `L${xs[end]!.toFixed(1)} ${ys[end]!.toFixed(1)}`;

    anchor = end;
  }

  return `path('${d}Z')`;
}

export type LayerTier = Extract<RenderingTier, 'refract' | 'mirror' | 'blur'>;

const RANK: Readonly<Record<LayerTier, number>> = { refract: 3, mirror: 2, blur: 1 };

/** The stronger of two layer tiers, for a host with several layers. */
export function foldLayerTier (a: LayerTier | null, b: LayerTier | null): LayerTier | null {
  if (!a || !b) return a ?? b;

  return RANK[a] >= RANK[b] ? a : b;
}

/** The cap on moving blurred layers: a moving layer claims a slot, and gives it up when it rests or its filter leaves. */
export const filterCap = {
  claim: (layer: GlassLayer): boolean => claimSlot(layer),
  release: (layer: GlassLayer): void => releaseSlot(layer),
};

const scratch: MapShape = { width: 0, height: 0, cx: 0, cy: 0, halfW: 0, halfH: 0, radius: 0, smoothing: 0, strength: 0, bezel: 0, ior: 1 };

const half = (v: number): number => Math.round(2 * v) / 2;

const bendsAt = (glass: Readonly<GlassRecord>): boolean => half(glass.strength) > 0 && half(glass.bezel) > 0 && maxPush(half(glass.strength), Math.round(100 * glass.ior) / 100) > MIN_PUSH;

/** True when a glass surface on the CSS path keeps a layer: it blurs, or its engine may bend the page through it. Gecko bends through its mirror, which a `floating` panel never builds. */
export function layerWanted (glass: Readonly<GlassRecord>, doc: Document, floating = false): boolean {
  if (glass.blur > 0) return true;

  const engine = engineOf(doc);

  return ((engine === 'gecko' && !floating) || refractEngine.of(doc) === 'blink') && bendsAt(glass);
}

const sameShape = (a: Readonly<MapShape>, b: Readonly<MapShape>): boolean => a.width === b.width && a.height === b.height && a.cx === b.cx && a.cy === b.cy && a.halfW === b.halfW && a.halfH === b.halfH && a.radius === b.radius && a.smoothing === b.smoothing && a.strength === b.strength && a.bezel === b.bezel && a.ior === b.ior;

/** The engine the refraction term reads; tests swap `of`. Blink alone takes the term. */
export const refractEngine = { of: engineOf };

const refracting = new WeakSet<Document>();
const filteredIn = (doc: Document): ReadonlySet<GlassLayer> => filteredLayers(doc) as ReadonlySet<GlassLayer>;

// ms of no scroll before a layer bends again: longer than the gap between a wheel's or a fling's scroll events
const SCROLL_SETTLE = 150;

interface ScrollWatch {
  scrolling: boolean;
  last: number;
  timer: number;
  clock: Performance;
  onScroll: () => void;
}

const scrollWatches = new WeakMap<Document, ScrollWatch>();

/** Whether bending layers drop to the blur while their document scrolls; tests and benches turn it off. */
export const scrollFallback = { on: true };

/* True while a scroll holds the document's bending layers at the blur */
export const scrollPaused = (doc: Document): boolean => scrollWatches.get(doc)?.scrolling === true;

// Resting cards under a scroll run no engine tick, so the guard never sees what bending costs there
function watchScroll (doc: Document): void {
  if (scrollWatches.has(doc)) return;

  // The watched window's clock, since an iframe's time origin is not the page's
  const clock = doc.defaultView?.performance ?? performance;
  const watch: ScrollWatch = { scrolling: false, last: 0, timer: 0, clock, onScroll: () => {
    watch.last = clock.now();

    if (watch.scrolling || !scrollFallback.on) return;

    watch.scrolling = true;
    relinkAll(doc);
    settleLater(doc, watch, SCROLL_SETTLE);
  } };

  doc.addEventListener('scroll', watch.onScroll, { capture: true, passive: true });
  scrollWatches.set(doc, watch);
}

function settleLater (doc: Document, watch: ScrollWatch, ms: number): void {
  watch.timer = doc.defaultView?.setTimeout(() => {
    const still = watch.clock.now() - watch.last;

    if (still < SCROLL_SETTLE && scrollWatches.get(doc) === watch) {
      settleLater(doc, watch, SCROLL_SETTLE - still);
      return;
    }

    watch.scrolling = false;
    relinkAll(doc);
  }, ms) ?? 0;
}

function unwatchScroll (doc: Document): void {
  const watch = scrollWatches.get(doc);

  if (!watch) return;

  doc.removeEventListener('scroll', watch.onScroll, { capture: true });
  doc.defaultView?.clearTimeout(watch.timer);
  scrollWatches.delete(doc);
}

function relinkAll (doc: Document): void {
  causeTier('motion', () => {
    for (const layer of [...filteredIn(doc)]) layer.relink();
  });
}

/** Turns refraction on or off for the glass layers in one document. Only Chromium refracts. The default is off, because refraction costs much more frame time than the blur. A layer refracts only while its blur runs, as `quality` sets. While the document scrolls, a layer does not bend, and it bends again about 150 ms after the scroll stops. */
export function setGlassRefraction (on: boolean, options: { document?: Document } = {}): void {
  const doc = options.document ?? (typeof document === 'undefined' ? null : document);

  if (!doc || on === refracting.has(doc)) return;

  if (on) refracting.add(doc);
  else refracting.delete(doc);

  // A resting host paints nothing, so each layer takes or drops its term here
  for (const layer of [...filteredIn(doc)]) layer.relink();
}

/* A pinned layer's scrollport: client size and the paddings, CSS px */
interface Pane {
  width: number;
  height: number;
  top: number;
  start: number;
  end: number;
}

/** One `<div part="glass">` that blurs or bends what is behind a glass surface, never an ancestor of the surface's content. */
export class GlassLayer {

  readonly el: HTMLDivElement;
  readonly doc: Document;
  // True from hold(true) through a fade-out, until the layer strips
  filtered = false;
  // Called when a map's promise changes `tier`, which no paint sees
  onTier: (() => void) | null = null;
  // Asks the host for the paint that claims a freed slot
  wake: (() => void) | null = null;
  // The host treats the surface as moving, so only a low cap stops its filter
  moving = false;
  // The panel scrolls, so the layer is sticky at its scrollport
  readonly pinned: boolean;

  /* The panel's first child, painted under its content; a panel that is a stacking context and a containing block until remove() */
  /* A `floating` panel sits over the page, so it blurs what is under it and never mirrors a backdrop's canvas */
  static inPanel (panel: HTMLElement, floating = false): GlassLayer {
    const layer = new GlassLayer(panel, null);

    layer.floating = floating;
    return layer;
  }

  private floating = false;

  /* place() sets the box */
  static before (anchor: Element): GlassLayer {
    return new GlassLayer(null, anchor);
  }

  private constructor (readonly panel: HTMLElement | null, anchor: Element | null) {
    const doc = (panel ?? anchor)!.ownerDocument;

    this.doc = doc;
    this.el = doc.createElement('div');
    this.el.setAttribute('part', 'glass');
    this.el.setAttribute('aria-hidden', 'true');

    if (panel) {
      // Read once, so steps stay free of style reads; a negative z-index paints over the panel's background only inside its stacking context
      const style = getComputedStyle(panel);

      // A sticky child of a flex or grid scroller is an item, which a gap or the grid would move
      this.pinned = (style.overflowY === 'auto' || style.overflowY === 'scroll') && (style.display === 'block' || style.display === 'flow-root');
      this.el.style.cssText = this.pinned ? PINNED_CSS : PANEL_CSS;

      if (style.position === 'static') {
        this.priorPosition = [panel.style.position, panel.style.getPropertyPriority('position')];
        panel.style.position = 'relative';
        this.positioned = panel.style.position;
      }

      if (style.isolation === 'auto') {
        this.priorIsolation = [panel.style.isolation, panel.style.getPropertyPriority('isolation')];
        panel.style.isolation = 'isolate';
        this.isolated = panel.style.isolation;
      }

      panel.prepend(this.el);
    } else {
      this.pinned = false;
      this.el.style.cssText = CANVAS_CSS;
      anchor!.before(this.el);
    }
  }

  /* Turns the filter on or off; `fade` false strips at once, as a hidden panel or forced colors need. `slot`: the surface really moves, so its filter needs a slot */
  hold (on: boolean, glass: Readonly<GlassRecord>, fade = true, moving = false, slot = moving): void {
    if (!on || !slot) this.unqueue();

    if (!on) {
      this.off(fade);
      return;
    }

    const style = this.el.style;
    const blur  = `${layerBlur(glass)}px`;

    this.glass = glass;
    this.moving = moving;

    if (blur !== this.blur) {
      this.blur = blur;
      style.setProperty(LAYER_BLUR, blur);
      this.mirror?.setBlur(blur);
    }

    this.chain();

    if (slot && !this.claimed) {
      this.claimed = filterCap.claim(this);
      this.queued = !this.claimed;

      if (!this.claimed) {
        this.off(fade);
        return;
      }
    } else if (!slot && this.claimed) {
      this.claimed = false;
      filterCap.release(this);
    }

    if (this.filtered && !this.out) {
      this.refract();
      return;
    }

    const from = this.opacityNow();

    this.fade?.cancel();
    this.fade = null;
    this.out = false;

    if (!this.filtered) {
      this.filtered = true;

      trackFilter(this, true);
      watchScroll(this.doc);

      if (engineOf(this.doc) === 'gecko' && !this.floating) {
        this.mirror = new Mirror(this, this.doc);
        this.mirror.setBlur(this.blur);
      }
    }

    this.refract();
    this.chain();

    if (!fade || from >= 1 || !this.moves()) {
      style.opacity = '1';
      return;
    }

    const entrance = from <= 0 ? this.entrance() : [];

    if (entrance.length > 0) this.wait(entrance);
    else this.fadeIn(from);
  }

  /* What the filter shows while it is in computed style */
  get tier (): LayerTier | null {
    if (!this.filtered) return null;
    if (this.term) return this.mirror ? 'mirror' : 'refract';

    return this.glass && this.glass.blur > 0 ? 'blur' : null;
  }

  /* Writes only while the filter is on */
  clip (outline: Outline): void {
    if (!this.filtered || outline.version === this.clipVersion) return;

    this.clipVersion = outline.version;

    const path = membraneClip(outline, this.store);

    if (path) this.el.style.setProperty('clip-path', path);

    this.rest = outline;
    this.refract();
    this.mirror?.aim();
  }

  /* The box in the anchor's containing block, CSS px; equal to the outline's frame, so frame px are layer px */
  place (x: number, y: number, width: number, height: number): void {
    const box = `${x} ${y} ${width} ${height}`;

    if (box === this.box) return;

    this.box = box;
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
    this.el.style.width = `${width}px`;
    this.el.style.height = `${height}px`;
    this.width = width;
    this.height = height;
    this.refract();
    this.mirror?.aim();
  }

  /* A panel layer stays `inset` px inside the panel, clear of the rim band, which the blur would soften; `radius` is the map's, NaN until the panel is measured */
  fit (inset: number, radius: number): void {
    const pane    = this.pane;
    const corners = this.corners;
    const key     = `${inset} ${radius} ${corners?.join(' ')} ${pane ? `${pane.width} ${pane.height} ${pane.top} ${pane.start} ${pane.end}` : ''}`;

    if (!this.panel || key === this.fitted) return;

    this.fitted = key;
    this.inset = inset;
    this.radius = radius;
    this.refract();
    this.mirror?.aim();

    const style = this.el.style;

    // Unmeasured, the layer keeps border-radius: inherit
    if (corners) {
      style.borderTopLeftRadius = `${Math.max(0, corners[0]! - inset)}px`;
      style.borderTopRightRadius = `${Math.max(0, corners[1]! - inset)}px`;
      style.borderBottomRightRadius = `${Math.max(0, corners[2]! - inset)}px`;
      style.borderBottomLeftRadius = `${Math.max(0, corners[3]! - inset)}px`;
    }

    if (!this.pinned) {
      style.inset = `${inset}px`;
      return;
    }

    if (!pane) return;

    const width  = Math.max(0, pane.width - 2 * inset);
    const height = Math.max(0, pane.height - 2 * inset);
    const lead   = inset - pane.top;

    // Sticky offsets count from the content edge, inside the padding; a sticky margin box stays inside
    // the content, so negative end margins let the layer reach the scroller's far corner
    style.top = `${lead}px`;
    style.insetInlineStart = `${inset - pane.start}px`;
    style.width = `${width}px`;
    style.height = `${height}px`;
    style.marginInlineStart = `${inset - pane.start}px`;
    style.marginInlineEnd = `${inset - pane.end}px`;
    style.marginBlockStart = `${lead}px`;
    style.marginBlockEnd = `${-(lead + height)}px`;
  }

  /* The panel's corner radii, and a pinned layer's scrollport, read in the measure phase; true when either changed */
  measure (): boolean {
    if (!this.panel) return false;

    const panel   = this.panel;
    const style   = getComputedStyle(panel);
    const width   = panel.offsetWidth;
    const height  = panel.offsetHeight;
    const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map((text) => readRadius(text, width, height));
    let   changed = !this.corners || corners.some((r, i) => r !== this.corners![i]);

    if (changed) this.corners = corners;

    if (!this.pinned) return changed;

    const next = { width: panel.clientWidth, height: panel.clientHeight, top: Number.parseFloat(style.paddingTop) || 0, start: Number.parseFloat(style.paddingInlineStart) || 0, end: Number.parseFloat(style.paddingInlineEnd) || 0 };
    const last = this.pane;

    if (last && last.width === next.width && last.height === next.height && last.top === next.top && last.start === next.start && last.end === next.end) return changed;

    this.pane = next;

    return true;
  }

  remove (): void {
    this.unqueue();
    this.strip();
    this.el.remove();

    const panel = this.panel?.style;

    // Only while the panel still holds what the layer wrote
    if (panel && this.positioned && panel.position === this.positioned) restore(panel, 'position', this.priorPosition);
    if (panel && this.isolated && panel.isolation === this.isolated) restore(panel, 'isolation', this.priorIsolation);

    this.positioned = '';
    this.isolated = '';
    this.sized?.disconnect();
    this.sized = null;
  }

  private fade: Animation | null = null;
  // The running fade goes toward 0
  private out = false;
  private fadeFrom = 0;
  private claimed = false;
  // Refused a slot, so the cap wakes it when one frees
  private queued = false;
  // The filter is on at opacity 0 until the panel's entrance stops animating its opacity
  private waiting = false;
  // Rises on each strip, so a stale entrance wait does nothing
  private seq = 0;
  private blur = '';
  private box = '';
  private fitted = '';
  private pane: Pane | null = null;
  private positioned = '';
  private isolated = '';
  // The panel's inline value and priority before the layer wrote its own
  private priorPosition: [string, string] = ['', ''];
  private priorIsolation: [string, string] = ['', ''];
  private corners: number[] | null = null;
  private glass: Readonly<GlassRecord> | null = null;
  // The canvas body's outline, whose rest rect the map follows
  private rest: Outline | null = null;
  private width = 0;
  private height = 0;
  private inset = 0;
  private radius = 0;
  private sized: ResizeObserver | null = null;
  private ticket: MapTicket | null = null;
  private want: MapShape | null = null;
  // The url() term in the chain, '' for none; the landed map's term, which a scroll holds back
  private term = '';
  private landed = '';
  private clipVersion = -1;
  private store = new ClipStore();
  // Gecko's picture of the marked sources under the layer, alive while the filter is on
  private mirror: Mirror | null = null;
  private chained = false;

  sourcesChanged (): void {
    const before = this.tier;

    this.refract();
    if (this.tier !== before) causeTier('backdrop', () => this.onTier?.());
  }

  /* Takes or drops the term outside a paint, telling the host when the tier moves */
  relink (): void {
    const before = this.tier;

    this.refract();
    if (this.tier !== before) this.onTier?.();
  }

  // A map that lands later sets the term then, with no frame asked of the host
  private refract (): void {
    const bends = this.mirror ? this.mirror.wanted : refracting.has(this.doc) && refractEngine.of(this.doc) === 'blink';
    const next = this.filtered && this.glass && bends ? this.shape(this.glass) : null;

    if (!next) {
      this.unrefract();
      return;
    }

    const last = this.want;

    // The ticket stays through a scroll, so the map is not baked again when the scroll stops
    if (last && sameShape(last, next)) {
      this.show(scrollPaused(this.doc) ? '' : this.landed);
      return;
    }

    // A stretched map stays close while the shape sits the same way in the box; a moved one bends the wrong place
    const keep = !!last && next.cx - next.width / 2 === last.cx - last.width / 2 && next.cy - next.height / 2 === last.cy - last.height / 2;
    const ticket = takeMap(next, (term) => {
      if (this.ticket !== ticket) return;
      if (term === null) return this.fail();

      const before = this.term;

      this.landed = term;
      this.show(scrollPaused(this.doc) ? '' : term);
      if (this.term !== before) this.onTier?.();
    });

    this.ticket?.release();
    this.ticket = ticket;
    this.want = { ...next };

    if (ticket.failed) return this.fail();
    if (ticket.term) this.landed = ticket.term;
    else if (!keep) this.landed = '';

    this.show(scrollPaused(this.doc) ? '' : this.landed);
  }

  // `want` stays, so the same shape is not asked for again
  private fail (): void {
    const had = this.term !== '';

    this.ticket?.release();
    this.ticket = null;
    this.landed = '';
    this.show('');
    if (had) this.onTier?.();
  }

  private unrefract (): void {
    this.ticket?.release();
    this.ticket = null;
    this.want = null;
    this.landed = '';
    this.show('');
  }

  private unqueue (): void {
    if (!this.queued) return;

    this.queued = false;
    filterCap.release(this);
  }

  private show (term: string): void {
    if (term === this.term) return;

    this.term = term;

    if (this.mirror) this.mirror.setMap(term ? this.ticket?.image ?? null : null);
    else if (term) this.el.style.setProperty(LAYER_REFRACT, term);
    else this.el.style.removeProperty(LAYER_REFRACT);

    this.chain();
  }

  // A layer with no blur and no term sets no filter: a backdrop filter that changes nothing still costs a pass and makes a backdrop root
  private chain (): void {
    const on = this.filtered && ((this.glass?.blur ?? 0) > 0 || (!!this.term && !this.mirror));

    if (on === this.chained) return;

    this.chained = on;

    if (on) this.el.style.setProperty(backdropProperty(this.doc), CHAIN);
    else this.el.style.removeProperty(backdropProperty(this.doc));
  }

  // The rest rounded rect in the map's px: a canvas body's from its outline, a panel's border box around the inset layer
  // Null wherever bakeMap() would give null, so no ticket is taken for a map that can never land
  private shape (glass: Readonly<GlassRecord>): MapShape | null {
    const strength = half(glass.strength);
    const ior      = Math.round(100 * glass.ior) / 100;

    if (!(strength > 0 && half(glass.bezel) > 0 && maxPush(strength, ior) > MIN_PUSH)) return null;

    if (this.panel && !this.sized) {
      const Observer = this.doc.defaultView?.ResizeObserver;

      if (!Observer) return null;

      this.sized = new Observer((entries) => {
        const box = entries[entries.length - 1]!.contentRect;

        this.width = box.width;
        this.height = box.height;
        this.relink();
      });
      this.sized.observe(this.el);
    }

    const rest = this.rest;
    const width = Math.round(this.width);
    const height = Math.round(this.height);

    if (!(width >= 1 && height >= 1 && width * height <= MAP_MAX_PX) || (!this.panel && !rest)) return null;

    const kx = width / this.width;
    const ky = height / this.height;
    const shape = scratch;

    if (this.panel) {
      shape.cx = width / 2;
      shape.cy = height / 2;
      shape.halfW = half(width / 2 + this.inset);
      shape.halfH = half(height / 2 + this.inset);
      shape.radius = half(this.radius);
      // A panel draws its own corners through border-radius
      shape.smoothing = 0;
    } else {
      shape.cx = half(rest!.cx * kx);
      shape.cy = half(rest!.cy * ky);
      shape.halfW = half(rest!.halfW * kx);
      shape.halfH = half(rest!.halfH * ky);
      shape.radius = half(rest!.radius);
      shape.smoothing = rest!.smoothing;
    }

    // bakeMap() clamps the radius to the short half side, so shapes that bake alike share a key
    const short = Math.min(shape.halfW, shape.halfH);

    shape.radius = Math.min(Math.max(shape.radius, 0), short);
    shape.width = width;
    shape.height = height;
    shape.strength = strength;
    shape.bezel = half(glass.bezel);
    shape.ior = ior;

    return short > 0 && Number.isFinite(shape.cx + shape.cy + shape.radius) ? shape : null;
  }

  private moves (): boolean {
    return this.el.isConnected && typeof this.el.animate === 'function' && !prefersReducedMotion(this.doc);
  }

  private off (fade: boolean): void {
    if (!this.filtered) return;

    if (!fade || !this.moves() || this.opacityNow() <= 0) {
      this.strip();
      return;
    }

    if (this.out) return;

    const from = this.opacityNow();

    this.fade?.cancel();
    this.el.style.opacity = '0';
    this.out = true;
    this.fadeFrom = from;
    this.mirror?.aim();

    const fadeOut = this.el.animate([{ opacity: from }, { opacity: 0 }], FADE_MS * from);

    this.fade = fadeOut;
    fadeOut.onfinish = () => {
      if (this.fade === fadeOut) this.strip();
    };
  }

  private fadeIn (from: number): void {
    this.mirror?.aim();
    this.el.style.opacity = '1';
    this.fadeFrom = from;
    this.fade = this.el.animate([{ opacity: from }, { opacity: 1 }], FADE_MS * (1 - from));
  }

  // A panel below opacity 1 is a backdrop root, so its layer blurs nothing until these finish
  private entrance (): Animation[] {
    const running: Animation[] = [];

    for (const animation of this.panel?.getAnimations?.() ?? []) {
      const effect = animation.effect as KeyframeEffect | null;

      // A looping or reversed animation never finishes
      if (animation.playState === 'running' && animation.playbackRate > 0 && Number.isFinite(effect?.getComputedTiming().endTime) && effect?.getKeyframes?.().some((frame) => 'opacity' in frame)) running.push(animation);
    }

    return running;
  }

  private wait (entrance: Animation[]): void {
    const seq = this.seq;

    this.el.style.opacity = '0';
    this.waiting = true;

    void Promise.all(entrance.map((animation) => animation.finished.catch(() => {}))).then(() => {
      if (seq !== this.seq || !this.waiting) return;

      if (!this.el.isConnected) {
        this.strip();
        return;
      }

      const again = this.entrance();

      // An exit that canceled the entrance animates opacity again
      if (again.length > 0) {
        this.wait(again);
        return;
      }

      this.waiting = false;

      if (this.moves()) this.fadeIn(0);
      else this.el.style.opacity = '1';
    });
  }

  // A reversal starts where the running fade is, so it never jumps
  private opacityNow (): number {
    if (this.waiting) return 0;
    if (!this.fade) return this.filtered ? 1 : 0;

    const progress = this.fade.effect?.getComputedTiming().progress;
    const t = typeof progress === 'number' ? progress : 1;

    return this.fadeFrom + ((this.out ? 0 : 1) - this.fadeFrom) * t;
  }

  private strip (): void {
    const style = this.el.style;

    this.fade?.cancel();
    this.fade = null;
    this.out = false;
    this.waiting = false;
    this.seq += 1;

    if (this.claimed) {
      this.claimed = false;
      filterCap.release(this);
    }

    if (!this.filtered) return;

    this.filtered = false;

    if (trackFilter(this, false) === 0) unwatchScroll(this.doc);

    this.unrefract();
    this.mirror?.dispose();
    this.mirror = null;
    this.chain();
    style.removeProperty('clip-path');
    style.opacity = '0';
    this.clipVersion = -1;
    this.store.count = 0;
  }

}

function restore (style: CSSStyleDeclaration, property: string, [value, priority]: [string, string]): void {
  if (value) style.setProperty(property, value, priority);
  else style.removeProperty(property);
}
