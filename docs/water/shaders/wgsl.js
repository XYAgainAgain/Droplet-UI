// The water's WGSL: entry points vs, fsCurtain, fs, and the seabed's vsCaustic, fsCaustic, fsCausticAcc, and fsCausticDown
// Mirrors shaders/glsl.js line for line; pack.js fills U[]
import { UNIFORM_VEC4S, WAVE_BASE, WAVE_COUNT, SWELL_COUNT, CURTAIN_WAVES, DETAIL_COUNT, SAND_WAVES, CLOCK_BASE, MOTE_BASE, MOTE_LAYERS, SCENE_BASE, HAZE } from '../layout.js';
import { SAND } from '../spectrum.js';

const S = SCENE_BASE;
const ALL = WAVE_COUNT + DETAIL_COUNT;
const f = (v) => v.toFixed(4);

const WGSL_COMMON = `
struct Params { u: array<vec4f, ${UNIFORM_VEC4S}> }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var vol: texture_3d<f32>;
@group(0) @binding(2) var volSampler: sampler;
@group(0) @binding(3) var rip: texture_2d<f32>;
@group(0) @binding(4) var clampSampler: sampler;
@group(0) @binding(5) var blue: texture_2d<f32>;
@group(0) @binding(6) var curtainTex: texture_2d<f32>;
@group(0) @binding(7) var history: texture_2d<f32>;
@group(0) @binding(8) var causticMap: texture_2d<f32>;
@group(0) @binding(9) var causticFresh: texture_2d<f32>;
@group(0) @binding(10) var causticPrev: texture_2d<f32>;
@group(0) @binding(11) var causticFrom: texture_2d<f32>;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VOut;
  o.pos = vec4f(xy, 0.0, 1.0);
  o.uv = xy * 0.5 + 0.5;
  return o;
}

// lowbias32, Chris Wellons' hash-prospector (public domain)
fn hash(v: u32) -> u32 {
  var x = v;
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

fn wrap(x: f32, p: f32) -> f32 { return x - p * floor(x / p); }

// The volume holds value noise with a lattice period of 16, so integer offsets of 16 tile seamlessly
fn vn(p: vec3f) -> f32 { return textureSampleLevel(vol, volSampler, p * (1.0 / 16.0), 0.0).r; }

// Each wave is (k.x, k.y, amplitude, phase); the first ${SWELL_COUNT} are swell, the rest chop scaled by the local gust
fn amp(i: i32, w: vec4f, gust: f32) -> f32 { return w.z * select(gust, 1.0, i < ${SWELL_COUNT}); }

fn gustAt(q: vec2f, gustClock: f32) -> f32 { return 0.15 + 1.7 * smoothstep(0.3, 0.7, vn(vec3f(q * 0.35, gustClock))); }

// The ripple grid's slope at wave-space q; the texture is all zero while no ripple is alive
fn ripUv(q: vec2f) -> vec2f { let r = P.u[${S + 11}]; return q * r.z - r.xy; }
fn ripSlope(uv: vec2f) -> vec2f { return textureSampleLevel(rip, clampSampler, uv, 0.0).xy; }

fn slopeAt(q: vec2f, gust: f32, ripOn: bool) -> vec2f {
  var g = vec2f(0.0);
  for (var i = 0; i < ${CURTAIN_WAVES}; i++) {
    let w = P.u[${WAVE_BASE} + i];
    g += w.xy * (amp(i, w, gust) * cos(dot(w.xy, q) - w.w));
  }
  if (ripOn) { g += ripSlope(ripUv(q)); }
  return g;
}

// Sunlight refracted by the surface at lens depth (x stretched toward the sun): 1 / det of the ray map's Jacobian,
// one fixed-point step back to the surface; eps caps the peaks, so a larger one blurs and widens the filaments
fn caustic(q: vec2f, lens: vec2f, eps: f32, gust: f32, ripOn: bool) -> f32 {
  let s = q - slopeAt(q, gust, ripOn) * lens;
  var h = vec3f(0.0);
  for (var i = 0; i < ${CURTAIN_WAVES}; i++) {
    let w = P.u[${WAVE_BASE} + i];
    h -= vec3f(w.x * w.x, w.y * w.y, w.x * w.y) * (amp(i, w, gust) * sin(dot(w.xy, s) - w.w));
  }
  if (ripOn) {
    let r = P.u[${S + 11}];
    let uv = ripUv(s);
    let g0 = ripSlope(uv);
    let gx = ripSlope(uv + vec2f(r.w, 0.0)) - g0;
    let gy = ripSlope(uv + vec2f(0.0, r.w)) - g0;
    h += vec3f(gx.x, gy.y, gx.y) * (r.z / r.w);
  }
  let det = (1.0 + lens.x * h.x) * (1.0 + lens.y * h.y) - lens.x * lens.y * h.z * h.z;
  return 1.0 / max(abs(det), eps);
}

// WebGPU stores a render target's top row first, so a pass's own uv reads it upside down
fn flipV(uv: vec2f) -> vec2f { return vec2f(uv.x, 1.0 - uv.y); }

// The view ray for screen uv; cam is (sin pitch, cos pitch, tan of half the vertical view, meters under the surface)
fn viewDir(uv: vec2f, aspect: f32) -> vec3f {
  let cam = P.u[${S}];
  let ndc = vec2f((uv.x * 2.0 - 1.0) * aspect, uv.y * 2.0 - 1.0) * cam.z;
  return normalize(vec3f(ndc.x, cam.y - cam.x * ndc.y, cam.x + cam.y * ndc.y));
}

// Meters to the sand along this pixel's ray in the seabed's shifted view, which everything else measures against
fn sandAt(uv: vec2f, aspect: f32) -> f32 {
  let fl = P.u[${S + 17}];
  if (fl.x <= 0.0) { return 1e6; }
  let vf = viewDir(vec2f(uv.x, uv.y - fl.y), aspect);
  return select(1e6, fl.z / -vf.z, vf.z < -1e-4);
}

// Curtains: march the view ray; each sample takes the light the surface focuses down its sun ray.
// Out: the rolled-off shaft light, square-rooted so dark values keep their steps in an 8-bit fallback target, and the gaps' multiplier.
@fragment fn fsCurtain(in: VOut) -> @location(0) vec4f {
  let ripOn = P.u[0].z > 0.5; let abyssMix = P.u[0].w;
  let clk0 = P.u[${CLOCK_BASE}];
  let steps = i32(P.u[1].x); let rayAmt = P.u[1].z;
  let blur = P.u[15].x; let gustClock = P.u[15].z; let stretch = P.u[15].w;
  let cam = P.u[${S}]; let sunW = P.u[${S + 1}].xyz; let waveScale = P.u[${S + 1}].w;
  let curtainPow = P.u[${S + 5}].w; let curtainGain = P.u[${S + 6}].w;
  let sigmaV = P.u[${S + 7}].w; let marchMax = P.u[${S + 8}].w;
  let lensPerM = P.u[${S + 9}].w; let beamM = P.u[${S + 10}].xyz; let chopFall = P.u[${S + 10}].w;
  let curt = P.u[${S + 12}]; let curt2 = P.u[${S + 13}]; let tgt = P.u[${S + 14}];
  if (rayAmt <= 0.0 || abyssMix >= 1.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }

  // The main pass's aspect, since the two targets' rounded sizes can differ in shape
  let v = viewDir(in.uv, P.u[0].x / P.u[0].y);
  let camZ = -cam.w;
  let tSurf = select(1e6, cam.w / v.z, v.z > 1e-4);
  let tEnd = min(min(tSurf, marchMax), sandAt(in.uv, P.u[0].x / P.u[0].y));
  // Blue noise (void-and-cluster) spreads the march offsets evenly over neighboring pixels, which the composite's
  // tent filter then averages; the per-frame golden-ratio shift keeps any residue from sitting still
  let pix = vec2u(in.uv * tgt.xy);
  let jit = fract(textureLoad(blue, pix % vec2u(64u), 0).r + tgt.z);
  var acc = vec3f(0.0);
  var gap = 0.0;
  var wsum = 0.0;
  // How fast the sample's sun-ray footprint slides across the surface, in wave units per meter of view ray
  let slide = max(length(v.xy - sunW.xy * (v.z / sunW.z)), 0.12) * waveScale;
  // A target pixel's width at one meter, in wave units, so far samples blur to what a pixel can hold
  let pixel = 2.0 * cam.z / tgt.y * waveScale;
  for (var i = 0; i < steps; i++) {
    let fi = (f32(i) + jit) / f32(steps);
    let t = tEnd * fi * sqrt(fi);
    let dt = tEnd * 1.5 * sqrt(fi) / f32(steps);
    let x = v * t + vec3f(0.0, 0.0, camZ);
    let d = max(-x.z, 0.0);
    let q = (x.xy + sunW.xy * (d / sunW.z)) * waveScale;
    // Past the chop's focus the lens keeps lengthening slowly, so deep water gathers the swell into broad beams
    let lens = vec2f(stretch, 1.0) * (lensPerM * (min(d, curt2.w) + 0.4 * max(d - curt2.w, 0.0)) * (1.0 + blur));
    // Blurred by the footprint's slide between samples and a pixel's width there (less with depth, as the pattern broadens)
    let foot = (slide * dt + 2.0 * pixel * t) / (1.0 + 0.5 * d);
    let raw = caustic(q, lens, curt.x + curt.y * d + 0.4 * foot, gustAt(q, gustClock) * exp(-d * chopFall - foot * curt2.y), ripOn);
    // Only the focused excess over the mean shows, since the body color carries the even part; the power keeps the
    // swell's mild, broad focusing from washing the water out
    let light = (raw - 1.0) / (1.0 + curt2.x * foot);
    let lit = min(pow(max(light, 1e-6), curtainPow), 3.0);
    let silt = 0.35 + 1.3 * vn(x * 0.3 + clk0.xyz);
    // Light needs some depth under the surface to focus into blades
    let span = exp(-sigmaV * t) * dt;
    let w = span * smoothstep(0.15, 1.1, d);
    acc += exp(-beamM * (d / sunW.z + t)) * (lit * silt * w);
    gap += max(min(light, 0.0), -curt2.z) * w;
    wsum += span;
  }
  // Henyey-Greenstein forward scattering, normalized to 1 at 90°, brightens the curtains toward the sun
  let g = curt.z;
  let ph = min(pow((1.0 + g * g) / (1.0 + g * g - 2.0 * g * dot(v, sunW)), 1.5), 1.7);
  let fill = select(0.0, (1.0 - exp(-sigmaV * tEnd)) / wsum, wsum > 0.0);
  let shaft = acc * (fill * ph * rayAmt * curtainGain);
  // Rolled off so a view straight into a low sun glows instead of burning out
  let now = vec4f(sqrt(shaft / (1.0 + shaft)), max(1.0 + gap * fill * min(rayAmt * 3.0, 1.0), 0.0));
  // Blended with the last few frames (weight 1 on any change but the clock), so what the filter leaves averages out over time
  return mix(textureSampleLevel(history, clampSampler, flipV(in.uv), 0.0), now, P.u[${S + 16}].x);
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

// The input aces() maps to y; y must stay below 1
fn acesInv(y: vec3f) -> vec3f {
  let a = 2.51 - 2.43 * y;
  let b = 0.03 - 0.59 * y;
  return (sqrt(b * b + 0.56 * a * y) - b) / (2.0 * a);
}

// Radiance of the sky above the surface along air direction r, without the sun's disc
fn sky(r: vec3f) -> vec3f {
  let zen = P.u[${S + 3}]; let hor = P.u[${S + 4}]; let warm = P.u[${S + 5}].xyz;
  let moonC = P.u[${S + 7}].xyz; let moonDir = P.u[${S + 8}].xyz; let sunAir = P.u[${S + 2}].xyz;
  let up = clamp(r.z, 0.0, 1.0);
  var c = mix(hor.xyz, zen.xyz, sqrt(up));
  c += warm * pow(dot(r, sunAir) * 0.5 + 0.5, 6.0) * (1.0 - 0.7 * up);
  let cm = dot(r, moonDir);
  c += moonC * (0.45 * exp((cm - 1.0) * 900.0) + 0.2 * exp((cm - 1.0) * 70.0) + 0.06 * exp((cm - 1.0) * 6.0));
  if (zen.w > 0.0) {
    let g = vec2f(atan2(r.x, r.y) + 3.14159265, asin(up)) * 38.197;
    let id = vec2u(vec2f(wrap(floor(g.x), 240.0), floor(g.y)));
    let h = hash(id.x + hash(id.y + 911u));
    let c2 = vec2f(f32(h & 255u), f32((h >> 8u) & 255u)) / 255.0 * 0.6 + 0.2;
    let k = max(1.0 - length(fract(g) - c2) * 3.5, 0.0);
    c += vec3f(0.85, 0.9, 1.0) * (k * k * step(0.975, f32(h >> 24u) / 255.0) * zen.w * (1.0 + 2.0 * f32((h >> 16u) & 255u) / 255.0));
  }
  return c;
}

// A 3 × 3 tent of bilinear taps, its stride in curtain texels set by the tier, averages the blue noise away;
// out: the rolled-off shaft light and the gaps' multiplier
fn curtainAt(uv: vec2f) -> vec4f {
  let tgt = P.u[${S + 14}];
  let t = tgt.w / tgt.xy;
  var c = vec4f(0.0);
  for (var i = 0; i < 9; i++) {
    let o = vec2f(f32(i % 3) - 1.0, f32(i / 3) - 1.0);
    let s = textureSampleLevel(curtainTex, clampSampler, flipV(uv + o * t), 0.0);
    c += vec4f(s.rgb * s.rgb, s.a) * ((2.0 - abs(o.x)) * (2.0 - abs(o.y)));
  }
  c *= 1.0 / 16.0;
  return c;
}
`;

