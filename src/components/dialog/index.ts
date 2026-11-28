import { lockScroll }           from '../../anchor/index.js';
import { unlockScroll }         from '../../anchor/index.js';
import { inertOutside }         from '../../anchor/index.js';
import { portalToBody }         from '../../anchor/index.js';
import { springOut }            from '../../anchor/index.js';

import { emit }                 from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import { ensureThemeTokens }    from '../../theme/index.js';
import { HTMLElementBase }      from '../../element/base.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import dialogStyles             from './dialog.css?inline';

/**
 * A modal dialog with scroll lock, focus trapping, and a spring-in entrance.
 *
 * @element droplet-dialog
 *
 * @slot - The dialog's content.
 *
 * @attr {boolean} open - Whether the dialog is shown.
 * @attr {string} label - Accessible name (else the first heading is used).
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

  prevFocus: Element | null = null;
  restorePortal: (() => void) | null = null;
  portalMarker: Comment | null = null;
  restoreInert: (() => void) | null = null;

  onDocumentKey = (event: KeyboardEvent): void => {
    // An inner overlay that handled Escape marks it defaultPrevented
    if (event.key === 'Escape' && !event.defaultPrevented && !this.yieldsEscape()) {
      this.open = false;
    }
  };

  static get observedAttributes (): string[] {
    return ['open', 'label'];
  }

  connectedCallback (): void {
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
      <style>${dialogStyles}</style>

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
      } else {
        this.teardownModal(false);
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

  // Document listeners run in registration order, so an open inner popover can't mark the key first
  yieldsEscape (): boolean {
    return [...this.querySelectorAll<HTMLElement & { isOpen?: boolean }>(anyTag('popover'))].some((popover) => popover.isOpen);
  }

  // Mirrors the heading into aria-label because IDREFs can't cross the shadow boundary
  syncLabel (): void {
    const label   = this.getAttribute('label');
    const heading = this.querySelector('h1, h2, h3, [data-dialog-title]');

    if (label) {
      this.dialog.setAttribute('aria-label', label);
    } else if (heading) {
      this.dialog.setAttribute('aria-label', (heading.textContent ?? '').trim());
    }
  }

  afterOpen (announce = true): void {
    if (this.modalActive) {
      return;
    }

    // Set first: the portal's synchronous reconnect runs syncOpen again
    this.modalActive = true;
    this.closing     = false;
    this.exitSeq++;

    this.dialog.getAnimations?.().forEach((animation) => animation.cancel());
    this.dialog.style.opacity   = '';
    this.dialog.style.transform = '';

    // Captured before portaling, which can collapse activeElement to <body>
    this.prevFocus = document.activeElement;

    // Taken before the move: slotted connect handlers can close the modal during it
    document.addEventListener('keydown', this.onDocumentKey);
    lockScroll();

    this.portal();

    if (this.modalActive && !this.hasAttribute('open')) {
      this.teardownModal();
    }

    if (!this.modalActive) {
      this.restorePortal?.();
      this.restorePortal = null;
      this.portalMarker  = null;
      return;
    }

    this.restoreInert = inertOutside(this);

    this.syncLabel();

    if (!prefersReducedMotion() && this.dialog.animate) {
      this.dialog.animate(
        [
          { opacity: 0, transform: 'translateY(12px) scale(0.97)' },
          { opacity: 1, offset: 0.55 },
          { transform: 'translateY(0) scale(1.004)', offset: 0.78 },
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

  // Reparented while open: the old session's marker, inert set, and lock belong to the old place
  reattach (): void {
    const closing   = this.closing;
    const prevFocus = this.prevFocus;

    this.teardownModal(false);
    this.afterOpen(false);
    this.prevFocus = prevFocus;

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

    this.teardownModal(this.isConnected);
    (this.prevFocus as HTMLElement | null)?.focus?.();

    emit(this, 'close');
  }

  // portalToBody's undo always reinserts, so a removed modal discards the marker instead
  portal (): void {
    const parent = this.parentNode;
    const next   = this.nextSibling;

    this.moving        = true;
    this.restorePortal = portalToBody(this);
    this.moving        = false;

    const marker = parent && parent !== document.body ? (next ? next.previousSibling : parent.lastChild) : null;

    this.portalMarker = marker instanceof Comment && marker.data === 'droplet-portal' ? marker : null;
  }

  teardownModal (restore = true): void {
    if (!this.modalActive) {
      return;
    }

    this.modalActive = false;

    document.removeEventListener('keydown', this.onDocumentKey);

    this.restoreInert?.();
    this.restoreInert = null;

    unlockScroll();

    if (restore) {
      this.restorePortal?.();
    } else {
      this.portalMarker?.remove();
    }

    this.restorePortal = null;
    this.portalMarker  = null;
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
