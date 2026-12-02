import { luminance, rgbOf } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import type { GlassInk } from './record.js';

// The dark ink is onColorFor's oklch(0.2 0 0), in hex so rgbOf can read it
export const INK_COLOR: Readonly<Record<GlassInk, string>> = Object.freeze({ light: '#ffffff', dark: '#161616' });

export const INK_RGB: Readonly<Record<GlassInk, RGB>> = Object.freeze({ light: rgbOf(INK_COLOR.light), dark: rgbOf(INK_COLOR.dark) });

export const INK_LUMINANCE: Readonly<Record<GlassInk, number>> = Object.freeze({ light: luminance(INK_RGB.light), dark: luminance(INK_RGB.dark) });

export const INK_ATTRIBUTE = 'data-droplet-glass';

// VARIANT_CSS sets --jelly-label, which readers take first, so this must too and sit after it
export const INK_CSS = (Object.keys(INK_COLOR) as GlassInk[])
  .map((ink) => `  :host([${INK_ATTRIBUTE}="${ink}"]) { color: ${INK_COLOR[ink]}; --droplet-label: ${INK_COLOR[ink]}; --jelly-label: ${INK_COLOR[ink]}; }`)
  .join('\n');
