// Radios group by their shared `name`; this adds only the role, legend, and sizing

import { canonicalizeSize }  from '../../utilities/index.js';
import { propagateSize }     from '../../utilities/index.js';
import { uniqueId }          from '../../utilities/index.js';

import { DropletPlainElement } from '../../element/plain.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { DropletRadio }        from '../radio/index.js';

import radioGroupStyles      from './radio-group.css?inline';

/**
 * A labeled container that gives its `<droplet-radio>` children radiogroup semantics, a legend, and shared sizing.
 *
 * @element droplet-radio-group
 *
 * @slot - The `<droplet-radio>` items. Other content is valid, but group semantics target radios.
 *
 * @attr {string} label - Legend text above the items. The group links it as its accessible name.
 * @attr {"horizontal"|"vertical"} [direction=horizontal] - Item flow layout: a wrapping row (`horizontal`, default) or a stacked column (`vertical`).
 * @attr {"small"|"medium"|"large"} size - Scales the legend and gaps and passes the size to child `<droplet-radio>` elements without a `size`, including later slotted radios. Accepts the `sm`, `md`, and `lg` aliases.
 * @attr {number} tabindex - A negative value removes the group's radios from the Tab order. A radio still takes focus by pointer or script, and arrow keys still work. A non-negative value makes the group a Tab stop, like a native `fieldset`. `jelly-radio-group` ignores this attribute, as Jelly UI did.
 *
 * @csspart legend - The legend text element.
 * @csspart items - The `role="radiogroup"` flex container that holds the slotted radios.
 */
export class DropletRadioGroup extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineRadioGroup(options);
  }

  built = false;
  legendId = '';

  legend!: HTMLElement;
  items!: HTMLElement;
  slotEl!: HTMLSlotElement;

  static get observedAttributes (): string[] {
    return ['label', 'direction', 'size', 'tabindex'];
  }

  override connectedCallback (): void {
    super.connectedCallback();
    canonicalizeSize(this);

    if (!this.built) {
      this.build();
    }

    this.syncLabel();
    propagateSize(this, anyTag('radio'));
  }

  build (): void {
    this.built    = true;
    this.legendId = uniqueId('droplet-radio-group-legend');

    this.buildShadow(radioGroupStyles, `
      <div class="legend" part="legend" id="${this.legendId}"></div>
      <div class="items" part="items" role="radiogroup"><slot></slot></div>`);

    this.legend = this.shadowRoot!.querySelector('.legend')!;
    this.items  = this.shadowRoot!.querySelector('.items')!;
    this.slotEl = this.shadowRoot!.querySelector('slot')!;

    this.slotEl.addEventListener('slotchange', () => propagateSize(this, anyTag('radio')));
  }

  attributeChangedCallback (name: string): void {
    if (!this.built) {
      return;
    }

    if (name === 'label') {
      this.syncLabel();
    } else if (name === 'tabindex') {
      this.querySelectorAll<DropletRadio>(anyTag('radio')).forEach((radio) => radio.ensureTabbable?.());
    } else if (name === 'size') {
      canonicalizeSize(this);
      propagateSize(this, anyTag('radio'));
    }
  }

  syncLabel (): void {
    const label = this.getAttribute('label') || '';

    this.legend.textContent = label;

    if (label) {
      this.items.setAttribute('aria-labelledby', this.legendId);
    } else {
      this.items.removeAttribute('aria-labelledby');
    }
  }

}

export function defineRadioGroup (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.radio, DropletRadio], [TAGS.radioGroup, DropletRadioGroup]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-radio-group': DropletRadioGroup;
  }
}
