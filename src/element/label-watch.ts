type Relink = () => void;

interface Watcher {
  doc: Document;
  observer: MutationObserver;
  roots: Map<Node, Set<HTMLElement>>;
  observed: WeakSet<Node>;
}

interface Entry {
  watcher: Watcher;
  root: Node;
  relink: Relink;
}

const OPTIONS: MutationObserverInit = {
  subtree: true, childList: true, characterData: true,
  attributes: true, attributeFilter: ['for', 'id'], attributeOldValue: true,
};

const watchers = new WeakMap<Document, Watcher>();
const watched  = new WeakMap<HTMLElement, Entry>();

// Gecko's ElementInternals.labels keeps a label whose `for` moved away; label.control stays current
export function liveLabels (el: HTMLElement, internals: ElementInternals): HTMLElement[] {
  return (Array.from(internals.labels ?? []) as HTMLLabelElement[]).filter((label) => label.control === el);
}

function labelsIn (node: Node): HTMLLabelElement[] {
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return [];
  }

  const el     = node as Element;
  const nested = Array.from(el.querySelectorAll('label'));

  return el.localName === 'label' ? [el as HTMLLabelElement, ...nested] : nested;
}

function labelAround (node: Node): HTMLLabelElement | null {
  const el = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;

  return el?.closest('label') ?? null;
}

// droplet-label names through its target's `label` attribute, so a late target needs the label to re-sync
function syncCustomLabels (root: Node, ids: Set<string>): void {
  for (const label of Array.from((root as ParentNode).querySelectorAll('droplet-label[for], jelly-label[for]'))) {
    if (ids.has(label.getAttribute('for')!)) {
      (label as { sync?: () => void }).sync?.();
    }
  }
}

