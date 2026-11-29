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
 * @attr {"dots"|"blob"} type - Spinner flavor.
 * @attr {"small"|"medium"|"large"} size - Spinner size.
 * @attr {string} label - Accessible loading label. Default: "Loading".
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Fill hue.
 * @attr {string} color - Any CSS color for the fill or accent. Overrides `intent` and `variant`. Text or a mark on it turns white or near-black, whichever reads better.
 * @attr {"accent"|"neutral"|"info"|"success"|"warning"|"danger"|"highlight"} intent - Semantic color role, not an ARIA role. Overrides `variant`.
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
 * @attr {"none"} idle - "none" stops the resting ripple of a `type="blob"` spinner under the liquid, plasma, and gas feels. The dots have no resting motion.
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
