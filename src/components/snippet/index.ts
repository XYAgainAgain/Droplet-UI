import { DropletElement } from '../../element/index.js';
import type { Border, Shape } from '../../element/index.js';
import type { DropletBody } from '../../core/index.js';

import { AriaLink }         from '../../utilities/index.js';
import { FORWARDED_ARIA }   from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { forwardAria }      from '../../utilities/index.js';
import { forwardAllAria }   from '../../utilities/index.js';
import { reflectAttribute } from '../../utilities/index.js';
import { dropletIcon }      from '../../icons/index.js';
import type { IconName }    from '../../icons/index.js';
import { PALETTE }          from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import snippetStyles from './snippet.css?inline';
import variantStyles from '../../styles/variants.css?inline';

// ms the result icon holds
const RESULT_MS = 1600;

// Overlapping pulses stack, so each is well under a keystroke's 0.34
const SWEEP_STRENGTH = 0.1;
const SWEEP_SPEED = 1800; // px/s
const SWEEP_STEP = 24;    // px between pulses
const SWEEP_INSET = 12;   // px short of each end
const SWEEP_MIN = 48;     // px of run; shorter gets one center pulse

// matches() throws on a selector it can't parse, and :dir() is Baseline only from 2023
let dirSelector: boolean | undefined;

const DIR_SELECTOR = (): boolean => (dirSelector ??= typeof CSS !== 'undefined' && CSS.supports('selector(:dir(rtl))'));

/**
 * Short copyable text (a command, a key, a color, a link) in a soft-body box with a built-in copy button.
 *
 * @element droplet-snippet
 *
 * @slot - The text to show and copy. A slotted `<code>` element is fine.
 *
 * @attr {string} value - Text to copy when it must differ from the shown text. When unset, the snippet copies the shown text.
 * @attr {boolean} multiline - Keeps line breaks and spacing as authored, and scrolls long content. Without it, the text is one trimmed line that scrolls sideways.
 * @attr {boolean} disabled - Disables the copy button. The text stays readable and selectable.
 * @attr {string} label - Accessible name of the copy button. Default: "Copy". Overrides `aria-label`.
 * @attr {string} copied-label - Announced after a copy. Default: "Copied".
 * @attr {string} failed-label - Announced when the clipboard refuses. Default: "Couldn’t copy".
 * @attr {string} text-label - Accessible name of the text area while it overflows and scrolls. When unset, the snippet uses the start of the text.
 * @attr {"small"|"medium"|"large"} size - Text size, padding, and radius.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Fill hue. When unset, the control paints the theme surface.
 * @attr {string} color - Any CSS color for the fill. Overrides `intent` and `variant`. Text on it turns white or near-black, whichever reads better.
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
 * @attr {"none"} idle - "none" stops the resting ripple of the liquid, plasma, and gas feels. When unset, the feel decides.
 *
 * @prop {string} value - The text that a copy writes: the `value` attribute, or the shown text when there is none. Setting null clears the override.
 * @prop {boolean} disabled - Reflects `disabled`.
 * @prop {boolean} multiline - Reflects `multiline`.
 *
 * @fires copied - After a successful copy. `detail.text` is the copied text. The event bubbles, is composed, and is not cancelable.
 *
 * @csspart text - The scrolling text area.
 * @csspart button - The inner native copy <button>.
 *
 * @cssprop [--droplet-snippet-font] - Font family. Default: the theme's mono stack.
 * @cssprop [--droplet-snippet-font-size=14px] - Text size.
 * @cssprop [--droplet-snippet-padding-block=10px] - Space above and below the text.
 * @cssprop [--droplet-snippet-padding-inline=14px] - Space before the text and after the button.
 * @cssprop [--droplet-snippet-radius=14px] - Corner radius of the painted box.
 * @cssprop [--droplet-snippet-max-height=18lh] - Height past which multiline content scrolls.
 */
