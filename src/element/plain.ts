import { ensureThemeTokens } from '../theme/index.js';
import { hostRelink }        from '../theme/relink.js';
import { motionGain, readKnob } from '../resolve/index.js';
import { isLegacy }          from '../registry/index.js';

import { HTMLElementBase }   from './base.js';
import { replayProperties }  from './configure.js';

/** The base for elements without a soft body: theme tokens in every document it lives in, and one shadow build. */
export abstract class DropletPlainElement extends HTMLElementBase {

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  // Read per call: the relink depends on the document, which adoption changes
  protected shadowStyle (css: string): string {
    return `<style>${hostRelink(this.ownerDocument)}${css}</style>`;
  }

  protected buildShadow (css: string, markup = '', delegatesFocus = false): ShadowRoot {
    const root = this.attachShadow({ mode: 'open', delegatesFocus });

    root.innerHTML = this.shadowStyle(css) + markup;

    return root;
  }

}

/** A plain element whose entrance motion takes the `intensity` knob. */
export abstract class DropletIntensityElement extends DropletPlainElement {

  /* 0–1 like the feel dials; null when unset */
  get intensity (): number | null {
    return readKnob(this.getAttribute('intensity'));
  }

  set intensity (value: number | string | null | undefined) {
    if (value === null || value === undefined) this.removeAttribute('intensity');
    else this.setAttribute('intensity', String(value));
  }

  /* The entrance spring's overshoot; a jelly-* tag ignores intensity */
  protected get entranceGain (): number {
    return motionGain(isLegacy(this) ? null : this.intensity);
  }

  override connectedCallback (): void {
    replayProperties(this, ['intensity']);
    super.connectedCallback();
  }

}
