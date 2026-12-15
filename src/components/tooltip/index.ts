import { anchorFloat }       from '../../anchor/index.js';
import { canAnchor }         from '../../anchor/index.js';
import { followAnchor }      from '../../anchor/index.js';
import { isPlacement }       from '../../anchor/index.js';
import { springIn }          from '../../anchor/index.js';
import type { Placement }    from '../../anchor/index.js';

import { uniqueId }          from '../../utilities/index.js';
import { canonicalizeSize }  from '../../utilities/index.js';

import { DropletIntensityElement } from '../../element/plain.js';
import { defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import tooltipStyles         from './tooltip.css?inline';

// The top layer escapes a transformed or clipping ancestor; inset is both the 8 px gap and the viewport margin
const ANCHORED_CSS = `
  :host { anchor-name: --droplet-tooltip; }
  .bubble[popover] { position-anchor: --droplet-tooltip; inset: 8px; margin: 0; border: 0; overflow: visible; }
  @position-try --droplet-tooltip-clamp { position-area: span-all; justify-self: anchor-center; align-self: anchor-center; }
  @media (forced-colors: active) {
    .bubble[popover] { border: 1px solid CanvasText; }
  }
`;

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
 * @slot - The trigger element that the tooltip describes.
 * @slot content - Rich bubble content. It replaces the `text` attribute.
 *
 * @attr {string} text - The tooltip text. The element observes this attribute live.
 * @attr {"top"|"bottom"|"left"|"right"|"start"|"end"} [placement=top] - Preferred side for the bubble. When the viewport clips that side and the opposite side has room, it flips to the opposite side. `start` and `end` follow reading direction.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the bubble size scale.
 * @attr {number} intensity - Controls how far the opening animation overshoots before it settles (0–1). When you omit it, the element behaves as at `0.5`. At `0.5` and above, the overshoot stays at full strength. Below `0.5`, the overshoot fades to almost none at `0`. The opening animation always plays. Reduced motion skips the animation.
 * @attrset color-panel
 * @attrset glass-floating
 *
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the glass rendering tier, effective quality, or lens scale changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and the lens scale. The `renderingTier` property describes the tiers. The migration guide lists the reasons.
 */
export class DropletTooltip extends DropletIntensityElement {

  static define (options?: DefineOptions): DefineResult {
    return defineTooltip(options);
  }

  built = false;
  // A jelly-tooltip keeps Jelly UI's scripted placement
  anchored = false;
  anchoredSheet: HTMLStyleElement | null = null;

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

  private entrance?: Animation;

  override connectedCallback (): void {
    super.connectedCallback();
    canonicalizeSize(this);
    watchModality(this.ownerDocument);

    if (this.built) {
      this.syncPlacementMode();
      this.syncGlass();
      return;
    }

    this.built = true;

    const id = uniqueId('droplet-tooltip');

    this.buildShadow(tooltipStyles, `

      <slot></slot>

      <div class="bubble" role="tooltip" id="${id}"><slot name="content"></slot></div>
    `);

    this.bubble      = this.shadowRoot!.querySelector('.bubble')!;
    this.contentSlot = this.shadowRoot!.querySelector('slot[name="content"]')!;

    this.syncPlacementMode();

    this.syncText();

    this.addEventListener('pointerenter', this);
    this.addEventListener('pointerleave', this);
    this.addEventListener('focusin', this);
    this.addEventListener('focusout', this);

    this.shadowRoot!.querySelector('slot:not([name])')!
      .addEventListener('slotchange', () => this.syncDescription());

    this.syncDescription();
    this.syncGlass();
  }

  protected override glassPanels (): readonly HTMLElement[] {
    return this.bubble ? [this.bubble] : [];
  }

  protected override glassShown (panel: HTMLElement): boolean {
    return panel.hasAttribute('data-show');
  }

  protected override glassFloats (): boolean {
    return true;
  }

  disconnectedCallback (): void {
    this.hovered = false;
    this.focused = false;
    this.hide();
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

  // Runs on every connect, while hidden, so an adopted tooltip takes the mode of its new document
  syncPlacementMode (): void {
    const anchored = !isLegacy(this) && canAnchor(this.ownerDocument.defaultView);

    if (anchored === this.anchored) return;

    this.anchored = anchored;
    this.anchoredSheet?.remove();
    this.anchoredSheet = null;

    if (anchored) {
      this.anchoredSheet = this.ownerDocument.createElement('style');
      this.anchoredSheet.textContent = ANCHORED_CSS;
      this.shadowRoot!.append(this.anchoredSheet);
      this.bubble.setAttribute('popover', 'manual');
    } else {
      this.bubble.removeAttribute('popover');
    }
  }

  // An unknown value is top; a jelly-tooltip passes it through as Jelly UI did
  get placement (): Placement {
    const value = this.getAttribute('placement');

    return isPlacement(value) ? value : isLegacy(this) ? (value as Placement | null) || 'top' : 'top';
  }

  reposition (): void {
    if (!this.bubble?.hasAttribute('data-show')) {
      return;
    }

    const placement = this.placement;

    this.untrack?.();
    this.untrack = null;

    if (this.anchored) anchorFloat(this, this.bubble, placement, '--droplet-tooltip-clamp');
    else this.untrack = followAnchor(this, this.bubble, placement, 8, this.entrance);

    this.glassSurface?.remeasure();
  }

  // aria-describedby can't reach into this shadow root, so ARIA reflection sets it on the trigger
  syncDescription (): void {
    const trigger = this.querySelector(':scope > :not([slot])') || this.firstElementChild;

    if (trigger && 'ariaDescription' in trigger) {
      (trigger as HTMLElement).ariaDescription = this.getAttribute('text') || '';
    }
  }

  /** Shows the bubble, then positions and tracks the trigger. Does nothing unless the element is connected. */
  show (): void {
    if (!this.isConnected) return;

    clearTimeout(this.closeTimer);

    const bubble = this.bubble;

    if (bubble.hasAttribute('data-show') || this.anchored && !this.openPopover()) {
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
    springIn(bubble, 'center', this.entranceGain);
    this.entrance = bubble.getAnimations?.().find((animation) => !existing.has(animation));
    this.reposition();
    this.showGlass();

    this.registeredIn.addEventListener('keydown', this.onDocumentKey);
  }

  // False when a beforetoggle listener cancels the opening or the document is not fully active
  private openPopover (): boolean {
    const bubble = this.bubble;

    if (!bubble.matches(':popover-open')) {
      try {
        bubble.showPopover();
      } catch {
        return false;
      }
    }

    return bubble.matches(':popover-open');
  }

  /** Hides the bubble and stops tracking the trigger. */
  hide (): void {
    clearTimeout(this.closeTimer);

    this.untrack?.();
    this.untrack = null;

    this.entrance?.cancel();
    this.entrance = undefined;
    this.bubble?.removeAttribute('data-show');
    if (this.anchored && this.bubble?.matches(':popover-open')) this.bubble.hidePopover();
    this.showGlass();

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
