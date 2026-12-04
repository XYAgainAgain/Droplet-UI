// Read lazily, since no module touches the DOM at import time
let topLayer: string | null = null;

// Panels of hosts that float over the page, glass or not: dialog, drawer, popover, menu, tooltip, and toast
const floating = new WeakSet<Element>();

/* The selector for an element in the top layer, from the pseudo-classes this browser knows; empty when it knows none */
export function topLayerSelector (): string {
  return topLayer ??= [':popover-open', ':modal'].filter((s) => globalThis.CSS?.supports?.(`selector(${s})`)).join(', ');
}

/* Marks a panel that floats over the page without the top layer, as a portaled dialog does */
export function markFloating (panel: Element): void {
  floating.add(panel);
}

/* True when `el` is a floating panel or renders in the top layer: what it holds sits on its fill, not on a lens */
export function lifts (el: Element): boolean {
  if (floating.has(el)) return true;

  const selector = topLayerSelector();

  return selector !== '' && el.matches(selector);
}

/* True when `node` or a flat-tree ancestor lifts it above the page a lens shows */
export function lifted (node: Node): boolean {
  // Mirrors flatParent() in registry.ts: a slotted node's parent is its slot, which can sit inside a dialog or popover
  for (let n: Node | null = node; n; n = (n as Partial<Element>).assignedSlot ?? n.parentNode ?? (n as ShadowRoot).host ?? null) {
    if (n.nodeType === 1 && lifts(n as Element)) return true;
  }

  return false;
}
