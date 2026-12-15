import { springOut }            from '../../anchor/index.js';

import { prefersReducedMotion } from '../../utilities/index.js';

import { DropletModal }         from '../../element/modal.js';
import { defineStrict, TAGS }   from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import dialogStyles             from './dialog.css?inline';

/**
 * A modal dialog with scroll lock, focus trapping, and a spring-in entrance.
 *
 * @element droplet-dialog
 *
 * @slot - The dialog's content. When `label` is absent, the first `h1`–`h3` heading or `data-dialog-title` element supplies the accessible name.
 *
 * @attr {boolean} open - Controls whether the dialog stays open. The element reflects this attribute. Removing the attribute closes the dialog at once. Setting the `open` property to `false` plays the closing animation before the attribute clears.
 * @attr {string} label - Accessible name for the dialog. When you omit it, the dialog uses the first `h1`–`h3` heading or `data-dialog-title` element. It follows that heading while open.
 * @attr {number} intensity - Controls how far the opening animation overshoots before it settles (0–1). When you omit it, the element behaves as at `0.5`. At `0.5` and above, the overshoot stays at full strength. Below `0.5`, the overshoot fades to almost none at `0`. The opening animation always plays. Reduced motion skips the animation.
 * @attrset color-panel
 * @attrset glass-floating
 *
 * @fires {CustomEvent<null>} open - Fires when the dialog opens.
 * @fires {CustomEvent<null>} close - Fires when the dialog closes.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the glass rendering tier, effective quality, or lens scale changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and the lens scale. The `renderingTier` property describes the tiers. The migration guide lists the reasons.
 *
 * @csspart backdrop - The dimming backdrop.
 * @csspart dialog - The dialog surface.
 *
 * @cssprop [--droplet-dialog-width=min(460px, 100%)] - Dialog width.
 * @cssprop [--droplet-dialog-radius=24px] - Corner radius.
 * @cssprop [--droplet-dialog-padding=26px] - Inner padding.
 */
export class DropletDialog extends DropletModal {

  static define (options?: DefineOptions): DefineResult {
    return defineDialog(options);
  }

  dialog!: HTMLElement;
  wrap!: HTMLElement;

  protected get surface (): HTMLElement {
    return this.dialog;
  }

  protected get titleAttribute (): string {
    return 'data-dialog-title';
  }

  protected build (): void {
    this.buildShadow(dialogStyles, `
      <div class="backdrop" part="backdrop"></div>

      <div class="wrap">
        <div class="dialog" part="dialog" role="dialog" aria-modal="true" tabindex="-1">
          <button class="close" aria-label="Close">✕</button>
          <slot></slot>
        </div>
      </div>
    `, true);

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
  }

  protected enter (): void {
    if (prefersReducedMotion(this.ownerDocument) || !this.dialog.animate) {
      return;
    }

    this.dialog.animate(
      [
        { opacity: 0, transform: 'translateY(12px) scale(0.97)' },
        { opacity: 1, offset: 0.55 },
        { transform: `translateY(0) scale(${1 + 0.004 * this.entranceGain})`, offset: 0.78 },
        { transform: 'translateY(0) scale(1)' },
      ],
      { duration: 500, easing: 'cubic-bezier(.16,.82,.28,1)' },
    );
  }

  protected exit (done: () => void): void {
    springOut(this.dialog, done);
  }

  /** Opens the dialog, matching the native `showModal()` API. */
  showModal (): void {
    this.open = true;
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
