// Native grouping can't cross shadow trees, so same-name radios under one root coordinate here

import { DropletElement }     from '../../element/index.js';
import { FORM_ATTRIBUTES }    from '../../element/form-control.js';
import type { RestoreState }  from '../../element/form-control.js';
import { Checkable }          from '../../element/checkable.js';
import { ScalePop }           from '../../element/checkable.js';
import type { Shape }       from '../../element/index.js';

import { canonicalizeSize } from '../../utilities/index.js';
import { emit }             from '../../utilities/index.js';
import { isRTL }            from '../../utilities/index.js';
import { listNavigate }     from '../../utilities/index.js';
import { triggerHaptic }    from '../../utilities/index.js';
import { uniqueId }         from '../../utilities/index.js';

import { PALETTE }          from '../../theme/index.js';
import { variantColors }    from '../../theme/index.js';
import { anyTag, defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import radioStyles          from './radio.css?inline';

/**
 * A soft-body radio button. Radios that share a `name` under one root form a group with a roving tabindex and arrow-key navigation.
 *
 * @element droplet-radio
 *
 * @slot - The visible label text beside the control. The control links it with `aria-labelledby` as the accessible name.
 *
 * @attr {boolean} [checked=false] - Whether this radio is selected. Selecting one deselects the rest of its group.
 * @attr {boolean} [disabled=false] - Disables the radio. It dims the control, skips it during arrow navigation, and removes it from the group's tab order.
 * @attr {boolean} [required=false] - Marks each enabled radio in the group invalid (`valueMissing`) while no radio in the group is checked, as native radios do. A form reset returns each radio to its markup state.
 * @attr {string} form - Associates the radio with a form by id, as on native controls. Radios group by tree, name, and form owner, so the same name in two forms makes two groups.
 * @attr {string} name - Group key for mutually exclusive radios. Radios with the same `name` under one document or shadow root form a group.
 * @attr {string} label - Sets `aria-label` on the inner radio. Nonempty slotted text still names the radio, because it is referenced through `aria-labelledby`.
 * @attr {string} [value=on] - The form value the radio submits while selected. Default: `"on"`.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size scale (28/32/38 px). The control accepts the `sm`, `md`, and `lg` aliases and canonicalizes them in place.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Selected fill hue from theme tokens. When unset, the control uses the theme accent.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attr {"none"} idle - Has no effect because this control never steps its main surface at rest. It has no resting ripple, flare, or drift under any feel, and `"none"` changes nothing. The control accepts it so shared markup and scopes stay valid.
 *
 * @fires {CustomEvent<null>} change - Fires when the user selects this radio by click, `Space`/`Enter`, or arrow keys. It bubbles and crosses shadow roots.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles, crosses shadow roots, and is not cancelable. It fires at most once per frame, after the paints. The glass guard can lower the quality and the lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart wrap - The label row that wraps the control and text. The whole row is clickable.
 * @csspart control - The circular `role="radio"` element that carries focus.
 * @csspart droplet - The canvas from `DropletElement` that paints the soft-body circle.
 *
 * @cssprop [--droplet-radio-size=32px] - Control size.
 * @cssprop [--droplet-on] - Selected fill color.
 * @cssprop [--droplet-radio-dot-color] - Center dot color.
 * @prop {boolean} checked - Gets or sets the selected state. It reflects the `checked` attribute. Setting it to `true` on a connected radio deselects other connected radios in the group.
 */
export class DropletRadio extends ScalePop(Checkable(DropletElement)) {

  static define (options?: DefineOptions): DefineResult {
    return defineRadio(options);
  }

  static override usesResolver = true;

  static override textOnFill = false;

  static formAssociated = true;

  override internals: ElementInternals;

  control!: HTMLElement;
  wrap!: HTMLElement;

  static get observedAttributes (): string[] {
    return ['checked', 'disabled', 'label', 'size', 'value', 'name', 'form', ...DropletElement.AXIS_ATTRIBUTES, ...FORM_ATTRIBUTES];
  }

  constructor () {
    super();

    this.internals = this.attachInternals();
  }

  override styles (): string {
    return radioStyles + variantColors({ color: '--droplet-on', on: '--droplet-radio-dot-color' });
  }

  override content (): string {
    const labelId = uniqueId('droplet-radio-label');

    return `
      <label class="wrap" part="wrap">
        <span class="control" part="control" data-droplet-box role="radio"
              tabindex="-1" aria-checked="false" aria-labelledby="${labelId}">
          <span class="dot" aria-hidden="true"></span>
        </span>
        <span class="label" id="${labelId}"><slot></slot></span>
      </label>`;
  }

  // The physics body is the control circle, not the label
  override shape (width: number, height: number): Shape {
    const size = Math.min(width, height);

    return { width: size, height: size, radius: size / 2 };
  }

  override get accentFill (): boolean {
    return this.checked;
  }

  override fill (): string {
    return this.checked
      ? this.resolveColor(`var(--jelly-on, var(--droplet-on, ${PALETTE['background-accent']}))`)
      : this.resolveColor(`var(--jelly-fill, var(--droplet-fill, ${PALETTE['background-neutral']}))`);
  }

  override onBuilt (): void {
    this.control = this.shadowRoot!.querySelector('.control')!;
    this.wrap    = this.shadowRoot!.querySelector('.wrap')!;

    this.reflect();
    this.sync('label');
    this.trackFocus(this.control);

    this.wrap.addEventListener('click', () => this.select(true));
    this.control.addEventListener('keydown', (event) => this.onKeydown(event));

    queueMicrotask(() => this.ensureTabbable());
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    return this.stepScale(body, 1, dt);
  }

  group (): DropletRadio[] {
    const name = this.getAttribute('name');

    if (!name) {
      return [this];
    }

    const root = this.getRootNode() as Document | ShadowRoot;

    return DropletRadio.peers(root, name, this.internals?.form ?? null);
  }

  // Same tree, name, and form owner, as natively; unupgraded matches are skipped
  static peers (root: Document | ShadowRoot | Node, name: string, form: HTMLFormElement | null): DropletRadio[] {
    if (!('querySelectorAll' in root)) {
      return [];
    }

    return [...(root as ParentNode).querySelectorAll<DropletRadio>(`:is(${anyTag('radio')})[name="${CSS.escape(name)}"]`)]
      .filter((radio) => radio instanceof DropletRadio && (radio.internals?.form ?? null) === form);
  }

  refreshGroup (radios: DropletRadio[] = this.group()): void {
    for (const radio of radios) {
      if (typeof radio.updateValidity === 'function') radio.updateValidity();
    }
  }

  // Where it last grouped, so leaving can refresh the peers left behind
  lastGroup: { root: Node; name: string; form: HTMLFormElement | null } | null = null;

  rememberGroup (): void {
    const name = this.getAttribute('name');

    this.lastGroup = name ? { root: this.getRootNode(), name, form: this.internals?.form ?? null } : null;
  }

  refreshLastGroup (): void {
    const last = this.lastGroup;

    if (last) {
      const peers = DropletRadio.peers(last.root, last.name, last.form).filter((radio) => radio !== this);

      this.refreshGroup(peers);
      peers[0]?.ensureTabbable();
    }
  }

  // Peers mid-connect or mid-upgrade settle the group themselves
  joined = false;

  // Checked on joining or rechecking, it unchecks the rest, as natively
  claimGroup (): void {
    if (!this.checked || !this.joined) {
      return;
    }

    for (const radio of this.group()) {
      if (radio !== this && radio.joined) radio.checked = false;
    }
  }

  // An authored negative tabindex on the radio, or on its droplet-radio-group, keeps it out of the Tab order
  rovable (): boolean {
    const box = this.closest(TAGS.radioGroup);

    // Legacy hosts discard the host tabindex, so it never gates the stop
    if (isLegacy(this)) {
      return !this.isDisabled;
    }

    return !this.isDisabled
      && this.innerTabIndex(false) === 0
      && !(box && parseInt(box.getAttribute('tabindex') ?? '', 10) < 0);
  }

  override syncTabStops (): void {
    if (this.control) {
      this.ensureTabbable();
    }
  }

  // One tab stop per group, as natively
  ensureTabbable (): void {
    const group = this.group();
    const open  = group.filter((radio) => radio.rovable());
    const stop  = open.find((radio) => radio.checked) ?? open[0];

    for (const radio of group) {
      if (radio.control) radio.control.tabIndex = radio === stop ? 0 : -1;
    }
  }

  select (fromUser = false): void {
    if (this.isDisabled) {
      return;
    }

    for (const radio of this.group()) {
      if (radio === this) {
        continue;
      }

      if (fromUser && radio.checked && radio.pop) {
        radio.pop(-2.5);
      }

      radio.checked = false;
    }

    this.checked = true;

    if (fromUser) {
      this.pop(4);
      triggerHaptic();
      emit(this, 'change');
    }
  }

  onKeydown (event: KeyboardEvent): void {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this.select(true);
      return;
    }

    const group = this.group().filter((radio) => !radio.isDisabled);
    const index = group.indexOf(this);

    if (index === -1) {
      return;
    }

    const next = listNavigate(event.key, index, group.length, { rtl: isRTL(this) });

    if (next === -1) {
      return;
    }

    event.preventDefault();

    const target = group[next];

    if (!target) {
      return;
    }

    target.control.focus();
    target.select(true);
  }

  reflect (): void {
    const checked  = this.checked;
    const disabled = this.isDisabled;

    this.control.setAttribute('aria-checked', String(checked));
    this.control.setAttribute('aria-disabled', String(disabled));
    this.control.tabIndex = this.innerTabIndex(disabled || !checked);

    this.internals.setFormValue(checked ? this.value : null, checked ? 'on' : 'off');
  }

  attributeChangedCallback (name: string): void {
    // Required is group-wide; a new name or form moves the radio between groups
    if (name === 'required' || name === 'name' || name === 'form') {
      this.refreshLastGroup();
      this.rememberGroup();
      this.claimGroup();
      this.refreshGroup();
      queueMicrotask(() => this.ensureTabbable());
      return;
    }

    if (this.axisAttributeChanged(name) || this.formAttributeChanged(name)) {
      return;
    }

    if (this.control) {
      this.sync(name);
    }
  }

  sync (name: string): void {
    switch (name) {
      case 'checked':
        this.claimGroup();
        this.reflect();
        this.refreshGroup();
        this.requestFrame();
        queueMicrotask(() => this.ensureTabbable());
        break;

      case 'value':
        this.reflect();
        this.requestFrame();
        queueMicrotask(() => this.ensureTabbable());
        break;

      case 'disabled':
        this.syncDisabled();
        break;

      case 'size':
        canonicalizeSize(this);
        break;

      case 'label': {
        const label = this.getAttribute('label');

        if (label) {
          this.control.setAttribute('aria-label', label);
        } else {
          this.control.removeAttribute('aria-label');
        }
        break;
      }
    }
  }

  override connectedCallback (): void {
    super.connectedCallback();

    this.rememberGroup();
    this.joined = true;

    // Connection runs in tree order, so a checked peer yet to connect comes later and wins
    if (this.checked && this.group().some((radio) => radio !== this && !radio.joined && radio.hasAttribute('checked'))) {
      this.checked = false;
    } else {
      this.claimGroup();
    }

    this.refreshGroup();
    queueMicrotask(() => this.ensureTabbable());
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    this.joined = false;

    this.refreshLastGroup();
  }

  formAssociatedCallback (): void {
    this.refreshLastGroup();
    this.rememberGroup();
    this.claimGroup();
    this.refreshGroup();
    queueMicrotask(() => this.ensureTabbable());
  }

  override formAnchor (): HTMLElement | null {
    return this.control ?? null;
  }

  override formRequired (): boolean {
    return this.group().some((radio) => radio.hasAttribute('required'));
  }

  override formValueMissing (): boolean {
    return !this.group().some((radio) => radio.checked);
  }

  override formActivate (): void {
    this.control?.focus();
    this.select(true);
  }

  override formRestore (state: RestoreState): void {
    if (state !== null && state !== '') {
      this.checked = state !== 'off';
    }
  }

  override syncDisabled (): void {
    if (!this.control) {
      return;
    }

    this.reflect();
    queueMicrotask(() => this.ensureTabbable());
    this.updateValidity();
    this.requestFrame();
  }

}

export function defineRadio (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.radio, DropletRadio]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-radio': DropletRadio;
  }
}
