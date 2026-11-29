import { DropletFormField }   from '../../element/form-field.js';
import { FIELD_ATTRIBUTES } from '../../element/form-field.js';
import type { Shape }       from '../../element/index.js';

import { clamp }            from '../../utilities/index.js';
import { isRTL }            from '../../utilities/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import textareaStyles       from './textarea.css?inline';

const MIRRORED_STYLES = [
  'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant',
  'letterSpacing', 'textTransform', 'wordSpacing', 'lineHeight',
  'textIndent', 'tabSize', 'textAlign', 'wordBreak',
];

/**
 * A multi-line text field that auto-grows with its content.
 *
 * @element droplet-textarea
 *
 * @attr {string} value - The default value; the `value` property holds the live value.
 * @attr {string} placeholder - Placeholder text.
 * @attr {number} rows - Initial visible rows.
 * @attr {string} label - Accessible name for the field.
 * @attr {string} name - Form field name submitted with the value.
 * @attr {boolean} disabled - Disable the field and remove it from the tab order.
 * @attr {boolean} readonly - Make the field read-only.
 * @attr {boolean} required - The field must have a value to submit.
 * @attr {number} minlength - Minimum length of a user-entered value.
 * @attr {number} maxlength - Maximum length of a user-entered value.
 * @attr {string} inputmode - Virtual keyboard hint.
 * @attr {string} enterkeyhint - Label hint for the virtual keyboard's Enter key.
 * @attr {string} autocomplete - Native autocomplete hint.
 * @attr {boolean} no-autofill - Opt out of browser and password-manager autofill.
 * @attr {"small"|"medium"|"large"} size - Control size.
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
 * @prop {string} value - The live value; setting it marks the value dirty and fires no event.
 * @prop {string} defaultValue - Reflects the `value` attribute.
 * @prop {string} name - Reflects `name`.
 * @prop {boolean} disabled - Reflects `disabled`.
 * @prop {boolean} required - Reflects `required`.
 * @prop {boolean} readOnly - Reflects `readonly`.
 * @prop {string} placeholder - Reflects `placeholder`.
 * @prop {number} minLength - Reflects `minlength` (-1 when absent).
 * @prop {number} maxLength - Reflects `maxlength` (-1 when absent).
 * @prop {string} autocomplete - Reflects `autocomplete`.
 * @prop {HTMLFormElement | null} form - The form owner (read-only).
 * @prop {NodeList} labels - The labels associated with the field (read-only).
 * @prop {ValidityState} validity - Constraint validation state (read-only).
 * @prop {string} validationMessage - The current validation message (read-only).
 * @prop {boolean} willValidate - Whether the field takes part in constraint validation (read-only).
 *
 * @fires change - When the value is committed (native change).
 * @fires input - On every keystroke (native input, bubbles composed).
 *
 * @csspart textarea - The native textarea element.
 * @csspart ring - The forced-colors focus-ring fallback.
 *
 * @cssprop [--droplet-textarea-max-height=240px] - Cap for the auto-grow height.
 * @cssprop [--droplet-fill] - Resting surface fill.
 */
export class DropletTextarea extends DropletFormField {

  static define (options?: DefineOptions): DefineResult {
    return defineTextarea(options);
  }

  textarea!: HTMLTextAreaElement;
  textareaResizeObserver: ResizeObserver | null = null;
  mirror: HTMLDivElement | null = null;

  static get observedAttributes (): string[] {
    return [...FIELD_ATTRIBUTES, ...DropletTextarea.CONSTRAINTS, 'rows'];
  }

  override styles (): string {
    return textareaStyles;
  }

  override content (): string {
    return `<textarea part="textarea"></textarea><div class="ring" part="ring" aria-hidden="true"></div>`;
  }

  override shape (width: number, height: number): Shape {
    const w = width - 8;
    const h = height - 8;

    const declared = parseFloat(readToken(getComputedStyle(this), 'textarea-radius'));
    const radius   = Number.isFinite(declared) ? Math.min(declared, h / 2) : Math.min(20, h / 2);

    return { width: w, height: h, radius };
  }

