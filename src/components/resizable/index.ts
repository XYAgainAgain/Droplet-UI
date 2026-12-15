import { emit }              from '../../utilities/index.js';
import { horizontalStep }    from '../../utilities/index.js';
import { isRTL }             from '../../utilities/index.js';

import { DropletPlainElement } from '../../element/plain.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import resizableStyles       from './resizable.css?inline';

type ResizableSizes = number[] | { cols: number[]; rows: number[] };

/**
 * A resizable panel grid with draggable dividers.
 *
 * @element droplet-resizable
 *
 * @slot - The panes to arrange and resize. Each child element becomes one pane.
 *
 * @attr {"horizontal"|"vertical"|"both"} [direction=horizontal] - Split layout. Arranges side-by-side panes by default, stacked panes for `vertical`, or a 2×2 two-axis split for `both`.
 *
 * @fires {CustomEvent<{ sizes: number[] | { cols: number[]; rows: number[] } }>} change - Fires when a resize commits after a drag ends or a keyboard step runs. `detail.sizes` holds the new layout.
 *
 * @csspart container - The flex/grid layout container for the panes.
 */
export class DropletResizable extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineResizable(options);
  }

  built = false;
  grow: number[] = [];
  panes: HTMLElement[] = [];
  colGrow: [number, number] = [1, 1];
  rowGrow: [number, number] = [1, 1];
  endDrag: (() => void) | null = null;
  dragMoved = false;

  container!: HTMLElement;

  static get observedAttributes (): string[] {
    return ['direction'];
  }

  override connectedCallback (): void {
    super.connectedCallback();

    if (this.built) {
      return;
    }

    this.built = true;

    this.buildShadow(resizableStyles, '', true);

    this.render();

    // Never disconnected, so panes added while detached get slots too
    new MutationObserver((records) => {
      if (records.some((record) => [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE))) {
        this.render();
      }
    }).observe(this, { childList: true });
  }

  disconnectedCallback (): void {
    this.endDrag?.();
  }

  attributeChangedCallback (): void {
    if (this.built) {
      this.render();
    }
  }

  get isBothAxes (): boolean {
    return this.getAttribute('direction') === 'both';
  }

  get vertical (): boolean {
    return this.getAttribute('direction') === 'vertical';
  }

  // Fractions summing to 1 per axis; { cols, rows } for direction="both"
  /** Read-only. Returns the current pane fractions, where each axis sums to 1. Returns a flat array for a single axis, or `{ cols, rows }` for the 2×2 layout. */
  get sizes (): ResizableSizes {
    const normalize = (weights: number[]): number[] => {
      const sum = weights.reduce((a, b) => a + b, 0) || 1;

      return weights.map((weight) => weight / sum);
    };

    if (this.isBothAxes) {
      return { cols: normalize(this.colGrow), rows: normalize(this.rowGrow) };
    }

    return normalize(this.grow);
  }

  render (): void {
    const flushDrag = this.endDrag !== null && this.dragMoved;

    this.endDrag?.();

    const focused = this.shadowRoot!.activeElement as HTMLElement | null;
    const focusI  = focused?.dataset.i === undefined ? -1 : Number(focused.dataset.i);
    const focusAt = this.panes[focusI];
    const panels  = [...this.children] as HTMLElement[];
    const weights = new Map(this.panes.map((pane, i) => [pane, this.grow[i] ?? 1]));

    this.panes = panels;
    this.grow  = panels.map((panel) => weights.get(panel) ?? 1);

    panels.forEach((panel, i) => {
      panel.slot            = `p${i}`;
      panel.style.flex      = `${this.grow[i]} 1 0`;
      panel.style.overflow  = 'auto';
      panel.style.minWidth  = '0';
      panel.style.minHeight = '0';
    });

    let inner = '';

    if (this.isBothAxes) {
      for (let i = 0; i < Math.max(4, panels.length); i++) {
        inner += `<slot name="p${i}"></slot>`;
      }

      inner += `
        <span class="divider divider-x" data-axis="x" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize columns"><b></b></span>
        <span class="divider divider-y" data-axis="y" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Resize rows"><b></b></span>`;
    } else {
      panels.forEach((_, i) => {
        inner += `<slot name="p${i}"></slot>`;

        if (i < panels.length - 1) {
          inner += `<span class="divider" data-i="${i}" role="separator" tabindex="0"
                      aria-orientation="${this.vertical ? 'horizontal' : 'vertical'}"
                      aria-label="Resize panels ${i + 1} and ${i + 2}"><b></b></span>`;
        }
      });
    }

    this.shadowRoot!.innerHTML = `
      ${this.shadowStyle(resizableStyles)}

      <div class="container" part="container">${inner}</div>
    `;

    this.container = this.shadowRoot!.querySelector('.container')!;

    this.shadowRoot!.querySelectorAll<HTMLElement>('.divider').forEach((div) => {
      div.addEventListener('pointerdown', (event) => this.onDividerDown(event, div));
      div.addEventListener('keydown', (event) => this.onDividerKey(event, Number(div.dataset.i)));
    });

    this.syncDirection();
    this.syncSeparatorValues();

    // Rebuilding drops the focused divider
    if (focused?.dataset.axis) {
      this.shadowRoot!.querySelector<HTMLElement>(`.divider[data-axis="${focused.dataset.axis}"]`)?.focus();
    } else if (focusI >= 0) {
      const kept = focusAt ? panels.indexOf(focusAt) : -1;

      this.shadowRoot!.querySelector<HTMLElement>(`.divider[data-i="${kept >= 0 && kept < panels.length - 1 ? kept : focusI}"]`)?.focus();
    }

    if (flushDrag) {
      emit(this, 'change', { sizes: this.sizes });
    }
  }

  syncDirection (): void {
    if (this.isBothAxes) {
      this.shadowRoot?.querySelector('.divider-x')?.setAttribute('aria-orientation', 'vertical');
      this.shadowRoot?.querySelector('.divider-y')?.setAttribute('aria-orientation', 'horizontal');
      this.applyBoth();
      return;
    }

    const orientation = this.vertical ? 'horizontal' : 'vertical';

    this.shadowRoot?.querySelectorAll('.divider').forEach((div) => {
      div.setAttribute('aria-orientation', orientation);
    });
  }

  // Window-splitter pattern: aria-valuenow is the first pane's percent of its pair
  syncSeparatorValues (): void {
    const percent = (a: number, b: number): string => String(Math.round((a / (a + b)) * 100));

    for (const div of this.shadowRoot?.querySelectorAll<HTMLElement>('.divider') || []) {
      div.setAttribute('aria-valuemin', '0');
      div.setAttribute('aria-valuemax', '100');

      if (this.isBothAxes) {
        const grow = div.dataset.axis === 'x' ? this.colGrow : this.rowGrow;
        div.setAttribute('aria-valuenow', percent(grow[0], grow[1]));
      } else {
        const i = Number(div.dataset.i);
        const before = this.grow[i];
        const after = this.grow[i + 1];

        if (before !== undefined && after !== undefined) {
          div.setAttribute('aria-valuenow', percent(before, after));
        }
      }
    }
  }

  onDividerDown (event: PointerEvent, div: HTMLElement): void {
    if (this.isBothAxes) {
      this.onDividerDownBoth(event, div);
      return;
    }

    const i = Number(div.dataset.i);

    const rect  = this.container.getBoundingClientRect();
    const total = this.vertical ? rect.height : rect.width;
    const start = this.vertical ? event.clientY : event.clientX;

    // In RTL the first pane sits at the physical right
    const mirror = !this.vertical && isRTL(this) ? -1 : 1;

    const g0  = this.grow[i];
    const g1  = this.grow[i + 1];

    if (this.endDrag || total <= 0 || g0 === undefined || g1 === undefined) {
      return;
    }

    const sum = g0 + g1;

    this.trackDrag(event, div, (ev) => {
      const pos = this.vertical ? ev.clientY : ev.clientX;
      const dPx = (pos - start) * mirror;
      const dG  = (dPx / total) * this.grow.reduce((a, b) => a + b, 0);

      const n0 = Math.max(0.08, g0 + dG);
      const n1 = Math.max(0.08, g1 - dG);

      const s = n0 + n1;

      this.grow[i]     = (n0 / s) * sum;
      this.grow[i + 1] = (n1 / s) * sum;

      this.apply();
    });
  }

  onDividerDownBoth (event: PointerEvent, div: HTMLElement): void {
    const axis = div.dataset.axis;

    if (axis !== 'x' && axis !== 'y') {
      return;
    }

    const rect   = this.container.getBoundingClientRect();
    const total  = axis === 'x' ? rect.width : rect.height;
    const start  = axis === 'x' ? event.clientX : event.clientY;
    const mirror = axis === 'x' && isRTL(this) ? -1 : 1;
    const grow   = axis === 'x' ? this.colGrow : this.rowGrow;

    if (this.endDrag || total <= 0) {
      return;
    }

    const g0  = grow[0];
    const g1  = grow[1];
    const sum = g0 + g1;

    this.trackDrag(event, div, (ev) => {
      const pos = axis === 'x' ? ev.clientX : ev.clientY;
      const dG  = (((pos - start) * mirror) / total) * sum;

      const n0 = Math.max(0.12, g0 + dG);
      const n1 = Math.max(0.12, g1 - dG);

      const s = n0 + n1;

      grow[0] = (n0 / s) * sum;
      grow[1] = (n1 / s) * sum;

      this.applyBoth();
    });
  }

  // One drag at a time: other pointers are ignored until it lifts, cancels, or loses capture
  trackDrag (event: PointerEvent, div: HTMLElement, move: (ev: PointerEvent) => void): void {
    const id = event.pointerId;

    this.dragMoved = false;

    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId === id) {
        this.dragMoved = true;
        move(ev);
      }
    };

    const finish = (ev: PointerEvent): void => {
      if (ev.pointerId !== id) {
        return;
      }

      this.endDrag?.();

      emit(this, 'change', { sizes: this.sizes });
    };

    this.endDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      div.removeEventListener('lostpointercapture', finish);
      div.classList.remove('drag');

      if (div.hasPointerCapture(id)) {
        div.releasePointerCapture(id);
      }

      this.endDrag = null;
    };

    try {
      div.setPointerCapture(id);
    } catch {
      // Pointer already gone
    }

    div.classList.add('drag');

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    div.addEventListener('lostpointercapture', finish);
  }

  // Home/End pass ±1, an overshoot the nudge floor clamps
  onDividerKey (event: KeyboardEvent, i: number): void {
    const step = 0.12;
    const axis = (event.currentTarget as HTMLElement | null)?.dataset.axis;

    if (event.key === 'Home' || event.key === 'End') {
      const toEnd = event.key === 'End';

      if (this.isBothAxes) {
        this.nudgeBoth(axis, toEnd ? 1 : -1);
      } else {
        this.nudge(i, toEnd ? 1 : -1);
      }

      event.preventDefault();
      return;
    }

    if (this.isBothAxes) {
      if (axis === 'x') {
        const d = horizontalStep(event.key, isRTL(this));

        if (d !== 0) {
          this.nudgeBoth('x', d * step);
          event.preventDefault();
        }
      } else if (axis === 'y' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        this.nudgeBoth('y', event.key === 'ArrowDown' ? step : -step);
        event.preventDefault();
      }

      return;
    }

    if (this.vertical) {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        this.nudge(i, event.key === 'ArrowDown' ? step : -step);
        event.preventDefault();
      }
      return;
    }

    const d = horizontalStep(event.key, isRTL(this));

    if (d !== 0) {
      this.nudge(i, d * step);
      event.preventDefault();
    }
  }

  nudge (i: number, d: number): void {
    const before = this.grow[i];
    const after = this.grow[i + 1];

    if (before === undefined || after === undefined) {
      return;
    }

    const sum = before + after;
    const n0  = Math.max(0.08, before + d);
    const n1  = Math.max(0.08, after - d);
    const s   = n0 + n1;

    this.grow[i]     = (n0 / s) * sum;
    this.grow[i + 1] = (n1 / s) * sum;

    this.apply();
    emit(this, 'change', { sizes: this.sizes });
  }

  nudgeBoth (axis: string | undefined, d: number): void {
    const grow = axis === 'x' ? this.colGrow : this.rowGrow;
    const sum  = grow[0] + grow[1];

    grow[0] = Math.max(0.12, grow[0] + d);
    grow[1] = Math.max(0.12, grow[1] - d);

    const s = grow[0] + grow[1];

    grow[0] = (grow[0] / s) * sum;
    grow[1] = (grow[1] / s) * sum;

    this.applyBoth();
    emit(this, 'change', { sizes: this.sizes });
  }

  apply (): void {
    const panels = [...this.children] as HTMLElement[];

    panels.forEach((panel, i) => {
      panel.style.flex = `${this.grow[i]} 1 0`;
    });

    this.syncSeparatorValues();
  }

  applyBoth (): void {
    this.container?.style.setProperty('--droplet-resizable-col-a', `${this.colGrow[0]}fr`);
    this.container?.style.setProperty('--droplet-resizable-col-b', `${this.colGrow[1]}fr`);
    this.container?.style.setProperty('--droplet-resizable-row-a', `${this.rowGrow[0]}fr`);
    this.container?.style.setProperty('--droplet-resizable-row-b', `${this.rowGrow[1]}fr`);

    this.syncSeparatorValues();
  }

  /** Focuses the first divider. */
  override focus (options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>('.divider')?.focus(options);
  }

}

export function defineResizable (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.resizable, DropletResizable]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-resizable': DropletResizable;
  }
}
