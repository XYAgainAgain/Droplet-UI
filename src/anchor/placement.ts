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

function landing (a: DOMRect, f: { width: number; height: number }, side: PhysicalPlacement, gap: number): Landing {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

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

// Places a `position: fixed` float, flipping sides when the preferred one clips, then clamps to the viewport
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

  const { resolved, left, top } = landing(anchorEl.getBoundingClientRect(), f, resolvePlacement(placement, anchorEl), gap);

  // With a layout size, the corner is read from the center, which a center-origin scale leaves in place
  const corner = (r: DOMRect): { left: number; top: number } => size
    ? { left: r.left + (r.width - f.width) / 2, top: r.top + (r.height - f.height) / 2 }
    : r;

  floatEl.style.left = `${Math.round(left)}px`;
  floatEl.style.top  = `${Math.round(top)}px`;

  // A transformed, filtered, or will-change ancestor contains position:fixed; correct by the landing offset.
  // A scaled block also scales the correction, so a miss is refined once by how far the float really moved.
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

// Repins on scroll and resize; returns a cleanup. `onHidden` fires while the anchor is
// out of view, where returning focus to the trigger would scroll it back
export function trackAnchor (
  anchorEl: HTMLElement,
  floatEl: HTMLElement,
  placement: Placement = 'bottom',
  gap = 8,
  onHidden: (() => void) | null = null,
): () => void {
  const reposition = (): void => {
    placeAnchored(anchorEl, floatEl, placement, gap);

    if (onHidden) {
      const r = anchorEl.getBoundingClientRect();

      if (r.bottom <= 0 || r.top >= window.innerHeight
        || r.right <= 0 || r.left >= window.innerWidth) {
        onHidden();
      }
    }
  };

  return listenAround(anchorEl, reposition, reposition);
}

// Like trackAnchor, but scroll shifts the float with `translate` (no layout write); resize, a size change,
// or a containing block that moves the float re-places it with left/top
export function followAnchor (
  anchorEl: HTMLElement,
  floatEl: HTMLElement,
  placement: Placement = 'bottom',
  gap = 8,
): () => void {
  let contained = false;
  let size      = { width: 0, height: 0 };
  let start     = { left: 0, top: 0 };
  let center    = { x: 0, y: 0 };

  const measure = (): { width: number; height: number } => layoutSize(floatEl) ?? floatEl.getBoundingClientRect();

  const replace = (): void => {
    floatEl.style.translate = '';

    const own = layoutSize(floatEl);

    size      = own ?? floatEl.getBoundingClientRect();
    contained = place(anchorEl, floatEl, placement, gap, own ?? undefined).contained;
    start     = landing(anchorEl.getBoundingClientRect(), size, resolvePlacement(placement, anchorEl), gap);
    center    = middle(floatEl);
  };

  const scroll = (): void => {
    if (contained) {
      replace();
      return;
    }

    const next = landing(anchorEl.getBoundingClientRect(), size, resolvePlacement(placement, anchorEl), gap);

    const dx   = Math.round(next.left) - Math.round(start.left);
    const dy   = Math.round(next.top) - Math.round(start.top);

    floatEl.style.translate = `${dx}px ${dy}px`;

    // A transformed ancestor at zero offset passes place()'s check yet carries the float on scroll.
    // The read follows a compositor-only write, so it forces no layout.
    const now = middle(floatEl);

    if (Math.abs(now.x - center.x - dx) > 1 || Math.abs(now.y - center.y - dy) > 1) {
      replace();
      contained = true;
    }
  };

  replace();

  const resized = new ResizeObserver(() => {
    const now = measure();

    if (now.width !== size.width || now.height !== size.height) {
      replace();
    }
  });

  resized.observe(floatEl);

  const stop = listenAround(anchorEl, scroll, replace);

  return () => {
    stop();
    resized.disconnect();
    floatEl.style.translate = '';
  };
}

// The fractional untransformed border box while an animation runs, so an entrance scale doesn't shift the landing;
// else null, leaving the rect, authored transforms included, to measure
function layoutSize (el: HTMLElement): { width: number; height: number } | null {
  if (!el.getAnimations?.().some((animation) => animation.playState === 'running')) return null;

  const style = getComputedStyle(el);
  const sum = (...props: string[]): number => props.reduce((total, prop) => total + (parseFloat(style.getPropertyValue(prop)) || 0), 0);
  const borderBox = style.boxSizing === 'border-box';

  const width  = parseFloat(style.width) + (borderBox ? 0 : sum('padding-left', 'padding-right', 'border-left-width', 'border-right-width'));
  const height = parseFloat(style.height) + (borderBox ? 0 : sum('padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'));

  return Number.isFinite(width) && Number.isFinite(height) ? { width, height } : { width: el.offsetWidth, height: el.offsetHeight };
}

function middle (el: HTMLElement): { x: number; y: number } {
  const r = el.getBoundingClientRect();

  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function listenAround (anchorEl: HTMLElement, onScroll: () => void, onResize: () => void): () => void {
  // Capture catches nested scrollers; a scroll inside a shadow root isn't composed, so every
  // shadow root on the anchor's flat-tree path listens too, slots included
  const scrollTargets: EventTarget[] = [window];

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

  window.addEventListener('resize', onResize);

  return () => {
    for (const target of scrollTargets) {
      target.removeEventListener('scroll', onScroll, true);
    }

    window.removeEventListener('resize', onResize);
  };
}
