// getLight() packs the same numbers a frame does, so frozen water reports frozen light
import { UNIFORM_VEC4S, WAVE_BASE, WAVE_COUNT, DETAIL_COUNT, CLOCK_BASE, MOTE_BASE, SCENE_BASE, BLEND_AT, SUN_AIR_AT } from './layout.js';
import { TAU, smooth, sstep, wrap, lerp, srgb, toLinear, toSrgb, mix3, mul3, peakOne, round3, aces } from './math.js';
import { THEMES, themeOf, qualityOf } from './themes.js';
import { WAVES, FOCAL } from './spectrum.js';
import { FULL_AMB, SUN_LEAN, kelpiiLight, sunWater, sunAirFrom } from './sun.js';
import { cameraAt, SCROLL_METERS, TAN_HALF_Y } from './camera.js';
import { RIPPLE_N, RIPPLE_SIZE, RIPPLE_CENTER } from './ripple.js';

export const START_TIME = 40;
export const DEFAULT_SCREENS = 3;
const AVG_FOG = 0.5;
const NIGHT_FLOOR = 0.15;

// KELPII's sky.ts lightFor and gl.ts waterGround and absorb
const NOON_LIGHT = 1.17;
const NIGHT_WATER = [0.55, 0.7, 1];
const NIGHT_KEY = [0.6, 0.74, 1];
const GLOW = [0.12, 0.85, 0.95];
const ABSORB_BASE = [0.21, 0.078, 0.06];
const ABSORB_MURK = [0.12, 0.13, 0.25];
// KELPII's murky colors over its clear ones, so any theme's palette greens the same way
const MURK_SHALLOW = [1.4, 1.1, 0.717];
const MURK_DEEP = [1.375, 0.941, 0.435];
// Absorption for light reaching the camera's depth, and for the beam down one screen; the beam's is lower so noon keeps its depth
const MATERIAL = 0.3;
const BEAM_MATERIAL = 0.2;
const TWILIGHT_AMBIENT = [0.86, 0.8, 1.12];

// Grid cells in screen heights, nearest first; m from the camera to each layer's middle, which the sand hides against
const MOTE_CELLS = [0.17, 0.043, 0.031];
const MOTE_DEPTHS = [2, 6, 15];

// Waves per meter of surface over the theme's causticScale; the lens reaches focus this many meters down
const WAVE_SCALE = 1.4;
const FOCUS_DEPTH = 1.4;
// The sand sits FLOOR_GAP m under the camera; at full scroll its horizon is FLOOR_TOP of the screen up from the
// bottom, and a page never counts as shorter than MIN_SCREENS, so at the top of any page the horizon is off screen
const FLOOR_GAP = 2.4;
const FLOOR_TOP = 0.42;
const MIN_SCREENS = 1.25;
const FLOOR_MATERIAL = 0.06;
// The caustic map's nearest sand (m, just short of the nearest on screen) and its fan in radians: ±62° across, and ln m up to 44 m
const CAUSTIC_NEAR = 4;
const CAUSTIC_FAN = 2.4;
const DAY_ZENITH = [0.1, 0.34, 1.0], DAY_HORIZON = [0.85, 0.95, 1.05];
const NIGHT_ZENITH = [0.02, 0.035, 0.09], NIGHT_HORIZON = [0.03, 0.05, 0.11];
const MOON = [0.7, 0.78, 0.95];
// The real waves' share of the sand's curvature, beside the hashed waves' RMS of 1
const SAND_REAL = 0.35;

export const FADE_MS = 500;
/* Ease-in-out cubic over 0–1; symmetric, so a fade can reverse in place */
export const easeFade = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

/* The seabed shows only within FLOOR_TOP of the bottom */
export function screensBelow (state) {
  const pages = Number.isFinite(state.pageScreens) ? state.pageScreens : DEFAULT_SCREENS;
  return (1 - state.depth) * Math.max(pages, MIN_SCREENS);
}

