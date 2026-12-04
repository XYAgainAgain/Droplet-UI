import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';
import type { Border }  from '../../element/index.js';
import { defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import badgeStyles      from './badge.css?inline';
import variantStyles    from '../../styles/variants.css?inline';

/**
 * A small status pill, tag, or count badge.
 *
 * @element droplet-badge
 *
 * @slot - The badge content (text or a count).
 *
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Fill hue.
 * @attrset color
 * @attrset intent
 * @attr {"small"|"medium"|"large"} size - Badge scale.
 * @attr {boolean} outline - Renders a hollow pill with a colored rim.
 * @attr {boolean} instant - Skips the fill crossfade when the variant changes.
 * @attr {boolean} live - Announces content changes to assistive technology.
 * @attr {boolean} squish - Makes the badge spring on a pointer press, and on Enter or Space while focused. It adds no role and fires no click, because a badge is not a button.
 * @attr {"pill"|"square"} shape - Full pill (default) or rounded-square.
 * @attrset physics
 * @attrset idle
 *
 * @fires droplet-renderingchange - When the rendering tier, the effective quality, or the lens scale of the glass changes. The `renderingTier` property describes the values.
 *
 * @csspart badge - The inner pill.
 *
 * @cssprop [--droplet-badge-radius=999px] - Corner radius of the painted pill.
 */
export class DropletBadge extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineBadge(options);
  }

  static override usesResolver = true;

  static override delegatesFocus = false;

  static override REPLAYED: readonly string[] = [...DropletElement.REPLAYED, 'squish'];

  mutationObserver: MutationObserver | null = null;
  squishWired = false;

  static get observedAttributes (): string[] {
    return ['live', 'shape', 'squish', ...DropletElement.AXIS_ATTRIBUTES];
  }

  get squish (): boolean {
    return this.hasAttribute('squish');
  }

  set squish (value: boolean) {
    this.toggleAttribute('squish', Boolean(value));
  }

  override styles (): string {
    return variantStyles + badgeStyles;
  }

  override content (): string {
    return `<span class="badge" part="badge"><slot></slot></span>`;
  }

  override shape (width: number, height: number): Shape {
    const h      = height - 2;
    const square = this.getAttribute('shape') === 'square';

    // 900px and up (the 999px default) falls through to the shape's height ratio
    const declared = parseFloat(readToken(getComputedStyle(this), 'badge-radius'));
    const radius   = Number.isFinite(declared) && declared < 900 ? Math.min(declared, h / 2) : (square ? h * 0.32 : h / 2);

    return { width: width - 2, height: h, radius };
  }

  // Outline never eases: easing a transparent fill rounds it to opaque black
  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    body.update(dt);
    this.clearCanvas();

    if (this.hasAttribute('outline')) {
      this.paintBody(body, {
        fill:   'transparent',
        ease:   false,
        ring:   this.focusRing(),
        border: this.surfaceBorder(),
      });
    } else {
      this.paintBody(body, {
        ease:   !this.hasAttribute('instant'),
        ring:   this.focusRing(),
        border: this.surfaceBorder(),
      });
    }

    return !body.isResting();
  }

  override surfaceBorder (): Border | null {
    if (!this.hasAttribute('outline')) {
      return null;
    }

    return {
      width: 2,
      color: this.resolveColor('var(--jelly-fill, var(--droplet-fill))'),
    };
  }

  override onBuilt (): void {
    this.sync();

    if (!isLegacy(this)) {
      this.trackFocus(this);
    }

    this.mutationObserver = new MutationObserver(() => this.centerPop(0.7));
    this.mutationObserver.observe(this, { childList: true, characterData: true, subtree: true });

    this.syncSquish();
  }

  syncSquish (): void {
    if (isLegacy(this)) {
      return;
    }

    if (this.hasAttribute('squish')) {
      if (!this.squishWired) {
        this.squishWired = true;
        this.wirePress(this, { native: false, disabled: () => !this.hasAttribute('squish') });
      }

      return;
    }

    this.cancelPress();
  }

  override connectedCallback (): void {
    super.connectedCallback();
    this.mutationObserver?.observe(this, { childList: true, characterData: true, subtree: true });
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (!this.built) {
      return;
    }

    if (name === 'shape') {
      this.reshapeMembrane();
      return;
    }

    if (name === 'squish') {
      this.syncSquish();
      return;
    }

    this.sync();
  }

  sync (): void {
    if (this.hasAttribute('live')) {
      this.setAttribute('role', 'status');
      this.setAttribute('aria-live', 'polite');
    } else {
      this.removeAttribute('role');
      this.removeAttribute('aria-live');
    }
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();
    this.mutationObserver?.disconnect();
  }

}

export function defineBadge (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.badge, DropletBadge]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-badge': DropletBadge;
  }
}
