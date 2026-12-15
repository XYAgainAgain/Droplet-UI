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
 * @attr {"line"|"rect"|"square"|"circle"} [shape=line] - Sets the placeholder silhouette and preset size. Any inline `width` or `height` takes priority.
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. The event bubbles, crosses shadow roots, and listeners cannot cancel it. It fires at most once per frame, after paints finish. The glass guard can lower the quality and lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart droplet - The canvas from the `DropletElement` base.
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
