// The surface's waves, after the Eel Pond's createWaveSet (XYAgain.dev pond/js shading.js)
import { WAVE_COUNT, SWELL_COUNT, DETAIL_COUNT, SAND_WAVES } from './layout.js';
import { hash32 } from './math.js';

const seeded = (seed) => () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296);

// Lengths in caustic units (theme causticScale × WAVE_SCALE per meter); seed 7189 keeps every heading 5° or more
// apart and no two lengths within 2.5% of a 1:1, 2:1, or 3:1 ratio
const SEA = (() => {
  const next = seeded(7189);
  const range = (a, b) => a + (b - a) * next();
  const main = 15 * Math.PI / 180;
  return Array.from({ length: WAVE_COUNT }, (_, i) => {
    const f = i / (WAVE_COUNT - 1);
    const len = 6 * 0.12 ** f * range(0.88, 1.12);
    const angle = main + (next() - 0.5) * Math.PI * (0.35 + 0.9 * f);
    return { len, angle: angle * 180 / Math.PI, steep: 0.055 * (len / 6) ** 0.3 * range(0.8, 1.2), breathe: range(0.05, 0.15), phase: range(0, 2 * Math.PI) };
  });
})();

/* { kx, ky, amp, rate, curve, breathe, phase } per wave: the sea, swell first, then the window's detail waves */
export const WAVES = [
  ...SEA,
  { len: 0.31, angle: -53, steep: 0.035 },
  { len: 0.23, angle: 17, steep: 0.03 },
  { len: 0.17, angle: 83, steep: 0.028 },
  { len: 0.13, angle: -127, steep: 0.025 },
].map(({ len, angle, steep, breathe = 0, phase = 0 }) => {
  const k = 2 * Math.PI / len, a = angle * Math.PI / 180;
  return { kx: k * Math.cos(a), ky: k * Math.sin(a), amp: steep / k, rate: Math.sqrt(k), curve: steep * k, breathe, phase };
});
if (WAVES.length !== WAVE_COUNT + DETAIL_COUNT || WAVES.slice(0, SWELL_COUNT).some((w) => w.rate > WAVES[SWELL_COUNT].rate)) {
  throw new Error('WAVES must hold WAVE_COUNT + DETAIL_COUNT waves with the SWELL_COUNT swell waves first');
}

/* The sea's RMS focal length in caustic units */
export const FOCAL = 1 / Math.sqrt(WAVES.slice(0, WAVE_COUNT).reduce((sum, w) => sum + w.curve * w.curve, 0) / 2);

// (k̂ × kr, phase, turns) as shader literals: golden-spread headings, kr an octave and a half either side of 1, and
// whole turns per wrap of the t / 255 clock, so no phase jumps
export const SAND = Array.from({ length: SAND_WAVES }, (_, j) => {
  const h = hash32(Math.imul(j, 0x9e3779b9) + 0x51);
  const r = [h & 1023, (h >>> 10) & 1023, (h >>> 20) & 1023].map((v) => v / 1023);
  const a = 2 * Math.PI * ((j * 0.618034 + 0.15 * r[0]) % 1), kr = Math.exp((r[1] - 0.5) * 2.08);
  return [Math.cos(a) * kr, Math.sin(a) * kr, 2 * Math.PI * r[2], Math.round(204 * Math.sqrt(kr))].map((v) => v.toFixed(6));
});
