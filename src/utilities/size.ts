export type Size = 'small' | 'medium' | 'large';

const SIZE_ALIASES: Record<string, Size> = {
  sm: 'small',
  md: 'medium',
  lg: 'large',
};

const canonicalName = (size: string | null): string | null => (size && SIZE_ALIASES[size]) || size;

// A child that declared a size keeps it; inherited copies clear when the host's size goes.
// The marker holds the copied value, so a size the author wrote over it counts as declared.
export function propagateSize (host: Element, selector: string): void {
  const size = host.getAttribute('size');

  for (const child of host.querySelectorAll(selector)) {
    const marker    = child.getAttribute('data-droplet-inherited-size');
    const inherited = marker !== null && canonicalName(child.getAttribute('size')) === marker;

    if (marker !== null && !inherited) {
      child.removeAttribute('data-droplet-inherited-size');
    }

    if (size) {
      if (!child.hasAttribute('size') || inherited) {
        child.setAttribute('size', size);
        child.setAttribute('data-droplet-inherited-size', canonicalName(size)!);
      }
    } else if (inherited) {
      child.removeAttribute('size');
      child.removeAttribute('data-droplet-inherited-size');
    }
  }
}

// In place, so component CSS only needs the canonical selectors
export function canonicalizeSize (element: Element): void {
  const size = element.getAttribute('size');

  if (size && SIZE_ALIASES[size]) {
    element.setAttribute('size', SIZE_ALIASES[size]);
  }
}

// Unlike canonicalizeSize, leaves the element untouched
export function sizeName (element: Element, fallback: Size = 'medium'): Size {
  const raw = (element.getAttribute('size') || '').toLowerCase();

  if (SIZE_ALIASES[raw]) {
    return SIZE_ALIASES[raw];
  }

  return raw === 'small' || raw === 'medium' || raw === 'large' ? raw : fallback;
}
