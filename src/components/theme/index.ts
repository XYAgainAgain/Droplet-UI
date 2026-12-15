import { notifyThemeChange } from '../../theme/index.js';
import { LIGHT_TOKENS }      from '../../theme/index.js';
import { DARK_TOKENS }       from '../../theme/index.js';
import type { ThemeMode }    from '../../theme/index.js';
import { onColorOver }       from '../../theme/pick.js';
import { resolve }           from '../../theme/pick.js';
import { surfaceAt }         from '../../theme/pick.js';
import { DropletPlainElement } from '../../element/plain.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

// Declares the legacy name too, so an outer override under either name stops here
function scoped (name: string, value: string): string {
  return `--droplet-color-${name}: ${value}; --jelly-color-${name}: var(--droplet-color-${name});`;
}

const ACCENT = 'var(--droplet-color-background-accent)';

function rule (mode: string, decls: string[]): string {
  return `:host { display: contents; color-scheme: ${mode}; ${decls.join(' ')} }`;
}

// rgba() clamps to sRGB, so a wide-gamut fill keeps its extended channels in color(srgb)
function literal (fill: readonly number[]): string {
  const rgb = fill.slice(0, 3);

  return rgb.some((c) => c < 0 || c > 1)
    ? `color(srgb ${rgb.join(' ')} / ${fill[3]})`
    : `rgba(${rgb.map((c) => Math.round(c * 255)).join(', ')}, ${fill[3]})`;
}

const ancestorWatches = new WeakMap<DropletTheme, MutationObserver>();
const inlineTokens    = new WeakMap<Element, string>();

// What an accent's var() or currentColor can read from a style attribute
function inlineTokensOf (el: Element): string {
  const style = (el as HTMLElement).style;

  if (!style) {
    return '';
  }

  let text = style.color;

  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);

    if (name.startsWith('--')) {
      text += `;${name}:${style.getPropertyValue(name)}`;
    }
  }

  return text;
}

