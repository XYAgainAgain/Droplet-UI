import { DropletElement }     from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { Checkable }          from '../../element/checkable.js';
import { ScalePop }           from '../../element/checkable.js';
import type { Shape }       from '../../element/index.js';

import { canonicalizeSize } from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { triggerHaptic }    from '../../utilities/index.js';

import { PALETTE }          from '../../theme/index.js';
import { variantColors }    from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import checkboxStyles       from './checkbox.css?inline';

/**
 * A squishy, form-associated checkbox backed by a real native checkbox.
 *
 * @element droplet-checkbox
 *
 * @slot - The visible label text beside the box. It joins the click target and the accessible name.
 *
 * @attr {boolean} [checked=false] - Whether the checkbox is checked. This attribute reflects the property, and user toggles update it.
 * @attr {boolean} [indeterminate=false] - Shows the mixed state with a dash mark. The native input reports `aria-checked="mixed"`. A user toggle clears it automatically.
 * @attr {boolean} [disabled=false] - Disables the control. It dims the box, removes it from the tab order, and ignores pointer input.
 * @attr {string} label - Explicit accessible name for the inner input's `aria-label`. It overrides the slotted text for assistive technology.
 * @attr {string} [value=on] - The form value the control submits while checked. The control submits nothing while unchecked. Default: `"on"`.
 * @attr {string} name - Field name for form submission with the control's value. The control uses native form association through `ElementInternals`.
 * @attr {boolean} [required=false] - Marks the checkbox invalid (`validity.valueMissing`) while unchecked, so a form does not submit until the box is checked. A form reset returns the box to its markup state. An ancestor `<fieldset disabled>` disables the box, and a `<label for>` naming it toggles it.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale (box 28/32/38 px). The control accepts the `sm`, `md`, and `lg` aliases and canonicalizes them in place.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Checked fill hue from theme tokens. When unset, the control uses the theme accent.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attr {"none"} idle - Has no effect because this control never steps its main surface at rest. It has no resting ripple, flare, or drift under any feel, and `"none"` changes nothing. The control accepts it so shared markup and scopes stay valid.
 *
 * @fires {CustomEvent<null>} change - Fires after every user toggle. It bubbles and crosses shadow roots. Programmatic changes do not fire it.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame, after the paints. The glass guard can lower the quality and the lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart wrap - The `<label>` row that wraps the box and label text.
 * @csspart input - The visually-hidden native checkbox input.
 * @csspart droplet - The canvas from `DropletElement` that paints the soft-body square.
 *
 * @cssprop [--droplet-checkbox-size=32px] - Box size.
 * @cssprop [--droplet-on] - Checked fill color.
 * @cssprop [--droplet-checkbox-mark] - Check-mark color.
 * @prop {boolean} checked - Gets or sets the checked state. It reflects the `checked` attribute.
 */
export class DropletCheckbox extends ScalePop(Checkable(DropletElement)) {

  static define (options?: DefineOptions): DefineResult {
    return defineCheckbox(options);
  }

  static override usesResolver = true;

  static override textOnFill = false;

  static formAssociated = true;

  override internals: ElementInternals;

  input!: HTMLInputElement;

  pressPointer: AbortController | null = null;
  pressKey: string | null = null;
  private pressKick = 0;

