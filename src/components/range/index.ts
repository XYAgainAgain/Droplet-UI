// Two role="slider" knobs carry focus and ARIA over the painted thumbs; submits "low,high"

import { DropletElement }     from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { FormControl }        from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import type { Shape }       from '../../element/index.js';
import { ACCENT_COLOR, TRACK_COLOR } from '../../element/thumb.js';
import { fillTrack }            from '../../element/thumb.js';
import { LEGACY_THUMB_CONFIG, THUMB_CONFIG } from '../../element/thumb.js';
import { ThumbDrag, ThumbMotion } from '../../element/thumb.js';
import { thumbSizeKey, thumbSizes, thumbTravel, trackShape } from '../../element/thumb.js';
import type { DragHost, DragOutcome, ThumbSize } from '../../element/thumb.js';

import { DropletBody }        from '../../core/index.js';

import { canonicalizeSize } from '../../utilities/index.js';
import { clamp }            from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { horizontalStep }   from '../../utilities/index.js';
import { isRTL }            from '../../utilities/index.js';
import { numberAttribute }  from '../../utilities/index.js';
import type { Size }        from '../../utilities/index.js';
import { triggerHaptic }    from '../../utilities/index.js';

import { variantColors }    from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import rangeStyles          from './range.css?inline';

type ThumbIndex = 0 | 1;

function decimals (n: number): number {
  const [mantissa = '', exponent = '0'] = String(n).toLowerCase().split('e');

  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent));
}

// Mirrors range.css
const RANGE_SIZES = thumbSizes(220, 260, 320);

/**
 * A dual-thumb range slider that selects a low-to-high interval.
 *
 * @element droplet-range
 *
 * @attr {number} low - Lower selected value. The control clamps it to `[min, max]`, snaps it to the step grid, and keeps it at or below `high`. Defaults to `min`.
 * @attr {number} high - Upper selected value. The control clamps it to `[min, max]`, snaps it to the step grid, and keeps it at or above `low`. Defaults to `max`.
 * @attr {number} [min=0] - Lower bound of the whole range. Changing it live re-clamps the current `low` and `high` values.
 * @attr {number} [max=100] - Upper bound of the whole range. Changing it live re-clamps the current `low` and `high` values.
 * @attr {number|"any"} [step=1] - Step increment from `min`. Drags, keyboard steps, and `low` and `high` values land on this grid like a native range. `step="any"` disables snapping so drags stay continuous. A non-positive or invalid step acts as `1`.
 * @attr {string} label - Accessible name prefix for the two knobs. With `label="Price"`, they announce as `"Price minimum"` and `"Price maximum"`. Without it, they announce as `"Minimum"` and `"Maximum"`.
 * @attr {string} aria-valuetext - Text both knobs announce in place of their numbers. The control forwards it to each knob, so update it as the values change. Without it or a per-thumb attribute, each knob announces its number.
 * @attr {string} low-valuetext - Text the minimum knob announces in place of its number, such as `"$120"`. It overrides `aria-valuetext`. Update it on `input`. It names the knob, not the `low` attribute: when `low` exceeds `high`, the bounds swap, so describe the sorted values.
 * @attr {string} high-valuetext - Text the maximum knob announces in place of its number. It overrides `aria-valuetext`. Update it on `input`. Like `low-valuetext`, it names the knob.
 * @attr {string} name - Form field name. The form-associated element submits its value as `"low,high"`.
 * @attr {boolean} [disabled=false] - Disables the control at 50% opacity and blocks pointer events. The knobs leave the tab order and gain `aria-disabled`.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale: 220×30, 260×36, or 320×44 host, 9/12/14 px track, and 24/28/34 px knobs. `--droplet-range-width` overrides the width. The control accepts `sm`, `md`, and `lg` and rewrites them in place.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Accent hue for the interval fill and thumbs from theme tokens so dark mode adapts. Without a variant, the control uses the theme's `--droplet-color-background-accent`.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attr {"none"} idle - Has no effect because this control has no resting ripple, flare, or drift under any feel. The control accepts it so shared markup and scopes stay valid. The thumbs still carry waves from `ripple()`.
 *
 * @fires {CustomEvent<null>} input - Fires continuously as either bound changes from dragging or keyboard stepping. It bubbles and crosses shadow boundaries. Read `element.value` for the `"low,high"` string.
 * @fires {CustomEvent<null>} change - Fires on pointer release after a drag or after each keyboard step. A canceled drag restores the starting values. It fires `input` only when that changes the value, and never fires `change`. It bubbles and crosses shadow boundaries.
 * @fires {CustomEvent<{ tier: string | null, quality: string, lensScale: number, reason: string }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame after paint. The glass guard can lower the quality and the lens scale. `renderingTier` describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart wrap - Positioning container spanning the host.
 * @csspart track - Drag-surface strip aligned with the painted track. It sets `touch-action: none` and extends the pointer target to 24 px tall. Pressing it grabs the nearest knob.
 * @csspart knob - Two invisible `role="slider"` grab/focus targets over the painted thumbs, one per bound in low/high order.
 * @csspart droplet - Canvas from `DropletElement` that paints the track, interval fill, and thumbs.
 *
 * @cssprop [--droplet-accent] - Selected-interval fill and thumb color.
 * @cssprop [--droplet-track] - Empty-track color.
 * @cssprop [--droplet-range-width] - Host width, inherited from any ancestor. Default by size: 220px, 260px, or 320px.
 */
