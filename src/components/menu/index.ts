import { emit }              from '../../utilities/index.js';

import { DropletPlainElement } from '../../element/plain.js';
import { DropletAnchoredOverlay } from '../../element/overlay.js';
import { copyLink, LINK_ATTRIBUTES, linksOut } from '../../element/link.js';
import { anyTag, defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import menuStyles            from './menu.css?inline';

/**
 * One declarative menu entry (value, disabled, danger). Rendered by the parent.
 *
 * @element droplet-menu-item
 *
 * @slot - The item's label content.
 *
 * @attr {string} value - The value that the `select` event reports. When you omit it, the element uses its text content.
 * @attr {boolean} disabled - Prevents the user from picking this item. Keyboard navigation skips disabled items.
 * @attr {boolean} danger - Styles the item as a destructive action in rose.
 * @attrset link
 */
export class DropletMenuItem extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineMenuItem(options);
  }

  /** Read-only. Returns the resolved item value. */
  get value (): string {
    return this.getAttribute('value') ?? (this.textContent ?? '').trim();
  }

  /** Read-only. Returns the disabled state. */
  get disabled (): boolean {
    return this.hasAttribute('disabled');
  }

}

/**
 * A dropdown action menu with roving focus.
 *
 * @element droplet-menu
 *
 * @slot trigger - The button or element that toggles the menu.
 * @slot - The `<droplet-menu-item>` child entries.
 *
 * @attr {"top"|"bottom"|"left"|"right"|"start"|"end"} [placement=bottom] - Preferred side for the menu. When the viewport clips that side and the opposite side has room, it flips to the opposite side.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the menu size scale.
 * @attr {number} intensity - Controls how far the opening animation overshoots before it settles (0–1). When you omit it, the element behaves as at `0.5`. At `0.5` and above, the overshoot stays at full strength. Below `0.5`, the overshoot fades to almost none at `0`. The opening animation always plays. Reduced motion skips the animation.
 * @attrset color-panel
 * @attrset glass-floating
 *
 * @fires {CustomEvent<null>} open - Fires when the menu opens.
 * @fires {CustomEvent<null>} close - Fires when the menu closes.
 * @fires {CustomEvent<{ value: string; item: DropletMenuItem }>} select - Fires when the user picks an item. `detail.value` holds the item's value and `detail.item` holds the `DropletMenuItem` element.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the glass rendering tier, effective quality, or lens scale changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and the lens scale. The `renderingTier` property describes the tiers. The migration guide lists the reasons.
 *
 * @csspart menu - The floating menu surface with `role="menu"`.
 */
export class DropletMenu extends DropletAnchoredOverlay {

  static define (options?: DefineOptions): DefineResult {
    return defineMenu(options);
  }

  active = 0;

  menu!: HTMLElement;
  items: DropletMenuItem[] = [];

  protected get surface (): HTMLElement {
    return this.menu;
  }

  protected get popupRole (): string {
    return 'menu';
  }

  protected build (root: ShadowRoot): void {
    root.innerHTML = `
      ${this.shadowStyle(menuStyles)}

      <slot name="trigger"></slot>

      <div class="source"><slot></slot></div>

      <div class="menu" part="menu" role="menu"></div>
    `;

    this.menu = root.querySelector('.menu')!;

    this.menu.addEventListener('click', (event) => this.pick(this.rowFrom(event)));
    this.menu.addEventListener('pointermove', (event) => this.highlight(this.rowFrom(event)));
    this.menu.addEventListener('keydown', (event) => this.onKey(event as KeyboardEvent));

    // A rendered row must never follow an address or state its item has dropped
    new MutationObserver((records) => this.refreshRows(records))
      .observe(this, { subtree: true, attributeFilter: [...LINK_ATTRIBUTES, 'disabled', 'danger'] });
  }

  rowFrom (event: Event): HTMLElement | null {
    return (event.target as HTMLElement).closest('.item');
  }

