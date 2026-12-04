import { isRTL } from '../utilities/index.js';

export type Placement = 'top' | 'bottom' | 'left' | 'right' | 'start' | 'end';

export type PhysicalPlacement = 'top' | 'bottom' | 'left' | 'right';

const VIEWPORT_MARGIN = 8;

export function resolvePlacement (placement: Placement, anchorEl: HTMLElement): PhysicalPlacement {
  if (placement !== 'start' && placement !== 'end') {
    return placement;
  }

  const rtl = isRTL(anchorEl);

  if (placement === 'start') {
    return rtl ? 'right' : 'left';
  }

  return rtl ? 'left' : 'right';
}

interface Landing {
  resolved: PhysicalPlacement;
  left: number;
  top: number;
}

function landing (a: DOMRect, f: { width: number; height: number }, side: PhysicalPlacement, gap: number, doc: Document): Landing {
  const view = doc.defaultView;
  const vw = view?.innerWidth ?? doc.documentElement?.clientWidth ?? 0;
  const vh = view?.innerHeight ?? doc.documentElement?.clientHeight ?? 0;

  let resolved: PhysicalPlacement = side;

  if (side === 'top' && a.top - f.height - gap < VIEWPORT_MARGIN && a.bottom + f.height + gap < vh) {
    resolved = 'bottom';
  } else if (side === 'bottom' && a.bottom + f.height + gap > vh - VIEWPORT_MARGIN && a.top - f.height - gap > 0) {
    resolved = 'top';
  } else if (side === 'left' && a.left - f.width - gap < VIEWPORT_MARGIN && a.right + f.width + gap < vw) {
    resolved = 'right';
  } else if (side === 'right' && a.right + f.width + gap > vw - VIEWPORT_MARGIN && a.left - f.width - gap > 0) {
    resolved = 'left';
  }

  let top: number;
  let left: number;

  if (resolved === 'top')         top = a.top - f.height - gap;
  else if (resolved === 'bottom') top = a.bottom + gap;
  else                            top = a.top + (a.height - f.height) / 2;

  if (resolved === 'left')        left = a.left - f.width - gap;
  else if (resolved === 'right')  left = a.right + gap;
  else                            left = a.left + (a.width - f.width) / 2;

  left = Math.max(VIEWPORT_MARGIN, Math.min(vw - f.width - VIEWPORT_MARGIN, left));
  top  = Math.max(VIEWPORT_MARGIN, Math.min(vh - f.height - VIEWPORT_MARGIN, top));

  return { resolved, left, top };
}

// CSS anchor positioning moves the float in layout, so a scroll runs no script; Firefox warns about a scroll handler that moves one
export function canAnchor (view: (Window & typeof globalThis) | null): boolean {
  return !!view && 'showPopover' in view.HTMLElement.prototype && view.CSS.supports('position-try-fallbacks', 'flip-block');
}

const PLACEMENTS: ReadonlySet<string> = new Set<Placement>(['top', 'bottom', 'left', 'right', 'start', 'end']);

export function isPlacement (value: unknown): value is Placement {
  return typeof value === 'string' && PLACEMENTS.has(value);
}

// Physical fallbacks: flip-block and flip-inline mirror the wrong axis under a vertical writing mode
const OPPOSITE: Record<PhysicalPlacement, PhysicalPlacement> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/* For a top-layer float with `position-anchor` set: the side, then the opposite side, then `last`, a `@position-try` name */
export function anchorFloat (anchorEl: HTMLElement, floatEl: HTMLElement, placement: Placement = 'bottom', last = ''): void {
  const side = resolvePlacement(isPlacement(placement) ? placement : 'top', anchorEl);
  const style = floatEl.style;

  style.setProperty('position-area', side);
  style.setProperty('position-try-fallbacks', last ? `${OPPOSITE[side]}, ${last}` : OPPOSITE[side]);
}

// For a `position: fixed` float: flips when the preferred side clips, then clamps to the viewport
export function placeAnchored (
  anchorEl: HTMLElement,
  floatEl: HTMLElement,
  placement: Placement = 'bottom',
  gap = 8,
): PhysicalPlacement {
  return place(anchorEl, floatEl, placement, gap).resolved;
}

