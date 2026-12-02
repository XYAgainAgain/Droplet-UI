// A damped wave equation on a surface grid, stepped on the main thread at a fixed rate
export const RIPPLE_N = 96;
// m per side, and the grid's starting center on the surface plane (x right, y ahead of the camera)
export const RIPPLE_SIZE = 13.5;
export const RIPPLE_CENTER = [0, 5];
const DX = RIPPLE_SIZE / RIPPLE_N;
const DT = 1 / 60;
// m/s; the step is stable while (SPEED × DT / DX)² stays under 0.5
const SPEED = 1.6;
const COURANT = (SPEED * DT / DX) ** 2;
// Velocity kept per step: an e-fold every 1.1 s
const DAMP = Math.exp(-DT / 1.1);
const SPONGE = 10;
const MAX_STEPS = 4;
// m; stacked pokes saturate here, about two strength-2 pokes' depth
const MAX_HEIGHT = 0.3;
// m; a crest this low bends nothing visible
const QUIET = 2e-4;

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
/* IEEE half bits from a float, rounded to nearest even */
export function toHalf (v) {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
  const e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    const half = mant >>> shift;
    const rest = mant & ((1 << shift) - 1);
    const mid = 1 << (shift - 1);
    return sign | (half + (rest > mid || (rest === mid && (half & 1)) ? 1 : 0));
  }
  const half = (e << 10) | (mant >>> 13);
  const rest = mant & 0x1fff;
  return sign | (half + (rest > 0x1000 || (rest === 0x1000 && (half & 1)) ? 1 : 0));
}

const sponge = new Float32Array(RIPPLE_N);
for (let i = 0; i < RIPPLE_N; i++) {
  const edge = Math.min(i, RIPPLE_N - 1 - i);
  sponge[i] = edge >= SPONGE ? 1 : 0.86 + 0.14 * (edge / SPONGE) ** 2;
}

/* grad holds the slope field as RG half floats; version bumps on each change, events when the curtains must restart */
export function createRipples () {
  const N = RIPPLE_N;
  let u = new Float32Array(N * N), prev = new Float32Array(N * N), next = new Float32Array(N * N);
  const grad = new Uint16Array(N * N * 2);
  const gradF = new Float32Array(N * N * 2);
  // Both round to nearest even; the native one is far faster
  const half = typeof Float16Array === 'function' ? new Float16Array(grad.buffer) : null;
  let carry = 0;
  let stamped = false;
  const self = {
    alive: false,
    version: 0,
    // Bumped when a poke first reaches the uploaded field or the field goes flat
    events: 0,
    stepMs: 0,
    // The first poke on a flat field centers the grid on itself, so a ring anywhere has room to spread
    center: [...RIPPLE_CENTER],
    grad,
    /* x, y in surface m; strength 0–2; false for a non-finite point or no strength */
    stamp (x, y, strength = 1) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !(strength > 0)) return false;
      if (!self.alive) self.center = [x, y];
      const [cx, cy] = self.center;
      // A point past the grid lands at its nearest point inside the sponge border, so every poke shows somewhere
      const inside = (g) => Math.min(N - SPONGE - 1, Math.max(SPONGE + 1, g));
      const gx = inside((x - cx) / DX + N / 2), gy = inside((y - cy) / DX + N / 2);
      const s = Math.min(2, Math.max(0, strength)) * -0.15, r = 0.22 / DX, reach = Math.ceil(r * 3);
      for (let j = Math.max(1, Math.floor(gy - reach)); j <= Math.min(N - 2, Math.ceil(gy + reach)); j++) {
        for (let i = Math.max(1, Math.floor(gx - reach)); i <= Math.min(N - 2, Math.ceil(gx + reach)); i++) {
          const d2 = ((i - gx) ** 2 + (j - gy) ** 2) / (r * r);
          // Zero net volume, so the field settles back to flat
          const v = s * Math.exp(-d2) * (1 - d2);
          const k = j * N + i;
          u[k] = Math.min(MAX_HEIGHT, Math.max(-MAX_HEIGHT, u[k] + v));
          prev[k] = Math.min(MAX_HEIGHT, Math.max(-MAX_HEIGHT, prev[k] + v));
        }
      }
      self.alive = true;
      stamped = true;
      return true;
    },
    step (dt) {
      if (!self.alive) return;
      const t0 = performance.now();
      carry = Math.min(carry + dt, DT * MAX_STEPS);
      if (carry < DT) return;
      const inv = 1 / (2 * DX);
      let peak = 0;
      while (carry >= DT) {
        carry -= DT;
        // The last substep takes the gradient of the state it steps from, one substep behind
        const last = carry < DT;
        for (let j = 1; j < N - 1; j++) {
          const sj = sponge[j];
          for (let i = 1; i < N - 1; i++) {
            const k = j * N + i, c = u[k], l = u[k - 1], r = u[k + 1], d = u[k - N], t = u[k + N];
            next[k] = (c + (c - prev[k]) * DAMP + COURANT * (l + r + d + t - 4 * c)) * sj * sponge[i];
            if (last) {
              gradF[k * 2] = (r - l) * inv;
              gradF[k * 2 + 1] = (t - d) * inv;
              peak = Math.max(peak, Math.abs(c));
            }
          }
        }
        [prev, u, next] = [u, next, prev];
      }
      if (peak < QUIET) {
        self.clear();
      } else {
        if (half) half.set(gradF);
        else for (let k = 0; k < gradF.length; k++) grad[k] = toHalf(gradF[k]);
        self.version++;
        if (stamped) self.events++;
        stamped = false;
      }
      self.stepMs = performance.now() - t0;
    },
    clear () {
      if (!self.alive) return;
      u.fill(0);
      prev.fill(0);
      grad.fill(0);
      gradF.fill(0);
      carry = 0;
      stamped = false;
      self.alive = false;
      self.version++;
      self.events++;
    },
  };
  return self;
}
