import { DropletElement }     from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { FormControl }        from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import type { Shape }      from '../../element/index.js';

import { DropletBody }       from '../../core/index.js';

import { clamp }           from '../../utilities/index.js';
import { emit }            from '../../utilities/index.js';
import { isRTL }           from '../../utilities/index.js';
import { sizeName }        from '../../utilities/index.js';
import type { Size }       from '../../utilities/index.js';
import { triggerHaptic }   from '../../utilities/index.js';
import { integrateSpring } from '../../utilities/index.js';
import { calmDamping }     from '../../utilities/index.js';

import { variantColors }   from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import switchStyles        from './switch.css?inline';

interface SwitchSize {
  width: number;
  height: number;
  inset: number;
  gap: number;
  font: string;
}

const SWITCH_SIZES: Record<Size, SwitchSize> = {
  small:  { width: 50, height: 28, inset: 4, gap: 10, font: '14px' },
  medium: { width: 62, height: 34, inset: 5, gap: 12, font: '15.5px' },
  large:  { width: 74, height: 40, inset: 6, gap: 14, font: '16.5px' },
};

/**
 * A draggable, form-associated switch with a soft-body thumb and track.
 *
 * @element droplet-switch
 *
 * @slot - The label text shown beside the switch.
 *
 * @attr {boolean} checked - Whether the switch is on.
 * @attr {boolean} disabled - Disables the control and removes it from the tab order.
 * @attr {string} label - Accessible name when there is no slotted label.
 * @attr {string} value - Form value submitted while on. Default: "on".
 * @attr {string} name - Form field name submitted with the value.
 * @attr {boolean} required - The switch is invalid (`valueMissing`) while off, which blocks form submission.
 * @attr {"small"|"medium"|"large"} size - Control size.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - On-state track hue.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attrset idle
 *
 * @fires change - When the on/off state changes through user interaction.
 *
 * @csspart wrap - The label wrapper.
 * @csspart track - The capsule track drag surface.
 * @csspart input - The visually-hidden native checkbox (role="switch").
 *
 * @cssprop [--droplet-on] - On-state track color.
 * @cssprop [--droplet-off] - Off-state track color.
 * @cssprop [--droplet-switch-thumb-on] - Thumb color when on.
 */
export class DropletSwitch extends FormControl(DropletElement) {

  static define (options?: DefineOptions): DefineResult {
    return defineSwitch(options);
  }

  static override usesResolver = true;

  static override textOnFill = false;

  static formAssociated = true;

  override internals: ElementInternals;

  input!: HTMLInputElement;
  track!: HTMLElement;
  thumbBody: DropletBody | null = null;

  thumbX = 0;
  thumbXVelocity = 0;
  thumbTarget = 0;
  dragging = false;
  pointerId: number | null = null;
  downX = 0;

