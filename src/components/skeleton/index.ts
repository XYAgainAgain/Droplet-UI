import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import skeletonStyles    from './skeleton.css?inline';

/**
 * A soft loading placeholder that gently breathes.
 *
 * @element droplet-skeleton
 *
 * @attr {"line"|"rect"|"square"|"circle"} shape - Placeholder silhouette preset.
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
 * @cssprop [--droplet-fill] - Placeholder fill color.
 */
export class DropletSkeleton extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineSkeleton(options);
  }

  static override usesResolver = true;

  static override textOnFill = false;

  static override delegatesFocus = false;

  // Randomized so a page of skeletons never pulses in lock-step
  phase = Math.random() * 1.5;
  timeAccumulator = Math.random() * 0.08;
  breath = Math.random() * 1.2;
  sweepSpeed = 0.7 + Math.random() * 0.35;
  breathEvery = 1.0 + Math.random() * 0.7;

  static get observedAttributes (): string[] {
    return ['shape', ...DropletElement.AXIS_ATTRIBUTES];
  }

  override styles (): string {
    return skeletonStyles;
  }

  override content (): string {
    return '';
  }

  override shape (width: number, height: number): Shape {
    const circle = this.getAttribute('shape') === 'circle';

    return {
      width,
      height,
      radius: circle ? Math.min(width, height) / 2 : Math.min(height / 2, 7),
    };
  }

  // Same-size shape swaps never trip the ResizeObserver, so reshape here
  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (this.built) {
      this.reshapeMembrane();
    }
  }

  override onBuilt (): void {
    this.setAttribute('role', 'status');
    this.setAttribute('aria-busy', 'true');

    if (!this.hasAttribute('aria-label')) {
      this.setAttribute('aria-label', 'Loading');
    }
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    if (this.reducedMotion) {
      this.clearCanvas();
      this.paintBody(body, { fill: this.fill() });
      return false;
    }

    const w = body.width;
    const h = body.height;

    this.phase           = (this.phase + dt * this.sweepSpeed) % 1.5;
    this.timeAccumulator += dt;

    if (this.timeAccumulator > 0.08 && this.phase <= 1) {
      this.timeAccumulator = 0;

      const x = -w / 2 + this.phase * w;

      body.pulseAt(x, -h / 2, 0.16);
      body.pulseAt(x, h / 2, 0.1);
    }

    this.breath += dt;

    if (this.breath > this.breathEvery) {
      this.breath      = 0;
      this.breathEvery = 1.0 + Math.random() * 0.7;

      body.centerPop(0.16);
    }

    body.update(dt);
    this.clearCanvas();
    this.paintBody(body, { fill: this.fill(), alpha: 0.82 });

    return true;
  }

}

export function defineSkeleton (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.skeleton, DropletSkeleton]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-skeleton': DropletSkeleton;
  }
}