/* `contained` is true when a transformed, filtered, or will-change ancestor needed a correction */
function place (
  anchorEl: HTMLElement,
  floatEl: HTMLElement,
  placement: Placement,
  gap: number,
  size?: { width: number; height: number },
): { resolved: PhysicalPlacement; contained: boolean } {
  const f = size ?? floatEl.getBoundingClientRect();

  const { resolved, left, top } = landing(anchorEl.getBoundingClientRect(), f, resolvePlacement(placement, anchorEl), gap, anchorEl.ownerDocument);

  // With a layout size, the corner is read from the center, which a center-origin scale leaves in place
  const corner = (r: DOMRect): { left: number; top: number } => size
    ? { left: r.left + (r.width - f.width) / 2, top: r.top + (r.height - f.height) / 2 }
    : r;

  floatEl.style.left = `${Math.round(left)}px`;
  floatEl.style.top  = `${Math.round(top)}px`;

  // Correct for an ancestor that contains position:fixed; a scaled one scales the correction, so refine once by the real move
  const first = corner(floatEl.getBoundingClientRect());
  const dx    = left - first.left;
  const dy    = top - first.top;

  if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5) {
    return { resolved, contained: false };
  }

  let x = Math.round(left + dx);
  let y = Math.round(top + dy);

  floatEl.style.left = `${x}px`;
  floatEl.style.top  = `${y}px`;

  const second = corner(floatEl.getBoundingClientRect());
  const ex     = left - second.left;
  const ey     = top - second.top;

  if (Math.abs(ex) > 0.5 || Math.abs(ey) > 0.5) {
    x += ex / moveRatio(second.left - first.left, x - Math.round(left));
    y += ey / moveRatio(second.top - first.top, y - Math.round(top));

    floatEl.style.left = `${Math.round(x)}px`;
    floatEl.style.top  = `${Math.round(y)}px`;
  }

  return { resolved, contained: true };
}

