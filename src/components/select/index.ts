// The open panel sits in the top layer, so clipping and scrolling ancestors can't cut it off

import { DropletElement }     from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import { FormControl }        from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import type { Shape }       from '../../element/index.js';
import type { Ring }        from '../../element/index.js';
import type { Border }      from '../../element/index.js';

import { DropletBody }        from '../../core/index.js';
import { listenAround }       from '../../anchor/index.js';
import { registerOverlay, unregisterOverlay } from '../../anchor/dismiss.js';

import { canonicalizeSize } from '../../utilities/index.js';
import { clamp }            from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { escapeHTML }       from '../../utilities/index.js';
import { triggerHaptic }    from '../../utilities/index.js';
import { uniqueId }         from '../../utilities/index.js';

import { FOCUS_RING }       from '../../theme/index.js';
import { PALETTE }          from '../../theme/index.js';
import { variantColors }    from '../../theme/index.js';

import '../option/index.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { DropletOption }         from '../option/index.js';
import { readToken } from '../../theme/token-read.js';

import selectStyles         from './select.css?inline';

// px, inside the option list; mirrors .list padding in select.css
const PANEL_PAD = 8;

// px, trigger to panel; mirrors .panel top and bottom offsets in select.css
const PANEL_MARGIN = 10;

// px; mirrors .panel-mask radius in select.css
const PANEL_RADIUS = 20;

// px of panel canvas past the panel at open; it grows while the wobble needs more
const PANEL_OVERHANG = 16;

// px
const VIEWPORT_MARGIN = 8;

/**
 * A dropdown select built on the combobox and listbox pattern.
 *
 * @element droplet-select
 *
 * @slot - One or more `<droplet-option>` choices. The control hides these elements and renders listbox rows from their value, label text, selected state, and disabled state. It updates the rows when the options change.
 *
 * @attr {string} [value=""] - The selected option's value. The control reflects this attribute. Setting it selects the matching option and ignores an unknown value. An empty value selects the first empty-valued option, or clears the selection to the placeholder when there is none.
 * @attr {string} label - Accessible name for the field. The control sets `aria-label` on the inner combobox trigger button to this text.
 * @attr {string} placeholder - Text that appears in the trigger with no selection. The control paints it in the muted text color. The default is `"Select…"`.
 * @attr {string} name - Form field name. The control associates with forms and submits the selected option's value through `ElementInternals`.
 * @attr {boolean} [required=false] - Makes the control invalid (`validity.valueMissing`) while no option is selected, or while the selected option is a first option with an empty value. A form reset restores the option selected in markup. An ancestor `<fieldset disabled>` closes and disables the control.
 * @attr {boolean} [disabled=false] - Disables the trigger, removes it from the tab order, dims the surface, and blocks pointer input.
 * @attr {boolean} [open=false] - Present while the option panel is open. The control manages this read-only hook for styling and raises the host `z-index` with `--droplet-dropdown-z-index`.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale: `small` (210×46, 38 px rows), `medium` (240×54, 44 px rows), or `large` (280×62, 50 px rows). The control accepts `sm`, `md`, and `lg` and rewrites them in place.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Accent hue for the focus ring, focused border, active-row highlight, and selected tick. When unset, the accent follows the theme's `--droplet-color-background-accent`.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<null>} change - Fires when the user selects a different option with a click or Enter/Space on the active option. It bubbles and crosses shadow boundaries. Read the new value from the `value` property.
 * @fires {CustomEvent<{ tier: string | null, quality: string, lensScale: number, reason: string }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame after paint. The glass guard can lower the quality and the lens scale. `renderingTier` describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart droplet - Trigger canvas surface from `DropletElement` that paints the soft body.
 * @csspart trigger - Combobox trigger button containing the value text and chevron.
 * @csspart value - Span showing the selected label or the placeholder.
 * @csspart panel - Floating dropdown container holding the panel canvas and the option list.
 * @csspart panel-mask - Clip-path wrapper that reveals the option list as the surface unfolds.
 */
