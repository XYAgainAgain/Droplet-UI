export const TAU = 2 * Math.PI;

export const smooth = (x) => x * x * (3 - 2 * x);
export const sstep = (a, b, x) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));
export const wrap = (x, p) => x - p * Math.floor(x / p);
export const lerp = (a, b, t) => a + (b - a) * t;
export const finite = (v) => typeof v === 'number' && Number.isFinite(v);
export const unit = (v) => Math.min(1, Math.max(0, v));

export const srgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const toLinear = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
export const toSrgb = (c) => c.map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
export const mix3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
export const mul3 = (a, b) => a.map((v, i) => v * b[i]);
export const peakOne = (c) => { const m = Math.max(...c, 1e-6); return c.map((v) => v / m); };
export const round3 = (c) => c.map((v) => Math.round(v * 1000) / 1000);
export const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const aces = (c) => c.map((x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))));

/* lowbias32 from Chris Wellons' hash-prospector (Unlicense); the shaders carry the same hash */
export function hash32 (v) {
  let x = v >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}
