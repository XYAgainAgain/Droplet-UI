import { emit }                 from '../../utilities/index.js';
import { escapeHTML }           from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import { ensureThemeTokens }    from '../../theme/index.js';

import '../segmented/index.js';
import { HTMLElementBase }      from '../../element/base.js';
import { anyTag, defineStrict, isLegacy, LEGACY_TAGS, TAGS }   from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { DropletSegment }         from '../segment/index.js';
import { DropletSegmented }       from '../segmented/index.js';

import tabsStyles               from './tabs.css?inline';
import { hostRelink } from '../../theme/relink.js';

interface TabBar extends HTMLElement {
  value: string;
}

/**
 * One tab panel: shown when its tab is active, hidden otherwise.
 *
 * @element droplet-tab-panel
 *
 * @slot - The panel content.
 *
 * @attr {string} label - The tab label shown in the tab bar.
 * @attr {string} value - The panel's value. Default: its index.
 * @attr {boolean} active - Whether this panel is initially active.
 */
export class DropletTabPanel extends HTMLElementBase {

  static define (options?: DefineOptions): DefineResult {
    return defineTabPanel(options);
  }

  appliedLabel: string | null = null;

  static get observedAttributes (): string[] {
    return ['label'];
  }

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
    this.setAttribute('role', 'tabpanel');
    this.syncLabel();

    if (!this.hasAttribute('active')) {
      this.hidden = true;
    }
  }

  attributeChangedCallback (): void {
    if (this.isConnected) {
      this.syncLabel();
    }
  }

  // An authored aria-label stays; only a name mirrored from label follows it
  syncLabel (): void {
    const label   = this.getAttribute('label') || null;
    const current = this.getAttribute('aria-label');

    if (current !== null && current !== this.appliedLabel) {
      return;
    }

    if (label) {
      this.setAttribute('aria-label', label);
    } else {
      this.removeAttribute('aria-label');
    }

    this.appliedLabel = label;
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  get label (): string {
    return this.getAttribute('label') || '';
  }

}

/**
 * A tabbed view whose bar is a sliding soft-body segmented control.
 *
 * @element droplet-tabs
 *
 * @slot - The `<droplet-tab-panel>` panels.
 *
 * @attr {string} value - The active panel's value.
 * @attr {"small"|"medium"|"large"} size - Tab-bar size.
 *
 * @fires change - With `detail.value` when the active tab changes.
 *
 * @csspart tabs - The inner segmented tab bar.
 */
export class DropletTabs extends HTMLElementBase {
  // A jelly-tabs builds jelly-segmented, so its bar takes neither the droplet-* gel ring nor press depth
  get tags (): { segmented: string; segment: string } {
    return isLegacy(this) ? LEGACY_TAGS : TAGS;
  }

  static define (options?: DefineOptions): DefineResult {
    return defineTabs(options);
  }

  built = false;

  segmented: TabBar | null = null;
  current: string | null = null;
  renderedBar = '';
  renderedPanels: DropletTabPanel[] = [];
  renderedValues: string[] = [];
  authoredValue: string | null = null;
  authoredActive = new WeakMap<DropletTabPanel, boolean>();
  chosen = false;

  // Slotchange misses panels added inside a slotted wrapper, and a panel's label or value names its tab
  panelObserver = new MutationObserver((records) => {
    const panel = anyTag('tabPanel');
    const moved = records.some((record) => record.type === 'attributes'
      ? (record.target as Element).matches(panel)
      : [...record.addedNodes, ...record.removedNodes].some((node) =>
        node.nodeType === Node.ELEMENT_NODE && ((node as Element).matches(panel) || (node as Element).querySelector(panel) !== null)));

    if (moved) {
      this.renderBar();
    }
  });