  rows (): HTMLElement[] {
    return [...this.menu.querySelectorAll<HTMLElement>('.item')];
  }

  // Re-reads items each open so added or removed entries show
  protected override beforeOpen (): void {
    this.items = [...this.querySelectorAll<DropletMenuItem>(anyTag('menuItem'))];

    this.menu.replaceChildren(...this.items.map((item, i) => this.renderRow(item, i)));
  }

  renderRow (item: DropletMenuItem, i: number): HTMLElement {
    const link = !isLegacy(this) && linksOut(item);
    const row  = this.ownerDocument.createElement(link ? 'a' : 'div');

    row.className = 'item';
    row.setAttribute('role', 'menuitem');
    row.tabIndex  = -1;
    row.dataset.i = String(i);

    if (item.disabled) row.setAttribute('aria-disabled', 'true');
    if (item.hasAttribute('danger')) row.setAttribute('data-danger', '');

    if (link) {
      copyLink(item, row as HTMLAnchorElement, item.disabled);
      row.draggable = false;
    }

    row.innerHTML = item.innerHTML;

    return row;
  }

  refreshRows (records: MutationRecord[]): void {
    const rows = this.rows();

    for (const target of new Set(records.map((record) => record.target))) {
      const i   = this.items.indexOf(target as DropletMenuItem);
      const old = rows[i];

      if (i < 0 || !old) continue;

      const row     = this.renderRow(this.items[i]!, i);
      const focused = this.shadowRoot!.activeElement === old;

      old.replaceWith(row);
      if (focused) row.focus({ preventScroll: true });
    }
  }

  protected focusOpened (): void {
    const rows  = this.rows();
    const first = rows.findIndex((row) => row.getAttribute('aria-disabled') !== 'true');

    this.active = Math.max(0, first);

    rows[this.active]?.focus({ preventScroll: true });
  }

  highlight (row: HTMLElement | null): void {
    if (!row || row.getAttribute('aria-disabled') === 'true') {
      return;
    }

    this.active = Number(row.dataset.i);

    row.focus({ preventScroll: true });
  }

  pick (row: HTMLElement | null): void {
    if (!row || row.getAttribute('aria-disabled') === 'true') {
      return;
    }

    const item = this.items[Number(row.dataset.i)];

    if (!item) {
      return;
    }

    emit(this, 'select', { value: item.value, item });

    this.close();
  }

  onKey (event: KeyboardEvent): void {
    const rows = this.rows();

    switch (event.key) {
      case 'Tab':
        this.close();
        break;

      case 'ArrowDown':
        event.preventDefault();
        this.step(1);
        break;

      case 'ArrowUp':
        event.preventDefault();
        this.step(-1);
        break;

      case 'Home':
        event.preventDefault();
        this.step(1, -1);
        break;

      case 'End':
        event.preventDefault();
        this.step(-1, rows.length);
        break;

      case 'Enter':
      case ' ': {
        const row = rows[this.active] ?? null;

        // Enter's native click on a link row navigates, and the click listener picks it
        if (row?.hasAttribute('href')) {
          if (event.key === ' ') {
            event.preventDefault();
            row.click();
          }
          break;
        }

        event.preventDefault();
        this.pick(row);
        break;
      }
    }
  }

  step (delta: number, from = this.active): void {
    const rows = this.rows();

    if (!rows.length) {
      return;
    }

    let i = from;

    for (let s = 0; s < rows.length; s++) {
      i = (i + delta + rows.length) % rows.length;

      if (rows[i]?.getAttribute('aria-disabled') !== 'true') {
        break;
      }
    }

    this.active = i;

    rows[i]?.focus({ preventScroll: true });
  }

}

export function defineMenuItem (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.menuItem, DropletMenuItem]], options);
}

export function defineMenu (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.menuItem, DropletMenuItem], [TAGS.menu, DropletMenu]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-menu-item': DropletMenuItem;
    'droplet-menu': DropletMenu;
  }
}
