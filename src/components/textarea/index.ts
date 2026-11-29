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
 * @attr {string} value - The default value. The `value` property holds the live value.
 * @attr {string} placeholder - Placeholder text.
 * @attr {number} rows - Initial visible rows.
 * @attr {string} label - Accessible name for the field.
 * @attr {string} name - Form field name submitted with the value.
 * @attr {boolean} disabled - Disables the field and removes it from the tab order.
 * @attr {boolean} readonly - Makes the field read-only.
 * @attr {boolean} required - The field must have a value to submit.
 * @attr {number} minlength - Minimum length of a user-entered value.
 * @attr {number} maxlength - Maximum length of a user-entered value.
 * @attr {string} inputmode - Virtual keyboard hint.
 * @attr {string} enterkeyhint - Label hint for the virtual keyboard's Enter key.
 * @attr {string} autocomplete - Native autocomplete hint.
 * @attr {boolean} no-autofill - Disables browser and password-manager autofill for the field.
 * @attr {"small"|"medium"|"large"} size - Control size.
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
 * @prop {string} value - The live value. Setting it marks the value dirty and fires no event.
 * @prop {string} defaultValue - Reflects the `value` attribute.
 * @prop {string} name - Reflects `name`.
 * @prop {boolean} disabled - Reflects `disabled`.
 * @prop {boolean} required - Reflects `required`.
 * @prop {boolean} readOnly - Reflects `readonly`.
 * @prop {string} placeholder - Reflects `placeholder`.
 * @prop {number} minLength - Reflects `minlength`. The value is -1 when the attribute is absent.
 * @prop {number} maxLength - Reflects `maxlength`. The value is -1 when the attribute is absent.
 * @prop {string} autocomplete - Reflects `autocomplete`.
 * @prop {HTMLFormElement | null} form - The form owner. Read-only.
 * @prop {NodeList} labels - The labels associated with the field. Read-only.
 * @prop {ValidityState} validity - Constraint validation state. Read-only.
 * @prop {string} validationMessage - The current validation message. Read-only.
 * @prop {boolean} willValidate - Whether the field takes part in constraint validation. Read-only.
 *
 * @fires change - When the value is committed. This is the native `change` event.
 * @fires input - On every keystroke. This is the native `input` event, which bubbles and is composed.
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

    this.shadowRoot!.appendChild(div);

    // In RTL, scrollLeft runs from 0 down to negative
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