// Camera, sun, sky, and the curtain march; none of it feeds getLight()
function packScene (uniforms, state, th, K, { k, direct, m, tiltDeg }) {
  const quality = qualityOf(state.quality);
  const curtainW = Math.max(1, Math.round(state.width * quality.curtain)), curtainH = Math.max(1, Math.round(state.height * quality.curtain));
  const cam = cameraAt(state.depth);
  const waveScale = th.causticScale * WAVE_SCALE;
  const center = state.rippleCenter ?? RIPPLE_CENTER;
  const sunW = sunWater(tiltDeg);
  const sunAir = sunAirFrom(sunW);
  const day = 1 - K.night;
  const skyLum = day * (0.15 + 0.85 * sstep(0, 0.5, K.up));
  const zenith = mix3(NIGHT_ZENITH, DAY_ZENITH.map((v) => v * skyLum), day);
  const horizon = mix3(NIGHT_HORIZON, DAY_HORIZON.map((v) => v * skyLum), day);
  const warm = toLinear(K.glowHue).map((v) => v * 1.6 * K.lowSun * day);
  const sunUp = sstep(-0.03, 0.04, K.up);
  const sunHdr = peakOne(toLinear(K.lightCol)).map((v) => v * 5 * Math.min(1, direct) * sunUp * day);
  // The moon rides opposite the sun, so it rises as the sun sets
  const a = state.sun?.angle;
  const moonDir = a === undefined ? [0, 0, -1] : (() => {
    const r = [Math.sin((a + 180) * Math.PI / 180), SUN_LEAN, Math.cos((a + 180) * Math.PI / 180)];
    const n = Math.hypot(...r);
    return r.map((v) => v / n);
  })();
  const moon = MOON.map((v) => v * 3 * K.night * sstep(0, 0.2, moonDir[2]));
  const ext = ABSORB_BASE.map((v, c) => (v + ABSORB_MURK[c] * m + 0.075) * 1.2);
  const beamM = ABSORB_BASE.map((v, c) => (v + ABSORB_MURK[c] * m + 0.075) * 0.5);
  uniforms.set([
    Math.sin(cam.pitch), Math.cos(cam.pitch), TAN_HALF_Y, cam.depth,
    ...sunW, waveScale,
    ...sunAir, th.windowGain * k * k * k,
    ...zenith, K.night,
    ...horizon, 0.24,
    ...warm, th.curtainPow,
    ...sunHdr, th.curtainGain,
    ...moon, 0.14,
    ...moonDir, 16,
    ...ext, FOCAL / FOCUS_DEPTH,
    ...beamM, 1 / 5,
    center[0] / RIPPLE_SIZE - 0.5, center[1] / RIPPLE_SIZE - 0.5, 1 / (waveScale * RIPPLE_SIZE), 1 / RIPPLE_N,
    0.25, 0.03, 0.45, 0.25,
    1.2, 0.5, 0.15, FOCUS_DEPTH * 1.15,
    curtainW, curtainH, wrap((state.frame ?? 0) * 0.6180339887, 1), quality.blur,
    // The window's edge: base width, growth with the unresolved slope (sin² units), chop's share, and a floor variance
    0.02, 0.8, 0.45, 0.0004,
    state.blend ?? 1, state.blend ?? 1, 1, 0,
  ], SCENE_BASE * 4);
  packFloor(uniforms, state, th, K, cam, { direct, m });
}

// [real waves' weight, slope gain]: a slope s bends light by s / 4 in water, so an RMS curvature κ (1/m) focuses about
// 4 cos³θ / κ down for a sun θ from vertical in the water, here floorFocus × floorDepth
function sandGain (th, bandK, waveScale, sunZ) {
  let sum = 0;
  for (let i = 0; i < WAVE_COUNT; i++) {
    const k = Math.hypot(WAVES[i].kx, WAVES[i].ky), lk = Math.log(k / bandK) * 2;
    const curve = WAVES[i].amp * k * k * Math.exp(-0.5 * lk * lk);
    sum += curve * curve / 2;
  }
  const slant = (1 - 0.5625 * (1 - sunZ * sunZ)) ** 1.5;
  return [SAND_REAL / Math.sqrt(sum), 4 * slant / (th.floorFocus * th.floorDepth * waveScale * Math.hypot(1, SAND_REAL))];
}

