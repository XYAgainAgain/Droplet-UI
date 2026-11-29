import { describe, expect, it, vi } from 'vitest';

import '../testing/define-all.js';
import type { DropletButton } from '../components/button/index.js';
import { mount, raf, roundColor, settle } from '../testing/index.js';
import { prefersReducedMotion } from '../utilities/index.js';

import { DARK_TOKENS, LIGHT_TOKENS, ensureThemeTokens, getThemeMode, notifyThemeChange, onThemeChange, setThemeMode, VARIANT_CSS } from './index.js';
import { readToken } from './token-read.js';

function pageStyle (css: string): () => void {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  return () => style.remove();
}

function tokenColor (el: DropletButton, target: Element, name: string): string {
  return el.resolveColor(readToken(getComputedStyle(target), name));
}

describe('legacy token compatibility', () => {
  it('lets a legacy theme override reach a component, winning over the canonical name', async () => {
    const host = mount('<droplet-button>A</droplet-button>');
    const el = host.firstElementChild as DropletButton;
    await settle(2);

    const legacy = pageStyle(':root { --jelly-color-background-accent: rgb(1, 2, 3) }');
    const canonical = pageStyle(':root { --droplet-color-background-accent: rgb(4, 5, 6) }');

    try {
      expect(tokenColor(el, el, 'fill')).toBe(el.resolveColor('rgb(1, 2, 3)'));
      legacy();
      expect(tokenColor(el, el, 'fill')).toBe(el.resolveColor('rgb(4, 5, 6)'));
    } finally {
      canonical();
      host.remove();
    }
  });

  it('applies a component token set on the host under either name, the legacy one winning a tie', async () => {
    // Stops the height transition, so a size reads at once
    document.documentElement.setAttribute('data-droplet-motion', 'reduce');
    const host = mount('<droplet-button style="--droplet-button-height: 50px">A</droplet-button>');
    const el = host.firstElementChild as DropletButton;

    try {
      await settle(2);
      const inner = el.shadowRoot!.querySelector('button')!;
      expect(inner.getBoundingClientRect().height).toBe(50);

      el.style.setProperty('--jelly-button-height', '40px');
      expect(inner.getBoundingClientRect().height).toBe(40);
    } finally {
      document.documentElement.removeAttribute('data-droplet-motion');
      host.remove();
      await raf();
    }
  });

  it('keeps a component token set on one host from reaching a component nested inside it', async () => {
    const host = mount('<droplet-button style="--jelly-fill: rgb(1, 2, 3)">X <droplet-badge variant="mint">3</droplet-badge></droplet-button>');
    const button = host.firstElementChild as DropletButton;

    try {
      await settle(2);
      const badge = button.querySelector('droplet-badge')!;
      expect(tokenColor(button, button, 'fill')).toBe(button.resolveColor('rgb(1, 2, 3)'));
      expect(tokenColor(button, badge, 'fill')).toBe(button.resolveColor('var(--droplet-color-background-mint)'));
    } finally {
      host.remove();
    }
  });

  it('answers a consumer reading the legacy names, at the root, in dark mode, and inside a scoped theme', async () => {
    const host = mount('<droplet-button>A</droplet-button><span id="outside" style="color: var(--jelly-color-background-surface)"></span><droplet-theme mode="dark"><span id="inside" style="color: var(--jelly-color-background-surface)"></span></droplet-theme>');
    const el = host.firstElementChild as DropletButton;
    const color = (id: string): string => el.resolveColor(getComputedStyle(host.querySelector(`#${id}`)!).color);

    try {
      await settle(1);
      expect(color('outside')).toBe(el.resolveColor('var(--droplet-color-background-surface)'));
      expect(color('inside')).toBe(el.resolveColor(DARK_TOKENS['background-surface']!));
      expect(getComputedStyle(el).getPropertyValue('--jelly-button-height').trim()).toBe('62px');

      setThemeMode('dark');
      expect(color('outside')).toBe(el.resolveColor(DARK_TOKENS['background-surface']!));
    } finally {
      setThemeMode('auto');
      host.remove();
    }
  });

  it('stops an outer legacy theme override at a scoped theme boundary, and accepts a legacy accent', () => {
    const remove = pageStyle(':root { --jelly-color-background-default: rgb(9, 9, 9) }');
    const host = mount('<droplet-button>A</droplet-button><span id="outside"></span><droplet-theme mode="dark"><span id="inside"></span></droplet-theme><droplet-theme accent="var(--jelly-color-background-rose)"><span id="accent"></span></droplet-theme>');
    const el = host.firstElementChild as DropletButton;

    try {
      const read = (id: string, name: string): string => readToken(getComputedStyle(host.querySelector(`#${id}`)!), name);
      expect(read('outside', 'color-background-default')).toBe('rgb(9, 9, 9)');
      expect(roundColor(read('inside', 'color-background-default'))).toBe(roundColor(DARK_TOKENS['background-default']!));
      expect(el.resolveColor(read('accent', 'color-background-accent'))).toBe(el.resolveColor('var(--droplet-color-background-rose)'));
    } finally {
      remove();
      host.remove();
    }
  });

  it('paints the focus ring at --droplet-ring-alpha, clamped, with the legacy name winning and junk keeping the default', async () => {
    const host = mount('<div><droplet-button>A</droplet-button></div>');
    const el = host.querySelector('droplet-button') as DropletButton;
    const alpha = (): number => Number(/([\d.]+)\)$/.exec(el.ringColor())![1]);

    try {
      await settle(2);
      expect(alpha()).toBe(0.5);

      host.firstElementChild!.setAttribute('style', '--droplet-ring-alpha: 0.8');
      expect(alpha()).toBe(0.8);

      for (const [value, expected] of [['65%', 0.65], ['2', 1], ['-1', 0], ['nope', 0.5]] as const) {
        el.style.setProperty('--droplet-ring-alpha', value);
        expect(alpha(), value).toBe(expected);
      }

      el.style.setProperty('--jelly-ring-alpha', '0.3');
      expect(alpha()).toBe(0.3);
    } finally {
      host.remove();
    }
  });

  it('keeps a VARIANT_CSS host from recoloring a slotted component', async () => {
    customElements.define('variant-css-host', class extends HTMLElement {
      constructor () {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML = `<style>${VARIANT_CSS}</style><slot></slot>`;
      }
    });
    const host = mount('<variant-css-host><droplet-button variant="rose">R</droplet-button></variant-css-host>');
    const button = host.querySelector('droplet-button') as DropletButton;

    try {
      await settle(2);
      expect(tokenColor(button, button, 'fill')).toBe(button.resolveColor('var(--droplet-color-background-rose)'));
    } finally {
      host.remove();
    }
  });
});

