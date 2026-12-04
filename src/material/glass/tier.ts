import { engine } from '../../core/engine.js';
import type { AfterFrameHandle } from '../../core/engine.js';
import { readQuality } from '../../element/configure.js';
import type { RenderingTier } from '../../element/glass.js';
import { isLegacy } from '../../registry/index.js';
import type { Quality } from '../../resolve/index.js';
import { forcedColorsActive, mediaList, prefersReducedTransparency } from '../../utilities/motion.js';
import type { GlassLayer } from './css.js';

export type OpaqueReason = 'forced-colors' | 'reduced-transparency';

/* Forced colors comes first: system colors paint it, not the bounded tone */
export function opaqueReason (doc: Document | null): OpaqueReason | null {
  if (forcedColorsActive(doc)) {
    return 'forced-colors';
  }

  return prefersReducedTransparency(doc) ? 'reduced-transparency' : null;
}

/* `live` is the tier the surface reaches when nothing forces it opaque */
export function glassTier (doc: Document | null, live: RenderingTier): RenderingTier {
  return opaqueReason(doc) ? 'opaque' : live;
}

/* The CSS path at `quality`: blur at rest only at high, blur in motion except at low */
export function cssTier (quality: Quality, moving: boolean): 'blur' | 'tint' {
  return quality === 'high' || (quality === 'medium' && moving) ? 'blur' : 'tint';
}

export const QUALITY_RANK: Readonly<Record<Quality, number>> = { low: 0, medium: 1, high: 2 };

export function lowerQuality (a: Quality, b: Quality): Quality {
  return QUALITY_RANK[a] <= QUALITY_RANK[b] ? a : b;
}

/* A drawn lens ignores the quality table */
export function surfaceTier (opaque: OpaqueReason | null, lens: boolean, quality: Quality, moving: boolean): RenderingTier {
  if (opaque) return 'opaque';

  return lens ? 'lens' : cssTier(quality, moving);
}

/** Fired on a glass element when its `renderingTier`, effective quality, or lens scale changes. It bubbles, is composed, and is not cancelable. */
export const RENDERING_CHANGE_EVENT = 'droplet-renderingchange';

/** What caused a rendering change. When several apply in one frame, the first in this list wins. `preference`: forced colors or reduced transparency turned on or off. `attribute`: the material, `quality`, `contrast`, a material knob, or `disabled` changed. `guard`: the glass guard changed the effective quality or the lens scale. `backdrop`: a registered backdrop started or stopped drawing the glass, or a `data-droplet-glass-source` mark changed what Firefox bends. `motion`: the surface started or stopped moving, a panel opened or closed, or a scroll paused or gave back the bend. `ready`: the bend's displacement map finished or failed. */
export type RenderingReason = 'preference' | 'attribute' | 'guard' | 'backdrop' | 'motion' | 'ready';

/** The detail of `droplet-renderingchange`. */
export interface RenderingChangeDetail {
  readonly tier: RenderingTier | null;
  readonly quality: Quality;
  /** 1, 0.75, or 0.5: the fraction of the scene resolution that the element's lens refracts at. The guard lowers it. The edge, fill, and light of the lens always draw at the full resolution of the canvas. The value is 1 when no lens is drawn. */
  readonly lensScale: number;
  readonly reason: RenderingReason;
}

/* The reasons a call site knows; motion, and a lens's backdrop, come from what changed */
export type NoticedReason = 'preference' | 'attribute' | 'guard' | 'backdrop' | 'ready';

// A cause that adds no flag, so the change reads as motion
type Cause = NoticedReason | 'motion';

interface TierElement extends HTMLElement {
  readonly renderingTier: RenderingTier | null;
}

interface Sent {
  tier: RenderingTier | null;
  quality: Quality;
  lensScale: number;
  flags: number;
  // Layers fading out; the element waits for their strip, so a fade reports once with its cause
  holds: number;
  // The document's guard step this element last saw
  step: number;
}

const FLAG: Readonly<Record<NoticedReason, number>> = { preference: 1, attribute: 2, guard: 4, ready: 8, backdrop: 16 };

const LAYERED: ReadonlySet<RenderingTier | null> = new Set(['blur', 'refract', 'mirror']);

const sent = new WeakMap<Element, Sent>();
// Swapped at each flush, so a listener's change lands in the next one
let pending = new Set<TierElement>();
let running = new Set<TierElement>();
let flusher: AfterFrameHandle | null = null;

