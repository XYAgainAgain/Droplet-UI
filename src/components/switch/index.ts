import { DropletElement }     from '../../element/index.js';
import { ownsCanvasFrame }    from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { Checkable }          from '../../element/checkable.js';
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
 * @slot - The visible label text beside the switch track.
 *
 * @attr {boolean} [checked=false] - Whether the switch is on. This attribute reflects the property, and taps, drags, and keyboard toggles update it.
 * @attr {boolean} [disabled=false] - Disables the switch. It dims the control, removes it from the tab order, and ignores pointer input.
 * @attr {string} label - Explicit accessible name for the inner input's `aria-label`. It overrides the slotted text for assistive technology.
 * @attr {string} [value=on] - The form value the switch submits while on. The switch submits nothing while off. Default: `"on"`.
 * @attr {string} name - Field name for form submission with the switch's value. The switch uses native form association through `ElementInternals`.
 * @attr {boolean} [required=false] - Marks the switch invalid (`validity.valueMissing`) while off, blocking form submission until the switch is on. A form reset returns the switch to its markup state. An ancestor `<fieldset disabled>` disables the switch, and a `<label for>` naming it toggles it.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size and track geometry: 50×28, 62×34, or 74×40 px. Accepts the `sm`, `md`, and `lg` aliases.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - On-state track hue from theme tokens. When unset, the switch uses the theme accent. Explicit variants also pair the thumb foreground with the variant's on-color.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<null>} change - Fires when a tap, drag release, or `Space`/`Enter` press changes the on/off state. It bubbles and crosses shadow roots. Programmatic changes and drags that return to the original state do not fire it.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame, after the paints. The glass guard can lower the quality and the lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart wrap - The `<label>` row that wraps the track and label text.
 * @csspart track - The capsule drag surface for the track. The canvas paints behind it.
 * @csspart input - The visually-hidden native checkbox with `role="switch"`.
 * @csspart droplet - The canvas from `DropletElement` that paints the track and thumb bodies.
 *
 * @cssprop [--droplet-on] - On-state track color.
 * @cssprop [--droplet-off] - Off-state track color.
 * @cssprop [--droplet-switch-thumb-on] - Thumb color when on.
 * @prop {boolean} checked - Gets or sets the on state. It reflects the `checked` attribute.
 */
export class DropletSwitch extends Checkable(DropletElement) {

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
  // The key of the thumb on the canvas, while it can be held, and whether the last track paint drew
  heldThumb: string | null = null;
  heldRecord: object | null = null;
  trackDrew = true;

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
    this.heldThumb = null;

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

    const slideSettled = Math.abs(this.thumbTarget - this.thumbX) < 0.2 && Math.abs(this.thumbXVelocity) < 0.5;
    const thumbFill    = this.thumbFill();
    const key          = this.thumbKey(thumbFill);
    // A track left to a drawn lens paints nothing, so the resting thumb from the last frame can stay on the canvas
    const hold         = key === this.heldThumb && this.heldRecord === this.materialRecordCache && !this.trackDrew && !this.focusVisible && this.canvasDrawn
      && thumb.isResting() && slideSettled && this.thumbHoldable;

    if (!hold) this.clearDrawnCanvas();

    this.canvasDrawn = false;
    this.paintBody(track, { fill: this.trackFill(), ring: this.focusRing(), easeKey: 'track', accent: this.checked });
    this.trackDrew = this.canvasDrawn;

    // A track that drew after all paints over the held thumb, so the thumb paints on top again
    if (!hold || this.trackDrew) {
      const flags = [this.colorEasing, this.lightMoving, this.causticsPlaying] as const;

      this.colorEasing = this.lightMoving = this.causticsPlaying = false;
      // Solid like Liquid Glass's resting thumb: a glass one vanishes over the checked track and over a lens
      this.paintBody(thumb, {
        fill:    thumbFill,
        cx:      this.thumbX,
        easeKey: 'thumb',
        opaque:  this.glassHost !== null,
      });
      this.heldThumb = this.colorEasing || this.lightMoving || this.causticsPlaying ? null : key;
      this.heldRecord = this.materialRecordCache;
      this.colorEasing ||= flags[0];
      this.lightMoving ||= flags[1];
      this.causticsPlaying ||= flags[2];
    }

    this.canvasDrawn = true;

    return !(track.isResting() && thumb.isResting() && slideSettled) || this.pointerId != null;
  }

  // A subclass's frame or custom painter can draw what thumbKey() doesn't see
  get thumbHoldable (): boolean {
    return this.ownsCanvas && this.paintSurface === DropletElement.prototype.paintSurface;
  }

  // Everything the thumb's pixels depend on besides its resting body
  thumbKey (fill: string): string {
    const thumb = this.thumbBody!;

    return `${fill}|${this.thumbX}|${thumb.lean}|${thumb.leanAmount}|${thumb.width}|${this.litSignature}|${this.glossKnob}|${this.cssW}x${this.cssH}@${this.dpr}|${this.reducedMotion}|${this.glassHost !== null}`;
  }

  override repaint (): void {
    this.heldThumb = null;
    super.repaint();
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

  override formAnchor (): HTMLElement | null {
    return this.input ?? null;
  }

  override formActivate (): void {
    this.setChecked(!this.checked, true);
  }

  override stopPress (): void {
    this.endPress();
  }

}

ownsCanvasFrame(DropletSwitch.prototype.frame);

export function defineSwitch (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.switch, DropletSwitch]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-switch': DropletSwitch;
  }
}