export class DropletSnippet extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineSnippet(options);
  }

  static override usesResolver = true;

  // A click on the text must select it, not move focus to the button
  static override delegatesFocus = false;

  static override legacyPart = false;

  static override REPLAYED: readonly string[] = [...DropletElement.REPLAYED, 'value', 'disabled', 'multiline'];

  button!: HTMLButtonElement;
  text!: HTMLElement;
  status!: HTMLElement;
  icon!: HTMLElement;

  buttonBody: DropletBody | null = null;
  // CSS px from the box center to the button center
  buttonAt = { x: 0, y: 0 };
  buttonRing = false;
  textRing = false;
  resultTimer = 0;
  // head is a fraction of the run, so a resize or dir change keeps its place; gap is px since the last pulse
  sweep: { head: number; gap: number } | null = null;
  // Bumped per copy() and on disconnect, so only the latest call shows its result
  copySeq = 0;
  announceFrame = 0;
  measureFrame = 0;
  measuredRtl: boolean | null = null;

  internals: ElementInternals;
  ariaLink = new AriaLink(this, () => this.forwardHostAria());
  contentObserver: MutationObserver | null = null;
  textResize: ResizeObserver | null = null;
  buttonResize: ResizeObserver | null = null;

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  static get observedAttributes (): string[] {
    return ['disabled', 'label', 'text-label', 'multiline', 'size', 'dir', ...FORWARDED_ARIA, ...DropletElement.AXIS_ATTRIBUTES];
  }

  get value (): string {
    const override = this.getAttribute('value');

    if (override !== null) {
      return override;
    }

    return this.shownText();
  }

  set value (value: string | null) {
    if (value === null || value === undefined) {
      this.removeAttribute('value');
    } else {
      reflectAttribute(this, 'value', value);
    }
  }

  // Flattened, so text a wrapper forwards through a nested slot counts
  shownText (): string {
    const slot  = this.shadowRoot?.querySelector('slot');
    const shown = slot ? slot.assignedNodes({ flatten: true }).map((node) => node.textContent ?? '').join('') : this.textContent ?? '';

    return this.multiline ? shown : shown.replace(/\s+/g, ' ').trim();
  }

  get disabled (): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled (value: boolean) {
    this.toggleAttribute('disabled', Boolean(value));
  }

  get multiline (): boolean {
    return this.hasAttribute('multiline');
  }

  set multiline (value: boolean) {
    this.toggleAttribute('multiline', Boolean(value));
  }

  get effectivelyDisabled (): boolean {
    return this.hasAttribute('disabled');
  }

  /** Writes `value` to the clipboard. Resolves true on success, and false when the clipboard refuses or the snippet is disabled. It never throws. It resolves when the clipboard answers, while the bulge from a successful copy still travels along the box. */
  async copy (): Promise<boolean> {
    if (this.effectivelyDisabled) {
      return false;
    }

    const text = this.value;
    const seq  = ++this.copySeq;
    let ok = false;

    try {
      const clipboard = (this.ownerDocument.defaultView ?? window).navigator.clipboard;

      if (typeof clipboard?.writeText === 'function') {
        await clipboard.writeText(text);
        ok = true;
      } else {
        ok = this.copyBySelection(text);
      }
    } catch {
      ok = false;
    }

    if (this.isConnected && seq === this.copySeq) {
      this.showResult(ok);
    }

    if (ok) {
      emit(this, 'copied', { text });
    }

    return ok;
  }

  // navigator.clipboard exists only in a secure context, so a plain-http page copies through a selection
  copyBySelection (text: string): boolean {
    const doc  = this.ownerDocument;

    if (!doc.body) {
      return false;
    }

    const area = doc.createElement('textarea');
    let back: Element | null = doc.activeElement;
    let ok = false;

    while (back?.shadowRoot?.activeElement) back = back.shadowRoot.activeElement;

    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.style.cssText = 'position:fixed;inset:0 auto auto 0;inline-size:1px;block-size:1px;opacity:0;pointer-events:none';
    doc.body.append(area);

    try {
      area.focus({ preventScroll: true });
      area.select();
      ok = doc.execCommand('copy');
    } catch {
      ok = false;
    } finally {
      area.remove();

      if (back && 'focus' in back && back.isConnected) {
        (back as HTMLElement).focus({ preventScroll: true });
      }
    }

    return ok;
  }

  showResult (ok: boolean): void {
    clearTimeout(this.resultTimer);

    this.setState('copied', ok);
    this.setState('failed', !ok);
    this.setIcon(ok ? 'checkmark' : 'error-circle');

    // A live region speaks only on a change, so a repeat copy empties it and writes a frame later
    const message = ok ? this.getAttribute('copied-label') || 'Copied' : this.getAttribute('failed-label') || 'Couldn’t copy';

    cancelAnimationFrame(this.announceFrame);
    this.status.textContent = '';
    this.announceFrame = requestAnimationFrame(() => { this.status.textContent = message; });

    if (ok) {
      this.startSweep();
    } else {
      this.sweep = null;
    }

    this.resultTimer = window.setTimeout(() => this.clearResult(), RESULT_MS);
  }

  startSweep (): void {
    const body     = this.body;
    const strength = this.sweepStrength();

    this.sweep = null;

    if (this.reducedMotion || !body || strength <= 0 || !this.measureButton()) {
      return;
    }

    const { from, to, edges } = this.sweepRun(body);

    if (Math.abs(to - from) < SWEEP_MIN) {
      for (const y of edges) body.pulseAt(0, y, strength * 2);
    } else {
      this.sweep = { head: 0, gap: SWEEP_STEP };
    }

    this.requestFrame();
  }

  // Below 0.5, intensity fades it to nothing, the resting ripple's rule
  sweepStrength (): number {
    return SWEEP_STRENGTH * Math.min(1, (this.intensity ?? 0.5) * 2);
  }

  sweepRun (body: DropletBody): { from: number; to: number; edges: number[] } {
    const half = Math.max(0, body.width / 2 - SWEEP_INSET);
    const from = Math.max(-half, Math.min(half, this.buttonAt.x));
    const h    = body.height / 2;

    return { from, to: this.buttonAt.x > 0 ? -half : half, edges: this.multiline ? [-h] : [-h, h] };
  }

  advanceSweep (dt: number): void {
    const sweep    = this.sweep;
    const body     = this.body;
    const strength = this.sweepStrength();

    if (!sweep || !body || this.reducedMotion || strength <= 0) {
      this.sweep = null;
      return;
    }

    // A repaint steps at 0 and then restores the membrane, so a pulse fired then would vanish
    if (!(dt > 0)) {
      return;
    }

    const { from, to, edges } = this.sweepRun(body);
    const length = Math.abs(to - from);

    if (length < 1) {
      this.sweep = null;
      return;
    }

    // px, so a resize mid-sweep keeps the spacing
    let left = SWEEP_SPEED * dt;

    while (sweep.head < 1) {
      if (sweep.gap >= SWEEP_STEP) {
        for (const y of edges) body.pulseAt(from + Math.sign(to - from) * sweep.head * length, y, strength);
        sweep.gap = 0;
      }

      const step = Math.min(left, SWEEP_STEP - sweep.gap, (1 - sweep.head) * length);

      if (!(step > 0)) break;
      sweep.head += step / length;
      sweep.gap  += step;
      left       -= step;
    }

    if (sweep.head >= 1) {
      this.sweep = null;
    }
  }

  clearResult (): void {
    clearTimeout(this.resultTimer);
    cancelAnimationFrame(this.announceFrame);
    this.resultTimer = 0;
    this.announceFrame = 0;
    this.setState('copied', false);
    this.setState('failed', false);

    if (this.status) {
      this.status.textContent = '';
      this.setIcon('copy');
    }
  }

  setState (name: string, on: boolean): void {
    const states = this.internals.states as Set<string> | undefined;

    if (on) {
      states?.add(name);
    } else {
      states?.delete(name);
    }
  }

  setIcon (name: IconName): void {
    this.icon.innerHTML = dropletIcon(name, { size: 18 });
  }

  override connectedCallback (): void {
    super.connectedCallback();

    this.ariaLink.connect();
    this.contentObserver?.observe(this, { childList: true, characterData: true, subtree: true });
    this.textResize?.observe(this.text);
    this.buttonResize?.observe(this.button);
  }

  override disconnectedCallback (): void {
    // The box is never pressed, so only the button's body lets go
    if (this.pressPointerId !== null || this.keyboardActive || this.buttonBody?.state.pointerActive) {
      this.pressPointerId = null;
      this.keyboardActive = false;
      this.buttonBody?.release();
    }

    super.disconnectedCallback();

    this.ariaLink.disconnect();
    this.contentObserver?.disconnect();
    this.textResize?.disconnect();
    this.buttonResize?.disconnect();
    cancelAnimationFrame(this.measureFrame);
    this.copySeq += 1;
    this.buttonRing = false;
    this.textRing = false;
    this.sweep = null;
    this.clearResult();
  }

  override styles (): string {
    return variantStyles + snippetStyles;
  }

  override content (): string {
    return '<div class="snippet">'
      + '<div class="text" part="text"><slot></slot></div>'
      + `<button class="copy" part="button" type="button"><span class="icon">${dropletIcon('copy', { size: 18 })}</span></button>`
      + '</div>'
      + '<span class="status" role="status"></span>';
  }

  override shape (width: number, height: number): Shape {
    const radius = parseFloat(readToken(getComputedStyle(this), 'snippet-radius')) || 14;

    return { width, height, radius: Math.min(radius, Math.min(width, height) / 2) };
  }

  override surfaceBorder (): Border | null {
    if (this.hasAttribute('variant') || this.hasAttribute('intent') || this.hasAttribute('data-droplet-pick')) {
      return null;
    }

    return {
      color: this.resolveColor(`var(--jelly-color-border-default, var(--droplet-color-border-default, ${PALETTE['border-default']}))`),
      width: 1,
    };
  }

  override onBuilt (): void {
    const root = this.shadowRoot!;

    this.button = root.querySelector('button')!;
    this.text   = root.querySelector('.text')!;
    this.status = root.querySelector('.status')!;
    this.icon   = root.querySelector('.icon')!;

    this.sync('disabled');
    this.forwardHostAria();

    this.useHostFocusTarget(this.button);
    this.trackRing(this.button, (on) => { this.buttonRing = on; });
    this.trackRing(this.text, (on) => { this.textRing = on; });

    this.preventReleaseOutsideActivation(this.button);
    this.wirePress(this.button, { disabled: () => this.effectivelyDisabled });
    this.button.addEventListener('click', () => { void this.copy(); });
    // An inherited dir flip moves the button without a resize, so re-measure on approach
    this.addEventListener('pointerenter', () => this.remeasure());
    this.addEventListener('focusin', () => this.remeasure());
    this.button.addEventListener('pointerenter', () => this.requestFrame());
    this.button.addEventListener('pointerleave', () => this.requestFrame());

    this.contentObserver = new MutationObserver(() => this.syncOverflow());
    this.contentObserver.observe(this, { childList: true, characterData: true, subtree: true });
    this.textResize = new ResizeObserver(() => this.syncOverflow());
    this.textResize.observe(this.text);
    this.buttonResize = new ResizeObserver(() => this.remeasure());
    this.buttonResize.observe(this.button);
    root.querySelector('slot')!.addEventListener('slotchange', () => this.syncOverflow());
  }

  trackRing (el: HTMLElement, set: (on: boolean) => void): void {
    el.addEventListener('focus', () => {
      set(el.matches(':focus-visible'));
      this.requestFrame();
    });

    el.addEventListener('blur', () => {
      set(false);
      this.requestFrame();
    });
  }

  // WCAG 2.1.1: an overflowing scroller needs a keyboard stop, and one that fits shouldn't be one
  syncOverflow (): void {
    const text = this.text;

    if (!text) {
      return;
    }

    const overflows = text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1;

    if (overflows) {
      text.tabIndex = this.innerTabIndex(false);
      text.setAttribute('role', 'region');
      // With no text-label or text, the button's label names the region
      const name = this.getAttribute('text-label')?.trim() || this.shownText().trim().slice(0, 80) || this.getAttribute('label')?.trim() || 'Copy';

      reflectAttribute(text, 'aria-label', name);
      return;
    }

    text.removeAttribute('tabindex');
    text.removeAttribute('role');
    text.removeAttribute('aria-label');

    // Focus can leave without a blur when the Tab stop goes, so the ring drops here
    if (this.textRing) {
      this.textRing = false;
      this.requestFrame();
    }
  }

  override syncTabStops (): void {
    super.syncTabStops();
    this.syncOverflow();
  }

  // A move without a host resize (multiline, size, dir) keeps the canvas size, so applyShape() never runs
  remeasure (): void {
    cancelAnimationFrame(this.measureFrame);
    this.measureFrame = requestAnimationFrame(() => {
      this.onShape();
      this.requestFrame();
    });
  }

  override onShape (): void {
    this.measureButton();
  }

  /* False when the button has no box to measure */
  measureButton (): boolean {
    if (!this.button || !this.body) {
      return false;
    }

    const hostRect = this.getBoundingClientRect();
    const rect     = this.button.getBoundingClientRect();
    const invX     = hostRect.width > 0 && this.offsetWidth > 0 ? this.offsetWidth / hostRect.width : 1;
    const invY     = hostRect.height > 0 && this.offsetHeight > 0 ? this.offsetHeight / hostRect.height : 1;
    const width    = rect.width * invX;
    const height   = rect.height * invY;

    if (width < 1 || height < 1) {
      return false;
    }

    this.buttonAt = {
      x: (rect.left + rect.width / 2 - hostRect.left) * invX - this.boxOffset.x,
      y: (rect.top + rect.height / 2 - hostRect.top) * invY - this.boxOffset.y,
    };

    const radius = Math.min(parseFloat(readToken(getComputedStyle(this), 'snippet-radius')) || 14, Math.min(width, height) / 2) * 0.7;

    // resize() rebuilds the ring at rest, so an unchanged box keeps the wobble a press just gave it
    if (this.buttonBody) {
      const button = this.buttonBody;

      if (button.width !== width || button.height !== height || button.radius !== radius) button.resize(width, height, radius);
    } else {
      this.buttonBody = this.createBody({ width, height, radius });
    }

    this.syncOverflow();

    return true;
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    const button = this.buttonBody;

    this.advanceSweep(dt);
    body.update(dt);
    button?.update(dt);
    this.clearCanvas();

    this.focusVisible = this.textRing;
    this.paintBody(body, { ring: this.focusRing(), border: this.surfaceBorder() });

    if (button) {
      this.focusVisible = this.buttonRing;
      this.paintBody(button, {
        fill:    this.buttonFill(),
        cx:      this.buttonAt.x,
        cy:      this.buttonAt.y,
        ring:    this.focusRing(),
        easeKey: 'button',
      });
    }

    this.focusVisible = this.textRing || this.buttonRing;

    // :dir() is a selector match, not a layout read, so it's cheap on every painted frame
    const rtl = DIR_SELECTOR() ? this.matches(':dir(rtl)') : getComputedStyle(this).direction === 'rtl';

    if (rtl !== this.measuredRtl) {
      if (this.measuredRtl !== null) this.remeasure();
      this.measuredRtl = rtl;
    }

    return !!this.sweep || !body.isResting() || (!!button && !button.isResting());
  }

  buttonFill (): string {
    const [r, g, b] = this.rgbaTuple('var(--jelly-label, var(--droplet-label))');
    const alpha = this.effectivelyDisabled ? 0.06 : this.button.matches(':hover') ? 0.2 : 0.12;

    return this.colorString([r, g, b, alpha], { forceAlpha: true });
  }

  // The press belongs to the button's body; the box only carries the copy wave
  override pressAt (clientX: number, clientY: number, strength = 1.12): void {
    const body = this.buttonBody;

    if (this.reducedMotion || !body) {
      return;
    }

    const local = this.buttonLocal(clientX, clientY, body);

    body.pressAtLocal(local.x, local.y, strength);
    this.requestFrame();
  }

  override moveAt (clientX: number, clientY: number): void {
    const body = this.buttonBody;

    if (this.reducedMotion || !body) {
      return;
    }

    const local = this.buttonLocal(clientX, clientY, body);

    body.moveToLocal(local.x, local.y);
    this.requestFrame();
  }

  // The paint moves to buttonAt and then rotates, so a press undoes them in reverse
  buttonLocal (clientX: number, clientY: number, body: DropletBody): { x: number; y: number } {
    const box = this.toLocal(clientX, clientY, null);
    const dx  = box.x - this.buttonAt.x;
    const dy  = box.y - this.buttonAt.y;
    const cos = Math.cos(-body.state.rotateZ);
    const sin = Math.sin(-body.state.rotateZ);

    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  override releaseBody (): void {
    if (!this.buttonBody) {
      return;
    }

    this.buttonBody.release();
    this.requestFrame();
  }

  override centerPulse (strength = 1): void {
    if (this.reducedMotion || !this.buttonBody) {
      return;
    }

    this.buttonBody.centerPulse(strength);
    this.requestFrame();
  }

  forwardHostAria (): void {
    if (!this.button) {
      return;
    }

    forwardAllAria(this, this.button);
    this.sync('label');
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (this.button) {
      this.sync(name);
    }
  }

  sync (name: string): void {
    if (name === 'multiline' || name === 'size' || name === 'dir') {
      this.remeasure();
      return;
    }

    if (name === 'text-label') {
      this.syncOverflow();
      return;
    }

    if (name.startsWith('aria-') && name !== 'aria-label') {
      forwardAria(this, this.button, name);
      return;
    }

    switch (name) {
      case 'disabled':
        this.button.disabled = this.effectivelyDisabled;
        this.syncHostFocusTarget();
        this.requestFrame();
        break;

      case 'label':
      case 'aria-label': {
        const label = this.getAttribute('label');

        if (label) {
          reflectAttribute(this.button, 'aria-label', label);
        } else if (this.hasAttribute('aria-label')) {
          forwardAria(this, this.button, 'aria-label');
        } else {
          reflectAttribute(this.button, 'aria-label', 'Copy');
        }
        break;
      }
    }
  }

  override syncHostFocusTarget (): void {
    super.syncHostFocusTarget();

    if (this.hostFocusTarget && this.effectivelyDisabled) {
      this.hostFocusTarget.tabIndex = -1;
    }
  }

  override focus (options?: FocusOptions): void {
    this.button?.focus(options);
  }

}

export function defineSnippet (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.snippet, DropletSnippet]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-snippet': DropletSnippet;
  }
}
