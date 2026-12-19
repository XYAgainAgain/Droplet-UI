import { engine } from '../../core/engine.js';
import type { AfterFrameHandle } from '../../core/engine.js';
import { readQuality } from '../../element/configure.js';
import { lightGeneration, lightsFor, watchMeasure } from '../../light/index.js';
import type { Light } from '../../light/index.js';
import { sameLights } from '../../light/signature.js';
import { isLegacy, LOG_PREFIX } from '../../registry/index.js';
import type { Quality } from '../../resolve/index.js';
import { linear } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import { protects } from './ink.js';
import { WRITE_THRESHOLD } from './outline.js';
import type { Outline } from './outline.js';
import { TEXT_CAP } from './shader/glsl.js';
import { lowerQuality, opaqueReason } from './tier.js';

interface Store {
  doc: Document;
  outlines: Set<Outline>;
  measure: { queue(): void; remove(): void };
  frame: AfterFrameHandle;
  sight: IntersectionObserver | null;
  // Frames the sight observer last saw past its margin, and those back from it, whose text may have changed unwalked
  far: Set<Element>;
  back: Set<Element>;
  textSeen: number;
  // Round-robin over the near outlines: each clean measure walks one outline's text, for changes inside a shadow root
  turn: number;
  near: number;
}

// CSS px past the viewport an outline stays measured: wider than a lens layer's overscan
const SIGHT_MARGIN = 320;

// Created with a document's first outline and dropped with its last
const stores = new WeakMap<Document, Store>();
// The store an outline joined; its owner can be adopted into another document before it leaves
const joined = new WeakMap<Outline, Store>();

const NONE: ReadonlySet<Outline> = new Set();

/* The one gate every publisher passes; an opaque page has no lens to feed */
export function publishesOutline (owner: Element): boolean {
  return !isLegacy(owner) && opaqueReason(owner.ownerDocument) === null;
}

export function publishOutline (outline: Outline): void {
  const doc = outline.owner.ownerDocument;

  if (!publishesOutline(outline.owner)) {
    return;
  }

  const prior = joined.get(outline);

  if (prior?.doc === doc) {
    return;
  }

  // Adopted into another document since it joined
  if (prior) unpublishOutline(outline);

  let store = stores.get(doc);

  if (!store) {
    const view = doc.defaultView;
    const made: Store = {
      doc,
      outlines: new Set(),
      measure:  watchMeasure(doc, () => measure(doc)),
      frame:    engine.afterFrame(() => false),
      sight:    null,
      far:      new Set(),
      back:     new Set(),
      textSeen: -1,
      turn:     0,
      near:     0,
    };

    if (view && 'IntersectionObserver' in view) {
      const margin = `${SIGHT_MARGIN}px`;

      try {
        made.sight = new view.IntersectionObserver((entries) => sighted(made, entries), { root: doc, rootMargin: margin, scrollMargin: margin } as IntersectionObserverInit);
      } catch {
        // No document root: every outline stays measured
      }
    }

    stores.set(doc, store = made);
  }

  store.outlines.add(outline);
  joined.set(outline, store);
  store.sight?.observe(outline.frame);
  store.measure.queue();

  const set = backdrops.get(doc);

  if (set) set.scriptsUntil = performance.now() + SCRIPT_WATCH;
}

// A box clipped by a scroller near the viewport stays near; only one past the margin rests
function sighted (store: Store, entries: IntersectionObserverEntry[]): void {
  let back = false;

  for (const entry of entries) {
    const bounds = entry.rootBounds;
    const r = entry.boundingClientRect;
    const far = !entry.isIntersecting && !(bounds && r.right >= bounds.left && r.left <= bounds.right && r.bottom >= bounds.top && r.top <= bounds.bottom);

    if (far) store.far.add(entry.target);
    else if (store.far.delete(entry.target)) {
      store.back.add(entry.target);
      back = true;
    }
  }

  if (back) store.measure.queue();
}

export function unpublishOutline (outline: Outline): void {
  const store = joined.get(outline);

  if (!store) {
    return;
  }

  joined.delete(outline);
  store.outlines.delete(outline);
  uncover(outline);

  const clip = clippings.get(outline);
  const set = backdrops.get(store.doc);

  if (clip && set && clip.set === set) {
    for (const node of clip.queries) unquery(set, node);

    clip.set = null;
    clip.queries = [];
  }

  if (![...store.outlines].some((other) => other.frame === outline.frame)) {
    store.sight?.unobserve(outline.frame);
    store.far.delete(outline.frame);
    store.back.delete(outline.frame);
  }

  if (store.outlines.size === 0) {
    store.measure.remove();
    store.frame.remove();
    store.sight?.disconnect();
    stores.delete(store.doc);
  } else {
    store.frame.request();
  }
}

/* After a capture writes; repaint() paints outside the engine's tick, so this wakes the after-phase */
export function outlineChanged (outline: Outline): void {
  const store = joined.get(outline);
  const held = covering.get(outline);

  store?.frame.request();

  if (held) wake(held.backdrop);
  // A wobble can carry the box across the canvas edge
  if (store) oweCover(store.doc);
}

/* Queues one batched read of every frame rect in the outline's document */
export function remeasureOutline (outline: Outline): void {
  joined.get(outline)?.measure.queue();
}

export function outlinesIn (doc: Document): ReadonlySet<Outline> {
  return stores.get(doc)?.outlines ?? NONE;
}

function measure (doc: Document): void {
  const store = stores.get(doc);

  if (!store) {
    return;
  }

  const set = backdrops.get(doc);

  if (set && !doc.defaultView) {
    dropAll(set);
    return;
  }

  // With a backdrop registered, its triggers say when a computed radius can have changed
  const restyle = !set || set.radiusSeen !== set.styleGen;
  // Text and label boxes sit in frame px, so only a restyle, a text change, or a transition inside glass moves them
  const rewalk = !set || restyle || set.textGen !== store.textSeen || shiftsGlass(set);
  const turn = store.near > 0 ? store.turn % store.near : -1;
  let near = 0;

  let changed = false;
  let clipped = false;

  if (set) {
    // The viewport less scrollbars: the root's client box in standards mode, the body's in quirks mode
    const scroller = doc.scrollingElement;
    const width = scroller ? scroller.clientWidth : doc.defaultView!.innerWidth;
    const height = scroller ? scroller.clientHeight : doc.defaultView!.innerHeight;

    clipped = width !== set.viewW || height !== set.viewH;
    set.viewW = width;
    set.viewH = height;
    set.scrollX = doc.defaultView!.scrollX;
    set.scrollY = doc.defaultView!.scrollY;

    if (set.axesSeen !== set.styleGen) {
      set.axes.clear();
      set.stickies.clear();
      set.axesSeen = set.styleGen;
    }
  }

  for (const outline of store.outlines) {
    if (!outline.frame.isConnected) {
      continue;
    }

    // Glass past the margin can't show; the sight observer queues a measure as it nears
    if (!restyle && store.far.has(outline.frame)) {
      continue;
    }

    const index = near++;
    const moved = outline.measureFrame(restyle, rewalk || index === turn || store.back.has(outline.frame));
    const cut = set ? clipOf(set, outline) : false;

    if (moved || cut) {
      const held = covering.get(outline);

      if (held) wake(held.backdrop);
    }

    changed ||= moved;
    clipped ||= cut;
  }

  if (set) {
    set.boxes.clear();
    set.radiusSeen = set.styleGen;
    store.textSeen = set.textGen;
  }

  // Coverage skipped these while far, even when a restyle measured them
  const returned = store.back.size > 0;

  store.near = near;
  store.turn += 1;
  store.back.clear();

  if (changed) {
    store.frame.request();
    // A box that moved owes the next frame a measure; without it a moving lens redraws only every other frame
    if (set) store.measure.queue();
  }
  // A page at rest under an animating renderer measures every frame and covers nothing
  if (changed || clipped || restyle || returned) oweCover(doc);
}

/* Reads the boxes of the outline's clipping ancestors; true when the box they leave moved */
function clipOf (set: Backdrops, outline: Outline): boolean {
  let clip = clippings.get(outline);

  if (!clip) {
    clip = { set: null, seen: -1, ancestors: [], axes: [], queries: [], left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    clippings.set(outline, clip);
  }

  if (clip.set !== set || clip.seen !== set.styleGen) {
    // A list counted by an earlier registry is dropped uncounted
    const was = clip.set === set ? clip.queries : [];

    clip.set = set;
    clip.seen = set.styleGen;
    clip.ancestors.length = 0;
    clip.axes.length = 0;
    clip.queries = [];

    // An out-of-flow box escapes the clips between it and its containing block
    let skip = roleOf(set, outline.owner) & (FIXED | ABSOLUTE);

    for (let node = flatParent(outline.owner); node; node = flatParent(node)) {
      if (node.nodeType !== 1 || node === set.doc.documentElement) continue;

      const role = roleOf(set, node as Element);

      // A container resized by its other content restyles the glass it queries, with no glass box moving
      if (role & QUERIES) clip.queries.push(node as Element);

      if (skip & FIXED ? !(role & HOLDS_FIXED) : skip & ABSOLUTE ? !(role & HOLDS_ABSOLUTE) : false) continue;

      skip = role & (FIXED | ABSOLUTE);

      if ((role & 3) === 0) continue;

      clip.ancestors.push(node as Element);
      clip.axes.push(role & 3);
    }

    // Counted before the old list is released: a count that touched 0 would observe again, and observing fires a restyle
    for (const node of clip.queries) {
      const count = set.queried.get(node) ?? 0;

      if (count === 0) set.sizes?.observe(node);
      set.queried.set(node, count + 1);
    }

    for (const node of was) unquery(set, node);
  }

  let left = -Infinity;
  let top = -Infinity;
  let right = Infinity;
  let bottom = Infinity;

  for (let i = 0; i < clip.ancestors.length; i++) {
    const box = boxOf(set, clip.ancestors[i]!);

    if (clip.axes[i]! & 1) {
      left = Math.max(left, box.left);
      right = Math.min(right, box.right);
    }

    if (clip.axes[i]! & 2) {
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.bottom);
    }
  }

  // Infinity against Infinity is NaN, which counts as unmoved
  if (!(Math.abs(left - clip.left) > WRITE_THRESHOLD || Math.abs(top - clip.top) > WRITE_THRESHOLD
    || Math.abs(right - clip.right) > WRITE_THRESHOLD || Math.abs(bottom - clip.bottom) > WRITE_THRESHOLD)) {
    return false;
  }

  clip.left = left;
  clip.top = top;
  clip.right = right;
  clip.bottom = bottom;

  return true;
}

