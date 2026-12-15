import { DropletElement }  from '../../element/index.js';
import type { Shape }    from '../../element/index.js';

import { emit }          from '../../utilities/index.js';
import { triggerHaptic } from '../../utilities/index.js';

import { variantColors } from '../../theme/index.js';
import { PALETTE }       from '../../theme/index.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import { readToken } from '../../theme/token-read.js';

import chipStyles        from './chip.css?inline';

/**
 * A small soft-body capsule or tag, optionally selectable or removable.
 *
 * @element droplet-chip
 *
 * @slot - The chip label.
 *
 * @attr {boolean} selectable - Makes the chip a toggle button with `aria-pressed`.
 * @attr {boolean} selected - Sets the selected toggle state. Applies to `selectable` chips only.
 * @attr {boolean} removable - Shows the ✕ remove button that removes the chip.
 * @attr {boolean} disabled - Disables all interaction.
 * @attr {"pill"|"square"} [shape=pill] - Sets the membrane silhouette. `square` uses a smaller rounded-rectangle radius that matches `droplet-button` and `droplet-badge`. Any other value or no value keeps the full pill. The element observes changes live.
 * @attr {"small"|"medium"|"large"} [size=medium] - Sets the capsule size: 30 px, 36 px, or 42 px tall.
 * @attr {"white"|"rose"|"amber"|"azure"|"mint"|"platinum"|"graphite"} variant - Sets the selected fill hue. Uses the theme accent color when unset.
 * @attrset color
 * @attrset intent
 * @attrset physics
 * @attrset idle
 *
 * @fires {CustomEvent<null>} change - Fires when a `selectable` chip toggles its selection.
 * @fires {CustomEvent<null>} remove - Fires before a `removable` chip exits. You can cancel it. Calling `preventDefault()` keeps the chip in the DOM. Otherwise the chip animates out, unless reduced motion is on.
 * @fires {CustomEvent<{ tier: RenderingTier | null; quality: Quality; lensScale: number; reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. It bubbles and crosses shadow roots. You cannot cancel it. It fires at most once per frame, after painting. The glass guard can lower the effective quality and lens scale. The `renderingTier` property describes the tiers and values. The migration guide lists the reasons.
 *
 * @csspart chip - The capsule layout.
 * @csspart main - The label or toggle button.
 * @csspart remove - The ✕ remove button.
 * @csspart droplet - The canvas from the `DropletElement` base.
 */
export class DropletChip extends DropletElement {

  static define (options?: DefineOptions): DefineResult {
    return defineChip(options);
  }

  static override usesResolver = true;

  // A resting body never repaints, so a token change needs a frame
  onThemeFlip = (): void => {
    this.requestFrame();
  };

  main!: HTMLElement;
  removeButton: HTMLElement | null = null;
  selectTarget: number | null = null;

  static get observedAttributes (): string[] {
    return ['selected', 'disabled', 'selectable', 'removable', 'variant', 'shape', ...DropletElement.AXIS_ATTRIBUTES];
  }

  override connectedCallback (): void {
    super.connectedCallback();
    window.addEventListener('droplet-theme-change', this.onThemeFlip);
  }

  override disconnectedCallback (): void {
    super.disconnectedCallback();
    window.removeEventListener('droplet-theme-change', this.onThemeFlip);
  }

  override styles (): string {
    return chipStyles + variantColors({ color: '--droplet-on', on: '--droplet-label-on' });
  }

  override content (): string {
    const selectable = this.hasAttribute('selectable');
    const removable  = this.hasAttribute('removable');
    const disabled   = this.hasAttribute('disabled') ? ' disabled' : '';

    const main = selectable
      ? `<button class="main" part="main" aria-pressed="${this.hasAttribute('selected')}"${disabled}><slot></slot></button>`
      : `<span class="main" part="main"><slot></slot></span>`;

    const remove = removable
      ? `<button class="remove" part="remove" aria-label="Remove"${disabled}>
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">
             <path d="M6 6l12 12M18 6L6 18" />
           </svg>
         </button>`
      : '';

    return `<div class="chip" part="chip">${main}${remove}</div>`;
  }

  override shape (width: number, height: number): Shape {
    const w      = width - 6;
    const h      = height - 6;
    const square = this.getAttribute('shape') === 'square';

    // Mirrors shape() in badge/index.ts
    const declared = parseFloat(readToken(getComputedStyle(this), 'chip-radius'));
    const radius   = Number.isFinite(declared) && declared < 900 ? Math.min(declared, h / 2) : (square ? h * 0.32 : h / 2);

    return { width: w, height: h, radius };
  }

  // Unselected, the ring skips the base's half alpha, which falls under 3:1 (WCAG 2.2 SC 1.4.11)
  override ringColor (): string {
    if (this.hasAttribute('selected')) {
      return super.ringColor();
    }

    const ring = this.rgbaTuple(`var(--jelly-ring, var(--droplet-ring, var(--jelly-color-border-focus, var(--droplet-color-border-focus, ${PALETTE['border-focus']}))))`);

    return this.colorString(ring, { forceAlpha: true });
  }

  override get accentFill (): boolean {
    return this.hasAttribute('selected');
  }

  override fill (): string {
    return this.mixFill(this.hasAttribute('selected') ? 1 : 0);
  }

  // Not cached: runtime token overrides recolor the chip
  mixFill (t: number): string {
    return this.mixColor('var(--jelly-fill, var(--droplet-fill))', 'var(--jelly-on, var(--droplet-on))', t);
  }

