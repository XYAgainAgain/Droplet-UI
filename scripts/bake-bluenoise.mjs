// Writes docs/water/bluenoise.js: node scripts/bake-bluenoise.mjs
// Void-and-cluster after Ulichney, "The void-and-cluster method for dither array generation" (1993)
import { writeFile } from 'node:fs/promises';

const N = 64, SIZE = N * N, SIGMA = 1.9;
const kernel = new Float64Array(SIZE);
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const dx = Math.min(x, N - x), dy = Math.min(y, N - y);
    kernel[y * N + x] = Math.exp(-(dx * dx + dy * dy) / (2 * SIGMA * SIGMA));
  }
}

const energy = new Float64Array(SIZE);
const on = new Uint8Array(SIZE);
function splat (i, sign) {
  const px = i % N, py = (i / N) | 0;
  for (let y = 0; y < N; y++) {
    const ky = ((y - py + N) % N) * N;
    for (let x = 0; x < N; x++) energy[y * N + x] += sign * kernel[ky + (x - px + N) % N];
  }
}
// The cell holding `want` with the highest or lowest energy
function extreme (want, pick) {
  let best = -1, value = pick === 'max' ? -Infinity : Infinity;
  for (let i = 0; i < SIZE; i++) {
    if (on[i] !== want) continue;
    if (pick === 'max' ? energy[i] > value : energy[i] < value) { value = energy[i]; best = i; }
  }
  return best;
}

let seed = 12345;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
let count = 0;
while (count < SIZE / 10) {
  const i = (random() * SIZE) | 0;
  if (!on[i]) { on[i] = 1; splat(i, 1); count++; }
}
// Spread the seed points until removing the tightest cluster and filling the largest void pick the same cell
for (;;) {
  const cluster = extreme(1, 'max');
  on[cluster] = 0; splat(cluster, -1);
  const gap = extreme(0, 'min');
  on[gap] = 1; splat(gap, 1);
  if (gap === cluster) break;
}

const rank = new Int32Array(SIZE).fill(-1);
const start = on.slice(), startEnergy = energy.slice();
for (let r = count - 1; r >= 0; r--) {
  const cluster = extreme(1, 'max');
  rank[cluster] = r;
  on[cluster] = 0; splat(cluster, -1);
}
on.set(start);
energy.set(startEnergy);
for (let r = count; r < SIZE; r++) {
  const gap = extreme(0, 'min');
  rank[gap] = r;
  on[gap] = 1; splat(gap, 1);
}

const bytes = Uint8Array.from(rank, (r) => Math.floor(r * 256 / SIZE));
const out = new URL('../docs/water/bluenoise.js', import.meta.url);
await writeFile(out, `// ${N}×${N} blue-noise ranks (0–255) from scripts/bake-bluenoise.mjs\nexport const BLUE_SIZE = ${N};\nexport const BLUE_NOISE = Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'), (c) => c.charCodeAt(0));\n`);
console.log('wrote docs/water/bluenoise.js');
