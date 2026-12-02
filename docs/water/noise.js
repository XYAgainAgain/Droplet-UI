import { hash32 } from './math.js';

export const VOLUME_SIZE = 64;
// The shaders' vn() assumes this lattice period
const PERIOD = 16;

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, w) => a + (b - a) * w;

/* Periodic value noise as an R8 volume, so each shader octave is one filtered fetch */
export function bakeVolume (seed = 1) {
  const n = VOLUME_SIZE;
  const lattice = new Float32Array(PERIOD ** 3);
  for (let i = 0; i < lattice.length; i++) lattice[i] = hash32(i + hash32(seed)) / 0xffffffff;

  const at = (x, y, z) => lattice[(x % PERIOD) + PERIOD * ((y % PERIOD) + PERIOD * (z % PERIOD))];
  const out = new Uint8Array(n ** 3);
  const step = PERIOD / n;

  for (let z = 0; z < n; z++) {
    const gz = z * step, z0 = Math.floor(gz), wz = fade(gz - z0);
    for (let y = 0; y < n; y++) {
      const gy = y * step, y0 = Math.floor(gy), wy = fade(gy - y0);
      for (let x = 0; x < n; x++) {
        const gx = x * step, x0 = Math.floor(gx), wx = fade(gx - x0);
        const c00 = lerp(at(x0, y0, z0), at(x0 + 1, y0, z0), wx);
        const c10 = lerp(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), wx);
        const c01 = lerp(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), wx);
        const c11 = lerp(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), wx);
        out[x + n * (y + n * z)] = Math.round(lerp(lerp(c00, c10, wy), lerp(c01, c11, wy), wz) * 255);
      }
    }
  }
  return out;
}
