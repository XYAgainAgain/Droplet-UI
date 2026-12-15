import { DropletAnchoredOverlay } from '../../element/overlay.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import popoverStyles         from './popover.css?inline';

/**
 * A click-triggered, non-modal floating panel anchored to its trigger.
 *
 * @element droplet-popover
 *
 * @slot trigger - The element that toggles the panel.
 * @slot content - The panel's content.
 *
 * @attr {"top"|"bottom"|"left"|"right"|"start"|"end"} [placement=bottom] - Preferred side for the panel. When the viewport clips that side and the opposite side has room, it flips to the opposite side.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the panel size scale.
 * @attr {string} label - Accessible name for the panel dialog.
 * @attr {number} intensity - Controls how far the opening animation overshoots before it settles (0–1). When you omit it, the element behaves as at `0.5`. At `0.5` and above, the overshoot stays at full strength. Below `0.5`, the overshoot fades to almost none at `0`. The opening animation always plays. Reduced motion skips the animation.
 * @attrset color-panel
 * @attrset glass-floating
 *
 * @fires {CustomEvent<null>} open - Fires when the panel opens.
 * @fires {CustomEvent<null>} close - Fires when the panel closes.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the glass rendering tier, effective quality, or lens scale changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and the lens scale. The `renderingTier` property describes the tiers. The migration guide lists the reasons.
 *
 * @csspart panel - The floating panel with `role="dialog"` and `aria-modal="false"`.
 */
export class DropletPopover extends DropletAnchoredOverlay {

  static define (options?: DefineOptions): DefineResult {
    return definePopover(options);
  }

  panel!: HTMLElement;

  protected get surface (): HTMLElement {
    return this.panel;
  }

  protected get popupRole (): string {
    return 'dialog';
  }

  static override get observedAttributes (): string[] {
    return ['placement', 'size', 'label'];
  }

  protected build (root: ShadowRoot): void {
    root.innerHTML = `
      ${this.shadowStyle(popoverStyles)}

      <slot name="trigger"></slot>

      <div class="panel" part="panel" role="dialog" aria-modal="false" tabindex="-1"><slot name="content"></slot></div>
    `;

    this.panel = root.querySelector('.panel')!;

    this.syncLabel();
  }

  override attributeChangedCallback (name: string): void {
    if (name === 'label') {
      this.syncLabel();
    }

    super.attributeChangedCallback(name);
  }

  syncLabel (): void {
    const label = this.getAttribute('label');

    if (label) {
      this.panel?.setAttribute('aria-label', label);
    } else {
      this.panel?.removeAttribute('aria-label');
    }
  }

  protected focusOpened (): void {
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
