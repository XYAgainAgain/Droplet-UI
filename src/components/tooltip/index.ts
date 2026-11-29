import { followAnchor }      from '../../anchor/index.js';
import { springIn }          from '../../anchor/index.js';
import type { Placement }    from '../../anchor/index.js';

import { uniqueId }          from '../../utilities/index.js';
import { canonicalizeSize }  from '../../utilities/index.js';

import { ensureThemeTokens } from '../../theme/index.js';
import { HTMLElementBase }   from '../../element/base.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import tooltipStyles         from './tooltip.css?inline';
import { hostRelink } from '../../theme/relink.js';
import { motionGain, readKnob } from '../../resolve/index.js';
import { replayProperties } from '../../element/configure.js';

// ms; bridges the trigger-to-bubble gap for a pointer (WCAG 2.2 SC 1.4.13)
const HOVER_CLOSE_DELAY = 200;

// Open tooltips per document; showing one hides the rest except keyboard-held ones, so a pointer sweep never stacks bubbles
const showing = new WeakMap<Document, Set<DropletTooltip>>();

// Per document, whether the last input was a key rather than a pointer press; focusin snapshots it
const keyboardLast = new WeakMap<Document, boolean>();

// Last pointer-press target until a Tab; focus there is pointer focus even after keys (Firefox delivers focusin late without system focus)
const pressedAt = new WeakMap<Document, WeakRef<Node>>();

function watchModality (doc: Document): void {
  if (keyboardLast.has(doc)) {
    return;
  }

  keyboardLast.set(doc, false);
  doc.addEventListener('keydown', (event) => {
    keyboardLast.set(doc, true);
    if (event.key === 'Tab') pressedAt.delete(doc);
  }, true);
  doc.addEventListener('pointerdown', (event) => {
    keyboardLast.set(doc, false);

    const target = event.composedPath()[0] as Node | undefined;

    // Not instanceof: a node in another frame comes from that frame's constructors
    if (typeof target?.nodeType === 'number') pressedAt.set(doc, new WeakRef(target));
  }, true);
}

function pointerFocused (tooltip: Element): boolean {
  let node = pressedAt.get(tooltip.ownerDocument)?.deref();

  while (node && !tooltip.contains(node)) {
    const root = node.getRootNode();

    node = 'host' in root ? (root as ShadowRoot).host : undefined;
  }

  return !!node;
}

/**
 * An accessible tooltip that anchors a bubble over its trigger.
 *
 * @element droplet-tooltip
 *
 * @slot - The trigger element the tooltip describes.
 * @slot content - Rich tooltip content. An alternative to the `text` attribute.
 *
 * @attr {string} text - The tooltip text.
 * @attr {"top"|"bottom"|"left"|"right"|"start"|"end"} placement - Preferred side.
 * @attr {"small"|"medium"|"large"} size - Bubble size.
 * @attr {number} intensity - How far the opening animation overshoots, 0–1. Below 0.5 the overshoot fades, to almost none at 0. The opening itself always plays.
 */