// An accent that reads a token or currentColor follows what a flat-tree ancestor sets inline or through a class
function watchAncestors (theme: DropletTheme): void {
  ancestorWatches.get(theme)?.disconnect();

  const accent = theme.getAttribute('accent');

  if (!theme.isConnected || !accent || !/var\(|currentcolor/i.test(accent)) {
    return;
  }

  let observer = ancestorWatches.get(theme);

  if (!observer) {
    ancestorWatches.set(theme, observer = new MutationObserver((records) => {
      let moved   = false;
      let slotted = false;

      for (const { target, attributeName } of records) {
        if (attributeName === 'style') {
          // An ancestor may restyle every frame, so a write that leaves its tokens alone costs no rescore
          const now = inlineTokensOf(target as Element);

          moved ||= inlineTokens.get(target as Element) !== now;
          inlineTokens.set(target as Element, now);
        } else {
          moved     = true;
          slotted ||= attributeName === 'slot';
        }
      }

      if (slotted) {
        watchAncestors(theme);
      }

      if (moved) {
        theme.frame ||= requestAnimationFrame(() => {
          theme.frame = 0;
          theme.sync(false);
        });
      }
    }));
  }

  for (let node: Node | null = theme; node; ) {
    node = (node as Element).assignedSlot ?? node.parentNode;

    if (node?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
      node = (node as ShadowRoot).host ?? null;
    }

    if (node?.nodeType === Node.ELEMENT_NODE) {
      inlineTokens.set(node as Element, inlineTokensOf(node as Element));
      observer.observe(node, { attributes: true, attributeFilter: ['style', 'class', 'slot'] });
    }
  }
}

/**
 * A theme provider that scopes the design tokens to its subtree.
 *
 * @element droplet-theme
 *
 * @slot - The subtree the theme applies to.
 *
 * @attr {"light"|"dark"|"auto"} [mode=auto] - Color scheme for this subtree. `light` and `dark` force a scheme. `auto` follows the operating system and updates live when it changes.
 * @attr {string} accent - Overrides `--droplet-color-background-accent` to re-tint the accent for this subtree. A palette name, such as `mint`, maps through the active token set. Any valid CSS color applies directly, including alpha-bearing colors. Invalid colors keep the theme accent. An accent reading a token or `currentColor`, such as `var(--brand)`, follows ancestor changes. It tracks inline styles, classes, and slot changes. It does not detect stylesheet edits, `:hover`, or media queries on an ancestor.
 */
export class DropletTheme extends DropletPlainElement {

  static define (options?: DefineOptions): DefineResult {
    return defineTheme(options);
  }

  schemeQuery: MediaQueryList | null;
  onSchemeChange: () => void;
  tokenStyle: HTMLStyleElement | null = null;
  styleObserver: MutationObserver | null = null;

  // Mirrors DropletElement.onThemeChange
  onSurfaceChange = (): void => this.sync(false);
  publishedPaint = '';
  frame = 0;

  // The frame-later rescore heals a stale style read (suspected WebKit flush quirk)
  onHostStyle = (records: MutationRecord[]): void => {
    if (records.some((record) => record.attributeName === 'slot')) {
      watchAncestors(this);
    }

    this.sync(false);

    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.sync(false);
    });
  };

  static get observedAttributes (): string[] {
    return ['mode', 'accent'];
  }

  constructor () {
    super();

    this.schemeQuery    = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    this.onSchemeChange = () => this.sync();

    // Mirrors droplet-scope in relink.ts: the token relink skips this host, since a document rule beats :host tokens
    try {
      this.attachInternals().states.add('droplet-scope');
    } catch {
      // No custom states
    }
  }

  override connectedCallback (): void {
    super.connectedCallback();

    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });

      this.shadowRoot!.innerHTML = `
        <style data-droplet-theme-tokens>:host { display: contents; }</style>

        <slot></slot>
      `;
    }

    this.tokenStyle = this.shadowRoot!.querySelector('[data-droplet-theme-tokens]');

    this.schemeQuery?.addEventListener?.('change', this.onSchemeChange);
    window.addEventListener('droplet-theme-change', this.onSurfaceChange);

    this.styleObserver ??= new MutationObserver(this.onHostStyle);
    this.styleObserver.observe(this, { attributes: true, attributeFilter: ['style', 'class', 'slot'] });
    watchAncestors(this);

    this.sync();
  }

  disconnectedCallback (): void {
    this.schemeQuery?.removeEventListener?.('change', this.onSchemeChange);
    window.removeEventListener('droplet-theme-change', this.onSurfaceChange);
    this.styleObserver?.disconnect();
    ancestorWatches.get(this)?.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  attributeChangedCallback (): void {
    if (this.isConnected) {
      watchAncestors(this);
      this.sync();
    }
  }

  /** The requested mode. Reflects the `mode` attribute. */
  get mode (): ThemeMode {
    const mode = this.getAttribute('mode');

    return mode === 'light' || mode === 'dark' ? mode : 'auto';
  }

  set mode (value: ThemeMode) {
    this.setAttribute('mode', value);
  }

  /** Reflects the `accent` attribute as written, or `null` when the attribute is absent. */
  get accent (): string | null {
    return this.getAttribute('accent');
  }

  set accent (value: string | null) {
    if (value == null) {
      this.removeAttribute('accent');
    } else {
      this.setAttribute('accent', value);
    }
  }

  /** The mode in effect right now, with `auto` resolved against the OS. Read-only. */
  get resolvedMode (): 'light' | 'dark' {
    if (this.mode !== 'auto') {
      return this.mode;
    }

    return this.schemeQuery?.matches ? 'dark' : 'light';
  }

  // A :host rule rather than inline host styles, so a consumer's inline tokens still win
  /** Re-applies the resolved token set. Runs automatically on attribute and OS scheme changes. */
  sync (always = true): void {
    if (!this.tokenStyle) {
      return;
    }

    const tokens = this.resolvedMode === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
    const decls  = Object.entries(tokens).map(([name, value]) => scoped(name, value));
    const base   = rule(this.resolvedMode, decls);
    const before = this.tokenStyle.textContent;

    const accent = this.getAttribute('accent')?.trim();

    if (accent) {
      // Custom properties accept any text, so validate before publishing
      const named = tokens['background-' + accent];
      const hue   = named || accent;
      const valid = Boolean(named) || CSS.supports('color', hue);

      // Read under this mode's tokens and any page override, never the accent tokens this publishes
      if (valid && !named && this.tokenStyle.textContent !== base) {
        this.tokenStyle.textContent = base;
      }

      const fill = valid && !named ? resolve(this, hue) : null;

      if (named || fill) {
        const on = fill ? onColorOver(fill, surfaceAt(this)) : tokens['foreground-on-emphasis'];

        decls.push(scoped('background-accent', hue));
        decls.push(scoped('foreground-on-accent', on!));
      }

      // An accent that reads the tokens it sets resolves differently once published, so publish the scored fill
      if (fill) {
        this.tokenStyle.textContent = rule(this.resolvedMode, decls);

        // A var() fallback can mask a cycle, so check the token consumers read
        const published = resolve(this, ACCENT);

        if (!published || published.some((c, i) => Math.abs(c - fill[i]!) > 1e-3)) {
          decls[decls.length - 2] = scoped('background-accent', literal(fill));
        }
      }
    }

    const text = rule(this.resolvedMode, decls);

    if (this.tokenStyle.textContent !== text) {
      this.tokenStyle.textContent = text;
    }

    // An accent like var(--brand) can change with host styles while the rule text stays put
    const paint   = surfaceAt(this).join() + '|' + resolve(this, ACCENT)?.join();
    const moved   = paint !== this.publishedPaint;

    this.publishedPaint = paint;

    // The theme-change listener re-enters here, so only a real change notifies
    if (always || moved || text !== before) {
      notifyThemeChange();
    }
  }

}

export function defineTheme (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.theme, DropletTheme]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-theme': DropletTheme;
  }
}
