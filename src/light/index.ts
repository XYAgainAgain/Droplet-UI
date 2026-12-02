import { readScopedAxis } from '../cascade/index.js';
import { sameLights } from './signature.js';
import { admit, markGuarded, rises, transitionLimit, WINDOW_MS } from './flash.js';
import { MAX_LIGHTS_PER_SCOPE, normalizeLight } from './model.js';
import { defaultRig, staticLights } from './rig.js';
import type { ScopeState } from './flash.js';
import type { DropletLight, Light, LightOptions } from './model.js';

export { MAX_LIGHTS_PER_CONTROL, MAX_LIGHTS_PER_SCOPE, normalizeLight, totalLight } from './model.js';
export type { DropletLight, Light, LightColor, LightKind, LightOptions, LightRegion, ResolvedRegion } from './model.js';
export { flashGuarded, noteUnlit, PLAIN_LIGHTS, plainPending, surfaceGate } from './flash.js';
export type { SurfaceGate } from './flash.js';
export { defaultRig, keyRig, staticLights } from './rig.js';

export const LIGHT_CHANGE_EVENT = 'droplet-light-change';

const scopes = new WeakMap<Element | Document, ScopeState>();

// Flash history outlives a clear, so clear-then-set can't reset the count
const afterimages = new WeakMap<Element | Document, { history: number[]; at: number }>();

// Scopes with anchored() lights, the only ones where position and scroll matter
const positionalScopes = new Set<Element | Document>();

// Arrays a scope applied, as against a static or default rig, which says nothing about the scene behind a control
const declared = new WeakSet<readonly Light[]>();

export function isDeclared (lights: readonly Light[] | null): boolean {
  return lights !== null && declared.has(lights);
}

function commit (state: ScopeState, next: readonly Light[], target: Element | Document): void {
  const { lights, owed, wait } = admit(state, next, isDocument(target) ? target : target.ownerDocument);

  state.applied = Object.freeze([...lights]);
  declared.add(state.applied);

  if (owed) {
    state.pending = next;

    const due = performance.now() + Math.max(0, wait);

    // The queued continuation keeps its place unless this one is due sooner
    if (state.timer === undefined || due < state.due) {
      clearTimeout(state.timer);
      state.due   = due;
      state.timer = setTimeout(() => {
        state.timer = undefined;

        const pending = state.pending;

        state.pending = null;

        if (pending) {
          commit(state, pending, target);
        }
      }, Math.max(0, wait));
    }
  } else {
    // A queued continuation would only replay stale light
    clearTimeout(state.timer);
    state.timer   = undefined;
    state.pending = null;
  }

  announce(target);
}

// Node-type checks instead of instanceof, so a scope from a same-origin iframe works
function isDocument (node: Element | Document | Node): node is Document {
  return node.nodeType === 9;
}

export function anchored (light: Light): boolean {
  return light.kind === 'point' || light.region !== null || light.caustics > 0;
}

function announce (target: Element | Document): void {
  const doc   = isDocument(target) ? target : target.ownerDocument;
  const state = scopes.get(target);
  const lit   = state?.applied.some(anchored) ?? false;

  if (state) markGuarded(state.applied, state.flashSafety);

  if (lit) positionalScopes.add(target);
  else positionalScopes.delete(target);

  generation += 1;
  queueRefresh(doc);

  const Event = doc.defaultView?.CustomEvent ?? CustomEvent;

  doc.dispatchEvent(new Event(LIGHT_CHANGE_EVENT));
}

// Lets a control check its cached lights with one compare
let generation = 0;

export function lightGeneration (): number {
  return generation;
}

export interface LightSubscriber {
  readonly ownerDocument: Document;
  measureLight (): void;
  lightsChanged (): void;
}

const everySubscriber = new Set<LightSubscriber>();

export function forEachLightSubscriber (callback: (subscriber: LightSubscriber) => void): void {
  for (const subscriber of everySubscriber) callback(subscriber);
}

interface Service {
  subscribers: Set<LightSubscriber>;
  // Rect reads outside the light model, such as glass outlines; each counts as positional
  measurers: Set<() => void>;
  scrolling: boolean;
  queued: boolean;
  // A light change is queued, not only a measure, so subscribers repaint
  lightOwed: boolean;
}

const services = new WeakMap<Document, Service>();

function serviceOf (doc: Document): Service {
  let service = services.get(doc);

  if (!service) {
    service = { subscribers: new Set(), measurers: new Set(), scrolling: false, queued: false, lightOwed: false };
    services.set(doc, service);
  }

  return service;
}

