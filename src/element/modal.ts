import { lockScroll }           from '../anchor/index.js';
import { unlockScroll }         from '../anchor/index.js';
import { portalToBody }         from '../anchor/index.js';
import { pushModal }            from '../anchor/index.js';
import { releaseModal }         from '../anchor/index.js';
import { captureOpeners }       from '../anchor/index.js';
import { returnFocus }          from '../anchor/index.js';
import { returnFocusIfStacked } from '../anchor/index.js';
import { noOpeners }            from '../anchor/index.js';
import type { Openers }         from '../anchor/index.js';
import { syncModals }           from '../anchor/index.js';
import { overlayTakesEscape }   from '../anchor/dismiss.js';

import { emit }                 from '../utilities/index.js';
import { readScopedAxis }       from '../cascade/index.js';

import { DropletIntensityElement } from './plain.js';

/** The modal lifecycle dialog and drawer share: scroll lock, modal stack, portal, and focus return. */
export abstract class DropletModal extends DropletIntensityElement {

  built = false;
  closing = false;
  modalActive = false;
  exitSeq = 0;
  moving = false;

  private modalDoc: Document | null = null;
  openers: Openers = noOpeners;
  restorePortal: (() => void) | null = null;
  portalMarker: Comment | null = null;
  headingWatch: MutationObserver | null = null;

  /* Carries the role, the accessible name, and focus; unset until built */
  protected abstract get surface (): HTMLElement;
  protected abstract get titleAttribute (): string;
  protected abstract build (): void;
  protected abstract enter (): void;
  protected abstract exit (done: () => void): void;

  static get observedAttributes (): string[] {
    return ['open', 'label'];
  }

  override connectedCallback (): void {
    super.connectedCallback();

    if (this.built) {
      if (this.modalActive && !this.moving) {
        this.reattach();
      } else {
        this.syncOpen();
      }
      // The portal's move keeps the surface; afterOpen shows it once the origin is marked
      if (!this.moving) this.syncGlass();
      return;
    }

    this.built = true;
    this.build();
    this.syncOpen();
    this.syncGlass();
  }

  protected override glassPanels (): readonly HTMLElement[] {
    const surface = this.surface;

    return surface ? [surface] : [];
  }

  protected override glassShown (): boolean {
    return this.modalActive;
  }

  protected override glassFloats (): boolean {
    return true;
  }

