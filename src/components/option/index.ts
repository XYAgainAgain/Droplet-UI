import { DropletPlainElement } from '../../element/plain.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

interface OptionParent extends HTMLElement {
  syncOptions?: () => void;
}

/**
 * Declarative option data for `<droplet-select>`. Hidden from layout.
 *
 * @element droplet-option
 *
 * @slot - The option's visible label text. The parent escapes plain text before rendering, so markup displays literally and never parses.
 *
 * @attr {string} value - The value the parent select submits and reflects when the user chooses this option. When omitted, it uses the trimmed text content instead.
 * @attr {boolean} [selected=false] - Marks this option as the initial and current selection. The parent select updates it as the user picks options so only the chosen option keeps it.
 * @attr {boolean} [disabled=false] - Makes the option unselectable. The parent select dims its row, skips it during keyboard navigation, and ignores clicks on it.
 */
export class DropletOption extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineOption(options);
  }

  static get observedAttributes (): string[] {
    return ['value', 'selected', 'disabled'];
  }

  /** The `value` attribute, or the trimmed text content when omitted. Setting it writes the `value` attribute. */
  get value (): string {
    return this.hasAttribute('value')
      ? this.getAttribute('value') ?? ''
      : (this.textContent ?? '').trim();
  }

  set value (value: string) {
    this.setAttribute('value', String(value));
  }

  /** Read-only. The trimmed text content for the trigger and the listbox row. */
  get label (): string {
    return (this.textContent ?? '').trim();
  }

  /** Read-only. `true` when the `disabled` attribute is present. */
  get disabled (): boolean {
    return this.hasAttribute('disabled');
  }

  attributeChangedCallback (): void {
    (this.closest(anyTag('select')) as OptionParent | null)?.syncOptions?.();
  }

  override connectedCallback (): void {
    super.connectedCallback();
    this.style.display = 'none';
    (this.closest(anyTag('select')) as OptionParent | null)?.syncOptions?.();
  }

}

export function defineOption (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.option, DropletOption]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-option': DropletOption;
  }
}
