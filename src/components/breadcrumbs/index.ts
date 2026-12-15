import { canonicalizeSize }  from '../../utilities/index.js';
import { escapeHTML }        from '../../utilities/index.js';

import { DropletPlainElement } from '../../element/plain.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import breadcrumbsStyles     from './breadcrumbs.css?inline';

/**
 * A breadcrumb trail built from light-DOM `<a>` or `<span>` children.
 *
 * @element droplet-breadcrumbs
 *
 * @slot - Trail items, one per child. The last child is always the current page. Earlier children become links to their `href`, or to `#` when they have none.
 *
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the typography scale.
 */
export class DropletBreadcrumbs extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineBreadcrumbs(options);
  }

  built = false;
  mutationObserver: MutationObserver | null = null;

  static get observedAttributes (): string[] {
    return ['size'];
  }

  override connectedCallback (): void {
    super.connectedCallback();
    canonicalizeSize(this);

    if (!this.built) {
      this.built = true;
      this.buildShadow(breadcrumbsStyles, '', true);
    }

    this.render();

    this.mutationObserver ??= new MutationObserver(() => this.render());
    this.mutationObserver.observe(this, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  }

  disconnectedCallback (): void {
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
  }

  attributeChangedCallback (name: string): void {
    if (name === 'size') {
      canonicalizeSize(this);
    }
  }

  render (): void {
    const children = [...this.children] as HTMLElement[];
    const items = children.map((child) => ({
      text: (child.textContent ?? '').trim(),
      href: child.getAttribute('href'),
    }));

    this.shadowRoot!.innerHTML = `
      ${this.shadowStyle(breadcrumbsStyles)}

      <nav aria-label="Breadcrumb"><ol>${items
        .map((item, i) => {
          const last = i === items.length - 1;

          const node = last
            ? `<li class="current" aria-current="page">${escapeHTML(item.text)}</li>`
            : `<li><a href="${escapeHTML(item.href || '#')}">${escapeHTML(item.text)}</a></li>`;

          const sep = last ? '' : `<li class="separator" aria-hidden="true">›</li>`;

          return node + sep;
        })
        .join('')}</ol></nav>
    `;

    for (const child of children) {
      child.hidden = true;
    }
  }

  /** Focuses the first link in the breadcrumb trail. */
  override focus (options?: FocusOptions): void {
    this.shadowRoot?.querySelector('a')?.focus(options);
  }

}

export function defineBreadcrumbs (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.breadcrumbs, DropletBreadcrumbs]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-breadcrumbs': DropletBreadcrumbs;
  }
}
