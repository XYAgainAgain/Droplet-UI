import { canonicalizeSize }  from '../../utilities/index.js';

import { ensureThemeTokens } from '../../theme/index.js';
import { HTMLElementBase }   from '../../element/base.js';
import { defineStrict, isLibraryTag, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import labelStyles           from './label.css?inline';
import { hostRelink } from '../../theme/relink.js';

/**
 * A form label that focuses its `for` target and gives it an accessible name across shadow roots.
 *
 * @element droplet-label
 *
 * @slot - The label text.
 *
 * @attr {string} for - Id of the control this label names.
 * @attr {boolean} required - Shows a required marker and sets `aria-required`.
 * @attr {"small"|"medium"|"large"} size - Label typography scale.
 *
 * @csspart label - The label element.
 */
export class DropletLabel extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return defineLabel(options);
  }

  built = false;

  label!: HTMLLabelElement;

  static get observedAttributes (): string[] {
    return ['for', 'required', 'size'];
  }

  // Editing slotted text in place fires no slotchange
  textObserver = new MutationObserver(() => this.sync());

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
    canonicalizeSize(this);

    this.textObserver.observe(this, { characterData: true, childList: true, subtree: true });

    if (this.built) {
      this.sync();
      return;
    }

    this.built = true;

    this.attachShadow({ mode: 'open' });

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${labelStyles}</style>

      <label part="label">
        <slot></slot>
        <span class="required" aria-hidden="true">*</span>
        <span class="sr-required">(required)</span>
      </label>
    `;

    this.label = this.shadowRoot!.querySelector('label')!;

    this.label.addEventListener('click', () => this.focusTarget());

    this.shadowRoot!.querySelector('slot')!.addEventListener('slotchange', () => this.sync());

    this.sync();

    // A target parsed after the label exists by DOMContentLoaded
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { if (this.isConnected) this.sync(); }, { once: true });
    }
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
      this.sync();
    }
  }

  get target (): HTMLElement | null {
    const id = this.getAttribute('for');

    if (!id) {
      return null;
    }

    const root = this.getRootNode() as Document | ShadowRoot;

    return root.getElementById?.(id) ?? document.getElementById(id);
  }

  focusTarget (): void {
    this.sync();
    this.target?.focus?.();
  }

  // Where this label wrote, so it never updates or clears an author's attribute
  namedTarget: HTMLElement | null = null;
  namedText = '';
  requiredTarget: HTMLElement | null = null;

  // The `label` attribute crosses shadow roots where aria-labelledby idrefs can't
  sync (): void {
    const target = this.target;
    const text   = (this.textContent ?? '').trim();
    const named  = this.namedTarget;
    const ours   = named !== null && named.getAttribute('label') === this.namedText;

    if (named && ours && (named !== target || !text)) {
      named.removeAttribute('label');
    }

    this.namedTarget = null;

    if (target && text && isLibraryTag(target.localName) && ((ours && named === target) || !target.hasAttribute('label'))) {
      if (target.getAttribute('label') !== text) target.setAttribute('label', text);

      this.namedTarget = target;
      this.namedText   = text;
    }

    const required = this.hasAttribute('required');
    const marked   = this.requiredTarget;

    if (marked && (marked !== target || !required)) {
      if (marked.getAttribute('aria-required') === 'true') marked.removeAttribute('aria-required');

      this.requiredTarget = null;
    }

    if (target && required && !target.hasAttribute('aria-required')) {
      target.setAttribute('aria-required', 'true');
      this.requiredTarget = target;
    }
  }

}

export function defineLabel (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.label, DropletLabel]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-label': DropletLabel;
  }
}
