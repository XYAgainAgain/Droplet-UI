import { canonicalizeSize }  from '../../utilities/index.js';
import { emit }              from '../../utilities/index.js';
import { uniqueId }          from '../../utilities/index.js';

import { installScopeBridge }                 from '../../cascade/index.js';
import { defineStrict, isLegacy, TAGS }       from '../../registry/index.js';
import type { DefineOptions, DefineResult }   from '../../registry/index.js';
import type { Quality }                       from '../../resolve/index.js';

import { DropletPlainElement } from '../../element/plain.js';

import { canonicalizeQualityAttribute } from '../../element/configure.js';
import { readNamedAxis }                from '../../element/configure.js';
import { readQuality }                  from '../../element/configure.js';
import { replayProperties }             from '../../element/configure.js';
import { writeNamedAxis }               from '../../element/configure.js';
import { writeQuality }                 from '../../element/configure.js';

import collapsibleStyles     from './collapsible.css?inline';

const REPLAYED = ['open', 'quality', 'palette', 'material'] as const;

/**
 * A disclosure section that expands and collapses with a spring.
 *
 * @element droplet-collapsible
 *
 * @slot header - The clickable header label or content.
 * @slot - The collapsible panel content.
 *
 * @attr {boolean} open - Sets the expanded state of the panel. The `open` property reflects this attribute.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the padding, typography, and density scale.
 * @attrset color-panel
 * @attrset glass-inflow
 *
 * @fires {CustomEvent<{ open: boolean }>} toggle - Fires once each time the panel opens or closes.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and lens scale. The `renderingTier` property describes the tiers and values. The migration guide lists the reasons.
 *
 * @csspart header - The header button.
 */
export class DropletCollapsible extends DropletPlainElement {

  built = false;

  head!: HTMLButtonElement;

  #surface: HTMLElement | null = null;

  readonly #internals: ElementInternals;

  #upgradedOpen: boolean;

  constructor () {
    super();
    this.#internals = this.attachInternals();
    this.#upgradedOpen = this.hasAttribute('open');
  }

  static get observedAttributes (): string[] {
    return ['open', 'size', 'quality'];
  }

  static define (options?: DefineOptions): DefineResult {
    return defineCollapsible(options);
  }

  override connectedCallback (): void {
    replayProperties(this, REPLAYED);

    super.connectedCallback();
    installScopeBridge(this.ownerDocument);
    canonicalizeSize(this);
    canonicalizeQualityAttribute(this);

    if (!this.built) {
      this.built = true;
      this.#build();
    }

    this.#syncOpen();
    this.syncGlass();
  }

  disconnectedCallback (): void {
    this.#internals.states.delete('open');
    this.syncGlass();
  }

  // The header and the content together, shown open or closed
  protected override glassPanels (): readonly HTMLElement[] {
    return this.#surface ? [this.#surface] : [];
  }

  attributeChangedCallback (name: string, previous: string | null, next: string | null): void {
    if (name === 'size') {
      canonicalizeSize(this);
      return;
    }

    if (name === 'quality') {
      canonicalizeQualityAttribute(this);
      return;
    }

    // Only presence changes are transitions
    if ((previous === null) === (next === null)) {
      return;
    }

    const upgraded = this.#upgradedOpen;
    this.#upgradedOpen = false;
    this.#syncOpen();

    // `open` set before the first connect fires no toggle, like <details>; Jelly UI 1.1.0 quiets only an upgrade's
    if (isLegacy(this) ? !upgraded : this.built) {
      emit(this, 'toggle', { open: next !== null });
    }
  }

  /** Toggles or sets the open state. Fires `toggle` only when the state changes. */
  toggle (force?: boolean): void {
    this.toggleAttribute('open', force ?? !this.open);
  }

  /** Gets or sets the expanded state. */
  get open (): boolean {
    return this.hasAttribute('open');
  }

  set open (value: boolean) {
    this.toggleAttribute('open', !!value);
  }

  get quality (): Quality {
    return readQuality(this);
  }

  set quality (value: Quality | string | null | undefined) {
    writeQuality(this, value);
  }

  get palette (): string | null {
    return readNamedAxis(this, 'palette');
  }

  set palette (value: string | null | undefined) {
    writeNamedAxis(this, 'palette', value);
  }

  get material (): string {
    return readNamedAxis(this, 'material') ?? 'matte';
  }

  set material (value: string | null | undefined) {
    writeNamedAxis(this, 'material', value);
  }

  /** Focuses the header button. */
  override focus (options?: FocusOptions): void {
    this.head?.focus(options);
  }

  #build (): void {
    const id = uniqueId('droplet-collapsible');

    this.buildShadow(collapsibleStyles, `

      <div class="surface">
        <button class="head" part="header" id="${id}-header" aria-expanded="${this.hasAttribute('open')}" aria-controls="${id}-panel">
          <span class="label"><slot name="header">Details</slot></span>
          <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
        </button>

        <div class="wrap">
          <div class="content" id="${id}-panel" role="region" aria-labelledby="${id}-header">
            <div class="inner"><slot></slot></div>
          </div>
        </div>
      </div>
    `, true);

    this.#surface = this.shadowRoot!.querySelector('.surface')!;
    this.head = this.shadowRoot!.querySelector('.head')!;
    this.head.addEventListener('click', () => this.toggle());
  }

  #syncOpen (): void {
    const open = this.hasAttribute('open');

    this.head?.setAttribute('aria-expanded', String(open));

    if (open) {
      this.#internals.states.add('open');
    } else {
      this.#internals.states.delete('open');
    }
  }

}

export function defineCollapsible (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.collapsible, DropletCollapsible]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-collapsible': DropletCollapsible;
  }
}