export class DropletSelect extends FormControl(DropletElement) {

  static define (options?: DefineOptions): DefineResult {
    return defineSelect(options);
  }

  static override usesResolver = true;

  static formAssociated = true;

  override internals: ElementInternals;

  isOpen        = false;
  focused       = false;
  activeIndex   = -1;
  selectedIndex = -1;
  options: DropletOption[] = [];
  instanceId: string;
  panelSide: 'top' | 'bottom' = 'bottom';

  openT              = 0;
  openTargetVelocity = 0;
  openTarget         = 0;

  trigger!: HTMLButtonElement;
  valueEl!: HTMLElement;
  panel!: HTMLElement;
  panelMask!: HTMLElement;
  panelCanvas!: HTMLCanvasElement;
  panelCtx: CanvasRenderingContext2D | null = null;
  list!: HTMLElement;

  panelBody: DropletBody | null = null;
  panelCssW = 0;
  panelCssH = 0;
  panelPad = PANEL_OVERHANG;
  panelSize = { width: 0, height: 0 };

  mutationObserver: MutationObserver | null = null;
  reflectingValue = false;

  typeaheadBuffer = '';
  typeaheadTimer: ReturnType<typeof setTimeout> | undefined;

  private unwatchScroll: (() => void) | null = null;
  visibilityObserver: IntersectionObserver | null = null;
  reposition = (): void => this.placePanel();

