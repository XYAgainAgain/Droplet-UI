import { canonicalizeSize }    from '../../utilities/index.js';
import { propagateSize }       from '../../utilities/index.js';

import { installScopeBridge }      from '../../cascade/index.js';
import { DropletCollapsible }      from '../collapsible/index.js';
import { DropletPlainElement } from '../../element/plain.js';
import { anyTag, defineStrict, TAGS }  from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import accordionStyles         from './accordion.css?inline';

/**
 * A group controller for `<droplet-collapsible>` items.
 *
 * @element droplet-accordion
 *
 * @slot - The `<droplet-collapsible>` items.
 *
 * @attr {boolean} single - Opening one item closes the others.
 * @attr {"small"|"medium"|"large"} size - Size propagated to the items.
 * @attrset color
 * @attrset glass
 *
 * @fires toggle - When a child collapsible opens or closes. The event bubbles from the child.
 * @fires droplet-renderingchange - When the rendering tier, the effective quality, or the lens scale of the glass changes. The `renderingTier` property describes the values.
 */
export class DropletAccordion extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineAccordion(options);
  }

  built = false;

  static get observedAttributes (): string[] {
    return ['single', 'size'];
  }

  #slab: HTMLElement | null = null;

  override connectedCallback (): void {
    super.connectedCallback();
    installScopeBridge(this.ownerDocument);
    canonicalizeSize(this);

    if (this.built) {
      this.syncGlass();
      return;
    }

    this.built = true;

    this.buildShadow(accordionStyles, `

      <div class="slab"><slot></slot></div>
    `, true);

    this.#slab = this.shadowRoot!.querySelector('.slab');
    this.syncGlass();

    this.shadowRoot!.querySelector('slot')!.addEventListener('slotchange', () => {
      propagateSize(this, anyTag('collapsible'));
    });

    propagateSize(this, anyTag('collapsible'));

    this.addEventListener('toggle', (event) => {
      if (!this.hasAttribute('single')) {
        return;
      }

      const target = event.target as DropletCollapsible | null;

      if (!target || !target.matches(anyTag('collapsible')) || !target.open || !this.owns(target)) {
        return;
      }

      for (const item of this.querySelectorAll<DropletCollapsible>(anyTag('collapsible'))) {
        if (item !== target && item.open && this.owns(item)) {
          item.toggle(false);
        }
      }
    });
  }

  disconnectedCallback (): void {
    this.syncGlass();
  }

  // One panel around every item, whose outline follows their total height
  protected override glassPanels (): readonly HTMLElement[] {
    return this.#slab ? [this.#slab] : [];
  }

  attributeChangedCallback (name: string): void {
    if (name === 'size') {
      canonicalizeSize(this);
      propagateSize(this, anyTag('collapsible'));
    }

    if (name === 'single' && this.built && this.hasAttribute('single')) {
      let keptOpen = false;

      for (const item of this.querySelectorAll<DropletCollapsible>(anyTag('collapsible'))) {
        if (!item.open || !this.owns(item)) {
          continue;
        }

        if (keptOpen) {
          item.toggle(false);
        } else {
          keptOpen = true;
        }
      }
    }
  }

  // A collapsible nested in an item or in an inner accordion belongs to that one
  owns (item: Element): boolean {
    return item.parentElement?.closest(`${anyTag('accordion')}, ${anyTag('collapsible')}`) === this;
  }

  override focus (options?: FocusOptions): void {
    this.querySelector<DropletCollapsible>(anyTag('collapsible'))?.focus(options);
  }

}

export function defineAccordion (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.collapsible, DropletCollapsible], [TAGS.accordion, DropletAccordion]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-accordion': DropletAccordion;
  }
}