function unquery (set: Backdrops, node: Element): void {
  const count = set.queried.get(node) ?? 0;

  if (count > 1) {
    set.queried.set(node, count - 1);
    return;
  }

  set.queried.delete(node);
  set.sizes?.unobserve(node);
}

// Bits of roleOf(): 1 and 2 are the clipped axes (x, y)
const FIXED = 4;
const ABSOLUTE = 8;
const HOLDS_FIXED = 16;
const HOLDS_ABSOLUTE = 32;
const STICKY = 64;
const QUERIES = 128;

function axesOf (set: Backdrops, el: Element): number {
  return roleOf(set, el) & 3;
}

/* The axes the box clips, how it is positioned, and which out-of-flow descendants take it as their containing block */
function roleOf (set: Backdrops, el: Element): number {
  let role = set.axes.get(el);

  if (role !== undefined) {
    return role;
  }

  const style = getComputedStyle(el);
  const none  = style.display === 'none' || style.display === 'contents';
  let   axes  = 0;

  // Overflow does not apply to a box that is not there or is inline
  if (none || style.display === 'inline') {
    axes = 0;
  } else if (/paint|strict|content/.test(style.contain) || style.contentVisibility === 'auto' || style.contentVisibility === 'hidden') {
    axes = 3;
  } else {
    axes = (style.overflowX !== 'visible' ? 1 : 0) | (style.overflowY !== 'visible' ? 2 : 0);
  }

  // The body's overflow belongs to the viewport while the root's is visible
  if (axes !== 0 && el === set.doc.body && axesOf(set, set.doc.documentElement) === 0) axes = 0;

  const holdsFixed = !none && (style.transform !== 'none' || style.translate !== 'none' || style.rotate !== 'none' || style.scale !== 'none'
    || style.perspective !== 'none' || style.filter !== 'none' || (style.backdropFilter ?? 'none') !== 'none'
    || /layout|paint|strict|content/.test(style.contain) || style.contentVisibility === 'auto' || style.contentVisibility === 'hidden'
    || (style.containerType ?? 'normal') !== 'normal' || /transform|perspective|filter/.test(style.willChange));

  role = axes
    | (style.position === 'fixed' ? FIXED : style.position === 'absolute' ? ABSOLUTE : style.position === 'sticky' ? STICKY : 0)
    | (holdsFixed ? HOLDS_FIXED | HOLDS_ABSOLUTE : !none && style.position !== 'static' ? HOLDS_ABSOLUTE : 0)
    | (!none && /size/.test(style.containerType ?? '') ? QUERIES : 0);

  set.axes.set(el, role);

  return role;
}

// Sticky ancestors under the root's scrollport, any of which pins the glass when stuck
const stickies: Element[] = [];

/* True when the element stays put in the viewport as the root scrolls */
function pinnedOf (set: Backdrops, el: Element): boolean {
  const root = set.doc.documentElement;
  let fixed = false;

  stickies.length = 0;

  for (let node: Node | null = el; node; node = flatParent(node)) {
    if (node.nodeType !== 1 || node === root) continue;

    const role = roleOf(set, node as Element);

    // A fixed box ignores every ancestor up to one that holds it, and is pinned when none does
    if (fixed) {
      if (!(role & HOLDS_FIXED)) continue;
      fixed = false;
    }

    if (role & FIXED) {
      fixed = true;
      continue;
    }

    // A scroller between a sticky box and the root is the box's scrollport
    if (role & 3 && node !== set.doc.body) stickies.length = 0;
    if (role & STICKY) stickies.push(node as Element);
  }

  return fixed || stickies.some((box) => stuck(set, box));
}

/* True when a sticky box under the root's scrollport sits at its top or bottom inset */
function stuck (set: Backdrops, el: Element): boolean {
  let insets = set.stickies.get(el);

  if (!insets) {
    const style = getComputedStyle(el);

    insets = [style.top === 'auto' ? NaN : parseFloat(style.top), style.bottom === 'auto' ? NaN : parseFloat(style.bottom)];
    set.stickies.set(el, insets);
  }

  const rect = el.getBoundingClientRect();

  return Math.abs(rect.top - insets[0]) <= WRITE_THRESHOLD || Math.abs(set.viewH - insets[1] - rect.bottom) <= WRITE_THRESHOLD;
}

// Overflow clips at the padding box, inside the borders and scrollbars
function boxOf (set: Backdrops, el: Element): Box {
  let box = set.boxes.get(el);

  if (box) {
    return box;
  }

  const rect = el.getBoundingClientRect();
  const html = el as Partial<HTMLElement>;

  if (html.offsetWidth && html.offsetHeight) {
    const kx = rect.width / html.offsetWidth;
    const ky = rect.height / html.offsetHeight;
    const left = rect.left + el.clientLeft * kx;
    const top = rect.top + el.clientTop * ky;

    box = { left, top, right: left + el.clientWidth * kx, bottom: top + el.clientHeight * ky };
  } else {
    box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  }

  set.boxes.set(el, box);

  return box;
}

export type BackdropApi = 'webgl2' | 'webgpu';

/** Glass in the browser's top layer (a modal `<dialog>`, a `popover`) is not handled. The library's modals do not use the top layer. */
export interface RegisterBackdropOptions {
  canvas: HTMLCanvasElement;
  /* Glass in this element's flat tree is covered. Absent: glass in the whole document is covered. When two backdrops cover one outline, the deeper scope wins, then the later registration. */
  scope?: Element | null;
  api: BackdropApi;
  /** Runs in the engine's after-phase: after registration, after a change to a lens, the rect, the lights, or a report, and after request(). It never runs while the canvas is out of the page or before the first measure. Requests in one frame give one call. A throw is logged, the backdrop stays registered, and the next call has `dirty` true. */
  render (frame: BackdropFrame): void;
  /** Runs with `false` when the canvas stops being drawable and with `true` when it starts again. A canvas is not drawable while it is out of the page, has no area, or is hidden by `visibility` or `content-visibility`, and after unregister(). render() does not run then, so a backdrop that draws outside its canvas hides that drawing at `false`. A throw is logged. */
  drawable? (on: boolean): void;
}

/** A rect in CSS px from the canvas's top left. */
export interface BackdropClip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface BackdropLens {
  readonly outline: Outline;
  /* 0–1: how far the lens flattens the luminance behind the label. It is 0 under contrast="none" or "halo", or over an even backdrop, and 1 before a report. */
  flatten: number;
  /* The owner's quality, capped by `frame.quality`. */
  quality: Quality;
  /* The part of the outline that clipping ancestors show, or null when no ancestor clips it. The registry always sets it. */
  clip?: BackdropClip | null;
  /* The merge group: lenses with the same nonzero group merge, and every member is at the same depth under this backdrop. 0 for none. The registry always sets it. */
  group?: number;
  /* 0–1: the product of the computed opacity of the owner and its composed ancestors, read after a style change. The registry always sets it. */
  opacity?: number;
  /* True when the outline stays put in the viewport as the root scrolls: under a fixed box, or a sticky box stuck to the root's scrollport. The registry always sets it. */
  pinned?: boolean;
  /* True when the owner has `data-droplet-glass-bridge`: the lens merges with near lenses at its depth in any group, keeps its shape where it overlaps them, and draws over them. The registry always sets it. */
  bridge?: boolean;
}

/** The lens inputs of one frame. The registry reuses this object, the `lenses` array, and each lens. Keep no reference after render() returns. */
export interface BackdropFrame {
  /* The covered outlines: the unpinned, then the pinned, each shallowest first with a bridge last at its depth. Pinned glass draws over every unpinned depth, as the boxes that pin it most often stack over the page. The array can be empty. */
  readonly lenses: readonly BackdropLens[];
  /* The root's scroll offset in CSS px when the outlines were last measured. A layer that scrolls with the page and is placed at this offset shows its unpinned lenses on their content while the browser scrolls ahead of the main thread. The registry always sets them. */
  readonly scrollX?: number;
  readonly scrollY?: number;
  /* Null when no light scope applies at the canvas. Empty when a scope applies no lights. */
  readonly lights: readonly Light[] | null;
  /* (0, 1]: the fraction of the scene resolution that the lens pass works at. The guard lowers it. 1 is full resolution. */
  readonly lensScale: number;
  /* The highest quality for this frame. The quality of each lens is at or below it. */
  readonly quality: Quality;
  /* True when a lens input changed since the last call, or when the last render() threw. It tells nothing about the scene of the renderer. */
  readonly dirty: boolean;
  /* The canvas's rect in viewport CSS px from the last measure. It is never null inside render(). */
  readonly rect: DOMRectReadOnly | null;
  /* Seconds since the last engine tick, 0–0.033. */
  readonly dt: number;
  /* The frame's timestamp in ms. */
  readonly now: number;
}