// A label names its `for` target, or with no `for` its first labelable descendant (label.control)
function onMutations (watcher: Watcher, records: MutationRecord[]): void {
  const dirty   = new Set<HTMLElement>();
  const targets = new Map<Set<HTMLElement>, Set<string>>();
  const ids     = new Map<Node, Set<string>>();

  const touch = (scope: Set<HTMLElement>, el: Element | null | undefined): void => {
    if (el && scope.has(el as HTMLElement)) dirty.add(el as HTMLElement);
  };

  const target = (scope: Set<HTMLElement>, id: string | null): void => {
    if (!id) return;

    const set = targets.get(scope) ?? new Set<string>();

    targets.set(scope, set.add(id));
  };

  // A detached node is its root, but its records from before removal belong to the tree it left
  const leftFrom = new Map<Node, Node>();

  // A label's attribute record can land in the scope it moved to, so its moves carry the old `for` values too
  const pastFor = new Map<Node, string[]>();

  // Parent at first removal, which places a node where it sat before the batch
  const firstParent = new Map<Node, Node>();

  for (const record of records) {
    if (record.type === 'childList') {
      record.removedNodes.forEach((node) => {
        leftFrom.set(node, record.target.getRootNode());
        if (!firstParent.has(node)) firstParent.set(node, record.target);
      });
    } else if (record.type === 'attributes' && record.attributeName === 'for' && record.oldValue) {
      pastFor.set(record.target, [...(pastFor.get(record.target) ?? []), record.oldValue]);
    }
  }

  const scopeRoot = (node: Node): Node => {
    const seen = new Set<Node>();
    let root   = node.getRootNode();

    while (leftFrom.has(root) && !seen.has(root)) {
      seen.add(root);
      root = leftFrom.get(root)!.getRootNode();
    }

    return root;
  };

  const originRoot = (node: Node): Node => {
    const seen = new Set<Node>();
    let top    = node;

    for (let up = firstParent.get(top) ?? top.parentNode; up && !seen.has(up); up = firstParent.get(top) ?? top.parentNode) {
      seen.add(top = up);
    }

    return top;
  };

  for (const record of records) {
    const root  = scopeRoot(record.target);
    const scope = watcher.roots.get(root);

    if (!scope) {
      continue;
    }

    if (record.type === 'childList') {
      for (const node of [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)]) {
        for (const label of labelsIn(node)) {
          pastFor.get(label)?.forEach((id) => target(scope, id));

          if (label.hasAttribute('for')) {
            target(scope, label.htmlFor);
          } else {
            touch(scope, label.control);
          }
        }
      }
    }

    if (record.type === 'attributes' && record.attributeName === 'id') {
      const el      = record.target as Element;
      const changed = ids.get(root) ?? new Set<string>();

      for (const id of [record.oldValue, el.getAttribute('id')]) {
        if (id) changed.add(id);
      }

      ids.set(root, changed);
      touch(scope, el);
      continue;
    }

    if (record.type === 'attributes') {
      const label = record.target as HTMLLabelElement;

      if (label.localName !== 'label') {
        continue;
      }

      target(scope, record.oldValue);
      target(scope, label.getAttribute('for'));

      // Gaining or losing `for` moves the name to or from the wrapped descendants
      if (record.oldValue === null || !label.hasAttribute('for')) {
        scope.forEach((el) => { if (label.contains(el)) dirty.add(el); });
      }

      continue;
    }

    const around = labelAround(record.target);

    touch(scope, around?.control);

    // A wrapping label's first labelable descendant can change, leaving the previous one named
    if (around && record.type === 'childList' && !around.hasAttribute('for')) {
      scope.forEach((el) => { if (around.contains(el)) dirty.add(el); });
    }
  }

  // A label can leave a scope inside a wrapper and then leave the wrapper, so that scope's removal record lacks it
  const moved = new Set<HTMLLabelElement>();

  for (const record of records) {
    if (record.type !== 'childList') continue;

    for (const node of [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)]) {
      for (const label of labelsIn(node)) moved.add(label);
    }
  }

  for (const label of moved) {
    const scope = watcher.roots.get(originRoot(label));

    if (!scope) continue;

    pastFor.get(label)?.forEach((id) => target(scope, id));
    if (label.hasAttribute('for')) target(scope, label.htmlFor);
  }

  for (const [scope, set] of targets) {
    scope.forEach((el) => { if (set.has(el.id)) dirty.add(el); });
  }

  for (const [root, changed] of ids) {
    syncCustomLabels(root, changed);
  }

  for (const el of dirty) {
    if (el.isConnected) {
      watched.get(el)?.relink();
    }
  }
}

// One observer per document, observing each tree scope that holds a field, since <label for> never crosses scopes
export function watchLabels (el: HTMLElement, relink: Relink): void {
  unwatchLabels(el);

  const doc = el.ownerDocument;
  let watcher = watchers.get(doc);

  if (!watcher) {
    const created: Watcher = {
      doc, roots: new Map(), observed: new WeakSet(),
      observer: new MutationObserver((records) => onMutations(created, records)),
    };

    watchers.set(doc, watcher = created);
  }

  const root  = el.getRootNode();
  let scope = watcher.roots.get(root);

  if (!scope) {
    watcher.roots.set(root, scope = new Set());
  }

  // MutationObserver can't unobserve one root, so an emptied scope stays observed until disconnect
  if (!watcher.observed.has(root)) {
    watcher.observed.add(root);
    watcher.observer.observe(root, OPTIONS);
  }

  scope.add(el);
  watched.set(el, { watcher, root, relink });

  if (el.id) {
    syncCustomLabels(root, new Set([el.id]));
  }
}

// By the entry, not ownerDocument, so an adopted element leaves the document it joined
export function unwatchLabels (el: HTMLElement): void {
  const entry = watched.get(el);

  if (!entry) {
    return;
  }

  const { watcher, root } = entry;
  const scope = watcher.roots.get(root);

  watched.delete(el);
  scope?.delete(el);

  if (scope && !scope.size) {
    watcher.roots.delete(root);
  }

  if (!watcher.roots.size) {
    watcher.observer.disconnect();
    watchers.delete(watcher.doc);
  }
}
