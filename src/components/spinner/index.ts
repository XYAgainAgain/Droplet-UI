import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';

import { uniqueId }     from '../../utilities/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import spinnerStyles    from './spinner.css?inline';
import variantStyles    from '../../styles/variants.css?inline';

/**
 * A loading spinner: gooey traveling dots (default) or a morphing blob.
 *
 * @element droplet-spinner
 *
 * @attr {"dots"|"blob"} [type=dots] - Sets the spinner flavor.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the spinner size and scale.
 * @attr {string} [label=Loading] - Accessible loading label for the `role="status"` element.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Sets the fill hue through the theme tokens. Defaults to the theme accent.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attr {"none"} idle - Controls resting motion. `none` stops the resting ripple of a `type="blob"` spinner under the `liquid`, `plasma`, and `gas` feels. The `dots` type has no resting motion. If you omit the attribute, the feel decides. The `plasma` ripple sometimes produces a flare. The flare bulges and launches a small rim wave. The `gas` billow drifts and turns without spinning. Reduced motion, `quality="low"`, and `intensity="0"` also stop the ripple. It stops when the control is outside the viewport or the tab is hidden. At most 12 controls on a page ripple at once.
 *
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. The event bubbles, crosses shadow roots, and listeners cannot cancel it. It fires at most once per frame, after paints finish. The glass guard can lower the quality and lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart droplet - The canvas for `type="blob"`, from the `DropletElement` base.
 *
 * @cssprop [--droplet-fill] - Dot or blob color.
 */
export class DropletSpinner extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineSpinner(options);
  }

  static override usesResolver = true;

  static override textOnFill = false;

  static override delegatesFocus = false;

  timeAccumulator = 0;
  idx = 0;
  angle = 0;
  instanceId = uniqueId('droplet-spinner-goo');

  static get observedAttributes (): string[] {
    return ['type', 'variant', 'size', 'label', ...DropletElement.AXIS_ATTRIBUTES];
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (!this.built) {
      return;
    }

    switch (name) {
      case 'type':
        // The host's CSS size flip reshapes the body through the ResizeObserver
        this.shadowRoot!.querySelector('.droplet-content')!.innerHTML = this.content();
        this.clearCanvas();
        break;

      case 'size':
        this.applyShape();
        break;

      case 'label':
        this.setAttribute('aria-label', this.getAttribute('label') || 'Loading');
        break;
    }

    this.requestFrame();
  }

  get type (): string {
    return this.getAttribute('type') || 'dots';
  }

  override styles (): string {
    return variantStyles + spinnerStyles;
  }

  override content (): string {
    if (this.type === 'dots') {
      return `
        <svg class="dots" viewBox="0 0 42 18" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <defs>
            <filter id="${this.instanceId}">
              <feGaussianBlur in="SourceGraphic" stdDeviation="2.6" result="b" />
              <feColorMatrix in="b" mode="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -12" />
            </filter>
          </defs>
          <g filter="url(#${this.instanceId})">
            <circle cx="9" cy="9" r="4.2" />
            <circle cx="21" cy="9" r="4.2" />
            <circle cx="33" cy="9" r="4.2" />
            <circle class="rover" cx="9" cy="9" r="5.4" />
          </g>
        </svg>`;
    }

    return '';
  }

  override shape (width: number, height: number): Shape {
    if (this.type === 'dots') {
      return { width, height, radius: height / 2 };
    }

    const size = Math.min(width, height);

    return { width: size, height: size, radius: size / 2 };
  }

  override onBuilt (): void {
    this.setAttribute('role', 'status');

    if (!this.hasAttribute('aria-label')) {
      this.setAttribute('aria-label', this.getAttribute('label') || 'Loading');
    }
  }

  // Dots render as SVG and never step this.body
  override waveTargets (): ReturnType<DropletElement['waveTargets']> {
    return this.type === 'dots' ? [] : super.waveTargets();
  }

  override frame (dt: number): boolean {
    if (this.type === 'dots') {
      return false;
    }

    const body = this.body;

    if (!body) {
      return false;
    }

    if (this.reducedMotion) {
      this.clearCanvas();
      this.paintBody(body, { fill: this.fill() });
      return false;
    }

    this.timeAccumulator += dt;

    if (this.timeAccumulator > 0.13) {
      this.timeAccumulator = 0;

      const n = body.membrane.length;

      this.idx = (this.idx + Math.round(n * 0.37)) % n;

      body.addMembraneImpulse(
        this.idx,
        body.config.insideLocalBulgeImpulse * 0.24,
        body.config.rippleWidth * 2.4,
      );
    }

    body.update(dt);

    this.angle += dt * 1.5;

    const breathe = 1 + Math.sin(this.angle * 1.7) * 0.05;
    const cx      = this.cssW / 2;
    const cy      = this.cssH / 2;
    const ctx     = this.ctx;

    this.clearCanvas();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.angle);
    ctx.scale(breathe, 2 - breathe);
    ctx.translate(-cx, -cy);
    this.paintBody(body, { fill: this.fill() });
    ctx.restore();

    return true;
  }

}

export function defineSpinner (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.spinner, DropletSpinner]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-spinner': DropletSpinner;
  }
}
