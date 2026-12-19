export interface Relightable {
  readonly ownerDocument: Document;
  readonly isConnected: boolean;
  readonly canPaint?: boolean;
  frameCost?: number;
  lightCanvases (): HTMLCanvasElement[];
  requestFrame (): void;
}

// ms of relight paints a frame may hold; 240 Hz leaves about 4 ms for everything
const BUDGET_MS = 2.5;
const UNMEASURED_MS = 0.3;
const FLOOR_MS = 0.05;

// A wake the engine never runs (a lost context mid-frame) stops holding allowance after this many ms
const UNPAINTED_MS = 100;

const MARGIN = '50%';

interface Scheduler {
  // Proximity uses the margin; visibility has none and counts clipping by scrollers
  near: IntersectionObserver | null;
  shown: IntersectionObserver | null;
  isNear: WeakMap<Element, boolean>;
  isShown: WeakMap<Element, boolean>;
  owners: WeakMap<Element, Relightable>;
  watched: WeakMap<Relightable, Set<HTMLCanvasElement>>;
  dirty: Set<Relightable>;
  visible: Set<Relightable>;
  margin: Set<Relightable>;
  // Stopped animating while out of view; entering view wakes them
  parked: WeakSet<Relightable>;
  // Budget wakes not yet painted, with when; take clears frameCost and the engine's paint sets it
  woken: Map<Relightable, number>;
  // Firefox and WebKit coarsen performance.now() to about 1 ms, so one reading is 0 or 1 and only the mean holds
  cost: number;
  draining: boolean;
}

const schedulers = new WeakMap<Document, Scheduler>();

// Adoption changes ownerDocument before disconnect runs, so forgetting looks here
const homes = new WeakMap<Relightable, Scheduler>();

function observer (doc: Document, margin: string, seen: (entries: IntersectionObserverEntry[]) => void): IntersectionObserver | null {
  const Observer = doc.defaultView?.IntersectionObserver;

  if (typeof Observer !== 'function') {
    return null;
  }

  // A Document root measures against this document's viewport, so a control in an iframe the parent clips paints.
  // scrollMargin is newer than rootMargin; engines without it ignore the key.
  const init = { root: doc, rootMargin: margin, scrollMargin: margin } as IntersectionObserverInit;

  try {
    return new Observer(seen, init);
  } catch {
    // Engines without a Document root
    return new Observer(seen, { ...init, root: null });
  }
}

function schedulerFor (doc: Document): Scheduler {
  let scheduler = schedulers.get(doc);

  if (!scheduler) {
    const created: Scheduler = {
      near: null, shown: null, isNear: new WeakMap(), isShown: new WeakMap(), owners: new WeakMap(), watched: new WeakMap(),
      dirty: new Set(), visible: new Set(), margin: new Set(), parked: new WeakSet(), woken: new Map(), cost: UNMEASURED_MS, draining: false,
    };

    created.near  = observer(doc, MARGIN, (entries) => nearChanged(created, doc, entries));
    created.shown = observer(doc, '0px', (entries) => shownChanged(created, entries));

    schedulers.set(doc, scheduler = created);
  }

  return scheduler;
}

// Unreported canvases count as near and shown, so nothing waits on an observer's first callback
function any (el: Relightable, state: WeakMap<Element, boolean>): boolean {
  const canvases = el.lightCanvases();

  return canvases.length === 0 || canvases.some((canvas) => state.get(canvas) !== false);
}

// A retired target can have entries queued, so only a watched canvas counts
function ownerOf (scheduler: Scheduler, target: Element): Relightable | undefined {
  const owner = scheduler.owners.get(target);

  return owner && scheduler.watched.get(owner)?.has(target as HTMLCanvasElement) ? owner : undefined;
}

function nearChanged (scheduler: Scheduler, doc: Document, entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    const owner = ownerOf(scheduler, entry.target);

    if (!owner) continue;

    scheduler.isNear.set(entry.target, entry.isIntersecting);

    if (entry.isIntersecting && scheduler.dirty.delete(owner)) {
      enqueue(scheduler, owner, any(owner, scheduler.isShown));
    }
  }

  schedule(scheduler, doc);
}

// Coming into view skips the budget, so a pending control is stale one frame at most
function shownChanged (scheduler: Scheduler, entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    const owner = ownerOf(scheduler, entry.target);

    if (!owner) continue;

    scheduler.isShown.set(entry.target, entry.isIntersecting);

    // Leaving view demotes a queued control, so on-screen ones keep the visible tier's allowance
    if (!entry.isIntersecting) {
      if (scheduler.visible.has(owner) && !any(owner, scheduler.isShown)) enqueue(scheduler, owner, false);
      continue;
    }

    const pending = scheduler.dirty.delete(owner);
    const parked  = scheduler.parked.delete(owner);

    if (scheduler.visible.delete(owner) || scheduler.margin.delete(owner) || pending || parked) {
      owner.requestFrame();
    }
  }
}

function enqueue (scheduler: Scheduler, el: Relightable, visible: boolean): void {
  const [tier, other] = visible ? [scheduler.visible, scheduler.margin] : [scheduler.margin, scheduler.visible];

  // A queued control keeps its place, so a light that moves every frame can't starve the tail
  other.delete(el);
  tier.add(el);
}