function packFloor (uniforms, state, th, K, cam, { direct, m }) {
  const top = FLOOR_TOP - screensBelow(state);
  // In the floor's shifted view the horizon sits at -tan(pitch) / tan(half view) in NDC
  const horizon = (1 - Math.tan(cam.pitch) / TAN_HALF_Y) / 2;
  const tint = ABSORB_BASE.map((v, c) => Math.exp(-(v + ABSORB_MURK[c] * m + 0.075) * th.floorDepth * FLOOR_MATERIAL));
  const sand = mul3(srgb(th.sand), tint);
  const night = mix3([1, 1, 1], NIGHT_WATER, K.night);
  const lightCol = mix3(K.lightCol, NIGHT_KEY, K.night);
  // Light scattered around the sand takes half the sun's hue (white at noon, warm at a low sun), never its brightness
  const hue = lightCol.map((v) => v / Math.max(...lightCol, 1e-6));
  const amb = mul3(mul3(sand, night), mix3([1, 1, 1], hue, 0.5 * Math.min(1, direct))).map((v) => v * th.floorLit * Math.min(1.25, 0.35 + 0.65 * K.amb / FULL_AMB));
  const beam = mul3(sand, lightCol).map((v) => v * th.floorBeam * Math.min(1, direct));
  const quality = qualityOf(state.quality);
  const waveScale = th.causticScale * WAVE_SCALE;
  const bandK = 2 * Math.PI / (th.floorBand * waveScale);
  // A small canvas can't show more: the map's texels stay near twice its pixel rows, the grid near 1.2×
  const rows = Math.max(64, state.height ?? 720);
  const map = Math.min(quality.map, 2 ** Math.floor(Math.log2(2 * rows)));
  const grid = Math.min(quality.grid, Math.round(1.2 * rows));
  uniforms.set([
    top > 0 ? 1 : 0, top - horizon, FLOOR_GAP, th.floorDepth,
    ...amb, th.floorSee / Math.LN2,
    ...beam, map,
    // The sun's 0.2° refracted disc blurs the sand's light by depth × 0.0035 m: here in map uv at the nearest sand,
    // never under half a grid cell
    th.floorDepth * 0.0035 / (CAUSTIC_NEAR * CAUSTIC_FAN), 0.6 / grid, th.floorNode * Math.min(1, direct), 0.25,
    CAUSTIC_NEAR, CAUSTIC_FAN, bandK, th.floorDepth,
    ...sandGain(th, bandK, waveScale, uniforms[SUN_AIR_AT + 2]), grid, 1,
  ], (SCENE_BASE + 17) * 4);
}