  static get observedAttributes (): string[] {
    return ['size', 'value'];
  }

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);

    this.panelObserver.observe(this, { childList: true, subtree: true, attributes: true, attributeFilter: ['label', 'value'] });

    if (this.built) {
      this.renderBar();
      return;
    }

    this.built         = true;
    this.authoredValue = this.getAttribute('value');

    this.attachShadow({ mode: 'open', delegatesFocus: true });

    this.shadowRoot!.innerHTML = `
      <style>${hostRelink(this.ownerDocument)}${tabsStyles}</style>

      <div class="bar">
        <${this.tags.segmented} part="tabs" roles="tablist"></${this.tags.segmented}>
      </div>

      <div class="panels"><slot></slot></div>
    `;

    this.segmented = this.shadowRoot!.querySelector(this.tags.segmented) as TabBar | null;
    this.current   = null;

    this.syncSize();

    // Hosts see only the tabs' change, never the segmented's composed one
    this.segmented!.addEventListener('change', (event) => {
      event.stopPropagation();
      this.chosen = true;
      this.activate(this.segmented!.value, true);
    });

    this.shadowRoot!.querySelector('slot')!.addEventListener('slotchange', () => this.renderBar());

    this.renderBar();
  }

  disconnectedCallback (): void {
    this.panelObserver.disconnect();
  }

  // Nested tab sets keep their panels
  ownedPanels (): DropletTabPanel[] {
    return [...this.querySelectorAll<DropletTabPanel>(anyTag('tabPanel'))]
      .filter((panel) => panel.closest(anyTag('tabs')) === this);
  }

  renderBar (): void {
    const panels = this.ownedPanels();

    if (!this.segmented) {
      return;
    }

    const bar = panels.map((panel, i) =>
      `<${this.tags.segment} value="${escapeHTML(this.panelValue(panel, i))}">${escapeHTML(this.panelLabel(panel, i))}</${this.tags.segment}>`,
    ).join('');

    const samePanels = panels.length === this.renderedPanels.length && panels.every((panel, i) => panel === this.renderedPanels[i]);

    if (bar === this.renderedBar && samePanels) {
      return;
    }

    const values  = panels.map((panel, i) => this.panelValue(panel, i));
    const renamed = (value: string | null): string | null => {
      const i = value === null || !samePanels || values.includes(value) ? -1 : this.renderedValues.indexOf(value);

      return i >= 0 ? values[i]! : value;
    };

    // A relabeled or revalued panel keeps its selection, and its segment keeps focus
    this.current       = renamed(this.current);
    this.authoredValue = renamed(this.authoredValue);

    const segments = [...this.segmented.children] as HTMLElement[];

    if (bar !== this.renderedBar && samePanels && segments.length === panels.length) {
      panels.forEach((panel, i) => {
        const label = this.panelLabel(panel, i);

        segments[i]!.setAttribute('value', values[i]!);

        if (segments[i]!.textContent !== label) {
          segments[i]!.textContent = label;
        }
      });
    } else if (bar !== this.renderedBar) {
      this.segmented.innerHTML = bar;
    }

    this.renderedBar    = bar;
    this.renderedPanels = panels;
    this.renderedValues = values;

    if (!panels.length) {
      this.current = null;
      this.segmented.removeAttribute('value');
      this.removeAttribute('value');
      return;
    }

    for (const panel of panels) {
      if (!this.authoredActive.has(panel)) {
        this.authoredActive.set(panel, panel.hasAttribute('active'));
      }
    }

    // Until a tab is picked, panels arriving later can still carry the authored selection
    const marked  = values[panels.findIndex((panel) => this.authoredActive.get(panel))];
    const ordered = this.chosen ? [this.current, marked] : [this.authoredValue, marked, this.current];
    const value   = ordered.find((v) => v != null && values.includes(v)) ?? values[0]!;

    if (!this.chosen) {
      this.current = null;
    }

    this.segmented.setAttribute('value', value);

    this.activate(value, false);
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  attributeChangedCallback (name: string): void {
    if (name === 'size') {
      this.syncSize();
    }

    if (name === 'value') {
      this.syncValue();
    }
  }

  syncValue (): void {
    const value = this.getAttribute('value');

    if (!this.segmented || value == null || String(value) === this.current) {
      return;
    }

    this.chosen = true;
    this.segmented.setAttribute('value', value);
    this.activate(value, true);
  }

  syncSize (): void {
    if (!this.segmented) {
      return;
    }

    const size = this.getAttribute('size');

    if (size) {
      this.segmented.setAttribute('size', size);
    } else {
      this.segmented.removeAttribute('size');
    }
  }

  // Derived, not cached: a panel upgrading after this controller resets stamped fields
  panelValue (panel: DropletTabPanel, index: number): string {
    return panel.getAttribute('value') || String(index);
  }

  panelLabel (panel: DropletTabPanel, index: number): string {
    const label = panel.getAttribute('label');

    if (label) {
      return label;
    }

    const text = (panel.textContent ?? '').trim();

    return text || `Tab ${index + 1}`;
  }

  activate (value: string, animate: boolean): void {
    const panels = this.ownedPanels();

    panels.forEach((panel, i) => {
      const on = this.panelValue(panel, i) === String(value);

      panel.hidden = !on;
      panel.toggleAttribute('active', on);
      // Focusable even without focusable content (APG tabs pattern)
      panel.tabIndex = on ? 0 : -1;

      if (on && animate && !prefersReducedMotion(panel.ownerDocument)) {
        panel.animate?.(
          [
            { opacity: 0, transform: 'translateY(4px) scale(0.995)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' },
        );
      }
    });

    // No change event for the initial mount selection
    const previous = this.current;

    this.current = String(value);

    // Set after `current` so the re-entrant syncValue sees a match and skips
    if (this.getAttribute('value') !== this.current) {
      this.setAttribute('value', this.current);
    }

    if (previous !== null && previous !== this.current) {
      emit(this, 'change', { value: this.current });
    }
  }

  get value (): string | undefined {
    return this.segmented?.value;
  }

  set value (value: string) {
    // Before connect, the stamped value attribute is read as the authored one
    this.chosen = this.chosen || this.segmented !== null;
    this.segmented?.setAttribute('value', value);
    this.activate(value, true);
  }

  override focus (options?: FocusOptions): void {
    this.segmented?.focus(options);
  }

}

export function defineTabPanel (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.tabPanel, DropletTabPanel]], options);
}

export function defineTabs (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.segmented, DropletSegmented], [TAGS.segment, DropletSegment], [TAGS.tabPanel, DropletTabPanel], [TAGS.tabs, DropletTabs]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-tab-panel': DropletTabPanel;
    'droplet-tabs': DropletTabs;
  }
}
