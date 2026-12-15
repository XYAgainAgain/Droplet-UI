// A hidden native range input owns the value and the accessibility semantics

import { DropletElement }         from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { FormControl }        from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import type { PainterFrame }    from '../../element/index.js';
import type { Shape }           from '../../element/index.js';

import { buildFrame }           from '../../element/painter.js';
import { ACCENT_COLOR, TRACK_COLOR } from '../../element/thumb.js';
import { fillTrack }            from '../../element/thumb.js';
import { LEGACY_THUMB_CONFIG, THUMB_CONFIG } from '../../element/thumb.js';
import { ThumbDrag, ThumbMotion } from '../../element/thumb.js';
import { thumbSizeKey, thumbSizes, thumbTravel, trackShape } from '../../element/thumb.js';
import type { DragHost, DragOutcome, ThumbSize } from '../../element/thumb.js';

import { defineStrict }         from '../../registry/index.js';
import { LOG_PREFIX, TAGS }     from '../../registry/index.js';
import type { DefineOptions }   from '../../registry/index.js';
import type { DefineResult }    from '../../registry/index.js';


import { DropletBody }        from '../../core/index.js';
import type { DropletConfig } from '../../core/index.js';

import { canonicalizeSize } from '../../utilities/index.js';
import { clamp }            from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { horizontalStep }   from '../../utilities/index.js';
import { isRTL }            from '../../utilities/index.js';
import type { Size }        from '../../utilities/index.js';
import { triggerHaptic }    from '../../utilities/index.js';

import { variantColors }    from '../../theme/index.js';

import sliderStyles         from './slider.css?inline';

export { LEGACY_THUMB_CONFIG, THUMB_CONFIG } from '../../element/thumb.js';

// Mirrors slider.css
const SLIDER_SIZES = thumbSizes(200, 240, 300);

/**
 * A single-value range slider with a squishy soft-body thumb.
 *
 * @element droplet-slider
 *
 * @attr {number} [value=50] - Current value. The inner native range input clamps it to `[min, max]`, and updating it moves the soft-body thumb.
 * @attr {number} [min=0] - Lower bound of the range.
 * @attr {number} [max=100] - Upper bound of the range.
 * @attr {number} [step=1] - Step increment for keyboard stepping. A missing attribute acts as `1`. When the step is non-positive or invalid, keyboard steps use 1/100 of the span instead.
 * @attr {string} label - Accessible name for the control. The slider sets `aria-label` on the hidden native input to this text. Provide this or an external label.
 * @attr {string} aria-valuetext - Text the control announces in place of the number, such as `"Sunrise"` or `"$40"`. The slider forwards it to the hidden native input, so update it in an `input` listener. Removing it clears only forwarded text, so the input reads its number again unless code set text on the input directly.
 * @attr {string} name - Form field name that submits with the value through `ElementInternals`.
 * @attr {boolean} [disabled=false] - Disables the control at 50% opacity, blocks pointer events, and removes it from the tab order. The control still reports its form value.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale: 200×30, 240×36, or 300×44 host, 9/12/14 px track, and 24/28/34 px thumb. `--droplet-slider-width` overrides the width. The control accepts `sm`, `md`, and `lg` and rewrites them in place.
 * @attr {"start"|"center"|"end"|number} [origin=start] - Where the accent fill starts. `start` fills from the inline-start edge like a native range, and `end` fills from the far edge. `center` fills outward from the middle of the span. A number fills from that value, clamped to `[min, max]`, such as `origin="0"` on a -1–1 slider. That makes a signed control read as a push either way. The fill mirrors in RTL, and any other text reads as `start`.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Accent hue for the fill and thumb from theme tokens so dark mode adapts. Without a variant, the control uses the theme's `--droplet-color-background-accent`.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attr {"none"} idle - Has no effect because this control has no resting ripple, flare, or drift under any feel. The control accepts it so shared markup and scopes stay valid. The thumb still carries waves from `ripple()`.
 *
 * @fires {CustomEvent<null>} input - Fires continuously while the value changes from dragging or keyboard stepping. It bubbles and crosses shadow boundaries. Read `element.value` for the current value.
 * @fires {CustomEvent<null>} change - Fires on pointer release after a drag or after each keyboard step. A canceled drag restores the starting value. It fires `input` only when that changes the value, and never fires `change`. It bubbles and crosses shadow boundaries.
 * @fires {CustomEvent<{ tier: string | null, quality: string, lensScale: number, reason: string }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame after paint. The glass guard can lower the quality and the lens scale. `renderingTier` describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart wrap - Positioning container spanning the host.
 * @csspart track - Drag-surface strip aligned with the painted track. It sets `touch-action: none` and extends the pointer target to 24 px tall.
 * @csspart input - Visually hidden native `<input type="range">`. It becomes visible and fully interactive in forced-colors mode.
 * @csspart droplet - Canvas from `DropletElement` that paints the track, accent fill, and thumb.
 *
 * @cssprop [--droplet-accent] - Filled-track and thumb color.
 * @cssprop [--droplet-track] - Empty-track color.
 * @cssprop [--droplet-slider-width] - Host width, inherited from any ancestor. Default by size: 200px, 240px, or 300px.
 */