const WGSL_CAUSTIC = `
var<private> sandWaves: array<vec4f, ${SAND_WAVES}> = array<vec4f, ${SAND_WAVES}>(${SAND.map((w) => `vec4f(${w.join(', ')})`).join(', ')});
fn polarUv(f: vec2f, ca: vec4f) -> vec2f { return vec2f(atan2(f.x, f.y) / ca.y + 0.5, log(max(length(f), 1e-3) / ca.x) / ca.y); }

// Seabed caustics by differential area, after the Eel Pond (XYAgain.dev pond/js caustics.js) and Evan Wallace's webgl-water (MIT)
// A conformal log-polar map about the camera's foot (u bearing, v ln m); ca (near m, fan rad, band k, depth), cb (real waves' share, gain, grid, encode)
struct CausticOut { @builtin(position) pos: vec4f, @location(0) flat: vec2f, @location(1) bent: vec2f }

@vertex fn vsCaustic(@builtin(vertex_index) vi: u32) -> CausticOut {
  let ca = P.u[${S + 21}]; let cb = P.u[${S + 22}];
  let ripOn = P.u[0].z > 0.5; let gustClock = P.u[15].z;
  let waveScale = P.u[${S + 1}].w; let sunAir = P.u[${S + 2}].xyz;
  let n = u32(cb.z);
  // Indexed: each of the (n + 1)² grid vertices runs once, however many triangles share it
  let g = vec2f(f32(vi % (n + 1u)), f32(vi / (n + 1u))) / f32(n);
  let down = refract(-sunAir, vec3f(0.0, 0.0, 1.0), 0.75);
  let lean = down.xy * (ca.w / -down.z);
  // The grid overhangs the map, since light lands on it from surface points outside it
  let w = (g * 1.2 - 0.1) * ca.y;
  let land = vec2f(sin(w.x - 0.5 * ca.y), cos(w.x - 0.5 * ca.y)) * ca.x * exp(w.y);
  let p = land - lean;
  let q = p * waveScale;
  // A smooth energy envelope a few meters across (mean about 1): two noise octaves, rotated apart at incommensurate
  // scales, so its calm patches line up with neither lattice
  let gn = 0.62 * vn(vec3f(mat2x2f(0.799, 0.602, -0.602, 0.799) * q * 0.09 + vec2f(3.7, 9.1), gustClock * 0.6))
    + 0.38 * vn(vec3f(mat2x2f(0.276, -0.961, 0.961, 0.276) * q * 0.157 + vec2f(11.3, 5.9), gustClock * 0.9 + 4.0));
  // A finer envelope about one cell across takes each filament in and out of focus along its length
  let fine = 0.15 + 1.7 * vn(vec3f(mat2x2f(0.485, 0.875, -0.875, 0.485) * q * (ca.z * 0.18) + vec2f(7.9, 2.3), gustClock + 8.0));
  let gust = (0.15 + 3.2 * gn * gn) * fine;
  // Each wave fades out as its wavelength falls from 6 to 3 grid cells, whose size grows with distance, so the grid
  // can't alias the shortest waves into rows
  let cellW = length(land) * ca.y * 1.2 / f32(n) * waveScale;
  var sl = vec2f(0.0);
  for (var i = 0; i < ${WAVE_COUNT}; i++) {
    let w = P.u[${WAVE_BASE} + i];
    let seen = clamp(6.2832 / (length(w.xy) * cellW) / 3.0 - 1.0, 0.0, 1.0);
    let lk = log(length(w.xy) / ca.z) * 2.0;
    sl += w.xy * (w.z * cb.x * exp(-0.5 * lk * lk) * seen * cos(dot(w.xy, q) - w.w));
  }
  // The SAND table's waves at ca.z, with equal curvature (rms 1 over all of them)
  let clk2 = P.u[${CLOCK_BASE + 2}];
  for (var j = 0; j < ${SAND_WAVES}; j++) {
    let w = sandWaves[j];
    let kr = length(w.xy);
    let kv = w.xy * ca.z;
    let seen = clamp(6.2832 / (ca.z * kr * cellW) / 3.0 - 1.0, 0.0, 1.0);
    sl += kv * (${(Math.sqrt(2 / SAND_WAVES)).toFixed(6)} / (ca.z * kr * ca.z * kr) * gust * seen * cos(dot(kv, q) - w.z + w.w * clk2.w));
  }
  if (ripOn) { sl += ripSlope(ripUv(q)); }
  var ray = refract(-sunAir, normalize(vec3f(-sl * cb.y, 1.0)), 0.75);
  ray.z = min(ray.z, -0.05);
  var o: CausticOut;
  o.flat = land;
  o.bent = p + ray.xy * (ca.w / -ray.z);
  // The bearing is taken relative to the vertex's own, so a triangle never wraps across the map behind the camera
  let b = w.x - 0.5 * ca.y;
  let turn = atan2(o.bent.x * cos(b) - o.bent.y * sin(b), o.bent.x * sin(b) + o.bent.y * cos(b));
  o.pos = vec4f(vec2f((b + turn) / ca.y + 0.5, polarUv(o.bent, ca).y) * 2.0 - 1.0, 0.0, 1.0);
  return o;
}

@fragment fn fsCaustic(in: CausticOut) -> @location(0) vec4f {
  // Exact signed-area magnitudes: a product of edge lengths over-counts wherever refraction shears a triangle
  let fx = dpdx(in.flat); let fy = dpdy(in.flat); let bx = dpdx(in.bent); let by = dpdy(in.bent);
  let flatArea = abs(fx.x * fy.y - fx.y * fy.x);
  let bentArea = abs(bx.x * by.y - bx.y * by.x);
  return vec4f(min(flatArea / max(bentArea, 1e-12), 6.0) * P.u[${S + 22}].w, 0.0, 0.0, 1.0);
}

// During a theme fade the map is built once per theme and the two blend here, so neither theme's geometry swims
fn mapAt(uv: vec2f) -> f32 {
  let to = textureSampleLevel(causticFresh, clampSampler, flipV(uv), 0.0).r;
  if (P.u[${S + 16}].z >= 1.0) { return to; }
  return mix(textureSampleLevel(causticFrom, clampSampler, flipV(uv), 0.0).r, to, P.u[${S + 16}].z);
}

// The fresh map, spread over the sun's penumbra on the sand (a 13-tap disc, radius in map uv), blended into its history
// so the speckle of the shortest waves averages out (weight 1 on any change)
@fragment fn fsCausticAcc(in: VOut) -> @location(0) vec4f {
  let r = max(P.u[${S + 20}].x * exp(-in.uv.y * P.u[${S + 21}].y), P.u[${S + 20}].y);
  var fresh = mapAt(in.uv);
  for (var i = 0; i < 6; i++) {
    let a = f32(i) * 1.0471976;
    fresh += mapAt(in.uv + r * 0.5 * vec2f(cos(a), sin(a)));
    fresh += mapAt(in.uv + r * vec2f(cos(a + 0.5235988), sin(a + 0.5235988)));
  }
  fresh /= 13.0;
  let prev = textureSampleLevel(causticPrev, clampSampler, flipV(in.uv), 0.0).r;
  return vec4f(mix(prev, fresh, P.u[${S + 16}].y), 0.0, 0.0, 1.0);
}

// One mip level from the one above: a bilinear tap at the corner of four texels is their box average
@fragment fn fsCausticDown(in: VOut) -> @location(0) vec4f {
  return vec4f(textureSampleLevel(causticFresh, clampSampler, flipV(in.uv), 0.0).r, 0.0, 0.0, 1.0);
}
`;

