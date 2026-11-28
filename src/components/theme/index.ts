import { ensureThemeTokens } from '../../theme/index.js';
import { notifyThemeChange } from '../../theme/index.js';
import { LIGHT_TOKENS }      from '../../theme/index.js';
import { DARK_TOKENS }       from '../../theme/index.js';
import type { ThemeMode }    from '../../theme/index.js';
import { onColorOver }       from '../../theme/pick.js';
import { resolve }           from '../../theme/pick.js';
import { HTMLElementBase }   from '../../element/base.js';
import { defineStrict, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

// Declares the legacy name too, so an outer override under either name stops here
function scoped (name: string, value: string): string {
  return `--droplet-color-${name}: ${value}; --jelly-color-${name}: var(--droplet-color-${name});`;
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

  static get observedAttributes (): string[] {
    return ['mode', 'accent'];
  }

  constructor () {
    super();

    this.schemeQuery    = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    this.onSchemeChange = () => this.sync();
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

    this.sync();
  }

  disconnectedCallback (): void {
    this.schemeQuery?.removeEventListener?.('change', this.onSchemeChange);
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
  sync (): void {
    if (!this.tokenStyle) {
      return;
    }

    const tokens = this.resolvedMode === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
    const decls  = Object.entries(tokens).map(([name, value]) => scoped(name, value));

    const accent = this.getAttribute('accent')?.trim();

    if (accent) {
      // Custom properties accept any text, so validate before publishing
      const named = tokens['background-' + accent];
      const hue   = named || accent;
      const valid = Boolean(named) || CSS.supports('color', hue);

      const fill = valid && !named ? resolve(this, hue) : null;

      if (named || fill) {
        const on = fill
          ? onColorOver(fill, resolve(this, tokens['background-surface']!) ?? [1, 1, 1, 1])
          : tokens['foreground-on-emphasis'];

        decls.push(scoped('background-accent', hue));
        decls.push(scoped('foreground-on-accent', on!));
      }
    }

    this.tokenStyle.textContent = `:host { display: contents; color-scheme: ${this.resolvedMode}; ${decls.join(' ')} }`;

    notifyThemeChange();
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
