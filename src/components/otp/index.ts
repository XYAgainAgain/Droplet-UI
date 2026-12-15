import { emit }                 from '../../utilities/index.js';
import { FORWARDED_ARIA }       from '../../utilities/index.js';
import { canonicalizeSize }     from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import { ensureThemeTokens }    from '../../theme/index.js';
import { syncColorPick }        from '../../theme/pick.js';
import { variantColors }        from '../../theme/index.js';
import { HTMLElementBase }      from '../../element/base.js';
import { FormAria }             from '../../element/form-control.js';
import { FormSurface }          from '../../element/form-control.js';
import type { RestoreState }    from '../../element/form-control.js';
import { defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import otpStyles                from './otp.css?inline';
import { hostRelink } from '../../theme/relink.js';

/**
 * A one-time-code input with one box per digit.
 *
 * @element droplet-otp
 *
 * @attr {number} tabindex - A negative value removes every digit box from the Tab order, while pointer and script focus still work. Removing the attribute restores the default. `jelly-otp` discards this attribute, as Jelly UI did.
 * @attr {number} [length=6] - Number of digit boxes to render. Changing it rebuilds the boxes.
 * @attr {string} label - Accessible name for the digit group. The default is `"One-time code"`.
 * @attr {string} name - Form field name that submits with the joined code through `ElementInternals`.
 * @attr {boolean} [disabled=false] - Disables every digit box. The control observes changes live.
 * @attr {boolean} [required=false] - Makes the control invalid (`validity.valueMissing`) until every box holds a digit, because a partial code is not usable. A form reset clears the boxes. An ancestor `<fieldset disabled>` disables every box.
 * @attr {"small"|"medium"|"large"} [size=medium] - Box size and density scale.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Caret and focus accent hue from theme tokens. Without a variant, the control uses the theme's `--droplet-color-background-accent`.
 * @attrset color
 * @attrset intent
 *
 * @fires {CustomEvent<null>} input - Fires on every digit change.
 * @fires {CustomEvent<null>} change - Fires when the code reaches full length, matching the other form controls.
 * @fires {CustomEvent<{ value: string }>} complete - Fires when every box holds a digit, with the joined code in `detail.value`.
 */
export class DropletOtp extends FormAria(FormSurface(HTMLElementBase)) {

  static define (options?: DefineOptions): DefineResult {
    return defineOtp(options);
  }

  static formAssociated = true;

  override internals: ElementInternals;
  boxes: HTMLInputElement[] = [];

  // Assigned before the boxes exist
  pendingValue: string | null = null;

  static get observedAttributes (): string[] {
    return ['length', 'size', 'variant', 'color', 'disabled', 'label', 'required', 'tabindex', ...FORWARDED_ARIA];
  }

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  override connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
    canonicalizeSize(this);

    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open', delegatesFocus: true });
    }

    this.render();
    syncColorPick(this);

    super.connectedCallback();
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  attributeChangedCallback (name: string): void {
    if (!this.shadowRoot) {
      return;
    }

    if (name === 'required') {
      this.updateValidity();
      return;
    }

    if (name === 'color') {
      syncColorPick(this);
      return;
    }

    if (name.startsWith('aria-')) {
      this.syncLabel();
      this.refreshAria();
      return;
    }

    switch (name) {
      case 'size':     canonicalizeSize(this);  break;
      case 'length':   this.render();           break;
      case 'disabled': this.syncDisabled();     break;
      case 'tabindex': if (!isLegacy(this)) this.syncTabStops(); break;
      case 'label':    this.syncLabel(); this.refreshAria(); break;
    }
  }

  render (): void {
    const count = Math.max(1, parseInt(this.getAttribute('length') ?? '', 10) || 6);

    if (this.boxes && this.boxes.length === count) {
      return;
    }

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${otpStyles}${variantColors({ color: '--droplet-otp-accent', ring: '--droplet-ring' })}</style>

      <div class="row" role="group" aria-label="One-time code"></div>
    `;

    const row = this.shadowRoot!.querySelector('.row')!;

    this.boxes = [];

    for (let i = 0; i < count; i++) {
      const input = document.createElement('input');

      input.inputMode    = 'numeric';
      input.autocomplete = (i === 0 ? 'one-time-code' : 'off') as AutoFill;
      input.maxLength    = 1;

      input.setAttribute('aria-label', `Digit ${i + 1}`);

      input.addEventListener('input', (event) => this.onInput(event, i));
      input.addEventListener('keydown', (event) => this.onKey(event, i));
      input.addEventListener('paste', (event) => this.onPaste(event, i));
      input.addEventListener('focus', () => input.select());

      row.appendChild(input);
      this.boxes.push(input);
    }

    this.syncTabStops();
    this.syncDisabled();
    this.syncLabel();
    this.refreshAria();

    const pending = this.pendingValue;

    if (pending !== null) {
      this.pendingValue = null;
      this.value        = pending;
    } else {
      this.internals.setFormValue('');
      this.updateValidity();
    }
  }

  // Mirrors DropletElement.innerTabIndex: a negative host tabindex drops every box from the Tab order
  syncTabStops (): void {
    if (isLegacy(this)) {
      this.removeAttribute('tabindex');
      return;
    }

    const tab = parseInt(this.getAttribute('tabindex') ?? '', 10) < 0 ? -1 : 0;

    for (const box of this.boxes || []) {
      box.tabIndex = tab;
    }
  }

  override syncDisabled (): void {
    const disabled = this.isDisabled;

    for (const box of this.boxes || []) {
      box.disabled = disabled;
    }
  }

  override formAnchor (): HTMLElement | null {
    return this.boxes.find((box) => !box.value) ?? this.boxes[0] ?? null;
  }

  override formAriaTarget (): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>('.row') ?? null;
  }

  override formOwnName (): boolean {
    return this.hasAttribute('label') || this.hasAttribute('aria-label');
  }

  override updateValidity (): void {
    const missing = this.hasAttribute('required') && !this.isDisabled && this.value.length < this.boxes.length;
    const anchor  = this.formAnchor() ?? undefined;

    if (this.customMessage) {
      this.internals.setValidity({ customError: true, valueMissing: missing }, this.customMessage, anchor);
    } else if (missing) {
      this.internals.setValidity({ valueMissing: true }, 'Please enter the whole code.', anchor);
    } else {
      this.internals.setValidity({});
    }
  }

  override formReset (): void {
    this.value = '';
  }

  override formRestore (state: RestoreState): void {
    if (typeof state === 'string') {
      this.value = state;
    }
  }

  syncLabel (): void {
    const row = this.shadowRoot!.querySelector('.row');

    row?.setAttribute('aria-label', this.getAttribute('label') || this.getAttribute('aria-label') || 'One-time code');
  }

  reveal (index: number, delay = 0): void {
    if (prefersReducedMotion(this.ownerDocument)) {
      return;
    }

    this.boxes[index]?.animate?.(
      [
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 260, delay, easing: 'cubic-bezier(.2,.7,.2,1)' },
    );
  }

  completeReveal (): void {
    if (prefersReducedMotion(this.ownerDocument)) {
      return;
    }

    this.shadowRoot!.querySelector('.row')?.animate?.(
      [
        { opacity: 0.82 },
        { opacity: 1 },
      ],
      { duration: 420, easing: 'ease-out' },
    );
  }

  onInput (event: Event, index: number): void {
    // The native input event is composed; stop it so announce() emits the only 'input'
    event.stopPropagation();

    const box   = event.target as HTMLInputElement;
    const digit = box.value.replace(/\D/g, '').slice(-1);

    box.value = digit;

    if (digit) {
      this.reveal(index);

      if (index < this.boxes.length - 1) {
        this.boxes[index + 1]?.focus();
      }
    }

    this.announce();
  }

  // Physical arrows are correct because otp.css pins the row LTR
  onKey (event: KeyboardEvent, index: number): void {
    const box = event.target as HTMLInputElement;

    if (event.key === 'Backspace' && !box.value && index > 0) {
      this.boxes[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) {
      this.boxes[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < this.boxes.length - 1) {
      this.boxes[index + 1]?.focus();
    }
  }

  onPaste (event: ClipboardEvent, index: number): void {
    event.preventDefault();

    const digits = (event.clipboardData?.getData('text') || '').replace(/\D/g, '').split('');

    for (let k = 0; k + index < this.boxes.length && k < digits.length; k++) {
      const box = this.boxes[index + k];
      const digit = digits[k];

      if (!box || digit === undefined) {
        break;
      }

      box.value = digit;
      this.reveal(index + k, k * 45);
    }

    const next = Math.min(this.boxes.length - 1, index + digits.length);

    this.boxes[next]?.focus();
    this.announce();
  }

  announce (): void {
    const value = this.value;

    this.internals.setFormValue(value);
    this.updateValidity();

    emit(this, 'input');

    if (value.length === this.boxes.length) {
      this.completeReveal();

      emit(this, 'change');
      emit(this, 'complete', { value });
    }
  }

  /** Gets or sets the joined code across all digit boxes. */
  get value (): string {
    return this.pendingValue ?? this.boxes.map((box) => box.value).join('');
  }

  set value (value: string) {
    const chars = String(value).replace(/\D/g, '').split('');

    if (!this.boxes.length) {
      this.pendingValue = chars.join('');
      return;
    }

    this.boxes.forEach((box, i) => {
      box.value = chars[i] || '';
    });

    this.internals.setFormValue(this.value);
    this.updateValidity();
  }

  /** Focuses the first digit box. */
  override focus (options?: FocusOptions): void {
    this.boxes?.[0]?.focus(options);
  }

}

export function defineOtp (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.otp, DropletOtp]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-otp': DropletOtp;
  }
}
