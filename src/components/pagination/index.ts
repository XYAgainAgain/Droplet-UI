import { canonicalizeSize }  from '../../utilities/index.js';
import { emit }              from '../../utilities/index.js';
import { isRTL }             from '../../utilities/index.js';

import { DropletButton }          from '../button/index.js';
import { DropletPlainElement } from '../../element/plain.js';
import { defineStrict, isLegacy, LEGACY_TAGS, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import paginationStyles      from './pagination.css?inline';

interface PageButtonOptions {
  current?: boolean;
  disabled?: boolean;
  name?: string | null;
}

/**
 * Page navigation built from soft-body buttons, with a windowed page list.
 *
 * @element droplet-pagination
 *
 * @attr {number} [total=1] - Total page count.
 * @attr {number} [page=1] - The current page. The first page is 1. The element clamps the value into the valid page range.
 * @attr {"small"|"medium"|"large"} [size=small] - Button size. The element passes this size to the child buttons.
 *
 * @fires {CustomEvent<{ page: number }>} change - Fires when the page changes. `detail.page` holds the new page number.
 */
export class DropletPagination extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return definePagination(options);
  }

  built = false;

  row!: HTMLElement;
  onDirectionChange: () => void = () => this.render();

  static get observedAttributes (): string[] {
    return ['total', 'page', 'size'];
  }

  override connectedCallback (): void {
    super.connectedCallback();
    canonicalizeSize(this);

    // Re-renders the arrows on a dir flip
    window.addEventListener('droplet-theme-change', this.onDirectionChange);

    if (this.built) {
      this.render();
      return;
    }

    this.built = true;

    this.buildShadow(paginationStyles, `

      <div class="row" role="navigation" aria-label="Pagination"></div>
    `, true);

    this.row = this.shadowRoot!.querySelector('.row')!;

    this.render();
  }

  disconnectedCallback (): void {
    window.removeEventListener('droplet-theme-change', this.onDirectionChange);
  }

  attributeChangedCallback (name: string): void {
    if (name === 'size') {
      canonicalizeSize(this);
    }

    if (this.row) {
      this.render();
    }
  }

  /** Read-only. Returns the total page count. */
  get total (): number {
    return Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, parseInt(this.getAttribute('total') ?? '', 10) || 1));
  }

  /** Gets or sets the current page. */
  get page (): number {
    return Math.min(this.total, Math.max(1, parseInt(this.getAttribute('page') ?? '', 10) || 1));
  }

  set page (value: number) {
    this.setAttribute('page', String(value));
  }

  get buttonSize (): string {
    return this.getAttribute('size') || 'small';
  }

  pagesToShow (): (number | '…')[] {
    const total = this.total;
    const cur   = this.page;
    const out: (number | '…')[] = [];
    const win   = 1;
    const pages = new Set<number>([1, total]);

    for (let offset = -win; offset <= win; offset++) {
      const p = cur + offset;

      if (p >= 1 && p <= total) {
        pages.add(p);
      }
    }

    let previous: number | null = null;

    for (const p of [...pages].sort((a, b) => a - b)) {
      if (previous !== null && p - previous > 1) {
        out.push('…');
      }

      out.push(p);
      previous = p;
    }

    return out;
  }

  go (page: number): void {
    if (page < 1 || page > this.total || page === this.page) {
      return;
    }

    this.page = page;

    emit(this, 'change', { page });
  }

  // A jelly-pagination builds jelly-buttons, so nothing inside it takes the droplet-* gel ring or press depth
  get buttonTag (): string {
    return isLegacy(this) ? LEGACY_TAGS.button : TAGS.button;
  }

  render (): void {
    const cur = this.page;
    const rtl = isRTL(this);

    const makeButton = (label: string, page: number, { current = false, disabled = false, name = null }: PageButtonOptions = {}): HTMLElement => {
      const button = document.createElement(this.buttonTag);

      button.setAttribute('size', this.buttonSize);
      button.textContent = label;

      if (current) {
        button.setAttribute('aria-current', 'page');
      }

      if (disabled) {
        button.setAttribute('disabled', '');
      }

      if (name) {
        button.setAttribute('label', name);
      }

      button.addEventListener('click', () => this.go(page));

      return button;
    };

    const prevGlyph = rtl ? '›' : '‹';
    const nextGlyph = rtl ? '‹' : '›';

    const focused = this.shadowRoot!.activeElement;
    const refocus = focused ? focused.getAttribute('label') ?? '' : null;

    this.row.textContent = '';

    this.row.appendChild(makeButton(prevGlyph, cur - 1, { disabled: cur === 1, name: 'Previous page' }));

    for (const p of this.pagesToShow()) {
      if (p === '…') {
        const gap = document.createElement('span');

        gap.className   = 'gap';
        gap.textContent = '…';
        gap.setAttribute('aria-hidden', 'true');

        this.row.appendChild(gap);
      } else {
        this.row.appendChild(makeButton(String(p), p, { current: p === cur }));
      }
    }

    this.row.appendChild(makeButton(nextGlyph, cur + 1, { disabled: cur === this.total, name: 'Next page' }));

    // Rebuilding drops the focused button
    if (refocus !== null) {
      const buttons = [...this.row.querySelectorAll<HTMLElement>(this.buttonTag)];
      const arrow   = refocus ? buttons.find((b) => b.getAttribute('label') === refocus && !b.hasAttribute('disabled')) : undefined;

      (arrow ?? this.row.querySelector<HTMLElement>('[aria-current]'))?.focus();
    }
  }

  /** Focuses the current page button, or the first enabled page button when none is current. */
  override focus (options?: FocusOptions): void {
    const current = this.shadowRoot!.querySelector('[aria-current]') as HTMLElement | null;
    const first   = [...this.shadowRoot!.querySelectorAll<HTMLElement>(this.buttonTag)].find((b) => !b.hasAttribute('disabled'));

    (current || first)?.focus(options);
  }

}

export function definePagination (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.button, DropletButton], [TAGS.pagination, DropletPagination]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-pagination': DropletPagination;
  }
}
