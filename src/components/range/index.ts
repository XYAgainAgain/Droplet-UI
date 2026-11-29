// Two role="slider" knobs carry focus and ARIA over the painted thumbs; submits "low,high"

import { DropletElement }     from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { FormControl }        from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import type { Shape }       from '../../element/index.js';

import { DropletBody }        from '../../core/index.js';
import type { DropletConfig } from '../../core/index.js';

import { canonicalizeSize } from '../../utilities/index.js';
import { clamp }            from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { horizontalStep }   from '../../utilities/index.js';
import { isRTL }            from '../../utilities/index.js';
import { numberAttribute }  from '../../utilities/index.js';
import type { Size }        from '../../utilities/index.js';
import { triggerHaptic }    from '../../utilities/index.js';
import { integrateSpring }  from '../../utilities/index.js';
import { calmDamping }      from '../../utilities/index.js';

import { PALETTE }          from '../../theme/index.js';
import { variantColors }    from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import rangeStyles          from './range.css?inline';

interface RangeSize {
  width: number;
  height: number;
  thumb: number;
  track: number;
}

type ThumbIndex = 0 | 1;

function decimals (n: number): number {
  const [mantissa = '', exponent = '0'] = String(n).toLowerCase().split('e');

  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent));
}

// px, mirroring range.css
const RANGE_SIZES: Record<Size, RangeSize> = {
  small:  { width: 220, height: 30, thumb: 24, track: 9 },
  medium: { width: 260, height: 36, thumb: 28, track: 12 },
  large:  { width: 320, height: 44, thumb: 34, track: 14 },
};

const LEGACY_THUMB_CONFIG: Partial<DropletConfig> = {
  membraneSpring:          82,
  membraneDamping:         14,
  waveCoupling:            170,
  pressure:                700,
  volumeCorrection:        0.14,
  insideLocalBulgeImpulse: 330,
  rippleWidth:             10,
};

// Mirrors THUMB_CONFIG in slider/index.ts
const THUMB_CONFIG: Partial<DropletConfig> = { ...LEGACY_THUMB_CONFIG, maxBulge: 20.31 };