export interface BackdropHandle {
  readonly api: BackdropApi;
  readonly canvas: HTMLCanvasElement;
  /* Asks for one more render(). A renderer that animates calls it from each render(), and stops when the tab is hidden or motion is reduced. */
  request (): void;
  /** Sets the per-channel lowest and highest red, green, and blue (0–1, sRGB-encoded) behind one covered outline, or behind the whole canvas when `outline` is null. Do not give the two colors of lowest and highest luminance: stepInk() holds AA over a saturated backdrop only with per-channel bounds. Call it in render() or after a GPU readback. A whole-canvas report is also accepted before the first render(). The registry discards a report for an outline that this backdrop does not cover, and each report made while the canvas is disconnected. It clamps values to 0–1 and orders them per channel. It stores the first report, and a later report when a channel moves more than 2 of 255. A stored change asks for one more render() when a lens uses it. A report for one outline applies until the center of the outline moves 8 CSS px, its size changes 8 CSS px, or the canvas changes size. Then the whole-canvas report applies. With `text`, the report describes the backdrop behind that index of the outline's text boxes (`Outline.texts`). It lasts through the next lensesDrawn() call for the outline, so report each text box on every lens frame. It ends early when the outline moves or its text boxes change. Its text shadow reads `darkest` and `brightest`. The registry stores `typicalDark` and `typicalBright` but nothing reads them, since the text ink follows the theme. */
  reportBehind (outline: Outline | null, darkest: RGB, brightest: RGB, text?: number, typicalDark?: RGB, typicalBright?: RGB): void;
  /* Gives the GPU time in ms of the last lens pass. */
  reportGpuTime (ms: number): void;
  /* The last 8 render() times in ms, newest last. The array is updated in place. */
  readonly cpuMs: readonly number[];
  /* The last 8 values given to reportGpuTime(), newest last. The array is updated in place. */
  readonly gpuMs: readonly number[];
  /** Ends the backdrop. A renderer whose context is lost calls it, and registers again after the restore. A canvas out of the page only suspends the backdrop until it is back in the same document. */
  unregister (): void;
}

interface Frame {
  lenses: BackdropLens[];
  scrollX: number;
  scrollY: number;
  lights: readonly Light[] | null;
  lensScale: number;
  quality: Quality;
  dirty: boolean;
  rect: DOMRectReadOnly | null;
  dt: number;
  now: number;
}

interface Backdrop {
  set: Backdrops;
  canvas: HTMLCanvasElement;
  scope: Element | null;
  render: (frame: BackdropFrame) => void;
  drawable: ((on: boolean) => void) | undefined;
  handle: BackdropHandle;
  engine: AfterFrameHandle;
  frame: Frame;
  asked: boolean;
  dirty: boolean;
  sortOwed: boolean;
  // Rises when the canvas rect moves
  rectGen: number;
  live: boolean;
  // The canvas is out of the page: no lenses, no renders
  suspended: boolean;
  whole: Behind | null;
  // Flat-tree depth of the scope, -1 without one; set by each cover pass
  reach: number;
  // Lens group ids by container id, then by depth
  groups: Map<number, number[]>;
  cpuMs: number[];
  gpuMs: number[];
  // The newest GPU ms and when it came, and whether a pass drew a lens since the guard last read
  gpuLast: number;
  gpuAt: number;
  drewLens: boolean;
}

interface Behind {
  dark: [number, number, number];
  bright: [number, number, number];
}

interface TextBehind extends Behind {
  typical: Behind;
  // Cover.passes when reported, and the box then, body px
  pass: number;
  box: [number, number, number, number];
}

// Body px a text box may move before its report no longer describes what is behind it
const TEXT_MOVE = 2;

interface Cover {
  backdrop: Backdrop;
  lens: BackdropLens;
  own: Behind | null;
  // Per text box, by its index in Outline.texts, while `textIndex` matches the outline's
  texts: TextBehind[];
  textIndex: number;
  // lensesDrawn() calls that named this lens; a text report lasts through the next
  passes: number;
  // Canvas-relative CSS px of the outline's center when `own` was reported; NaN until both rects exist
  ax: number;
  ay: number;
  // The outline's box and the canvas's size when `own` was reported, CSS px
  aw: number;
  ah: number;
  cw: number;
  ch: number;
  clip: { x: number; y: number; width: number; height: number };
  // Whether the last lens pass drew this lens, the lensesDrawn() call that last named it, and whether it drew with a mate
  drawn: boolean;
  drawnAt: number;
  mated: boolean;
  protect: boolean;
  quality: Quality;
  styled: boolean;
  placed: number;
  rectSeen: number;
  version: number;
}

interface Backdrops {
  doc: Document;
  list: Backdrop[];
  measure: { queue(): void; remove(): void };
  sizes: ResizeObserver | null;
  unwatch: () => void;
  // The guard's notch, which every frame in the document carries
  lensScale: number;
  cap: Quality;
  // Set by any measure; one coverage pass runs before the next render, over both measurers' rects
  coverOwed: boolean;
  // Rises on each trigger that can change a computed style; each cached read keeps the value it last saw
  styleGen: number;
  radiusSeen: number;
  qualitySeen: number;
  lightsSeen: number;
  lightGen: number;
  // Elements with a transition or animation running over glass, with how many each runs
  moving: Map<Element, number>;
  // The same for every other element, which can shift glass or the text inside it but change no style glass reads
  shifting: Map<Element, number>;
  // Rises on each change that can move text inside glass without a restyle
  textGen: number;
  // ms: until when, and from when, measures look for Web Animations
  scriptsUntil: number;
  scriptsAt: number;
  observer: MutationObserver | null;
  mutated: (records: MutationRecord[]) => void;
  // Records taken during quiet writes, and how deep they nest; the outermost hands the page's records to mutated()
  held: MutationRecord[];
  quiet: number;
  // Web Animations over glass, which fire no start or end event
  scripted: Set<Animation>;
  // Every Web Animation the scan found over glass, with what it last saw; finish, cancel, and remove restyle through `replayed`
  heard: Map<Animation, Heard>;
  replayed: () => void;
  // Viewport CSS px and the root's scroll offset, read with the outlines
  viewW: number;
  viewH: number;
  scrollX: number;
  scrollY: number;
  // Which axes each ancestor clips (1 x, 2 y), valid for one style generation
  axes: Map<Element, number>;
  // Each sticky ancestor's top and bottom insets, CSS px or NaN for auto, valid for one style generation
  stickies: Map<Element, [number, number]>;
  axesSeen: number;
  // Size query containers over glass under the size observer, with how many outlines sit in each
  queried: Map<Element, number>;
  // Each clipping ancestor's padding box, valid for one measure
  boxes: Map<Element, Box>;
}

