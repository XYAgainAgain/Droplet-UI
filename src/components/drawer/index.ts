import { isRTL }                from '../../utilities/index.js';
import { prefersReducedMotion } from '../../utilities/index.js';

import { DropletModal }         from '../../element/modal.js';
import { defineStrict, TAGS }   from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import drawerStyles             from './drawer.css?inline';

interface SlideFrames {
  off: string;
  over: string;
  rest: string;
}

/**
 * A floating, modal slide-in drawer with a springy entrance.
 *
 * @element droplet-drawer
 *
 * @slot - The drawer sheet content.
 *
 * @attr {boolean} open - Controls whether the drawer stays open. The element reflects this attribute. Removing the attribute closes the drawer at once. Setting the `open` property to `false` plays the closing slide before the attribute clears.
 * @attr {"end"|"start"|"right"|"left"|"bottom"} [side=end] - Sets which edge the sheet slides from. `end` and `start` follow reading direction.
 * @attr {string} label - Accessible name for the drawer. When you omit it, the drawer uses the first `h1`–`h3` heading or `data-drawer-title` element. It follows that heading while open.
 * @attr {number} intensity - Controls how far the opening animation overshoots before it settles (0–1). When you omit it, the element behaves as at `0.5`. At `0.5` and above, the overshoot stays at full strength. Below `0.5`, the overshoot fades to almost none at `0`. The opening animation always plays. Reduced motion skips the animation.
 * @attrset color-panel
 * @attrset glass-floating
 *
 * @fires {CustomEvent<null>} open - Fires when the drawer opens.
 * @fires {CustomEvent<null>} close - Fires when the drawer closes.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the glass rendering tier, effective quality, or lens scale changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and the lens scale. The `renderingTier` property describes the tiers. The migration guide lists the reasons.
 *
 * @csspart backdrop - The dimming backdrop.
 * @csspart sheet - The floating sheet surface of the drawer.
 * @csspart close - The close button.
 *
 * @cssprop [--droplet-drawer-padding=22px] - Inner padding.
 * @cssprop [--droplet-drawer-radius=24px] - Corner radius.
 */
export class DropletDrawer extends DropletModal {

  static define (options?: DefineOptions): DefineResult {
    return defineDrawer(options);
  }

  sheet!: HTMLElement;

  protected get surface (): HTMLElement {
    return this.sheet;
  }

  protected get titleAttribute (): string {
    return 'data-drawer-title';
  }

  protected build (): void {
    if (!this.hasAttribute('side')) {
      this.setAttribute('side', 'end');
    }

    this.buildShadow(drawerStyles, `
      <div class="backdrop" part="backdrop"></div>

      <div class="sheet" part="sheet" role="dialog" aria-modal="true" tabindex="-1">
        <button class="close" part="close" aria-label="Close">✕</button>
        <slot></slot>
      </div>
    `, true);

    this.sheet = this.shadowRoot!.querySelector('.sheet')!;

    this.shadowRoot!.querySelector('.backdrop')!.addEventListener('click', () => {
      this.open = false;
    });

    this.shadowRoot!.querySelector('.close')!.addEventListener('click', () => {
      this.open = false;
    });
  }

  get resolvedSide (): 'right' | 'left' | 'bottom' {
    const side = this.getAttribute('side') || 'end';
    const rtl  = isRTL(this);

    if (side === 'start') {
      return rtl ? 'right' : 'left';
    }

    if (side === 'end') {
      return rtl ? 'left' : 'right';
    }

    return side === 'left' || side === 'bottom' ? side : 'right';
  }

  frames (): SlideFrames {
    const map: Record<'right' | 'left' | 'bottom', SlideFrames> = {
      right:  { off: 'translateX(115%)',  over: 'translateX(-1%)', rest: 'translateX(0)' },
      left:   { off: 'translateX(-115%)', over: 'translateX(1%)',  rest: 'translateX(0)' },
      bottom: { off: 'translateY(115%)',  over: 'translateY(-1%)', rest: 'translateY(0)' },
    };

    return map[this.resolvedSide] || map.right;
  }

  protected enter (): void {
    const sheet = this.sheet;

    if (prefersReducedMotion(this.ownerDocument) || !sheet.animate) {
      return;
    }

    const m    = this.frames();
    const gain = this.entranceGain;

    sheet.animate(
      [
        { transform: m.off, opacity: 0.5 },
        { transform: m.over.replace(/-?1%/, (over) => `${parseFloat(over) * gain}%`), opacity: 1, offset: 0.78 },
        { transform: m.rest },
      ],
      { duration: 560, easing: 'cubic-bezier(.18,.84,.26,1)' },
    );
  }

  protected exit (done: () => void): void {
    const sheet = this.sheet;

    if (prefersReducedMotion(this.ownerDocument) || !sheet.animate) {
      done();
      return;
    }

    const m = this.frames();

    const animation = sheet.animate(
      [
        { transform: m.rest, opacity: 1 },
        { transform: m.off, opacity: 0.3 },
      ],
      { duration: 300, easing: 'cubic-bezier(.4,0,.7,.25)' },
    );

    animation.onfinish = done;
    animation.oncancel = done;
  }

}

export function defineDrawer (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.drawer, DropletDrawer]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-drawer': DropletDrawer;
  }
}