  static get observedAttributes (): string[] {
    return ['checked', 'disabled', 'label', 'size', 'value', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  override styles (): string {
    return switchStyles + variantColors({ color: '--droplet-on', on: '--droplet-switch-thumb-on' });
  }

  override content (): string {
    return `
      <label class="wrap" part="wrap">
        <input type="checkbox" role="switch" part="input" />
        <span class="track" data-droplet-box part="track" aria-hidden="true"></span>
        <span class="label"><slot></slot></span>
      </label>`;
  }

  // The track only, not the label
  override shape (width: number = this.sizeConfig.width, height: number = this.sizeConfig.height): Shape {
    return { width, height, radius: height / 2 };
  }

  get sizeKey (): Size {
    return sizeName(this);
  }

  get sizeConfig (): SwitchSize {
    return SWITCH_SIZES[this.sizeKey];
  }

  get trackSize (): { width: number; height: number } {
    return {
      width:  this.body?.width || this.sizeConfig.width,
      height: this.body?.height || this.sizeConfig.height,
    };
  }

  get travel (): number {
    const { width, height } = this.trackSize;

    return width - height;
  }

  targetFor (checked: boolean): number {
    const sign = isRTL(this) ? -1 : 1;

    return (checked ? 1 : -1) * sign * (this.travel / 2);
  }

  // 0 at the off edge, 1 at the on edge
  slideProgress (): number {
    const half = Math.max(this.travel / 2, 1);
    const sign = isRTL(this) ? -1 : 1;

    return clamp(((this.thumbX * sign) / half + 1) / 2, 0, 1);
  }

  trackFill (): string {
    return this.mixColor(
      'var(--jelly-off, var(--droplet-off))',
      'var(--jelly-on, var(--droplet-on))',
      this.slideProgress(),
    );
  }

  thumbFill (): string {
    return this.mixColor(
      'var(--jelly-switch-thumb-off, var(--droplet-switch-thumb-off))',
      'var(--jelly-switch-thumb-on, var(--droplet-switch-thumb-on))',
      this.slideProgress(),
    );
  }

  override onBuilt (): void {
    this.input = this.shadowRoot!.querySelector('input')!;
    this.track = this.shadowRoot!.querySelector('.track')!;

    this.sync('checked');
    this.sync('disabled');
    this.sync('label');

    this.useHostFocusTarget(this.input);
    this.trackFocus(this.input);

    // The pointer handlers own the toggle, so the native click must not flip it
    this.input.addEventListener('click', (event) => event.preventDefault());

    this.shadowRoot!.querySelector('.label')!.addEventListener('click', () => {
      if (!this.isDisabled) {
        this.setChecked(!this.checked, true);
      }
    });

    this.input.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat && !this.isDisabled) this.setChecked(!this.checked, true);
      }
    });

    this.track.addEventListener('pointerdown', (event) => this.onDown(event));
    this.track.addEventListener('pointermove', (event) => this.onMove(event));
    this.track.addEventListener('pointerup', (event) => this.onUp(event));
    this.track.addEventListener('pointercancel', (event) => this.onCancel(event));
    this.track.addEventListener('lostpointercapture', (event) => this.onCancel(event));
  }

  override onShape (): void {
    const { height } = this.trackSize;
    const size       = height - this.sizeConfig.inset * 2;

    if (!this.thumbBody) {
      this.thumbBody = this.createBody({ width: size, height: size, radius: size / 2 });
    } else {
      this.thumbBody.resize(size, size, size / 2);
    }

    this.thumbTarget    = this.targetFor(this.checked);
    this.thumbX         = this.thumbTarget;
    this.thumbXVelocity = 0;

    this.requestFrame();
  }

  onDown (event: PointerEvent): void {
    if (this.isDisabled || event.button !== 0 || this.pointerId !== null) {
      return;
    }

    this.pointerId = event.pointerId;
    this.dragging  = false;
    const local = this.toLocal(event.clientX, event.clientY);
    this.downX = local.x;

    try {
      this.track.setPointerCapture(event.pointerId);
    } catch {
      // Pointer gone
    }

    this.pressAt(event.clientX, event.clientY, 0.8, local);
    this.requestFrame();
  }

  onMove (event: PointerEvent): void {
    if (this.pointerId !== event.pointerId) {
      return;
    }

    const x = this.toLocal(event.clientX, event.clientY).x;

    if (Math.abs(x - this.downX) > 4) {
      this.dragging = true;
    }

    if (!this.dragging) {
      return;
    }

    const half = this.travel / 2;

    this.thumbTarget = clamp(x, -half, half);

    this.requestFrame();
  }

  onUp (event: PointerEvent): void {
    if (this.pointerId !== event.pointerId) {
      return;
    }

    const x    = this.toLocal(event.clientX, event.clientY).x;
    const drag = this.dragging || Math.abs(x - this.downX) > 4;
    const next = drag ? (isRTL(this) ? x < 0 : x > 0) : !this.checked;

    this.endPress(true);
    this.setChecked(next, true);
  }

  onCancel (event: PointerEvent): void {
    if (this.pointerId === event.pointerId) this.endPress();
  }

  endPress (hold = false): void {
    const id = this.pointerId;

    if (id === null) return;

    this.pointerId   = null;
    this.dragging    = false;
    this.thumbTarget = this.targetFor(this.checked);

    if (this.track.hasPointerCapture(id)) this.track.releasePointerCapture(id);
    this.releaseBody(hold);
    this.requestFrame();
  }

  override disconnectedCallback (): void {
    this.endPress();
    super.disconnectedCallback();
  }

  setChecked (value: boolean, fromUser = false): void {
    const changed = value !== this.checked;

    this.checked     = value;
    this.thumbTarget = this.targetFor(value);

    if (fromUser && changed) {
      if (!this.reducedMotion && this.thumbBody) {
        const sign = isRTL(this) ? -1 : 1;

        this.thumbBody.stretchAlong((value ? 1 : -1) * sign, 0, 0.9);
      }

      triggerHaptic();
      emit(this, 'change');
    }

    this.requestFrame();
  }

  override frame (dt: number): boolean {
    const track = this.body;
    const thumb = this.thumbBody;

    if (!track || !thumb) {
      return false;
    }

    const prevX = this.thumbX;

    if (this.reducedMotion) {
      this.thumbX         = this.thumbTarget;
      this.thumbXVelocity = 0;
    } else {
      [this.thumbX, this.thumbXVelocity] = integrateSpring(this.thumbX, this.thumbXVelocity, this.thumbTarget, 300, calmDamping(300, 26, this.motionGain), dt);
    }

    const speed = Math.abs(this.thumbXVelocity);

    if (speed > 6) {
      thumb.lean = Math.sign(this.thumbXVelocity);
    }

    thumb.leanAmount = this.reducedMotion ? 0 : Math.min(thumb.height * 0.34, speed * 0.014);

    if (!this.reducedMotion && Math.abs(this.thumbX - prevX) > 0.01) {
      track.pulseAt(this.thumbX, -this.trackSize.height / 2, 0.02 * Math.min(3, speed / 120));
    }

    track.update(dt);
    thumb.update(dt);

    this.clearCanvas();
    this.paintBody(track, { fill: this.trackFill(), ring: this.focusRing(), easeKey: 'track' });
    this.paintBody(thumb, {
      fill:    this.thumbFill(),
      cx:      this.thumbX,
      easeKey: 'thumb',
    });

    const slideSettled = Math.abs(this.thumbTarget - this.thumbX) < 0.2 && Math.abs(this.thumbXVelocity) < 0.5;

    return !(track.isResting() && thumb.isResting() && slideSettled) || this.pointerId != null;
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (name === 'size') {
      if (this.built) {
        this.applyShape();
      }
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
        this.input.setAttribute('aria-checked', String(this.checked));
        this.internals.setFormValue(this.checked ? this.value : null, this.checked ? 'on' : 'off');
        this.updateValidity();
        this.thumbTarget = this.targetFor(this.checked);
        this.requestFrame();
        break;

      case 'value':
        this.internals.setFormValue(this.checked ? this.value : null, this.checked ? 'on' : 'off');
        break;

      case 'disabled':
        this.syncDisabled();
        this.updateValidity();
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

  get checked (): boolean {
    return this.hasAttribute('checked');
  }

  set checked (value: boolean) {
    this.toggleAttribute('checked', Boolean(value));
  }

  get value (): string {
    return this.getAttribute('value') ?? 'on';
  }

  set value (value: string) {
    this.setAttribute('value', String(value));
  }

  override focus (options?: FocusOptions): void {
    this.input?.focus(options);
  }

  defaultCheckedValue: boolean | null = null;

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

  override formAnchor (): HTMLElement | null {
    return this.input ?? null;
  }

  override formValueMissing (): boolean {
    return !this.checked;
  }

  override formOwnLabels (): Element[] {
    const label = this.shadowRoot?.querySelector('.label');

    return label ? [label] : [];
  }

  override formActivate (): void {
    this.setChecked(!this.checked, true);
  }

  override formReset (): void {
    this.checked = this.defaultChecked;
  }

  override formRestore (state: RestoreState): void {
    this.checked = state !== null && state !== '' && state !== 'off';
  }

  override syncDisabled (): void {
    if (!this.input) {
      return;
    }

    this.input.disabled = this.isDisabled;
    if (this.isDisabled) this.endPress();
    this.syncHostFocusTarget();
  }

}

export function defineSwitch (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.switch, DropletSwitch]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-switch': DropletSwitch;
  }
}