  protected override glassScrim (): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>('.backdrop') ?? null;
  }

  // While portaled, a scoped material resolves where the modal came from; a material attribute on the modal wins
  protected override glassMaterial (): string | null {
    const own    = this.getAttribute('material')?.trim();
    const origin = this.modalActive ? this.portalMarker?.parentNode : null;

    const here   = own || readScopedAxis(this, 'material');

    if (own || !origin) return here;

    const parent = this.parentElement;

    // A value the portal's parent does not give is declared on the modal, and outranks the origin's scope
    if (this.hasAttribute('data-droplet-material') || (parent && here !== readScopedAxis(parent, 'material'))) return here;

    // Not instanceof: a shadow root made in another window's realm fails it
    const scope = origin.nodeType === 1 ? origin as Element : 'host' in origin ? (origin as ShadowRoot).host : null;

    return scope ? readScopedAxis(scope, 'material') : here;
  }

  disconnectedCallback (): void {
    // Reactions run after the move, so a portal's reconnect has happened and its connectedCallback resolves
    if (!this.isConnected) this.syncGlass();

    // Portaling disconnects and reconnects synchronously; only a real removal tears down
    queueMicrotask(() => {
      if (this.isConnected || !this.modalActive) {
        return;
      }

      if (this.closing) {
        this.removeAttribute('open');
        return;
      }

      const doc     = this.modalDoc!;
      const openers = this.openers;
      const wasTop  = this.teardownModal(false);

      if (this.modalActive) {
        return;
      }

      this.openers = noOpeners;

      if (wasTop) {
        returnFocusIfStacked(openers, doc);
      }
    });
  }

  attributeChangedCallback (name: string, was: string | null, now: string | null): void {
    if (!this.surface) {
      return;
    }

    if (name === 'label') {
      if (was !== now) {
        this.syncLabel();
      }
      return;
    }

    if ((was === null) !== (now === null)) {
      this.syncOpen();
    }
  }

  syncOpen (): void {
    // A close during the portal move waits for afterOpen, once portal() has recorded how to undo the move
    if (this.moving) {
      return;
    }

    if (!this.hasAttribute('open')) {
      this.afterClose();
    } else if (this.isConnected) {
      this.afterOpen();
    }
  }

  // An open inner overlay takes Escape, and its listener may run after the stack's, so defaultPrevented can't signal it
  yieldsEscape (): boolean {
    return overlayTakesEscape(this);
  }

  // Mirrors the heading into aria-label because IDREFs can't cross the shadow boundary
  syncLabel (): void {
    const name = this.getAttribute('label') || (this.querySelector(`h1, h2, h3, [${this.titleAttribute}]`)?.textContent ?? '').trim();

    if (name === (this.surface.getAttribute('aria-label') ?? '')) {
      return;
    }

    if (name) {
      this.surface.setAttribute('aria-label', name);
    } else {
      this.surface.removeAttribute('aria-label');
    }
  }

  afterOpen (announce = true): void {
    if (this.modalActive) {
      return;
    }

    // Set first: the portal's synchronous reconnect runs syncOpen again
    const doc = this.ownerDocument;
    this.modalDoc    = doc;
    this.modalActive = true;
    this.closing     = false;
    this.exitSeq++;

    this.surface.getAnimations?.().forEach((animation) => animation.cancel());
    this.surface.style.opacity   = '';
    this.surface.style.transform = '';

    // Captured before portaling, which can collapse activeElement to <body>
    this.openers = captureOpeners(doc);

    // Taken before the move: slotted connect handlers can close the modal during it
    lockScroll(doc);
    pushModal(this);

    this.portal();

    // A close started during the move never showed, so it lands at once
    if (this.modalActive && (this.closing || !this.hasAttribute('open'))) {
      if (this.hasAttribute('open')) this.removeAttribute('open');
      else this.afterClose();
      return;
    }

    if (this.modalActive && this.isConnected && this.ownerDocument !== doc) {
      this.reattach(announce);
      return;
    }

    if (!this.modalActive) {
      this.restorePortal?.();
      this.restorePortal = null;
      this.portalMarker  = null;
      syncModals(doc);
      return;
    }

    syncModals(doc);

    this.syncLabel();
    this.headingWatch ??= new MutationObserver(() => this.syncLabel());
    this.headingWatch.observe(this, { subtree: true, childList: true, characterData: true, attributeFilter: [this.titleAttribute] });

    this.enter();
    this.showGlass();
    this.surface.focus({ preventScroll: true });

    if (announce) {
      emit(this, 'open');
    }

    // An open listener can unhide a modal the first focus missed; the retry never takes focus from inside it
    const seq = this.exitSeq;
    doc.defaultView?.requestAnimationFrame(() => {
      if (seq === this.exitSeq && this.modalDoc === doc && !this.contains(doc.activeElement)) this.surface.focus({ preventScroll: true });
    });
  }

  // Reparented while open: the old session's marker, stack entry, and lock belong to the old place
  reattach (announce = false): void {
    const closing      = this.closing;
    const openers      = this.openers;
    const previousDoc  = this.modalDoc;
    const sameDocument = previousDoc === this.ownerDocument;
    const wasTop       = this.teardownModal(false);

    if (wasTop && previousDoc && !sameDocument) {
      returnFocusIfStacked(openers, previousDoc);
      if (this.modalActive || !this.isConnected || !this.hasAttribute('open')) return;
    }

    this.afterOpen(announce);

    if (this.modalActive && sameDocument) {
      this.openers = openers;
    }

    if (closing) {
      this.open = false;
    }
  }

  afterClose (): void {
    this.exitSeq++;

    if (this.closing) {
      this.closing = false;
      this.surface.getAnimations?.().forEach((animation) => animation.cancel());
    }

    if (!this.modalActive) {
      return;
    }

    const doc     = this.modalDoc!;
    const openers = this.openers;
    // Moved to another document mid-portal: the new placement stays
    const wasTop  = this.teardownModal(this.isConnected && this.ownerDocument === doc);

    // A reconnect during the restore reopened it; that session owns focus
    if (this.modalActive) {
      return;
    }

    // Cleared so a mounted, closed modal keeps no detached opener alive
    this.openers = noOpeners;

    if (wasTop) {
      returnFocus(openers, doc);
    }

    emit(this, 'close');
  }

  // portalToBody's undo always reinserts, so a removed modal discards the marker instead
  portal (): void {
    const parent = this.parentNode;
    const next   = this.nextSibling;

    this.moving        = true;
    this.restorePortal = portalToBody(this);
    this.moving        = false;

    const marker = parent ? (next ? next.previousSibling : parent.lastChild) : null;

    this.portalMarker = marker?.nodeType === Node.COMMENT_NODE && (marker as Comment).data === 'droplet-portal' ? marker as Comment : null;
  }

  // True for the top modal; fields clear first because the restore move can start a new session
  teardownModal (restore = true): boolean {
    if (!this.modalActive) {
      return false;
    }

    const doc = this.modalDoc!;
    this.modalDoc    = null;
    this.modalActive = false;
    this.headingWatch?.disconnect();

    const restorePortal = this.restorePortal;
    const marker        = this.portalMarker;

    this.restorePortal = null;
    this.portalMarker  = null;

    unlockScroll(doc);

    const wasTop = releaseModal(this, doc);

    try {
      if (restore) {
        restorePortal?.();
      } else {
        marker?.remove();
      }
    } finally {
      syncModals(doc);
    }

    this.showGlass();

    return wasTop;
  }

  /** Focuses the dialog surface on `droplet-dialog` or the sheet on `droplet-drawer`. */
  override focus (options?: FocusOptions): void {
    this.surface?.focus(options);
  }

  /** Gets or sets the open state. Setting `false` plays the closing motion before the `open` attribute clears. */
  get open (): boolean {
    return this.hasAttribute('open');
  }

  set open (value: boolean) {
    if (value) {
      if (this.closing) {
        this.exitSeq++;
        this.closing = false;
        this.glassSurface?.veiled(true);
        this.surface.getAnimations?.().forEach((animation) => animation.cancel());
      }

      if (!this.hasAttribute('open')) {
        this.setAttribute('open', '');
      }
      return;
    }

    if (!this.hasAttribute('open') || this.closing) {
      return;
    }

    if (!this.modalActive) {
      this.removeAttribute('open');
      return;
    }

    const seq = ++this.exitSeq;

    this.closing = true;
    this.glassSurface?.veiled(false);

    this.exit(() => {
      if (seq !== this.exitSeq) {
        return;
      }

      this.closing = false;
      this.removeAttribute('open');
    });
  }

}
