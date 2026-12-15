// roles="tablist" switches to the tab semantics <droplet-tabs> uses

import { DropletElement }    from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { FormControl }        from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import type { Shape }      from '../../element/index.js';

import { DropletBody }       from '../../core/index.js';

import { emit }            from '../../utilities/index.js';
import { escapeHTML }      from '../../utilities/index.js';
import { isRTL }           from '../../utilities/index.js';
import { listNavigate }    from '../../utilities/index.js';
import { triggerHaptic }   from '../../utilities/index.js';
import { integrateSpring } from '../../utilities/index.js';
import { calmDamping }     from '../../utilities/index.js';

import { PALETTE }         from '../../theme/index.js';

import '../segment/index.js';
import { anyTag, defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { DropletSegment }       from '../segment/index.js';

import segmentedStyles     from './segmented.css?inline';

const PRESS_ALPHA = 0.06;
const PRESS_FADE = 0.09;

/**
 * A segmented control with a sliding soft-body pill. It works as a radiogroup or as a tablist.
 *
 * @element droplet-segmented
 *
 * @slot - The `<droplet-segment>` option children. They act as hidden data, and the control renders them.
 *
 * @attr {string} value - The selected segment's value. The control reflects it as the user picks segments.
 * @attr {boolean} disabled - Disables the whole control.
 * @attr {"radiogroup"|"tablist"} [roles=radiogroup] - The ARIA presentation: `radiogroup`/`radio` with `aria-checked`, or `tablist`/`tab` with `aria-selected`.
 * @attr {string} label - Accessible name for the group. The control maps it to `aria-label` on the inner `radiogroup`/`tablist` wrapper.
 * @attr {string} name - Field name for `FormData` submission with the selected value.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control density scale. The control accepts and canonicalizes `sm`, `md`, and `lg`.
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<{ value: string }>} change - Fires with `detail.value` when the selected segment changes. It bubbles and crosses shadow roots.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame, after the paints. The glass guard can lower the quality and the lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart wrap - The container row for segment buttons.
 * @csspart droplet - The canvas from `DropletElement`.
 */
export class DropletSegmented extends FormControl(DropletElement) {

  static define (options?: DefineOptions): DefineResult {
    return defineSegmented(options);
  }

  static override usesResolver = true;

  static formAssociated = true;

  override internals: ElementInternals;

  wrap!: HTMLElement;
  pill: DropletBody | null = null;
  mutationObserver: MutationObserver | null = null;

  segments: DropletSegment[] = [];
  index = 0;
  pillX = 0;
  pillXVelocity = 0;
  pillTarget = 0;
  trackW = 0;
  trackH = 0;
  segW = 0;
  placed = false;
  reflecting = false;
  pressedButton: HTMLButtonElement | null = null;
  pressPointer: AbortController | null = null;
  pressKey: string | null = null;
  pressAlpha = 0;

  static get observedAttributes (): string[] {
    return ['value', 'disabled', 'size', 'roles', 'label', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  override styles (): string {
    return segmentedStyles;
  }

  override content (): string {
    return `<div class="wrap" part="wrap" role="radiogroup"></div>`;
  }

  override shape (width: number, height: number): Shape {
    const w = width - 6;
    const h = height - 6;

    return { width: w, height: h, radius: h / 2 };
  }

  override onBuilt (): void {
    this.wrap = this.shadowRoot!.querySelector('.wrap')!;

    this.wrap.addEventListener('click', this);
    this.wrap.addEventListener('keydown', this);
    this.wrap.addEventListener('keyup', this);
    this.wrap.addEventListener('pointerdown', this);
    this.wrap.addEventListener('focusin', this);
    this.wrap.addEventListener('focusout', this);

    this.mutationObserver = new MutationObserver(() => this.sync());
    this.mutationObserver.observe(this, { childList: true, subtree: true, characterData: true });

    this.sync();
  }

  override connectedCallback (): void {
    const alreadyBuilt = this.built;

    if (this.authoredValue === undefined) {
      this.authoredValue = this.getAttribute('value');
    }

    super.connectedCallback();

    // The observer stops on disconnect, so a return resyncs
    if (alreadyBuilt && this.mutationObserver) {
      this.mutationObserver.observe(this, { childList: true, subtree: true, characterData: true });
      this.sync();
    }
  }

  override disconnectedCallback (): void {
    this.clearPressCue();
    super.disconnectedCallback();

    this.mutationObserver?.disconnect();
  }

  handleEvent (event: Event): void {
    switch (event.type) {
      case 'click':    this.onClick(event as MouseEvent);    break;
      case 'keydown':  this.onKey(event as KeyboardEvent);   break;
      case 'focusin':  this.onFocusIn(event as FocusEvent);  break;
      case 'focusout':    this.onFocusOut();                          break;
      case 'pointerdown': this.onPressDown(event as PointerEvent);   break;
      case 'keyup':
        if ((event as KeyboardEvent).key === this.pressKey) this.releasePressCue();
        break;
    }
  }

  get isTablist (): boolean {
    return this.getAttribute('roles') === 'tablist';
  }

  get stateAttribute (): string {
    return this.isTablist ? 'aria-selected' : 'aria-checked';
  }

  sync (): void {
    if (!this.wrap) {
      return;
    }

    // innerHTML drops the focused button, so focus follows its segment to the new one
    const focused = (this.shadowRoot!.activeElement as HTMLElement | null)?.closest<HTMLElement>('.segment');
    const refocus = focused ? this.segments[Number(focused.dataset.index)] : undefined;

    this.segments = [...this.querySelectorAll<DropletSegment>(anyTag('segment'))];

    for (const seg of this.segments) {
      if (!this.authoredSelected.has(seg)) this.authoredSelected.set(seg, seg.hasAttribute('selected'));
    }

    const want  = this.getAttribute('value');
    const found = this.segments.findIndex((s) => s.value === want);

    this.index = found >= 0 ? found : this.segments.findIndex((s) => s.hasAttribute('selected'));

    if (this.index < 0) {
      this.index = 0;
    }

    const tablist       = this.isTablist;
    const stateAttr     = this.stateAttribute;
    const groupDisabled = this.isDisabled;
    const stop          = this.tabStop(this.index);
    const stopTab       = this.innerTabIndex(false);

    this.wrap.setAttribute('role', tablist ? 'tablist' : 'radiogroup');

    this.clearPressCue();
    this.wrap.innerHTML = this.segments
      .map((s, i) => {
        const label = escapeHTML(s.label);

        return `
        <button class="segment" type="button" role="${tablist ? 'tab' : 'radio'}" data-index="${i}"
                ${stateAttr}="${i === this.index}"
                tabindex="${i === stop ? stopTab : -1}"
                ${s.disabled || groupDisabled ? 'disabled' : ''}><span class="segment-top"><span>${label}</span><span class="segment-bottom" aria-hidden="true">${label}</span></span></button>`;
      })
      .join('');

    this.syncLabel();
    this.syncValue();
    this.onShape();

    this.refreshAria();

    if (refocus && !groupDisabled) {
      const index = this.segments.indexOf(refocus);

      this.focusSeg(index >= 0 && !refocus.disabled ? index : stop);
    }
  }

  syncLabel (): void {
    const label = this.getAttribute('label');

    if (label) {
      this.wrap.setAttribute('aria-label', label);
    } else {
      this.wrap.removeAttribute('aria-label');
    }
  }

  syncValue (): void {
    const seg = this.segments[this.index];

    this.internals.setFormValue(seg ? seg.value : null);
  }

  override onShape (): void {
    if (!this.body || !this.segments.length) {
      return;
    }

    this.trackW = this.body.width;
    this.trackH = this.body.height;
    this.segW   = this.trackW / this.segments.length;

    const pillW = this.segW - 6;
    const pillH = this.trackH - 6;
    const r     = pillH / 2;

    if (!this.pill) {
      this.pill = this.createBody({ width: pillW, height: pillH, radius: r });
    } else if (Math.abs(this.pill.width - pillW) > 1.5 || Math.abs(this.pill.height - pillH) > 1.5) {
      // Ignores sub-pixel reflow
      this.pill.resize(pillW, pillH, r);
    }

    this.pillTarget = this.segX(this.index);

    // Snap only on first layout, so a mid-slide re-measure keeps the slide
    if (!this.placed) {
      this.pillX         = this.pillTarget;
      this.pillXVelocity = 0;
      this.placed        = true;
    }

    this.requestFrame();
  }

  // Measured from the rendered button, so RTL needs no math; an even split before layout
  segX (index: number): number {
    const button = this.wrap?.children[index] as HTMLElement | undefined;

    if (button && button.offsetWidth > 0) {
      return button.offsetLeft + button.offsetWidth / 2 - this.wrap.offsetWidth / 2;
    }

    const x = -this.trackW / 2 + (index + 0.5) * this.segW;

    return isRTL(this) ? -x : x;
  }

  tabStop (index: number): number {
    if (!this.segments[index]?.disabled) {
      return index;
    }

    const first = this.segments.findIndex((seg) => !seg.disabled);

    return first >= 0 ? first : index;
  }

  // evenDisabled: a form reset may land on a disabled segment, as a native select's does
  select (index: number, fromUser = false, evenDisabled = false): void {
    const seg = this.segments[index];

    if (!seg || (seg.disabled && !evenDisabled) || index === this.index) {
      if (fromUser) {
        this.focusSeg(index);
      }
      return;
    }

    this.index      = index;
    this.pillTarget = this.segX(index);

    // Physical direction, so the stretch is right in RTL too
    const dir       = Math.sign(this.pillTarget - this.pillX) || 1;
    const stateAttr = this.stateAttribute;

    const stop    = this.tabStop(index);
    // Legacy hosts ignore the host tabindex
    const stopTab = isLegacy(this) ? 0 : this.innerTabIndex(false);

    ([...this.wrap.children] as HTMLElement[]).forEach((button, i) => {
      button.setAttribute(stateAttr, String(i === index));
      button.tabIndex = i === stop ? stopTab : -1;
    });

    this.syncValue();

    this.reflecting = true;
    this.setAttribute('value', seg.value);
    this.reflecting = false;

    if (fromUser) {
      if (!this.reducedMotion && this.pill) {
        this.pill.stretchAlong(dir, 0, 0.75);
      }

      triggerHaptic();
      this.focusSeg(index);
      emit(this, 'change', { value: seg.value });
    }

    this.requestFrame();
  }

  focusSeg (index: number): void {
    (this.wrap.children[index] as HTMLElement | undefined)?.focus();
  }

  startPressCue (event: Event): boolean {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.segment');

    if (!button || button.disabled || this.isDisabled || this.reducedMotion || !this.resolution().motion.pressCues || this.pressPointer || this.pressKey) {
      return false;
    }

    this.pressedButton = button;
    this.pressAlpha = PRESS_ALPHA;
    this.requestFrame();
    return true;
  }

  onPressDown (event: PointerEvent): void {
    const view = this.ownerDocument.defaultView;

    if (!view || event.button !== 0 || !this.startPressCue(event)) return;

    const press = new AbortController();
    this.pressPointer = press;
    const end = (endEvent: PointerEvent): void => {
      if (endEvent.pointerId !== event.pointerId) return;

      if (endEvent.type === 'pointerup') this.releasePressCue();
      else this.clearPressCue();
    };

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      view.addEventListener(type, end, { capture: true, signal: press.signal });
    }
  }

  releasePressCue (): void {
    this.pressPointer?.abort();
    this.pressPointer = null;
    this.pressKey = null;
    this.requestFrame();
  }

  clearPressCue (): void {
    this.releasePressCue();
    this.pressedButton = null;
    this.pressAlpha = 0;
  }

  onClick (event: MouseEvent): void {
    const seg = (event.target as HTMLElement).closest('.segment') as HTMLElement | null;

    if (seg) {
      this.select(Number(seg.dataset.index), true);
    }
  }

  override syncTabStops (): void {
    if (!this.wrap) {
      return;
    }

    const stop    = this.tabStop(this.index);
    const stopTab = this.innerTabIndex(false);

    ([...this.wrap.children] as HTMLElement[]).forEach((button, i) => {
      button.tabIndex = i === stop ? stopTab : -1;
    });
  }

  onKey (event: KeyboardEvent): void {
    if (event.key === ' ' || event.key === 'Enter') {
      if (!event.repeat && this.startPressCue(event)) this.pressKey = event.key;
      return;
    }

    const count = this.segments.length;

    if (!count) {
      return;
    }

    // The focused segment is the tab stop when the chosen one is disabled
    const button = (event.target as HTMLElement).closest?.('.segment') as HTMLElement | null;
    const from   = button ? Number(button.dataset.index) : this.tabStop(this.index);
    const next   = listNavigate(event.key, from, count, { rtl: isRTL(this) });

    if (next < 0) {
      return;
    }

    event.preventDefault();

    // Skip disabled segments in the direction of travel
    const step = event.key === 'Home' ? 1
               : event.key === 'End' ? -1
               : next === (from + 1) % count ? 1 : -1;

    let index = next;

    for (let tries = 0; tries < count && this.segments[index]?.disabled; tries++) {
      index = (index + step + count) % count;
    }

    this.select(index, true);
  }

  onFocusIn (event: FocusEvent): void {
    const seg = (event.target as HTMLElement).closest('.segment');

    this.focusVisible = seg ? seg.matches(':focus-visible') : false;
    this.requestFrame();
  }

  onFocusOut (): void {
    if (this.pressKey) this.releasePressCue();
    this.focusVisible = false;
    this.requestFrame();
  }

  override frame (dt: number): boolean {
    const pill = this.pill;

    if (!pill) {
      return false;
    }

    // Nearly critically damped; less makes long jumps overshoot into the clamp
    if (this.reducedMotion) {
      this.pillX         = this.pillTarget;
      this.pillXVelocity = 0;
    } else {
      [this.pillX, this.pillXVelocity] = integrateSpring(this.pillX, this.pillXVelocity, this.pillTarget, 260, calmDamping(260, 32, this.motionGain), dt);
    }

    // Zero outward velocity at the wall so overshoot settles instead of fighting the clamp
    const limit = Math.max(0, this.trackW / 2 - pill.width / 2);

    if (this.pillX > limit) {
      this.pillX = limit;
      if (this.pillXVelocity > 0) this.pillXVelocity = 0;
    } else if (this.pillX < -limit) {
      this.pillX = -limit;
      if (this.pillXVelocity < 0) this.pillXVelocity = 0;
    }

    // More lean pulls the moving pill out of shape
    const speed = Math.abs(this.pillXVelocity);

    if (speed > 6) {
      pill.lean = Math.sign(this.pillXVelocity);
    }

    pill.leanAmount = this.reducedMotion ? 0 : Math.min(pill.height * 0.16, speed * 0.006);

    pill.update(dt);

    const trackColor = this.resolveColor(`var(--jelly-track, var(--droplet-track, ${PALETTE['background-neutral']}))`);
    const pillColor  = this.resolveColor(`var(--jelly-pill, var(--droplet-pill, ${PALETTE['background-accent']}))`);
    const ctx        = this.ctx;
    const cx         = this.cssW / 2;
    const cy         = this.cssH / 2;

    this.clearCanvas();

    ctx.beginPath();
    ctx.roundRect(cx - this.trackW / 2, cy - this.trackH / 2, this.trackW, this.trackH, this.trackH / 2);
    ctx.fillStyle = trackColor;
    ctx.fill();

    this.paintBody(pill, {
      fill:   pillColor,
      cx:     this.pillX,
      ring:   this.focusRing(),
      // The track paints on the canvas over any lens, so the pill stays opaque on glass to show above it
      opaque: this.glassHost !== null,
    });

    const fading = this.pressAlpha > 0 && !this.pressPointer && !this.pressKey;

    if (fading) {
      this.pressAlpha = Math.max(0, this.pressAlpha - PRESS_ALPHA * (dt / PRESS_FADE));
      if (!this.pressAlpha) this.pressedButton = null;
    }

    if (this.pressedButton && this.pressAlpha > 0 && !this.reducedMotion && this.resolution().motion.pressCues) {
      const index = Number(this.pressedButton.dataset.index);
      const color = getComputedStyle(this.pressedButton).color;

      ctx.save();
      ctx.globalAlpha = this.pressAlpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(cx + this.segX(index) - pill.width / 2, cy - pill.height / 2, pill.width, pill.height, pill.height / 2);
      ctx.fill();
      ctx.restore();
    }

    const settled =
      Math.abs(this.pillTarget - this.pillX) < 0.2 &&
      Math.abs(this.pillXVelocity) < 0.5 &&
      pill.isResting();

    return !settled || (fading && this.pressAlpha > 0 && !this.reducedMotion);
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (this.reflecting) {
      return;
    }

    switch (name) {
      case 'value':
        if (this.segments?.length) {
          const index = this.segments.findIndex((s) => s.value === this.getAttribute('value'));

          if (index >= 0) {
            this.select(index, false);
          }
        }
        break;

      case 'size':
        if (this.body) {
          this.applyShape();
        }
        break;

      case 'roles':
        if (this.wrap) {
          this.sync();
        }
        break;

      case 'disabled':
        this.syncDisabled();
        break;

      case 'label':
        if (this.wrap) {
          this.syncLabel();
        }
        break;
    }
  }

  /** Gets or sets the selected value. */
  get value (): string {
    return this.segments[this.index]?.value ?? '';
  }

  set value (v: string) {
    const index = this.segments.findIndex((s) => s.value === v);

    if (index >= 0) {
      this.select(index, false);
    }
  }

  /** Focuses the active segment, or the first enabled segment when the active segment is disabled. */
  override focus (options?: FocusOptions): void {
    (this.wrap?.children[this.tabStop(this.index)] as HTMLElement | undefined)?.focus(options);
  }

  // Reset defaults: value at first connect, each segment's selected on arrival
  authoredValue: string | null | undefined = undefined;
  authoredSelected = new WeakMap<Element, boolean>();

  override formAnchor (): HTMLElement | null {
    return (this.wrap?.children[this.index] as HTMLElement | undefined) ?? null;
  }

  // Descriptions and outer labels belong to the radiogroup, not one segment
  override formAriaTarget (): HTMLElement | null {
    return this.wrap ?? null;
  }

  override formReset (): void {
    const byValue  = this.authoredValue != null ? this.segments.find((seg) => seg.value === this.authoredValue) : undefined;
    const selected = byValue ?? this.segments.find((seg) => this.authoredSelected.get(seg)) ?? this.segments[0];

    if (selected) {
      this.select(this.segments.indexOf(selected), false, true);
    }
  }

  override formRestore (state: RestoreState): void {
    if (typeof state === 'string') {
      this.value = state;
    }
  }

  override syncDisabled (): void {
    this.sync();
  }

}

export function defineSegmented (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.segmented, DropletSegmented], [TAGS.segment, DropletSegment]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-segmented': DropletSegmented;
  }
}