describe('theme tokens below the root', () => {
  const probe = '<span class="probe" style="color: var(--jelly-color-background-accent); background-color: var(--droplet-color-background-accent)"></span>';

  // The component's fill, then a consumer reading the legacy name, then one reading the canonical name
  function reads (scope: Element): string[] {
    const el = scope.querySelector('droplet-button') as DropletButton;
    const style = getComputedStyle(scope.querySelector('.probe')!);
    return [tokenColor(el, el, 'fill'), el.resolveColor(style.color), el.resolveColor(style.backgroundColor)];
  }

  const rgb = (value: string): string => (document.querySelector('droplet-button') as DropletButton).resolveColor(value);

  it('carries a container override under either name to components and to readers of both names', async () => {
    const remove = pageStyle(`
      .canonical-panel { --droplet-color-background-accent: rgb(1, 2, 3) }
      @layer app { .legacy-panel { --jelly-color-background-accent: rgb(4, 5, 6) } }
    `);
    const host = mount(`<div class="canonical-panel"><section><droplet-button>A</droplet-button>${probe}</section></div><div class="legacy-panel"><droplet-button>B</droplet-button>${probe}</div>`);

    try {
      await settle(2);
      expect(reads(host.firstElementChild!)).toEqual(Array(3).fill(rgb('rgb(1, 2, 3)')));
      expect(reads(host.lastElementChild!)).toEqual(Array(3).fill(rgb('rgb(4, 5, 6)')));
    } finally {
      remove();
      host.remove();
    }
  });

  it('lets the nearer of two depths win, whichever name each uses', async () => {
    const host = mount(`
      <div style="--droplet-color-background-accent: rgb(1, 2, 3)"><div style="--jelly-color-background-accent: rgb(4, 5, 6)"><droplet-button>A</droplet-button>${probe}</div></div>
      <div style="--jelly-color-background-accent: rgb(1, 2, 3)"><div style="--droplet-color-background-accent: rgb(4, 5, 6)"><droplet-button>B</droplet-button>${probe}</div></div>
      <div style="--jelly-color-background-accent: rgb(1, 2, 3)"><droplet-button style="--droplet-color-background-accent: rgb(4, 5, 6)">C</droplet-button>${probe}</div>
    `);

    try {
      await settle(2);
      for (const inner of host.querySelectorAll(':scope > div > div')) {
        expect(reads(inner)).toEqual(Array(3).fill(rgb('rgb(4, 5, 6)')));
      }
      expect(reads(host.lastElementChild!)).toEqual([rgb('rgb(4, 5, 6)'), rgb('rgb(1, 2, 3)'), rgb('rgb(1, 2, 3)')]);
    } finally {
      host.remove();
    }
  });

  it('relinks an inline override on a host inside another shadow root, and ring tokens on a scoped theme', async () => {
    customElements.define('foreign-shell', class extends HTMLElement {
      constructor () {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML = '<div style="--jelly-color-background-accent: rgb(1, 2, 3)"><droplet-button style="--droplet-color-background-accent: rgb(4, 5, 6)">A</droplet-button><droplet-tooltip style="--droplet-color-background-accent: rgb(4, 5, 6)"></droplet-tooltip></div>';
      }
    });
    const host = mount('<foreign-shell></foreign-shell><droplet-theme style="--droplet-ring-width: 7px"><droplet-button>B</droplet-button></droplet-theme>');
    const shadow = host.firstElementChild!.shadowRoot!;
    const button = shadow.querySelector('droplet-button') as DropletButton;

    try {
      await settle(2);
      expect(tokenColor(button, button, 'fill')).toBe(rgb('rgb(4, 5, 6)'));
      expect(button.resolveColor(readToken(getComputedStyle(shadow.querySelector('droplet-tooltip')!), 'color-background-accent'))).toBe(rgb('rgb(4, 5, 6)'));
      expect(getComputedStyle(host.querySelector('droplet-theme droplet-button')!).getPropertyValue('--jelly-ring-width').trim()).toBe('7px');
    } finally {
      host.remove();
    }
  });

  it('overrides a page @property rule for a relinked name, and resolves initial to the registered value', async () => {
    const remove = pageStyle('@property --droplet-color-background-mint { syntax: "*"; inherits: false; }');
    const host = mount(`<div><p><i></i></p></div><div style="--droplet-color-background-accent: initial"><droplet-button>A</droplet-button><span class="probe" style="color: var(--droplet-color-background-accent, rgb(9, 9, 9)); background-color: var(--jelly-color-background-accent, rgb(9, 9, 9))"></span></div>`);

    try {
      await settle(2);
      const mint = '--droplet-color-background-mint';
      expect(getComputedStyle(host.querySelector('i')!).getPropertyValue(mint)).toBe(getComputedStyle(document.documentElement).getPropertyValue(mint));
      expect(reads(host.lastElementChild!)).toEqual(Array(3).fill(rgb(LIGHT_TOKENS['background-accent']!)));
    } finally {
      remove();
      host.remove();
    }
  });

  it('keeps each value when one element sets both names, components taking the legacy one', async () => {
    const host = mount(`<div style="--droplet-color-background-accent: rgb(1, 2, 3); --jelly-color-background-accent: rgb(4, 5, 6)"><droplet-button>A</droplet-button>${probe}</div>`);

    try {
      await settle(2);
      expect(reads(host.firstElementChild!)).toEqual([rgb('rgb(4, 5, 6)'), rgb('rgb(4, 5, 6)'), rgb('rgb(1, 2, 3)')]);
    } finally {
      host.remove();
    }
  });

  it('relinks every registered token, and a junk value inherits the outer one', async () => {
    const host = mount('<div style="--droplet-ring-width: 7px; --jelly-color-background-accent: rgb(1, 2, 3)"><p style="--droplet-color-background-accent: nope"><droplet-button>A</droplet-button></p></div><section><b><i style="box-shadow: var(--jelly-shadow-raised)"></i></b></section><div class="wide" style="--droplet-color-background-surface: linear-gradient(red, blue); --droplet-color-shadow: 10%, 20%, 30%; --droplet-ring-width: thick"><droplet-button>B</droplet-button></div>');
    const el = host.querySelector('droplet-button') as DropletButton;

    try {
      await settle(2);
      expect(getComputedStyle(el).getPropertyValue('--jelly-ring-width').trim()).toBe('7px');
      expect(tokenColor(el, el, 'fill')).toBe(rgb('rgb(1, 2, 3)'));

      // Values the wider syntaxes exist for; narrowing one makes its token fall back to the root value
      const wide = getComputedStyle(host.querySelector('.wide droplet-button')!);
      expect(wide.getPropertyValue('--jelly-color-background-surface')).toMatch(/^linear-gradient/);
      expect(wide.getPropertyValue('--jelly-color-shadow').trim()).toBe('10%, 20%, 30%');
      expect(wide.getPropertyValue('--jelly-ring-width').trim()).toBe('thick');

      // A pair whose registration failed must drop out of the relink, not cycle to nothing below :root
      const root = getComputedStyle(document.documentElement);
      const deep = getComputedStyle(host.querySelector('i')!);
      expect(deep.boxShadow).toMatch(/^rgba\(20, 26, 38, 0\.34\)|^rgba\(0, 0, 0, 0\.34\)/);
      for (const name of [...Object.keys(DARK_TOKENS).map((key) => `color-${key}`), 'ring-gap', 'ring-color']) {
        for (const prefix of ['--droplet-', '--jelly-']) {
          expect(deep.getPropertyValue(prefix + name), prefix + name).toBe(root.getPropertyValue(prefix + name));
        }
      }
    } finally {
      host.remove();
    }
  });
});