/**
 * A dual-thumb range slider that selects a low-to-high interval.
 *
 * @element droplet-range
 *
 * @attr {number} low - Lower bound of the selection.
 * @attr {number} high - Upper bound of the selection.
 * @attr {number} min - Minimum value. Default: 0.
 * @attr {number} max - Maximum value. Default: 100.
 * @attr {number} step - Step increment. Default: 1.
 * @attr {string} label - Accessible name for the control.
 * @attr {string} aria-valuetext - Spoken in place of the number on both thumbs. The control forwards it to each thumb, so update it when the values change.
 * @attr {string} low-valuetext - Spoken in place of the minimum thumb's number. Overrides `aria-valuetext`. It names the thumb, so describe the sorted values when low > high swaps the bounds.
 * @attr {string} high-valuetext - Spoken in place of the maximum thumb's number. Overrides `aria-valuetext`. It names the thumb, as `low-valuetext` does.
 * @attr {string} name - Form field name submitted with the value.
 * @attr {boolean} disabled - Disables the control and removes it from the tab order.
 * @attr {"small"|"medium"|"large"} size - Control size.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Accent fill hue.
 * @attr {string} color - Any CSS color for the fill or accent. Overrides `intent` and `variant`. Text or a mark on it turns white or near-black, whichever reads better.
 * @attr {"accent"|"neutral"|"info"|"success"|"warning"|"danger"|"highlight"} intent - Semantic color role, not an ARIA role. Overrides `variant`.
 * @attr {string} feel - The registered feel preset that drives the physics. Inherits from a `data-droplet-feel` scope. On the feel knobs, 0.5 is neutral and an unset knob keeps the preset's value.
 * @attr {"low"|"medium"|"high"} quality - Caps the cost of the physics. Also accepts `med`, `lo`, and `hi`. Inherits from a `data-droplet-quality` scope.
 * @attr {string} material - The registered material preset: "matte" (default) or "gloss" (Experimental). Inherits from a `data-droplet-material` scope.
 * @attr {number} gloss - Sheen sharpness for a lit material, 0–1 (Experimental). Default: the material's sharpness.
 * @attr {number} softness - Feel knob, 0–1: how far the surface moves under a press. 0 is almost rigid, and 1 moves twice as far.
 * @attr {number} bounce - Feel knob, 0–1: how long the surface wobbles before it settles. 0 does not wobble, 0.5 rings about twice, and 1 rings several times.
 * @attr {number} viscosity - Feel knob, 0–1: how thick and slow the motion is. 0 is thin and quick, and 1 is thick and slow. A held press keeps its depth.
 * @attr {number} spread - Feel knob, 0–1: how wide a press reaches and how far a rim wave travels. At 0 the press is narrow and its wave stops within one lap. 1 travels the farthest.
 * @attr {number} depth - Feel knob, 0–1: how far a press pushes the surface back and tips it toward the pointer. 0 barely moves it, and 1 moves it twice as far.
 * @attr {number} intensity - Feel knob, 0–1: the strength of every push the surface takes. 0 is barely perceptible, and 1 is about twice as strong.
 * @attr {"none"} idle - Has no effect: this control has no resting motion under any feel. It exists so that controls can share markup.
 *
 * @fires input - Continuously while a bound changes.
 * @fires change - When a bound is committed.
 *
 * @csspart wrap - The positioning wrapper.
 * @csspart track - The track surface.
 * @csspart knob - Each draggable knob.
 *
 * @cssprop [--droplet-accent] - Selected-interval fill and thumb color.
 * @cssprop [--droplet-track] - Empty-track color.
 * @cssprop [--droplet-range-width] - Host width, inherited from any ancestor. Default by size: 220px, 260px, or 320px.
 */
export class DropletRange extends FormControl(DropletElement) implements EventListenerObject {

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

  x: [number, number] = [0, 0];
  xVelocity: [number, number] = [0, 0];
  target: [number, number] = [0, 0];
  pressScale: [number, number] = [1, 1];
  pressScaleVelocity: [number, number] = [0, 0];

  active: ThumbIndex = 1;
  drag: ThumbIndex | null = null;
  pointerId: number | null = null;
  pointerType = '';
  captor: HTMLElement | null = null;
  dragStart = '';
  // The press down() handled, which bubbles on to the window listener
  pressEvent: Event | null = null;
  windowBound = false;
  boundDocument: Document | null = null;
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

  // The base body is the track capsule; the thumbs ride on top
  override shape (width: number, height: number): Shape {
    const trackH = height || this.sizeConfig.track;

    return { width, height: trackH, radius: trackH / 2 };
  }

  get sizeKey (): Size {
    const size = (this.getAttribute('size') || 'medium').toLowerCase();

    return size === 'small' || size === 'large' ? size : 'medium';
  }

