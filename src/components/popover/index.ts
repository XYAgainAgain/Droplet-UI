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
 * @attr {"top"|"bottom"|"left"|"right"|"start"|"end"} placement - Preferred side.
 * @attr {"small"|"medium"|"large"} size - Panel size.
 * @attr {string} label - Accessible name for the panel.
 * @attr {number} intensity - How far the opening animation overshoots, 0–1. Below 0.5 the overshoot fades, to almost none at 0. The opening itself always plays.
 * @attrset color
 * @attrset glass
 *
 * @fires open - When the panel opens.
 * @fires close - When the panel closes.
 * @fires droplet-renderingchange - When the rendering tier, the effective quality, or the lens scale of the glass changes. The `renderingTier` property describes the values.
 *
 * @csspart panel - The floating panel.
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
