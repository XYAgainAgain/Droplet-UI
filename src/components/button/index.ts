import { DropletElement }   from '../../element/index.js';
import type { Shape }      from '../../element/index.js';

import { SUBMIT_BUTTON }                from '../../element/submitter.js';
import { LINK_ATTRIBUTES }              from '../../element/link.js';
import { LinkControl }                  from '../../element/link.js';
import { linksOut }                     from '../../element/link.js';

import { defineStrict }        from '../../registry/index.js';
import { TAGS }                from '../../registry/index.js';
import type { DefineOptions }  from '../../registry/index.js';
import type { DefineResult }   from '../../registry/index.js';

import { AriaLink }            from '../../utilities/index.js';
import { FORWARDED_ARIA }      from '../../utilities/index.js';
import { forwardAria }         from '../../utilities/index.js';
import { forwardAllAria }      from '../../utilities/index.js';
import { reflectAttribute }    from '../../utilities/index.js';
import { readToken } from '../../theme/token-read.js';
import { fillsAccent } from '../../theme/variants.js';

import buttonStyles        from './button.css?inline';
import variantStyles       from '../../styles/variants.css?inline';

export type ButtonType = 'button' | 'submit' | 'reset';

const SUBMITTER_ATTRIBUTES = ['name', 'value', 'formaction', 'formenctype', 'formmethod', 'formnovalidate', 'formtarget'];

/**
 * A capsule-shaped soft-body button.
 *
 * @element droplet-button
 *
 * @slot - The button's text label and/or icon elements. Slotted `svg` and `img` elements use `pointer-events: none` so presses always land on the button.
 *
 * @attr {boolean} disabled - Disables the inner native button and removes it from the tab order. It dims the host to 55% opacity and blocks pointer events. A disabled ancestor fieldset does the same.
 * @attr {string} label - Accessible name mapped to `aria-label` on the inner native button for icon-only buttons whose slotted content has no text. It overrides `aria-label`. The element observes it live, and removing it removes the inner `aria-label` unless the host sets `aria-label`.
 * @attr {"button"|"submit"|"reset"} [type=button] - Native button behavior. `submit` calls `requestSubmit()` on the owner `<form>` with a native stand-in submitter. `reset` calls `reset()` on the owner `<form>`. The element observes it live.
 * @attr {string} form - ID of the owner `<form>` when the button sits outside it. Without it, the nearest ancestor form owns the button.
 * @attr {string} name - Submits as `name=value` when this button submits its form. A native stand-in button carries it, so `SubmitEvent.submitter` and `new FormData(form, event.submitter)` include it. Read the `FormData` synchronously inside the `submit` listener.
 * @attr {string} value - Value paired with `name` in the submission. The form submits it as `name=value` when this button submits the form.
 * @attr {string} formaction - Overrides the form's `action`, as on a native submit button. It applies only when this button submits the form.
 * @attr {"get"|"post"|"dialog"} formmethod - Overrides the form's `method`, as on a native submit button. It applies only when this button submits the form.
 * @attr {string} formenctype - Overrides the form's `enctype`, as on a native submit button. It applies only when this button submits the form.
 * @attr {string} formtarget - Overrides the form's `target`, as on a native submit button. It applies only when this button submits the form.
 * @attr {boolean} formnovalidate - Skips constraint validation when this button submits the form, as on a native submit button.
 * @attr {"pill"|"square"} [shape=pill] - Membrane silhouette. `square` replaces the pill with a rounded square whose radius is 0.32 × the button height. Any other value or no value keeps the full pill. The element observes it live and reshapes the membrane in place.
 * @attr {boolean} block - Renders the button as a full-width block element that stretches across its container.
 * @attr {"small"|"medium"|"large"} [size=medium] - Control size. Sets heights of 42, 62, or 72 px with matching min-width, inline padding, and font size. Accepts the aliases `sm`, `md`, and `lg`.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Fill and label color pair resolved through theme tokens so the same markup adapts to dark mode. Omitting `variant` uses the theme accent and on-accent pair (azure when uncustomized). Each explicit variant uses a matching contrast pair.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attrset idle
 * @attrset link
 *
 * @prop {boolean} disabled - Reflects `disabled`.
 * @prop {string} name - Reflects `name`.
 * @prop {string} value - Reflects the `value` attribute.
 * @prop {"button"|"submit"|"reset"} type - Reflects `type`. A missing or unknown value reads as `button`.
 * @prop {string} formAction - Reflects `formaction` as a resolved URL. When unset, it is the document URL.
 * @prop {string} formMethod - Reflects `formmethod`, limited to `get`, `post`, and `dialog`.
 * @prop {string} formEnctype - Reflects `formenctype`, limited to the three submittable encodings.
 * @prop {string} formTarget - Reflects `formtarget`.
 * @prop {boolean} formNoValidate - Reflects `formnovalidate`.
 * @prop {HTMLFormElement | null} form - The form owner. Read-only.
 * @prop {NodeList} labels - The `<label>` elements associated with the button. Read-only.
 *
 * @fires {PointerEvent | MouseEvent} click - Fires when the user activates the button with a pointer tap, `Enter`, or `Space`. While `href` is set, `Space` does not activate it. This native event from the inner button retargets to the host, bubbles, and crosses shadow roots.
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, the effective quality, or the lens scale of the glass changes. It bubbles, crosses shadow roots, and cannot be canceled. It fires at most once per frame, after the paints. The glass guard can lower the quality and the lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart button - The inner native `<button>`, or the `<a>` that replaces it while `href` is set.
 * @csspart droplet - The canvas that paints the soft body, inherited from `DropletElement`.
 * @csspart jelly - The same canvas under its Jelly UI part name.
 *
 * @cssprop [--droplet-button-height=62px] - Control height.
 * @cssprop [--droplet-button-radius=999px] - Corner radius of the painted surface.
 * @cssprop [--droplet-fill] - Surface fill color. `variant` usually sets it.
 * @cssprop [--droplet-label] - Label color.
 */
