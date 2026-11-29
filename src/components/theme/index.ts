import { ensureThemeTokens } from '../../theme/index.js';
import { notifyThemeChange } from '../../theme/index.js';
import { LIGHT_TOKENS }      from '../../theme/index.js';
import { DARK_TOKENS }       from '../../theme/index.js';
import type { ThemeMode }    from '../../theme/index.js';
import { onColorOver }       from '../../theme/pick.js';
import { resolve }           from '../../theme/pick.js';
import { surfaceAt }         from '../../theme/pick.js';
import { HTMLElementBase }   from '../../element/base.js';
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

/**
 * A theme provider that scopes the design tokens to its subtree.
 *
 * @element droplet-theme
 *
 * @slot - The subtree the theme applies to.
 *
 * @attr {"light"|"dark"|"auto"} mode - Force a color scheme, or follow the OS.
 * @attr {string} accent - A named hue or any CSS color to re-tint the accent.
 */
export class DropletTheme extends HTMLElementBase {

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
  onHostStyle = (): void => {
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

  connectedCallback (): void {
    ensureThemeTokens(this.ownerDocument);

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
    this.styleObserver.observe(this, { attributes: true, attributeFilter: ['style', 'class'] });

    this.sync();
  }

  disconnectedCallback (): void {
    this.schemeQuery?.removeEventListener?.('change', this.onSchemeChange);
    window.removeEventListener('droplet-theme-change', this.onSurfaceChange);
    this.styleObserver?.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  attributeChangedCallback (): void {
    if (this.isConnected) {
      this.sync();
    }
  }

  get mode (): ThemeMode {
    const mode = this.getAttribute('mode');

    return mode === 'light' || mode === 'dark' ? mode : 'auto';
  }

  set mode (value: ThemeMode) {
    this.setAttribute('mode', value);
  }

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

  get resolvedMode (): 'light' | 'dark' {
    if (this.mode !== 'auto') {
      return this.mode;
    }

    return this.schemeQuery?.matches ? 'dark' : 'light';
  }

  // A :host rule rather than inline host styles, so a consumer's inline tokens still win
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

    // The theme-change listener re-enters here, so only a real change notifies and the loop settles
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
