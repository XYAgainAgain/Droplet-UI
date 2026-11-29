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

import { emit }                 from '../../utilities/index.js';
import { isRTL }                from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import { ensureThemeTokens }    from '../../theme/index.js';
import { HTMLElementBase }      from '../../element/base.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import drawerStyles             from './drawer.css?inline';
import { hostRelink } from '../../theme/relink.js';
import { motionGain, readKnob } from '../../resolve/index.js';
import { replayProperties } from '../../element/configure.js';

interface SlideFrames {
  off: string;
  over: string;
  rest: string;
}

/**
 * A floating, modal slide-in drawer with a springy entrance.
 *
 * @element droplet-drawer
 *
 * @slot - The drawer's content.
 *
 * @attr {boolean} open - Whether the drawer is shown.
 * @attr {"end"|"start"|"right"|"left"|"bottom"} side - Which edge it slides from.
 * @attr {string} label - Accessible name. When unset, the control uses the first heading.
 * @attr {number} intensity - How far the opening animation overshoots, 0–1. Below 0.5 the overshoot fades, to almost none at 0. The opening itself always plays.
 *
 * @fires open - When the drawer opens.
 * @fires close - When the drawer closes.
 *
 * @csspart backdrop - The dimmed backdrop.
 * @csspart sheet - The drawer surface.
 * @csspart close - The close button.
 *
 * @cssprop [--droplet-drawer-padding=22px] - Inner padding.
 * @cssprop [--droplet-drawer-radius=24px] - Corner radius.
 */
