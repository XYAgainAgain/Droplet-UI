// The sun and the light it gives, after KELPII's sky.ts lightFor and its Hillaire 2020 transmittance
import { finite, unit, wrap, sstep, srgb, mix3, peakOne, luma } from './math.js';

export const WATER_IOR = 1.333;
export const FULL_AMB = 0.16;
const NIGHT_AMB = 0.05;
// The sun's path leans this far toward the camera's view, and its refracted ray stays inside the window
export const SUN_LEAN = Math.tan(34 * Math.PI / 180);
const MAX_ZENITH = 48 * Math.PI / 180;

// km and per-km, for red, green, and blue
const R_PLANET = 6360, R_TOP = 6460, H_RAY = 8, H_MIE = 1.2, OZONE_ALT = 25, OZONE_HALF = 15;
const RAYLEIGH = [5.802e-3, 13.558e-3, 33.1e-3], MIE_EXT = 4.4e-3, OZONE = [0.65e-3, 1.881e-3, 0.085e-3];
function transmittance (sinEl) {
  const s = Math.max(0, sinEl), oy = R_PLANET + 0.01;
  const len = -oy * s + Math.sqrt(oy * oy * s * s - oy * oy + R_TOP * R_TOP);
  const cos = Math.sqrt(1 - s * s), tau = [0, 0, 0];
  for (let i = 0; i < 24; i++) {
    const t = ((i + 0.5) / 24) * len, x = cos * t, y = oy + s * t;
    const h = Math.sqrt(x * x + y * y) - R_PLANET;
    const ray = Math.exp(-h / H_RAY), mie = Math.exp(-h / H_MIE) * MIE_EXT, oz = Math.max(0, 1 - Math.abs(h - OZONE_ALT) / OZONE_HALF);
    for (let c = 0; c < 3; c++) tau[c] += (RAYLEIGH[c] * ray + mie + OZONE[c] * oz) * (len / 24);
  }
  return tau.map((v) => Math.exp(-v));
}
const ZENITH_LUMA = luma(transmittance(1));
let airAt = { el: NaN, hue: [1, 1, 1], through: 1 };
// At elevation el (degrees): the sun's hue through the air and its luminance relative to overhead; one cached entry
function air (el) {
  if (el !== airAt.el) {
    const t = transmittance(Math.sin(el * Math.PI / 180));
    airAt = { el, hue: peakOne(t), through: luma(t) / ZENITH_LUMA };
  }
  return airAt;
}

// Unpolarized Fresnel transmission into water, 1 at normal incidence
function transmission (deg) {
  const ci = Math.cos(deg * Math.PI / 180), st = Math.sin(deg * Math.PI / 180) / WATER_IOR;
  const ct = Math.sqrt(1 - st * st);
  const rs = ((ci - WATER_IOR * ct) / (ci + WATER_IOR * ct)) ** 2;
  const rp = ((ct - WATER_IOR * ci) / (ct + WATER_IOR * ci)) ** 2;
  return (1 - (rs + rp) / 2) / (1 - ((1 - WATER_IOR) / (1 + WATER_IOR)) ** 2);
}