function moveRatio (moved: number, applied: number): number {
  const ratio = applied === 0 ? 1 : moved / applied;

  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

// `onHidden` fires while the anchor is out of view, where focusing the trigger would scroll it back
export function trackAnchor (
  anchorEl: HTMLElement,
  floatEl: HTMLElement,
  placement: Placement = 'bottom',
  gap = 8,
  onHidden: (() => void) | null = null,
): () => void {
  const view = anchorEl.ownerDocument.defaultView;

  const reposition = (): void => {
    placeAnchored(anchorEl, floatEl, placement, gap);

    if (onHidden && view) {
      const r = anchorEl.getBoundingClientRect();

      if (r.bottom <= 0 || r.top >= view.innerHeight
        || r.right <= 0 || r.left >= view.innerWidth) {
        onHidden();
      }
    }
  };

  return listenAround(anchorEl, reposition, reposition);
}

// trackAnchor, but scroll moves the float by `translate` (no layout write); resize, a size change, or a containing block re-place it
export function followAnchor (
  anchorEl: HTMLElement,
  floatEl: HTMLElement,
  placement: Placement = 'bottom',
  gap = 8,
  entrance?: Animation,
): () => void {
  let contained = false;
  let size      = { width: 0, height: 0 };
  let start     = { left: 0, top: 0 };
  let center    = { x: 0, y: 0 };

  let tracking = true;
  const watched = new WeakSet<Promise<Animation>>();
  const restingSize = (): { width: number; height: number } | null =>
    entrance && (entrance.playState === 'running' || entrance.playState === 'paused') ? layoutSize(floatEl) : null;

  const watchAnimations = (): void => {
    for (const animation of floatEl.getAnimations?.() ?? []) {
      if (animation.playState === 'finished' || animation.playState === 'idle') continue;

      const effect = animation.effect as KeyframeEffect | null;
      if (animation !== entrance && !effect?.getKeyframes?.().some((frame) => 'scale' in frame || 'transform' in frame)) continue;

      const finished = animation.finished;
      if (watched.has(finished)) continue;

      watched.add(finished);
      const remeasure = (): void => {
        if (tracking) replace();
      };
      void finished.then(remeasure, remeasure);
    }
  };

  const replace = (): void => {
    floatEl.style.translate = '';
    watchAnimations();

    const own = restingSize();

    size      = own ?? floatEl.getBoundingClientRect();
    contained = place(anchorEl, floatEl, placement, gap, own ?? undefined).contained;
    start     = landing(anchorEl.getBoundingClientRect(), size, resolvePlacement(placement, anchorEl), gap, anchorEl.ownerDocument);
    center    = middle(floatEl);
  };

  const scroll = (): void => {
    if (contained) {
      replace();
      return;
    }

    const next = landing(anchorEl.getBoundingClientRect(), size, resolvePlacement(placement, anchorEl), gap, anchorEl.ownerDocument);

    const dx   = Math.round(next.left) - Math.round(start.left);
    const dy   = Math.round(next.top) - Math.round(start.top);

    floatEl.style.translate = `${dx}px ${dy}px`;

    // A transformed ancestor at zero offset passes place()'s check yet carries the float on scroll.
    // This read follows a compositor-only write, so it forces no layout.
    const now = middle(floatEl);

    if (Math.abs(now.x - center.x - dx) > 1 || Math.abs(now.y - center.y - dy) > 1) {
      replace();
      contained = true;
    }
  };

  replace();

  const onAnimationStart = (event: Event): void => {
    if (event.target === floatEl) replace();
  };
  floatEl.addEventListener('animationstart', onAnimationStart);
  floatEl.addEventListener('transitionrun', onAnimationStart);

  const resized = new ResizeObserver(() => {
    const now = restingSize() ?? floatEl.getBoundingClientRect();

    if (now.width !== size.width || now.height !== size.height) {
      replace();
    }
  });

  resized.observe(floatEl);

  const stop = listenAround(anchorEl, scroll, replace);

  return () => {
    tracking = false;
    stop();
    floatEl.removeEventListener('animationstart', onAnimationStart);
    floatEl.removeEventListener('transitionrun', onAnimationStart);
    resized.disconnect();
    floatEl.style.translate = '';
  };
}

// The layout box times the CSS scale property, which leaves out the entrance's transform
function layoutSize (el: HTMLElement): { width: number; height: number } | null {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (!style) return null;

  const sum = (...props: string[]): number => props.reduce((total, prop) => total + (parseFloat(style.getPropertyValue(prop)) || 0), 0);
  const borderBox = style.boxSizing === 'border-box';

  const width  = parseFloat(style.width) + (borderBox ? 0 : sum('padding-left', 'padding-right', 'border-left-width', 'border-right-width'));
  const height = parseFloat(style.height) + (borderBox ? 0 : sum('padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'));
  const box    = Number.isFinite(width) && Number.isFinite(height) ? { width, height } : { width: el.offsetWidth, height: el.offsetHeight };

  const factor = (token: string): number => parseFloat(token) / (token.endsWith('%') ? 100 : 1);
  const [sx = 1, sy = sx] = !style.scale || style.scale === 'none' ? [] : style.scale.split(/\s+/).map(factor).filter(Number.isFinite);

  return { width: box.width * Math.abs(sx), height: box.height * Math.abs(sy) };
}

function middle (el: HTMLElement): { x: number; y: number } {
  const r = el.getBoundingClientRect();

  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export function listenAround (anchorEl: HTMLElement, onScroll: () => void, onResize: () => void): () => void {
  // Capture catches nested scrollers; shadow-root scrolls aren't composed, so each shadow root on the flat-tree path listens
  const view = anchorEl.ownerDocument.defaultView;
  const scrollTargets: EventTarget[] = view ? [view] : [];

  for (let node: Node | null = anchorEl; node; ) {
    if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node) {
      scrollTargets.push(node);
      node = (node as ShadowRoot).host;
    } else {
      node = (node as Element).assignedSlot ?? node.parentNode;
    }
  }

  for (const target of scrollTargets) {
    target.addEventListener('scroll', onScroll, true);
  }

  view?.addEventListener('resize', onResize);

  return () => {
    for (const target of scrollTargets) {
      target.removeEventListener('scroll', onScroll, true);
    }

    view?.removeEventListener('resize', onResize);
  };
}
