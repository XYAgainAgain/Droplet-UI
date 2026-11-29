export function inertOutside (el: HTMLElement): () => void {
  const changed: HTMLElement[] = [];

  let node: HTMLElement | null = el;

  while (node && node.parentElement && node !== el.ownerDocument.body) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || (sibling as HTMLElement).inert) continue;
      if (sibling.tagName === 'SCRIPT' || sibling.tagName === 'STYLE') continue;

      (sibling as HTMLElement).inert = true;
      changed.push(sibling as HTMLElement);
    }

    node = node.parentElement;
  }

  return () => {
    for (const sibling of changed) {
      sibling.inert = false;
    }
  };
}

// End of body, so no ancestor clips it and a later modal paints over an earlier one
export function portalToBody (el: HTMLElement): () => void {
  const doc = el.ownerDocument;
  const body = doc.body;

  if (!body || (el.parentNode === body && body.lastElementChild === el)) {
    return () => {};
  }

  const parent = el.parentNode;

  if (!parent) {
    return () => {};
  }

  const marker = doc.createComment('droplet-portal');

  parent.insertBefore(marker, el);
  body.appendChild(el);

  return () => {
    try {
      // The marker's container may have moved inside `el`
      if (marker.parentNode && !el.contains(marker)) {
        marker.parentNode.insertBefore(el, marker);
      }
    } finally {
      marker.remove();
    }
  };
}

export interface StackedModal extends HTMLElement {
  open: boolean;
  closing: boolean;
  openers: Openers;
  yieldsEscape (): boolean;
}

export interface Openers {
  readonly targets: readonly Element[];
  /* Opened from inside another open modal */
  readonly stacked: boolean;
}

export const noOpeners: Openers = { targets: [], stacked: false };

interface ModalStack {
  stack: StackedModal[];
  inert: Set<HTMLElement>;
  watch: MutationObserver | null;
}

const stacks = new WeakMap<Document, ModalStack>();
const known = new WeakSet<StackedModal>();

// An author's `inert` write on a stack-inerted element hands it back to the author
function claimAuthorInert (inert: Set<HTMLElement>, records: MutationRecord[]): void {
  for (const record of records) {
    if ((record.target as HTMLElement).inert) inert.delete(record.target as HTMLElement);
  }
}

export function topModal (doc = document): StackedModal | undefined {
  return stacks.get(doc)?.stack.slice().reverse().find((modal) => modal.isConnected && modal.ownerDocument === doc);
}

// Inerts everything outside the top modal; author-set inert stays
export function syncModals (doc = document): void {
  const state = stacks.get(doc);
  if (!state) return;

  const { inert, watch } = state;
  if (watch) claimAuthorInert(inert, watch.takeRecords());

  const next = new Set<HTMLElement>();

  let node: HTMLElement | null = topModal(doc) ?? null;

  while (node && node.parentElement && node !== doc.body) {
    for (const child of node.parentElement.children) {
      const sibling = child as HTMLElement;

      if (sibling === node || sibling.tagName === 'SCRIPT' || sibling.tagName === 'STYLE') continue;
      if (sibling.inert && !inert.has(sibling)) continue;

      next.add(sibling);
    }

    node = node.parentElement;
  }

  for (const el of inert) {
    if (!next.has(el)) el.inert = false;
  }

  for (const el of next) {
    if (!el.inert) el.inert = true;
  }

  state.inert = next;

  if (!next.size) {
    watch?.disconnect();
    return;
  }

  state.watch ??= new MutationObserver((records) => claimAuthorInert(state.inert, records));
  // Discards the records of the writes above
  state.watch.takeRecords();
  state.watch.observe(doc, { subtree: true, attributeFilter: ['inert'] });
}

// A modal mid-exit passes the key down, as a closed native dialog would
function onStackKey (event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return;
  const doc = event.currentTarget as Document;
  const state = stacks.get(doc);
  if (!state) return;

  // The event path can reveal a native modal inside an open shadow root.
  if (doc.querySelector('dialog:modal') || event.composedPath().some((node) =>
    (node as Node).nodeType === 1 && Element.prototype.matches.call(node, 'dialog:modal'))) return;

  for (const modal of state.stack.slice().reverse()) {
    if (modal.closing || !modal.isConnected || modal.ownerDocument !== doc) continue;
    if (!modal.yieldsEscape()) {
      event.preventDefault();
      modal.open = false;
    }
    return;
  }
}

// Call before the portal move so modals opened during it stack above; syncModals after
export function pushModal (modal: StackedModal): void {
  const doc = modal.ownerDocument;
  let state = stacks.get(doc);
  if (!state) {
    state = { stack: [], inert: new Set(), watch: null };
    stacks.set(doc, state);
  }

  const { stack } = state;
  const index = stack.indexOf(modal);

  if (index >= 0) stack.splice(index, 1);

  known.add(modal);
  stack.push(modal);

  if (stack.length === 1) doc.addEventListener('keydown', onStackKey);
}

/** Whether the modal was the top one; false when it was never pushed. */
export function releaseModal (modal: StackedModal, doc = modal.ownerDocument): boolean {
  const stack = stacks.get(doc)?.stack;
  if (!stack) return false;

  const index = stack.indexOf(modal);

  if (index < 0) return false;

  stack.splice(index, 1);

  if (stack.length === 0) doc.removeEventListener('keydown', onStackKey);

  syncModals(doc);

  return index === stack.length;
}

function closedModalAround (target: Element): StackedModal | undefined {
  const stack = stacks.get(target.ownerDocument)?.stack;

  for (let node: Element | null = target; node; node = node.parentElement) {
    if (known.has(node as StackedModal) && !stack?.includes(node as StackedModal)) return node as StackedModal;
  }
  return undefined;
}

// The focused element, then the openers of the open modal holding it, so a return can skip past closed modals
export function captureOpeners (doc = document): Openers {
  const target = doc.activeElement;

  if (!target) return noOpeners;

  const around = topModalAround(target);

  return { targets: [...new Set([target, ...(around?.openers.targets ?? [])])], stacked: !!around };
}

function topModalAround (target: Element): StackedModal | undefined {
  return stacks.get(target.ownerDocument)?.stack.slice().reverse().find((modal) => modal.contains(target));
}

export function returnFocus (openers: Openers, doc = document): void {
  const top = topModal(doc);

  for (const target of openers.targets) {
    if (!target.isConnected || target.ownerDocument !== doc || closedModalAround(target) || (top && !top.contains(target))) continue;

    (target as HTMLElement).focus?.();
    if (doc.activeElement === target) return;
  }

  top?.focus();
}

// For a removed top modal: a lone one leaves focus alone, one opened from another modal hands focus back
export function returnFocusIfStacked (openers: Openers, doc = document): void {
  if (topModal(doc) || openers.stacked) returnFocus(openers, doc);
}