/* setSun()'s input, cleaned; null when nothing usable was given, so the theme's light applies */
export function normalizeSun (sun) {
  if (!sun || typeof sun !== 'object') return null;
  const out = {};
  if (finite(sun.angle)) out.angle = wrap(sun.angle, 360);
  if (typeof sun.color === 'string' && /^#[0-9a-f]{6}$/i.test(sun.color)) out.color = srgb(sun.color);
  else if (Array.isArray(sun.color) && sun.color.length === 3 && [0, 1, 2].every((i) => finite(sun.color[i]))) {
    out.color = [0, 1, 2].map((i) => unit(sun.color[i]));
  }
  if (finite(sun.intensity)) out.intensity = Math.min(2, Math.max(0, sun.intensity));
  for (const key of ['ambient', 'night', 'murk', 'diffuse']) if (finite(sun[key])) out[key] = unit(sun[key]);
  return Object.keys(out).length ? out : null;
}

// In-water tilt (degrees; positive slants rays down and right), the sine of the sun's elevation, and Fresnel's share
function sunGeometry (th, sun) {
  if (sun?.angle === undefined) return { tilt: th.tilt, up: 1, through: 1 };
  const a = sun.angle > 180 ? sun.angle - 360 : sun.angle;
  const incidence = Math.min(Math.abs(a), 90);
  const refracted = Math.asin(Math.sin(incidence * Math.PI / 180) / WATER_IOR) * 180 / Math.PI;
  const up = Math.cos(Math.abs(a) * Math.PI / 180);
  // Below the horizon the slant eases to vertical by 30° down, so the rays never flip sides at angle 180
  const slant = 1 - sstep(0, 0.5, -up);
  return { tilt: -Math.sign(a) * refracted * slant, up, through: incidence >= 90 ? 0 : transmission(incidence) };
}

/* KELPII's lightFor terms for a theme and a normalized sun; fields the sun leaves out follow its elevation */
export function kelpiiLight (th, sun) {
  const { tilt, up, through } = sunGeometry(th, sun);
  const night = sun?.night ?? 1 - sstep(-0.1, 0.03, up);
  const amb = Math.max(sun?.ambient ?? FULL_AMB * sstep(-0.208, 0.19, up), NIGHT_AMB);
  const tint = sstep(-0.04, 0.3, up);
  const el = Math.asin(Math.min(1, Math.max(-1, up))) * 180 / Math.PI;
  const sky = air(Math.max(el, 0.5)).hue;
  // A given intensity is KELPII's lightI, which falls with the sun by itself; without one, the air and Fresnel dim it
  const direct = sun?.intensity ?? through * (el > 0 ? air(el).through : 0);
  // Low from the angle, or from a given color whose blue has gone (KELPII's noon lightCol keeps about 0.72)
  const warmth = sun?.color ? 1 - sstep(0.2, 0.6, peakOne(sun.color)[2]) : 0;
  const lowSun = Math.max(el <= 0 ? 1 : 1 - sstep(3, 22, el), warmth);
  const base = sun?.angle !== undefined ? sky : [1, 1, 1];
  return {
    tilt, night, amb, direct, lowSun, up,
    ambTint: [0.62 + 0.38 * tint, 0.72 + 0.28 * tint, 1],
    diffuse: sun?.diffuse ?? 0,
    murk: sun?.murk ?? th.murk,
    // Fades in with the beam, since KELPII's lightCol flips between the moon's white and the sun's at the horizon
    lightCol: sun?.color ? mix3(base, peakOne(sun.color), sstep(0, 0.05, direct)) : base,
    glowHue: sun?.color ? mix3(sky, peakOne(sun.color), sstep(0, 0.2, warmth) * sstep(0, 0.05, direct)) : sky,
    // 1 with the sun on the right, −1 on the left, and 0 overhead or straight below, so it never steps
    sunSide: sun?.angle !== undefined ? Math.sin(sun.angle * Math.PI / 180) : -Math.sign(tilt),
  };
}

/* In-water direction toward the sun from the 2D tilt (degrees, positive slants rays down and right) */
export function sunWater (tiltDeg) {
  let hx = -Math.tan(tiltDeg * Math.PI / 180), hy = SUN_LEAN;
  const len = Math.hypot(hx, hy), cap = Math.tan(MAX_ZENITH);
  if (len > cap) { hx *= cap / len; hy *= cap / len; }
  const n = Math.hypot(hx, hy, 1);
  return [hx / n, hy / n, 1 / n];
}

/* The same direction above the surface, by Snell's law run backward */
export function sunAirFrom (w) {
  const sinW = Math.hypot(w[0], w[1]);
  const sinA = Math.min(1, sinW * WATER_IOR);
  const s = sinW > 1e-6 ? sinA / sinW : 0;
  return [w[0] * s, w[1] * s, Math.sqrt(1 - sinA * sinA)];
}
