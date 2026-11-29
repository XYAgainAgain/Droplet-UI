import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';
import type { Border }  from '../../element/index.js';

import { emit }          from '../../utilities/index.js';
import { triggerHaptic } from '../../utilities/index.js';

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
  pointerId: number | null = null;
  squishWired = false;
  enterHeld = false;
  spaceArmed = false;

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

  // Hand-rolled instead of wirePress, which would let Space scroll a role="button" div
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
      this.endPress();
      this.enterHeld = false;
      this.spaceArmed = false;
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

    this.card.addEventListener('pointerdown', (event) => {
      if (!this.hasAttribute('squish') || event.button !== 0 || this.pointerId !== null) {
        return;
      }

      if (!this.pressStartsOnControl(event, this.card)) {
        try {
          this.card.setPointerCapture(event.pointerId);
        } catch {
          // Pointer gone
        }
      }

      this.pointerId = event.pointerId;
      this.armPointerActivation(this.card, event);
      this.pressAt(event.clientX, event.clientY, 1);
      triggerHaptic();
    });

    this.card.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointerId) {
        this.moveAt(event.clientX, event.clientY);
      }
    });

    const endPress = (event: PointerEvent): void => {
      if (event.pointerId === this.pointerId) this.endPress(event);
    };

    this.card.addEventListener('pointerup', endPress);
    this.card.addEventListener('pointercancel', endPress);
    this.card.addEventListener('lostpointercapture', endPress);
    this.card.addEventListener('pointerleave', endPress);

    // Native timing: Enter clicks on keydown, Space on keyup; the target check skips slotted controls
    this.card.addEventListener('keydown', (event) => {
      if (!this.hasAttribute('squish') || event.target !== this.card || (event.key !== 'Enter' && event.key !== ' ')) {
        return;
      }

      event.preventDefault();

      if (event.repeat) {
        return;
      }

      if (event.key === 'Enter') {
        this.enterHeld = true;
        this.centerPulse();
        emit(this, 'click');
      } else if (!this.spaceArmed) {
        this.spaceArmed = true;
        this.centerPulse();
      }
    });

    this.card.addEventListener('keyup', (event) => {
      if (event.key === 'Enter' && this.enterHeld) {
        this.enterHeld = false;
        this.settleKeyPress();
      } else if (event.key === ' ' && this.spaceArmed) {
        this.spaceArmed = false;
        this.settleKeyPress();
        emit(this, 'click');
      }
    });

    this.card.addEventListener('blur', () => {
      if (this.enterHeld || this.spaceArmed) {
        this.enterHeld = false;
        this.spaceArmed = false;
        this.settleKeyPress(false);
      }
    });
  }

  override disconnectedCallback (): void {
    this.endPress();
    this.enterHeld = false;
    this.spaceArmed = false;
    super.disconnectedCallback();
  }

  endPress (event?: PointerEvent): void {
    const id = this.pointerId;

    if (id === null) return;

    this.pointerId = null;
    this.finishPointerActivation(event);
    if (this.card.hasPointerCapture(id)) this.card.releasePointerCapture(id);
    this.releaseBody(event?.type === 'pointerup');
  }

  settleKeyPress (hold = true): void {
    if (!this.enterHeld && !this.spaceArmed && this.pointerId === null) {
      this.releaseBody(hold);
    }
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
