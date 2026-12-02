export type RGB = readonly [number, number, number];
export type RGBA = [number, number, number, number];

// Out-of-gamut color(srgb) channels serialize negative or above 1, and Chromium writes tiny ones as 4.00000e-8
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|none/gi;

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

const SYNTAX = /^(?:rgba?\(|color\(srgb\s)/i;

// A computed rgb(), rgba(), color(srgb), or hex color, unclamped, in 0–1
export function parseColor (computed: string): RGBA | null {
  const text = computed.trim();

  if (text.startsWith('#')) {
    if (!HEX.test(text)) return null;

    const digits  = text.length <= 5 ? [...text.slice(1)].map((c) => c + c).join('') : text.slice(1);
    const channel = (i: number): number => parseInt(digits.slice(i, i + 2), 16) / 255;

    return [channel(0), channel(2), channel(4), digits.length === 8 ? channel(6) : 1];
  }

  if (!SYNTAX.test(text)) {
    return null;
  }

  const parts = text.match(NUMBER)?.map((part) => (part.toLowerCase() === 'none' ? 0 : Number(part)));

  if (!parts || parts.length < 3) {
    return null;
  }

  const [r = 0, g = 0, b = 0] = text.startsWith('color(') ? parts : parts.map((part) => part / 255);

  return [r, g, b, parts[3] ?? 1];
}

const unit = (channel: number): number => Math.max(0, Math.min(1, channel));

// Black for an unparsable color
export function rgbOf (color: string): RGB {
  const rgba = parseColor(color);

  return rgba ? [unit(rgba[0]), unit(rgba[1]), unit(rgba[2])] : [0, 0, 0];
}

// Extended sRGB: the curve runs on the magnitude, so a wide-gamut negative channel keeps its sign
export function linear (c: number): number {
  const m = Math.abs(c);

  return Math.sign(c) * (m <= 0.04045 ? m / 12.92 : ((m + 0.055) / 1.055) ** 2.4);
}

// Rec. 709 weights
export function luma (rgb: RGB): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

// WCAG 2 relative luminance
export function luminance (rgb: RGB): number {
  return luma([linear(rgb[0]), linear(rgb[1]), linear(rgb[2])]);
}