interface Heard {
  state: AnimationPlayState;
  time: number | string | null;
  effect: AnimationEffect | null;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// An outline's clipping ancestors, rebuilt per style generation, and the box their clips leave
interface Clipping extends Box {
  set: Backdrops | null;
  seen: number;
  ancestors: Element[];
  axes: number[];
  queries: Element[];
}

const backdrops = new WeakMap<Document, Backdrops>();
// Where a document's next registry starts its styleGen, so a cache keyed on an earlier registry's value never matches
const generations = new WeakMap<Document, number>();
const covering = new WeakMap<Outline, Cover>();
const clippings = new WeakMap<Outline, Clipping>();

// Kept per renderer for the guard
const TIMINGS = 8;
// A box may overhang its canvas by this much, CSS px, and still count as inside
const INSIDE = 0.5;
// A reported bound must move this far before the owner repaints, so an animated backdrop doesn't repaint every covered host every frame
const BEHIND_STEP = 2 / 255;
// CSS px an outline may move over its canvas before its own report gives way to the whole-canvas one
const REPORT_REACH = 8;
// The backdrop contrast at which flattening is full: past 4.5:1 it competes with the label as hard as AA allows
const FLATTEN_FULL = Math.log(4.5);
// Hz measures look for Web Animations at, except for SCRIPT_WATCH ms after a publish or a restyling mutation, when each
// measure looks, since an overlay's fade starts later
const SCRIPT_HZ = 15;
const SCRIPT_WATCH = 300;


/** Hands `render` the covered glass outlines at most once a frame, from the engine's after-phase. The library never reads the canvas. `frame.quality` is the glass guard's quality cap, and `frame.lensScale` is its lens scale. */
export function registerBackdrop (options: RegisterBackdropOptions): BackdropHandle {
  const { canvas, render, api } = options;

  if (!canvas || typeof canvas.getBoundingClientRect !== 'function') throw new TypeError('registerBackdrop: canvas must be a canvas element');
  if (typeof render !== 'function') throw new TypeError('registerBackdrop: render must be a function');
  if (api !== 'webgl2' && api !== 'webgpu') throw new TypeError(`registerBackdrop: api must be 'webgl2' or 'webgpu', not ${String(api)}`);

  const set = backdropsOf(canvas.ownerDocument);
  const cpuMs: number[] = [];
  const gpuMs: number[] = [];

  const backdrop: Backdrop = {
    set, canvas, render, cpuMs, gpuMs,
    drawable: options.drawable,
    scope:    options.scope ?? null,
    handle:   null as unknown as BackdropHandle,
    engine:   null as unknown as AfterFrameHandle,
    frame:    { lenses: [], scrollX: 0, scrollY: 0, lights: null, lensScale: 1, quality: 'high', dirty: true, rect: null, dt: 0, now: 0 },
    asked:    false,
    dirty:    true,
    sortOwed: false,
    rectGen:  0,
    live:     true,
    suspended: false,
    whole:    null,
    reach:    -1,
    groups:   new Map(),
    gpuLast:  Number.NaN,
    gpuAt:    -Infinity,
    drewLens: false,
  };

  backdrop.handle = {
    api, canvas, cpuMs, gpuMs,
    request: () => {
      if (!backdrop.live) return;

      backdrop.asked = true;
      backdrop.engine.request();
    },
    reportBehind: (outline, darkest, brightest, text, typicalDark, typicalBright) => report(backdrop, outline, darkest, brightest, text, typicalDark, typicalBright),
    reportGpuTime: (ms) => gpuTime(backdrop, ms),
    unregister: () => unregister(backdrop),
  };

  framed.set(backdrop.frame, backdrop);
  set.list.push(backdrop);
  set.sizes?.observe(canvas);
  set.lightsSeen = -1;
  backdrop.engine = engine.afterFrame((dt, now) => run(backdrop, dt, now));
  queueMeasures(set);

  return backdrop.handle;
}

/* True when a registered backdrop draws this outline's lens */
export function outlineCovered (outline: Outline): boolean {
  return covering.has(outline);
}

/* True when the outline is covered, or a backdrop in its document may yet cover it */
export function outlineBacked (outline: Outline): boolean {
  return covering.has(outline) || (backdrops.get(outline.owner.ownerDocument)?.list.length ?? 0) > 0;
}

/* True while the lens under this outline is on the canvas; a covered outline has none when the pack skipped it or the pass failed */
export function lensDrawn (outline: Outline): boolean {
  return covering.get(outline)?.drawn === true;
}

/* True while the last lens pass drew this lens with a mate, so its fill and rim belong to the merged shape */
export function lensMerged (outline: Outline): boolean {
  const held = covering.get(outline);

  return !!held && held.drawn && held.mated;
}

let drawCall = 0;

/** Records which lenses of `frame` the lens pass drew: the first `count` entries of `drawn`. A lens pass calls it after each draw, and with a count of 0 when it draws no lens. The owner of a lens that changes is asked to repaint. */
export function lensesDrawn (frame: BackdropFrame, drawn: ReadonlyArray<Outline | null>, count: number): void {
  drawCall += 1;

  for (let i = 0; i < count; i++) {
    const held = covering.get(drawn[i]!);

    if (held) held.drawnAt = drawCall;
  }

  for (const lens of frame.lenses) {
    const held = covering.get(lens.outline);
    const on = held?.drawnAt === drawCall;

    if (held) {
      held.passes += 1;
      // A text no longer reported falls back to the host's bounds, which only a paint reads
      if (held.texts.some((t) => t && held.passes - t.pass === 2)) repaint(lens.outline.owner);
    }
    const mated = on && lens.outline.mates > 0;

    if (held && (held.drawn !== on || held.mated !== mated)) {
      const lost = held.drawn && !on;

      held.drawn = on;
      held.mated = mated;

      // A gained lens drew no fill, which the host hands over only at its next paint, so the canvas keeps this frame's fill
      if (lost) repaintNow(lens.outline.owner);
      else repaint(lens.outline.owner);
    }
  }
}

/* Copies what the backdrop reported behind one of a covered outline's text boxes, its extremes or with `typical` its typical bounds; false when nothing was */
export function textBehind (outline: Outline, text: number, darkest: [number, number, number], brightest: [number, number, number], typical = false): boolean {
  const held = covering.get(outline);
  const reported = held && textsOf(held, outline)[text];
  const behind = reported && held.passes - reported.pass <= 1 ? (typical ? reported.typical : reported) : undefined;

  if (!behind || !reported || !held) {
    return false;
  }

  // Text that moved inside a still body keeps its index, so only its box shows the report is out of date
  if (reported.box.some((v, k) => Math.abs(v - outline.texts[2 + 6 * text + k]!) > TEXT_MOVE)) {
    wake(held.backdrop);
    return false;
  }

  for (let i = 0; i < 3; i++) {
    darkest[i] = behind.dark[i]!;
    brightest[i] = behind.bright[i]!;
  }

  return true;
}

/* Copies what the backdrop reported behind a covered outline; false when it is not covered or nothing was reported */
export function backdropBehind (outline: Outline, darkest: [number, number, number], brightest: [number, number, number]): boolean {
  const cover = covering.get(outline);
  const behind = cover && (cover.own ?? cover.backdrop.whole);

  if (!behind) {
    return false;
  }

  for (let i = 0; i < 3; i++) {
    darkest[i] = behind.dark[i]!;
    brightest[i] = behind.bright[i]!;
  }

  return true;
}

function backdropsOf (doc: Document): Backdrops {
  let set = backdrops.get(doc);

  if (set) {
    return set;
  }

  const view = doc.defaultView;
  const restyle = (): void => {
    set!.styleGen += 1;
    queueMeasures(set!);
  };
  // A text change can move a box but not change a computed style, unless the text is a style sheet's
  const mutated = (records: MutationRecord[]): void => {
    let style = false;
    let text = false;

    for (const record of records) {
      if (record.type === 'characterData') {
        if (record.target.parentNode?.nodeName === 'STYLE') style = true;
        else text ||= inGlass(set!, record.target);
      } else if (record.type !== 'attributes' || record.attributeName !== 'style' || moves(set!, record.target as Element) || inGlass(set!, record.target)) {
        // An inline style restyles only its element and what it holds, so one neither in glass nor around it changes nothing glass reads
        style = true;
      }

      if (style) break;
    }

    if (text) set!.textGen += 1;
    if (!style) {
      queueMeasures(set!);
      return;
    }

    set!.scriptsUntil = performance.now() + SCRIPT_WATCH;
    restyle();
  };
  const ended = (event: Event): void => {
    const target = event.target as Element | null;

    settleMotion(set!, target);
    settleCount(set!.shifting, target);

    if (target?.nodeType === 1 && !moves(set!, target) && !inGlass(set!, target)) queueMeasures(set!);
    else restyle();
  };
  const begin = (event: Event): void => {
    const target = event.target as Element;

    if (target?.nodeType !== 1) return;

    if (!moves(set!, target)) {
      set!.shifting.set(target, (set!.shifting.get(target) ?? 0) + 1);
      return;
    }

    set!.moving.set(target, (set!.moving.get(target) ?? 0) + 1);
    restyle();
    for (const backdrop of set!.list) backdrop.engine.request();
  };
  // A scroller in glass, or glass that scrolls, moves its text with no mutation
  const scrolled = (event: Event): void => {
    const target = event.target as Node | null;

    if (target?.nodeType === 1 && inGlass(set!, target, true)) set!.textGen += 1;
  };
  const replayed = (): void => {
    if (backdrops.get(doc) !== set) return;

    restyle();
    for (const backdrop of set!.list) backdrop.engine.request();
  };
  // A page kept for back and forward navigation comes back with its backdrops
  const hidden = (event: PageTransitionEvent): void => {
    if (!event.persisted) dropAll(set!);
  };

  // Nothing reports a box that moves without a resize or a scroll, so any change that can shift layout asks for a read
  const mutations = view ? new view.MutationObserver(mutated) : null;
  const sizes = view && 'ResizeObserver' in view ? new view.ResizeObserver(restyle) : null;

  mutations?.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
  sizes?.observe(doc.documentElement);
  view?.addEventListener('resize', restyle);
  view?.addEventListener('droplet-theme-change', restyle);
  view?.addEventListener('pagehide', hidden);
  doc.addEventListener('transitionend', ended, true);
  doc.addEventListener('animationend', ended, true);
  doc.fonts?.addEventListener('loadingdone', restyle);
  doc.addEventListener('transitionrun', begin, true);
  doc.addEventListener('animationstart', begin, true);
  doc.addEventListener('transitioncancel', ended, true);
  doc.addEventListener('animationcancel', ended, true);
  doc.addEventListener('scroll', scrolled, { capture: true, passive: true });

  const notch = slotOf(doc);

  set = {
    doc, sizes, mutated, replayed,
    observer:    mutations,
    held:        [],
    quiet:       0,
    list:        [],
    measure:     watchMeasure(doc, () => measureCanvases(doc)),
    lensScale:   notch.lensScale,
    cap:         notch.cap,
    coverOwed:   false,
    styleGen:    generations.get(doc) ?? 0,
    radiusSeen:  -1,
    qualitySeen: -1,
    lightsSeen:  -1,
    lightGen:    -1,
    moving:      new Map(),
    shifting:    new Map(),
    textGen:     0,
    scriptsUntil: performance.now() + SCRIPT_WATCH,
    scriptsAt:   -Infinity,
    scripted:    new Set(),
    heard:       new Map(),
    viewW:       Infinity,
    viewH:       Infinity,
    scrollX:     0,
    scrollY:     0,
    axes:        new Map(),
    stickies:    new Map(),
    axesSeen:    -1,
    queried:     new Map(),
    boxes:       new Map(),
    unwatch:     () => {
      mutations?.disconnect();
      sizes?.disconnect();
      view?.removeEventListener('resize', restyle);
      view?.removeEventListener('droplet-theme-change', restyle);
      view?.removeEventListener('pagehide', hidden);
      doc.removeEventListener('transitionend', ended, true);
      doc.removeEventListener('animationend', ended, true);
      doc.fonts?.removeEventListener('loadingdone', restyle);
      doc.removeEventListener('transitionrun', begin, true);
      doc.removeEventListener('animationstart', begin, true);
      doc.removeEventListener('transitioncancel', ended, true);
      doc.removeEventListener('animationcancel', ended, true);
      doc.removeEventListener('scroll', scrolled, true);
      for (const animation of set!.heard.keys()) unhear(set!, animation);
    },
  };
  backdrops.set(doc, set);

  return set;
}

function queueMeasures (set: Backdrops): void {
  set.measure.queue();
  stores.get(set.doc)?.measure.queue();
}

// Coverage waits for the render, so it sees the rects of every measurer in the batch
function oweCover (doc: Document): void {
  const set = backdrops.get(doc);

  if (!set || set.coverOwed) {
    return;
  }

  set.coverOwed = true;

  for (const backdrop of set.list) backdrop.engine.request();
}

function unregister (backdrop: Backdrop): void {
  if (!backdrop.live) {
    return;
  }

  const set = backdrop.set;

  backdrop.live = false;
  backdrop.asked = false;
  backdrop.engine.remove();
  if (hasArea(backdrop.frame.rect)) tellDrawable(backdrop, false);
  set.list.splice(set.list.indexOf(backdrop), 1);
  if (!set.list.some((other) => other.canvas === backdrop.canvas)) set.sizes?.unobserve(backdrop.canvas);

  // At once, so tiers flip with no measure between
  for (const lens of backdrop.frame.lenses) release(lens.outline);

  backdrop.frame.lenses.length = 0;

  if (set.list.length === 0) {
    set.measure.remove();
    set.unwatch();
    backdrops.delete(set.doc);
    generations.set(set.doc, set.styleGen + 1);
  } else {
    // Another backdrop may take the lenses this one held
    oweCover(set.doc);
  }
}

// A removed or navigated frame's document has no view, and its backdrops can never render again
function dropAll (set: Backdrops): void {
  for (let i = set.list.length - 1; i >= 0; i--) unregister(set.list[i]!);
}

function run (backdrop: Backdrop, dt: number, now: number): boolean {
  const set = backdrop.set;

  if (!set.doc.defaultView) {
    dropAll(set);
    return false;
  }

  if (backdrop.canvas.ownerDocument !== set.doc) {
    unregister(backdrop);
    return false;
  }

  const moving = stillMoving(set);

  // A running transition can change a radius or a quality on any frame
  if (moving) {
    set.styleGen += 1;
    queueMeasures(set);
  }

  if (set.coverOwed) cover(set);

  const frame = backdrop.frame;
  const rect = frame.rect;

  // Every after-callback runs each tick; only a request or a lens change renders, and never before the canvas has an area
  if (!backdrop.live || backdrop.suspended || !rect || rect.width <= 0 || rect.height <= 0 || (!backdrop.asked && !backdrop.dirty)) {
    return moving;
  }

  // An animating renderer reads rects every frame, so a box moved by a running transition trails by one frame
  if (backdrop.asked) queueMeasures(set);

  frame.dirty = backdrop.dirty || frame.lensScale !== set.lensScale || frame.quality !== set.cap || frame.scrollX !== set.scrollX || frame.scrollY !== set.scrollY;
  frame.scrollX = set.scrollX;
  frame.scrollY = set.scrollY;
  frame.lensScale = set.lensScale;
  frame.quality = set.cap;
  frame.dt = dt;
  frame.now = now;
  // Cleared first, so a request() inside render() survives
  backdrop.asked = false;
  backdrop.dirty = false;

  const begin = performance.now();

  try {
    backdrop.render(frame);
  } catch (error) {
    // The engine drops the ask of a callback that throws, so the flag follows; the frame never drew
    backdrop.asked = false;
    backdrop.dirty = true;
    // Every owner takes its fill and the CSS path back
    lensesDrawn(frame, [], 0);
    throw error;
  } finally {
    keep(backdrop.cpuMs, performance.now() - begin);
  }

  return moving;
}

function measureCanvases (doc: Document): void {
  const set = backdrops.get(doc);

  if (!set) {
    return;
  }

  if (!doc.defaultView) {
    dropAll(set);
    return;
  }

  const now = performance.now();

  // Here, not at the mutation: an overlay's outline publishes after its open attribute, and its fade starts later still
  if (now < set.scriptsUntil || now >= set.scriptsAt) {
    set.scriptsAt = now + 1000 / SCRIPT_HZ;
    findScripted(set);
  }

  const lights = set.lightsSeen !== set.styleGen || set.lightGen !== lightGeneration();

  let changed = false;

  set.lightsSeen = set.styleGen;
  set.lightGen = lightGeneration();

  // Backward, since unregister() takes the backdrop out of the list
  for (let i = set.list.length - 1; i >= 0; i--) {
    const backdrop = set.list[i]!;
    const frame = backdrop.frame;
    const canvas = backdrop.canvas;

    if (canvas.ownerDocument !== doc) {
      unregister(backdrop);
      continue;
    }

    if (!canvas.isConnected) {
      suspend(backdrop);
      continue;
    }

    const resumed = backdrop.suspended;

    backdrop.suspended = false;

    const box = canvas.getBoundingClientRect();
    // A canvas hidden by visibility or content-visibility keeps its box, so it reads as no area, as under display: none
    const rect = canvas.checkVisibility?.({ visibilityProperty: true }) === false ? new DOMRectReadOnly(box.left, box.top, 0, 0) : box;
    const last = frame.rect;

    if (hasArea(rect) !== hasArea(last)) tellDrawable(backdrop, hasArea(rect));

    // A step into or out of zero area counts at any size: render() must never get an empty rect that reads as drawable
    if (!last || (rect.width > 0 && rect.height > 0) !== (last.width > 0 && last.height > 0)
      || Math.abs(rect.left - last.left) > WRITE_THRESHOLD || Math.abs(rect.top - last.top) > WRITE_THRESHOLD
      || Math.abs(rect.width - last.width) > WRITE_THRESHOLD || Math.abs(rect.height - last.height) > WRITE_THRESHOLD) {
      frame.rect = rect;
      backdrop.rectGen += 1;
      changed = true;
      wake(backdrop);
    }

    if (!lights && !resumed) {
      continue;
    }

    // lightsFor() can build a fresh array per call, so lights compare by value
    const next = lightsFor(canvas);

    if (next !== frame.lights && !(next && frame.lights && sameLights(next, frame.lights))) {
      frame.lights = next;
      wake(backdrop);
    }
  }

  if (changed) oweCover(doc);
}

const owners = new Set<Element>();
const GROUP_ATTRIBUTE = 'data-droplet-glass-group';
const BRIDGE_ATTRIBUTE = 'data-droplet-glass-bridge';
const containers = new WeakMap<Element, number>();
let containerCount = 0;
let groupCount = 0;
let container: Element | null = null;
const corner = { x: 0, y: 0 };
const spot = { x: 0, y: 0 };
// The outline's box in viewport CSS px, and the part of it on screen
const shape: Box = { left: 0, top: 0, right: 0, bottom: 0 };
const seen: Box = { left: 0, top: 0, right: 0, bottom: 0 };
const area: Box = { left: 0, top: 0, right: 0, bottom: 0 };

// Pure over the stored rects; runs once per batch, before the next render
function cover (set: Backdrops): void {
  const doc = set.doc;
  const outlines = stores.get(doc)?.outlines ?? NONE;
  const restyle = set.qualitySeen !== set.styleGen;

  set.coverOwed = false;
  set.qualitySeen = set.styleGen;
  owners.clear();

  for (const outline of outlines) owners.add(outline.owner);
  for (const backdrop of set.list) backdrop.reach = backdrop.scope ? reachOf(backdrop.scope) : -1;

  const far = stores.get(doc)?.far;

  for (const outline of outlines) {
    // Glass past the sight margin, which its last measure left uncovered
    if (far?.has(outline.frame) && !covering.has(outline)) continue;

    const depth = depthOf(outline.owner);
    const prior = covering.get(outline)?.backdrop ?? null;

    outline.group = container ? containerId(container) : 0;
    const next = pick(set, outline);

    if (depth !== outline.depth) {
      outline.depth = depth;

      if (prior) {
        prior.sortOwed = true;
        wake(prior);
      }
    }

    if (prior !== next) {
      if (prior) uncover(outline, true);
      if (next) enter(next, outline);

      repaint(outline.owner);
    }

    const held = covering.get(outline);

    if (!held) {
      continue;
    }

    clipLens(held, outline);

    const pinned = pinnedOf(set, outline.owner);

    if (pinned !== held.lens.pinned) {
      held.lens.pinned = pinned;
      held.backdrop.sortOwed = true;
      wake(held.backdrop);
    }

    const group = outline.group === 0 ? 0 : lensGroup(held.backdrop, outline.group, depth);

    if (group !== held.lens.group) {
      held.lens.group = group;
      wake(held.backdrop);
    }

    if (restyle || !held.styled) {
      const protect = protects(outline.owner);
      const quality = lowerQuality(readQuality(outline.owner), set.cap);
      const opacity = opacityOf(outline.frame);
      const bridge = outline.owner.hasAttribute(BRIDGE_ATTRIBUTE);

      held.styled = true;

      if (bridge !== held.lens.bridge) {
        held.lens.bridge = bridge;
        held.backdrop.sortOwed = true;
        wake(held.backdrop);
      }

      if (opacity !== held.lens.opacity) {
        held.lens.opacity = opacity;
        wake(held.backdrop);
      }

      if (protect !== held.protect || quality !== held.quality) {
        held.protect = protect;
        held.quality = quality;
        held.lens.quality = quality;
        reflatten(held);
        wake(held.backdrop);
      }
    }

    if (held.placed !== outline.placed || held.rectSeen !== held.backdrop.rectGen || held.version !== outline.version) {
      held.placed = outline.placed;
      held.rectSeen = held.backdrop.rectGen;
      held.version = outline.version;
      wake(held.backdrop);

      // A report made elsewhere on the canvas, or at another size, does not describe what is behind
      if ((held.own || held.texts.length) && stale(held, outline)) {
        held.own = null;
        held.texts.length = 0;
        reflatten(held);
        repaint(outline.owner);
      }
    }
  }

  owners.clear();

  for (const backdrop of set.list) {
    if (!backdrop.sortOwed) continue;

    // Stable, so equal keys keep the order they entered in
    backdrop.frame.lenses.sort((a, b) => Number(!!a.pinned) - Number(!!b.pinned) || a.outline.depth - b.outline.depth || Number(!!a.bridge) - Number(!!b.bridge));
    backdrop.sortOwed = false;
  }
}

// The frame's composed opacity, which the lens takes, since the backdrop canvas lies outside the host's stacking context
function opacityOf (frame: Element): number {
  let opacity = 1;

  for (let node: Node | null = frame; node && opacity > 0; node = flatParent(node)) {
    if (node.nodeType !== 1) continue;

    const style = getComputedStyle(node as Element);
    const value = parseFloat(style.opacity);

    // A display: contents box, such as a slot, paints no opacity of its own
    if (Number.isFinite(value) && style.display !== 'contents') opacity *= Math.min(1, Math.max(0, value));
  }

  return opacity;
}

/* The backdrop that draws this outline's lens: the deepest scope over it, then the later registration */
function pick (set: Backdrops, outline: Outline): Backdrop | null {
  if (outline.version === 0 || !outline.frame.isConnected || outline.owner.ownerDocument !== set.doc || !visible(set, outline)) {
    return null;
  }

  let best: Backdrop | null = null;

  for (const backdrop of set.list) {
    if (best && backdrop.reach < best.reach) continue;
    if (!inside(backdrop)) continue;
    if (backdrop.scope && !within(outline.owner, backdrop.scope)) continue;

    best = backdrop;
  }

  return best;
}

/* Writes `shape` and `seen`; false when no part of the outline is on screen */
function visible (set: Backdrops, outline: Outline): boolean {
  if (!extent(outline, shape)) {
    return false;
  }

  const clip = clippings.get(outline);

  seen.left = Math.max(shape.left, 0, clip?.left ?? -Infinity);
  seen.top = Math.max(shape.top, 0, clip?.top ?? -Infinity);
  seen.right = Math.min(shape.right, set.viewW, clip?.right ?? Infinity);
  seen.bottom = Math.min(shape.bottom, set.viewH, clip?.bottom ?? Infinity);

  return seen.right > seen.left && seen.bottom > seen.top;
}

/* Reads `seen`: the visible part lies over the canvas */
function inside (backdrop: Backdrop): boolean {
  const rect = backdrop.frame.rect;

  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return false;
  }

