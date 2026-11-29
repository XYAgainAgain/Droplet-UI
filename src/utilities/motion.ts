export function clamp (value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// Returns [position, velocity]; semi-implicit Euler, since a plain Euler step buzzes at the target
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

const motionQueries = new WeakMap<Window, MediaQueryList>();

/** The root's `data-droplet-motion` overrides the OS setting; both come from `doc`, so pass a control's `ownerDocument`. */
export function prefersReducedMotion (doc: Document | null = typeof document === 'undefined' ? null : document): boolean {
  const root     = doc?.documentElement;
  const override = root ? root.getAttribute('data-droplet-motion') ?? root.getAttribute('data-jelly-motion') : null;

  if (override === 'reduce') {
    return true;
  }

  if (override === 'no-preference') {
    return false;
  }

  const view = doc?.defaultView;

  if (!view || typeof view.matchMedia !== 'function') {
    return false;
  }

  let query = motionQueries.get(view);

  if (!query) {
    query = view.matchMedia('(prefers-reduced-motion: reduce)');
    motionQueries.set(view, query);
  }

  return query.matches;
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
