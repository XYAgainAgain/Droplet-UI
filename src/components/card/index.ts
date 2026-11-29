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

// resolveColor on an unsupported relative color inherits the label color, so surfaceBorder checks support first
let relativeColor: boolean | undefined;

const RELATIVE_COLOR = (): boolean => (relativeColor ??= typeof CSS !== 'undefined' && CSS.supports('color', 'oklch(from red l c h)'));

const INTERACTIVE = 'a[href], button, input, select, textarea, summary, label, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';

/**
 * A soft-body surface container. With `squish` it presses in like a
 * cushion and behaves as a button.
 *
 * @element droplet-card
 *
 * @slot - The card's content.
 *
 * @attr {boolean} squish - Make the card pressable (acts as a button).
 * @attr {"small"|"medium"|"large"} size - Padding/radius scale.
 * @attr {string} color - Any CSS color for the surface fill; text on it turns white or near-black, whichever reads better.
 * @attr {string} feel - Registered feel preset driving the physics; inherits from a `data-droplet-feel` scope.
 * @attr {"low"|"medium"|"high"} quality - Caps physics cost (med/lo/hi aliases accepted); inherits from a `data-droplet-quality` scope.
 * @attr {string} material - Registered material preset: "matte" (the default) or "gloss" (Experimental); inherits from a `data-droplet-material` scope.
 * @attr {number} gloss - Sheen sharpness 0–1 for a lit material (Experimental); defaults to the material's sharpness.
 * @attr {number} softness - Feel knob 0–1: how far the surface gives under a press; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} bounce - Feel knob 0–1: how long it keeps wobbling before it settles; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} viscosity - Feel knob 0–1: how thick and slow it moves; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} spread - Feel knob 0–1: how far a dent travels around the edge; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} depth - Feel knob 0–1: how far it presses in and tilts; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} intensity - Feel knob 0–1: master gain on every push the surface takes; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {"none"} idle - "none" stills the feel's resting ripple (liquid, plasma, and gas ripple at rest); unset leaves the feel in charge.
 *
 * @fires click - When a squish card is activated by keyboard: Enter on keydown, Space on keyup.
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
  pressing = false;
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
      this.pressing = false;
      this.enterHeld = false;
      this.spaceArmed = false;
      this.releaseBody();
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

    this.card.addEventListener('pointerdown', (event) => {
      if (!this.hasAttribute('squish')) {
        return;
      }

      // Capture retargets the click, so a press on a slotted control leaves it uncaptured
      const path  = event.composedPath();
      const inner = path.slice(0, path.indexOf(this.card)).some((node) => node instanceof Element && node.matches(INTERACTIVE));

      if (!inner) {
        try {
          this.card.setPointerCapture(event.pointerId);
        } catch {
          // Pointer already gone
        }
      }

      this.pressing = true;
      this.pressAt(event.clientX, event.clientY, 1);
      triggerHaptic();
    });

    this.card.addEventListener('pointermove', (event) => {
      if (this.pressing) {
        this.moveAt(event.clientX, event.clientY);
      }
    });

    const endPress = (): void => {
      if (this.pressing) {
        this.pressing = false;
        this.releaseBody();
      }
    };

    this.card.addEventListener('pointerup', endPress);
    this.card.addEventListener('pointercancel', endPress);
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

    // Focus loss cancels a held key press, as on a native button
    this.card.addEventListener('blur', () => {
      if (this.enterHeld || this.spaceArmed) {
        this.enterHeld = false;
        this.spaceArmed = false;
        this.settleKeyPress();
      }
    });
  }

  settleKeyPress (): void {
    if (!this.enterHeld && !this.spaceArmed && !this.pressing) {
      this.releaseBody();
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