  return seen.left >= rect.left - INSIDE && seen.top >= rect.top - INSIDE
    && seen.right <= rect.right + INSIDE && seen.bottom <= rect.bottom + INSIDE;
}

/* Reads `shape`; the viewport never sets a clip, since the canvas ends the draw there */
function clipLens (held: Cover, outline: Outline): void {
  const clip = clippings.get(outline);
  const rect = held.backdrop.frame.rect!;
  const lens = held.lens;
  const cut = clip !== undefined && (clip.left > shape.left + INSIDE || clip.top > shape.top + INSIDE
    || clip.right < shape.right - INSIDE || clip.bottom < shape.bottom - INSIDE);

  if (!cut) {
    if (lens.clip !== null) {
      lens.clip = null;
      wake(held.backdrop);
    }

    return;
  }

  const left = Math.max(shape.left, clip.left);
  const top = Math.max(shape.top, clip.top);
  const x = left - rect.left;
  const y = top - rect.top;
  const width = Math.min(shape.right, clip.right) - left;
  const height = Math.min(shape.bottom, clip.bottom) - top;
  const box = held.clip;

  if (lens.clip === box && Math.abs(box.x - x) <= WRITE_THRESHOLD && Math.abs(box.y - y) <= WRITE_THRESHOLD
    && Math.abs(box.width - width) <= WRITE_THRESHOLD && Math.abs(box.height - height) <= WRITE_THRESHOLD) {
    return;
  }

  box.x = x;
  box.y = y;
  box.width = width;
  box.height = height;
  lens.clip = box;
  wake(held.backdrop);
}

