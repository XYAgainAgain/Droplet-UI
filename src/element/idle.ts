// One IntersectionObserver, visibility listener, and idle budget per document, all created on first use

// Idling controls repaint every frame, so past this many on screen the rest wait for a slot
export const MAX_IDLING = 12;

interface Idler {
  requestFrame(): void;
  readonly ownerDocument: Document;
}

interface IdleScope {
  doc: Document;
  observer: IntersectionObserver;
  onScreen: WeakMap<Idler, boolean>;
  watched: Set<Idler>;
  idling: Set<Idler>;
  waiting: Set<Idler>;
}

const scopes = new WeakMap<Document, IdleScope>();
// The scope an idler joined, since adoption moves ownerDocument before disconnectedCallback runs
const homes = new WeakMap<Idler, IdleScope>();

function wakeAll (scope: IdleScope): void {
  for (const idler of scope.watched) {
    if (scope.onScreen.get(idler)) idler.requestFrame();
  }
}

function scopeFor (doc: Document): IdleScope {
  let scope = scopes.get(doc);

  if (scope) {
    return scope;
  }

  const created: IdleScope = {
    doc,
    onScreen: new WeakMap(),
    watched:  new Set(),
    idling:   new Set(),
    waiting:  new Set(),
    observer: new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const idler = entry.target as unknown as Idler;

        if (!created.watched.has(idler)) continue;

        created.onScreen.set(idler, entry.isIntersecting);

        if (entry.isIntersecting) {
          idler.requestFrame();
        } else {
          release(idler);
        }
      }
    }),
  };

  doc.addEventListener('visibilitychange', () => {
    if (!doc.hidden) wakeAll(created);
  });

  // The root's data-droplet-motion relays through droplet-motion-change; an OS switch back to full motion does not
  doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener('change', () => wakeAll(created));

  scopes.set(doc, created);

  return created;
}

export function watchIdle (idler: Idler & Element): void {
  if (homes.has(idler)) {
    return;
  }

  const scope = scopeFor(idler.ownerDocument);

  homes.set(idler, scope);
  scope.watched.add(idler);
  scope.observer.observe(idler);
}

export function forgetIdle (idler: Idler & Element): void {
  const scope = homes.get(idler);

  if (!scope) {
    return;
  }

  release(idler);
  homes.delete(idler);
  scope.watched.delete(idler);
  scope.observer.unobserve(idler);
  scope.onScreen.delete(idler);
}

// False until the observer's first report, off screen, in a hidden tab, or queued behind a full budget
export function claimIdle (idler: Idler): boolean {
  const scope = homes.get(idler);

  if (!scope || !scope.onScreen.get(idler) || scope.doc.hidden) {
    release(idler);
    return false;
  }

  if (scope.idling.has(idler)) {
    return true;
  }

  if (scope.idling.size < MAX_IDLING) {
    scope.waiting.delete(idler);
    scope.idling.add(idler);
    return true;
  }

  scope.waiting.add(idler);
  return false;
}

// Gives up a slot or a place in the queue; a freed slot wakes everyone queued, and the first to frame takes it
export function release (idler: Idler): void {
  const scope = homes.get(idler);

  if (!scope) {
    return;
  }

  scope.waiting.delete(idler);

  if (scope.idling.delete(idler)) {
    for (const next of scope.waiting) next.requestFrame();
  }
}

export function idlingCount (doc: Document): number {
  return scopes.get(doc)?.idling.size ?? 0;
}

export function waitingCount (doc: Document): number {
  return scopes.get(doc)?.waiting.size ?? 0;
}