describe('the document token sheet', () => {
  it('lives in @layer droplet and switches mode on either attribute', async () => {
    ensureThemeTokens(document);
    const sheet = document.querySelector('style[data-droplet-tokens]')!;
    expect(sheet.textContent).toContain('@layer droplet');

    const root = document.documentElement;
    const background = (): string => readToken(getComputedStyle(root), 'color-background-default');

    for (const attribute of ['data-droplet-mode', 'data-jelly-mode']) {
      root.setAttribute(attribute, 'dark');
      expect(roundColor(background()), attribute).toBe(roundColor(DARK_TOKENS['background-default']!));
      root.removeAttribute(attribute);
      await raf();
    }
  });

  it('keeps both spellings of mode and motion in step, the one written last winning', async () => {
    ensureThemeTokens(document);
    const root = document.documentElement;

    try {
      root.setAttribute('data-droplet-mode', 'light');
      root.setAttribute('data-jelly-mode', 'dark');
      await raf();
      expect(root.getAttribute('data-droplet-mode')).toBe('dark');
      expect(getThemeMode()).toBe('dark');
      expect(roundColor(readToken(getComputedStyle(root), 'color-background-default'))).toBe(roundColor(DARK_TOKENS['background-default']!));

      root.setAttribute('data-jelly-motion', 'reduce');
      await raf();
      expect(root.getAttribute('data-droplet-motion')).toBe('reduce');
      root.setAttribute('data-droplet-motion', 'no-preference');
      await raf();
      expect(root.getAttribute('data-jelly-motion')).toBe('no-preference');
      expect(prefersReducedMotion()).toBe(false);
      expect(getComputedStyle(root).getPropertyValue('--droplet-motion').trim()).toBe('no-preference');
    } finally {
      for (const name of ['data-droplet-mode', 'data-jelly-mode', 'data-droplet-motion', 'data-jelly-motion']) {
        root.removeAttribute(name);
      }
      await raf();
    }
  });

  it('is driven by setThemeMode, and either event name reaches listeners of both exactly once', () => {
    ensureThemeTokens(document);
    const canonical = vi.fn();
    const legacy = vi.fn();
    const subscriber = vi.fn();
    window.addEventListener('droplet-theme-change', canonical);
    window.addEventListener('jelly-theme-change', legacy);
    const off = onThemeChange(subscriber);

    try {
      setThemeMode('dark');
      expect(document.documentElement.getAttribute('data-droplet-mode')).toBe('dark');
      expect(document.documentElement.getAttribute('data-jelly-mode')).toBe('dark');
      expect([canonical.mock.calls.length, legacy.mock.calls.length, subscriber.mock.calls.length]).toEqual([1, 1, 1]);

      window.dispatchEvent(new CustomEvent('jelly-theme-change'));
      notifyThemeChange();
      expect([canonical.mock.calls.length, legacy.mock.calls.length, subscriber.mock.calls.length]).toEqual([3, 3, 3]);
    } finally {
      setThemeMode('auto');
      off();
      window.removeEventListener('droplet-theme-change', canonical);
      window.removeEventListener('jelly-theme-change', legacy);
    }
  });
});