export class DropletDrawer extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return defineDrawer(options);
  }

  built = false;
  closing = false;
  modalActive = false;
  exitSeq = 0;
  moving = false;

  sheet!: HTMLElement;

  private modalDoc: Document | null = null;
  openers: Openers = noOpeners;
  restorePortal: (() => void) | null = null;
  portalMarker: Comment | null = null;
  headingWatch: MutationObserver | null = null;

  static get observedAttributes (): string[] {
    return ['open', 'label'];
  }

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

    if (!this.hasAttribute('side')) {
      this.setAttribute('side', 'end');
    }

    this.attachShadow({ mode: 'open', delegatesFocus: true });

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${drawerStyles}</style>

      <div class="backdrop" part="backdrop"></div>

      <div class="sheet" part="sheet" role="dialog" aria-modal="true" tabindex="-1">
        <button class="close" part="close" aria-label="Close">✕</button>
        <slot></slot>
      </div>
    `;

    this.sheet = this.shadowRoot!.querySelector('.sheet')!;

    this.shadowRoot!.querySelector('.backdrop')!.addEventListener('click', () => {
      this.open = false;
    });

    this.shadowRoot!.querySelector('.close')!.addEventListener('click', () => {
      this.open = false;
    });

    this.syncOpen();
  }

  disconnectedCallback (): void {
    // The modal lifecycle mirrors dialog/index.ts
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
    if (!this.sheet) {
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

  yieldsEscape (): boolean {
    return [...this.querySelectorAll<HTMLElement & { takesEscape? (): boolean }>(anyTag('popover'))].some((popover) => popover.takesEscape?.());
  }

  syncLabel (): void {
    const name = this.getAttribute('label') || (this.querySelector('h1, h2, h3, [data-drawer-title]')?.textContent ?? '').trim();

    if (name === (this.sheet.getAttribute('aria-label') ?? '')) {
      return;
    }

    if (name) {
      this.sheet.setAttribute('aria-label', name);
    } else {
      this.sheet.removeAttribute('aria-label');
    }
  }

  afterOpen (announce = true): void {
    if (this.modalActive) {
      return;
    }

    const doc = this.ownerDocument;
    this.modalDoc    = doc;
    this.modalActive = true;
    this.closing     = false;
    this.exitSeq++;

    this.sheet.getAnimations?.().forEach((animation) => animation.cancel());
    this.sheet.style.opacity   = '';
    this.sheet.style.transform = '';

    this.openers = captureOpeners(doc);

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
    this.headingWatch.observe(this, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-drawer-title'] });
    this.slideIn();

    const seq = this.exitSeq;
    doc.defaultView?.requestAnimationFrame(() => {
      if (seq === this.exitSeq && this.modalDoc === doc && this.isConnected) this.sheet.focus();
    });

    if (announce) {
      emit(this, 'open');
    }
  }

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
      this.sheet.getAnimations?.().forEach((animation) => animation.cancel());
    }

    if (!this.modalActive) {
      return;
    }

    const doc     = this.modalDoc!;
    const openers = this.openers;
    const wasTop  = this.teardownModal(this.isConnected);

    if (this.modalActive) {
      return;
    }

    this.openers = noOpeners;

    if (wasTop) {
      returnFocus(openers, doc);
    }

    emit(this, 'close');
  }

  portal (): void {
    const parent = this.parentNode;
    const next   = this.nextSibling;

    this.moving        = true;
    this.restorePortal = portalToBody(this);
    this.moving        = false;

    const marker = parent ? (next ? next.previousSibling : parent.lastChild) : null;

    this.portalMarker = marker?.nodeType === Node.COMMENT_NODE && (marker as Comment).data === 'droplet-portal' ? marker as Comment : null;
  }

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

  get resolvedSide (): 'right' | 'left' | 'bottom' {
    const side = this.getAttribute('side') || 'end';
    const rtl  = isRTL(this);

    if (side === 'start') {
      return rtl ? 'right' : 'left';
    }

    if (side === 'end') {
      return rtl ? 'left' : 'right';
    }

    return side === 'left' || side === 'bottom' ? side : 'right';
  }

  frames (): SlideFrames {
    const map: Record<'right' | 'left' | 'bottom', SlideFrames> = {
      right:  { off: 'translateX(115%)',  over: 'translateX(-1%)', rest: 'translateX(0)' },
      left:   { off: 'translateX(-115%)', over: 'translateX(1%)',  rest: 'translateX(0)' },
      bottom: { off: 'translateY(115%)',  over: 'translateY(-1%)', rest: 'translateY(0)' },
    };

    return map[this.resolvedSide] || map.right;
  }

  slideIn (): void {
    const sheet = this.sheet;

    if (prefersReducedMotion(this.ownerDocument) || !sheet.animate) {
      return;
    }

    const m    = this.frames();
    const gain = motionGain(readKnob(this.getAttribute('intensity')));

    sheet.animate(
      [
        { transform: m.off, opacity: 0.5 },
        { transform: m.over.replace(/-?1%/, (over) => `${parseFloat(over) * gain}%`), opacity: 1, offset: 0.78 },
        { transform: m.rest },
      ],
      { duration: 560, easing: 'cubic-bezier(.18,.84,.26,1)' },
    );
  }

  override focus (options?: FocusOptions): void {
    this.sheet?.focus(options);
  }

  get open (): boolean {
    return this.hasAttribute('open');
  }

  set open (value: boolean) {
    if (value) {
      if (this.closing) {
        this.exitSeq++;
        this.closing = false;
        this.sheet.getAnimations?.().forEach((animation) => animation.cancel());
      }

      if (!this.hasAttribute('open')) {
        this.setAttribute('open', '');
      }
      return;
    }

    if (!this.hasAttribute('open') || this.closing) {
      return;
    }

    const sheet = this.sheet;

    if (!this.modalActive || prefersReducedMotion(this.ownerDocument) || !sheet.animate) {
      this.removeAttribute('open');
      return;
    }

    const m   = this.frames();
    const seq = ++this.exitSeq;

    this.closing = true;

    const animation = sheet.animate(
      [
        { transform: m.rest, opacity: 1 },
        { transform: m.off, opacity: 0.3 },
      ],
      { duration: 300, easing: 'cubic-bezier(.4,0,.7,.25)' },
    );

    const done = (): void => {
      if (seq !== this.exitSeq) {
        return;
      }

      this.closing = false;
      this.removeAttribute('open');
    };

    animation.onfinish = done;
    animation.oncancel = done;
  }

}

export function defineDrawer (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.drawer, DropletDrawer]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-drawer': DropletDrawer;
  }
}
