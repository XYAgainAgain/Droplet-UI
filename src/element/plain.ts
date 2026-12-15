import { ensureThemeTokens } from '../theme/index.js';
import { hostRelink }        from '../theme/relink.js';
import { motionGain, readKnob } from '../resolve/index.js';
import { isLegacy }          from '../registry/index.js';
import { materialRecord }    from '../material/index.js';
import { applyGlassKnobs, readGlassKnobs } from '../material/glass/knobs.js';
import { HALO_CSS } from '../material/glass/ink.js';
import { enrollGlass, GlassSurface, unenrollGlass } from '../material/glass/surface.js';
import { markFloating } from '../material/glass/top-layer.js';

import { HTMLElementBase }   from './base.js';
import { readNamedAxis, replayProperties } from './configure.js';
import type { RenderingTier } from './glass.js';

// Mirrors the ink reset in base.css
// The halo ink too: a plain host's ink lives on its panel, so its trigger outside the panel takes no outer host's halo
const INK_SCOPE = ':host{--droplet-glass-ink:initial;--droplet-glass-highlight:initial;--droplet-halo-ink:initial}';

/** The base for elements without a soft body: theme tokens in every document it lives in, and one shadow build. */
export abstract class DropletPlainElement extends HTMLElementBase {

  // The controller that renders glassTargets(); null while the material is not glass
  glassSurface: GlassSurface | null = null;

  /** Read-only. Reports the glass rendering tier. At `lens`, the shader of the canvas you supply to `registerBackdrop()` draws the glass and bends that canvas. At `refract`, Chromium bends the page behind the glass. At `mirror`, Firefox bends the marked elements behind the glass. At `blur`, the glass blurs the page without bending it. `tinted`, `frosted`, and `seaglass` also blur at `lens`, `refract`, and `mirror`. At `tint`, the glass paints its fill, rim, and glare without blur or refraction. At `opaque`, forced colors or reduced transparency hides the page behind the glass. The tier is `null` for a material other than glass or a `jelly-*` tag. The element fires `droplet-renderingchange` when the tier, effective quality, or lens scale changes. The glass guard can lower the effective quality and the lens scale. The event fires at most once per frame, after painting. It bubbles and crosses shadow roots. You cannot cancel it. Its `detail` contains `tier`, `quality`, `lensScale`, and `reason`. The migration guide lists the reasons. */
  get renderingTier (): RenderingTier | null {
    return this.glassSurface?.tier ?? null;
  }

  /* The panels that take glass; a jelly-* tag offers none */
  glassTargets (): readonly HTMLElement[] {
    return isLegacy(this) ? [] : this.glassPanels();
  }

  protected glassPanels (): readonly HTMLElement[] {
    return [];
  }

  // Whether a panel is open, so its outline is published
  protected glassShown (_panel: HTMLElement): boolean {
    return true;
  }

  // A panel over the page can't learn what is under it from the page's background colors
  protected glassFloats (): boolean {
    return false;
  }

  protected glassScrim (): HTMLElement | null {
    return null;
  }

  protected glassMaterial (): string | null {
    return readNamedAxis(this, 'material');
  }

  /* Attaches glass while the material resolves to a glass preset and shows the open panels */
  syncGlass (): void {
    if (!this.isConnected) {
      // Portaling disconnects and reconnects synchronously, and the surface rides through it
      queueMicrotask(() => {
        if (!this.isConnected) this.dropGlass();
      });
      return;
    }

    const panels = this.glassTargets();
    const record = panels.length > 0 ? materialRecord(this.glassMaterial() ?? 'matte', this.ownerDocument) : null;

    if (panels.length > 0) enrollGlass(this);
    else unenrollGlass(this);

    this.markFloating();

    if (this.glassSurface && (!record?.glass || this.glassSurface.doc !== this.ownerDocument)) {
      this.glassSurface.detach();
      this.glassSurface = null;
    }

    if (!record?.glass) return;

    const glass = applyGlassKnobs(record.glass, readGlassKnobs((name) => this.getAttribute(name)));

    if (this.glassSurface) this.glassSurface.update(glass, record.defaultLight);
    else this.glassSurface = new GlassSurface(this, glass, record.defaultLight, this.glassFloats(), this.glassScrim());

    this.showGlass();
  }

  /* Publishes the open panels and withdraws the closed; a component calls it at each open and close */
  showGlass (): void {
    this.markFloating();
    if (!this.glassSurface || !this.isConnected) return;

    // A portal move changes the host's root, and with it how the observer reaches the host
    enrollGlass(this);
    this.glassSurface.show(this.glassTargets().filter((panel) => this.glassShown(panel)));
  }

  // Glass or not, a floating panel lifts the glass bodies inside it off the page's lenses
  private markFloating (): void {
    if (this.glassFloats()) for (const panel of this.glassPanels()) markFloating(panel);
  }

  /* The registry wakes an owner through this when coverage or a backdrop's report changes */
  requestFrame (): void {
    this.glassSurface?.wake();
  }

  /* The registry calls this when a lens lets go, so the fill returns in the same frame */
  repaint (): void {
    this.glassSurface?.prefer();
  }

  private dropGlass (): void {
    this.glassSurface?.detach();
    this.glassSurface = null;
    unenrollGlass(this);
  }

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  // Read per call: the relink depends on the document, which adoption changes
  protected shadowStyle (css: string): string {
    return `<style>${hostRelink(this.ownerDocument)}${INK_SCOPE}${css}${HALO_CSS}</style>`;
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