  override onBuilt (): void {
    this.textarea = this.shadowRoot!.querySelector('textarea')!;

    this.attachControl(this.textarea);
    this.sync('rows');

    // CSS min/max-height changes resize it too, not just autoSize()
    this.textareaResizeObserver = new ResizeObserver(() => this.applyShape());
    this.textareaResizeObserver.observe(this.textarea);
  }

  override connectedCallback (): void {
    super.connectedCallback();

    if (this.textarea && !this.textareaResizeObserver) {
      this.textareaResizeObserver = new ResizeObserver(() => this.applyShape());
      this.textareaResizeObserver.observe(this.textarea);
    }
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    if (this.textareaResizeObserver) {
      this.textareaResizeObserver.disconnect();
      this.textareaResizeObserver = null;
    }
  }

  override handleFocus (): void {
    super.handleFocus();
    this.centerPop(0.6);
  }

  override handleInput (): void {
    this.autoSize();

    if (!this.reducedMotion && this.body) {
      const { x, y } = this.caretLocalPoint();

      this.body.pulseAt(x, y, 0.5);
      this.requestFrame();
    }

    // No re-emit: the native composed input event already reaches consumers
  }

  override onValueApplied (): void {
    this.autoSize();
  }

  // CSS max-height caps the growth
  autoSize (): void {
    if (!this.textarea) {
      return;
    }

    this.textarea.style.height = 'auto';
    this.textarea.style.height = `${this.textarea.scrollHeight}px`;

    this.applyShape();
  }

  // Body-local caret point (0,0 is the center), measured in a hidden layout mirror
  caretLocalPoint (): { x: number; y: number } {
    const ta = this.textarea;
    let caret: number | null;

    try {
      caret = ta.selectionStart;
    } catch {
      caret = null;
    }

    if (caret == null) {
      caret = ta.value.length;
    }

    const cs  = getComputedStyle(ta);
    const div = this.mirror || (this.mirror = document.createElement('div'));
    const s   = div.style;

    s.position     = 'absolute';
    s.top          = '0';
    s.left         = '-9999px';
    s.visibility   = 'hidden';
    s.whiteSpace   = 'pre-wrap';
    s.overflowWrap = 'break-word';
    s.boxSizing    = 'content-box';

    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;

    s.width = `${ta.clientWidth - padL - padR}px`;

    const source = cs as unknown as Record<string, string>;
    const dest   = s as unknown as Record<string, string>;

    for (const property of MIRRORED_STYLES) {
      dest[property] = source[property] ?? '';
    }

    div.textContent = ta.value.slice(0, caret);

    const marker = document.createElement('span');

    marker.textContent = ta.value.slice(caret) || '.';
    div.appendChild(marker);

    // In RTL, scrollLeft runs from 0 down to negative
    this.shadowRoot!.appendChild(div);

    const maxScrollX = ta.scrollWidth - ta.clientWidth;
    const scrollX    = isRTL(this) ? ta.scrollLeft + maxScrollX : ta.scrollLeft;
    const caretX     = marker.offsetLeft - scrollX;
    const caretY     = marker.offsetTop - ta.scrollTop;

    this.shadowRoot!.removeChild(div);
    div.removeChild(marker);

    const localX = caretX - ta.offsetWidth / 2;
    const localY = caretY - ta.offsetHeight / 2;
    const halfW  = this.body!.width / 2 - 6;
    const halfH  = this.body!.height / 2 - 6;

    return {
      x: clamp(localX, -halfW, halfW),
      y: clamp(localY, -halfH, halfH),
    };
  }

  override sync (name: string): void {
    if (name === 'rows' && this.textarea) {
      const rows = this.getAttribute('rows');

      if (rows == null) {
        this.textarea.removeAttribute('rows');
      } else {
        this.textarea.setAttribute('rows', rows);
      }

      this.autoSize();
    }

    super.sync(name);
  }

}

export function defineTextarea (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.textarea, DropletTextarea]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-textarea': DropletTextarea;
  }
}