export class DropletButton extends DropletElement {

  static override usesResolver = true;

  static formAssociated = true;

  static override REPLAYED: readonly string[] = [
    ...DropletElement.REPLAYED,
    'disabled', 'name', 'value', 'type',
    'formAction', 'formMethod', 'formEnctype', 'formTarget', 'formNoValidate',
  ];

  /** The inner native shadow-DOM `<button>`, available after first connect. While `href` is set, an `<a>` takes its place in the shadow root. */
  button!: HTMLButtonElement;

  link!: LinkControl;

  internals: ElementInternals;

  statePointerId: number | null = null;

  // Clicks with activation pending, so none drives the form twice
  activations = new WeakSet<Event>();

  ariaLink = new AriaLink(this, () => this.forwardHostAria());

  constructor () {
    super();

    // attachInternals() throws on a second call
    this.internals = this.attachInternals();
  }

  static define (options?: DefineOptions): DefineResult {
    return defineButton(options);
  }

  static get observedAttributes (): string[] {
    return [
      'disabled', 'label', 'type', 'shape', ...LINK_ATTRIBUTES, ...DropletElement.AXIS_ATTRIBUTES,
      ...FORWARDED_ARIA,
    ];
  }

  get disabled (): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled (value: boolean) {
    this.toggleAttribute('disabled', Boolean(value));
  }

  get name (): string {
    return this.getAttribute('name') ?? '';
  }

  set name (value: string) {
    reflectAttribute(this, 'name', value);
  }

  get value (): string {
    return this.getAttribute('value') ?? '';
  }

  set value (value: string) {
    reflectAttribute(this, 'value', value);
  }

  get type (): ButtonType {
    const type = this.getAttribute('type')?.toLowerCase();

    return type === 'submit' || type === 'reset' ? type : 'button';
  }

  set type (value: string) {
    reflectAttribute(this, 'type', value);
  }

  get formAction (): string {
    return this.nativeSubmitter().formAction;
  }

  set formAction (value: string) {
    reflectAttribute(this, 'formaction', value);
  }

  get formMethod (): string {
    return this.nativeSubmitter().formMethod;
  }

  set formMethod (value: string) {
    reflectAttribute(this, 'formmethod', value);
  }

  get formEnctype (): string {
    return this.nativeSubmitter().formEnctype;
  }

  set formEnctype (value: string) {
    reflectAttribute(this, 'formenctype', value);
  }

  get formTarget (): string {
    return this.getAttribute('formtarget') ?? '';
  }

  set formTarget (value: string) {
    reflectAttribute(this, 'formtarget', value);
  }

  get formNoValidate (): boolean {
    return this.hasAttribute('formnovalidate');
  }

  set formNoValidate (value: boolean) {
    this.toggleAttribute('formnovalidate', Boolean(value));
  }

  get form (): HTMLFormElement | null {
    return this.internals.form;
  }

  get labels (): NodeList {
    return this.internals.labels;
  }

  get [SUBMIT_BUTTON] (): boolean {
    return this.type === 'submit' && !linksOut(this);
  }

  // The attribute check covers engines without form-associated elements
  get effectivelyDisabled (): boolean {
    return this.hasAttribute('disabled') || this.matches(':disabled');
  }

  override connectedCallback (): void {
    super.connectedCallback();

    // A move can change the tree scope IDREFs resolve in
    this.ariaLink.connect();
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();

    this.ariaLink.disconnect();
    this.clearPressed();
  }

  // Through the inner button, so one composed click drives the form
  override click (): void {
    if (this.effectivelyDisabled) {
      return;
    }

    if (this.link) {
      this.link.control.click();
    } else {
      super.click();
    }
  }

  formDisabledCallback (): void {
    if (this.button) {
      this.sync('disabled');
    }
  }

  override styles (): string {
    return variantStyles + buttonStyles;
  }

  override content (): string {
    return `<button part="button"><slot></slot></button>`;
  }

  // Inset so the wobble stays inside the host
  override shape (width: number, height: number): Shape {
    const w      = width - 8;
    const h      = height - 8;
    const square = this.getAttribute('shape') === 'square';

    // A px radius token wins; the square's calc() default falls through to the ratio
    const declared = parseFloat(readToken(getComputedStyle(this), 'button-radius'));
    const radius   = Number.isFinite(declared) ? Math.min(declared, h / 2) : (square ? h * 0.32 : h / 2);

    return { width: w, height: h, radius };
  }