function packTheme (uniforms, state) {
  const th = themeOf(state.theme);
  const sun = state.sun ?? null;
  const d = state.depth, k = 1 - d;
  const abyssMix = smooth(d);
  const K = kelpiiLight(th, sun);
  const direct = K.direct;
  const beam = direct * NOON_LIGHT;
  const ambientK = NIGHT_FLOOR + (1 - NIGHT_FLOOR) * Math.min(K.amb / FULL_AMB, 1.5);
  const lit = Math.max(direct, 0.2 * ambientK);
  const rayAmt = th.rayAmt * k * k * direct;
  // Shown with the eye's adaptation, so a dawn beam a tenth of noon's draws shafts; getLight reports the physical one
  const rayShown = th.rayAmt * k ** 1.3 * direct * Math.sqrt(1.05 / (direct + 0.05));
  const causticAmt = th.causticAmt * k * k;
  const tiltDeg = K.tilt + th.swayAmp * Math.sin(state.time * th.swaySpeed);
  const hue = mix3(peakOne(toLinear(K.lightCol)), toLinear(NIGHT_KEY), K.night);
  const tint = (c, share) => mul3(c, mix3([1, 1, 1], hue, share));
  // Additive, so a warm sun turns the cyan rays golden where multiplying turns them olive; white light leaves them as themed
  const warm = (c, share) => mix3(c, hue.map((v) => v * Math.max(...c)), share * (1 - Math.min(...hue)));
  const [abyss, ray, mote, glint] = [th.abyss, th.ray, th.mote, th.glint].map((h) => toLinear(srgb(h)));

  // KELPII's water in display values: g × (amb × 3.2 × (1 + 0.35 murk) × ambTint + (beam × pool + diffuse) × 0.62 × lightCol)
  const m = K.murk;
  const meters = d * SCROLL_METERS;
  const absorb = [0, 1, 2].map((c) => Math.exp(-(ABSORB_BASE[c] + ABSORB_MURK[c] * m) * meters * MATERIAL) * Math.exp(-0.075 * meters * MATERIAL));
  const shade = mul3(mix3([1, 1, 1], NIGHT_WATER, K.night), absorb).map((v) => v * th.gain);
  const violet = mix3([1, 1, 1], TWILIGHT_AMBIENT, K.lowSun * (1 - K.night) * 0.6);
  const ambLight = mul3(mul3(K.ambTint.map((v) => v * K.amb * 3.2 * (1 + 0.35 * m)).map((v, i) => v + K.lightCol[i] * K.diffuse * 0.62), shade), violet);
  const beamLight = mul3(K.lightCol.map((v) => v * beam * 0.62), shade);
  const shallow = mix3(srgb(th.shallow), mul3(srgb(th.shallow), MURK_SHALLOW), m);
  const deep = mix3(srgb(th.deep), mul3(srgb(th.deep), MURK_DEEP), m);
  const rate = (1 + 1.4 * m) / 6;
  const fadeAt = Math.exp(-meters * rate);
  const fadeSpan = th.span * rate;
  const refracted = Math.abs(K.tilt) * Math.PI / 180;
  const beamAbs = ABSORB_BASE.map((v, c) => (v + ABSORB_MURK[c] * m + 0.075) * BEAM_MATERIAL * th.span / Math.cos(refracted));

  uniforms.set([
    state.width, state.height, 0, abyssMix,
    qualityOf(state.quality).steps, tiltDeg * Math.PI / 180, rayShown, 0,
    ...shallow, th.fogLo,
    ...deep, th.fogHi,
    ...abyss.map((v, i) => v * ambientK * toLinear(NIGHT_WATER)[i] ** K.night), th.exposure,
    ...warm(ray, 0.8), 0,
    0, 0, 0, 0,
    // The snow glows KELPII's bioluminescent cyan at night
    ...mix3(warm(mote, 0.4), toLinear(GLOW), K.night), th.moteAmt * (1 - 0.6 * d) * Math.max(ambientK, 0.8 * K.night),
    ...warm(glint, 0.55), 0,
    th.srcHeight, th.fogContrast, th.fogScale, th.glintAmt * k * k * k * lit,
    0, th.causticScale, 0, 0,
    0, 0, fadeAt, fadeSpan,
    0, 0, Math.min(1, direct), 0,
    ...ambLight, 0,
    ...beamLight, 0,
    // The shaders scale this gust clock by 0.5, 0.6, and 0.9; wrapping at 160 keeps each a whole number of noise periods (16)
    d, Math.exp(-meters / 14) * (1 - 0.85 * m), wrap(state.time * 0.06, 160), 1 + 1.5 * Math.sin(refracted) ** 2,
    ...toLinear(K.glowHue).map((v) => v * K.lowSun * (1 - K.night) * Math.min(1, K.amb / FULL_AMB) * th.glowGain * k * k), K.lowSun * (1 - K.night),
    ...beamAbs, K.sunSide,
  ]);
  uniforms[2] = state.ripplesOn ? 1 : 0;
  packScene(uniforms, state, th, K, { k, direct, m, tiltDeg });
  // Phases come from the clock and never accumulate, so a frozen or replayed time draws the same frame
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i], at = (WAVE_BASE + i) * 4;
    const swell = w.breathe ? 0.7 + 0.3 * Math.sin(state.time * w.breathe + w.phase) : 1;
    uniforms[at] = w.kx;
    uniforms[at + 1] = w.ky;
    uniforms[at + 2] = w.amp * swell;
    uniforms[at + 3] = wrap(state.time * th.causticSpeed * 2.2 * w.rate, TAU);
  }
  // Wrapped here in f64: a 32-bit seconds count loses the sub-frame precision these need within hours
  const t = state.time;
  const sway = Math.sin(t * 0.07) * 0.35;
  uniforms.set([
    wrap(t * 0.013, 16), wrap(t * 0.005, 16), wrap(t * 0.021, 16), wrap(t * 0.031, 16),
    wrap(t * 0.045, 16), wrap(t * 0.07, 16), 0, 0,
    wrap(t * 0.7, TAU), wrap(t * 0.5, TAU), wrap(t * 0.6, TAU), wrap(t / 255, TAU),
  ], CLOCK_BASE * 4);
  MOTE_CELLS.forEach((cell, i) => {
    const speed = 1 / (1 + i);
    uniforms.set([wrap(t * 0.012 * speed / cell, 1024) + sway * speed / cell, wrap(t * 0.02 * speed / cell, 1024), cell, MOTE_DEPTHS[i]], (MOTE_BASE + i) * 4);
  });

  // Mid-screen water as displayed at average fog: the color a control's ambient fill would pick up
  const midPool = Math.exp(-1.5 * (0.5 / 1.15) ** 2);
  const fogMid = th.fogLo + (th.fogHi - th.fogLo) * AVG_FOG;
  const midLit = mix3(shallow, deep, 1 - fadeAt * Math.exp(-0.5 * fadeSpan)).map((g, i) => g * (ambLight[i] + beamLight[i] * Math.exp(-beamAbs[i] * 0.5) * midPool) * fogMid);
  const over = Math.max(...midLit);
  const shown = over > 1 ? mix3(midLit.map((v) => v / over), [1, 1, 1], Math.min(1, (over - 1) * 0.3)) : midLit;
  const body = shown.map((v) => Math.min(v ** 2.2, 0.95));
  const deepWater = aces(abyss.map((v, i) => v * ambientK * toLinear(NIGHT_WATER)[i] ** K.night * th.exposure));
  const ambient = mix3(body, deepWater, abyssMix);
  const peak = Math.max(...ambient, 1e-6);
  return {
    angle: Math.round(((360 - tiltDeg) % 360) * 100) / 100,
    intensity: Math.round(rayAmt * 1000) / 1000,
    caustics: Math.round(causticAmt * Math.min(1, direct) * 1000) / 1000,
    color: round3(toSrgb(peakOne(warm(ray, 0.55)))),
    ambient: { color: round3(toSrgb(ambient.map((v) => v / peak))), intensity: Math.round(peak * 1000) / 1000 },
  };
}

