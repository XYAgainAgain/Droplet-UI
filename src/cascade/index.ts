// Scope attributes become inline custom properties so shadow roots and later insertions
// resolve through the cascade instead of closest() or per-element observers.

export type Axis = 'feel' | 'light' | 'material' | 'palette' | 'quality' | 'substance';

export const AXES: ReadonlyArray<Axis> = ['feel', 'light', 'material', 'palette', 'quality', 'substance'];

export const SCOPE_CHANGE_EVENT = 'droplet-scope-change';

const ATTRIBUTES: ReadonlyArray<string> = AXES.map((axis) => `data-droplet-${axis}`);
const SELECTOR = ATTRIBUTES.map((name) => `[${name}]`).join(',');
// Attribute changes on detached elements go unobserved, so bridged leftovers are found by style
const INSERTED_SELECTOR = `${SELECTOR},[style*="--droplet-"]`;

const installed = new WeakSet<Document>();
const generations = new WeakMap<Document, number>();
// Per axis, the value the bridge wrote; a property holding any other value is the author's and stays
const bridged = new WeakMap<Element, Map<Axis, string>>();

const axisOf = (attribute: string): Axis | null => {
  const axis = attribute.slice('data-droplet-'.length) as Axis;
  return AXES.includes(axis) ? axis : null;
};

// Reads the attribute live, not oldValue, so a set-then-remove batch settles on the final state
function apply (el: Element, axis: Axis): boolean {
  const style = (el as Partial<ElementCSSInlineStyle>).style;
  if (!style) return false;
  const property = `--droplet-${axis}`;
  const value = el.getAttribute(`data-droplet-${axis}`);
  const owned = bridged.get(el);
  // A blank scope is transparent, matching the first-connect fallback in readScopedAxis
  if (value === null || value.trim() === '') {
    const written = owned?.get(axis);
    if (written === undefined) return false;
    owned!.delete(axis);
    if (style.getPropertyValue(property) !== written) return false;
    style.removeProperty(property);
    return true;
  }
  const before = style.getPropertyValue(property);
  style.setProperty(property, value);
  const stored = style.getPropertyValue(property);
  // A rejected value leaves the author's property as it was, which the bridge must not claim
  if (before !== '' && stored === before && owned?.get(axis) !== before) {
    owned?.delete(axis);
    return false;
  }
  if (owned) owned.set(axis, stored);
  else bridged.set(el, new Map([[axis, stored]]));
  return false;
}

function applyElements (elements: Iterable<Element>): boolean {
  let touched = false;
  for (const el of elements) {
    const scoped = el.matches(SELECTOR);
    if (!scoped && !bridged.has(el)) continue;
    let removed = false;
    for (const axis of AXES) removed = apply(el, axis) || removed;
    if (scoped || removed) touched = true;
  }
  return touched;
}

// The custom property is the authority once the bridge has run; closest() covers
// the first connect, where a scope inserted with its children is still unbridged.
export function readScopedAxis (el: Element, axis: Axis): string | null {
  const view = el.ownerDocument.defaultView;
  const value = view ? view.getComputedStyle(el).getPropertyValue(`--droplet-${axis}`).trim() : '';
  if (value !== '') return value;
  // Shadow-local scopes are never bridged, so the fallback must not honor them either
  if (el.getRootNode() !== el.ownerDocument) return null;
  const attribute = `data-droplet-${axis}`;
  for (let scope = el.closest(`[${attribute}]`); scope; scope = scope.parentElement?.closest(`[${attribute}]`) ?? null) {
    const authored = scope.getAttribute(attribute)?.trim();
    if (authored) return authored;
  }
  return null;
}

export function installScopeBridge (doc: Document): void {
  if (installed.has(doc)) return;
  installed.add(doc);
  generations.set(doc, 0);

  applyElements(doc.querySelectorAll(INSERTED_SELECTOR));

  const observer = new MutationObserver((records) => {
    let touched = false;
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE && applyElements([node as Element, ...(node as Element).querySelectorAll(INSERTED_SELECTOR)])) touched = true;
        }
        continue;
      }
      const name = record.attributeName;
      if (name === null) continue;
      const axis = axisOf(name);
      if (axis === null) continue;
      apply(record.target as Element, axis);
      touched = true;
    }
    if (!touched) return;
    const generation = (generations.get(doc) ?? 0) + 1;
    generations.set(doc, generation);
    doc.dispatchEvent(new CustomEvent(SCOPE_CHANGE_EVENT, { detail: { generation } }));
  });
  // childList too: attributeFilter misses elements that arrive already carrying a scope
  observer.observe(doc, { attributes: true, childList: true, subtree: true, attributeFilter: [...ATTRIBUTES] });
}

export function onScopeChange (doc: Document, callback: () => void): () => void {
  const listener = (): void => callback();
  doc.addEventListener(SCOPE_CHANGE_EVENT, listener);
  return () => doc.removeEventListener(SCOPE_CHANGE_EVENT, listener);
}