export class DropletTooltip extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return defineTooltip(options);
  }

  built = false;

  bubble!: HTMLElement;
  contentSlot!: HTMLSlotElement;

  untrack: (() => void) | null = null;

  hovered = false;
  focused = false;
  // Where show() registered, since adoption can change ownerDocument before hide() runs
  registeredIn: Document | null = null;
  keyboardFocus = false;
  closeTimer = 0;
  pointerType = '';

  // Escape dismisses without moving the pointer (WCAG 2.2 SC 1.4.13)
  onDocumentKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.hide();
    }
  };

  static get observedAttributes (): string[] {
    return ['text', 'size'];
  }

  /* 0–1 like the feel dials; null when unset */
  get intensity (): number | null {
    return readKnob(this.getAttribute('intensity'));
  }

  set intensity (value: number | string | null | undefined) {
    if (value === null || value === undefined) this.removeAttribute('intensity');
    else this.setAttribute('intensity', String(value));
  }

  private entrance?: Animation;

  connectedCallback (): void {
    replayProperties(this, ['intensity']);
    ensureThemeTokens(this.ownerDocument);
    canonicalizeSize(this);
    watchModality(this.ownerDocument);

    if (this.built) {
      return;
    }

    this.built = true;

    const id = uniqueId('droplet-tooltip');

    this.attachShadow({ mode: 'open' });

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${tooltipStyles}</style>

      <slot></slot>

      <div class="bubble" role="tooltip" id="${id}"><slot name="content"></slot></div>
    `;

    this.bubble      = this.shadowRoot!.querySelector('.bubble')!;
    this.contentSlot = this.shadowRoot!.querySelector('slot[name="content"]')!;

    this.syncText();

    this.addEventListener('pointerenter', this);
    this.addEventListener('pointerleave', this);
    this.addEventListener('focusin', this);
    this.addEventListener('focusout', this);

    this.shadowRoot!.querySelector('slot:not([name])')!
      .addEventListener('slotchange', () => this.syncDescription());

    this.syncDescription();
  }

  disconnectedCallback (): void {
    this.hovered = false;
    this.focused = false;
    this.hide();
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  attributeChangedCallback (name: string): void {
    switch (name) {
      case 'size':
        canonicalizeSize(this);
        this.reposition();
        break;

      case 'text':
        this.syncText();
        this.syncDescription();
        this.reposition();
        break;
    }
  }

  syncText (): void {
    if (this.contentSlot) {
      this.contentSlot.textContent = this.getAttribute('text') || '';
    }
  }

  reposition (): void {
    if (!this.bubble?.hasAttribute('data-show')) {
      return;
    }

    this.untrack?.();
    this.untrack = followAnchor(this, this.bubble, (this.getAttribute('placement') as Placement | null) || 'top', 8, this.entrance);
  }

  // aria-describedby can't reach into this shadow root, so ARIA reflection sets it on the trigger
  syncDescription (): void {
    const trigger = this.querySelector(':scope > :not([slot])') || this.firstElementChild;

    if (trigger && 'ariaDescription' in trigger) {
      (trigger as HTMLElement).ariaDescription = this.getAttribute('text') || '';
    }
  }

  show (): void {
    if (!this.isConnected) return;

    clearTimeout(this.closeTimer);

    const bubble = this.bubble;

    if (bubble.hasAttribute('data-show')) {
      return;
    }

    const open = showing.get(this.ownerDocument) ?? new Set<DropletTooltip>();

    for (const other of [...open]) {
      if (other !== this && !other.keyboardFocused()) other.hide();
    }

    this.registeredIn = this.ownerDocument;
    showing.set(this.registeredIn, open.add(this));
    bubble.setAttribute('data-show', '');

    const existing = new Set(bubble.getAnimations?.());
    springIn(bubble, 'center', motionGain(readKnob(this.getAttribute('intensity'))));
    this.entrance = bubble.getAnimations?.().find((animation) => !existing.has(animation));
    this.reposition();

    this.registeredIn.addEventListener('keydown', this.onDocumentKey);
  }

  hide (): void {
    clearTimeout(this.closeTimer);

    this.untrack?.();
    this.untrack = null;

    this.entrance?.cancel();
    this.entrance = undefined;
    this.bubble?.removeAttribute('data-show');

    if (this.registeredIn) {
      this.registeredIn.removeEventListener('keydown', this.onDocumentKey);
      showing.get(this.registeredIn)?.delete(this);
    }

    this.registeredIn = null;
  }

  // :focus-within reaches through closed shadow roots, since a host matches :focus while its inner control has it
  keyboardFocused (): boolean {
    return this.keyboardFocus && this.matches(':focus-within');
  }

  // The bubble sits in this shadow tree, so the pointer moving onto it stays inside the host
  handleEvent (event: Event): void {
    switch (event.type) {
      case 'pointerenter':
        this.pointerType = (event as PointerEvent).pointerType ?? '';
        this.hovered = true;
        this.show();
        break;

      case 'focusin':
        this.focused       = true;
        this.keyboardFocus = keyboardLast.get(this.ownerDocument) === true && !pointerFocused(this);
        this.show();
        break;

      case 'pointerleave':
        this.pointerType = (event as PointerEvent).pointerType ?? '';
        this.hovered = false;

        if ((event as PointerEvent).pointerType === 'touch') {
          this.hide();
        } else if (!this.focused) {
          clearTimeout(this.closeTimer);
          this.closeTimer = window.setTimeout(() => this.hide(), HOVER_CLOSE_DELAY);
        }
        break;

      case 'focusout':
        this.focused       = false;
        this.keyboardFocus = false;
        // A host hidden or detached under the pointer fires no pointerleave; touch leaves :hover stuck
        this.hovered = this.pointerType !== 'touch' && this.matches(':hover');

        if (!this.hovered) {
          this.hide();
        }
        break;
    }
  }

}

export function defineTooltip (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.tooltip, DropletTooltip]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-tooltip': DropletTooltip;
  }
}
