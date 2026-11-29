import { canonicalizeSize }  from '../../utilities/index.js';
import { escapeHTML }        from '../../utilities/index.js';

import { ensureThemeTokens } from '../../theme/index.js';
import { HTMLElementBase }   from '../../element/base.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import dividerStyles         from './divider.css?inline';
import { hostRelink } from '../../theme/relink.js';

/**
 * A hairline separator, optionally labeled.
 *
 * @element droplet-divider
 *
 * @slot - Optional label, text or markup, shown in the middle of the rule; the `content` attribute replaces it.
 *
 * @attr {"horizontal"|"vertical"} direction - Orientation of the rule.
 * @attr {string} content - Label text (alternative to slotted text).
 * @attr {"small"|"medium"|"large"} size - Label typography scale.
 *
 * @cssprop [--droplet-divider] - Line color.
 */
export class DropletDivider extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return defineDivider(options);
  }

  built = false;

  // Slotchange misses edits to a text node's data
  textObserver = new MutationObserver(() => this.syncLabel());

  static get observedAttributes (): string[] {
    return ['direction', 'content', 'size'];
  }

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
    canonicalizeSize(this);

    this.textObserver.observe(this, { characterData: true, subtree: true });

    if (this.built) {
      this.syncLabel();
      return;
    }

    this.built = true;

    this.setAttribute('role', 'separator');

    this.attachShadow({ mode: 'open' });

    this.render();
  }

  disconnectedCallback (): void {
    this.textObserver.disconnect();
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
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
  get content (): string {
    return this.getAttribute('content') ?? (this.textContent ?? '').trim();
  }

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

    // The content attribute beats slotted children, so it renders without a slot
    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${dividerStyles}</style>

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