function enter (backdrop: Backdrop, outline: Outline): void {
  const lens: BackdropLens = { outline, flatten: 1, quality: 'medium', clip: null, group: 0, opacity: 1, pinned: false, bridge: false };
  const held: Cover = {
    backdrop, lens,
    own: null, texts: [], textIndex: outline.textIndex, passes: 0, ax: NaN, ay: NaN, aw: 0, ah: 0, cw: 0, ch: 0,
    clip: { x: 0, y: 0, width: 0, height: 0 },
    drawn: false, drawnAt: 0, mated: false,
    protect: true, quality: 'medium', styled: false,
    placed: outline.placed, rectSeen: backdrop.rectGen, version: outline.version,
  };

  covering.set(outline, held);
  backdrop.frame.lenses.push(lens);
  backdrop.sortOwed = true;
  reflatten(held);
  wake(backdrop);
}

/* `live` hands a drawn lens back before the frame shows; teardown defers, since a host leaving glass uncovers before its glass state is gone */
function uncover (outline: Outline, live = false): void {
  const cover = covering.get(outline);

  if (!cover) {
    return;
  }

  const lenses = cover.backdrop.frame.lenses;

  covering.delete(outline);
  lenses.splice(lenses.indexOf(cover.lens), 1);
  wake(cover.backdrop);

  if (!cover.drawn || !outline.owner.isConnected) return;
  if (live) repaintNow(outline.owner);
  else repaint(outline.owner);
}

// A host that left its fill and rim to a drawn lens paints them before the frame shows, as lensesDrawn() does for a lost lens
function release (outline: Outline): void {
  const drawn = covering.get(outline)?.drawn === true;

  covering.delete(outline);
  if (drawn && outline.owner.isConnected) repaintNow(outline.owner);
  else repaint(outline.owner);
}

/* The outline's bounding box in viewport CSS px; false while its rect is unread or the box has no area */
function extent (outline: Outline, out: Box): boolean {
  const box = outline.rect;

  if (!box || outline.frameW <= 0 || outline.frameH <= 0) {
    return false;
  }

  const kx = box.width / outline.frameW;
  const ky = box.height / outline.frameH;

  out.left = Infinity;
  out.top = Infinity;
  out.right = -Infinity;
  out.bottom = -Infinity;

  for (let i = 0; i < 4; i++) {
    outline.toFrame(i & 1 ? outline.maxX : outline.minX, i & 2 ? outline.maxY : outline.minY, corner);
    out.left = Math.min(out.left, box.left + corner.x * kx);
    out.top = Math.min(out.top, box.top + corner.y * ky);
    out.right = Math.max(out.right, box.left + corner.x * kx);
    out.bottom = Math.max(out.bottom, box.top + corner.y * ky);
  }

  return out.right > out.left && out.bottom > out.top;
}

/* The outline's center in CSS px from the canvas's top left; false while either rect is unread */
function placement (backdrop: Backdrop, outline: Outline, out: { x: number; y: number }): boolean {
  const rect = backdrop.frame.rect;
  const box = outline.rect;

  if (!rect || !box || outline.frameW <= 0 || outline.frameH <= 0) {
    return false;
  }

  out.x = box.left + (outline.cx * box.width) / outline.frameW - rect.left;
  out.y = box.top + (outline.cy * box.height) / outline.frameH - rect.top;

  return true;
}

/* Pins a per-outline report to where the outline sits and how big it and the canvas are */
function anchor (held: Cover, outline: Outline): void {
  const rect = held.backdrop.frame.rect;

  if (!rect || !placement(held.backdrop, outline, spot) || !extent(outline, area)) {
    held.ax = held.ay = NaN;
    return;
  }

  held.ax = spot.x;
  held.ay = spot.y;
  held.aw = area.right - area.left;
  held.ah = area.bottom - area.top;
  held.cw = rect.width;
  held.ch = rect.height;
}

function stale (held: Cover, outline: Outline): boolean {
  const rect = held.backdrop.frame.rect;

  if (!rect || !placement(held.backdrop, outline, spot) || !extent(outline, area)) {
    return false;
  }

  // Reported before both rects were read
  if (Number.isNaN(held.ax)) {
    anchor(held, outline);
    return false;
  }

  return !(Math.hypot(spot.x - held.ax, spot.y - held.ay) <= REPORT_REACH)
    || Math.abs(rect.width - held.cw) > WRITE_THRESHOLD || Math.abs(rect.height - held.ch) > WRITE_THRESHOLD
    || Math.abs(area.right - area.left - held.aw) > REPORT_REACH || Math.abs(area.bottom - area.top - held.ah) > REPORT_REACH;
}