function stateOf (el: Element): Sent {
  let state = sent.get(el);

  if (!state) {
    state = { tier: null, quality: 'high', lensScale: 1, flags: 0, holds: 0, step: guardSteps.get(el.ownerDocument) ?? 0 };
    sent.set(el, state);
  }

  return state;
}

/* Records a reason for the element's next change without asking for a flush */
export function flagTier (el: TierElement, reason: NoticedReason): void {
  stateOf(el).flags |= FLAG[reason];
}

let cause: Cause | null = null;

/* A 'ready' notice inside `notify` counts as `reason`, since the hosts' layer callbacks all name 'ready' */
export function causeTier (reason: Cause, notify: () => void): void {
  const prior = cause;

  cause = reason;

  try {
    notify();
  } finally {
    cause = prior;
  }
}

/* Queues a compare of the element's rendering state after the engine's next paints */
export function noticeTier (el: TierElement, reason?: NoticedReason): void {
  const state = stateOf(el);
  const step  = guardSteps.get(el.ownerDocument) ?? 0;

  if (reason === 'ready' && cause) reason = cause === 'motion' ? undefined : cause;

  if (reason) state.flags |= FLAG[reason];

  // The first notice after a guard step, which comes with the paint that applies it
  if (state.step !== step) {
    state.step = step;
    state.flags |= FLAG.guard;
  }

  pending.add(el);
  (flusher ??= engine.afterFrame(flushTiers)).request();
}

/* The quality the element renders at; the guard's cap lowers it */
export function effectiveQuality (el: Element): Quality {
  return memberOf.get(el)?.effective ?? readQuality(el);
}

export function lensScaleOf (el: Element): number {
  return memberOf.get(el)?.lensScale ?? 1;
}

const guardSteps = new WeakMap<Document, number>();

/* After the guard changes a document's notch: every member steps again, and its next change carries the reason 'guard' */
export function guardStepped (doc: Document): void {
  guardSteps.set(doc, (guardSteps.get(doc) ?? 0) + 1);

  for (const member of [...watches.get(doc)?.members ?? []]) member.prefer();
}

const NO_MEMBERS: ReadonlySet<GlassMember> = new Set();

export function glassMembers (doc: Document): ReadonlySet<GlassMember> {
  return watches.get(doc)?.members ?? NO_MEMBERS;
}

function reasonFor (flags: number, before: Sent, tier: RenderingTier | null, quality: Quality, lensScale: number): RenderingReason {
  // Only a preference makes a glass surface opaque, whichever notice saw it first; to or from null is the material's change
  if (flags & FLAG.preference || (before.tier !== null && tier !== null && (before.tier === 'opaque') !== (tier === 'opaque'))) return 'preference';
  if (flags & FLAG.attribute) return 'attribute';
  // A step changes quality or lens scale; a tier that moves with no such change in the same flush has another cause
  if (flags & FLAG.guard && (before.quality !== quality || before.lensScale !== lensScale)) return 'guard';

  if (flags & FLAG.backdrop || (before.tier === 'lens') !== (tier === 'lens') || before.lensScale !== lensScale) return 'backdrop';

  // A layer that only gains or loses its map term; a layer with no blur shows `tint` until the term lands, and a blur that
  // settles to `tint` while a map bakes is motion
  const mapped = (t: RenderingTier | null): boolean => t === 'refract' || t === 'mirror';

  return flags & FLAG.ready && (LAYERED.has(before.tier) || before.tier === 'tint') && (LAYERED.has(tier) || tier === 'tint') && mapped(before.tier) !== mapped(tier) ? 'ready' : 'motion';
}

function flushTiers (): boolean {
  if (pending.size === 0) return false;

  const batch = pending;

  pending = running;
  running = batch;

  try {
    for (const el of batch) {
      const state = sent.get(el)!;

      // Its release notices it again; a listener earlier in this flush that noticed it leaves it for the next
      if (state.holds > 0 || pending.has(el)) continue;

      if (!el.isConnected || isLegacy(el)) {
        state.flags = 0;
        continue;
      }

      const tier  = el.renderingTier;
      const flags = state.flags;

      state.flags = 0;

      // Quality and lens scale mean nothing on a surface that is not glass
      if (tier === null && state.tier === null) continue;

      const quality   = effectiveQuality(el);
      const lensScale = lensScaleOf(el);

      if (tier === state.tier && quality === state.quality && lensScale === state.lensScale) continue;

      const reason = reasonFor(flags, state, tier, quality, lensScale);

      state.tier = tier;
      state.quality = quality;
      state.lensScale = lensScale;

      const View = el.ownerDocument.defaultView;
      const detail: RenderingChangeDetail = { tier, quality, lensScale, reason };

      el.dispatchEvent(new (View?.CustomEvent ?? CustomEvent)(RENDERING_CHANGE_EVENT, { bubbles: true, composed: true, cancelable: false, detail }));
    }
  } finally {
    batch.clear();
  }

  return false;
}