// Every rect read before any repaint, so layout reads never interleave with paints
function queueRefresh (doc: Document, light = true): void {
  const service = services.get(doc);

  if (!service) {
    return;
  }

  service.lightOwed ||= light;

  if (service.queued) {
    return;
  }

  service.queued = true;

  const run = (): void => {
    service.queued = false;
    refreshService(doc);
  };

  if (doc.defaultView) doc.defaultView.requestAnimationFrame(run);
  else run();
}

function refreshService (doc: Document): void {
  const service = services.get(doc);

  if (!service) {
    return;
  }

  const light = service.lightOwed;

  service.lightOwed = false;

  if (light && positional(doc)) {
    for (const subscriber of service.subscribers) subscriber.measureLight();
  }

  if (service.measurers.size > 0) {
    for (const measure of service.measurers) measure();
  }

  if (light) {
    for (const subscriber of service.subscribers) subscriber.lightsChanged();
  }

  syncScrollWatch(doc, service);
}

// Also prunes scope elements dropped from the page without clearing their lights
function positional (doc: Document): boolean {
  let found = false;

  for (const target of positionalScopes) {
    if (isDocument(target)) {
      found ||= target === doc;
    } else if (!target.isConnected) {
      positionalScopes.delete(target);
    } else {
      found ||= target.ownerDocument === doc;
    }
  }

  return found;
}

function syncScrollWatch (doc: Document, service: Service): void {
  const view = doc.defaultView;

  if (!view) {
    return;
  }

  const wanted = service.measurers.size > 0 || (service.subscribers.size > 0 && positional(doc));

  if (wanted === service.scrolling) {
    return;
  }

  service.scrolling = wanted;

  if (wanted) {
    view.addEventListener('scroll', onScroll, true);
  } else {
    view.removeEventListener('scroll', onScroll, true);
  }
}

function onScroll (event: Event): void {
  const target = event.target as Node | null;
  const doc    = target && isDocument(target) ? target : target?.ownerDocument;

  const service = doc ? services.get(doc) : undefined;

  if (!doc || !service) {
    return;
  }

  // With measurers the watch runs on pages without anchored light, whose subscribers need no repaint
  queueRefresh(doc, service.measurers.size === 0 || (service.subscribers.size > 0 && positional(doc)));
}

/* Runs `measure` in the measure phase, after the subscribers' reads and before any repaint, and on every scroll while registered */
export function watchMeasure (doc: Document, measure: () => void): { queue(): void; remove(): void } {
  const service = serviceOf(doc);

  service.measurers.add(measure);
  syncScrollWatch(doc, service);

  return {
    queue: () => {
      if (service.measurers.has(measure)) queueRefresh(doc, false);
    },
    remove: () => {
      service.measurers.delete(measure);
      syncScrollWatch(doc, service);
    },
  };
}

export function subscribeLights (subscriber: LightSubscriber): () => void {
  const doc = subscriber.ownerDocument;

  const service = serviceOf(doc);

  service.subscribers.add(subscriber);
  everySubscriber.add(subscriber);

  // positional() prunes scopes that left the page, so re-add positional ancestors a later clear could uncover
  if ('nodeType' in subscriber) {
    for (const scope of scopesAbove(subscriber as unknown as Element)) {
      if (scopes.get(scope)?.applied.some(anchored)) {
        positionalScopes.add(scope);
      }
    }
  }

  syncScrollWatch(doc, service);

  const owned = service;

  return () => {
    owned.subscribers.delete(subscriber);
    everySubscriber.delete(subscriber);

    if (owned.subscribers.size === 0) {
      syncScrollWatch(doc, owned);
    }
  };
}

