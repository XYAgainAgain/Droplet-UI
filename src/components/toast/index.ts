import { toastIn }           from '../../anchor/index.js';
import { toastOut }          from '../../anchor/index.js';

import { dropletIcon }         from '../../icons/index.js';

import { installScopeBridge }               from '../../cascade/index.js';
import { anyTag, defineStrict, LOG_PREFIX, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';
import type { Quality }                     from '../../resolve/index.js';

import { DropletPlainElement } from '../../element/plain.js';
import { PALETTE }           from '../../theme/index.js';

import { canonicalizeQualityAttribute } from '../../element/configure.js';
import { readNamedAxis }                from '../../element/configure.js';
import { readQuality }                  from '../../element/configure.js';
import { replayProperties }             from '../../element/configure.js';
import { writeNamedAxis }               from '../../element/configure.js';
import { writeQuality }                 from '../../element/configure.js';

import toastStyles           from './toast.css?inline';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastOptions {
  tone?: ToastTone;
  duration?: number;
}

const REPLAYED = ['quality', 'palette', 'material'] as const;

// The spoken prefix keeps color from being the only signal (WCAG 1.4.1)
const TONES: Record<ToastTone, { color: string; spoken: string }> = {
  info:    { color: `var(--jelly-color-background-azure, var(--droplet-color-background-azure, ${PALETTE['background-azure']}))`, spoken: 'Info' },
  success: { color: `var(--jelly-color-background-mint, var(--droplet-color-background-mint,  ${PALETTE['background-mint']}))`,  spoken: 'Success' },
  warning: { color: `var(--jelly-color-background-amber, var(--droplet-color-background-amber, ${PALETTE['background-amber']}))`, spoken: 'Warning' },
  danger:  { color: `var(--jelly-color-background-rose, var(--droplet-color-background-rose,  ${PALETTE['background-rose']}))`,  spoken: 'Error' },
};

/**
 * The toast host: stacks and animates transient notifications.
 *
 * @element droplet-toaster
 *
 * @attr {"top"|"bottom"} [position=top] - Sets the edge that toasts stack from on the logical inline-end side. The side mirrors in RTL layouts.
 * @attrset color-panel
 * @attrset glass-toast
 *
 * @fires {CustomEvent<{ tier: RenderingTier | null, quality: Quality, lensScale: number, reason: RenderingReason }>} droplet-renderingchange - Fires when the rendering tier, effective quality, or lens scale of the glass changes. The event bubbles, crosses shadow roots, and listeners cannot cancel it. It fires at most once per frame, after paints finish. The glass guard can lower the quality and lens scale. The `renderingTier` property describes the tiers, and the migration guide lists the reasons.
 *
 * @csspart toast - A single toast pill.
 * @csspart dot - The tone dot inside a toast.
 * @csspart close - The dismiss button inside a toast.
 */
export class DropletToaster extends DropletPlainElement {

  built = false;

  readonly #timers = new Map<Element, () => void>();

  #removals: MutationObserver | null = null;

  #rail: HTMLElement | null = null;

  static get observedAttributes (): string[] {
    return ['quality'];
  }

  static define (options?: DefineOptions): DefineResult {
    return defineToaster(options);
  }

  override connectedCallback (): void {
    replayProperties(this, REPLAYED);

    super.connectedCallback();
    installScopeBridge(this.ownerDocument);
    canonicalizeQualityAttribute(this);

    if (this.built) {
      this.syncGlass();
      return;
    }

    this.built = true;

    this.buildShadow(toastStyles, `

      <div class="rail" aria-live="polite"></div>
    `);

    // A toast the page removes must not leave a live timeout holding it
    this.#removals = new MutationObserver((records) => {
      let removed = false;

      for (const record of records) {
        for (const node of record.removedNodes) {
          this.#cancelTimer(node as Element);
          removed = true;
        }
      }

      if (removed) this.showGlass();
    });

    this.#rail = this.shadowRoot!.querySelector('.rail');
    this.#removals.observe(this.#rail!, { childList: true });
    this.syncGlass();
  }

  attributeChangedCallback (name: string): void {
    if (name === 'quality') {
      canonicalizeQualityAttribute(this);
    }
  }

  disconnectedCallback (): void {
    this.syncGlass();
  }

  // One panel per toast; the rail holds only toasts
  protected override glassPanels (): readonly HTMLElement[] {
    return this.#rail ? [...this.#rail.children] as HTMLElement[] : [];
  }

  protected override glassFloats (): boolean {
    return true;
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

  // A click or the timeout removes the returned toast
  /** Adds a toast and returns its element. A `duration` of `0` keeps the toast open until the user closes it. Also available globally as `dropletToast(message, options)`. */
  push (message: string, { tone = 'info', duration = 3500 }: ToastOptions = {}): HTMLElement {
    const toneInfo = TONES[tone] || TONES.info;
    const doc      = this.ownerDocument;
    const el       = doc.createElement('div');

    el.className = 'toast';
    el.setAttribute('part', 'toast');
    el.setAttribute('role', 'status');

    const dot = doc.createElement('span');

    dot.className        = 'dot';
    dot.setAttribute('part', 'dot');
    dot.style.background = toneInfo.color;
    dot.setAttribute('aria-hidden', 'true');

    const spoken = doc.createElement('span');

    spoken.className   = 'sr-tone';
    spoken.textContent = `${toneInfo.spoken}:`;

    const text = doc.createElement('span');

    text.className   = 'toast-text';
    text.textContent = String(message);

    const close = doc.createElement('button');

    close.className = 'close';
    close.setAttribute('part', 'close');
    close.setAttribute('aria-label', 'Dismiss');
    close.innerHTML = dropletIcon('dismiss', { size: 13 });

    el.append(dot, spoken, text, close);

    this.#rail!.appendChild(el);

    toastIn(el);

    // With no toast nothing is attached, so the first resolves the material once for the rest
    if (this.#rail!.children.length === 1) this.syncGlass();
    else this.showGlass();

    const remove = (): void => {
      this.#cancelTimer(el);
      toastOut(el, () => el.remove());
    };

    if (duration > 0) {
      this.#armTimer(el, duration, remove);
    }

    el.addEventListener('click', remove);
    close.addEventListener('click', (event) => { event.stopPropagation(); remove(); });

    return el;
  }

  // Hover or focus inside banks the remaining time; leaving both spends it
  #armTimer (el: HTMLElement, duration: number, expire: () => void): void {
    let remaining = duration;
    let startedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hovered = false;
    let focused = false;
    let settled = false;

    // Once settled the cancel handle is gone, so a re-armed timeout would leak
    const start = (): void => {
      if (settled || timer !== undefined || hovered || focused) {
        return;
      }

      startedAt = performance.now();
      timer = setTimeout(() => {
        timer   = undefined;
        settled = true;
        expire();
      }, remaining);
    };

    const pause = (): void => {
      if (timer === undefined) {
        return;
      }

      remaining = Math.max(0, remaining - (performance.now() - startedAt));
      clearTimeout(timer);
      timer = undefined;
    };

    const resume = (): void => {
      if (!hovered && !focused && el.isConnected) {
        start();
      }
    };

    this.#timers.set(el, () => {
      settled = true;

      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }

      this.#timers.delete(el);
    });

    el.addEventListener('pointerenter', () => { hovered = true; pause(); });
    el.addEventListener('pointerleave', () => { hovered = false; resume(); });
    el.addEventListener('focusin', () => { focused = true; pause(); });

    el.addEventListener('focusout', (event) => {
      if (el.contains((event as FocusEvent).relatedTarget as Node | null)) {
        return;
      }

      focused = false;
      resume();
    });

    start();
  }

  #cancelTimer (el: Element): void {
    this.#timers.get(el)?.();
  }

}

export function defineToaster (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.toaster, DropletToaster]], options);
}

// Uses the global document's toaster, creating it on first use
export function dropletToast (message: string, options?: ToastOptions): HTMLElement {
  // Importing defines no tag; strict: false tolerates a foreign owner of the tag
  if (typeof customElements !== 'undefined' && !customElements.get(TAGS.toaster)) {
    defineToaster({ strict: false });
  }

  let toaster = document.querySelector(anyTag('toaster')) as DropletToaster | null;

  if (!toaster) {
    toaster = document.createElement(TAGS.toaster) as DropletToaster;
    document.body.appendChild(toaster);
  }

  if (typeof toaster.push !== 'function') throw new Error(`${LOG_PREFIX} ${toaster.localName} is already owned by another constructor`);

  return toaster.push(message, options);
}

if (typeof window !== 'undefined') {
  window.dropletToast = dropletToast;
  window.jellyToast = dropletToast;
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-toaster': DropletToaster;
  }

  interface Window {
    dropletToast: typeof dropletToast;
    jellyToast: typeof dropletToast;
  }
}
