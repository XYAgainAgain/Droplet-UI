import { DropletElement }      from '../../element/index.js';
import type { Shape }        from '../../element/index.js';
import { LINK_ATTRIBUTES }    from '../../element/link.js';
import { LinkControl }        from '../../element/link.js';


import { AriaLink }          from '../../utilities/index.js';
import { FORWARDED_ARIA }    from '../../utilities/index.js';
import { forwardAria }       from '../../utilities/index.js';
import { forwardAllAria }    from '../../utilities/index.js';
import { reflectAttribute }  from '../../utilities/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';
import { fillsAccent } from '../../theme/variants.js';

import iconButtonStyles      from './icon-button.css?inline';
import variantStyles         from '../../styles/variants.css?inline';

/**
 * A compact square or round button sized for a single icon.
 *
 * @element droplet-icon-button
 *
 * @slot - The icon, such as an emoji, text glyph, or `<svg>`. The element sizes a slotted `<svg>` with `--droplet-icon-button-icon-size`.
 *
 * @attr {string} label - Accessible name mapped to `aria-label` on the inner native button. Recommended for accessibility unless the host sets `aria-label`, because the slotted icon usually has no text alternative. It overrides `aria-label`. The element observes it live, and removing it removes the inner `aria-label` unless the host sets `aria-label`.
 * @attr {boolean} disabled - Disables the inner native button and removes it from the tab order. It dims the host to 55% opacity and blocks pointer events. A disabled ancestor fieldset does the same.
 * @attr {string} name - Form control name, reflected by the `name` property for code that reads `name` off form controls. The element is form-associated so `:disabled` and disabled fieldsets work, but it never submits a value.
 * @attr {"square"|"circle"} [shape=square] - Membrane silhouette. `circle` rounds the soft body to a full circle. `square` or omitting the attribute keeps a rounded square with the radius that `--droplet-icon-button-radius` sets, matching the vocabulary of `droplet-button` and `droplet-badge`. The element observes it live and reshapes the membrane in place.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size. Sets a 40, 48, or 56 px square with matching corner radius, font size, and slotted `svg` icon size. All sizes exceed the 24 px minimum target size. Accepts the aliases `sm`, `md`, and `lg`.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Fill and label color pair resolved through theme tokens so the same markup adapts to dark mode. Omitting `variant` uses the theme accent and on-accent pair (azure when uncustomized).
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attrset idle
 * @attrset link
 *
 * @prop {boolean} disabled - Reflects `disabled`.
 * @prop {string} name - Reflects `name`.
 *
 * @fires {PointerEvent | MouseEvent} click - Fires when the user activates the button with a pointer tap, `Enter`, or `Space`. While `href` is set, `Space` does not activate it. This native event from the inner button retargets to the host, bubbles, and crosses shadow roots.
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, the effective quality, or the lens scale of the glass changes. It bubbles, crosses shadow roots, and cannot be canceled. It fires at most once per frame, after the paints. The glass guard can lower the quality and the lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart button - The inner native `<button>`, or the `<a>` that replaces it while `href` is set.
 * @csspart droplet - The canvas that paints the soft body, inherited from `DropletElement`.
 *
 * @cssprop [--droplet-icon-button-size=48px] - Button diameter or side length.
 * @cssprop [--droplet-icon-button-radius=16px] - Corner radius for the square shape.
 */
export class DropletIconButton extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineIconButton(options);
  }

  static override usesResolver = true;

  static override REPLAYED: readonly string[] = [...DropletElement.REPLAYED, 'disabled', 'name'];

  // For :disabled and fieldset disabling; it never submits
  static formAssociated = true;

  /** The inner native shadow-DOM `<button>`, available after first connect. While `href` is set, an `<a>` takes its place in the shadow root. */
  button!: HTMLButtonElement;

  link!: LinkControl;

  internals: ElementInternals;

  ariaLink = new AriaLink(this, () => this.forwardHostAria());

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  static get observedAttributes (): string[] {
    return ['disabled', 'label', 'shape', ...LINK_ATTRIBUTES, ...FORWARDED_ARIA, ...DropletElement.AXIS_ATTRIBUTES];
  }

  get disabled (): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled (value: boolean) {
    this.toggleAttribute('disabled', Boolean(value));
  }

  get name (): string {
    return this.getAttribute('name') ?? '';
  }

  set name (value: string) {
    reflectAttribute(this, 'name', value);
  }

  get effectivelyDisabled (): boolean {
    return this.hasAttribute('disabled') || this.matches(':disabled');
  }

  override connectedCallback (): void {
    super.connectedCallback();

    this.ariaLink.connect();
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    this.ariaLink.disconnect();
  }

  override click (): void {
    if (this.effectivelyDisabled) {
      return;
    }

    if (this.link) {
      this.link.control.click();
    } else {
      super.click();
    }
  }

  formDisabledCallback (): void {
    if (this.button) {
      this.sync('disabled');
    }
  }

  override get accentFill (): boolean {
    return fillsAccent(this);
  }

  override styles (): string {
    return variantStyles + iconButtonStyles;
  }

  override content (): string {
    return `<button part="button"><slot></slot></button>`;
  }

  override shape (width: number, height: number): Shape {
    const size   = Math.min(width, height) - 6;
    const circle = this.getAttribute('shape') === 'circle';

    const declared = parseFloat(readToken(getComputedStyle(this), 'icon-button-radius'));
    const radius   = circle ? size / 2 : (Number.isFinite(declared) ? Math.min(declared, size / 2) : size * 0.32);

    return { width: size, height: size, radius };
  }

  override onBuilt (): void {
    this.button = this.shadowRoot!.querySelector('button')!;
    this.link   = new LinkControl(this, this.button);

    this.link.update();
  }

  forwardHostAria (): void {
    if (!this.link) {
      return;
    }

    forwardAllAria(this, this.link.control);
    this.sync('label');
    this.link.syncDisabled();
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (this.link) {
      this.sync(name);
    }
  }

  sync (name: string): void {
    const control = this.link.control;

    if (name.startsWith('aria-') && name !== 'aria-label') {
      forwardAria(this, control, name);
      if (name === 'aria-disabled') this.link.syncDisabled();
      return;
    }

    switch (name) {
      case 'disabled':
        if (this.effectivelyDisabled) this.cancelPress();
        this.link.syncDisabled();
        this.syncHostFocusTarget();
        break;

      case 'href':
      case 'target':
      case 'rel':
      case 'download':
        this.link.update();
        break;

      case 'label':
      case 'aria-label': {
        const label = this.getAttribute('label');

        if (label) {
          reflectAttribute(control, 'aria-label', label);
        } else {
          forwardAria(this, control, 'aria-label');
        }
        break;
      }

      case 'shape':
        this.reshapeMembrane();
        break;
    }
  }

  override syncHostFocusTarget (): void {
    super.syncHostFocusTarget();

    if (this.hostFocusTarget && this.effectivelyDisabled) {
      this.hostFocusTarget.tabIndex = -1;
    }

    this.link?.syncTabStop();
  }

  /** Routes programmatic focus to the inner native button, or to the inner link while `href` is set. The browser also delegates host focus automatically. */
  override focus (options?: FocusOptions): void {
    this.link?.control.focus(options);
  }

}

export function defineIconButton (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.iconButton, DropletIconButton]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-icon-button': DropletIconButton;
  }
}
