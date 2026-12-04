export function clamp (value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// [position, velocity]; semi-implicit Euler, since plain Euler buzzes at the target
export function integrateSpring (
  position: number,
  velocity: number,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
): [number, number] {
  const acceleration = (target - position) * stiffness - velocity * damping;
  const nextVelocity = velocity + acceleration * dt;

  return [position + nextVelocity * dt, nextVelocity];
}

// Damping eases toward critical as gain falls, so the travel completes and only its overshoot fades
export function calmDamping (stiffness: number, damping: number, gain: number): number {
  const critical = 2 * Math.sqrt(stiffness);

  return damping >= critical ? damping : damping + (critical - damping) * (1 - clamp(gain, 0, 1));
}

// By document: a WindowProxy outlives a navigation, and its old lists answer for the old document
const mediaQueries = new WeakMap<Document, Map<string, MediaQueryList>>();

/** The one cached query list per document and query; null with no view. */
export function mediaList (doc: Document | null, media: string): MediaQueryList | null {
  const view = doc?.defaultView;

  if (!doc || !view || typeof view.matchMedia !== 'function') {
    return null;
  }

  let queries = mediaQueries.get(doc);

  if (!queries) {
    queries = new Map();
    mediaQueries.set(doc, queries);
  }

  let query = queries.get(media);

  if (!query) {
    query = view.matchMedia(media);
    queries.set(media, query);
  }

  return query;
}

function mediaMatches (doc: Document | null, media: string): boolean {
  return mediaList(doc, media)?.matches ?? false;
}

function overridden (override: string | null): boolean | null {
  return override === 'reduce' ? true : override === 'no-preference' ? false : null;
}

/** The root's `data-droplet-motion` overrides the OS setting; both come from `doc`, so pass a control's `ownerDocument`. */
export function prefersReducedMotion (doc: Document | null = typeof document === 'undefined' ? null : document): boolean {
  const root = doc?.documentElement;

  return overridden(root ? root.getAttribute('data-droplet-motion') ?? root.getAttribute('data-jelly-motion') : null)
    ?? mediaMatches(doc, '(prefers-reduced-motion: reduce)');
}

/** True when the page asks for reduced transparency, which paints glass opaque. The root's `data-droplet-transparency` (`reduce` or `no-preference`) overrides the OS setting, read from `doc`. */
export function prefersReducedTransparency (doc: Document | null = typeof document === 'undefined' ? null : document): boolean {
  // An engine without the media feature parses the query as `not all`, which never matches
  return overridden(doc?.documentElement?.getAttribute('data-droplet-transparency') ?? null)
    ?? mediaMatches(doc, '(prefers-reduced-transparency: reduce)');
}

/** True while the OS forces its color palette on `doc`. Glass then paints in system colors, whatever `data-droplet-transparency` says. */
export function forcedColorsActive (doc: Document | null = typeof document === 'undefined' ? null : document): boolean {
  return mediaMatches(doc, '(forced-colors: active)');
}

export function triggerHaptic (duration = 8): void {
  if (!('vibrate' in navigator)) {
    return;
  }

  try {
    navigator.vibrate(duration);
  } catch {
    // Throws without a gesture
  }
}
