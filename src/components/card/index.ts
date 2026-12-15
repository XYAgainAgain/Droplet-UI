import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';
import type { Border }  from '../../element/index.js';

import { emit }          from '../../utilities/index.js';

import { PALETTE }       from '../../theme/index.js';
import { defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import cardStyles        from './card.css?inline';

// resolveColor turns an unsupported relative color into the label color
let relativeColor: boolean | undefined;

const RELATIVE_COLOR = (): boolean => (relativeColor ??= typeof CSS !== 'undefined' && CSS.supports('color', 'oklch(from red l c h)'));

/**
 * A soft-body surface container. With `squish` it presses in like a cushion and acts as a button.
 *
 * @element droplet-card
 *
 * @slot - The card's content.
 *
 * @attr {boolean} squish - Makes the card pressable so it acts as a button. It sets `tabindex="0"` and `role="button"`. Pointer presses dent the surface. `Enter` and `Space` activate the card with a composed `click` event.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the padding, radius, and type scale.
 * @attr {string} color - Fills the card surface with any CSS color the browser understands, such as `#beef69`, `oklch()`, or a named color. Text on the surface turns white or near-black, whichever has stronger contrast. The element ignores an invalid color and logs one console warning.
 * @attrset physics
 * @attrset idle
 *
 * @fires {MouseEvent | CustomEvent<null>} click - Fires in `squish` mode on a pointer tap or keyboard activation. A tap fires the native `MouseEvent`, and a key fires a `CustomEvent`. `Enter` activates on `keydown`, and `Space` activates on `keyup`.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and lens scale. The `renderingTier` property describes the tiers and values. The migration guide lists the reasons.
 *
 * @csspart card - The padded content surface.
 * @csspart droplet - The canvas from the `DropletElement` base.
 *
 * @cssprop [--droplet-fill] - Surface fill.
 * @cssprop [--droplet-radius=22px] - Corner radius of the painted surface.
 */
export class DropletCard extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineCard(options);
  }

  static override usesResolver = true;

  card!: HTMLElement;
  squishWired = false;

  static get observedAttributes (): string[] {
    return ['squish', ...DropletElement.AXIS_ATTRIBUTES];
  }

  override styles (): string {
    return cardStyles;
  }

  override content (): string {
    const squish = this.hasAttribute('squish');
    const attrs  = squish ? `tabindex="0" role="button"` : '';

    return `<div class="card" part="card" ${attrs}><slot></slot></div>`;
  }

  override shape (width: number, height: number): Shape {
    const radius = parseFloat(readToken(getComputedStyle(this), 'radius')) || 22;

    return { width, height, radius: Math.min(radius, Math.min(width, height) / 2) };
  }

  override get borderIsOutline (): boolean {
    return true;
  }

  override surfaceBorder (): Border {
    // The theme border reads as a stray outline around a color= fill
    const picked = this.hasAttribute('data-droplet-pick') && RELATIVE_COLOR();

    return {
      color: this.resolveColor(picked
        ? 'oklch(from var(--droplet-pick) max(0, calc(l - 0.12)) c h)'
        : `var(--jelly-color-border-default, var(--droplet-color-border-default, ${PALETTE['border-default']}))`),
      width: 1,
    };
  }

  override onBuilt (): void {
    this.card = this.shadowRoot!.querySelector('.card')!;

    if (!this.reducedMotion) {
      requestAnimationFrame(() => this.centerPop(0.7));
    }

    this.syncSquish();
  }

  // A passive card is no Tab stop, whatever the host tabindex says
  override syncHostFocusTarget (): void {
    if (this.hasAttribute('squish')) {
      super.syncHostFocusTarget();
    }
  }

  syncSquish (): void {
    if (!this.card) {
      return;
    }

    const squish = this.hasAttribute('squish');

    if (squish) {
      this.card.setAttribute('tabindex', '0');
      this.card.setAttribute('role', 'button');
    } else {
      this.card.removeAttribute('tabindex');
      this.card.removeAttribute('role');
      this.keyboardActive = false;
      this.cancelPress();
      this.releaseBody(false);
    }

    if (!squish || this.squishWired) {
      if (squish && !isLegacy(this)) {
        this.syncHostFocusTarget();
      }
      return;
    }

    this.squishWired = true;

    this.useHostFocusTarget(this.card);
    this.trackFocus(this.card);
    this.preventReleaseOutsideActivation(this.card);
    this.wirePress(this.card, { mode: 'button', keysHold: false, disabled: () => !this.hasAttribute('squish'), activate: () => emit(this, 'click') });
  }

  // A held key lets go silently; only a held pointer releases the body here
  override disconnectedCallback (): void {
    this.keyboardActive = false;
    this.cancelPress();
    super.disconnectedCallback();
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (name === 'squish') {
      this.syncSquish();
    }
  }

  /** Focuses the card surface in `squish` mode. */
  override focus (options?: FocusOptions): void {
    this.card?.focus(options);
  }

}

export function defineCard (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.card, DropletCard]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-card': DropletCard;
  }
}
