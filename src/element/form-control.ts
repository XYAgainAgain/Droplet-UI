import type { DropletElement } from './index.js';

import { AriaLink }         from '../utilities/index.js';
import { FORWARDED_ARIA }   from '../utilities/index.js';
import { forwardAria }      from '../utilities/index.js';
import { reflectAttribute } from '../utilities/index.js';
import { unwatchLabels }    from './label-watch.js';
import { liveLabels }       from './label-watch.js';
import { watchLabels }      from './label-watch.js';

// TypeScript requires a mixin base's constructor to take exactly ...any[]
export type Ctor<T> = abstract new (...args: any[]) => T;

interface Lifecycle {
  connectedCallback? (): void;
  disconnectedCallback? (): void;
}

export const FORM_ATTRIBUTES: readonly string[] = ['required', ...FORWARDED_ARIA];

export type RestoreState = string | File | FormData | null;

// Named so .d.ts files needn't spell out all of HTMLElement for the mixin
export interface FormSurfaceMembers {
  internals: ElementInternals;
  customMessage: string;
  formDisabled: boolean;
  readonly isDisabled: boolean;
  readonly form: HTMLFormElement | null;
  readonly labels: NodeList;
  readonly validity: ValidityState;
  readonly validationMessage: string;
  readonly willValidate: boolean;
  name: string;
  disabled: boolean;
  required: boolean;
  formReset (): void;
  formRestore (state: RestoreState): void;
  syncDisabled (): void;
  updateValidity (): void;
  formDisabledCallback (disabled: boolean): void;
  formResetCallback (): void;
  formStateRestoreCallback (state: RestoreState): void;
  checkValidity (): boolean;
  reportValidity (): boolean;
  setCustomValidity (message: string): void;
}

export interface FormAriaMembers {
  linkedLabels: boolean;
  forwardedAria: Set<string>;
  formAnchor (): HTMLElement | null;
  formAriaTarget (): HTMLElement | null;
  formOwnLabels (): Element[];
  formOwnName (): boolean;
  formActivate (): void;
  refreshAria (): void;
  forwardAriaTo (target: Element, skip?: readonly string[]): void;
  connectedCallback (): void;
  disconnectedCallback (): void;
}

export interface FormControlMembers extends FormSurfaceMembers, FormAriaMembers {
  formValueMissing (): boolean;
  formRequired (): boolean;
  formAttributeChanged (name: string): boolean;
}

export function FormSurface<TBase extends Ctor<HTMLElement>> (Base: TBase): TBase & Ctor<FormSurfaceMembers> {

  abstract class FormSurfaced extends Base {

    abstract internals: ElementInternals;

    customMessage = '';

    // From an ancestor <fieldset disabled>
    formDisabled = false;

    abstract formReset (): void;

    abstract formRestore (state: RestoreState): void;

    abstract syncDisabled (): void;

    abstract updateValidity (): void;

    get isDisabled (): boolean {
      return this.hasAttribute('disabled') || this.formDisabled;
    }

    formDisabledCallback (disabled: boolean): void {
      this.formDisabled = disabled;
      this.syncDisabled();
      this.updateValidity();
    }

    formResetCallback (): void {
      this.formReset();
      this.updateValidity();
    }

    formStateRestoreCallback (state: RestoreState): void {
      this.formRestore(state);
      this.updateValidity();
    }

    get form (): HTMLFormElement | null {
      return this.internals.form;
    }

    get labels (): NodeList {
      return this.internals.labels;
    }

    get validity (): ValidityState {
      return this.internals.validity;
    }

    get validationMessage (): string {
      return this.internals.validationMessage;
    }

    get willValidate (): boolean {
      return this.internals.willValidate;
    }

    checkValidity (): boolean {
      return this.internals.checkValidity();
    }

    reportValidity (): boolean {
      return this.internals.reportValidity();
    }

    setCustomValidity (message: string): void {
      this.customMessage = message === null ? '' : String(message);
      this.updateValidity();
    }

    get name (): string {
      return this.getAttribute('name') ?? '';
    }

    set name (value: string) {
      reflectAttribute(this, 'name', value);
    }

    get disabled (): boolean {
      return this.hasAttribute('disabled');
    }

    set disabled (value: boolean) {
      this.toggleAttribute('disabled', Boolean(value));
    }

    get required (): boolean {
      return this.hasAttribute('required');
    }

    set required (value: boolean) {
      this.toggleAttribute('required', Boolean(value));
    }

  }

  return FormSurfaced;
}