  static get observedAttributes (): string[] {
    return ['checked', 'disabled', 'indeterminate', 'label', 'size', 'value', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  override styles (): string {
    return checkboxStyles + variantColors({ color: '--droplet-on', on: '--droplet-checkbox-mark' });
  }

  override content (): string {
    return `
      <label class="wrap" part="wrap">
        <input type="checkbox" part="input" />
        <span class="box" data-droplet-box aria-hidden="true">
          <svg class="mark check" viewBox="0 0 32 32"><path d="M7 17l6 6 12-14" /></svg>
          <svg class="mark dash" viewBox="0 0 32 32"><path d="M9 16h14" /></svg>
        </span>
        <span class="label"><slot></slot></span>
      </label>`;
  }

  // The box only, not the label
  override shape (width: number, height: number): Shape {
    const size = Math.min(width, height);

    return { width: size, height: size, radius: size * 0.32 };
  }

  override get accentFill (): boolean {
    return this.checked || this.indeterminate;
  }

  override fill (): string {
    return this.checked || this.indeterminate
      ? this.resolveColor(`var(--jelly-on, var(--droplet-on, ${PALETTE['background-accent']}))`)
      : this.resolveColor(`var(--jelly-fill, var(--droplet-fill, ${PALETTE['background-neutral']}))`);
  }

  override onBuilt (): void {
    this.input = this.shadowRoot!.querySelector('input')!;

    this.sync('checked');
    this.sync('indeterminate');
    this.sync('disabled');
    this.sync('label');

    this.useHostFocusTarget(this.input);
    this.trackFocus(this.input);

    const wrap = this.input.closest('label')!;
    wrap.addEventListener('pointerdown', (event) => {
      const view = this.ownerDocument.defaultView;

      if (!view || this.isDisabled || this.reducedMotion || !this.resolution().motion.pressCues || event.button !== 0 || this.pressPointer
          || this.pressStartsOnControl(event, wrap) && event.target !== this.input) return;

      const press = new AbortController();
      this.pressPointer = press;
      if (!this.pressKey) this.pressKick = -0.45 * this.motionGain;
      this.requestFrame();

      const end = (endEvent: PointerEvent): void => {
        if (endEvent.pointerId !== event.pointerId) return;
        press.abort();
        this.pressPointer = null;
        if (!this.pressKey) {
          if (endEvent.type === 'pointerup') this.applyPressKick();
          else this.pressKick = 0;
        }
        this.requestFrame();
      };

      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        view.addEventListener(type, end, { capture: true, signal: press.signal });
      }
    });

    this.input.addEventListener('keydown', (event) => {
      if (this.isDisabled || this.reducedMotion || !this.resolution().motion.pressCues || event.repeat || this.pressKey
          || event.key !== ' ') return;
      this.pressKey = event.key;
      if (!this.pressPointer) this.pressKick = -0.45 * this.motionGain;
      this.requestFrame();
    });

    this.input.addEventListener('keyup', (event) => {
      if (event.key === this.pressKey) this.releaseKey();
    });
    this.input.addEventListener('blur', () => this.releaseKey(false));

    this.input.addEventListener('change', () => {
      this.indeterminate = false;

      this.toggleAttribute('checked', this.input.checked);
      this.syncFormValue();

      this.pop(this.input.checked ? 4 : -3);
      triggerHaptic();

      emit(this, 'change');
    });
  }

  releaseKey (hold = true): void {
    if (!this.pressKey) return;
    this.pressKey = null;
    if (!this.pressPointer) {
      if (hold) this.applyPressKick();
      else this.pressKick = 0;
    }
    this.requestFrame();
  }

  clearPressCue (): void {
    this.pressPointer?.abort();
    this.pressPointer = null;
    this.pressKick = 0;
    this.releaseKey();
    this.requestFrame();
  }

  override disconnectedCallback (): void {
    this.clearPressCue();
    this.scale = 1;
    this.scaleVelocity = 0;
    super.disconnectedCallback();
  }

  private applyPressKick (): void {
    this.scaleVelocity += this.pressKick;
    this.pressKick = 0;
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    const target = (this.pressPointer || this.pressKey) && !this.reducedMotion && this.resolution().motion.pressCues ? 0.96 : 1;

    this.applyPressKick();

    return this.stepScale(body, target, dt);
  }

  syncFormValue (): void {
    this.internals.setFormValue(this.input.checked ? this.value : null, this.input.checked ? 'on' : 'off');
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (this.input) {
      this.sync(name);
    }
  }

  sync (name: string): void {
    switch (name) {
      case 'checked':
        this.input.checked = this.checked;
        this.syncFormValue();
        this.updateValidity();
        this.requestFrame();
        break;

      case 'indeterminate':
        // The native input reports aria-checked="mixed" while indeterminate
        this.input.indeterminate = this.indeterminate;
        this.requestFrame();
        break;

      case 'value':
        this.syncFormValue();
        break;

      case 'disabled':
        this.syncDisabled();
        this.updateValidity();
        break;

      case 'size':
        canonicalizeSize(this);
        break;

      case 'label': {
        const label = this.getAttribute('label');

        if (label) {
          this.input.setAttribute('aria-label', label);
        } else {
          this.input.removeAttribute('aria-label');
        }
        break;
      }
    }
  }

  /** Gets or sets the mixed state. It reflects the `indeterminate` attribute. */
  get indeterminate (): boolean {
    return this.hasAttribute('indeterminate');
  }

  set indeterminate (value: boolean) {
    this.toggleAttribute('indeterminate', Boolean(value));
  }

  override formAnchor (): HTMLElement | null {
    return this.input ?? null;
  }

  override formActivate (): void {
    this.input?.click();
  }

  override stopPress (): void {
    this.clearPressCue();
  }

}

export function defineCheckbox (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.checkbox, DropletCheckbox]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-checkbox': DropletCheckbox;
  }
}