// The flat tree, as lightsFor() walks it, plus slots: a slotted node's parent is its slot; lifted() mirrors it
function flatParent (node: Node): Node | null {
  const slot = (node as Partial<Element>).assignedSlot;

  if (slot) {
    return slot;
  }

  const parent = node.parentNode;

  return parent && parent.nodeType === 11 && 'host' in parent ? (parent as ShadowRoot).host : parent;
}

function within (el: Element, scope: Element): boolean {
  for (let node: Node | null = el; node; node = flatParent(node)) {
    if (node === scope) return true;
  }

  return false;
}

// Glass ancestors in the flat tree, and the nearest group container into `container`; reads `owners`, filled by cover()
function depthOf (el: Element): number {
  let depth = 0;

  container = null;

  for (let node = flatParent(el); node; node = flatParent(node)) {
    if (owners.has(node as Element)) depth += 1;
    if (!container && node.nodeType === 1 && (node as Element).hasAttribute(GROUP_ATTRIBUTE)) container = node as Element;
  }

  return depth;
}

function containerId (el: Element): number {
  let id = containers.get(el);

  if (id === undefined) {
    id = ++containerCount;
    containers.set(el, id);
  }

  return id;
}

// One id per container, depth, and backdrop, so the pack merges no pair that differs in any of them
function lensGroup (backdrop: Backdrop, container: number, depth: number): number {
  let byDepth = backdrop.groups.get(container);

  if (!byDepth) {
    byDepth = [];
    backdrop.groups.set(container, byDepth);
  }

  return byDepth[depth] ??= ++groupCount;
}

function reachOf (el: Element): number {
  let depth = 0;

  for (let node = flatParent(el); node; node = flatParent(node)) depth += 1;

  return depth;
}

function report (backdrop: Backdrop, outline: Outline | null, darkest: RGB, brightest: RGB, text?: number, typicalDark: RGB = darkest, typicalBright: RGB = brightest): void {
  // A readback that lands while the canvas is away describes a scene the canvas does not show
  if (!backdrop.live || backdrop.suspended) {
    return;
  }

  if (outline !== null && text !== undefined) {
    const held = covering.get(outline);
    const at = Math.floor(text);

    if (held?.backdrop !== backdrop || !(at >= 0 && at < TEXT_CAP)) return;

    const texts = textsOf(held, outline);
    // A report past its pass is no longer read, so its return is a first report that repaints
    const first = !texts[at] || held.passes - texts[at].pass > 1;
    const behind = texts[at] ??= { dark: [0, 0, 0], bright: [1, 1, 1], typical: { dark: [0, 0, 0], bright: [1, 1, 1] }, pass: 0, box: [0, 0, 0, 0] };
    const moved = settle(behind, darkest, brightest, first);

    behind.pass = held.passes;
    for (let k = 0; k < 4; k++) behind.box[k] = outline.texts[2 + 6 * at + k]!;

    if (settle(behind.typical, typicalDark, typicalBright, first) || moved) repaint(outline.owner);

    return;
  }

  if (outline === null) {
    const first = backdrop.whole === null;

    if (!settle(backdrop.whole ??= { dark: [0, 0, 0], bright: [1, 1, 1] }, darkest, brightest, first)) return;

    let used = false;

    for (const lens of backdrop.frame.lenses) {
      const held = covering.get(lens.outline)!;

      if (held.own) continue;

      used = true;
      reflatten(held);
      repaint(lens.outline.owner);
    }

    if (used) wake(backdrop);

    return;
  }

  const held = covering.get(outline);

  if (held?.backdrop !== backdrop) {
    return;
  }

  const first = held.own === null;

  anchor(held, outline);

  // Flattening reads the report, so a still backdrop renders once more
  if (settle(held.own ??= { dark: [0, 0, 0], bright: [1, 1, 1] }, darkest, brightest, first)) {
    reflatten(held);
    wake(backdrop);
    repaint(outline.owner);
  }
}

function textsOf (held: Cover, outline: Outline): TextBehind[] {
  if (held.textIndex !== outline.textIndex) {
    held.textIndex = outline.textIndex;
    held.texts.length = 0;
  }

  return held.texts;
}

// Sanitized and ordered per channel; stored only past BEHIND_STEP, so a slow drift still lands once it adds up
function settle (behind: Behind, darkest: RGB, brightest: RGB, force: boolean): boolean {
  let moved = force;

  for (let i = 0; i < 3 && !moved; i++) {
    const a = unit(darkest[i], 0);
    const b = unit(brightest[i], 1);

    moved = Math.abs(Math.min(a, b) - behind.dark[i]!) > BEHIND_STEP || Math.abs(Math.max(a, b) - behind.bright[i]!) > BEHIND_STEP;
  }

  if (!moved) {
    return false;
  }

  for (let i = 0; i < 3; i++) {
    const a = unit(darkest[i], 0);
    const b = unit(brightest[i], 1);

    behind.dark[i] = Math.min(a, b);
    behind.bright[i] = Math.max(a, b);
  }

  return true;
}

const unit = (value: number | undefined, fallback: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value!)) : fallback);

// WCAG relative luminance without the arrays luminance() builds
const lum = (c: readonly number[]): number => 0.2126 * linear(c[0]!) + 0.7152 * linear(c[1]!) + 0.0722 * linear(c[2]!);

// Smoothstep over the log of the backdrop's contrast ratio; unreported counts as the widest spread
function reflatten (held: Cover): void {
  const behind = held.own ?? held.backdrop.whole;

  if (!held.protect) {
    held.lens.flatten = 0;
    return;
  }

  if (!behind) {
    held.lens.flatten = 1;
    return;
  }

  const t = Math.min(1, Math.log((lum(behind.bright) + 0.05) / (lum(behind.dark) + 0.05)) / FLATTEN_FULL);

  held.lens.flatten = t * t * (3 - 2 * t);
}

function wake (backdrop: Backdrop): void {
  if (!backdrop.live) {
    return;
  }

  backdrop.dirty = true;
  backdrop.engine.request();
}

// The owner's ink steps only in paint()
function repaint (owner: Element): void {
  (owner as Partial<{ requestFrame (): void }>).requestFrame?.();
}

type Repaintable = Partial<{ repaint (): void }>;

// A lens let go in this frame's after-phase left the owner's fill and highlights unpainted, so the owner paints them before the frame shows
function repaintNow (owner: Element): void {
  repaint(owner);

  try {
    (owner as Repaintable).repaint?.();
  } catch (error) {
    console.error(`${LOG_PREFIX} paint error`, error);
  }
}

// The guard's notch and what glass cost since it last read, per document; outlives the backdrops
interface GuardSlot {
  lensScale: number;
  cap: Quality;
  // False while the guard is off, so glass reads no clock for it
  measuring: boolean;
  mainMs: number;
}

/** What glass cost in one document since the guard last read it. */
export interface GlassCost {
  /* Outline captures and lens pass draws, main-thread ms */
  mainMs: number;
  drew: boolean;
  /* The sum, over the backdrops that drew a lens, of each one's newest GPU ms from the last second */
  gpuMs: number;
  /* A backdrop that drew a lens has no GPU time from the last second */
  untimed: boolean;
}

const slots = new WeakMap<Document, GuardSlot>();
const framed = new WeakMap<BackdropFrame, Backdrop>();
// A GPU time older than this, ms, says nothing about this frame's pass
const GPU_FRESH = 1000;

function slotOf (doc: Document): GuardSlot {
  let slot = slots.get(doc);

  if (!slot) slots.set(doc, slot = { lensScale: 1, cap: 'high', measuring: true, mainMs: 0 });

  return slot;
}

/* The guard's notch: every frame carries it, and each lens's quality takes the cap at the next coverage pass */
export function setGuardNotch (doc: Document, lensScale: number, cap: Quality): void {
  const slot = slotOf(doc);

  slot.lensScale = lensScale;
  slot.cap = cap;

  const set = backdrops.get(doc);

  if (!set) return;

  set.lensScale = lensScale;
  set.cap = cap;
  set.styleGen += 1;
  oweCover(doc);
  for (const backdrop of set.list) wake(backdrop);
}

export function guardNotch (doc: Document): { readonly lensScale: number; readonly cap: Quality } {
  return slots.get(doc) ?? DEFAULT_NOTCH;
}

const DEFAULT_NOTCH = { lensScale: 1, cap: 'high' as Quality };

export function setGuardMeasuring (doc: Document, on: boolean): void {
  const slot = slotOf(doc);

  slot.measuring = on;
  slot.mainMs = 0;

  for (const backdrop of backdrops.get(doc)?.list ?? []) backdrop.drewLens = false;
}

export function guardMeasures (doc: Document): boolean {
  return slots.get(doc)?.measuring ?? true;
}

/* False for a frame the registry did not make */
export function measuresFrame (frame: BackdropFrame): boolean {
  const backdrop = framed.get(frame);

  return !!backdrop && guardMeasures(backdrop.set.doc);
}

/* Main-thread ms that glass spent in `doc`, outside the lens pass */
export function chargeGlass (doc: Document, ms: number): void {
  slotOf(doc).mainMs += ms;
}

