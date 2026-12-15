import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';

import { dropletIcon }     from '../../icons/index.js';
import type { IconName } from '../../icons/index.js';

import { emit }          from '../../utilities/index.js';

import { PALETTE }       from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import alertStyles       from './alert.css?inline';

const TONE_ICONS: Record<string, IconName> = {
  info:    'info',
  success: 'checkmark-circle',
  warning: 'warning',
  danger:  'error-circle',
};

/**
 * A callout banner with four tones and an optional dismiss button.
 *
 * @element droplet-alert
 *
 * @slot - The alert message and body. A `<strong>` first line reads as a title.
 *
 * @attr {"info"|"success"|"warning"|"danger"} [tone=info] - Sets the alert tone, icon, and color. Each tone maps to a theme token: `info` uses azure, `success` uses mint, `warning` uses amber, and `danger` uses rose.
 * @attr {boolean} dismissible - Shows a dismiss button with a ✕ icon. Activating it fires `dismiss` and removes the alert.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the banner size and density scale.
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<null>} dismiss - Fires when the user or `dismiss()` closes the alert. The event bubbles and crosses shadow roots.
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. The event bubbles, crosses shadow roots, and listeners cannot cancel it. It fires at most once per frame, after paints finish. The glass guard can lower the quality and lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart box - The banner surface and layout box with `role="alert"`.
 * @csspart close - The dismiss button.
 * @csspart droplet - The canvas from the `DropletElement` base.
 *
 * @cssprop [--tone] - The tone color for the fill wash and the edge.
 */
export class DropletAlert extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineAlert(options);
  }

  static override usesResolver = true;

  shakeT = 0;
  shaking = 0;
  shakeDir = -1;

  static get observedAttributes (): string[] {
    return ['tone', 'size', 'dismissible', ...DropletElement.AXIS_ATTRIBUTES];
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (!this.built) {
      return;
    }

    switch (name) {
      case 'tone':
        this.shadowRoot!.querySelector('.droplet-content')!.innerHTML = this.content();
        this.wireClose();
        this.requestFrame();
        break;

      case 'size':
        this.applyShape();
        break;

      case 'dismissible':
        this.wireClose();
        break;
    }
  }

  override styles (): string {
    return alertStyles;
  }

  override content (): string {
    const tone = this.getAttribute('tone') ?? '';
    const icon = Object.hasOwn(TONE_ICONS, tone) ? TONE_ICONS[tone]! : 'info';

    return `
      <div class="box" part="box" role="alert">
        <span class="icon" aria-hidden="true">${dropletIcon(icon)}</span>
        <div class="body"><slot></slot></div>
        <button class="close" part="close" aria-label="Dismiss">${dropletIcon('dismiss', { size: 14 })}</button>
      </div>`;
  }

  override shape (width: number, height: number): Shape {
    const radius = parseFloat(readToken(getComputedStyle(this), 'alert-radius')) || 16;

    return { width, height, radius: Math.min(radius, height / 2) };
  }

  override fill (): string {
    return this.resolveColor(`var(--jelly-fill, var(--droplet-fill, var(--jelly-color-background-surface, var(--droplet-color-background-surface, ${PALETTE['background-surface']}))))`);
  }

  override onBuilt (): void {
    this.wireClose();

    if (!this.reducedMotion) {
      requestAnimationFrame(() => this.centerPop(0.7));
    }
  }

  wireClose (): void {
    const close = this.shadowRoot!.querySelector('.close') as (HTMLElement & { wired?: boolean }) | null;

    if (!close) {
      return;
    }

    if (this.hasAttribute('dismissible')) {
      this.useHostFocusTarget(close);
    }

    if (close.wired) {
      return;
    }

    close.wired = true;
    close.addEventListener('click', () => this.dismiss());
  }

  /** Runs a quick left-right shake on the alert. */
  shake (): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    this.shaking = 0.5; // s
    this.shakeT  = 0;

    this.requestFrame();
  }

  /** Fires `dismiss`, fades the alert, and removes the element. */
  dismiss (): void {
    emit(this, 'dismiss');

    this.style.transition = 'opacity .18s ease, transform .18s ease';
    this.style.opacity    = '0';
    this.style.transform  = 'scale(0.96)';

    setTimeout(() => this.remove(), 180);
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    if (this.shaking > 0) {
      this.shaking -= dt;
      this.shakeT  += dt;

      if (this.shakeT >= 0.08) {
        this.shakeT   = 0;
        this.shakeDir = -this.shakeDir;

        body.stretchAlong(this.shakeDir, 0, 0.8);
      }
    }

    body.update(dt);
    this.clearCanvas();
    this.paintBody(body, {
      fill:   this.fill(),
      border: { color: this.resolveColor(`var(--jelly-alert-border, var(--droplet-alert-border, var(--jelly-color-border-default, var(--droplet-color-border-default, ${PALETTE['border-default']}))))`), width: 1 },
    });

    return this.shaking > 0 || !body.isResting();
  }

}

export function defineAlert (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.alert, DropletAlert]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-alert': DropletAlert;
  }
}
