interface Overlay {
  el: HTMLElement;
  close: () => void;
}

const opened  = new WeakMap<Document, Overlay[]>();
const homeDoc = new WeakMap<HTMLElement, Document>();

// Flat tree, since inert reaches slotted content through the slot's ancestors
function flatParent (node: Node): Node | null {
  return (node as Element).assignedSlot ?? node.parentNode ?? (node as ShadowRoot).host ?? null;
}

export function insideInert (el: Element): boolean {
  for (let node: Node | null = el; node; node = flatParent(node)) {
    if ((node as HTMLElement).inert) return true;
  }
  return false;
}

/* Under a higher modal an overlay is inert and declines Escape */
function takesEscape (overlay: Overlay): boolean {
  return !insideInert(overlay.el);
}

function flatContains (root: Element, node: Element): boolean {
  for (let at: Node | null = node; at; at = flatParent(at)) {
    if (at === root) return true;
  }
  return false;
}

function onPointer (event: PointerEvent): void {
  const list = opened.get(event.currentTarget as Document);
  if (!list) return;

  const path = event.composedPath();

  for (const overlay of [...list]) {
    if (list.includes(overlay) && !path.includes(overlay.el)) overlay.close();
  }
}

function onKey (event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const list = opened.get(event.currentTarget as Document);
  if (!list) return;

  for (let i = list.length - 1; i >= 0; i--) {
    const overlay = list[i]!;
    if (!takesEscape(overlay)) continue;

    // Marks it handled so an enclosing dialog or drawer stays open
    event.preventDefault();
    overlay.close();
    return;
  }
}

/* Escape goes to the newest registration that takes it */
export function registerOverlay (el: HTMLElement, close: () => void): void {
  unregisterOverlay(el);

  const doc = el.ownerDocument;
  let list  = opened.get(doc);

  if (!list) {
    list = [];
    opened.set(doc, list);
    doc.addEventListener('pointerdown', onPointer, true);
    doc.addEventListener('keydown', onKey);
  }

  list.push({ el, close });
  homeDoc.set(el, doc);
}

// The recorded document, since adoption changes ownerDocument before disconnectedCallback runs
export function unregisterOverlay (el: HTMLElement): void {
  const doc = homeDoc.get(el);
  if (!doc) return;

  homeDoc.delete(el);

  const list  = opened.get(doc);
  const index = list?.findIndex((overlay) => overlay.el === el) ?? -1;
  if (!list || index < 0) return;

  list.splice(index, 1);

  if (!list.length) {
    opened.delete(doc);
    doc.removeEventListener('pointerdown', onPointer, true);
    doc.removeEventListener('keydown', onKey);
  }
}

/* Whether an open overlay inside `root` in the flat tree would take the next Escape */
export function overlayTakesEscape (root: Element): boolean {
  return opened.get(root.ownerDocument)?.some((overlay) => flatContains(root, overlay.el) && takesEscape(overlay)) ?? false;
}
