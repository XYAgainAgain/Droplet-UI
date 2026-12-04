import { engine } from '../../core/engine.js';
import type { AfterFrameHandle } from '../../core/engine.js';
import type { Quality } from '../../resolve/index.js';
import { guardNotch, lensShownIn, setGuardMeasuring, setGuardNotch, takeGlassCost } from './registry.js';
import type { GlassCost } from './registry.js';
import { glassMembers, guardStepped, lowerQuality, QUALITY_RANK } from './tier.js';

export interface GuardNotch {
  readonly lensScale: number;
  readonly cap: Quality;
}

export const GUARD_LADDER: readonly GuardNotch[] = Object.freeze([
  { lensScale: 1, cap: 'high' },
  { lensScale: 0.75, cap: 'high' },
  { lensScale: 0.5, cap: 'high' },
  { lensScale: 0.5, cap: 'medium' },
  { lensScale: 0.5, cap: 'low' },
]);

// Times in ms
const WINDOW = 1200;
const WARM = 120;
// The interval is re-read every this many kept gaps, so its sort stays off most frames
const RESORT = 60;
const PERCENTILE = 0.02;
const LONGEST_GAP = 250;
const TAU = 250;
const MISS = 1.25;
const SHARE = 0.5;
const BUDGET = 2;
const ESTIMATE = 0.4;
const TRIP = 2000;
const HOLD = 10000;
const MAX_HOLD = 80000;
const HEALTHY = 60000;
const RECENT = 60000;
const WATCH = 2000;

/** One engine tick, as the guard sees it; times in ms. */
export interface GuardSample {
  now: number;
  gap: number;
  /* Not a frame: the first tick after a sleep, or a tick in a hidden document */
  dropped: boolean;
  /* Main-thread ms, plus the lens pass's GPU ms when `timed` */
  glass: number;
  timed: boolean;
  drew: boolean;
  /* Moving blurred layers run on the CSS path */
  css: boolean;
}

/** What a notch would change on the page as it is; read only when a step is due. */
export interface GuardPage {
  readonly lens: boolean;
  /* The highest quality of any glass surface */
  readonly top: Quality;
  /* Filters on the CSS path: one resting, which a medium cap stops, and one moving or floating, which only a low cap stops */
  readonly still?: boolean;
  readonly moving?: boolean;
}

/** The guard's judgment: frame gaps and glass costs in, a notch out. It holds no clock and touches no page. */
export class GuardCore {

  notch = 0;
  /* ms; the 2nd percentile of the kept gaps, NaN until WARM are kept */
  interval = Number.NaN;
  /* Smoothed: the frame gap, the measured glass cost, and that cost with the GPU estimate */
  gap = 0;
  cost = 0;
  cause = 0;
  /* ms the next step down waits after the last */
  hold = HOLD;
  holdUntil = -Infinity;
  /* The notch a CSS step left, while the guard watches whether it helped */
  trialFrom = -1;

  /* Gaps kept so far, up to the window */
  get kept (): number {
    return this.count;
  }

