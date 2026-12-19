import { isDarkMode } from '../../theme/runtime.js';
import { luminance, rgbOf } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import type { GlassInk } from './record.js';

// The dark ink is onColorFor's oklch(0.2 0 0), in hex so rgbOf can read it
export const INK_COLOR: Readonly<Record<GlassInk, string>> = Object.freeze({ light: '#ffffff', dark: '#161616' });

export const INK_RGB: Readonly<Record<GlassInk, RGB>> = Object.freeze({ light: rgbOf(INK_COLOR.light), dark: rgbOf(INK_COLOR.dark) });

export const INK_LUMINANCE: Readonly<Record<GlassInk, number>> = Object.freeze({ light: luminance(INK_RGB.light), dark: luminance(INK_RGB.dark) });

export const INK_ATTRIBUTE = 'data-droplet-glass';

/** The ink of all glass text in a document: light in the dark theme and dark in the light theme, whatever the preset prefers. */
export const themeInk = (doc: Document): GlassInk => (isDarkMode(doc) ? 'light' : 'dark');

export const HALO_COLOR: Readonly<Record<GlassInk, string>> = Object.freeze({ light: INK_COLOR.dark, dark: INK_COLOR.light });

export const HALO_PROPERTY = '--droplet-halo-color';

// Written beside every ink; only a halo host turns it into HALO_PROPERTY, so glass in another mode halos nothing inside it
export const HALO_INK_PROPERTY = '--droplet-halo-ink';

/** `<ink> <sets>` on an element whose text needs a glow to reach its contrast, and `none` where it cancels one it would inherit. */
export const TEXT_SHADE_ATTRIBUTE = 'data-droplet-shade';

export type ContrastMode = 'protect' | 'halo' | 'none';

export function contrastMode (host: Element): ContrastMode {
  const value = host.getAttribute('contrast');

  return value === 'none' || value === 'halo' ? value : 'protect';
}

/* True when the glass itself holds the label's contrast: the fill, flatten, light cap, guard, and clamp */
export function protects (host: Element): boolean {
  return contrastMode(host) === 'protect';
}

// VARIANT_CSS sets --jelly-label, which readers take first, so this must too and sit after it
export const INK_CSS = (Object.keys(INK_COLOR) as GlassInk[])
  .map((ink) => `  :host([${INK_ATTRIBUTE}="${ink}"]) { color: ${INK_COLOR[ink]}; --droplet-label: ${INK_COLOR[ink]}; --jelly-label: ${INK_COLOR[ink]}; ${HALO_INK_PROPERTY}: ${HALO_COLOR[ink]}; }`)
  .join('\n');

// WCAG 1.4.3 counts a border that fills the counters as background; at this reach it fills a, e, and o at 11–32 px in three engines
const HALO_REACH = 'max(0.17em, 2.5px)';
// Shadows on rings at fractions of `outer`, `n` to a ring
const ring = (rings: ReadonlyArray<readonly [number, number]>, outer = HALO_REACH, blur = '0', color = `var(${HALO_PROPERTY})`): string => rings.flatMap(([reach, n]) => Array.from({ length: n }, (_, i) => {
  const at = (trig: number): string => `calc(${outer} * ${(reach * trig).toFixed(3)})`;

  return `${at(Math.cos(i * 2 * Math.PI / n))} ${at(Math.sin(i * 2 * Math.PI / n))} ${blur} ${color}`;
})).join(', ');

const HALO_RING = ring([[1, 16], [0.66, 12], [0.33, 8]]);

/** The 0–1 scale of the glow's offsets and blur, inline on a glowing element; small text takes less, so the glow never merges into a plate. */
export const GLOW_SPREAD = '--droplet-shade-spread';

const GLOW_PX = (px: number): string => `calc(${px}px * var(${GLOW_SPREAD}, 1))`;

/** One set of the text glow in `color` at full spread: eight copies 2 px out, which reach the 2 px around each glyph that contrast counts, and a centered one; blurs wide enough that WebKit, whose blur falls off sooner, draws no edge either. */
export const glowSet = (color: string): string => `${ring([[1, 8]], GLOW_PX(2), GLOW_PX(3), color)}, 0 0 ${GLOW_PX(5)} ${color}`;

const HALO_HOST = `:host([contrast="halo"][${INK_ATTRIBUTE}])`;

// Percent ink, the rest halo color: muted yet past 4.5:1 against the halo under either ink
const HALO_MUTED = 70;

// Chained, the px steps sum to every shift from -3 to 3, so no gap opens behind a thin stroke; whole px, since Firefox snaps a fraction
const HALO_ICON = ([[1, 0], [2, 0], [-3, 0], [0, 1], [0, 2], [0, -3]] as const)
  .map(([x, y]) => `drop-shadow(${x}px ${y}px 0 var(${HALO_PROPERTY}))`).join(' ');

// Crisp shadows, not -webkit-text-stroke: a stroke wider than a tittle leaves a hole at it in Chromium, Firefox, and WebKit
export const HALO_CSS = `
  ${HALO_HOST} { --droplet-halo-nest: ; }
  ${HALO_HOST}, ${HALO_HOST} * { ${HALO_PROPERTY}: var(${HALO_INK_PROPERTY}); }
  ${HALO_HOST}, ${HALO_HOST} *, ${HALO_HOST} ::slotted(*) {
    text-shadow: ${HALO_RING}, 0 0 0.3em var(${HALO_PROPERTY});
  }
  ${HALO_HOST} svg:not(.droplet-overhang), ${HALO_HOST} ::slotted(svg) { filter: ${HALO_ICON}; }
  ${HALO_HOST} ::placeholder, ${HALO_HOST} .placeholder { color: color-mix(in oklab, currentColor ${HALO_MUTED}%, var(${HALO_PROPERTY})); }
`;

// A host with a fill under its text drops an inherited halo; outside a halo the toggle is unset, so the value falls back to inherit
export const HALO_NEST_CSS = `
  :host(:not([contrast="halo"][${INK_ATTRIBUTE}]):not([${TEXT_SHADE_ATTRIBUTE}])) > * { text-shadow: var(--droplet-halo-nest) none; }
  :host(:not([contrast="halo"][${INK_ATTRIBUTE}]):not([${TEXT_SHADE_ATTRIBUTE}])) ::slotted(*) { --droplet-halo-nest: initial; }
  :host([${TEXT_SHADE_ATTRIBUTE}]) :is(button, input, select, textarea) { text-shadow: inherit; }
`;