export class DropletRange extends FormControl(DropletElement) implements DragHost {

  static define (options?: DefineOptions): DefineResult {
    return defineRange(options);
  }

  static override usesResolver = true;

  static override textOnFill = false;

  static formAssociated = true;

  override internals: ElementInternals;

  track!: HTMLElement;
  knobs!: HTMLElement[];
  thumbs: [DropletBody, DropletBody] | null = null;
  val: [number, number] = [0, 100];

  motion: [ThumbMotion, ThumbMotion] = [new ThumbMotion(), new ThumbMotion()];
  gesture = new ThumbDrag(this, true);

  active: ThumbIndex = 1;
  drag: ThumbIndex | null = null;
  trackW = 0;
  trackH = 0;

  static get observedAttributes (): string[] {
    return ['min', 'max', 'step', 'low', 'high', 'label', 'disabled', 'size', 'low-valuetext', 'high-valuetext', 'aria-valuetext', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  override styles (): string {
    return rangeStyles + variantColors({ color: '--droplet-accent' });
  }

  override content (): string {
    return `
      <div class="wrap" part="wrap">
        <span class="track" part="track" data-droplet-box aria-hidden="true"></span>
        <span class="knob" part="knob" data-k="0" role="slider" tabindex="0"></span>
        <span class="knob" part="knob" data-k="1" role="slider" tabindex="0"></span>
      </div>`;
  }

  override shape (width: number, height: number): Shape {
    return trackShape(width, height, this.sizeConfig.track);
  }

  get sizeKey (): Size {
    return thumbSizeKey(this);
  }

  get sizeConfig (): ThumbSize {
    return RANGE_SIZES[this.sizeKey];
  }

  get min (): number {
    return numberAttribute(this, 'min', 0);
  }

  get max (): number {
    return numberAttribute(this, 'max', 100);
  }

  get step (): number {
    const step = numberAttribute(this, 'step', 1);

    return step > 0 ? step : 1;
  }

  get travel (): number {
    return thumbTravel(this.trackW, this.sizeConfig.thumb);
  }

  get pointerId (): number | null {
    return this.gesture.pointerId;
  }

  override onBuilt (): void {
    this.track = this.shadowRoot!.querySelector('.track')!;
    this.knobs = [...this.shadowRoot!.querySelectorAll<HTMLElement>('.knob')];

    this.val = [
      numberAttribute(this, 'low', this.min),
      numberAttribute(this, 'high', this.max),
    ];
    this.normalizeValues();

    this.track.addEventListener('pointerdown',        this);
    this.track.addEventListener('lostpointercapture', this);

    for (const knob of this.knobs) {
      knob.addEventListener('pointerdown', this);
      knob.addEventListener('lostpointercapture', this);
      knob.addEventListener('keydown',     this);
      knob.addEventListener('focus',       this);
      knob.addEventListener('blur',        this);
    }

    this.syncValueState();
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    this.endDrag('cancel');
  }

  handleEvent (event: Event): void {
    switch (event.type) {
      case 'pointerdown':         this.down(event as PointerEvent, this.knobIndex(event)); break;
      case 'pointermove':         this.move(event as PointerEvent);                       break;
      case 'pointerup':           this.up(event as PointerEvent);                         break;
      case 'pointercancel':       this.cancel(event as PointerEvent);                     break;
      case 'lostpointercapture':
        if (event.currentTarget === this.gesture.captor) this.cancel(event as PointerEvent);
        break;
      case 'keydown':            this.key(event as KeyboardEvent, this.knobIndex(event)); break;
      case 'focus':              this.focusKnob(event as FocusEvent);                     break;
      case 'blur':               this.blurKnob();                                         break;
    }
  }

  knobIndex (event: Event): ThumbIndex | null {
    const index = (event.currentTarget as HTMLElement | null)?.dataset?.k;

    return index === '0' ? 0 : index === '1' ? 1 : null;
  }

  override onShape (): void {
    this.trackW = this.body ? this.body.width : this.getBoundingClientRect().width;
    this.trackH = this.body ? this.body.height : this.sizeConfig.track;

    const size = this.sizeConfig.thumb;

    if (!this.thumbs) {
      this.thumbs = [
        this.createBody({ width: size, height: size, radius: size / 2 }, THUMB_CONFIG, LEGACY_THUMB_CONFIG),
        this.createBody({ width: size, height: size, radius: size / 2 }, THUMB_CONFIG, LEGACY_THUMB_CONFIG),
      ];
    } else {
      this.thumbs.forEach((thumb) => thumb.resize(size, size, size / 2));
    }

    this.retarget();
    this.motion.forEach((motion) => motion.snap());

    this.reflectKnobs();
    this.syncA11y();
    this.requestFrame();
  }

  fraction (value: number): number {
    return (value - this.min) / ((this.max - this.min) || 1);
  }

  // Offset from the track center, + toward the inline end
  logicalX (value: number): number {
    return -this.travel / 2 + this.fraction(value) * this.travel;
  }

  // Physical canvas x, mirrored in RTL
  valToX (value: number): number {
    const x = this.logicalX(value);

    return isRTL(this) ? -x : x;
  }

  xToVal (x: number): number {
    const half = this.travel / 2 || 1;

    let fraction = clamp((x + half) / (half * 2), 0, 1);

    if (isRTL(this)) {
      fraction = 1 - fraction;
    }

    return this.snap(this.min + fraction * (this.max - this.min));
  }

  get stepAny (): boolean {
    return this.getAttribute('step')?.trim().toLowerCase() === 'any';
  }

  snap (value: number): number {
    return this.stepAny ? clamp(value, this.min, this.max) : this.snapToGrid(value);
  }

  // Native range sanitization: the nearest step from min, ties upward, never past the top step
  snapToGrid (value: number): number {
    const min   = this.min;
    const step  = this.step;
    const index = clamp(Math.round((value - min) / step + 1e-9), 0, this.lastStep);

    return this.onGrid(index);
  }

  // Where a double can't resolve one step at the grid's magnitude, index arithmetic can land past max
  onGrid (index: number): number {
    return Math.min(this.gridValue(index), Math.max(this.min, this.max));
  }

  // Rounded to the decimals of min and step, as native does
  gridValue (index: number): number {
    if (index === 0) {
      return this.min;
    }

    const digits = Math.min(100, Math.max(decimals(this.min), decimals(this.step)));

    return Number((this.min + index * this.step).toFixed(digits));
  }

  // The index of the highest step that fits within max; epsilon absorbs float division error
  get lastStep (): number {
    const last = Math.max(0, Math.floor((this.max - this.min) / this.step + 1e-9));

    return last > 0 && this.gridValue(last) > this.max ? last - 1 : last;
  }

  // Where a native range stops
  get topValue (): number {
    return this.stepAny ? Math.max(this.min, this.max) : this.onGrid(this.lastStep);
  }

  normalizeValues (): void {
    const low  = Number.isFinite(this.val?.[0]) ? this.val[0] : this.min;
    const high = Number.isFinite(this.val?.[1]) ? this.val[1] : this.max;

    this.val = [this.snap(Math.min(low, high)), this.snap(Math.max(low, high))];
  }

  syncValueState (): void {
    if (!this.val) {
      return;
    }

    this.normalizeValues();

    if (!this.canPaint) this.trackW = this.jellyBox().width;

    this.retarget();
    this.reflectUnpaintedKnobs();

    this.syncA11y();
    this.syncFormValue();
    this.requestFrame();
  }

  setVal (i: ThumbIndex, value: number, fromUser = false): void {
    if (!Number.isFinite(value)) {
      return;
    }

    if (!fromUser) this.endDrag('supersede');

    value = this.snap(value);
    value = i === 0 ? Math.min(value, this.val[1]) : Math.max(value, this.val[0]);

    if (value === this.val[i]) {
      return;
    }

    this.val[i]           = value;
    this.motion[i].target = this.valToX(value);
    this.active           = i;

    this.reflectUnpaintedKnobs();
    this.syncA11y();
    this.syncFormValue();

    if (fromUser) {
      emit(this, 'input');
    }

    this.requestFrame();
  }

  retarget (): void {
    this.motion.forEach((motion, i) => { motion.target = this.valToX(this.val[i]!); });
  }

  reflectUnpaintedKnobs (): void {
    if (!this.canPaint) {
      this.motion.forEach((motion) => { motion.x = motion.target; });
      this.reflectKnobs();
    }
  }

  reflectKnobs (): void {
    if (!this.knobs || !Number.isFinite(this.trackW)) {
      return;
    }

    const thumb = this.sizeConfig.thumb;
    const sign  = isRTL(this) ? -1 : 1;

    this.knobs.forEach((knob, i) => {
      const center = this.trackW / 2 + this.motion[i]!.x * sign;

      knob.style.insetInlineStart = `${center - thumb / 2}px`;
    });
  }

  override syncTabStops (): void {
    const tab = this.innerTabIndex(this.isDisabled);

    for (const knob of this.knobs ?? []) {
      knob.tabIndex = tab;
    }
  }

  syncA11y (): void {
    if (!this.knobs) {
      return;
    }

    const disabled = this.isDisabled;
    const label    = this.getAttribute('label') || this.hostName();

    const tab      = this.innerTabIndex(disabled);
    const shared   = this.getAttribute('aria-valuetext');

    this.knobs.forEach((knob, i) => {
      const name = i === 0 ? 'Minimum' : 'Maximum';

      knob.tabIndex = tab;

      knob.setAttribute('aria-label',     label ? `${label} ${name.toLowerCase()}` : name);
      // Each thumb stops at the other, per the APG multi-thumb slider
      knob.setAttribute('aria-valuemin',  String(i === 0 ? this.min : this.val[0]));
      knob.setAttribute('aria-valuemax',  String(i === 0 ? this.val[1] : this.max));
      knob.setAttribute('aria-valuenow',  String(this.val[i]));
      knob.setAttribute('aria-valuetext', this.getAttribute(i === 0 ? 'low-valuetext' : 'high-valuetext') ?? shared ?? String(this.val[i]));
      knob.setAttribute('aria-disabled',  String(disabled));
    });
  }

  syncFormValue (): void {
    this.internals.setFormValue(this.val.join(','));
  }

  nearest (x: number): ThumbIndex {
    return Math.abs(x - this.motion[0].x) <= Math.abs(x - this.motion[1].x) ? 0 : 1;
  }

  down (event: PointerEvent, forced: ThumbIndex | null): void {
    if (this.isDisabled || event.button !== 0 || !this.gesture.admit(event)) return;

    const local = this.toLocal(event.clientX, 0);
    const drag  = forced != null ? forced : this.nearest(local.x);

    // Bound first, so an input handler that disconnects the host can unbind
    this.gesture.begin(event);
    this.drag   = drag;
    this.active = drag;

    this.focus({ preventScroll: true });

    // A focus handler may have removed or disabled the host, ending this drag
    if (!this.isConnected || this.isDisabled || this.drag !== drag || this.pointerId !== event.pointerId) {
      return;
    }

    this.gesture.capture(event.currentTarget as HTMLElement, event.pointerId);

    if (!this.reducedMotion) {
      this.thumbs?.[drag]?.centerPop(1);
    }

    this.setVal(drag, this.xToVal(local.x), true);
    this.requestFrame();
    triggerHaptic();
  }

  move (event: PointerEvent): void {
    const drag = this.drag;

    if (drag == null || this.pointerId !== event.pointerId || this.isDisabled || this.gesture.lostRelease(event)) {
      return;
    }

    const local = this.toLocal(event.clientX, 0);

    this.setVal(drag, this.xToVal(local.x), true);
  }

  up (event: PointerEvent): void {
    this.gesture.endFor(event, 'commit');
  }

  cancel (event: PointerEvent): void {
    this.gesture.endFor(event, 'cancel');
  }

  pressedInside (path: EventTarget[]): boolean {
    return path.includes(this.track) || this.knobs.some((knob) => path.includes(knob));
  }

  endDrag (outcome: DragOutcome): void {
    this.gesture.end(outcome);
  }

  dragReleased (commit: boolean): void {
    if (this.drag != null) this.thumbs?.[this.drag]?.release(commit);

    this.drag = null;
    this.requestFrame();
  }

  restoreValue (value: string): void {
    this.val = value.split(',').map(Number) as [number, number];
    this.syncValueState();
  }

  key (event: KeyboardEvent, i: ThumbIndex | null): void {
    if (i == null || this.isDisabled) {
      return;
    }

    const step = this.step * (event.shiftKey ? 10 : 1);

    let delta = horizontalStep(event.key, isRTL(this)) * step;

    if (delta === 0 && event.key === 'ArrowUp')   delta = step;
    if (delta === 0 && event.key === 'ArrowDown') delta = -step;
    // Pages by ×10, matching droplet-slider's native range
    if (event.key === 'PageUp')   delta = this.step * 10;
    if (event.key === 'PageDown') delta = -this.step * 10;

    let next: number;

    if (delta !== 0) {
      next = Math.min(this.val[i] + delta, this.topValue);
    } else if (event.key === 'Home') {
      next = this.min;
    } else if (event.key === 'End') {
      next = this.topValue;
    } else {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    this.setVal(i, next, true);
    emit(this, 'change');
  }

  focusKnob (event: FocusEvent): void {
    const knob = event.currentTarget as HTMLElement;
    const index = this.knobIndex(event);

    if (index === null) {
      return;
    }

    this.focusVisible = knob.matches(':focus-visible');
    this.active       = index;

    this.requestFrame();
  }

  blurKnob (): void {
    this.focusVisible = false;

    this.requestFrame();
  }

  override waveTargets (): Array<{ body: DropletBody; cx: number }> {
    return this.thumbs ? this.thumbs.map((body, i) => ({ body, cx: this.motion[i]!.x })) : [];
  }

  override frame (dt: number): boolean {
    const thumbs = this.thumbs;

    if (!thumbs) {
      return false;
    }

    const cx     = this.cssW / 2;
    const cy     = this.cssH / 2;
    const tW     = this.trackW;
    const trackH = this.trackH || this.sizeConfig.track;
    const track  = this.resolveColor(TRACK_COLOR);
    const accent = this.resolveColor(ACCENT_COLOR);
    const motion = this.motion;

    const [previousLow, previousHigh] = [motion[0].x, motion[1].x];
    let settled = true;

    for (const i of [0, 1] as const) {
      const resting = motion[i].step(thumbs[i], dt, this.drag === i, this.motionGain, this.reducedMotion);

      this.glassHost?.stir(thumbs[i], !resting || this.drag === i);
      if (!resting) settled = false;
    }

    if (motion[0].x !== previousLow || motion[1].x !== previousHigh) this.reflectKnobs();
    this.clearCanvas();

    const paintTrack = (target: CanvasRenderingContext2D): void => {
      target.save();
      fillTrack(target, cx, cy, tW, trackH, track, accent, motion[0].x, motion[1].x);
      target.restore();
    };

    if (!this.glassTrack(this.ctx, cx - tW / 2, cy - trackH / 2, tW, trackH, track, cx + motion[0].x, cx + motion[1].x, accent)) {
      paintTrack(this.ctx);
      this.shadeTrack(this.ctx, cx - tW / 2, cy - trackH / 2, tW, trackH, track, paintTrack, () => [accent]);
    }

    for (const i of [0, 1] as const) {
      this.paintBody(thumbs[i], {
        fill:    accent,
        cx:      motion[i].x,
        scaleX:  motion[i].scaleX,
        scaleY:  motion[i].scaleY,
        easeKey: `thumb${i}`,
        ring:    this.active === i ? this.focusRing() : null,
      });
    }

    return !settled || this.drag != null;
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (name === 'size') {
      canonicalizeSize(this);
    }

    if (this.knobs) {
      this.sync(name);
    }
  }

  sync (name: string): void {
    switch (name) {
      case 'low':
        this.endDrag('supersede');
        this.val[0] = numberAttribute(this, 'low', this.min);
        this.syncValueState();
        break;

      case 'high':
        this.endDrag('supersede');
        this.val[1] = numberAttribute(this, 'high', this.max);
        this.syncValueState();
        break;

      case 'min':
      case 'max':
      case 'step':
        this.endDrag('supersede');
        this.syncValueState();
        break;

      case 'label':
      case 'low-valuetext':
      case 'high-valuetext':
        this.syncA11y();
        break;

      case 'disabled':
        this.syncDisabled();
        break;

      case 'size':
        this.applyShape();
        break;
    }
  }

  /** Read-only current interval serialized as `"low,high"`. Set values through the `low` and `high` attributes. */
  get value (): string {
    return this.val.join(',');
  }

  /** Moves focus to the active knob, which is the most recently focused or dragged knob and starts on the high knob. */
  override focus (options?: FocusOptions): void {
    this.knobs?.[this.active]?.focus(options);
  }

  override formAnchor (): HTMLElement | null {
    return this.knobs?.[this.active] ?? null;
  }

  // Both knobs carry host aria-*; the host's name prefixes Minimum and Maximum
  override refreshAria (): void {
    const forwarded = new Set(this.forwardedAria);

    for (const knob of this.knobs ?? []) {
      this.forwardedAria = new Set(forwarded);
      this.forwardAriaTo(knob, ['aria-label', 'aria-labelledby']);
    }

    this.syncA11y();
  }

  hostName (): string {
    const root = this.getRootNode() as Document | ShadowRoot;
    const ids  = this.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
    const text = (nodes: (Element | null | undefined)[]): string => nodes.map((node) => node?.textContent?.trim() ?? '').filter(Boolean).join(' ');

    return text(ids.map((id) => root.getElementById?.(id)))
      || this.getAttribute('aria-label')?.trim()
      || text(Array.from(this.internals?.labels ?? []) as Element[]);
  }

  // The low and high attributes are the authored defaults
  override formReset (): void {
    this.endDrag('supersede');
    this.val[0] = numberAttribute(this, 'low', this.min);
    this.val[1] = numberAttribute(this, 'high', this.max);
    this.syncValueState();
  }

  override formRestore (state: RestoreState): void {
    const [low, high] = typeof state === 'string' ? state.split(',').map(Number) : [];

    if (Number.isFinite(low) && Number.isFinite(high)) {
      this.endDrag('supersede');
      this.val[0] = low!;
      this.val[1] = high!;
      this.syncValueState();
    }
  }

  override syncDisabled (): void {
    if (this.isDisabled) {
      this.endDrag('cancel');
    }

    this.syncA11y();
  }

}

export function defineRange (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.range, DropletRange]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-range': DropletRange;
  }
}
