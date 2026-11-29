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

// ms the check mark or failure mark holds before the copy icon returns
const RESULT_MS = 1600;

// matches() throws on a selector it can't parse, and :dir() is Baseline only from 2023
let dirSelector: boolean | undefined;

const DIR_SELECTOR = (): boolean => (dirSelector ??= typeof CSS !== 'undefined' && CSS.supports('selector(:dir(rtl))'));

/**
 * Short copyable text (a command, a key, a color, a link) in a soft-body box with a built-in copy button.
 *
 * @element droplet-snippet
 *
 * @slot - The text to show and copy; a slotted `<code>` is fine.
 *
 * @attr {string} value - Text to copy when it should differ from what's shown; unset copies the shown text.
 * @attr {boolean} multiline - Keep line breaks and spacing as authored, scrolling long content; otherwise one trimmed line that scrolls sideways.
 * @attr {boolean} disabled - Disable the copy button; the text stays readable and selectable.
 * @attr {string} label - The copy button's accessible name (default "Copy"); wins over `aria-label`.
 * @attr {string} copied-label - Announced after a copy (default "Copied").
 * @attr {string} failed-label - Announced when the clipboard refuses (default "Couldn’t copy").
 * @attr {string} text-label - Accessible name of the text area while it overflows and scrolls; unset uses the start of the text.
 * @attr {"small"|"medium"|"large"} size - Text size, padding, and radius.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Fill hue; unset paints the theme surface.
 * @attr {string} color - Any CSS color for the fill (beats intent and variant); text on it turns white or near-black, whichever reads better.
 * @attr {"accent"|"neutral"|"info"|"success"|"warning"|"danger"|"highlight"} intent - Semantic color role (never an ARIA role); beats variant.
 * @attr {string} feel - Registered feel preset driving the physics; inherits from a `data-droplet-feel` scope.
 * @attr {"low"|"medium"|"high"} quality - Caps physics cost (med/lo/hi aliases accepted); inherits from a `data-droplet-quality` scope.
 * @attr {string} material - Registered material preset: "matte" (the default) or "gloss" (Experimental); inherits from a `data-droplet-material` scope.
 * @attr {number} gloss - Sheen sharpness 0–1 for a lit material (Experimental); defaults to the material's sharpness.
 * @attr {number} softness - Feel knob 0–1: how far the surface gives under a press; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} bounce - Feel knob 0–1: how long it keeps wobbling before it settles; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} viscosity - Feel knob 0–1: how thick and slow it moves; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} spread - Feel knob 0–1: how far a dent travels around the edge; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} depth - Feel knob 0–1: how far it presses in and tilts; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {number} intensity - Feel knob 0–1: master gain on every push the surface takes; unset keeps the feel preset's setting, and 0.5 is neutral.
 * @attr {"none"} idle - "none" stills the feel's resting ripple (liquid, plasma, and gas ripple at rest); unset leaves the feel in charge.
 *
 * @prop {string} value - The text a copy writes: the `value` attribute, else the shown text; setting null clears the override.
 * @prop {boolean} disabled - Reflects the `disabled` attribute.
 * @prop {boolean} multiline - Reflects the `multiline` attribute.
 *
 * @fires copied - After a successful copy; `detail.text` is what was written. Bubbles, composed, not cancelable.
 *
 * @csspart text - The scrolling text area.
 * @csspart button - The inner native copy <button>.
 *
 * @cssprop [--droplet-snippet-font] - Font family, the theme's mono stack by default.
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

  /** Writes `value` to the clipboard; resolves true on success and false when the clipboard refuses or the snippet is disabled, never throwing. */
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

    if (ok && this.body && this.body.config.pokeWave > 0) {
      const rect = this.button.getBoundingClientRect();

      this.ripple({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, 0.5);
    }

    this.resultTimer = window.setTimeout(() => this.clearResult(), RESULT_MS);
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
    // An inherited dir flip moves the button with no resize to observe, so a resting snippet re-measures on approach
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
      // A blank label and blank text would leave the region unnamed, so the button's translatable label stands in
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
    if (!this.button || !this.body) {
      return;
    }

    const hostRect = this.getBoundingClientRect();
    const rect     = this.button.getBoundingClientRect();
    const invX     = hostRect.width > 0 && this.offsetWidth > 0 ? this.offsetWidth / hostRect.width : 1;
    const invY     = hostRect.height > 0 && this.offsetHeight > 0 ? this.offsetHeight / hostRect.height : 1;
    const width    = rect.width * invX;
    const height   = rect.height * invY;

    if (width < 1 || height < 1) {
      return;
    }

    this.buttonAt = {
      x: (rect.left + rect.width / 2 - hostRect.left) * invX - this.boxOffset.x,
      y: (rect.top + rect.height / 2 - hostRect.top) * invY - this.boxOffset.y,
    };

    const radius = Math.min(parseFloat(readToken(getComputedStyle(this), 'snippet-radius')) || 14, Math.min(width, height) / 2) * 0.7;

    if (this.buttonBody) {
      this.buttonBody.resize(width, height, radius);
    } else {
      this.buttonBody = this.createBody({ width, height, radius });
    }

    this.syncOverflow();
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    const button = this.buttonBody;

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

    return !body.isResting() || (!!button && !button.isResting());
  }

  // The label color thinned over the box, so the button reads on any fill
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
