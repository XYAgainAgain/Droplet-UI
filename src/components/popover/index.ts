import { placeAnchored }     from '../../anchor/index.js';
import { trackAnchor }       from '../../anchor/index.js';
import { springIn }          from '../../anchor/index.js';
import { springOut }         from '../../anchor/index.js';
import type { Placement }    from '../../anchor/index.js';

import { emit }              from '../../utilities/index.js';
import { canonicalizeSize }  from '../../utilities/index.js';

import { ensureThemeTokens } from '../../theme/index.js';
import { HTMLElementBase }   from '../../element/base.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import popoverStyles         from './popover.css?inline';
import { hostRelink } from '../../theme/relink.js';
import { motionGain, readKnob } from '../../resolve/index.js';
import { replayProperties } from '../../element/configure.js';

function insideInert (el: Element): boolean {
  for (let node: Node | null = el; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null) {
    if ((node as HTMLElement).inert) return true;
  }
  return false;
}

/**
 * A click-triggered, non-modal floating panel anchored to its trigger.
 *
 * @element droplet-popover
 *
 * @slot trigger - The element that toggles the panel.
 * @slot content - The panel's content.
 *
 * @attr {"top"|"bottom"|"left"|"right"|"start"|"end"} placement - Preferred side.
 * @attr {"small"|"medium"|"large"} size - Panel size.
 * @attr {string} label - Accessible name for the panel.
 * @attr {number} intensity - How far the opening animation overshoots, 0–1. Below 0.5 the overshoot fades, to almost none at 0. The opening itself always plays.
 *
 * @fires open - When the panel opens.
 * @fires close - When the panel closes.
 *
 * @csspart panel - The floating panel.
 */
export class DropletPopover extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return definePopover(options);
  }

  built = false;
  isOpen = false;
  openSeq = 0;
  private exit?: Animation;

  panel!: HTMLElement;

  untrack: (() => void) | null = null;

  // Where open() listened, since adoption changes ownerDocument before disconnectedCallback runs
  listenDoc: Document | null = null;

  onDocumentPointer = (event: PointerEvent): void => {
    if (this.isOpen && !event.composedPath().includes(this)) {
      this.close();
    }
  };

  onDocumentKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.defaultPrevented && this.takesEscape()) {
      // Marks it handled so an enclosing dialog or drawer stays open
      event.preventDefault();
      this.close();
    }
  };

  // Enclosing modals defer to this for Escape; under a higher modal it is inert and declines
  takesEscape (): boolean {
    return this.isOpen && !insideInert(this);
  }

  static get observedAttributes (): string[] {
    return ['placement', 'size', 'label'];
  }

  /* Mirrors intensity in menu/index.ts */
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
    canonicalizeSize(this);

    if (this.built) {
      return;
    }

    this.built = true;

    this.attachShadow({ mode: 'open', delegatesFocus: true });

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${popoverStyles}</style>

      <slot name="trigger"></slot>

      <div class="panel" part="panel" role="dialog" aria-modal="false" tabindex="-1"><slot name="content"></slot></div>
    `;

    this.panel = this.shadowRoot!.querySelector('.panel')!;

    const triggerSlot = this.shadowRoot!.querySelector('slot[name="trigger"]')!;

    triggerSlot.addEventListener('click', () => this.toggle());
    triggerSlot.addEventListener('slotchange', () => this.reflectTrigger());
    this.reflectTrigger();

    this.syncLabel();
  }

  disconnectedCallback (): void {
    this.isOpen = false;
    this.openSeq++;
    this.exit?.cancel();
    this.exit = undefined;
    this.reflectTrigger();
    this.untrack?.();
    this.untrack = null;
    this.unlisten();

    this.panel?.removeAttribute('data-open');
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  attributeChangedCallback (name: string): void {
    switch (name) {
      case 'size':
        canonicalizeSize(this);
        break;

      case 'label':
        this.syncLabel();
        break;
    }

    if (this.isOpen) {
      this.place();
    }
  }

  syncLabel (): void {
    const label = this.getAttribute('label');

    if (label) {
      this.panel?.setAttribute('aria-label', label);
    } else {
      this.panel?.removeAttribute('aria-label');
    }
  }

  get trigger (): HTMLElement {
    const slot = this.shadowRoot?.querySelector('slot[name="trigger"]') as HTMLSlotElement | null;

    return (slot?.assignedElements()[0] as HTMLElement | undefined) || this;
  }

  reflectTrigger (): void {
    const trigger = this.trigger;

    if (!trigger || trigger === this) {
      return;
    }

    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', this.isOpen ? 'true' : 'false');
  }

  toggle (): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  open (): void {
    if (this.isOpen || !this.isConnected) {
      return;
    }

    this.isOpen = true;
    this.openSeq++;
    this.exit?.cancel();
    this.exit = undefined;
    this.reflectTrigger();

    this.panel.setAttribute('data-open', '');
    this.place();

    springIn(this.panel, 'top center', motionGain(readKnob(this.getAttribute('intensity'))));

    this.listenDoc = this.ownerDocument;
    this.listenDoc.addEventListener('pointerdown', this.onDocumentPointer, true);
    this.listenDoc.addEventListener('keydown', this.onDocumentKey);

    const candidates = this.querySelectorAll<HTMLElement>(
      '[slot="content"] a, [slot="content"] button, [slot="content"] input, [slot="content"] [tabindex]',
    );

    // focus() on a disabled or hidden control is a silent no-op
    const landed = [...candidates].some((candidate) => {
      candidate.focus({ preventScroll: true });

      return (candidate.getRootNode() as Document | ShadowRoot).activeElement === candidate;
    });

    if (!landed) {
      this.panel.focus({ preventScroll: true });
    }

    emit(this, 'open');
  }

  place (): void {
    if (!this.panel) {
      return;
    }

    const placement = (this.getAttribute('placement') as Placement | null) || 'bottom';
    const anchor    = this.trigger;

    placeAnchored(anchor, this.panel, placement, 8);

    this.untrack?.();
    this.untrack = trackAnchor(anchor, this.panel, placement, 8, () => this.close({ returnFocus: false }));
  }

  close ({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
    if (!this.isOpen) {
      return;
    }

    this.isOpen = false;
    this.reflectTrigger();

    this.untrack?.();
    this.untrack = null;
    this.unlisten();

    const seq = this.openSeq;
    const existing = new Set(this.panel.getAnimations?.());

    springOut(this.panel, () => {
      if (seq === this.openSeq) {
        this.exit = undefined;
        this.panel.removeAttribute('data-open');
      }
    });
    this.exit = this.panel.getAnimations?.().find((animation) => !existing.has(animation));

    if (returnFocus) {
      this.trigger?.focus?.();
    }

    emit(this, 'close');
  }

  unlisten (): void {
    this.listenDoc?.removeEventListener('pointerdown', this.onDocumentPointer, true);
    this.listenDoc?.removeEventListener('keydown', this.onDocumentKey);
    this.listenDoc = null;
  }

  override focus (options?: FocusOptions): void {
    this.trigger?.focus?.(options);
  }

}

export function definePopover (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.popover, DropletPopover]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-popover': DropletPopover;
  }
}
