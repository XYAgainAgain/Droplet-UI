import { emit }                 from '../../utilities/index.js';
import { escapeHTML }           from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import '../segmented/index.js';
import { installScopeBridge }   from '../../cascade/index.js';
import { DropletPlainElement }  from '../../element/plain.js';
import { GLASS_ATTRIBUTES }     from '../../material/glass/surface.js';
import { anyTag, defineStrict, isLegacy, LEGACY_TAGS, TAGS }   from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { DropletSegment }         from '../segment/index.js';
import { DropletSegmented }       from '../segmented/index.js';

import tabsStyles               from './tabs.css?inline';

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
 * @attr {string} label - The tab label in the tab bar. It also supplies the panel's accessible name.
 * @attr {string} value - The value that `droplet-tabs` reports for this panel. When you omit it, the panel uses its index.
 * @attr {boolean} active - Marks the initially active and visible panel.
 */
export class DropletTabPanel extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineTabPanel(options);
  }

  appliedLabel: string | null = null;

  static get observedAttributes (): string[] {
    return ['label'];
  }

  override connectedCallback (): void {
    super.connectedCallback();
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

  /** Read-only. Returns the panel label. */
  get label (): string {
    return this.getAttribute('label') || '';
  }

}

/**
 * A tabbed view whose bar is a sliding soft-body segmented control.
 *
 * @element droplet-tabs
 *
 * @slot - The `<droplet-tab-panel>` child panels.
 *
 * @attr {string} value - The active panel's value. When you omit it, the element selects the panel with `active`, or the first panel. The element observes this attribute live. Setting it switches tabs like assigning the `value` property.
 * @attr {"small"|"medium"|"large"} size - Tab-bar size. The element passes this size to the inner tab bar.
 * @attrset color-panel
 * @attrset glass-inflow
 *
 * @fires {CustomEvent<{ value: string }>} change - Fires when the active tab changes, including when code sets `value`. It does not fire on initial mount. `detail.value` holds the active panel's value.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the glass rendering tier, effective quality, or lens scale changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and the lens scale. The `renderingTier` property describes the tiers. The migration guide lists the reasons.
 *
 * @csspart tabs - The inner `droplet-segmented` tab bar.
 * @prop {RenderingTier | null} renderingTier - Read-only. Reports the glass rendering tier. At `lens`, the shader of the canvas you supply to `registerBackdrop()` draws the glass and bends that canvas. At `refract`, Chromium bends the page behind the glass. At `mirror`, Firefox bends the marked elements behind the glass. At `blur`, the glass blurs the page without bending it. `tinted`, `frosted`, and `seaglass` also blur at `lens`, `refract`, and `mirror`. At `tint`, the glass paints its fill, rim, and glare without blur or refraction. At `opaque`, forced colors or reduced transparency hides the page behind the glass. The tier is `null` for a material other than glass or a `jelly-*` tag. The element fires `droplet-renderingchange` when the tier, effective quality, or lens scale changes. The glass guard can lower the effective quality and the lens scale. The event fires at most once per frame, after painting. It bubbles and crosses shadow roots. You cannot cancel it. Its `detail` contains `tier`, `quality`, `lensScale`, and `reason`. The migration guide lists the reasons. The inner tab bar has a separate tier. To a listener on the tabs element, the tab bar event has the tabs element as its target. Use `event.composedPath()[0]` to distinguish the two events.
 */
export class DropletTabs extends DropletPlainElement {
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

  override connectedCallback (): void {
    super.connectedCallback();
    installScopeBridge(this.ownerDocument);

    this.panelObserver.observe(this, { childList: true, subtree: true, attributes: true, attributeFilter: ['label', 'value'] });

    if (this.built) {
      this.renderBar();
      this.syncGlass();
      return;
    }

    this.built         = true;
    this.authoredValue = this.getAttribute('value');

    this.buildShadow(tabsStyles, `

      <div class="bar">
        <${this.tags.segmented} part="tabs" roles="tablist"></${this.tags.segmented}>
      </div>

      <div class="panels"><slot></slot></div>
    `, true);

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
    this.syncGlass();
  }

  disconnectedCallback (): void {
    this.panelObserver.disconnect();
    this.syncGlass();
  }

  protected override glassPanels (): readonly HTMLElement[] {
    const panels = this.shadowRoot?.querySelector<HTMLElement>('.panels');

    return panels ? [panels] : [];
  }

  // Only these are removed from the bar, so an attribute the page set there stays
  private forwarded = new Set<string>();

  // The bar takes glass through its body; the document observer calls this for each glass attribute
  override syncGlass (): void {
    super.syncGlass();

    if (!this.segmented || isLegacy(this)) {
      return;
    }

    const glass = this.glassSurface !== null;

    for (const name of GLASS_ATTRIBUTES) {
      const value = glass ? this.getAttribute(name) : null;

      if (value === null) {
        if (this.forwarded.delete(name)) this.segmented.removeAttribute(name);
      } else if (this.segmented.getAttribute(name) !== value) {
        this.segmented.setAttribute(name, value);
        this.forwarded.add(name);
      }
    }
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

  /** Gets or sets the active panel value. */
  get value (): string | undefined {
    return this.segmented?.value;
  }

  set value (value: string) {
    // Before connect, the stamped value attribute is read as the authored one
    this.chosen = this.chosen || this.segmented !== null;
    this.segmented?.setAttribute('value', value);
    this.activate(value, true);
  }

  /** Focuses the active tab. */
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
