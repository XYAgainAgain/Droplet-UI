import { isLegacy }        from '../registry/index.js';
import { FORWARDED_ARIA }  from '../utilities/index.js';
import { forwardAria }     from '../utilities/index.js';

import type { DropletElement } from './index.js';

export const LINK_ATTRIBUTES = ['href', 'target', 'rel', 'download'] as const;

// jelly-* tags keep Jelly UI 1.1.0's button, so href does nothing there
export function linksOut (el: Element): boolean {
  return !isLegacy(el) && el.hasAttribute('href');
}

// A disabled link drops href, which takes it out of focus and the tab order
export function copyLink (from: Element, to: HTMLAnchorElement, disabled: boolean): void {
  for (const name of LINK_ATTRIBUTES) {
    const value = name === 'href' && disabled ? null : from.getAttribute(name);

    if (value === null) {
      to.removeAttribute(name);
    } else if (to.getAttribute(name) !== value) {
      to.setAttribute(name, value);
    }
  }
}

interface LinkHost extends DropletElement {
  readonly effectivelyDisabled: boolean;
  forwardHostAria (): void;
  clearPressed? (): void;
}

// The inner control of a button that becomes a real <a> while href is set
export class LinkControl {

  anchor: HTMLAnchorElement | null = null;
  control: HTMLButtonElement | HTMLAnchorElement;
  private wired: HTMLElement | null = null;

  constructor (private readonly host: LinkHost, readonly button: HTMLButtonElement) {
    this.control = button;
    host.trackFocus(button);
  }

  get linked (): boolean {
    return this.control === this.anchor;
  }

  update (): void {
    const host = this.host;
    const next = linksOut(host) ? (this.anchor ??= this.createAnchor()) : this.button;

    const focused = next !== this.control && host.shadowRoot?.activeElement === this.control;

    if (next !== this.control) {
      // Capture loss on a removed control lands on the document, never the host
      host.clearPressed?.();

      next.append(...this.control.childNodes);
      this.control.replaceWith(next);
      this.control = next;
    }

    if (this.wired !== next) {
      this.wired = next;

      // A control swapped back in may hold attributes the host dropped meanwhile
      for (const name of FORWARDED_ARIA) forwardAria(host, next, name);
      host.forwardHostAria();

      host.useHostFocusTarget(next);
      host.preventReleaseOutsideActivation(next);
      host.wirePress(next, { disabled: () => host.effectivelyDisabled, enterOnly: next === this.anchor });
    }

    // href and the tab stop first, or focus() finds nothing focusable
    this.syncDisabled();
    host.syncHostFocusTarget();

    if (focused) next.focus({ preventScroll: true });
  }

  syncDisabled (): void {
    const disabled = this.host.effectivelyDisabled;
    const anchor   = this.anchor;

    if (!this.linked || !anchor) {
      this.button.disabled = disabled;
      return;
    }

    copyLink(this.host, anchor, disabled);

    // An <a> with no href maps to a generic role
    if (disabled) {
      anchor.setAttribute('role', 'link');
      anchor.setAttribute('aria-disabled', 'true');
    } else {
      anchor.removeAttribute('role');
      forwardAria(this.host, anchor, 'aria-disabled');
    }
  }

  // A disabled <a> keeps no tabindex, so it stays out of focus like a disabled <button>
  syncTabStop (): void {
    if (this.linked && this.host.effectivelyDisabled) {
      this.control.removeAttribute('tabindex');
    }
  }

  private createAnchor (): HTMLAnchorElement {
    const anchor = this.host.ownerDocument.createElement('a');

    anchor.setAttribute('part', 'button');
    // A native link drag cancels the press mid-gesture
    anchor.draggable = false;
    this.host.trackFocus(anchor);

    return anchor;
  }

}