function schedule (scheduler: Scheduler, doc: Document): void {
  if (scheduler.draining || scheduler.visible.size + scheduler.margin.size === 0) {
    return;
  }

  scheduler.draining = true;

  // A microtask wakes the first batch in the same frame a direct requestFrame would
  queueMicrotask(() => drain(scheduler, doc));
}

function take (scheduler: Scheduler, tier: Set<Relightable>, room: number, now: number): number {
  for (const el of tier) {
    if (room <= 0) break;

    tier.delete(el);

    // requestFrame is a no-op without a context, so a dead control spends no slot
    if (!el.isConnected || el.canPaint === false) continue;

    el.frameCost = undefined;
    el.requestFrame();
    scheduler.woken.set(el, now);
    room--;
  }

  return room;
}

function drain (scheduler: Scheduler, doc: Document): void {
  const now = performance.now();

  for (const [el, at] of scheduler.woken) {
    if (el.frameCost !== undefined) {
      scheduler.cost += (el.frameCost - scheduler.cost) * 0.05;
      scheduler.woken.delete(el);
    } else if (!el.isConnected || now - at > UNPAINTED_MS) {
      scheduler.woken.delete(el);
    }
  }

  const view = doc.defaultView;

  if (!view) {
    take(scheduler, scheduler.visible, Infinity, now);
    take(scheduler, scheduler.margin, Infinity, now);
  } else if (scheduler.woken.size === 0) {
    const room = Math.floor(BUDGET_MS / Math.max(FLOOR_MS, scheduler.cost));

    // Each tier wakes at least one a frame, so neither starves when paints are slow or the light never rests
    take(scheduler, scheduler.margin, Math.max(1, take(scheduler, scheduler.visible, Math.max(1, room - 1), now) + 1), now);
  }

  if (scheduler.visible.size + scheduler.margin.size === 0) {
    scheduler.draining = false;
    return;
  }

  view!.requestAnimationFrame(() => drain(scheduler, doc));
}

// Reconciles against the current canvases, so a replaced canvas stops being observed
export function watchRelight (el: Relightable): void {
  const scheduler = schedulerFor(el.ownerDocument);

  homes.set(el, scheduler);

  if (!scheduler.near || !scheduler.shown) {
    return;
  }

  let seen = scheduler.watched.get(el);

  if (!seen) {
    scheduler.watched.set(el, seen = new Set());
  }

  const current = el.lightCanvases();

  for (const canvas of seen) {
    if (!current.includes(canvas)) retire(scheduler, seen, canvas);
  }

  for (const canvas of current) {
    if (seen.has(canvas)) continue;

    seen.add(canvas);
    scheduler.owners.set(canvas, el);
    scheduler.near.observe(canvas);
    scheduler.shown.observe(canvas);
  }
}

function retire (scheduler: Scheduler, seen: Set<HTMLCanvasElement>, canvas: HTMLCanvasElement): void {
  seen.delete(canvas);
  scheduler.near?.unobserve(canvas);
  scheduler.shown?.unobserve(canvas);
  scheduler.owners.delete(canvas);
  scheduler.isNear.delete(canvas);
  scheduler.isShown.delete(canvas);
}

// Visible controls repaint first within a per-frame budget; the rest wait until they come near the viewport
export function relight (el: Relightable): void {
  const scheduler = schedulerFor(el.ownerDocument);

  watchRelight(el);

  if (!any(el, scheduler.isNear) && !any(el, scheduler.isShown)) {
    scheduler.dirty.add(el);
    return;
  }

  scheduler.dirty.delete(el);
  enqueue(scheduler, el, any(el, scheduler.isShown));
  schedule(scheduler, el.ownerDocument);
}

/* False when detached or off screen, where entering view requests a frame; true when connected and unobserved */
export function shownOrParked (el: Relightable): boolean {
  if (!el.isConnected) return false;

  const scheduler = homes.get(el);

  if (!scheduler?.shown || any(el, scheduler.isShown)) return true;

  scheduler.parked.add(el);

  return false;
}

const wakes = new Map<Relightable, { at: number; timer: ReturnType<typeof setTimeout> }>();

// A held flash-safety rise lands on this repaint, which skips the light signature check
export function relightAfter (el: Relightable, ms: number): void {
  const at   = performance.now() + ms;
  const wake = wakes.get(el);

  if (wake && wake.at <= at) return;
  if (wake) clearTimeout(wake.timer);

  wakes.set(el, {
    at,
    timer: setTimeout(() => {
      wakes.delete(el);

      if (el.isConnected) relight(el);
    }, ms),
  });
}

export function forgetRelight (el: Relightable): void {
  const wake = wakes.get(el);

  if (wake) {
    clearTimeout(wake.timer);
    wakes.delete(el);
  }

  const scheduler = homes.get(el);

  if (!scheduler) {
    return;
  }

  homes.delete(el);

  const seen = scheduler.watched.get(el);

  for (const canvas of [...seen ?? []]) retire(scheduler, seen!, canvas);

  scheduler.watched.delete(el);
  scheduler.dirty.delete(el);
  scheduler.visible.delete(el);
  scheduler.margin.delete(el);
  scheduler.parked.delete(el);
  scheduler.woken.delete(el);
}
