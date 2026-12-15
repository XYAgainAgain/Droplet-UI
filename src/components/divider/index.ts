import { canonicalizeSize }  from '../../utilities/index.js';
import { escapeHTML }        from '../../utilities/index.js';

import { DropletPlainElement } from '../../element/plain.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import dividerStyles         from './divider.css?inline';

/**
 * A hairline separator, optionally labeled.
 *
 * @element droplet-divider
 *
 * @slot - Optional text or markup label in the middle of the rule. The label updates live. The `content` attribute replaces it.
 *
 * @attr {"horizontal"|"vertical"} [direction=horizontal] - Sets the rule orientation. `vertical` draws a column rule instead of a row rule.
 * @attr {string} content - Sets the label text. When unset, the divider uses slotted text instead.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the label typography scale.
 *
 * @cssprop [--droplet-divider] - Line color.
 */
export class DropletDivider extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineDivider(options);
  }

  built = false;

  // Slotchange misses edits to a text node's data
  textObserver = new MutationObserver(() => this.syncLabel());

  static get observedAttributes (): string[] {
    return ['direction', 'content', 'size'];
  }

  override connectedCallback (): void {
    super.connectedCallback();
    canonicalizeSize(this);

    this.textObserver.observe(this, { characterData: true, subtree: true });

    if (this.built) {
      this.syncLabel();
      return;
    }

    this.built = true;

    this.setAttribute('role', 'separator');

    this.buildShadow(dividerStyles);

    this.render();
  }

  disconnectedCallback (): void {
    this.textObserver.disconnect();
  }

  attributeChangedCallback (name: string): void {
    if (name === 'size') {
      canonicalizeSize(this);
    }

    if (this.built) {
      this.render();
    }
  }

  // `label` is an alias here; elsewhere in the library `label` means the aria-label
  /** Read-only. Returns the resolved visible text from the `content` attribute, or from slotted text when unset. */
  get content (): string {
    return this.getAttribute('content') ?? (this.textContent ?? '').trim();
  }

  /** Read-only alias of `content` for compatibility. On other components, `label` means the `aria-label`. */
  get label (): string {
    return this.content;
  }

  render (): void {
    const vertical = this.getAttribute('direction') === 'vertical';
    const content  = this.getAttribute('content');

    if (vertical) {
      this.setAttribute('aria-orientation', 'vertical');
    } else {
      this.removeAttribute('aria-orientation');
    }

    this.shadowRoot!.innerHTML = `
      ${this.shadowStyle(dividerStyles)}

      <div class="line"></div>
      <div class="labeled${vertical ? ' vertical' : ''}"><span class="label">${content === null ? '<slot></slot>' : escapeHTML(content)}</span></div>
    `;

    this.shadowRoot!.querySelector('slot')?.addEventListener('slotchange', () => this.syncLabel());

    this.syncLabel();
  }

  hasLabel (): boolean {
    const content = this.getAttribute('content');

    if (content !== null) {
      return content !== '';
    }

    const nodes = this.shadowRoot?.querySelector('slot')?.assignedNodes({ flatten: true }) ?? [];

    return nodes.some((node) => node.nodeType === Node.ELEMENT_NODE || (node.textContent ?? '').trim() !== '');
  }

  syncLabel (): void {
    const root = this.shadowRoot;

    if (!root) {
      return;
    }

    const labeled = this.hasLabel();

    root.querySelector<HTMLElement>('.line')!.hidden    = labeled;
    root.querySelector<HTMLElement>('.labeled')!.hidden = !labeled;
  }

}

export function defineDivider (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.divider, DropletDivider]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-divider': DropletDivider;
  }
}
