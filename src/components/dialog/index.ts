import { lockScroll }           from '../../anchor/index.js';
import { unlockScroll }         from '../../anchor/index.js';
import { portalToBody }         from '../../anchor/index.js';
import { pushModal }            from '../../anchor/index.js';
import { releaseModal }         from '../../anchor/index.js';
import { captureOpeners }       from '../../anchor/index.js';
import { returnFocus }          from '../../anchor/index.js';
import { returnFocusIfStacked } from '../../anchor/index.js';
import { noOpeners }            from '../../anchor/index.js';
import type { Openers }         from '../../anchor/index.js';
import { syncModals }           from '../../anchor/index.js';
import { springOut }            from '../../anchor/index.js';

import { emit }                 from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import { ensureThemeTokens }    from '../../theme/index.js';
import { HTMLElementBase }      from '../../element/base.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import dialogStyles             from './dialog.css?inline';
import { hostRelink } from '../../theme/relink.js';
import { motionGain, readKnob } from '../../resolve/index.js';
import { replayProperties } from '../../element/configure.js';

/**
 * A modal dialog with scroll lock, focus trapping, and a spring-in entrance.
 *
 * @element droplet-dialog
 *
 * @slot - The dialog's content.
 *
 * @attr {boolean} open - Whether the dialog is shown.
 * @attr {string} label - Accessible name. When unset, the control uses the first heading.
 * @attr {number} intensity - How far the opening animation overshoots, 0–1. Below 0.5 the overshoot fades, to almost none at 0. The opening itself always plays.
 *
 * @fires open - When the dialog opens.
 * @fires close - When the dialog closes.
 *
 * @csspart backdrop - The dimmed backdrop.
 * @csspart dialog - The dialog surface.
 *
 * @cssprop [--droplet-dialog-width=min(460px, 100%)] - Dialog width.
 * @cssprop [--droplet-dialog-radius=24px] - Corner radius.
 * @cssprop [--droplet-dialog-padding=26px] - Inner padding.
 */
export class DropletDialog extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return defineDialog(options);
  }

  built = false;
  closing = false;
  modalActive = false;
  exitSeq = 0;
  moving = false;

  dialog!: HTMLElement;
  wrap!: HTMLElement;

  private modalDoc: Document | null = null;
  openers: Openers = noOpeners;
  restorePortal: (() => void) | null = null;
  portalMarker: Comment | null = null;
  headingWatch: MutationObserver | null = null;

  static get observedAttributes (): string[] {
    return ['open', 'label'];
  }

  /* 0–1; null when unset */
  get intensity (): number | null {
    return readKnob(this.getAttribute('intensity'));
  }

  set intensity (value: number | string | null | undefined) {
    if (value === null || value === undefined) this.removeAttribute('intensity');
    else this.setAttribute('intensity', String(value));
  }

  connectedCallback (): void {
    replayProperties(this, ['intensity']);
    ensureThemeTokens(this.ownerDocument);

    if (this.built) {
      if (this.modalActive && !this.moving) {
        this.reattach();
      } else {
        this.syncOpen();
      }
      return;
    }

    this.built = true;

    this.attachShadow({ mode: 'open', delegatesFocus: true });

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${dialogStyles}</style>

      <div class="backdrop" part="backdrop"></div>

      <div class="wrap">
        <div class="dialog" part="dialog" role="dialog" aria-modal="true" tabindex="-1">
          <button class="close" aria-label="Close">✕</button>
          <slot></slot>
        </div>
      </div>
    `;

    this.dialog = this.shadowRoot!.querySelector('.dialog')!;
    this.wrap   = this.shadowRoot!.querySelector('.wrap')!;

    this.wrap.addEventListener('click', (event) => {
      if (event.target === this.wrap) {
        this.open = false;
      }
    });

    this.shadowRoot!.querySelector('.close')!.addEventListener('click', () => {
      this.open = false;
    });

    this.syncOpen();
  }

  disconnectedCallback (): void {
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

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  attributeChangedCallback (name: string, was: string | null, now: string | null): void {
    if (!this.dialog) {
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
    if (!this.hasAttribute('open')) {
      this.afterClose();
    } else if (this.isConnected) {
      this.afterOpen();
    }
  }

  // An open inner popover takes Escape, and its listener may run after the stack's, so defaultPrevented can't signal it
  yieldsEscape (): boolean {
    return [...this.querySelectorAll<HTMLElement & { takesEscape? (): boolean }>(anyTag('popover'))].some((popover) => popover.takesEscape?.());
  }

  // Mirrors the heading into aria-label because IDREFs can't cross the shadow boundary
  syncLabel (): void {
    const name = this.getAttribute('label') || (this.querySelector('h1, h2, h3, [data-dialog-title]')?.textContent ?? '').trim();

    if (name === (this.dialog.getAttribute('aria-label') ?? '')) {
      return;
    }

    if (name) {
      this.dialog.setAttribute('aria-label', name);
    } else {
      this.dialog.removeAttribute('aria-label');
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

    this.dialog.getAnimations?.().forEach((animation) => animation.cancel());
    this.dialog.style.opacity   = '';
    this.dialog.style.transform = '';

    // Captured before portaling, which can collapse activeElement to <body>
    this.openers = captureOpeners(doc);

    // Taken before the move: slotted connect handlers can close the modal during it
    lockScroll(doc);
    pushModal(this);

    this.portal();

    if (this.modalActive && this.isConnected && this.ownerDocument !== doc) {
      this.reattach(announce);
      return;
    }

    if (this.modalActive && !this.hasAttribute('open')) {
      this.teardownModal();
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
    this.headingWatch.observe(this, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-dialog-title'] });

    if (!prefersReducedMotion(this.ownerDocument) && this.dialog.animate) {
      this.dialog.animate(
        [
          { opacity: 0, transform: 'translateY(12px) scale(0.97)' },
          { opacity: 1, offset: 0.55 },
          { transform: `translateY(0) scale(${1 + 0.004 * motionGain(readKnob(this.getAttribute('intensity')))})`, offset: 0.78 },
          { transform: 'translateY(0) scale(1)' },
        ],
        { duration: 500, easing: 'cubic-bezier(.16,.82,.28,1)' },
      );
    }

    this.dialog.focus();

    if (announce) {
      emit(this, 'open');
    }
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
      this.dialog.getAnimations?.().forEach((animation) => animation.cancel());
    }

    if (!this.modalActive) {
      return;
    }

    const doc     = this.modalDoc!;
    const openers = this.openers;
    const wasTop  = this.teardownModal(this.isConnected);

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

    return wasTop;
  }

  showModal (): void {
    this.open = true;
  }

  override focus (options?: FocusOptions): void {
    this.dialog?.focus(options);
  }

  get open (): boolean {
    return this.hasAttribute('open');
  }

  set open (value: boolean) {
    if (value) {
      if (this.closing) {
        this.exitSeq++;
        this.closing = false;
        this.dialog.getAnimations?.().forEach((animation) => animation.cancel());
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

    springOut(this.dialog, () => {
      if (seq !== this.exitSeq) {
        return;
      }

      this.closing = false;
      this.removeAttribute('open');
    });
  }

}

export function defineDialog (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.dialog, DropletDialog]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-dialog': DropletDialog;
  }
}