export class DropletSlider extends FormControl(DropletElement) implements DragHost {

  static formAssociated = true;

  static override usesResolver = true;

  static override textOnFill = false;

  static override REPLAYED: readonly string[] = ['value', 'origin', ...DropletElement.REPLAYED];

  override internals: ElementInternals;

  input!: HTMLInputElement;
  track!: HTMLElement;
  thumbBody: DropletBody | null = null;

  // Survives a write before build
  storedValue: string | null = null;

  committedValue: string | null = null;

  motion  = new ThumbMotion();
  gesture = new ThumbDrag(this);

  // Separate from the surface flag, so one failing painter spares the other
  trackPainterFailed = false;
  trackW = 0;
  trackH = 0;

  // So clearing the host never strips text authored on the input
  forwardedValueText: string | null = null;

  static get observedAttributes (): string[] {
    return ['value', 'min', 'max', 'step', 'label', 'disabled', 'size', 'origin', 'aria-valuetext', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    // attachInternals() throws on a second call
    this.internals = this.attachInternals();
  }

  static define (options?: DefineOptions): DefineResult {
    return defineSlider(options);
  }

  get thumbX (): number { return this.motion.x; }
  set thumbX (x: number) { this.motion.x = x; }

  get thumbXVelocity (): number { return this.motion.velocity; }
  set thumbXVelocity (velocity: number) { this.motion.velocity = velocity; }

  get thumbTarget (): number { return this.motion.target; }
  set thumbTarget (target: number) { this.motion.target = target; }

  get dragging (): boolean {
    return this.gesture.active;
  }

  get pointerId (): number | null {
    return this.gesture.pointerId;
  }

  get thumbConfig (): Readonly<DropletConfig> {
    return ((this.thumbBody && this.bodyRecord(this.thumbBody)) ?? this.resolveFor(THUMB_CONFIG, LEGACY_THUMB_CONFIG)).config;
  }

  override styles (): string {
    return sliderStyles + variantColors({ color: '--droplet-accent' });
  }

  override content (): string {
    return `
      <div class="wrap" part="wrap">
        <input type="range" part="input" />
        <span class="track" part="track" data-droplet-box aria-hidden="true"></span>
      </div>`;
  }

  override shape (width: number, height: number): Shape {
    return trackShape(width, height, this.sizeConfig.track);
  }

  get sizeKey (): Size {
    return thumbSizeKey(this);
  }

  get sizeConfig (): ThumbSize {
    return SLIDER_SIZES[this.sizeKey];
  }

  override onBuilt (): void {
    this.input = this.shadowRoot!.querySelector('input')!;
    this.track = this.shadowRoot!.querySelector('.track')!;

    this.input.min      = this.getAttribute('min') ?? '0';
    this.input.max      = this.getAttribute('max') ?? '100';
    this.input.step     = this.getAttribute('step') ?? '1';
    this.input.value    = this.getAttribute('value') ?? this.storedValue ?? '50';
    this.committedValue = this.input.value;
    this.input.disabled = this.hasAttribute('disabled');

    this.syncLabel();
    this.syncA11y();
    this.internals.setFormValue(this.input.value);

    this.trackFocus(this.input);

    this.input.addEventListener('input',   this);
    this.input.addEventListener('change',  this);
    this.input.addEventListener('keydown', this);

    this.track.addEventListener('pointerdown',   this);
    this.track.addEventListener('pointermove',   this);
    this.track.addEventListener('pointerup',     this);
    this.track.addEventListener('pointercancel', this);

    this.track.addEventListener('lostpointercapture', this);
  }

  handleEvent (event: Event): void {
    switch (event.type) {
      case 'input':         this.onNativeInput(event);           break;
      case 'change':        this.onNativeChange(event);          break;
      case 'keydown':       this.onKey(event as KeyboardEvent);  break;
      case 'pointerdown':   this.onDown(event as PointerEvent);  break;
      case 'pointermove':   this.onMove(event as PointerEvent);  break;
      case 'pointerup':          this.onUp(event as PointerEvent);     break;
      case 'pointercancel':
      case 'lostpointercapture': this.onCancel(event as PointerEvent); break;
    }
  }

  // The inner input's events are composed, so the host would see two of each
  onNativeInput (event: Event): void {
    event.stopPropagation();

    this.updateFromInput();
    emit(this, 'input');
  }

  // Firefox fires change for a Page key at a bound; an unchanged commit stays silent
  onNativeChange (event: Event): void {
    event.stopPropagation();

    if (this.input.value === this.committedValue) {
      return;
    }

    this.committedValue = this.input.value;
    emit(this, 'change');
  }

  override onShape (): void {
    this.trackW = this.body ? this.body.width : this.getBoundingClientRect().width;
    this.trackH = this.body ? this.body.height : this.sizeConfig.track;

    const thumb = this.sizeConfig.thumb;

    if (!this.thumbBody) {
      this.thumbBody = this.createBody({ width: thumb, height: thumb, radius: thumb / 2 }, THUMB_CONFIG, LEGACY_THUMB_CONFIG);
    } else {
      this.thumbBody.resize(thumb, thumb, thumb / 2);
    }

    this.motion.target = this.valueToX();
    this.motion.snap();
  }

  get travel (): number {
    return thumbTravel(this.trackW, this.sizeConfig.thumb);
  }

  get bounds (): [number, number] {
    return [parseBound(this.input.min, 0), parseBound(this.input.max, 100)];
  }

  fraction (value = this.input.valueAsNumber): number {
    const [min, max] = this.bounds;
    const span = max - min || 1;

    return (value - min) / span;
  }

  // Physical canvas x, mirrored in RTL
  valueToX (): number {
    return this.fractionToX(this.fraction());
  }

  fractionToX (fraction: number): number {
    const x = -this.travel / 2 + fraction * this.travel;

    return isRTL(this) ? -x : x;
  }

  // In thumbX space
  originX (): number {
    const edge   = isRTL(this) ? this.trackW / 2 : -this.trackW / 2;
    const origin = this.motionProfile.extras ? this.origin : 'start';

    if (origin === 'start') return edge;
    if (origin === 'end')   return -edge;
    if (origin === 'center') return 0;

    // A collapsed span pins the native value to min, so the origin follows
    const [min, max] = this.bounds;

    return this.fractionToX(max > min ? clamp(this.fraction(Number(origin)), 0, 1) : 0);
  }

  updateFromInput (): void {
    this.motion.target = this.valueToX();

    this.syncA11y();
    this.internals.setFormValue(this.input.value);
    this.requestFrame();
  }

  syncLabel (): void {
    const label = this.getAttribute('label');

    if (label) {
      this.input.setAttribute('aria-label', label);
    } else {
      this.input.removeAttribute('aria-label');
    }
  }

  override syncTabStops (): void {
    if (this.input) {
      this.input.tabIndex = this.innerTabIndex(this.isDisabled);
    }
  }

  syncA11y (): void {
    const disabled = this.isDisabled;

    this.input.tabIndex = this.innerTabIndex(disabled);

    const [min, max] = this.bounds;

    this.input.setAttribute('aria-valuemin', String(min));
    this.input.setAttribute('aria-valuemax', String(max));
    this.input.setAttribute('aria-valuenow', this.input.value);
    this.input.setAttribute('aria-disabled', String(disabled));
    this.syncValueText();
  }

  syncValueText (): void {
    const text  = this.getAttribute('aria-valuetext');
    const inner = this.input.getAttribute('aria-valuetext');

    if (inner !== this.forwardedValueText) {
      this.forwardedValueText = null;
    }

    if (text === null) {
      if (this.forwardedValueText !== null) {
        this.input.removeAttribute('aria-valuetext');
        this.forwardedValueText = null;
      }
    } else if (inner !== text) {
      this.input.setAttribute('aria-valuetext', text);
      this.forwardedValueText = text;
    }
  }

  // Forwarded here, not through FORWARDED_ARIA, which every control shares
  override refreshAria (): void {
    super.refreshAria();

    if (this.input) {
      this.syncValueText();
    }
  }

  setFromClientX (clientX: number): void {
    const local = this.toLocal(clientX, 0);
    const half  = this.travel / 2 || 1;

    let fraction = clamp((local.x + half) / (half * 2), 0, 1);

    if (isRTL(this)) {
      fraction = 1 - fraction;
    }

    const [min, max] = this.bounds;

    this.input.value = String(min + fraction * (max - min));

    this.updateFromInput();
    emit(this, 'input');
  }

  setFromStep (direction: number, multiplier = 1): void {
    const [min, max] = this.bounds;
    const span       = max - min || 1;
    const parsedStep = parseFloat(this.input.step);
    const step       = Number.isFinite(parsedStep) && parsedStep > 0 ? parsedStep : span / 100;
    const current    = Number.isFinite(this.input.valueAsNumber) ? this.input.valueAsNumber : min;
    const next       = clamp(current + direction * step * multiplier, min, max);

    this.input.value = String(Number(next.toFixed(10)));

    this.updateFromInput();
    emit(this, 'input');
  }

  onKey (event: KeyboardEvent): void {
    let direction = horizontalStep(event.key, isRTL(this));

    if (direction === 0 && event.key === 'ArrowUp')   direction = 1;
    if (direction === 0 && event.key === 'ArrowDown') direction = -1;

    if (direction !== 0) {
      event.preventDefault();
      this.setFromStep(direction, event.shiftKey ? 10 : 1);
      emit(this, 'change');
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      this.input.value = String(this.bounds[event.key === 'Home' ? 0 : 1]);
      this.updateFromInput();
      emit(this, 'input');
      emit(this, 'change');
    }
  }

  onDown (event: PointerEvent): void {
    if (this.isDisabled || event.button !== 0 || !this.gesture.admit(event)) return;

    this.gesture.begin(event);
    this.internals.states.add('dragging');
    this.gesture.capture(this.track, event.pointerId);

    this.setFromClientX(event.clientX);

    if (!this.reducedMotion && this.thumbBody) {
      this.thumbBody.centerPop(1);
    }

    triggerHaptic();
  }

  onMove (event: PointerEvent): void {
    if (this.gesture.pointerId !== event.pointerId || this.gesture.lostRelease(event)) {
      return;
    }

    this.setFromClientX(event.clientX);
  }

  onUp (event: PointerEvent): void {
    this.gesture.endFor(event, 'commit');
  }

  onCancel (event: PointerEvent): void {
    this.gesture.endFor(event, 'cancel');
  }

  pressedInside (path: EventTarget[]): boolean {
    return path.includes(this.track);
  }

  endDrag (outcome: DragOutcome): void {
    this.gesture.end(outcome);
  }

  dragReleased (commit: boolean): void {
    this.internals.states.delete('dragging');
    this.thumbBody?.release(commit);
    this.requestFrame();
  }

  restoreValue (value: string): void {
    this.input.value = value;
    this.updateFromInput();
  }

  override waveTargets (): Array<{ body: DropletBody; cx: number }> {
    return this.thumbBody ? [{ body: this.thumbBody, cx: this.motion.x }] : [];
  }

  override frame (dt: number): boolean {
    const thumb = this.thumbBody;

    if (!thumb) {
      return false;
    }

    const motion  = this.motion;
    const accent = this.resolveColor(ACCENT_COLOR);

    const resting = motion.step(thumb, dt, this.dragging, this.motionGain, this.reducedMotion);

    this.glassHost?.stir(thumb, !resting || this.dragging);

    this.clearCanvas();
    this.paintTrackPass();

    this.paintBody(thumb, {
      fill:   accent,
      cx:     motion.x,
      scaleX: motion.scaleX,
      scaleY: motion.scaleY,
      ring:   this.focusRing(),
    });

    // After paint, since a custom paintTrack can wake the thumb with ripple()
    return !motion.resting(thumb) || this.dragging;
  }

  paintTrackPass (ctx: CanvasRenderingContext2D = this.ctx): void {
    const body = this.body;

    if (!this.canPaint || !body) {
      return;
    }

    const cx     = this.cssW / 2;
    const cy     = this.cssH / 2;
    const trackH = this.trackH || this.sizeConfig.track;

    if (this.glassHost && this.glassTrack(ctx, cx - this.trackW / 2, cy - trackH / 2, this.trackW, trackH, this.trackColor(), cx + this.originX(), cx + this.motion.x, this.resolveColor(ACCENT_COLOR))) {
      return;
    }

    if (this.trackPainterFailed) {
      return;
    }

    // The shipped paintTrack ignores points, so only an override pays for them
    const custom = this.paintTrack !== DropletSlider.prototype.paintTrack;

    // Canvas space, so frame.path lands on the track
    const points = custom ? body.getSurfacePoints().map((point) => {
      const projected = body.projectPoint(point);

      return { ...projected, x: projected.x + cx, y: projected.y + cy };
    }) : [];

    const frame = buildFrame({
      ctx,
      points,
      resting: body.isResting(),
      dpr:     this.dpr,
      width:   this.cssW,
      height:  this.cssH,
      tension: this.paintTension,
    });

    ctx.save();

    try {
      this.paintTrack(frame);
    } catch (error) {
      this.trackPainterFailed = true;
      console.error(`${LOG_PREFIX} painter error`, error);
    } finally {
      ctx.restore();
    }

    if (this.trackPainterFailed) {
      return;
    }

    this.shadeTrack(ctx, cx - this.trackW / 2, cy - trackH / 2, this.trackW, trackH, this.trackColor(), (target) => {
      if (this.trackPainterFailed) return;

      target.save();

      try {
        this.paintTrack(Object.freeze({ ...frame, ctx: target }));
      } catch (error) {
        this.trackPainterFailed = true;
        console.error(`${LOG_PREFIX} painter error`, error);
      } finally {
        target.restore();
      }
    }, () => [this.resolveColor(ACCENT_COLOR)]);
  }

  trackColor (): string {
    return this.resolveColor(TRACK_COLOR);
  }

  // Overridable painter slot; ctx is canvas space
  paintTrack (frame: PainterFrame): void {
    const trackH = this.trackH || this.sizeConfig.track;

    fillTrack(frame.ctx, frame.width / 2, frame.height / 2, this.trackW, trackH, this.trackColor(), this.resolveColor(ACCENT_COLOR), this.originX(), this.motion.x);
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (name === 'size') {
      canonicalizeSize(this);
    }

    if (this.input) {
      this.sync(name, this.getAttribute(name));
    }
  }

  sync (name: string, value: string | null): void {
    switch (name) {
      case 'value':
        this.endDrag('supersede');
        this.storedValue = value ?? '50';
        this.input.value = this.storedValue;
        break;

      case 'min':
        this.endDrag('supersede');
        this.input.min = value ?? '0';
        break;

      case 'max':
        this.endDrag('supersede');
        this.input.max = value ?? '100';
        break;

      case 'step':
        this.endDrag('supersede');
        this.input.step = value ?? '1';
        break;

      case 'label':
        this.syncLabel();
        break;

      case 'disabled':
        this.syncDisabled();
        break;

      case 'size':
        this.applyShape();
        break;

      case 'origin':
        this.requestFrame();
        break;
    }

    this.updateFromInput();
  }

  /** Gets or sets the current value. Setting it updates the thumb position, ARIA attributes, and the form value. */
  get value (): string {
    return this.input ? this.input.value : this.getAttribute('value') || this.storedValue || '50';
  }

  set value (v: string) {
    this.endDrag('supersede');
    this.storedValue = String(v);

    if (this.input) {
      this.input.value = this.storedValue;
      this.updateFromInput();
    }
  }

  /** Reflects the `origin` attribute. Reading returns `start`, `center`, `end`, or a numeric string, or `start` for any other text. Setting a string or number writes the attribute, and `null` removes it. */
  get origin (): string {
    const raw = (this.getAttribute('origin') ?? '').trim().toLowerCase();

    if (raw === 'center' || raw === 'end') {
      return raw;
    }

    return raw !== '' && Number.isFinite(Number(raw)) ? String(Number(raw)) : 'start';
  }

  set origin (value: string | number | null) {
    if (value === null || value === undefined) {
      this.removeAttribute('origin');
    } else {
      this.setAttribute('origin', String(value));
    }
  }

  /** Moves focus to the hidden native range input, which is the keyboard target. */
  override focus (options?: FocusOptions): void {
    this.input?.focus(options);
  }

  override formAnchor (): HTMLElement | null {
    return this.input ?? null;
  }

  override formReset (): void {
    this.value = this.getAttribute('value') ?? '50';
  }

  override formRestore (state: RestoreState): void {
    if (typeof state === 'string') {
      this.value = state;
    }
  }

  override syncDisabled (): void {
    if (!this.input) {
      return;
    }

    this.input.disabled = this.isDisabled;
    if (this.isDisabled) this.endDrag('cancel');
    this.syncA11y();
  }

  // The base resets only the surface painter's flag
  override connectedCallback (): void {
    this.trackPainterFailed = false;

    super.connectedCallback();
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();
    this.endDrag('cancel');
  }

}

// HTML's valid floating-point number, the only min and max a native range accepts
const FLOAT = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function parseBound (raw: string, fallback: number): number {
  const value = FLOAT.test(raw) ? Number(raw) : NaN;

  return Number.isFinite(value) ? value : fallback;
}

export function defineSlider (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.slider, DropletSlider]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-slider': DropletSlider;
  }
}
