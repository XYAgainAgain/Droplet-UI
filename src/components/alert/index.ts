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
 * @slot - The alert message.
 *
 * @attr {"info"|"success"|"warning"|"danger"} tone - The alert tone, which sets its color.
 * @attr {boolean} dismissible - Shows a dismiss button.
 * @attr {"small"|"medium"|"large"} size - Banner size.
 * @attr {string} feel - The registered feel preset that drives the physics. Inherits from a `data-droplet-feel` scope. On the feel knobs, 0.5 is neutral and an unset knob keeps the preset's value.
 * @attr {"low"|"medium"|"high"} quality - Caps the cost of the physics. Also accepts `med`, `lo`, and `hi`. Inherits from a `data-droplet-quality` scope.
 * @attr {string} material - The registered material preset: "matte" (default) or "gloss" (Experimental). Inherits from a `data-droplet-material` scope.
 * @attr {number} gloss - Sheen sharpness for a lit material, 0–1 (Experimental). Default: the material's sharpness.
 * @attr {number} softness - Feel knob, 0–1: how far the surface moves under a press. 0 is almost rigid, and 1 moves twice as far.
 * @attr {number} bounce - Feel knob, 0–1: how long the surface wobbles before it settles. 0 does not wobble, 0.5 rings about twice, and 1 rings several times.
 * @attr {number} viscosity - Feel knob, 0–1: how thick and slow the motion is. 0 is thin and quick, and 1 is thick and slow. A held press keeps its depth.
 * @attr {number} spread - Feel knob, 0–1: how wide a press reaches and how far a rim wave travels. At 0 the press is narrow and its wave stops within one lap. 1 travels the farthest.
 * @attr {number} depth - Feel knob, 0–1: how far a press pushes the surface back and tips it toward the pointer. 0 barely moves it, and 1 moves it twice as far.
 * @attr {number} intensity - Feel knob, 0–1: the strength of every push the surface takes. 0 is barely perceptible, and 1 is about twice as strong.
 * @attr {"none"} idle - "none" stops the resting ripple of the liquid, plasma, and gas feels. When unset, the feel decides.
 *
 * @fires dismiss - When the alert is dismissed.
 *
 * @csspart box - The banner surface.
 * @csspart close - The dismiss button.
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

  shake (): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    this.shaking = 0.5; // s
    this.shakeT  = 0;

    this.requestFrame();
  }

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