// ms past a fade's end before its hold lets go, whatever its promise does
const HOLD_MARGIN = 100;

const holding = new WeakSet<Animation>();

/* Call after `layer.hold(false)`: a layer still filtered is fading, and the element's tier holds until it strips */
export function holdTier (el: TierElement, layer: GlassLayer | null | undefined): void {
  const fade = layer?.filtered ? layer.el.getAnimations?.().at(-1) : undefined;

  if (!fade || holding.has(fade)) return;

  const state = stateOf(el);
  const view  = el.ownerDocument.defaultView;
  const timing = fade.effect?.getComputedTiming();
  const left  = Number(timing?.endTime ?? 0) - Number(fade.currentTime ?? 0);
  let   held  = true;
  // Either path may come first; a fade that strips after the timer let go still owes its event
  const done  = (): void => {
    if (held) state.holds -= 1;

    held = false;
    noticeTier(el);
  };
  // The element's window at release time, which an adoption may have changed
  const later = (): void => {
    const now = el.ownerDocument.defaultView;

    if (now) now.setTimeout(done, 0);
    else done();
  };

  holding.add(fade);
  state.holds += 1;
  // A paused fade never settles its promise
  view?.setTimeout(done, Math.max(0, Number.isFinite(left) ? left : 0) + HOLD_MARGIN);
  // The strip runs in the finish event, after the promise settles; a cancel strips first
  fade.finished.then(later, done);
}

/** A glass host or surface that a preference flip or a guard step must step again. */
export interface GlassMember {
  readonly host: TierElement;
  readonly quality: Quality;
  /* The quality its last paint or step rendered at, after the guard's cap */
  readonly effective: Quality;
  /* The guard's lens scale while a backdrop draws one of its lenses, else 1 */
  readonly lensScale: number;
  prefer (): void;
}

// Mirror motion.ts's queries and TRANSPARENCY_CHANGE in theme/runtime.ts
const PREFERENCE_QUERIES = ['(prefers-reduced-transparency: reduce)', '(forced-colors: active)'];
const TRANSPARENCY_CHANGE = 'droplet-transparency-change';

interface PreferenceWatch {
  members: Set<GlassMember>;
  reason: OpaqueReason | null;
  lists: MediaQueryList[];
  view: Window | null;
  onChange: () => void;
}

const watches = new WeakMap<Document, PreferenceWatch>();
const joined = new WeakMap<GlassMember, Document>();
const memberOf = new WeakMap<Element, GlassMember>();

/* One watcher per document, alive while the document holds glass */
export function joinGlass (member: GlassMember, doc: Document): void {
  const prior = joined.get(member);

  if (prior === doc) return;
  if (prior) leaveGlass(member);

  let watch = watches.get(doc);

  if (!watch) {
    const lists: MediaQueryList[] = [];

    for (const query of PREFERENCE_QUERIES) {
      const list = mediaList(doc, query);

      if (list) lists.push(list);
    }

    const made: PreferenceWatch = { members: new Set(), reason: opaqueReason(doc), lists, view: doc.defaultView, onChange: () => {
      const reason = opaqueReason(doc);

      if (reason === made.reason) return;

      made.reason = reason;

      for (const each of [...made.members]) {
        each.prefer();
        noticeTier(each.host, 'preference');
      }
    } };

    for (const list of lists) list.addEventListener?.('change', made.onChange);

    made.view?.addEventListener(TRANSPARENCY_CHANGE, made.onChange);
    watches.set(doc, made);
    watch = made;
  }

  watch.members.add(member);
  joined.set(member, doc);
  memberOf.set(member.host, member);
}

export function leaveGlass (member: GlassMember): void {
  const doc   = joined.get(member);
  const watch = doc && watches.get(doc);

  joined.delete(member);
  if (memberOf.get(member.host) === member) memberOf.delete(member.host);

  if (!doc || !watch) return;

  watch.members.delete(member);

  if (watch.members.size > 0) return;

  for (const list of watch.lists) list.removeEventListener?.('change', watch.onChange);

  watch.view?.removeEventListener(TRANSPARENCY_CHANGE, watch.onChange);
  watches.delete(doc);
}