  sample (s: Readonly<GuardSample>, page: GuardPage): number {
    // A rule must hold for 2 s of frames and health for 60 s, so a sleep or a hidden spell breaks both, and a running watch starts over
    if (s.dropped || !(s.gap > 0) || s.gap > LONGEST_GAP) {
      this.ruleSince = this.cssSince = this.healthySince = Number.NaN;
      if (this.trialFrom >= 0) this.trialAt = s.now;
      return this.notch;
    }

    this.keep(s.gap);

    // The estimate counts no more than the measured cost, so it attributes an overrun only beside one
    const glass = Number.isFinite(s.glass) ? Math.max(0, s.glass) : 0;
    const cause = glass + (s.drew && !s.timed ? Math.min(ESTIMATE, glass) : 0);

    if (this.count === 1) {
      this.gap = s.gap;
      this.cost = glass;
      this.cause = cause;
    } else {
      const k = 1 - Math.exp(-s.gap / TAU);

      this.gap += (s.gap - this.gap) * k;
      this.cost += (glass - this.cost) * k;
      this.cause += (cause - this.cause) * k;
    }

    if (this.count < WARM) return this.notch;

    if (this.fresh >= RESORT || Number.isNaN(this.interval)) this.resort();

    const now  = s.now;
    const miss = this.gap > MISS * this.interval;
    const rule = (miss && this.cause >= SHARE * (this.gap - this.interval)) || this.cost > BUDGET;
    const css  = miss && !rule && s.css;

    this.healthySince = rule ? Number.NaN : Number.isNaN(this.healthySince) ? now : this.healthySince;
    if (now - this.healthySince >= HEALTHY) this.hold = HOLD;

    if (this.trialFrom >= 0) {
      this.watch(now, miss);
      return this.notch;
    }

    this.ruleSince = rule ? (Number.isNaN(this.ruleSince) ? now : this.ruleSince) : Number.NaN;
    this.cssSince = css && now >= this.cssAfter ? (Number.isNaN(this.cssSince) ? now : this.cssSince) : Number.NaN;

    if (now - this.ruleSince >= TRIP) {
      this.ruleSince = Number.NaN;
      this.down(now, below(this.notch, page));
    } else if (now - this.cssSince >= TRIP) {
      const to = belowCss(this.notch, page);

      this.cssSince = Number.NaN;

      if (to !== this.notch) {
        this.trialFrom = this.notch;
        this.trialAt = now;
        this.notch = to;
      }
    } else if (!rule && this.notch > 0 && now >= this.holdUntil) {
      this.up(now, page);
    }

    return this.notch;
  }

  reset (): void {
    this.notch = 0;
    this.interval = Number.NaN;
    this.gap = this.cost = this.cause = 0;
    this.hold = HOLD;
    this.holdUntil = -Infinity;
    this.trialFrom = -1;
    this.count = 0;
    this.head = 0;
    this.fresh = 0;
    this.ruleSince = this.cssSince = this.healthySince = Number.NaN;
    this.lastStep = -Infinity;
    this.cssAfter = -Infinity;
  }

  private gaps = new Float64Array(WINDOW);
  private sorted = new Float64Array(WINDOW);
  private count = 0;
  private head = 0;
  // Kept since the last resort
  private fresh = 0;
  private ruleSince = Number.NaN;
  private cssSince = Number.NaN;
  private healthySince = Number.NaN;
  private lastStep = -Infinity;
  private trialAt = 0;
  // A CSS step that did not help waits out a hold before the next try
  private cssAfter = -Infinity;

  private keep (gap: number): void {
    this.gaps[this.head] = gap;
    this.head = (this.head + 1) % WINDOW;
    this.count = Math.min(this.count + 1, WINDOW);
    this.fresh += 1;
  }

  private resort (): void {
    const view = this.sorted.subarray(0, this.count);

    view.set(this.count < WINDOW ? this.gaps.subarray(0, this.count) : this.gaps);
    view.sort();
    this.interval = view[Math.floor(PERCENTILE * (this.count - 1))]!;
    this.fresh = 0;
  }

  // Doubles the hold when the last step, either way, was under a minute ago
  private down (now: number, to: number): void {
    if (to === this.notch) return;

    if (now - this.lastStep < RECENT) this.hold = Math.min(this.hold * 2, MAX_HOLD);

    this.notch = to;
    this.lastStep = now;
    this.holdUntil = now + this.hold;
  }

  // A climb the page cannot see starts no hold
  private up (now: number, page: GuardPage): void {
    const to = above(this.notch, page);
    const seen = differs(this.notch, to, page);

    this.notch = to;

    if (!seen) return;

    this.lastStep = now;
    this.holdUntil = now + this.hold;
  }

  // A cleared overrun keeps the step as a step down; one that holds for the watch steps back and leaves the hold alone
  private watch (now: number, miss: boolean): void {
    if (!miss) {
      const to = this.notch;

      this.notch = this.trialFrom;
      this.trialFrom = -1;
      this.down(now, to);
    } else if (now - this.trialAt >= WATCH) {
      this.notch = this.trialFrom;
      this.trialFrom = -1;
      this.cssAfter = now + this.hold;
    }
  }

}

function same (a: number, b: number, page: GuardPage): boolean {
  return !differs(a, b, page);
}