  get sizeConfig (): RangeSize {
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

  // px
  get travel (): number {
    return Math.max(0, this.trackW - this.sizeConfig.thumb);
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

    this.syncA11y();
    this.syncFormValue();
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    this.endDrag(false);
    this.unbindWindow();
  }

  handleEvent (event: Event): void {
    const onWindow = event.currentTarget === window;

    switch (event.type) {
      case 'pointerdown':
        if (!onWindow) {
          this.pressEvent = event;
          this.down(event as PointerEvent, this.knobIndex(event));

          if (!this.windowBound) {
            this.pressEvent = null;
          }
        } else if (event === this.pressEvent) {
          this.pressEvent = null;
        } else if (this.isStalePress(event as PointerEvent)) {
          this.abandonDrag();
        }
        break;
      case 'pointermove':        this.move(event as PointerEvent);                        break;
      case 'pointerup':
      case 'pointercancel':      this.up(event as PointerEvent);                          break;
      case 'lostpointercapture': this.lostCapture(event as PointerEvent);                 break;
      case 'keydown':            this.key(event as KeyboardEvent, this.knobIndex(event)); break;
      case 'focus':              this.focusKnob(event as FocusEvent);                     break;
      case 'blur':               if (onWindow) this.abandonDrag(); else this.blurKnob();  break;
      case 'visibilitychange':   if (this.boundDocument?.hidden) this.abandonDrag();      break;
    }
  }

  knobIndex (event: Event): ThumbIndex | null {
    const index = (event.currentTarget as HTMLElement | null)?.dataset?.k;

    return index === '0' ? 0 : index === '1' ? 1 : null;
  }

  override legacyProfile (profile: Partial<DropletConfig>): Partial<DropletConfig> {
    return profile === THUMB_CONFIG ? LEGACY_THUMB_CONFIG : profile;
  }

  override onShape (): void {
    this.trackW = this.body ? this.body.width : this.getBoundingClientRect().width;
    this.trackH = this.body ? this.body.height : this.sizeConfig.track;

    const size = this.sizeConfig.thumb;

    if (!this.thumbs) {
      this.thumbs = [
        this.createBody({ width: size, height: size, radius: size / 2 }, THUMB_CONFIG),
        this.createBody({ width: size, height: size, radius: size / 2 }, THUMB_CONFIG),
      ];
    } else {
      this.thumbs.forEach((thumb) => thumb.resize(size, size, size / 2));
    }

    this.target    = [this.valToX(this.val[0]), this.valToX(this.val[1])];
    this.x         = [...this.target];
    this.xVelocity = [0, 0];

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

    if (this.body) {
      this.target = [this.valToX(this.val[0]), this.valToX(this.val[1])];
    }

    this.reflectKnobs();
    this.syncA11y();
    this.syncFormValue();
    this.requestFrame();
  }

  setVal (i: ThumbIndex, value: number, fromUser = false): void {
    if (!Number.isFinite(value)) {
      return;
    }

    value = this.snap(value);
    value = i === 0 ? Math.min(value, this.val[1]) : Math.max(value, this.val[0]);

    if (value === this.val[i]) {
      return;
    }

    this.val[i]    = value;
    this.target[i] = this.valToX(value);
    this.active    = i;

    this.reflectKnobs();
    this.syncA11y();
    this.syncFormValue();

    if (fromUser) {
      emit(this, 'input');
    }

    this.requestFrame();
  }

  reflectKnobs (): void {
    if (!this.knobs || !Number.isFinite(this.trackW)) {
      return;
    }

    const thumb = this.sizeConfig.thumb;

    this.knobs.forEach((knob, i) => {
      const value = this.val[i];

      if (value === undefined) {
        return;
      }

      const center = this.trackW / 2 + this.logicalX(value);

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
    return Math.abs(x - this.valToX(this.val[0])) <= Math.abs(x - this.valToX(this.val[1])) ? 0 : 1;
  }

  bindWindow (): void {
    if (this.windowBound) {
      return;
    }

    this.windowBound = true;

    this.boundDocument = this.ownerDocument;

    window.addEventListener('pointerdown',   this);
    window.addEventListener('pointermove',   this);
    window.addEventListener('pointerup',     this);
    window.addEventListener('pointercancel', this);
    window.addEventListener('blur',          this);
    this.boundDocument.addEventListener('visibilitychange', this);
  }

  unbindWindow (): void {
    if (!this.windowBound) {
      return;
    }

    this.windowBound = false;

    window.removeEventListener('pointerdown',   this);
    window.removeEventListener('pointermove',   this);
    window.removeEventListener('pointerup',     this);
    window.removeEventListener('pointercancel', this);
    window.removeEventListener('blur',          this);
    this.boundDocument?.removeEventListener('visibilitychange', this);
    this.boundDocument = null;
  }

  // Only one primary pointer per type is down at once, so a new one means the dragging pointer lifted unseen
  isStalePress (event: PointerEvent): boolean {
    return this.drag != null && (event.pointerId === this.pointerId || (event.isPrimary && event.pointerType === this.pointerType));
  }

  down (event: PointerEvent, forced: ThumbIndex | null): void {
    if (this.isDisabled) {
      return;
    }

    if (this.drag != null) {
      if (!this.isStalePress(event)) {
        return;
      }

      this.abandonDrag();

      // A change handler may have removed or disabled the host, or started a drag
      if (!this.isConnected || this.isDisabled || this.drag != null) {
        return;
      }
    }

    this.dragStart = this.value;

    const local = this.toLocal(event.clientX, 0);
    const drag  = forced != null ? forced : this.nearest(local.x);

    this.drag        = drag;
    this.active      = drag;
    this.pointerId   = event.pointerId;
    this.pointerType = event.pointerType;

    this.focus({ preventScroll: true });

    // A focus handler may have removed or disabled the host, ending this drag
    if (!this.isConnected || this.isDisabled || this.drag !== drag || this.pointerId !== event.pointerId) {
      return;
    }

    this.captor = event.currentTarget as HTMLElement;

    try {
      this.captor.setPointerCapture(event.pointerId);
    } catch {
      // Inactive pointer
    }

    if (!this.reducedMotion) {
      this.thumbs?.[drag]?.centerPop(1);
    }

    // Bound first, so an input handler that disconnects the host can unbind
    this.bindWindow();
    this.setVal(drag, this.xToVal(local.x), true);
    this.requestFrame();
    triggerHaptic();
  }

  move (event: PointerEvent): void {
    const drag = this.drag;

    if (drag == null || this.pointerId !== event.pointerId || this.isDisabled) {
      return;
    }

    // Moving with no button held means its pointerup was lost
    if (event.buttons === 0) {
      this.abandonDrag();
      return;
    }

    const local = this.toLocal(event.clientX, 0);

    this.setVal(drag, this.xToVal(local.x), true);
  }

  up (event: PointerEvent): void {
    if (this.drag != null && this.pointerId === event.pointerId) {
      this.endDrag(true);
    }
  }

  // A press that takes over moves capture, so the previous captor's loss arrives during the new drag
  lostCapture (event: PointerEvent): void {
    if (this.drag != null && this.pointerId === event.pointerId && event.currentTarget === this.captor) {
      this.abandonDrag();
    }
  }

  // For a drag whose release never arrived
  abandonDrag (): void {
    this.endDrag(this.value !== this.dragStart);
  }

  endDrag (commit: boolean): void {
    const drag = this.drag;

    if (drag == null) {
      return;
    }

    const id     = this.pointerId;
    const captor = this.captor;

    this.thumbs?.[drag]?.release();

    this.drag      = null;
    this.pointerId = null;
    this.captor    = null;

    if (id != null && captor?.hasPointerCapture(id)) {
      captor.releasePointerCapture(id);
    }

    this.unbindWindow();
    this.requestFrame();

    if (commit) {
      emit(this, 'change');
    }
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
    return this.thumbs ? this.thumbs.map((body, i) => ({ body, cx: this.x[i]! })) : [];
  }

  override frame (dt: number): boolean {
    const thumbs = this.thumbs;

    if (!thumbs) {
      return false;
    }

    const ctx    = this.ctx;
    const cx     = this.cssW / 2;
    const cy     = this.cssH / 2;
    const tW     = this.trackW;
    const trackH = this.trackH || this.sizeConfig.track;
    const track  = this.resolveColor(`var(--jelly-track, var(--droplet-track, ${PALETTE['background-neutral']}))`);
    const accent = this.resolveColor(`var(--jelly-accent, var(--droplet-accent, ${PALETTE['background-accent']}))`);

    let settled = true;

    for (const i of [0, 1] as const) {
      if (this.reducedMotion) {
        this.x[i]         = this.target[i];
        this.xVelocity[i] = 0;
      } else {
        [this.x[i], this.xVelocity[i]] = integrateSpring(this.x[i], this.xVelocity[i], this.target[i], 310, calmDamping(310, 22, this.motionGain), dt);
      }

      const speed = Math.abs(this.xVelocity[i]);

      if (speed > 6) {
        thumbs[i].lean = Math.sign(this.xVelocity[i]);
      }

      thumbs[i].leanAmount = this.reducedMotion ? 0 : Math.min(thumbs[i].height * 0.12, speed * 0.0045);
      thumbs[i].update(dt);

      if (Math.abs(this.target[i] - this.x[i]) > 0.2 || Math.abs(this.xVelocity[i]) > 0.5 || !thumbs[i].isResting()) {
        settled = false;
      }
    }

    this.clearCanvas();

    // Physical thumb positions, so RTL mirrors for free
    const xa = cx + this.x[0];
    const xb = cx + this.x[1];

    const paintTrack = (target: CanvasRenderingContext2D): void => {
      target.save();
      target.beginPath();
      target.roundRect(cx - tW / 2, cy - trackH / 2, tW, trackH, trackH / 2);
      target.fillStyle = track;
      target.fill();
      target.clip();
      target.fillStyle = accent;
      target.fillRect(Math.min(xa, xb), cy - trackH / 2, Math.abs(xb - xa), trackH);
      target.restore();
    };

    paintTrack(ctx);
    this.shadeTrack(ctx, cx - tW / 2, cy - trackH / 2, tW, trackH, track, paintTrack, () => [accent]);

    for (const i of [0, 1] as const) {
      const speed       = Math.abs(this.xVelocity[i]);
      const drive       = this.reducedMotion ? 0 : Math.min(1, speed / 550) * this.motionGain;
      const pressTarget = this.drag === i && !this.reducedMotion ? 1 + 0.12 * this.motionGain : 1;
      const pressAccel  = (pressTarget - this.pressScale[i]) * 420 - this.pressScaleVelocity[i] * 28;

      this.pressScaleVelocity[i] += pressAccel * dt;
      this.pressScale[i]         += this.pressScaleVelocity[i] * dt;

      const travelStretchX = 1 + drive * 0.32;
      const stretchX       = travelStretchX * this.pressScale[i];
      const stretchY       = (1 / Math.sqrt(travelStretchX)) * this.pressScale[i];

      this.paintBody(thumbs[i], {
        fill:    accent,
        cx:      this.x[i],
        scaleX:  stretchX,
        scaleY:  stretchY,
        easeKey: `thumb${i}`,
        ring:    this.active === i ? this.focusRing() : null,
      });

      if (Math.abs(this.pressScale[i] - 1) > 0.001 || Math.abs(this.pressScaleVelocity[i]) > 0.001) {
        settled = false;
      }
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
        this.val[0] = numberAttribute(this, 'low', this.min);
        this.syncValueState();
        break;

      case 'high':
        this.val[1] = numberAttribute(this, 'high', this.max);
        this.syncValueState();
        break;

      case 'min':
      case 'max':
      case 'step':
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

  get value (): string {
    return this.val.join(',');
  }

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
    this.val[0] = numberAttribute(this, 'low', this.min);
    this.val[1] = numberAttribute(this, 'high', this.max);
    this.syncValueState();
  }

  override formRestore (state: RestoreState): void {
    const [low, high] = typeof state === 'string' ? state.split(',').map(Number) : [];

    if (Number.isFinite(low) && Number.isFinite(high)) {
      this.val[0] = low!;
      this.val[1] = high!;
      this.syncValueState();
    }
  }

  override syncDisabled (): void {
    if (this.isDisabled) {
      this.endDrag(false);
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
