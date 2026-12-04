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
 * @slot - The dialog's content.
 *
 * @attr {boolean} open - Whether the dialog is shown.
 * @attr {string} label - Accessible name. When unset, the control uses the first heading.
 * @attr {number} intensity - How far the opening animation overshoots, 0–1. Below 0.5 the overshoot fades, to almost none at 0. The opening itself always plays.
 * @attrset color
 * @attrset glass
 *
 * @fires open - When the dialog opens.
 * @fires close - When the dialog closes.
 * @fires droplet-renderingchange - When the rendering tier, the effective quality, or the lens scale of the glass changes. The `renderingTier` property describes the values.
 *
 * @csspart backdrop - The dimmed backdrop.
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