// A scope's lights replace the document's for everything inside it; null or [] clears them
export function setLights (lights: readonly DropletLight[] | null, options: LightOptions = {}): void {
  const target = options.scope ?? (typeof document === 'undefined' ? null : document);

  if (!target) {
    return;
  }

  let state = scopes.get(target);

  if (!lights || lights.length === 0) {
    if (state) {
      release(target, state, state.flashSafety && options.flashSafety !== false);
    } else if (options.flashSafety === false) {
      afterimages.delete(target);
    }

    return;
  }

  // Ids match lights across updates for flash safety, so a repeated id gets a distinct one
  const ids        = new Set<string>();
  const normalized = lights.slice(0, MAX_LIGHTS_PER_SCOPE).map((light, index) => {
    const base = normalizeLight(light, index);

    let id = base.id;

    for (let n = 2; ids.has(id); n++) id = `${base.id}~${n}`;

    ids.add(id);

    return id === base.id ? base : Object.freeze({ ...base, id });
  });

  const safe = options.flashSafety !== false;

  if (!state) {
    const now  = performance.now();
    const past = afterimages.get(target);

    afterimages.delete(target);

    state = { applied: [], pending: null, history: [], timer: undefined, flashSafety: safe, clearing: false, ramp: null, due: 0 };
    scopes.set(target, state);

    // Soon after a clear the lights rise from what the clear uncovered; a first set lands whole
    if (safe && past && now - past.at < WINDOW_MS) {
      state.history = past.history.filter((time) => now - time < WINDOW_MS);
      state.applied = Object.freeze([...underneath(target)]);
      commit(state, normalized, target);
      return;
    }

    if (safe && rises(underneath(target), normalized)) {
      state.history.push(now);
    }

    state.applied = Object.freeze(normalized);
    declared.add(state.applied);
    announce(target);
    return;
  }

  if (state.clearing) {
    clearTimeout(state.timer);
    state.timer    = undefined;
    state.clearing = false;
  }

  state.flashSafety = safe;

  // A repeat of what's applied changes nothing; a pending rise must land through commit
  if (state.pending === null && sameLights(state.applied, normalized)) {
    markGuarded(state.applied, safe);

    return;
  }

  commit(state, normalized, target);
}

// What a scope's controls fall back to without it: the lights above it, else the default rig
function underneath (target: Element | Document): readonly Light[] {
  if (!isDocument(target)) {
    for (let node = parentOrHost(target); node; node = parentOrHost(node)) {
      if (node.nodeType === 1) {
        return lightsFor(node as Element) ?? defaultRig(false);
      }
    }

    // The root element (or a detached one) falls back to its document's lights
    return scopes.get(target.ownerDocument)?.applied ?? defaultRig(false);
  }

  return defaultRig(false);
}

// A clear that uncovers brighter light is a rise too, so it waits when the second is spent
function release (target: Element | Document, state: ScopeState, safe: boolean): void {
  clearTimeout(state.timer);
  state.timer   = undefined;
  state.pending = null;

  if (safe && rises(state.applied, underneath(target))) {
    const now   = performance.now();
    const limit = transitionLimit(isDocument(target) ? target : target.ownerDocument);

    state.history = state.history.filter((time) => now - time < WINDOW_MS);

    if (state.history.length >= limit) {
      state.clearing = true;
      state.timer    = setTimeout(() => {
        state.timer = undefined;

        if (state.clearing) release(target, state, true);
      }, WINDOW_MS - (now - (state.history[0] ?? now)));

      return;
    }

    state.history.push(now);
  }

  state.clearing = false;
  scopes.delete(target);

  // Opting out of flash safety on a clear also forgets the scope's history
  if (safe) afterimages.set(target, { history: state.history, at: performance.now() });
  else afterimages.delete(target);

  announce(target);
}

export function getLights (scope?: Element | Document): readonly Light[] {
  const target = scope ?? (typeof document === 'undefined' ? null : document);

  return target ? scopes.get(target)?.applied ?? [] : [];
}

function parentOrHost (node: Node): Node | null {
  const parent = node.parentNode;

  // A shadow root is a document fragment with a host
  return parent && parent.nodeType === 11 && 'host' in parent ? (parent as ShadowRoot).host : parent;
}

// Nearest first, through shadow hosts
function scopesAbove (el: Element): Element[] {
  const found: Element[] = [];

  for (let node: Node | null = el; node; node = parentOrHost(node)) {
    if (node.nodeType === 1 && scopes.has(node as Element)) {
      found.push(node as Element);
    }
  }

  return found;
}

// Nearest scope across shadow boundaries, else the document's, else a static data-droplet-light, else null (material default)
export function lightsFor (el: Element): readonly Light[] | null {
  for (let node: Node | null = el; node; node = parentOrHost(node)) {
    if (node.nodeType === 1) {
      const state = scopes.get(node as Element);

      if (state) {
        return state.applied;
      }
    }
  }

  const docState = scopes.get(el.ownerDocument);

  if (docState) {
    return docState.applied;
  }

  const authored = readScopedAxis(el, 'light');

  if (authored === null) {
    return null;
  }

  return staticLights(authored, getComputedStyle(el).direction === 'rtl');
}

// Drawing-buffer pixels (render scale and DPR folded in) → viewport CSS px
export function canvasPointToViewport (canvas: HTMLCanvasElement, x: number, y: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();

  return {
    x: rect.left + (x / (canvas.width || 1)) * rect.width,
    y: rect.top + (y / (canvas.height || 1)) * rect.height,
  };
}
