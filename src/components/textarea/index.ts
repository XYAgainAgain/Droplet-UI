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
 * @attr {string} [value=""] - Default text value. While clean, changing this attribute replaces the content, updates the submitted form value, and adjusts the height. The `value` property holds the live value.
 * @attr {string} placeholder - Hint text that appears while the field is empty. The field paints it in the muted text token color.
 * @attr {number} rows - Initial visible rows for the inner textarea. Auto-sizing still grows the field with content.
 * @attr {string} label - Accessible name for the field. The control sets `aria-label` on the inner native textarea to this text.
 * @attr {string} name - Form field name that submits with the value through `ElementInternals`.
 * @attr {boolean} [disabled=false] - Disables the inner textarea, removes it from the tab order, and paints the surface with the platinum token.
 * @attr {boolean} [readonly=false] - Makes the inner textarea read-only while keeping it focusable.
 * @attr {boolean} required - Requires a value to submit. The control forwards this to the inner native textarea and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). An empty field reports `valueMissing`.
 * @attr {number} minlength - Minimum length of user-entered text. The control forwards this to the inner native textarea and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). Shorter text reports `tooShort`.
 * @attr {number} maxlength - Maximum length of user-entered text. The control forwards this to the inner native textarea and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). The inner textarea stops accepting text past this length.
 * @attr {string} inputmode - Virtual keyboard hint that the control forwards to the inner textarea.
 * @attr {string} enterkeyhint - Label hint for the virtual keyboard's Enter key. The control forwards it to the inner textarea.
 * @attr {string} autocomplete - Native autocomplete hint that the control forwards to the inner textarea. The control ignores it while `no-autofill` is present.
 * @attr {boolean} [no-autofill=false] - Suppresses browser and password-manager autofill. It sets `autocomplete="off"`, disables `autocorrect`, `autocapitalize`, and `spellcheck`, and sets the opt-out attributes common password managers respect.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale. Host width is 280, 320, or 380 px across `small`, `medium`, and `large`. Min-height is 76, 96, or 124 px. The control accepts `sm`, `md`, and `lg` and rewrites them in place, including on dynamic changes.
 * @attrset physics
 * @attrset idle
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
 * @fires {CustomEvent<null>} change - Fires from the host when the user commits the value. It is a composed, bubbling `CustomEvent` because native `change` does not cross shadow boundaries.
 * @fires {Event} input - Fires on every edit after the form value updates and the height adjusts. This is the native `input` event, which bubbles and crosses shadow boundaries.
 * @fires {CustomEvent<{ tier: string | null, quality: string, lensScale: number, reason: string }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame after paint. The glass guard can lower the quality and the lens scale. `renderingTier` describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart droplet - Canvas from `DropletElement` that paints the soft body, fill, border, and focus ring.
 * @csspart textarea - The inner native `<textarea>` element.
 * @csspart ring - Forced-colors fallback for the focus ring. It stays transparent outside forced-colors mode because the canvas paints the ring.
 *
 * @cssprop [--droplet-textarea-max-height=240px] - Cap for the auto-grow height.
 * @cssprop [--droplet-fill] - Resting surface fill.
 * @prop {string} value - Gets the live text value from the native textarea once it exists. Setting the value marks it dirty and updates the submitted form value. The setter fires no event. Setting the value also adjusts the height.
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