const WGSL_MAIN = `
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let res = P.u[0].xy; let ripOn = P.u[0].z > 0.5; let abyssMix = P.u[0].w;
  let clk0 = P.u[${CLOCK_BASE}]; let clk2 = P.u[${CLOCK_BASE + 2}];
  let tilt = P.u[1].y; let rayAmt = P.u[1].z;
  let shallow = P.u[2].xyz; let fogLo = P.u[2].w;
  let deep = P.u[3].xyz; let fogHi = P.u[3].w;
  let abyss = P.u[4].xyz; let exposure = P.u[4].w;
  let rayCol = P.u[5].xyz;
  let moteCol = P.u[7].xyz; let moteAmt = P.u[7].w;
  let glint = P.u[8].xyz;
  let srcH = P.u[9].x; let fogContrast = P.u[9].y; let fogScale = P.u[9].z; let glintAmt = P.u[9].w;
  let fadeAt = P.u[11].z; let fadeSpan = P.u[11].w;
  let poolLit = P.u[12].z;
  let ambLight = P.u[13].xyz; let beamLight = P.u[14].xyz;
  let gustClock = P.u[15].z; let stretch = P.u[15].w;
  let glow = P.u[16].xyz; let beamAbs = P.u[17].xyz; let sunSide = P.u[17].w;
  let cam = P.u[${S}]; let waveScale = P.u[${S + 1}].w; let sunAir = P.u[${S + 2}].xyz; let windowAmt = P.u[${S + 2}].w;
  let hor = P.u[${S + 4}].xyz; let mirrorDark = P.u[${S + 4}].w; let sunC = P.u[${S + 6}].xyz;
  let ext = P.u[${S + 9}].xyz; let curt = P.u[${S + 12}]; let win = P.u[${S + 15}];

  let uv = in.uv;
  let aspect = res.x / res.y;
  let p = vec2f((uv.x - 0.5) * aspect, uv.y);
  let tSand = sandAt(uv, aspect);

  // In the abyss everything but the abyss color and motes weighs nothing, so only those are drawn
  var fog = 0.5;
  var curtain = 0.0;
  var col = abyss;
  if (abyssMix < 1.0) {
    let v = viewDir(uv, aspect);
    let camZ = -cam.w;
    let tSurf = select(1e6, cam.w / v.z, v.z > 1e-4);

    // Sheets at a few distances, so sinking shifts the near ones past the far; after an idea in Holtsetio's Aurelia (MIT)
    let churn = vec3f(0.37, 0.11, clk0.w);
    var hz = 0.0;
    var hw = 0.0;
    for (var l = 0; l < 3; l++) {
      let d = select(select(${f(HAZE[2])}, ${f(HAZE[1])}, l == 1), ${f(HAZE[0])}, l == 0);
      let w = smoothstep(0.0, d, min(tSurf, tSand) - d) * (1.0 - 0.25 * f32(l));
      let q = (v * d + vec3f(0.0, 0.0, camZ)) * (fogScale * curt.w) + clk0.xyz + vec3f(f32(l) * 5.3, 0.0, 0.0);
      hz += (vn(q) * 0.65 + vn(q * 2.0 + churn) * 0.35) * w;
      hw += w;
    }
    // A small fixed weight on the neutral 0.5 eases the haze out where the surface or the sand is nearer than every sheet
    fog = clamp(((hz + 0.075) / (hw + 0.15) - 0.5) * fogContrast + 0.5, 0.0, 1.0);

    // KELPII's sun pool, centered where the theme's central shaft meets the top of the screen
    let dir = vec2f(sin(tilt), -cos(tilt));
    let src = vec2f(0.0, 0.5) - dir * (0.5 + srcH);
    let pd = vec2f(p.x - (src.x - dir.x / dir.y * (src.y - 1.0)), 1.0 - uv.y) / vec2f(aspect * 0.58, 1.15);
    let sunPool = exp(-1.5 * dot(pd, pd));
    let pool = sunPool * poolLit;

    // KELPII's waterGround in display values: shallow to deep with depth, under ambient plus the pooled sun
    // The sun's beam loses red first on its way down the screen, so low warm light stays near the surface
    let sunk = exp(-beamAbs * (1.0 - uv.y));
    var body = mix(shallow, deep, 1.0 - fadeAt * exp(-(1.0 - uv.y) * fadeSpan)) * (ambLight + beamLight * sunk * sunPool);
    body *= mix(fogLo, fogHi, fog);
    // KELPII's overbright rescale (gl.ts FINAL_FRAG), so a bright lagoon keeps its hue instead of clipping toward cyan
    let over = max(body.r, max(body.g, body.b));
    if (over > 1.0) { body = mix(body / over, vec3f(1.0), clamp((over - 1.0) * 0.3, 0.0, 1.0)); }
    // Decoded so the tone map below returns it unchanged, leaving the added light on the usual curve
    col = acesInv(min(pow(max(body, vec3f(0.0)), vec3f(2.2)), vec3f(0.95))) / exposure;
    col += glint * (pool * pool * 0.6) * glintAmt;
    let side = clamp(0.5 + sunSide * p.x / aspect, 0.0, 1.0);
    col += glow * (side * side * smoothstep(0.35, 1.0, uv.y) * 0.5);

    // The surface from below: sky through Snell's window, and past it a dark mirror of the water beneath
    var skyLight = vec3f(0.0);
    if (windowAmt > 0.0 && tSurf < 80.0) {
      let q0 = (v.xy * tSurf) * waveScale;
      let gust = gustAt(q0, gustClock);
      // A slow warp bends the crests, so the few crossing sines can't print a regular lattice through the window
      let q = q0 + (vec2f(vn(vec3f(q0 * 0.22, gustClock * 0.5 + 7.0)), vn(vec3f(q0 * 0.22 + 13.1, gustClock * 0.5 + 3.0))) - 0.5) * 1.6;
      // Each wave fades out before its wavelength shrinks under about 4 pixels of surface, and the slope it can't
      // resolve goes into a variance that softens the window's edge and spreads the sun's glints (slope-variance filtering)
      let px = tSurf * 2.0 * cam.z / res.y * waveScale / max(v.z, 0.1);
      // The edge follows the swell and a share of the chop; the rest of the chop and the detail only soften it, so it
      // wavers as one line instead of breaking into rows of cells, while the light through it sees every wave
      var sl = vec2f(0.0);
      var slEdge = vec2f(0.0);
      var spread = win.w;
      var spreadEdge = win.w;
      for (var i = 0; i < ${ALL}; i++) {
        let w = P.u[${WAVE_BASE} + i];
        let k = length(w.xy);
        let a = w.z * select(select(max(gust, 0.45), gust, i < ${WAVE_COUNT}), 1.0, i < ${SWELL_COUNT});
        let seen = clamp(6.2832 / (k * px) * 0.5 - 1.0, 0.0, 1.0);
        let share = select(select(0.0, win.z * exp(-0.12 * tSurf), i < ${WAVE_COUNT}), 1.0, i < ${SWELL_COUNT});
        let g = w.xy * (a * seen * cos(dot(w.xy, q) - w.w));
        sl += g;
        slEdge += g * share;
        let ak2 = 0.5 * (a * k) * (a * k);
        spread += ak2 * (1.0 - seen * seen);
        spreadEdge += ak2 * (1.0 - seen * seen * share * share);
      }
      if (ripOn) {
        let rg = ripSlope(ripUv(q0));
        sl += rg;
        slEdge += rg;
      }
      let n = normalize(vec3f(-sl, 1.0));
      let ci = max(dot(v, n), 1e-3);
      let ce = max(dot(v, normalize(vec3f(-slEdge, 1.0))), 1e-3);
      // How much of the pixel sees through, blended across the critical angle by the slope spread the edge doesn't follow
      let edge = win.x + win.y * sqrt(spreadEdge) + 3.6 * v.z * sqrt(max(1.0 - v.z * v.z, 0.0)) * (2.0 * cam.z / res.y);
      let through = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, 1.776889 * (1.0 - ce * ce));
      // Fresnel follows the edge's normal too, so partial reflection fades in along the line rather than cell by cell
      let cte = sqrt(max(1.0 - 1.776889 * (1.0 - ce * ce), 1e-4));
      let rs = (1.333 * ce - cte) / (1.333 * ce + cte);
      let rp = (1.333 * cte - ce) / (1.333 * cte + ce);
      let T = (1.0 - 0.5 * min(rs * rs + rp * rp, 2.0)) * through;
      // The sky, stars, and moon are seen through the edge's normal; through every wave they break into pixel lint
      let r = normalize(1.333 * v + (cte - 1.333 * ce) * normalize(vec3f(-slEdge, 1.0)));
      // The rim: grazing rays carry the bright horizon in a thin band just inside the edge
      let rim = hor * (smoothstep(1.0 - 2.5 * edge, 1.0 - 0.3 * edge, 1.776889 * (1.0 - ce * ce)) * through * 0.7);
      // The sun as glints: a Beckmann-style lobe around the facet normal that would refract this view ray into the sun
      // (Walter et al. 2007), so the resolved waves break it up and the unresolved spread sets how wide each glint is
      var h = normalize(1.333 * v - sunAir);
      h = select(h, -h, h.z < 0.0);
      let ch = max(dot(h, n), 1e-3);
      let tan2 = (1.0 - ch * ch) / (ch * ch);
      let m2 = spread + 0.006;
      let sparkle = exp(-tan2 / m2) * sqrt(0.006 / m2) * 3.0 * T;
      // A smooth halo off the flat surface's refraction, so the light around the sun doesn't break with the waves
      let flat2 = 1.776889 * (1.0 - v.z * v.z);
      let cs = dot(normalize(vec3f(1.333 * v.xy, sqrt(max(1.0 - flat2, 0.0)))), sunAir) * step(flat2, 1.0);
      let halo = 0.3 * exp((cs - 1.0) * 90.0) + 0.06 * exp((cs - 1.0) * 10.0);
      let light = sky(r) * T + rim + sunC * (0.5 * sparkle / (1.0 + sparkle) + halo * through);
      // The mirror shows the water below, brighter where it reflects toward the lit water level with us than toward the deep
      let reach = exp(-ext * tSurf) * min(windowAmt * 4.0, 1.0);
      let shade = mix(0.75, 0.3 + 1.6 * clamp(1.0 + v.z - 2.0 * ci * n.z, 0.0, 1.0), exp(-tSurf / 6.0));
      let mirror = mirrorDark * (1.0 - T) * shade;
      col *= mix(1.0, mirror, reach.g);
      skyLight = light * (windowAmt * reach);
    }

    if (rayAmt > 0.0) {
      let c = curtainAt(uv);
      // The gaps between curtains darken the water they cross; the curtains add light
      col = col * c.a + rayCol * c.rgb;
      curtain = dot(c.rgb, vec3f(0.3, 0.6, 0.1)) * 6.0;
    }
    col += skyLight;
  }

  col = mix(col, abyss * mix(0.75, 1.25, uv.y) * mix(0.8, 1.2, mix(fog, 0.5, abyssMix)), abyssMix);

  // The seabed at the page's bottom: a sand plane under the camera whose horizon rides up with the last screen of scroll
  // (fl.y shifts its view vertically, as scrolling does), lit by the same surface's caustics at its own depth
  let fl = P.u[${S + 17}];
  if (fl.x > 0.0) {
    let vf = viewDir(vec2f(uv.x, uv.y - fl.y), aspect);
    if (vf.z < -1e-4) {
      let fa = P.u[${S + 18}]; let fb = P.u[${S + 19}]; let fc = P.u[${S + 20}];
      let ca = P.u[${S + 21}]; let cb = P.u[${S + 22}];
      let t = fl.z / -vf.z;
      let fp = vf.xy * t;
      let cuv = polarUv(fp, ca);
      // Past the map the light evens out, over a wide band at the far edge so the filaments thin into the haze
      let inside = smoothstep(0.0, 0.05, cuv.y) * smoothstep(0.0, 0.15, 1.0 - cuv.y) * smoothstep(0.0, 0.05, min(cuv.x, 1.0 - cuv.x));
      // The mip for the footprint's geometric mean (the sand foreshortens it by the grazing angle's sine), in texels of
      // a map whose texel grows with distance
      let foot = 2.0 * cam.z / res.y * t / max(-vf.z, 0.05);
      let lod = log2(max(foot * sqrt(max(-vf.z, 0.05)) * fb.w / (length(fp) * ca.y), 1.0));
      let cst = mix(1.0, textureSampleLevel(causticMap, clampSampler, flipV(cuv), lod).r / cb.w, inside);
      // Rising faster than the filaments, the nodes where they cross burn brightest
      let node = pow(clamp(cst - 1.0, 1e-6, 6.0), 1.3) * fc.z;
      let grain = 1.0 + fc.w * (vn(vec3f(fp * 1.3, 4.1)) - 0.5);
      let lit = (fa.xyz + fb.xyz * cst) * grain;
      let sandLin = acesInv(min(pow(max(lit, vec3f(0.0)), vec3f(2.2)), vec3f(0.95))) / exposure + rayCol * node;
      col = mix(col, sandLin, exp(-t / fa.w) * fl.x);
    }
  }

  // One mote per occupied cell, kept inside it so no neighbor lookups are needed; after an idea in Holtsetio's Aurelia (MIT)
  var motes = 0.0;
  for (var l = 0; l < ${MOTE_LAYERS}; l++) {
    let fl = f32(l);
    let layer = P.u[${MOTE_BASE} + l];
    let cell = layer.z;
    let g = p / cell + vec2f(512.0, 512.0) + layer.xy;
    let id = vec2u(vec2f(wrap(floor(g.x), 1024.0), wrap(floor(g.y), 1024.0)));
    let f = fract(g);
    let h = hash(id.x + hash(id.y + hash(u32(l) + 7u)));
    let h1 = f32(h & 255u) / 255.0;
    let h2 = f32((h >> 8u) & 255u) / 255.0;
    let h3 = f32((h >> 16u) & 255u) / 255.0;
    let h4 = f32(h >> 24u) / 255.0;
    // The near layer's wider discs stay off its cell edges by keeping their centers closer in
    let r = min(max(cell * select(0.09, 0.2, l == 0) * (0.6 + h3 * 0.8), 1.5 / res.y), cell * 0.48);
    let c = clamp(0.5 + select(1.0, 0.4, l == 0) * (0.5 * vec2f(h1, h2) - 0.25 + 0.12 * vec2f(sin(clk2.x + h3 * 6.283), cos(clk2.y + h1 * 6.283))), vec2f(r / cell), vec2f(1.0 - r / cell));
    let k = max(1.0 - length(f - c) * cell / r, 0.0);
    let m = select(k * k * k, k * k * 0.22, l == 0);
    // t × (0.6 + h2), with h2 = n / 255 for an integer n, so the wrapped t / 255 phase scales exactly
    let flicker = 0.55 + 0.45 * sin(clk2.z + f32((h >> 8u) & 255u) * clk2.w + h4 * 40.0);
    // Each mote sits at its layer's distance (layer.w meters) give or take 40%, and the sand hides it past there,
    // eased over ±10% of that distance so one crossing the sand's edge doesn't pop
    let dm = layer.w * (0.6 + 0.8 * f32(hash(h) & 255u) / 255.0);
    let behind = smoothstep(-0.1, 0.1, (dm - tSand) / dm);
    motes += m * flicker * step(select(0.7, 0.82, l == 0), h4) * (1.0 - fl * 0.25) * (1.0 - behind);
  }
  col += moteCol * motes * moteAmt * (0.6 + curtain * 1.5 * (1.0 - abyssMix));

  col = pow(max(aces(col * exposure), vec3f(1e-6)), vec3f(1.0 / 2.2));
  let pix = vec2u(uv * res);
  col += (f32(hash(pix.x + hash(pix.y)) & 255u) / 255.0 - 0.5) / 255.0;
  return vec4f(col, 1.0);
}
`;

export const WGSL = WGSL_COMMON + WGSL_CAUSTIC + WGSL_MAIN;