function differs (a: number, b: number, page: GuardPage): boolean {
  const x = GUARD_LADDER[a]!;
  const y = GUARD_LADDER[b]!;

  if (x.lensScale !== y.lensScale && page.lens) return true;

  return x.cap !== y.cap && lowerQuality(x.cap, page.top) !== lowerQuality(y.cap, page.top);
}

/* The next notch down that changes the page, or `notch` when none does */
export function below (notch: number, page: GuardPage): number {
  for (let n = notch + 1; n < GUARD_LADDER.length; n++) {
    if (differs(notch, n, page)) return n;
  }

  return notch;
}

/* The next notch down whose cap stops a running CSS filter, or `notch` when none does */
export function belowCss (notch: number, page: GuardPage): number {
  const cap = GUARD_LADDER[notch]!.cap;

  for (let n = notch + 1; n < GUARD_LADDER.length; n++) {
    const next = GUARD_LADDER[n]!.cap;

    if (next !== cap && ((page.still && next !== 'high') || (page.moving && next === 'low'))) return n;
  }

  return notch;
}

/* The highest notch that looks like the nearest one up that changes the page; 0 when none does */
export function above (notch: number, page: GuardPage): number {
  let n = notch - 1;

  while (n >= 0 && same(notch, n, page)) n--;

  if (n < 0) return 0;

  while (n > 0 && same(n, n - 1, page)) n--;

  return n;
}

/** A layer that asks the guard for one of its slots for moving blurred layers. */
export interface SlotLayer {
  readonly doc: Document;
  /* The host treats the surface as moving, so only a low cap stops its filter */
  readonly moving: boolean;
  wake: (() => void) | null;
}

/** The most moving blurred layers one document runs at once; the rest show tint and rim until a slot frees. */
export const MAX_MOVING_LAYERS = 12;

interface Slots {
  held: Set<SlotLayer>;
  waiting: Set<SlotLayer>;
}

const slotsIn = new WeakMap<Document, Slots>();

function slotsOf (doc: Document): Slots {
  let slots = slotsIn.get(doc);

  if (!slots) slotsIn.set(doc, slots = { held: new Set(), waiting: new Set() });

  return slots;
}

/* False queues the layer, which its `wake` hears when a slot frees */
export function claimSlot (layer: SlotLayer): boolean {
  const slots = slotsOf(layer.doc);

  if (slots.held.has(layer)) return true;

  if (slots.held.size < MAX_MOVING_LAYERS) {
    slots.waiting.delete(layer);
    slots.held.add(layer);
    return true;
  }

  slots.waiting.add(layer);
  return false;
}

/* Gives up a slot or a place in the queue; a freed slot wakes everyone queued, and the first to paint takes it */
export function releaseSlot (layer: SlotLayer): void {
  const slots = slotsIn.get(layer.doc);

  if (!slots) return;

  slots.waiting.delete(layer);

  if (!slots.held.delete(layer)) return;

  for (const next of [...slots.waiting]) next.wake?.();
}

const filtering = new WeakMap<Document, Set<SlotLayer>>();

/* Records a layer's filter going on or off; returns how many layers in its document filter */
export function trackFilter (layer: SlotLayer, on: boolean): number {
  let live = filtering.get(layer.doc);

  if (on) {
    if (!live) filtering.set(layer.doc, live = new Set());
    live.add(layer);
  } else {
    live?.delete(layer);
  }

  return live?.size ?? 0;
}

const NO_LAYERS: ReadonlySet<SlotLayer> = new Set();

export function filteredLayers (doc: Document): ReadonlySet<SlotLayer> {
  return filtering.get(doc) ?? NO_LAYERS;
}

export function movingLayers (doc: Document): number {
  return slotsIn.get(doc)?.held.size ?? 0;
}

export function queuedLayers (doc: Document): number {
  return slotsIn.get(doc)?.waiting.size ?? 0;
}

// Mirrors loop() in core/engine.ts
const ENGINE_STEP = 33;
const SAME_TICK = 0.05;

/* False for a tick that is no frame: one in a hidden document, or the first after the engine slept, whose dt runs from the wake and not the last tick */
export function isFrame (dt: number, gap: number, hidden: boolean): boolean {
  return !hidden && !(dt * 1000 < Math.min(gap, ENGINE_STEP) - SAME_TICK);
}

