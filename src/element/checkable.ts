import type { DropletElement } from './index.js';
import type { DropletBody }    from '../core/index.js';

import { FormControl }          from './form-control.js';
import type { Ctor }            from './form-control.js';
import type { FormControlMembers } from './form-control.js';
import type { RestoreState }    from './form-control.js';

import { calmDamping }     from '../utilities/index.js';
import { integrateSpring } from '../utilities/index.js';

export interface CheckableMembers {
  checked: boolean;
  value: string;
  defaultChecked: boolean;
  defaultCheckedValue: boolean | null;
  stopPress (): void;
}

export interface ScalePopMembers {
  scale: number;
  scaleVelocity: number;
  pop (v: number): void;
  stepScale (body: DropletBody, target: number, dt: number): boolean;
}

// formAnchor() must be a native input unless syncDisabled() is overridden
export function Checkable<TBase extends Ctor<DropletElement>> (Base: TBase): TBase & Ctor<FormControlMembers & CheckableMembers> {

  abstract class Checked extends FormControl(Base) {

    defaultCheckedValue: boolean | null = null;

    /** Gets or sets the control's active state. It reflects the `checked` attribute. */
    get checked (): boolean {
      return this.hasAttribute('checked');
    }

    set checked (value: boolean) {
      this.toggleAttribute('checked', Boolean(value));
    }

    /** Gets or sets the submitted form value. The default is `"on"`. */
    get value (): string {
      return this.getAttribute('value') ?? 'on';
    }

    set value (value: string) {
      this.setAttribute('value', String(value));
    }

    // What a form reset returns to: the markup's checked attribute at first connect
    get defaultChecked (): boolean {
      return this.defaultCheckedValue ?? this.hasAttribute('checked');
    }

    set defaultChecked (value: boolean) {
      this.defaultCheckedValue = Boolean(value);
    }

    override connectedCallback (): void {
      this.defaultCheckedValue ??= this.hasAttribute('checked');

      super.connectedCallback();
    }

    /** Moves focus to the hidden native input on `droplet-checkbox` or `droplet-switch`. On `droplet-radio`, it focuses the inner `role="radio"` control. */
    override focus (options?: FocusOptions): void {
      this.formAnchor()?.focus(options);
    }

    override formValueMissing (): boolean {
      return !this.checked;
    }

    override formOwnLabels (): Element[] {
      const label = this.shadowRoot?.querySelector('.label');

      return label ? [label] : [];
    }

    override formReset (): void {
      this.checked = this.defaultChecked;
    }

    override formRestore (state: RestoreState): void {
      this.checked = state !== null && state !== '' && state !== 'off';
    }

    // Ends a press or drag under way when the control turns disabled
    stopPress (): void {}

    override syncDisabled (): void {
      const input = this.formAnchor() as HTMLInputElement | null;

      if (!input) {
        return;
      }

      input.disabled = this.isDisabled;
      if (this.isDisabled) this.stopPress();
      this.syncHostFocusTarget();
    }

  }

  return Checked;
}

export function ScalePop<TBase extends Ctor<DropletElement>> (Base: TBase): TBase & Ctor<ScalePopMembers> {

  abstract class Popping extends Base {

    scale = 1;
    scaleVelocity = 0;

    // +v expands, -v collapses
    pop (v: number): void {
      if (this.reducedMotion) {
        return;
      }

      this.scaleVelocity += v * this.motionGain;
      this.requestFrame();
    }

    // Paints this.body without stepping it, so a wave never moves
    override waveTargets (): [] {
      return [];
    }

    // True until the spring settles
    stepScale (body: DropletBody, target: number, dt: number): boolean {
      [this.scale, this.scaleVelocity] = integrateSpring(this.scale, this.scaleVelocity, target, 260, calmDamping(260, 17, this.motionGain), dt);

      this.clearCanvas();
      this.paintBody(body, { fill: this.fill(), scaleX: this.scale, scaleY: this.scale, ring: this.focusRing(), accent: this.accentFill });

      return Math.abs(target - this.scale) > 0.0015 || Math.abs(this.scaleVelocity) > 0.0015;
    }

  }

  return Popping;
}
