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
 * @attr {boolean} squish - Makes the card pressable. It then acts as a button.
 * @attr {"small"|"medium"|"large"} size - Padding and radius scale.
 * @attr {string} color - Any CSS color for the surface fill. Text on it turns white or near-black, whichever reads better.
 * @attrset physics
 * @attrset idle
 *
 * @fires click - When the keyboard activates a squish card: Enter on keydown, Space on keyup.
 * @fires droplet-renderingchange - When the rendering tier, the effective quality, or the lens scale of the glass changes. The `renderingTier` property describes the values.
 *
 * @csspart card - The padded content surface.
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
