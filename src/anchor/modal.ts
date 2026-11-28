// Inerts everything outside `el` and its ancestors; returns a restore function
export function inertOutside (el: HTMLElement): () => void {
  const changed: HTMLElement[] = [];

  let node: HTMLElement | null = el;

  while (node && node.parentElement && node !== document.body) {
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

// Moves `el` to the end of body so no ancestor clips it and a later modal paints over an earlier one; returns an undo
export function portalToBody (el: HTMLElement): () => void {
  if (el.parentNode === document.body && document.body.lastElementChild === el) {
    return () => {};
  }

  const parent = el.parentNode;

  if (!parent) {
    return () => {};
  }

  const marker = document.createComment('droplet-portal');

  parent.insertBefore(marker, el);
  document.body.appendChild(el);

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

const stack: StackedModal[] = [];
const known = new WeakSet<StackedModal>();

let stackInert = new Set<HTMLElement>();
let inertWatch: MutationObserver | null = null;

// An author write to `inert` on an element the stack inerted hands that element back to the author
function claimAuthorInert (records: MutationRecord[]): void {
  for (const record of records) {
    if ((record.target as HTMLElement).inert) stackInert.delete(record.target as HTMLElement);
  }
}

export function topModal (): StackedModal | undefined {
  return stack.slice().reverse().find((modal) => modal.isConnected);
}

// Inerts everything outside the top modal, leaving author-set inert alone
export function syncModals (): void {
  if (inertWatch) claimAuthorInert(inertWatch.takeRecords());

  const next = new Set<HTMLElement>();

  let node: HTMLElement | null = topModal() ?? null;

  while (node && node.parentElement && node !== document.body) {
    for (const child of node.parentElement.children) {
      const sibling = child as HTMLElement;

      if (sibling === node || sibling.tagName === 'SCRIPT' || sibling.tagName === 'STYLE') continue;
      if (sibling.inert && !stackInert.has(sibling)) continue;

      next.add(sibling);
    }

    node = node.parentElement;
  }

  for (const el of stackInert) {
    if (!next.has(el)) el.inert = false;
  }

  for (const el of next) {
    if (!el.inert) el.inert = true;
  }

  stackInert = next;

  if (!next.size) {
    inertWatch?.disconnect();
    return;
  }

  inertWatch ??= new MutationObserver(claimAuthorInert);
  // Discards the records of the writes above
  inertWatch.takeRecords();
  inertWatch.observe(document, { subtree: true, attributeFilter: ['inert'] });
}

// A modal mid-exit passes the key down, as a closed native dialog would
function onStackKey (event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return;
  // A native modal dialog sits in the top layer, above every droplet modal, and takes Escape itself
  if (document.querySelector('dialog:modal')) return;

  for (const modal of stack.slice().reverse()) {
    if (modal.closing || !modal.isConnected) continue;
    if (!modal.yieldsEscape()) {
      event.preventDefault();
      modal.open = false;
    }
    return;
  }
}

// Call before the portal move so modals opened during it stack above; syncModals after
export function pushModal (modal: StackedModal): void {
  const index = stack.indexOf(modal);

  if (index >= 0) stack.splice(index, 1);

  known.add(modal);
  stack.push(modal);

  if (stack.length === 1) document.addEventListener('keydown', onStackKey);
}

/** Whether the modal was the top one; false when it was never pushed. */
export function releaseModal (modal: StackedModal): boolean {
  const index = stack.indexOf(modal);

  if (index < 0) return false;

  stack.splice(index, 1);

  if (stack.length === 0) document.removeEventListener('keydown', onStackKey);

  syncModals();

  return index === stack.length;
}

function closedModalAround (target: Element): StackedModal | undefined {
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (known.has(node as StackedModal) && !stack.includes(node as StackedModal)) return node as StackedModal;
  }
  return undefined;
}

// The focused element, then the openers of the open modal holding it, so a return can skip past closed modals
export function captureOpeners (): Openers {
  const target = document.activeElement;

  if (!target) return noOpeners;

  const around = topModalAround(target);

  return { targets: [...new Set([target, ...(around?.openers.targets ?? [])])], stacked: !!around };
}

function topModalAround (target: Element): StackedModal | undefined {
  return stack.slice().reverse().find((modal) => modal.contains(target));
}

export function returnFocus (openers: Openers): void {
  const top = topModal();

  for (const target of openers.targets) {
    if (!target.isConnected || closedModalAround(target) || (top && !top.contains(target))) continue;

    (target as HTMLElement).focus?.();
    if (document.activeElement === target) return;
  }

  top?.focus();
}

// For a removed top modal: a lone one leaves focus alone, one opened from another modal hands focus back
export function returnFocusIfStacked (openers: Openers): void {
  if (topModal() || openers.stacked) returnFocus(openers);
}
