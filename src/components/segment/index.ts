import { DropletPlainElement } from '../../element/plain.js';
import { anyTag, defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

interface SegmentParent extends HTMLElement {
  sync?: () => void;
}

/**
 * Declarative data for one option inside `<droplet-segmented>`. Hidden from layout.
 *
 * @element droplet-segment
 *
 * @slot - The segment's visible label text.
 *
 * @attr {string} value - The value the parent reports and submits when the user selects this segment. Default: the trimmed text.
 * @attr {boolean} selected - Marks the initially selected segment.
 * @attr {boolean} disabled - Makes the segment unselectable.
 */
export class DropletSegment extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineSegment(options);
  }

  static get observedAttributes (): string[] {
    return ['value', 'selected', 'disabled'];
  }

  /** Read-only. The resolved value of this segment. */
  get value (): string {
    return this.hasAttribute('value')
      ? this.getAttribute('value') ?? ''
      : (this.textContent ?? '').trim();
  }

  /** Read-only. The visible label from the text content. */
  get label (): string {
    return (this.textContent ?? '').trim();
  }

  /** Read-only. The disabled state of this segment. */
  get disabled (): boolean {
    return this.hasAttribute('disabled');
  }

  override connectedCallback (): void {
    super.connectedCallback();
    this.style.display = 'none';

    (this.closest(anyTag('segmented')) as SegmentParent | null)?.sync?.();
  }

  attributeChangedCallback (): void {
    (this.closest(anyTag('segmented')) as SegmentParent | null)?.sync?.();
  }

}

export function defineSegment (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.segment, DropletSegment]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-segment': DropletSegment;
  }
}