class DocGuard implements GuardPage {

  readonly core = new GuardCore();
  on = true;

  constructor (readonly doc: Document) {
    this.entry = engine.afterFrame(this.tick);
  }

  get lens (): boolean {
    return lensShownIn(this.doc);
  }

  get still (): boolean {
    for (const layer of filteredLayers(this.doc)) if (!layer.moving) return true;

    return false;
  }

  get moving (): boolean {
    for (const layer of filteredLayers(this.doc)) if (layer.moving) return true;

    return false;
  }

  get top (): Quality {
    let top: Quality = 'low';

    for (const member of glassMembers(this.doc)) {
      if (QUALITY_RANK[member.quality] > QUALITY_RANK[top]) top = member.quality;
    }

    return top;
  }

  /* Off puts the document at notch 0 and forgets everything; on starts fresh */
  set (on: boolean): void {
    if (on === this.on) return;

    this.on = on;
    this.last = Number.NaN;
    this.core.reset();
    setGuardMeasuring(this.doc, on);
    this.apply();
  }

  drive (notch: number): void {
    this.core.notch = Math.max(0, Math.min(GUARD_LADDER.length - 1, Math.round(notch)));
    this.core.trialFrom = -1;
    // A driven notch stays until a real step or the switch moves it
    this.core.holdUntil = Infinity;
    this.apply();
  }

  stop (): void {
    this.entry.remove();
    guards.delete(this.doc);
    this.core.reset();
    this.apply();
  }

  private entry: AfterFrameHandle;
  private last = Number.NaN;
  private cost: GlassCost = { mainMs: 0, drew: false, gpuMs: 0, untimed: false };
  private sampled: GuardSample = { now: 0, gap: 0, dropped: false, glass: 0, timed: false, drew: false, css: false };

  // Never asks for a frame: the guard watches the ticks something else keeps running
  private tick = (dt: number, now: number): boolean => {
    const doc = this.doc;

    if (!doc.defaultView || glassMembers(doc).size === 0) {
      this.stop();
      return false;
    }

    const gap = now - this.last;

    this.last = now;

    if (!this.on) return false;

    const s = this.sampled;
    const cost = takeGlassCost(doc, now, this.cost);

    s.now = now;
    s.gap = gap;
    s.dropped = !isFrame(dt, gap, doc.hidden);
    s.glass = cost.mainMs + cost.gpuMs;
    s.timed = !cost.untimed;
    s.drew = cost.drew;
    s.css = movingLayers(doc) > 0;

    const before = this.core.notch;

    if (this.core.sample(s, this) !== before) this.apply();

    return false;
  };

  private apply (): void {
    const rung = GUARD_LADDER[this.core.notch]!;
    const was = guardNotch(this.doc);

    if (rung.lensScale === was.lensScale && rung.cap === was.cap) return;

    setGuardNotch(this.doc, rung.lensScale, rung.cap);
    guardStepped(this.doc);
  }

}

const guards = new WeakMap<Document, DocGuard>();
const switchedOff = new WeakSet<Document>();

/* Starts the document's guard with its first glass member; it stops itself when the last leaves */
export function watchGuard (doc: Document): void {
  if (guards.has(doc)) return;

  const guard = new DocGuard(doc);

  guards.set(doc, guard);
  if (switchedOff.has(doc)) guard.set(false);
}

/** Turns the glass guard on or off for one document. The guard is on by default. Off puts the document at full lens resolution and full quality at once, and forgets what the guard measured. The cap of 12 moving blurred layers per document stays on. */
export function setGlassGuard (on: boolean, options: { document?: Document } = {}): void {
  const doc = options.document ?? (typeof document === 'undefined' ? null : document);

  if (!doc) return;

  if (on) switchedOff.delete(doc);
  else switchedOff.add(doc);

  guards.get(doc)?.set(on);
}

/* The document's guard core, for tests and the viewing page; null while no glass runs */
export function guardOf (doc: Document): GuardCore | null {
  return guards.get(doc)?.core ?? null;
}

/* Puts the document's guard at `notch` as a step would, for tests and the viewing page */
export function driveGuard (doc: Document, notch: number): void {
  guards.get(doc)?.drive(notch);
}