  override frame (dt: number): boolean {
    const body = this.body;

    if (!body) {
      return false;
    }

    const target = this.hasAttribute('selected') ? 1 : 0;

    if (this.selectTarget == null) {
      this.selectTarget = target;
    }

    // On glass the accent tint flips at once, so the fill does too and the label's ink reads the final tone
    if (this.glassHost !== null) this.selectTarget = target;

    this.selectTarget += (target - this.selectTarget) * Math.min(1, dt * 11);

    if (Math.abs(target - this.selectTarget) < 0.004) {
      this.selectTarget = target;
    }

    body.update(dt);
    this.clearCanvas();
    this.paintBody(body, { fill: this.mixFill(this.selectTarget), ring: this.focusRing(), accent: this.accentFill });

    return Math.abs(target - this.selectTarget) > 0.001 || !body.isResting();
  }

  override onBuilt (): void {
    this.main         = this.shadowRoot!.querySelector('.main')!;
    this.removeButton = this.shadowRoot!.querySelector('.remove');

    // Seeded so the first toggle eases even if no frame has run
    this.selectTarget = this.hasAttribute('selected') ? 1 : 0;

    const interactive = this.hasAttribute('selectable') || this.hasAttribute('removable');

    if (interactive) {
      const focusTarget = this.hasAttribute('selectable') ? this.main : this.removeButton;
      this.useHostFocusTarget(focusTarget);
    }

    // Not wirePress: pointer capture on the chip swallows the ✕ button's click
    const chip = this.shadowRoot!.querySelector('.chip') as HTMLElement;

    chip.addEventListener('pointerdown', (event) => {
      if (this.hasAttribute('disabled')) {
        return;
      }
      this.pressAt(event.clientX, event.clientY, interactive ? 1 : 0.7);
    });

    // A cancel or a leave mid-press drops the dent at once
    const release = (event: Event): void => this.releaseBody(event.type === 'pointerup' || !this.body?.state.pointerActive);

    chip.addEventListener('pointerup', release);
    chip.addEventListener('pointercancel', release);
    chip.addEventListener('pointerleave', release);

    if (this.hasAttribute('selectable')) {
      this.trackFocus(this.main);

      this.main.addEventListener('click', () => this.toggleSelected());
      // The native button times Enter and Space; only a held Enter's repeats are dropped
      this.main.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.repeat) {
          event.preventDefault();
        }
      });
    }

    if (this.removeButton) {
      this.removeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        this.removeChip();
      });
    }
  }

  toggleSelected (): void {
    const next = !this.hasAttribute('selected');

    this.toggleAttribute('selected', next);
    this.main.setAttribute('aria-pressed', String(next));

    this.centerPop(next ? 1.05 : -0.85);
    triggerHaptic();

    emit(this, 'change');
  }

  removeChip (): void {
    if (emit(this, 'remove', null, { cancelable: true }) === false) {
      return;
    }

    this.centerPop(-1.1);
    triggerHaptic();

    if (this.reducedMotion) {
      this.remove();
      return;
    }

    // The negative margin swallows one flex gap so neighbors land in place
    const gap = parseFloat(getComputedStyle(this.parentElement || this).columnGap) || 0;
    const w   = this.getBoundingClientRect().width;

    this.style.width = `${w}px`;
    void this.offsetWidth; // reflow so the width transition has a start value

    this.classList.add('removing');
    this.style.width = '0px';

    if (gap) {
      this.style.marginInlineEnd = `-${gap}px`;
    }

    let done = false;

    const finish = (): void => {
      if (done) {
        return;
      }
      done = true;
      this.remove();
    };

    this.addEventListener('transitionend', (event) => {
      if (event.propertyName === 'width') {
        finish();
      }
    });

    setTimeout(finish, 480);
  }

  attributeChangedCallback (name: string): void {
    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (!this.built) {
      return;
    }

    switch (name) {
      case 'selectable':
      case 'removable':
        this.rebuildContent();
        break;

      case 'variant':
        this.requestFrame();
        break;

      case 'selected':
        if (this.main?.tagName === 'BUTTON') {
          this.main.setAttribute('aria-pressed', String(this.hasAttribute('selected')));
        }
        this.requestFrame();
        break;

      case 'disabled':
        if (this.hasAttribute('disabled') && this.body?.state.pointerActive) {
          this.releaseBody(false);
        }
        if (this.main?.tagName === 'BUTTON') {
          (this.main as HTMLButtonElement).disabled = this.hasAttribute('disabled');
        }
        if (this.removeButton) {
          (this.removeButton as HTMLButtonElement).disabled = this.hasAttribute('disabled');
        }
        this.syncHostFocusTarget();
        break;

      case 'shape':
        this.reshapeMembrane();
        break;
    }
  }

  // The canvas and body are siblings of the content and survive this
  rebuildContent (): void {
    const content = this.shadowRoot!.querySelector('.droplet-content');

    if (!content) {
      return;
    }

    content.innerHTML = this.content();
    this.onBuilt();
    this.requestFrame();
  }

  /** Gets or sets the selected toggle state. */
  get selected (): boolean {
    return this.hasAttribute('selected');
  }

  set selected (value: boolean) {
    this.toggleAttribute('selected', !!value);
  }

  /** Focuses the main button, or the remove button when the chip is not selectable. */
  override focus (options?: FocusOptions): void {
    (this.hasAttribute('selectable') ? this.main : this.removeButton)?.focus(options);
  }

}

export function defineChip (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.chip, DropletChip]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-chip': DropletChip;
  }
}