export function FormAria<TBase extends Ctor<HTMLElement & FormSurfaceMembers & Lifecycle>> (Base: TBase): TBase & Ctor<FormAriaMembers> {

  abstract class FormLabelled extends Base {

    ariaLink = new AriaLink(this, () => this.refreshAria());

    linkedLabels = false;

    // Removing a forwarded name never clears aria-* the control writes (aria-expanded, aria-checked)
    forwardedAria = new Set<string>();

    // Takes focus, anchors validity, and receives forwarded aria-*
    abstract formAnchor (): HTMLElement | null;

    // Where host aria-* and outer labels land; a group control returns its group element
    formAriaTarget (): HTMLElement | null {
      return this.formAnchor();
    }

    // Shadow elements naming the control, kept beside any outer <label>
    formOwnLabels (): Element[] {
      return [];
    }

    // A host that names itself keeps outer <label>s unlinked and its aria-label unforwarded
    formOwnName (): boolean {
      return this.hasAttribute('label');
    }

    override connectedCallback (): void {
      super.connectedCallback?.();

      this.ariaLink.connect();
      watchLabels(this, () => this.refreshAria());
      this.addEventListener('click', this.onLabelActivation);
    }

    override disconnectedCallback (): void {
      super.disconnectedCallback?.();

      this.ariaLink.disconnect();
      unwatchLabels(this);
      this.removeEventListener('click', this.onLabelActivation);
    }

    // A <label> naming the host clicks the host itself; hand that to the inner control
    onLabelActivation = (event: MouseEvent): void => {
      if (event.composedPath()[0] !== this || this.isDisabled) {
        return;
      }

      this.formActivate();
    };

    formActivate (): void {
      this.formAnchor()?.focus();
    }

    // Host <label>s name the roleless host, so they link by reference; mirrors syncName() in form-field.ts
    refreshAria (): void {
      const anchor = this.formAriaTarget();

      if (!anchor) {
        return;
      }

      const own = this.formOwnName();

      this.forwardAriaTo(anchor, own ? ['aria-label'] : []);

      const labels = own || this.hasAttribute('aria-labelledby') ? [] : liveLabels(this, this.internals);

      // Only when outer labels exist or did, so a name from shadow markup (a radio's aria-labelledby) survives
      if ('ariaLabelledByElements' in anchor && !this.hasAttribute('aria-labelledby') && (labels.length || this.linkedLabels)) {
        const inner = this.formOwnLabels();
        const all = labels.length ? [...labels, ...inner] : inner;

        (anchor as unknown as { ariaLabelledByElements: Element[] | null }).ariaLabelledByElements = all.length ? all : null;
        this.linkedLabels = labels.length > 0;
      }
    }

    forwardAriaTo (target: Element, skip: readonly string[] = []): void {
      for (const name of FORWARDED_ARIA) {
        if (skip.includes(name)) continue;

        if (this.hasAttribute(name)) {
          forwardAria(this, target, name);
          this.forwardedAria.add(name);
        } else if (this.forwardedAria.has(name)) {
          forwardAria(this, target, name);
          this.forwardedAria.delete(name);

          // That also cleared the shadow's labelling, which refreshAria restores
          if (name === 'aria-labelledby') this.linkedLabels = true;
        }
      }
    }

  }

  return FormLabelled;
}

export function FormControl<TBase extends Ctor<DropletElement>> (Base: TBase): TBase & Ctor<FormControlMembers> {

  abstract class FormControlled extends FormAria(FormSurface(Base)) {

    formValueMissing (): boolean {
      return false;
    }

    formRequired (): boolean {
      return this.hasAttribute('required');
    }

    override connectedCallback (): void {
      super.connectedCallback();

      // Catches a fieldset disabled before the first formDisabledCallback
      this.formDisabled ||= this.matches(':disabled') && !this.hasAttribute('disabled');

      this.updateValidity();
    }

    // True when handled here
    formAttributeChanged (name: string): boolean {
      if (name === 'required') {
        this.updateValidity();
        return true;
      }

      if (name.startsWith('aria-')) {
        this.refreshAria();
        return true;
      }

      return false;
    }

    override updateValidity (): void {
      const missing = this.formRequired() && !this.isDisabled && this.formValueMissing();
      const anchor  = this.formAnchor() ?? undefined;

      if (this.customMessage) {
        this.internals.setValidity({ customError: true, valueMissing: missing }, this.customMessage, anchor);
      } else if (missing) {
        this.internals.setValidity({ valueMissing: true }, 'Please fill out this field.', anchor);
      } else {
        this.internals.setValidity({});
      }
    }

  }

  return FormControlled;
}