const PHASES = Array.from({ length: WAVE_COUNT + DETAIL_COUNT }, (_, i) => (WAVE_BASE + i) * 4 + 3);
const turn = (a, b, t, p) => a + (wrap(b - a + p / 2, p) - p / 2) * t;
const mixLight = (a, b, t) => ({
  angle: Math.round(wrap(turn(a.angle, b.angle, t, 360), 360) * 100) / 100,
  intensity: Math.round(lerp(a.intensity, b.intensity, t) * 1000) / 1000,
  caustics: Math.round(lerp(a.caustics, b.caustics, t) * 1000) / 1000,
  color: round3(mix3(a.color, b.color, t)),
  ambient: { color: round3(mix3(a.ambient.color, b.ambient.color, t)), intensity: Math.round(lerp(a.ambient.intensity, b.ambient.intensity, t) * 1000) / 1000 },
});

/* pack(uniforms, state) fills the block and returns the light; mid-fade, pair() holds each theme's unblended block */
export function createPacker () {
  const from = new Float32Array(UNIFORM_VEC4S * 4);
  const to = new Float32Array(UNIFORM_VEC4S * 4);
  let pair = null;
  return {
    pair: () => pair,
    // state.fade = { from, mix, start?, latch? } blends the whole block from that theme toward state.theme
    pack (uniforms, state) {
      const fade = state.fade;
      pair = null;
      if (!fade || !(fade.mix < 1) || fade.from === state.theme || !Object.hasOwn(THEMES, fade.from)) return packTheme(uniforms, state);
      const t = Math.max(0, fade.mix);
      const a = packTheme(from, { ...state, fade: null, theme: fade.from });
      const b = packTheme(uniforms, state);
      to.set(uniforms);
      // Each wave's phase gap is taken the short way once, when a live fade starts, then grown with the speed
      // difference unwrapped, so it never flips a turn mid-fade; a frame with no start takes the short way
      const gap = PHASES.map((i) => wrap(uniforms[i] - from[i] + Math.PI, TAU) - Math.PI);
      const latch = fade.start === undefined ? { time: state.time, gap } : (fade.latch ??= { time: state.time, gap });
      const speed = (THEMES[state.theme].causticSpeed - THEMES[fade.from].causticSpeed) * 2.2 * (state.time - latch.time);
      const phases = PHASES.map((i, n) => from[i] + (latch.gap[n] + speed * WAVES[n].rate) * t);
      for (let i = 0; i < uniforms.length; i++) uniforms[i] = lerp(from[i], uniforms[i], t);
      PHASES.forEach((i, n) => { uniforms[i] = phases[n]; });
      uniforms[BLEND_AT + 2] = t;
      pair = { from, to };
      return mixLight(a, b, t);
    },
  };
}
