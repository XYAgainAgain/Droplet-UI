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
 * @slot - The badge content, such as a count or short text.
 *
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Sets the fill and label color pair from the theme tokens. Explicit variants use their paired on-color. Defaults to the theme accent.
 * @attrset color
 * @attrset intent
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the pill scale: `small` is 20px tall, `medium` is 24px tall, and `large` is 30px tall.
 * @attr {boolean} outline - Renders a hollow pill with a transparent fill, a rim in the variant color, and a neutral text label. Useful for unselected options beside a filled option.
 * @attr {boolean} instant - Skips the fill crossfade and applies a new variant immediately. Useful for badges whose selection changes rapidly, such as on scroll.
 * @attr {boolean} live - Adds `role="status"` and `aria-live="polite"` so assistive technology announces content and count changes.
 * @attr {boolean} squish - Makes the badge spring on a pointer press like `droplet-button`, and on `Enter` or `Space` while focused with `tabindex`. `Space` never scrolls the page, and a held key does not retrigger. It adds no role and fires no click, because a badge is not a button. A press on a slotted link or button still reaches that element. Also available as the `squish` property.
 * @attr {"pill"|"square"} [shape=pill] - Sets the membrane silhouette. `square` uses a rounded-rectangle radius of about 0.32 × height, matching `droplet-icon-button`'s default square. Any other value or an omitted attribute keeps the full pill. The element observes this attribute live and reshapes the membrane in place.
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. The event bubbles, crosses shadow roots, and listeners cannot cancel it. It fires at most once per frame, after paints finish. The glass guard can lower the quality and lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart badge - The inner pill content span.
 * @csspart droplet - The canvas from the `DropletElement` base.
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

  /** Reflects the `squish` attribute. */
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