  override get accentFill (): boolean {
    return fillsAccent(this);
  }

  override onBuilt (): void {
    this.button = this.shadowRoot!.querySelector('button')!;
    this.link   = new LinkControl(this, this.button);

    this.sync('type');
    this.link.update();
    this.trackPressedState();

    this.button.addEventListener('click', (event) => this.activate(event));

    // A <label for> click lands on the host and never reaches the inner button
    this.addEventListener('click', (event) => {
      if (event.composedPath()[0] === this) {
        this.activate(event);
      }
    });
  }

  // Drives the form after dispatch (at the window, or a timeout past stopPropagation()) so a canceled click stays canceled
  activate (event: Event): void {
    if (this.activations.has(event)) {
      return;
    }

    this.activations.add(event);

    const view = this.ownerDocument.defaultView;
    let done   = false;
    let timer  = 0;

    const finish = (reached?: Event): void => {
      // A nested click dispatched from a listener reaches the window first
      if (done || (reached && reached !== event)) {
        return;
      }

      done = true;
      view?.removeEventListener('click', finish);
      clearTimeout(timer);

      if (!event.defaultPrevented) {
        this.driveForm();
      }
    };

    view?.addEventListener('click', finish);
    timer = window.setTimeout(() => finish());
  }

  // The name goes last so label keeps precedence
  forwardHostAria (): void {
    if (!this.link) {
      return;
    }

    forwardAllAria(this, this.link.control);
    this.sync('label');
    this.link.syncDisabled();
  }

  // On the host: pointer capture retargets the rest of the press
  trackPressedState (): void {
    this.addEventListener('pointerdown', (event) => {
      if (this.statePointerId !== null || this.effectivelyDisabled) {
        return;
      }

      this.statePointerId = event.pointerId;
      this.internals.states.add('pressed');
    });

    const clear = (event: PointerEvent): void => {
      if (event.pointerId === this.statePointerId) {
        this.clearPressed();
      }
    };

    this.addEventListener('pointerup', clear);
    this.addEventListener('pointercancel', clear);
    this.addEventListener('lostpointercapture', clear);
  }

  clearPressed (): void {
    this.statePointerId = null;
    this.internals.states.delete('pressed');
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (this.link) {
      this.sync(name);
    }
  }

  sync (name: string): void {
    const control = this.link.control;

    if (name.startsWith('aria-') && name !== 'aria-label') {
      forwardAria(this, control, name);
      if (name === 'aria-disabled') this.link.syncDisabled();
      return;
    }

    switch (name) {
      case 'disabled':
        if (this.effectivelyDisabled) this.cancelPress();
        this.link.syncDisabled();
        this.syncHostFocusTarget();
        break;

      case 'href':
      case 'target':
      case 'rel':
      case 'download':
        this.link.update();
        break;

      case 'type':
        this.button.type = this.type;
        break;

      case 'label':
      case 'aria-label': {
        const label = this.getAttribute('label');

        if (label) {
          reflectAttribute(control, 'aria-label', label);
        } else {
          forwardAria(this, control, 'aria-label');
        }
        break;
      }

      case 'shape':
        this.reshapeMembrane();
        break;
    }
  }

  // The base class sees only the attribute; a disabled fieldset leaves the tab order too
  override syncHostFocusTarget (): void {
    super.syncHostFocusTarget();

    if (this.hostFocusTarget && this.effectivelyDisabled) {
      this.hostFocusTarget.tabIndex = -1;
    }

    this.link?.syncTabStop();
  }

  // Detached, so the form* getters and the submitter share the platform's parsing
  nativeSubmitter (): HTMLButtonElement {
    const submitter = this.ownerDocument.createElement('button');

    submitter.type   = 'submit';
    submitter.hidden = true;

    for (const name of SUBMITTER_ATTRIBUTES) {
      const value = this.getAttribute(name);

      if (value !== null) {
        submitter.setAttribute(name, value);
      }
    }

    return submitter;
  }

  // A custom element can't be a submitter, so a native stand-in joins for the call
  // Prototype calls: a control named `reset` or `append` shadows the form's method
  driveForm (): void {
    const type = this.type;
    const form = this.internals.form;

    if (type === 'button' || !form || this.effectivelyDisabled || linksOut(this)) {
      return;
    }

    if (type === 'reset') {
      HTMLFormElement.prototype.reset.call(form);
      return;
    }

    const submitter = this.nativeSubmitter();

    Element.prototype.append.call(form, submitter);

    try {
      HTMLFormElement.prototype.requestSubmit.call(form, submitter);
    } finally {
      submitter.remove();
    }
  }

  /** Routes programmatic focus to the inner native button, or to the inner link while `href` is set. The browser also delegates host focus automatically. */
  override focus (options?: FocusOptions): void {
    this.link?.control.focus(options);
  }

}

export function defineButton (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.button, DropletButton]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-button': DropletButton;
  }
}
