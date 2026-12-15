import { DropletFormField }   from '../../element/form-field.js';
import { FIELD_ATTRIBUTES } from '../../element/form-field.js';
import { FIELD_REPLAYED }   from '../../element/form-field.js';
import { implicitlySubmit } from '../../element/form-field.js';
import type { Shape }       from '../../element/index.js';

import { clamp }            from '../../utilities/index.js';
import { isRTL }            from '../../utilities/index.js';
import { reflectAttribute } from '../../utilities/index.js';
import { defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import inputStyles          from './input.css?inline';

// The types that block HTML implicit submission, which are also the supported text types
const BLOCKING_TYPES = new Set([
  'text', 'search', 'url', 'tel', 'email', 'password', 'date', 'month',
  'week', 'time', 'datetime-local', 'number',
]);

// Anything else runs as text, like an unknown native type
function fieldType (value: string | null): string {
  const type = (value ?? '').toLowerCase();

  return BLOCKING_TYPES.has(type) || type === 'file' ? type : 'text';
}

/**
 * A single-line text field on a soft-body surface.
 *
 * @element droplet-input
 *
 * @attr {string} [value=""] - Default text value. While clean, changing this attribute replaces the inner input value and updates the submitted form value. The `value` property holds the live value.
 * @attr {string} placeholder - Hint text that appears while the field is empty. The field paints it in the muted text token color.
 * @attr {"text"|"search"|"email"|"url"|"tel"|"password"|"number"|"date"|"month"|"week"|"time"|"datetime-local"|"file"} [type=text] - Input type: `text`, `search`, `email`, `url`, `tel`, `password`, `number`, `date`, `month`, `week`, `time`, `datetime-local`, or `file`. Any other value runs the inner control as `text` and keeps the authored attribute, as a native input does. That includes `checkbox`, `radio`, `range`, `color`, `hidden`, and button types. A named `file` field submits its files under `name`. With no file chosen, it submits one empty file entry like a native input, but `jelly-input` submits nothing. Password fields measure bullet glyphs for the caret ripple.
 * @attr {string} label - Accessible name for the field. The control sets `aria-label` on the inner native input to this text. Use it when no visible `<label>` exists.
 * @attr {string} name - Form field name that submits with the value through `ElementInternals`.
 * @attr {boolean} [disabled=false] - Disables the inner input, removes it from the tab order, and paints the surface with the platinum token.
 * @attr {boolean} [readonly=false] - Makes the inner input read-only while keeping it focusable.
 * @attr {boolean} required - Requires a value to submit. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). An empty field reports `valueMissing`.
 * @attr {number} minlength - Minimum length of user-entered text. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). Shorter text reports `tooShort`.
 * @attr {number} maxlength - Maximum length of user-entered text. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). The inner input stops accepting text past this length.
 * @attr {string} pattern - Regular expression the value must match. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`). A value that fails to match the whole pattern reports `patternMismatch`.
 * @attr {string} min - Minimum value for numeric and date/time types. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`).
 * @attr {string} max - Maximum value for numeric and date/time types. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`).
 * @attr {string} step - Step granularity for numeric and date/time types. The control forwards this to the inner native input and enforces constraint validation (`validity`, `checkValidity()`, `:invalid`, `:state(user-invalid)`).
 * @attr {string} inputmode - Virtual keyboard hint that the control forwards to the inner input.
 * @attr {string} enterkeyhint - Label hint for the virtual keyboard's Enter key. The control forwards it to the inner input.
 * @attr {string} autocomplete - Native autocomplete hint that the control forwards to the inner input. The control ignores it while `no-autofill` is present.
 * @attr {boolean} [no-autofill=false] - Suppresses browser and password-manager autofill. It sets `autocomplete="off"`, disables `autocorrect`, `autocapitalize`, and `spellcheck`, and sets `data-lpignore`, `data-1p-ignore`, `data-bwignore`, and `data-form-type`, which ask the common password managers to skip the field.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale: `small` (220×46), `medium` (280×56), or `large` (340×64). The control accepts `sm`, `md`, and `lg` and rewrites them in place, including on dynamic changes.
 * @attrset physics
 * @attrset idle
 *
 * @prop {string} value - The live value. Setting it marks the value dirty and fires no event.
 * @prop {string} defaultValue - Reflects the `value` attribute.
 * @prop {string} name - Reflects `name`.
 * @prop {string} type - Reflects `type`. It reads the sanitized type, which is `text` for an unsupported type.
 * @prop {boolean} disabled - Reflects `disabled`.
 * @prop {boolean} required - Reflects `required`.
 * @prop {boolean} readOnly - Reflects `readonly`.
 * @prop {string} placeholder - Reflects `placeholder`.
 * @prop {number} minLength - Reflects `minlength`. The value is -1 when the attribute is absent.
 * @prop {number} maxLength - Reflects `maxlength`. The value is -1 when the attribute is absent.
 * @prop {string} pattern - Reflects `pattern`.
 * @prop {string} min - Reflects `min`.
 * @prop {string} max - Reflects `max`.
 * @prop {string} step - Reflects `step`.
 * @prop {string} autocomplete - Reflects `autocomplete`.
 * @prop {HTMLFormElement | null} form - The form owner. Read-only.
 * @prop {NodeList} labels - The labels associated with the field. Read-only.
 * @prop {ValidityState} validity - Constraint validation state. Read-only.
 * @prop {string} validationMessage - The current validation message. Read-only.
 * @prop {boolean} willValidate - Whether the field takes part in constraint validation. Read-only.
 *
 * @fires {CustomEvent<null>} change - Fires from the host when the user commits the value. It is a composed, bubbling `CustomEvent` because native `change` does not cross shadow boundaries.
 * @fires {Event} input - Fires on every edit after the form value updates. This is the native `input` event, which bubbles and crosses shadow boundaries.
 * @fires {CustomEvent<{ tier: string | null, quality: string, lensScale: number, reason: string }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame after paint. The glass guard can lower the quality and the lens scale. `renderingTier` describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart droplet - Canvas from `DropletElement` that paints the soft body, fill, border, and focus ring.
 * @csspart input - The inner native `<input>` element.
 * @csspart ring - Forced-colors fallback for the focus ring. It stays transparent outside forced-colors mode because the canvas paints the ring.
 *
 * @cssprop [--droplet-fill] - Resting surface fill.
 * @cssprop [--droplet-accent] - Focused-border accent color.
 * @cssprop [--droplet-input-radius=16px] - Corner radius of the painted surface.
 * @prop {string} value - Gets the live text value from the native input once it exists. Setting the value marks it dirty and updates the submitted form value. The setter fires no event.
 */
export class DropletInput extends DropletFormField {

  static define (options?: DefineOptions): DefineResult {
    return defineInput(options);
  }

  static override CONSTRAINTS: readonly string[] = [
    'required', 'minlength', 'maxlength', 'pattern', 'min', 'max', 'step', 'inputmode', 'enterkeyhint',
  ];

  input!: HTMLInputElement;
  measure: CanvasRenderingContext2D | null = null;

  static get observedAttributes (): string[] {
    return [...FIELD_ATTRIBUTES, ...DropletInput.CONSTRAINTS, 'type', 'name'];
  }

  static override fieldReplayed (): readonly string[] {
    return [...FIELD_REPLAYED, 'type', 'pattern', 'min', 'max', 'step'];
  }

  override styles (): string {
    return inputStyles;
  }

  override content (): string {
    return `<input part="input" /><div class="ring" part="ring" aria-hidden="true"></div>`;
  }

  override shape (width: number, height: number): Shape {
    const w = width - 8;
    const h = height - 8;

    const declared = parseFloat(readToken(getComputedStyle(this), 'input-radius'));
    const radius   = Number.isFinite(declared) ? Math.min(declared, h / 2) : Math.min(16, h / 2);

    return { width: w, height: h, radius };
  }

  override onBuilt (): void {
    this.input = this.shadowRoot!.querySelector('input')!;

    // The type sanitizes the value, so it has to land first
    this.input.type = fieldType(this.getAttribute('type'));
    this.attachControl(this.input);

    this.input.addEventListener('keydown', this);
  }

  override handleEvent (event: Event): void {
    if (event.type === 'keydown') {
      this.handleKeydown(event as KeyboardEvent);
    } else {
      super.handleEvent(event);
    }
  }

  override handleFocus (): void {
    super.handleFocus();
    this.centerPop(0.7);
  }

  override handleInput (): void {
    if (!this.reducedMotion && this.body) {
      const x = this.caretLocalX();
      const h = this.body.height / 2;

      this.body.pulseAt(x, -h, 0.34);
      this.body.pulseAt(x, h, 0.34);
      this.requestFrame();
    }

    // No re-emit: the native input event is composed
  }

  // Submits after dispatch, so a host listener can still preventDefault() it
  handleKeydown (event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) {
      return;
    }

    setTimeout(() => {
      const form = this.internals.form;

      if (!event.defaultPrevented && form && this.isConnected) {
        implicitlySubmit(form);
      }
    });
  }

  override blocksImplicitSubmission (): boolean {
    return BLOCKING_TYPES.has(this.type);
  }

  // Body-local x (0 is the center, +x is right) in LTR and RTL alike
  caretLocalX (): number {
    const input = this.input;
    let caret: number | null;

    try {
      caret = input.selectionStart;
    } catch {
      caret = null; // number and email throw in older engines
    }

    if (caret == null) {
      caret = input.value.length;
    }

    const cs = getComputedStyle(input);

    if (!this.measure) {
      this.measure = document.createElement('canvas').getContext('2d');
    }
    const measure = this.measure!;

    measure.font = cs.font || `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

    const shown = input.type === 'password'
      ? '•'.repeat(caret)
      : input.value.slice(0, caret);
    const textWidth = measure.measureText(shown).width;

    // In RTL, scrollLeft runs negative from the right edge
    const rtl            = isRTL(this);
    const paddingStart   = parseFloat(cs.paddingInlineStart || (rtl ? cs.paddingRight : cs.paddingLeft)) || 0;
    const scrolled       = rtl ? -input.scrollLeft : input.scrollLeft;
    const caretFromStart = paddingStart + textWidth - scrolled;

    const localX = rtl
      ? input.clientWidth / 2 - caretFromStart
      : caretFromStart - input.clientWidth / 2;

    const half = this.body!.width / 2;

    return clamp(localX, -half + 6, half - 6);
  }

  override sync (name: string): void {
    if (name === 'type' && this.input) {
      const wasFile = this.input.type === 'file';

      this.input.type = fieldType(this.getAttribute('type'));

      // HTML type-change steps: leaving file clears the dirty flag
      if (wasFile && this.input.type !== 'file') {
        this.dirty = false;
      }

      if (this.dirty) {
        this.syncFormValue();
      } else {
        this.applyValue(this.defaultValue);
      }
    }

    // File entries are keyed by the name
    if (name === 'name' && this.input?.type === 'file') {
      this.syncFormValue();
    }

    super.sync(name);
  }

  // FormData entries submit even from an unnamed host, hence the name check
  override formValue (): string | FormData | null {
    const input = this.input;

    if (input.type !== 'file') {
      return input.value;
    }

    const files = Array.from(input.files ?? []);

    if (!this.name || (!files.length && isLegacy(this))) {
      return null;
    }

    const data = new FormData();

    if (!files.length) {
      data.append(this.name, new File([], '', { type: 'application/octet-stream' }));
    }

    for (const file of files) {
      data.append(this.name, file);
    }

    return data;
  }

  get type (): string {
    return this.input ? this.input.type : fieldType(this.getAttribute('type'));
  }

  set type (v: string) {
    reflectAttribute(this, 'type', v);
  }

  get pattern (): string {
    return this.getAttribute('pattern') ?? '';
  }

  set pattern (v: string) {
    reflectAttribute(this, 'pattern', v);
  }

  get min (): string {
    return this.getAttribute('min') ?? '';
  }

  set min (v: string) {
    reflectAttribute(this, 'min', v);
  }

  get max (): string {
    return this.getAttribute('max') ?? '';
  }

  set max (v: string) {
    reflectAttribute(this, 'max', v);
  }

  get step (): string {
    return this.getAttribute('step') ?? '';
  }

  set step (v: string) {
    reflectAttribute(this, 'step', v);
  }

}

export function defineInput (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.input, DropletInput]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-input': DropletInput;
  }
}