  static get observedAttributes (): string[] {
    return ['disabled', 'label', 'placeholder', 'size', 'value', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    this.internals  = this.attachInternals();
    this.instanceId = uniqueId('droplet-select');
  }

  override styles (): string {
    return selectStyles + variantColors({ color: '--droplet-accent' });
  }

  override content (): string {
    return `
      <button class="trigger" part="trigger" type="button" role="combobox"
              aria-haspopup="listbox" aria-expanded="false"
              aria-controls="${this.instanceId}-list">
        <span class="value placeholder" part="value"></span>
        <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div class="panel" part="panel" data-side="bottom" popover="manual">
        <canvas class="panel-canvas" aria-hidden="true"></canvas>
        <div class="panel-mask" part="panel-mask">
          <ul class="list" id="${this.instanceId}-list" role="listbox" tabindex="-1"></ul>
        </div>
      </div>
      <slot style="display:none"></slot>`;
  }

  // Inset so the wobble stays inside the host
  override shape (width: number, height: number): Shape {
    const w = width - 8;
    const h = height - 8;

    const declared = parseFloat(readToken(getComputedStyle(this), 'select-radius'));
    const radius   = Number.isFinite(declared) ? Math.min(declared, h / 2) : Math.min(16, h / 2);

    return { width: w, height: h, radius };
  }

  override onBuilt (): void {
    this.trigger     = this.shadowRoot!.querySelector('.trigger')!;
    this.valueEl     = this.shadowRoot!.querySelector('.value')!;
    this.panel       = this.shadowRoot!.querySelector('.panel')!;
    this.panelMask   = this.shadowRoot!.querySelector('.panel-mask')!;
    this.panelCanvas = this.shadowRoot!.querySelector('.panel-canvas')!;
    this.panelCtx    = this.panelCanvas.getContext('2d');
    this.list        = this.shadowRoot!.querySelector('.list')!;

    this.trigger.disabled = this.isDisabled;
    this.syncLabel();
    this.useHostFocusTarget(this.trigger);

    this.trigger.addEventListener('pointerdown',   this);
    this.trigger.addEventListener('pointerup',     this);
    this.trigger.addEventListener('pointercancel', this);
    this.trigger.addEventListener('pointerleave',  this);
    this.trigger.addEventListener('click',         this);
    this.trigger.addEventListener('keydown',       this);
    this.trigger.addEventListener('focus',         this);
    this.trigger.addEventListener('blur',          this);

    this.list.addEventListener('pointermove', this);
    this.list.addEventListener('click',       this);

    this.mutationObserver = new MutationObserver(() => this.syncOptions());
    this.mutationObserver.observe(this, { childList: true, subtree: true, characterData: true });

    this.syncOptions();
  }

  override connectedCallback (): void {
    const rebuilt = this.built;

    if (this.authoredValue === undefined) {
      this.authoredValue = this.getAttribute('value');
    }

    super.connectedCallback();

    if (rebuilt && this.mutationObserver) {
      this.mutationObserver.observe(this, { childList: true, subtree: true, characterData: true });
      this.syncOptions();
    }
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    this.mutationObserver?.disconnect();
    this.unlisten();
    this.unwatchViewport();

    this.isOpen             = false;
    this.openTarget         = 0;
    this.openT              = 0;
    this.openTargetVelocity = 0;
    this.removeAttribute('open');
    this.trigger?.setAttribute('aria-expanded', 'false');
    this.trigger?.removeAttribute('aria-activedescendant');
    this.hidePanelLayer();

    if (this.panel) {
      this.panel.style.visibility = 'hidden';
      this.panel.style.opacity = '0';
    }
  }

  handleEvent (event: Event): void {
    const fromList = event.currentTarget === this.list;

    switch (event.type) {
      case 'pointerdown':   this.pressTrigger(event as PointerEvent); break;
      case 'pointerup':
      case 'pointercancel':
      case 'pointerleave':  this.releaseBody(event.type === 'pointerup' || !this.body?.state.pointerActive); break;
      case 'pointermove':   this.onRowHover(event as PointerEvent);   break;
      case 'keydown':       this.onTriggerKey(event as KeyboardEvent); break;
      case 'focus':         this.setFocused(true);                    break;
      case 'blur':          this.setFocused(false);                   break;
      case 'click':
        if (fromList) this.onRowClick(event as MouseEvent);
        else          this.toggle();
        break;
    }
  }

  pressTrigger (event: PointerEvent): void {
    if (this.isDisabled) {
      return;
    }

    this.pressAt(event.clientX, event.clientY, 0.9);
  }

  setFocused (focused: boolean): void {
    this.focused = focused;
    this.requestFrame();
  }

  syncOptions (): void {
    if (!this.list) {
      return;
    }

    this.options = [...this.querySelectorAll<DropletOption>(anyTag('option'))];

    for (const option of this.options) {
      if (!this.authoredSelected.has(option)) this.authoredSelected.set(option, option.hasAttribute('selected'));
    }

    const valueAttr    = this.getAttribute('value');
    const hasValueAttr = valueAttr != null && valueAttr !== '';

    let selectedIndex = -1;

    this.options.forEach((opt, i) => {
      if (hasValueAttr ? opt.value === valueAttr : opt.hasAttribute('selected')) {
        selectedIndex = i;
      }
    });

    this.selectedIndex = selectedIndex;

    this.list.innerHTML = this.options
      .map((opt, i) => {
        const selected = i === this.selectedIndex;

        return `
          <li class="row" id="${this.instanceId}-opt${i}" role="option" data-index="${i}"
              aria-selected="${selected}" ${opt.disabled ? 'aria-disabled="true"' : ''}>
            <span class="row-label">${escapeHTML(opt.label)}</span>
            <svg class="tick" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 13l4 4 10-11" />
            </svg>
          </li>`;
      })
      .join('');

    this.renderValue();
    this.sizePanel();

    // A pending write waits through scans until its option arrives
    const pending = this.pendingValue;

    if (pending !== undefined && (pending === '' || this.options.some((o) => o.value === pending))) {
      this.setValue(pending);
    }
  }

  renderValue (): void {
    const selected = this.options[this.selectedIndex];

    if (selected) {
      this.valueEl.textContent = selected.label;
      this.valueEl.classList.remove('placeholder');
      this.internals.setFormValue(selected.disabled ? null : selected.value);
      this.updateValidity();
    } else {
      this.valueEl.textContent = this.getAttribute('placeholder') || 'Select…';
      this.valueEl.classList.add('placeholder');
      this.internals.setFormValue(null);
      this.updateValidity();
    }
  }

  sizePanel (): void {
    const rect   = this.getBoundingClientRect();
    const width  = rect.width || 240;
    const rows   = Math.min(this.options.length, 6);
    const rowH   = this.rowHeight;
    const height = rows * rowH + PANEL_PAD * 2;

    this.panel.style.width  = `${width}px`;
    this.panel.style.height = `${height}px`;

    this.panelSize = { width, height };
    this.panelPad  = PANEL_OVERHANG;
    this.sizePanelCanvas();

    if (!this.panelBody) {
      this.panelBody = this.createBody({ width, height, radius: PANEL_RADIUS });
    } else {
      this.panelBody.resize(width, height, PANEL_RADIUS);
    }
  }

  sizePanelCanvas (): void {
    const { width, height } = this.panelSize;
    const { pad, scale }    = this.fitCanvas(width, height, this.panelPad, Math.min(this.ownerDocument.defaultView?.devicePixelRatio || 1, 3));

    const cssW = width + pad * 2;
    const cssH = height + pad * 2;

    this.panelCssW = cssW;
    this.panelCssH = cssH;

    this.panelCanvas.style.width  = `${cssW}px`;
    this.panelCanvas.style.height = `${cssH}px`;
    this.panelCanvas.style.left   = `${width / 2}px`;
    this.panelCanvas.style.top    = `${height / 2}px`;
    this.panelCanvas.width        = Math.round(cssW * scale);
    this.panelCanvas.height       = Math.round(cssH * scale);

    this.panelCtx?.setTransform(scale, 0, 0, scale, 0, 0);
    this.lightRects.delete(this.panelCanvas);
  }

  override growCanvas (ctx: CanvasRenderingContext2D, need: number): boolean {
    if (ctx !== this.panelCtx) {
      return super.growCanvas(ctx, need);
    }

    const { width, height } = this.panelSize;
    const next = this.nextOverhang(this.panelPad, need, this.padCeiling(width, height, Math.min(this.ownerDocument.defaultView?.devicePixelRatio || 1, 3)));

    if (next <= this.panelPad) {
      return false;
    }

    this.panelPad = next;
    this.sizePanelCanvas();

    return true;
  }

  override overhangGrown (): boolean {
    return super.overhangGrown() || this.panelPad > PANEL_OVERHANG;
  }

  override shrinkCanvases (): boolean {
    const main = super.shrinkCanvases();

    if (this.panelPad <= PANEL_OVERHANG) {
      return main;
    }

    this.panelPad = PANEL_OVERHANG;
    this.sizePanelCanvas();

    return true;
  }

  // The panel paints on a separate canvas, so lights need its rect too
  override lightCanvases (): HTMLCanvasElement[] {
    return this.panelCanvas ? [...super.lightCanvases(), this.panelCanvas] : super.lightCanvases();
  }

  // px
  get rowHeight (): number {
    return parseFloat(readToken(getComputedStyle(this), 'select-row-height')) || 44;
  }

  // The flip rule of placeAnchored(); data-side tells the CSS and frame() which way to unfold
  placePanel (): void {
    const rect   = this.getBoundingClientRect();
    const height = parseFloat(this.panel.style.height) || this.panel.offsetHeight || 0;

    const viewportHeight = this.ownerDocument.defaultView?.innerHeight ?? this.ownerDocument.documentElement.clientHeight;
    const clipsBelow = rect.bottom + PANEL_MARGIN + height > viewportHeight - VIEWPORT_MARGIN;
    const fitsAbove  = rect.top - PANEL_MARGIN - height > 0;

    this.panelSide = clipsBelow && fitsAbove ? 'top' : 'bottom';
    this.panel.setAttribute('data-side', this.panelSide);

    this.lightRects.delete(this.panelCanvas);

    // The top layer is viewport-fixed, so the panel needs real coordinates
    if (this.panelInTopLayer()) {
      const top = this.panelSide === 'top' ? rect.top - PANEL_MARGIN - height : rect.bottom + PANEL_MARGIN;

      this.panel.style.left = `${rect.left}px`;
      this.panel.style.top  = `${top}px`;
    }
  }

  // Guarded: without the Popover API, :popover-open is an invalid selector
  panelInTopLayer (): boolean {
    return typeof this.panel?.showPopover === 'function' && this.panel.matches(':popover-open');
  }

  // If showing fails, dropping popover falls back to absolute positioning under the host
  showPanelLayer (): void {
    if (typeof this.panel.showPopover !== 'function' || this.panelInTopLayer()) {
      return;
    }

    try {
      this.panel.showPopover();
    } catch {
      this.panel.removeAttribute('popover');
      this.panel.style.left = '';
      this.panel.style.top  = '';
    }
  }

  hidePanelLayer (): void {
    if (this.panelInTopLayer()) {
      this.panel.hidePopover();
    }
  }

  watchViewport (): void {
    const view = this.ownerDocument.defaultView;
    if (!view) return;

    // From the host, so the list's own scrolling doesn't re-place the panel
    this.unwatchScroll = listenAround(this, this.reposition, this.reposition);

    // A clipped-away trigger has nothing to fold into, so the panel goes at once
    this.visibilityObserver = new IntersectionObserver((entries, observer) => {
      if (observer === this.visibilityObserver && this.isOpen && entries.some((entry) => !entry.isIntersecting)) {
        this.close();

        this.openT              = 0;
        this.openTargetVelocity = 0;
        this.hidePanelLayer();
      }
    });
    this.visibilityObserver.observe(this);
  }

  unwatchViewport (): void {
    this.unwatchScroll?.();
    this.unwatchScroll = null;

    this.visibilityObserver?.disconnect();
    this.visibilityObserver = null;
  }

  unlisten (): void {
    unregisterOverlay(this);
  }

  toggle (): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.openPanel();
    }
  }

  openPanel (): void {
    if (this.isOpen || !this.options.length || !this.isConnected) {
      return;
    }

    this.sizePanel();
    this.showPanelLayer();
    this.placePanel();
    this.watchViewport();

    this.isOpen = true;
    this.setAttribute('open', '');
    this.trigger.setAttribute('aria-expanded', 'true');

    this.activeIndex = this.selectedIndex >= 0 ? this.selectedIndex : 0;
    this.renderActive();

    this.openTarget = 1;

    if (!this.reducedMotion && this.panelBody) {
      const edge = this.panelSide === 'top'
        ? this.panelBody.height / 2
        : -this.panelBody.height / 2;

      this.panelBody.centerPop(1.2);
      this.panelBody.pulseAt(0, edge, 0.8);
    }

    registerOverlay(this, () => this.close());
    triggerHaptic();
    this.requestFrame();
  }

  close (): void {
    if (!this.isOpen) {
      return;
    }

    this.isOpen     = false;
    this.openTarget = 0;

    this.removeAttribute('open');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.removeAttribute('aria-activedescendant');

    this.unlisten();
    this.unwatchViewport();

    // A close from scrolling away must not drag the trigger back into view
    this.trigger.focus({ preventScroll: true });
    this.requestFrame();
  }

  renderActive (): void {
    const rows = [...this.list.children] as HTMLElement[];

    rows.forEach((row, i) => row.classList.toggle('active', i === this.activeIndex));

    const active = rows[this.activeIndex];

    if (active) {
      this.trigger.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  moveActive (delta: number): void {
    const n = this.options.length;

    if (!n) {
      return;
    }

    let i = this.activeIndex;

    for (let step = 0; step < n; step++) {
      i = (i + delta + n) % n;

      if (!this.options[i]?.disabled) {
        break;
      }
    }

    this.activeIndex = i;
    this.renderActive();
  }

  selectIndex (index: number): void {
    const opt = this.options[index];

    if (!opt || opt.disabled) {
      return;
    }

    this.pendingValue = undefined;

    if (index === this.selectedIndex) {
      this.close();
      return;
    }

    this.options.forEach((o) => o.removeAttribute('selected'));
    opt.setAttribute('selected', '');

    this.selectedIndex = index;
    this.reflectValue(opt.value);

    ([...this.list.children] as HTMLElement[]).forEach((row, i) => row.setAttribute('aria-selected', String(i === index)));

    this.renderValue();
    this.close();
    triggerHaptic();
    emit(this, 'change');
  }

  reflectValue (value: string): void {
    this.reflectingValue = true;

    if (value == null || value === '') {
      this.removeAttribute('value');
    } else {
      this.setAttribute('value', value);
    }

    this.reflectingValue = false;
  }

  clearSelection (): void {
    this.options.forEach((o) => o.removeAttribute('selected'));
    this.selectedIndex = -1;
    this.reflectValue('');

    ([...this.list.children] as HTMLElement[]).forEach((row) => row.setAttribute('aria-selected', 'false'));

    this.renderValue();
    this.requestFrame();
  }

  // Unknown values are ignored
  setValue (value: string | null): void {
    const next = value == null ? '' : String(value);

    // Before the first build, the write waits for syncOptions
    if (!this.list) {
      this.pendingValue = next;
      return;
    }

    this.pendingValue = undefined;

    const index = this.options.findIndex((o) => o.value === next);

    if (index < 0) {
      if (!next) {
        this.clearSelection();
      }

      return;
    }

    this.options.forEach((o, i) => o.toggleAttribute('selected', i === index));
    this.selectedIndex = index;
    this.reflectValue(next);

    ([...this.list.children] as HTMLElement[]).forEach((row, i) => row.setAttribute('aria-selected', String(i === index)));

    this.renderValue();
    this.requestFrame();
  }

  onTriggerKey (event: KeyboardEvent): void {
    if (this.isDisabled) {
      return;
    }

    if (!this.isOpen) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        this.openPanel();
      }

      return;
    }

    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); this.moveActive(1);                         break;
      case 'ArrowUp':   event.preventDefault(); this.moveActive(-1);                        break;
      case 'Home':      event.preventDefault(); this.activeIndex = -1; this.moveActive(1);  break;
      case 'End':       event.preventDefault(); this.activeIndex = 0;  this.moveActive(-1); break;
      case 'Enter':
      case ' ':         event.preventDefault(); this.selectIndex(this.activeIndex);         break;
      case 'Tab':       this.close();                                                        break;
      default:
        // Type-ahead, per the APG select-only combobox
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          this.typeahead(event.key);
        }
    }
  }

  typeahead (char: string): void {
    clearTimeout(this.typeaheadTimer);
    this.typeaheadTimer = setTimeout(() => { this.typeaheadBuffer = ''; }, 500);

    this.typeaheadBuffer = (this.typeaheadBuffer || '') + char.toLowerCase();

    const n = this.options.length;

    if (n === 0) {
      return;
    }

    // A fresh character skips the current row, so repeats cycle same-initial options
    const base  = this.typeaheadBuffer.length === 1 ? this.activeIndex + 1 : this.activeIndex;
    const start = ((base % n) + n) % n;

    for (let step = 0; step < n; step++) {
      const i   = (start + step) % n;
      const opt = this.options[i];

      if (opt && !opt.disabled && opt.label.toLowerCase().startsWith(this.typeaheadBuffer)) {
        this.activeIndex = i;
        this.renderActive();
        return;
      }
    }
  }

  onRowHover (event: PointerEvent): void {
    const row = (event.target as HTMLElement).closest('.row') as HTMLElement | null;

    if (!row) {
      return;
    }

    const i = Number(row.dataset.index);

    if (i !== this.activeIndex) {
      this.activeIndex = i;
      this.renderActive();
    }
  }

  onRowClick (event: MouseEvent): void {
    const row = (event.target as HTMLElement).closest('.row') as HTMLElement | null;

    if (!row) {
      return;
    }

    this.selectIndex(Number(row.dataset.index));
  }

  override fill (): string {
    if (this.hasAttribute('disabled')) {
      return this.resolveColor(`var(--jelly-color-background-neutral, var(--droplet-color-background-neutral, ${PALETTE['background-neutral']}))`);
    }

    if (this.focused || this.isOpen) {
      return this.resolveColor(`var(--jelly-color-background-surface, var(--droplet-color-background-surface, ${PALETTE['background-surface']}))`);
    }

    const custom = readToken(getComputedStyle(this), 'fill').trim();

    return custom || this.resolveColor(`var(--jelly-color-background-muted, var(--droplet-color-background-muted, ${PALETTE['background-muted']}))`);
  }

  // Any focus, pointer included, lights the ring, matching droplet-input
  override focusRing (): Ring | null {
    if (!this.focused && !this.isOpen) {
      return null;
    }

    return { color: this.ringColor(), width: FOCUS_RING.width, gap: FOCUS_RING.gap };
  }

  override surfaceBorder (): Border {
    const color = this.focused || this.isOpen
      ? this.resolveColor(`var(--jelly-accent, var(--droplet-accent, var(--jelly-color-background-accent, var(--droplet-color-background-accent, ${PALETTE['background-accent']}))))`)
      : this.resolveColor(`var(--jelly-color-background-neutral, var(--droplet-color-background-neutral, ${PALETTE['background-neutral']}))`);

    return { color, width: 1 };
  }

  override frame (dt: number): boolean {
    const trigger = this.body;

    if (!trigger) {
      return false;
    }

    trigger.update(dt);
    this.clearCanvas();
    this.paintBody(trigger, {
      fill:    this.fill(),
      ring:    this.focusRing(),
      border:  this.surfaceBorder(),
      easeKey: 'trigger',
    });

    let keep = !trigger.isResting();

    if (this.reducedMotion) {
      this.openT              = this.openTarget;
      this.openTargetVelocity = 0;
    } else {
      const a = (this.openTarget - this.openT) * 210 - this.openTargetVelocity * 16;

      this.openTargetVelocity += a * dt;
      this.openT              += this.openTargetVelocity * dt;
    }

    const t       = this.openT;
    const tc      = clamp(t, 0, 1);
    const visible = this.openTarget === 1 || t > 0.02;
    const flipped = this.panelSide === 'top';

    if (this.panel) {
      // Held in the top layer through the fold-away
      if (!visible) {
        this.hidePanelLayer();
      }

      this.panel.style.visibility = visible ? 'visible' : 'hidden';
      this.panel.style.opacity    = String(clamp(t * 2, 0, 1));

      const hidden = (1 - tc) * 100;

      this.panelMask.style.clipPath = flipped
        ? `inset(${hidden}% 0 0 0 round ${PANEL_RADIUS}px)`
        : `inset(0 0 ${hidden}% 0 round ${PANEL_RADIUS}px)`;

      const rows = this.list.children as HTMLCollectionOf<HTMLElement>;

      for (let i = 0; i < rows.length; i++) {
        // Capped, so every row reaches full opacity at t = 1
        const order = Math.min(flipped ? rows.length - 1 - i : i, 9);
        const p     = clamp((t - 0.12) * 1.7 - order * 0.05, 0, 1);

        const row = rows[i];

        if (!row) {
          continue;
        }

        row.style.opacity   = String(p);
        row.style.transform = `translateY(${(flipped ? -7 : 7) * (1 - p)}px)`;
      }
    }

    if (this.panelBody && visible) {
      this.panelBody.update(dt);
    }

    if (this.panelBody && visible && this.panelCtx) {
      this.panelCtx.clearRect(0, 0, this.panelCssW, this.panelCssH);

      const H    = this.panelBody.height;
      const sy   = Math.max(0.02, t);
      const lift = (1 - sy) * H / 2;

      this.paintBody(this.panelBody, {
        fill:    this.resolveColor(`var(--jelly-color-background-surface, var(--droplet-color-background-surface, ${PALETTE['background-surface']}))`),
        border:  { color: this.resolveColor(`var(--jelly-color-background-neutral, var(--droplet-color-background-neutral, ${PALETTE['background-neutral']}))`), width: 1 },
        ctx:     this.panelCtx,
        cssW:    this.panelCssW,
        cssH:    this.panelCssH,
        cy:      flipped ? lift : -lift,
        scaleX:  1 + (1 - tc) * 0.05,
        scaleY:  sy,
        easeKey: 'panel',
      });
    }

    const animating = Math.abs(this.openTarget - t) > 0.001 || Math.abs(this.openTargetVelocity) > 0.001;

    keep = keep || animating || (visible && this.panelBody !== null && !this.panelBody.isResting());

    return keep;
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (this.reflectingValue) {
      return;
    }

    this.sync(name, this.getAttribute(name));
  }

  sync (name: string, value: string | null): void {
    switch (name) {
      case 'placeholder':
        if (this.valueEl) {
          this.renderValue();
        }
        break;

      case 'label':
        this.syncLabel();
        break;

      case 'disabled':
        this.syncDisabled();
        break;

      case 'size':
        canonicalizeSize(this);

        if (this.panel) {
          this.sizePanel();
          this.requestFrame();
        }
        break;

      case 'value':
        if (this.list) {
          this.setValue(value);
        }
        break;
    }
  }

  syncLabel (): void {
    if (!this.trigger) {
      return;
    }

    const label = this.getAttribute('label');

    if (label) {
      this.trigger.setAttribute('aria-label', label);
    } else {
      this.trigger.removeAttribute('aria-label');
    }
  }

  /** Gets the selected option's value, or `""` with no selection. Setting it selects the matching option or clears the selection when empty. */
  get value (): string {
    const opt = this.options[this.selectedIndex];

    return opt ? opt.value : '';
  }

  set value (v: string) {
    this.setValue(v);
  }

  // Reset defaults, captured before user choices rewrite value and selected
  authoredValue: string | null | undefined = undefined;
  authoredSelected = new WeakMap<Element, boolean>();

  pendingValue: string | undefined = undefined;

  override formAnchor (): HTMLElement | null {
    return this.trigger ?? null;
  }

  // An empty-valued first option is the placeholder label option, as in a native select
  override formValueMissing (): boolean {
    return this.selectedIndex < 0 || (this.selectedIndex === 0 && this.options[0]!.value === '');
  }

  override formReset (): void {
    const authored = this.authoredValue;

    this.pendingValue = undefined;

    let index = -1;

    this.options.forEach((option, i) => {
      if (authored ? option.value === authored : this.authoredSelected.get(option)) index = i;
    });

    if (index < 0) {
      this.clearSelection();
      return;
    }

    this.options.forEach((option, i) => option.toggleAttribute('selected', i === index));
    this.selectedIndex = index;
    this.reflectValue(this.options[index]!.value);

    ([...this.list.children] as HTMLElement[]).forEach((row, i) => row.setAttribute('aria-selected', String(i === index)));

    this.renderValue();
    this.requestFrame();
  }

  override formRestore (state: RestoreState): void {
    if (typeof state === 'string') {
      this.value = state;
    }
  }

  override syncDisabled (): void {
    if (!this.trigger) {
      return;
    }

    this.trigger.disabled = this.isDisabled;

    if (this.isDisabled) {
      if (this.body?.state.pointerActive) {
        this.releaseBody(false);
      }

      this.focused = false;
      this.close();
    }

    this.syncHostFocusTarget();
    this.requestFrame();
  }

  /** Moves keyboard focus to the inner trigger button. The host also delegates focus automatically. */
  override focus (options?: FocusOptions): void {
    this.trigger?.focus(options);
  }

}

export function defineSelect (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.select, DropletSelect], [TAGS.option, DropletOption]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-select': DropletSelect;
  }
}