describe('token plumbing', () => {
  it('paints a variant label in its on-color, not the default accent label', async () => {
    const host = mount('<droplet-button variant="white">W</droplet-button>');
    const el = host.firstElementChild as DropletButton;

    try {
      await settle(2);
      const label = el.resolveColor(getComputedStyle(el.shadowRoot!.querySelector('button')!).color);
      expect(label).toBe(el.resolveColor('var(--droplet-color-foreground-on-white)'));
      expect(label).not.toBe(el.resolveColor('var(--droplet-color-foreground-on-accent)'));
    } finally {
      host.remove();
    }
  });

  it('reads a token legacy first, falling back to the canonical name', () => {
    const host = mount('<div style="--jelly-x: legacy; --droplet-x: canonical; --droplet-y: only-canonical"></div>');
    const styles = getComputedStyle(host.firstElementChild!);

    try {
      expect(readToken(styles, 'x')).toBe('legacy');
      expect(readToken(styles, 'y')).toBe('only-canonical');
    } finally {
      host.remove();
    }
  });

  it('names the canvas part under both spellings', async () => {
    const host = mount('<droplet-button>P</droplet-button>');

    try {
      await settle(1);
      const canvas = host.firstElementChild!.shadowRoot!.querySelector('canvas')!;
      expect(canvas.part.contains('droplet')).toBe(true);
      expect(canvas.part.contains('jelly')).toBe(true);
    } finally {
      host.remove();
    }
  });

  it('wakes a canvas on either motion-change event, until it disconnects', async () => {
    const host = mount('<droplet-button>M</droplet-button>');
    const el = host.firstElementChild as DropletButton;
    await settle(4);
    const wake = vi.spyOn(el, 'requestFrame');

    try {
      window.dispatchEvent(new CustomEvent('droplet-motion-change'));
      window.dispatchEvent(new CustomEvent('jelly-motion-change'));
      expect(wake).toHaveBeenCalledTimes(2);

      host.remove();
      window.dispatchEvent(new CustomEvent('droplet-motion-change'));
      expect(wake).toHaveBeenCalledTimes(2);
    } finally {
      wake.mockRestore();
      host.remove();
    }
  });

  it('keeps the library-written resizable tracks immune to a stray legacy value', () => {
    const host = mount('<droplet-resizable direction="both" style="--jelly-resizable-col-a: 5fr; width: 400px; height: 200px"><div>A</div><div>B</div><div>C</div><div>D</div></droplet-resizable>');
    const container = host.firstElementChild!.shadowRoot!.querySelector('.container')!;

    try {
      const tracks = getComputedStyle(container).gridTemplateColumns.split(' ');
      expect(tracks[0]).toBe(tracks.at(-1));
    } finally {
      host.remove();
    }
  });
});