/* A lens pass's main-thread ms for `frame`, and whether it drew a lens; a frame the registry did not make is ignored */
export function chargePass (frame: BackdropFrame, ms: number, drew: boolean): void {
  const backdrop = framed.get(frame);

  if (!backdrop?.live) return;

  slotOf(backdrop.set.doc).mainMs += ms;
  backdrop.drewLens ||= drew;
}

/* A lens pass's GPU ms for `frame`, as the handle's reportGpuTime() takes it */
export function chargeGpu (frame: BackdropFrame, ms: number): void {
  const backdrop = framed.get(frame);

  if (backdrop) gpuTime(backdrop, ms);
}

function gpuTime (backdrop: Backdrop, ms: number): void {
  if (!backdrop.live || !Number.isFinite(ms)) return;

  keep(backdrop.gpuMs, ms);
  backdrop.gpuLast = ms;
  backdrop.gpuAt = performance.now();
}

/* Fills `out` with what glass cost since the last call, and starts the next count */
export function takeGlassCost (doc: Document, now: number, out: GlassCost): GlassCost {
  const slot = slots.get(doc);

  out.mainMs = slot?.mainMs ?? 0;
  out.drew = false;
  out.gpuMs = 0;
  out.untimed = false;

  if (slot) slot.mainMs = 0;

  for (const backdrop of backdrops.get(doc)?.list ?? []) {
    if (!backdrop.drewLens) continue;

    backdrop.drewLens = false;
    out.drew = true;

    if (now - backdrop.gpuAt < GPU_FRESH) out.gpuMs += backdrop.gpuLast;
    else out.untimed = true;
  }

  return out;
}

export function lensShownIn (doc: Document): boolean {
  for (const backdrop of backdrops.get(doc)?.list ?? []) {
    for (const lens of backdrop.frame.lenses) {
      if (covering.get(lens.outline)?.drawn) return true;
    }
  }

  return false;
}

function keep (list: number[], ms: number): void {
  list.push(ms);

  if (list.length > TIMINGS) list.shift();
}

/* Raises the style counter and queues a measure, for a style change no document observer sees, such as one inside a shadow root */
export function glassStyleChanged (doc: Document): void {
  const set = backdrops.get(doc);

  if (set) {
    set.styleGen += 1;
    queueMeasures(set);
  }
}

const hasArea = (rect: DOMRectReadOnly | null): boolean => !!rect && rect.width > 0 && rect.height > 0;

function tellDrawable (backdrop: Backdrop, on: boolean): void {
  try {
    backdrop.drawable?.(on);
  } catch (error) {
    console.error(`${LOG_PREFIX} drawable error`, error);
  }
}

// Lenses go back to the CSS path; the handle lives on, so a re-parented canvas resumes
function suspend (backdrop: Backdrop): void {
  if (backdrop.suspended) {
    return;
  }

  backdrop.suspended = true;
  if (hasArea(backdrop.frame.rect)) tellDrawable(backdrop, false);
  backdrop.frame.rect = null;
  backdrop.dirty = true;
  // The scene it described is gone by the time the canvas returns
  backdrop.whole = null;

  for (const lens of backdrop.frame.lenses) release(lens.outline);

  backdrop.frame.lenses.length = 0;
  // Another backdrop can take the lenses, and nothing else may ask
  oweCover(backdrop.set.doc);
}

const glassOwners = new Set<Element>();

/* True when `node` sits inside an outline's owner, or with `self` is one, through slots and shadow roots */
function inGlass (set: Backdrops, node: Node, self = false): boolean {
  const outlines = stores.get(set.doc)?.outlines;

  if (!outlines?.size) return false;

  glassOwners.clear();
  for (const outline of outlines) glassOwners.add(outline.owner);

  for (let at: Node | null = self ? node : flatParent(node); at; at = flatParent(at)) {
    if (glassOwners.has(at as Element)) return true;
  }

  return false;
}

// A transition or animation running inside glass can move its text on any frame
function shiftsGlass (set: Backdrops): boolean {
  for (const target of set.shifting.keys()) {
    if (inGlass(set, target)) return true;
  }

  return false;
}

/** Runs `write`, one change of `attribute` on `el` that no measure reads, such as a text glow, out of the document observer's sight. Only that change's record is dropped; every other record counts, a custom element's reaction to it included. */
export function quietly (el: Element, attribute: string, write: () => void): void {
  const set = backdrops.get(el.ownerDocument);
  const observer = set?.observer;

  if (!set || !observer) {
    write();
    return;
  }

  const held = set.held;

  for (const record of observer.takeRecords()) held.push(record);

  // A reaction can write quietly too; its drain takes this write's record into `held`, so the search starts here
  const start = held.length;

  set.quiet += 1;

  try {
    write();
  } finally {
    for (const record of observer.takeRecords()) held.push(record);

    // The write's record queues before any custom element reaction to it runs
    for (let i = start; i < held.length; i++) {
      if (held[i]!.target === el && held[i]!.attributeName === attribute) {
        held.splice(i, 1);
        break;
      }
    }

    if (--set.quiet === 0) {
      const page = held.splice(0);

      // An empty list would still queue a measure
      if (page.length && backdrops.get(set.doc) === set) set.mutated(page);
    }
  }
}

/* Rises with each change that can move a computed style in `doc`; -1 with no backdrop, when nothing counts them */
export function glassStyleGeneration (doc: Document): number {
  return backdrops.get(doc)?.styleGen ?? -1;
}

// A transition on an outline's owner, a registered canvas, or an ancestor of either can move glass or its lens
function moves (set: Backdrops, target: Element): boolean {
  for (const outline of stores.get(set.doc)?.outlines ?? NONE) {
    if (within(outline.owner, target)) return true;
  }

  for (const backdrop of set.list) {
    if (within(backdrop.canvas, target)) return true;
  }

  return false;
}

function settleMotion (set: Backdrops, target: EventTarget | null): void {
  settleCount(set.moving, target);
}

function settleCount (counts: Map<Element, number>, target: EventTarget | null): void {
  const count = counts.get(target as Element);

  if (count === undefined) return;
  if (count > 1) counts.set(target as Element, count - 1);
  else counts.delete(target as Element);
}

// A removed element may never fire its end event, and an infinite one never does
function stillMoving (set: Backdrops): boolean {
  for (const target of set.moving.keys()) {
    if (!target.isConnected || !moves(set, target)) set.moving.delete(target);
  }

  for (const target of set.shifting.keys()) {
    if (!target.isConnected) set.shifting.delete(target);
  }

  for (const animation of set.scripted) {
    if (playing(animation) && targetOf(animation)?.isConnected) continue;

    set.scripted.delete(animation);
    hear(set, animation);
    // Its last frame's opacity and box need a read
    set.styleGen += 1;
    queueMeasures(set);
  }

  return set.moving.size > 0 || set.scripted.size > 0;
}

/* Finds new Web Animations on a glass frame or its flat-tree ancestors; CSS transitions and animations come through their events */
function findScripted (set: Backdrops): void {
  let found = false;

  // Per element: Firefox's document.getAnimations() leaves out shadow trees, where overlays animate their panels
  for (const outline of stores.get(set.doc)?.outlines ?? NONE) {
    // Outlines share ancestors: stop at the first node already read
    for (let node: Node | null = outline.frame; node && !read.has(node); node = flatParent(node)) {
      read.add(node);

      const animations = node.nodeType === 1 ? (node as Partial<Element>).getAnimations?.() : undefined;

      for (const animation of animations ?? []) {
        if ('transitionProperty' in animation || 'animationName' in animation) continue;

        walked.add(animation);

        if (set.scripted.has(animation)) continue;

        // One that ran its course between scans applies through its fill, so it restyles once; its events tell of a replay
        if (playing(animation)) set.scripted.add(animation);
        else if (same(set.heard.get(animation), animation)) continue;

        hear(set, animation);
        found = true;
      }
    }
  }

  // Cancelled, replaced, or no longer over glass: its last fill needs one more read
  for (const animation of set.heard.keys()) {
    if (walked.has(animation)) continue;

    unhear(set, animation);
    set.scripted.delete(animation);
    found = true;
  }

  read.clear();
  walked.clear();

  if (!found) return;

  set.styleGen += 1;
  queueMeasures(set);
  for (const backdrop of set.list) backdrop.engine.request();
}

const read = new Set<Node>();
const walked = new Set<Animation>();
const SETTLES = ['finish', 'cancel', 'remove'] as const;

function hear (set: Backdrops, animation: Animation): void {
  if (!set.heard.has(animation)) for (const type of SETTLES) animation.addEventListener(type, set.replayed);

  set.heard.set(animation, { state: animation.playState, time: timeOf(animation), effect: animation.effect });
}

function unhear (set: Backdrops, animation: Animation): void {
  for (const type of SETTLES) animation.removeEventListener(type, set.replayed);

  set.heard.delete(animation);
}

function same (heard: Heard | undefined, animation: Animation): boolean {
  return !!heard && heard.state === animation.playState && heard.time === timeOf(animation) && heard.effect === animation.effect;
}

// A scroll timeline's time is a CSSNumericValue, a new object on each read
function timeOf (animation: Animation): number | string | null {
  const time = animation.currentTime;

  return time === null || typeof time === 'number' ? time : String(time);
}

function playing (animation: Animation): boolean {
  return animation.playState === 'running' || animation.pending;
}

function targetOf (animation: Animation): Element | null {
  const target = (animation.effect as KeyframeEffect | null)?.target;

  return target && target.nodeType === 1 ? target : null;
}
