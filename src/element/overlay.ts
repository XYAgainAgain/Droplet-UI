import { placeAnchored }      from '../anchor/index.js';
import { trackAnchor }        from '../anchor/index.js';
import { springIn }           from '../anchor/index.js';
import { springOut }          from '../anchor/index.js';
import type { Placement }     from '../anchor/index.js';
import { insideInert, registerOverlay, unregisterOverlay } from '../anchor/dismiss.js';

import { emit }               from '../utilities/index.js';
import { canonicalizeSize }   from '../utilities/index.js';


import { DropletIntensityElement } from './plain.js';

/** The anchored, click-triggered float popover and menu share. */
export abstract class DropletAnchoredOverlay extends DropletIntensityElement {

  built = false;
  isOpen = false;
  openSeq = 0;
  private exit?: Animation;

  untrack: (() => void) | null = null;

  /* The floating surface; unset until built */
  protected abstract get surface (): HTMLElement;
  protected abstract get popupRole (): string;
  /* Must assign the surface */
  protected abstract build (root: ShadowRoot): void;
  protected abstract focusOpened (): void;
  protected beforeOpen (): void {}

  static get observedAttributes (): string[] {
    return ['placement', 'size'];
  }

  takesEscape (): boolean {
    return this.isOpen && !insideInert(this);
  }

  override connectedCallback (): void {
    super.connectedCallback();
    canonicalizeSize(this);

    if (this.built) {
      this.syncGlass();
      return;
    }

    this.built = true;

    this.build(this.attachShadow({ mode: 'open', delegatesFocus: true }));

    const triggerSlot = this.shadowRoot!.querySelector('slot[name="trigger"]')!;

    triggerSlot.addEventListener('click', () => this.toggle());
    triggerSlot.addEventListener('slotchange', () => this.reflectTrigger());
    this.reflectTrigger();
    this.syncGlass();
  }

  protected override glassPanels (): readonly HTMLElement[] {
    const surface = this.surface;

    return surface ? [surface] : [];
  }

  protected override glassShown (panel: HTMLElement): boolean {
    return panel.hasAttribute('data-open');
  }

  protected override glassFloats (): boolean {
    return true;
  }

  disconnectedCallback (): void {
    this.isOpen = false;
    this.openSeq++;
    this.exit?.cancel();
    this.exit = undefined;
    this.reflectTrigger();
    this.untrack?.();
    this.untrack = null;
    this.unlisten();

    this.surface?.removeAttribute('data-open');
    this.syncGlass();
  }

  attributeChangedCallback (name: string): void {
    if (name === 'size') {
      canonicalizeSize(this);
    }

    if (this.isOpen) {
      this.place();
    }
  }

  /** Read-only. Returns the current slotted trigger. */
  get trigger (): HTMLElement {
    const slot = this.shadowRoot?.querySelector('slot[name="trigger"]') as HTMLSlotElement | null;

    return (slot?.assignedElements()[0] as HTMLElement | undefined) || this;
  }

  reflectTrigger (): void {
    const trigger = this.trigger;

    if (!trigger || trigger === this) {
      return;
    }

    trigger.setAttribute('aria-haspopup', this.popupRole);
    trigger.setAttribute('aria-expanded', this.isOpen ? 'true' : 'false');
  }

  /** Closes an open overlay or opens a closed overlay. */
  toggle (): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  /** Opens the overlay if the element has a connection to the document. On `droplet-menu`, it focuses the first enabled item when one exists. */
  open (): void {
    if (this.isOpen || !this.isConnected) {
      return;
    }

    this.isOpen = true;
    const seq = ++this.openSeq;
    this.exit?.cancel();
    this.exit = undefined;
    this.reflectTrigger();
    this.beforeOpen();

    // A custom trigger's attribute callback can close or reopen it synchronously
    if (!this.isOpen || seq !== this.openSeq || !this.isConnected) {
      return;
    }

    this.surface.setAttribute('data-open', '');
    this.place();

    springIn(this.surface, 'top center', this.entranceGain);
    this.showGlass();

    registerOverlay(this, () => this.close());

    this.focusOpened();

    emit(this, 'open');
  }

  place (): void {
    const surface = this.surface;

    if (!surface) {
      return;
    }

    const placement = (this.getAttribute('placement') as Placement | null) || 'bottom';
    const anchor    = this.trigger;

    placeAnchored(anchor, surface, placement, 8);

    this.untrack?.();
    this.untrack = trackAnchor(anchor, surface, placement, 8, () => this.close({ returnFocus: false }));
    this.glassSurface?.remeasure();
  }

  /** Closes the overlay and restores focus to the trigger by default. */
  close ({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
    if (!this.isOpen) {
      return;
    }

    this.isOpen = false;
    this.reflectTrigger();

    this.untrack?.();
    this.untrack = null;
    this.unlisten();

    const surface  = this.surface;
    const seq      = this.openSeq;
    const existing = new Set(surface.getAnimations?.());

    springOut(surface, () => {
      if (seq === this.openSeq) {
        this.exit = undefined;
        surface.removeAttribute('data-open');
        this.showGlass();
      }
    });
    this.exit = surface.getAnimations?.().find((animation) => !existing.has(animation));

    if (returnFocus) {
      this.trigger?.focus?.();
    }

    emit(this, 'close');
  }

  unlisten (): void {
    unregisterOverlay(this);
  }

  override focus (options?: FocusOptions): void {
    this.trigger?.focus?.(options);
  }

}
