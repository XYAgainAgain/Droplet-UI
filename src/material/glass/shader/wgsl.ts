// WGSL sources for the WebGPU lens pass. They mirror glsl.ts function for function and constant for constant, in the same
// order, so a change to one is a mechanical change to the other; only the bindings, the texture row order, and field()'s struct differ
import { FILL_SLOT, JOIN, LENS_VEC4S, MATE_CAP, MATE_SLOT, RIM_SLOT } from './glsl.js';

/** `uLens` is the pack's whole stride as `vec4f`s: the GLSL block, then the draw box at index `LENS_VEC4S`. */
export const WGSL_LENS_VEC4S = LENS_VEC4S + 1;

const LENS_BLOCK = `
@group(1) @binding(0) var<uniform> uLens: array<vec4f, ${WGSL_LENS_VEC4S}>;
`;

export const WGSL_VERTEX = `
fn clipOf(box: vec4f, id: u32) -> vec4f {
  let corner = vec2f(f32(id & 1u), f32(id >> 1u));
  let uv = mix(box.xy, box.zw, corner);
  return vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
}
@vertex fn wholeVertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
  return clipOf(vec4f(0.0, 0.0, 1.0, 1.0), id);
}
`;

// The scene and pass textures hold sRGB-encoded color, row 0 at the top as WebGPU renders it
const INPUT = `
struct Pass { work: vec2f, hasPrev: u32, unused: u32 }
@group(0) @binding(0) var<uniform> uPass: Pass;
@group(0) @binding(1) var uLinear: sampler;
@group(0) @binding(2) var uScene: texture_2d<f32>;
@group(0) @binding(3) var uPrev: texture_2d<f32>;
// GL's gl_FragCoord, row 0 at the bottom, so the blur's seed lands as it does on WebGL2
fn fragCoord(pos: vec4f) -> vec2f { return vec2f(pos.x, uPass.work.y - pos.y); }
fn cssUv(pos: vec4f) -> vec2f { let fc = fragCoord(pos); return vec2f(fc.x / uPass.work.x, 1.0 - fc.y / uPass.work.y); }
fn inputAt(uv: vec2f) -> vec3f {
  var s = textureSampleLevel(uScene, uLinear, uv, 0.0).rgb;
  if (uPass.hasPrev != 0u) {
    let w = textureSampleLevel(uPrev, uLinear, uv, 0.0);
    s = w.rgb + (1.0 - w.a) * s;
  }
  return s;
}
// GLSL's mod(): WGSL's % truncates toward zero
fn glslMod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn toLinear(c: vec3f) -> vec3f { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), c)); }
fn toEncoded(c: vec3f) -> vec3f { return mix(c * 12.92, 1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), c)); }
fn lum(linearRgb: vec3f) -> f32 { return dot(linearRgb, vec3f(0.2126, 0.7152, 0.0722)); }
`;

const LENS_HEAD = `${LENS_BLOCK}${WGSL_VERTEX}`;

export const WGSL_MEAN = `${LENS_HEAD}${INPUT}
@fragment fn main() -> @location(0) vec4f {
  let a = uLens[11];
  let t = uLens[1].xy;
  let inner = uLens[10].zw;
  var sum = 0.0;
  for (var j = 0; j < 6; j++) {
    for (var i = 0; i < 6; i++) {
      var p = (vec2f(f32(i), f32(j)) + 0.5) / 6.0 * 2.0 - 1.0;
      p *= inner;
      sum += lum(toLinear(inputAt(t + vec2f(a.x * p.x + a.y * p.y, a.z * p.x + a.w * p.y))));
    }
  }
  let v = floor(clamp(sum / 36.0, 0.0, 1.0) * 65535.0 + 0.5);
  return vec4f(floor(v / 256.0) / 255.0, glslMod(v, 256.0) / 255.0, 0.0, 1.0);
}`;

// Squircle bezel after amazing-glass (MIT, Ivan Tomac); per-channel dispersion and the smooth-minimum join after
// Liquid Glass Studio (MIT, Charles Yin)
export const WGSL_LENS = `${LENS_HEAD}${INPUT}
@group(2) @binding(0) var uTable: texture_2d<f32>;
@group(2) @binding(1) var uMean: texture_2d<f32>;
const PI = 3.14159265;
const JOIN = ${JOIN.toFixed(1)};
const TIE = 0.01;

@vertex fn boxVertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
  return clipOf(uLens[${LENS_VEC4S}], id);
}

struct Shape { inv: vec4f, center: vec2f, hb: vec2f, r: f32, n: f32, row: i32, perim: f32 }

fn ownShape() -> Shape { return Shape(uLens[0], uLens[1].xy, uLens[2].xy, uLens[2].z, uLens[6].z, i32(uLens[6].w), uLens[7].w); }

fn shapeAt(i: i32) -> Shape {
  if (i == 0) { return ownShape(); }
  let b = ${MATE_SLOT} + 4 * i - 3;
  return Shape(uLens[b], uLens[b + 1].xy, uLens[b + 1].zw, uLens[b + 2].x, uLens[b + 2].y, i32(uLens[b + 2].z), uLens[b + 2].w);
}

fn fillAt(i: i32) -> vec4f {
  if (i == 0) { return uLens[${FILL_SLOT}]; }
  return uLens[${MATE_SLOT} + 4 * i];
}

fn reachOf(sh: Shape, sun: vec2f, css: vec2f) -> f32 {
  if (dot(sun, sun) < 0.5) { return 0.0; }
  let m = sh.inv;
  let det = m.x * m.w - m.y * m.z;
  let u = normalize(vec2f(m.x * sun.x / css.x + m.y * sun.y / css.y, m.z * sun.x / css.x + m.w * sun.y / css.y));
  return max(1.0, length(vec2f(m.w, -m.z) / det * css) * sh.hb.x * abs(u.x) + length(vec2f(-m.y, m.x) / det * css) * sh.hb.y * abs(u.y));
}

var<private> gMerged = false;
var<private> gKeep = 1.0;
var<private> gFill = vec4f(0.0);
var<private> gRim = 0.0;
var<private> gCenter = vec2f(0.0);
var<private> gReach = 0.0;

fn tableAt(sh: Shape, u: f32) -> vec2f {
  let f = floor(u);
  let i0 = i32(glslMod(f, sh.n));
  let i1 = i32(glslMod(f + 1.0, sh.n));
  return mix(textureLoad(uTable, vec2i(i0, sh.row), 0).rg, textureLoad(uTable, vec2i(i1, sh.row), 0).rg, u - f);
}

fn offsetAt(sh: Shape, par: f32) -> f32 {
  let sp = max(sh.perim, 1e-3) / max(sh.n, 1.0);
  let u = par / sp;
  return tableAt(sh, u - tableAt(sh, u).g / sp).r;
}

fn terms(sh: Shape, p: vec2f, s: vec2f, arc: bool) -> array<f32, 5> {
  let hb = sh.hb;
  let r = sh.r;
  let b = max(hb - r, vec2f(0.0));
  let c = clamp(p, -b, b);
  let lx = 2.0 * b.x;
  let ly = 2.0 * b.y;
  let q4 = 0.5 * PI * r;
  var off = vec4f(0.0);
  if (sh.n >= 1.0) {
    off = vec4f(offsetAt(sh, c.x + b.x), offsetAt(sh, lx + q4 + c.y + b.y), offsetAt(sh, lx + 2.0 * q4 + ly + b.x - c.x), offsetAt(sh, 2.0 * lx + 3.0 * q4 + ly + b.y - c.y));
  }
  var t: array<f32, 5>;
  t[0] = -p.y - hb.y - off.x;
  t[1] = p.x - hb.x - off.y;
  t[2] = p.y - hb.y - off.z;
  t[3] = -p.x - hb.x - off.w;
  t[4] = -1e9;
  if (!arc) { return t; }
  let q = p * s - b;
  var a = 0.0;
  if (sh.n >= 1.0) {
    // atan2(0, 0) is not defined to be 0
    var th = 0.0;
    if (length(q) > 1e-6) { th = atan2(q.y * s.y, q.x * s.x); }
    var par: f32;
    if (s.x > 0.0 && s.y < 0.0) { par = lx + (th + 0.5 * PI) * r; }
    else if (s.x > 0.0) { par = lx + q4 + ly + th * r; }
    else if (s.y > 0.0) { par = 2.0 * lx + 2.0 * q4 + ly + (select(th, th + 2.0 * PI, th < -0.5 * PI) - 0.5 * PI) * r; }
    else { par = 2.0 * lx + 3.0 * q4 + 2.0 * ly + (select(th, th - 2.0 * PI, th > 0.5 * PI) + PI) * r; }
    let ends = max(select(off.w, off.y, s.x > 0.0), select(off.x, off.z, s.y > 0.0));
    a = mix(ends, offsetAt(sh, par), smoothstep(0.0, max(0.5 * r, 1e-3), length(q)));
  }
  t[4] = length(q) - r - a;
  return t;
}

fn tinted(c: vec3f) -> vec3f {
  let tint = uLens[4].rgb;
  return c * mix(vec3f(1.0), tint / max(max(tint.r, tint.g), max(tint.b, 1e-3)), uLens[4].w) * uLens[5].y + tint * uLens[5].x;
}

fn bodyAt(sh: Shape, uv: vec2f) -> vec2f {
  let m = sh.inv;
  let o = uv - sh.center;
  return vec2f(m.x * o.x + m.y * o.y, m.z * o.x + m.w * o.y);
}

struct Field { dist: f32, n: vec2f }

fn field(sh: Shape, uv: vec2f, e: vec2f, css: vec2f) -> Field {
  let p = bodyAt(sh, uv);
  let s = vec2f(select(1.0, -1.0, p.x < 0.0), select(1.0, -1.0, p.y < 0.0));
  let q = abs(p) - max(sh.hb - sh.r, vec2f(0.0));
  let corner = q.x > 0.0 && q.y > 0.0;
  var t0 = terms(sh, p, s, corner);
  var tx = terms(sh, bodyAt(sh, uv + vec2f(e.x, 0.0)), s, corner);
  var ty = terms(sh, bodyAt(sh, uv + vec2f(0.0, e.y)), s, corner);
  let d0 = max(max(max(t0[0], t0[1]), max(t0[2], t0[3])), t0[4]);
  let k = 0.5 + 0.5 * max(-d0, 0.0);
  var arcW = 0.0;
  if (corner) { arcW = smoothstep(0.0, max(0.25 * sh.r, 1e-3), min(q.x, q.y)); }
  var gsum = vec2f(0.0);
  var lsum = 0.0;
  var wsum = 0.0;
  for (var i = 0; i < 5; i++) {
    var wi: f32;
    if (i < 4) { wi = exp((t0[i] - d0) / k); } else { wi = arcW * exp((t0[4] - d0) / k); }
    let gi = vec2f(tx[i] - t0[i], ty[i] - t0[i]) / (e * css);
    gsum += wi * gi;
    lsum += wi * length(gi);
    wsum += wi;
  }
  let agree = length(gsum) / max(lsum, 1e-6);
  return Field(d0 / max(lsum / wsum, 1e-4), gsum / max(length(gsum), 1e-6) * smoothstep(0.0, 0.7, agree));
}

fn blurAt(uv: vec2f, radius: vec2f, taps: i32, a0: f32) -> vec3f {
  var acc = inputAt(uv);
  for (var i = 0; i < 12; i++) {
    if (i >= taps) { break; }
    let fi = f32(i) + 0.5;
    let a = a0 + fi * 2.39996323;
    acc += inputAt(uv + sqrt(fi / f32(taps)) * radius * vec2f(cos(a), sin(a)));
  }
  return acc / f32(taps + 1);
}

fn shade(pos: vec4f, uv: vec2f, e: vec2f, css: vec2f, dist: f32, n: vec2f) -> vec4f {
  let cover = clamp(0.5 - dist / (e.x * css.x), 0.0, 1.0);
  if (cover <= 0.0) { return vec4f(0.0); }

  let bezel = uLens[2].w;
  let depth = max(-dist, 0.0);
  var x = 1.0;
  if (bezel > 0.0) { x = clamp(depth / bezel, 0.0, 1.0); }
  let om = 1.0 - x;
  let om4 = om * om * om * om;
  let slope = min(om * om * om * pow(max(1.0 - om4, 1e-4), -0.75), 10.0);
  let N = normalize(vec3f(n * slope * 0.5, 1.0));

  let strength = uLens[3].x;
  let ior = uLens[3].y;
  let disp = uLens[3].z;
  let blur = uLens[3].w / css;
  let taps = i32(uLens[10].x);
  let I = vec3f(0.0, 0.0, -1.0);
  let T = refract(I, N, 1.0 / ior);
  var col: vec3f;
  let a0 = fract(52.9829189 * fract(dot(fragCoord(pos), vec2f(0.06711056, 0.00583715)))) * 6.2831853;
  if (taps > 0) { col = blurAt(uv + T.xy / max(-T.z, 0.25) * strength / css, blur, taps, a0); }
  else { col = inputAt(uv + T.xy / max(-T.z, 0.25) * strength / css); }
  if (disp > 0.0 && taps > 0 && x < 1.0) {
    let Tr = refract(I, N, 1.0 / max(ior - disp, 1.01));
    let Tb = refract(I, N, 1.0 / (ior + disp));
    let wd = 1.0 - smoothstep(0.55, 1.0, x);
    col.r = mix(col.r, blurAt(uv + Tr.xy / max(-Tr.z, 0.25) * strength / css, blur, max(taps / 2, 1), a0).r, wd);
    col.b = mix(col.b, blurAt(uv + Tb.xy / max(-Tb.z, 0.25) * strength / css, blur, max(taps / 2, 1), a0).b, wd);
  }

  let flatten = uLens[6].y;
  if (flatten > 0.0) {
    let m = textureLoad(uMean, vec2i(i32(uLens[10].y), 0), 0);
    let mean = (floor(m.r * 255.0 + 0.5) * 256.0 + floor(m.g * 255.0 + 0.5)) / 65535.0;
    var lin = toLinear(clamp(col, vec3f(0.0), vec3f(1.0)));
    let y = lum(lin);
    let want = mix(y, mean, flatten);
    if (want < y) { lin = lin * (want / max(y, 1e-6)); } else { lin = mix(lin, vec3f(1.0), (want - y) / max(1.0 - y, 1e-6)); }
    col = toEncoded(clamp(lin, vec3f(0.0), vec3f(1.0)));
  }

  if (uLens[12].w > 0.0) { col = clamp(col, uLens[12].rgb, uLens[13].rgb); }

  let tint = uLens[4].rgb;
  col = tinted(col);
  let base = col;

  let Ld = uLens[7].xyz;
  let Lc = uLens[8].rgb;
  let power = uLens[6].x;
  let ambient = uLens[9].w;
  var gain = uLens[13].w;
  if (gMerged) { gain = uLens[13].w * gKeep; }
  let sheen = 1.0 + (Lc - 1.0) * 0.6;
  let curve = 1.0 - smoothstep(0.35, 1.0, x);
  let F0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  let F = F0 + (1.0 - F0) * pow(1.0 - N.z, 5.0);
  col += gain * step(1e-6, uLens[9].y) * sheen * F * uLens[5].w * curve * min(ambient * 0.5 + power * 1.2 * pow(max(dot(reflect(I, N), Ld), 0.0), 3.0), 0.6);
  let H = Ld + vec3f(0.0, 0.0, 1.0);
  var lit = 0.0;
  if (length(H) > 1e-4) { lit = pow(max(dot(N, H / length(H)), 0.0), 80.0); }
  col += gain * Lc * lit * uLens[9].x * curve;
  var sun = vec2f(0.0);
  if (length(Ld.xy) > 1e-3) { sun = normalize(Ld.xy); }
  col += gain * Lc * tint * power * uLens[5].z * om * om * max(dot(N.xy, -sun), 0.0) * 2.6;

  let rimW = uLens[8].w;
  var band = 0.0;
  if (rimW > 0.0) { band = mix(0.6, 1.0, 1.0 - smoothstep(0.0, 0.5 * rimW, depth)) * (1.0 - smoothstep(0.5 * rimW, rimW, depth)); }
  var rel = (uv - uLens[1].xy) * css;
  var reach = uLens[9].z;
  if (gMerged) { rel = uv * css - gCenter; reach = gReach; }
  var facing = 0.39;
  if (reach > 0.0) { facing = 0.15 + 0.85 * pow(clamp(dot(rel, sun) / reach, 0.0, 1.0), 1.5); }
  col = mix(col, sheen, clamp(gain * uLens[9].y * band * facing, 0.0, 1.0));
  if (uLens[12].w > 0.0) { col = min(col, max(base, tinted(uLens[13].rgb))); }
  if (gMerged) {
    col = clamp(col, vec3f(0.0), vec3f(1.0)) * (1.0 - gFill.a) + gFill.rgb;
    var stroke = 0.0;
    if (rimW > 0.0) { stroke = clamp((rimW - depth) / (e.x * css.x) + 0.5, 0.0, 1.0); }
    col = mix(col, sheen, clamp(gRim * gKeep * stroke * facing, 0.0, 1.0));
  }

  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)) * cover, cover);
}

@fragment fn main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = cssUv(pos);
  let css = uLens[1].zw;
  let e = 1.0 / uPass.work;
  let mates = i32(uLens[${MATE_SLOT}].x);
  var f: array<f32, ${MATE_CAP + 1}>;
  var g: array<vec2f, ${MATE_CAP + 1}>;
  var id: array<f32, ${MATE_CAP + 1}>;
  for (var i = 0; i <= ${MATE_CAP}; i++) {
    if (i > mates) { break; }
    let sh = shapeAt(i);
    let fi = field(sh, uv, e, css);
    f[i] = fi.dist;
    g[i] = fi.n;
    id[i] = f32(sh.row);
  }
  if (mates == 0 && uLens[${FILL_SLOT}].a <= 0.0 && uLens[${RIM_SLOT}].x <= 0.0) { return shade(pos, uv, e, css, f[0], g[0]); }
  for (var i = 1; i <= ${MATE_CAP}; i++) {
    if (i > mates) { break; }
    if (select(f[i] < f[0] - 2.0 * TIE, f[i] <= f[0] + TIE, id[i] < id[0])) { return vec4f(0.0); }
  }
  let Ld = uLens[7].xy;
  var sun = vec2f(0.0);
  if (length(Ld) > 1e-3) { sun = normalize(Ld); }
  var dist = 0.0;
  var n = vec2f(0.0);
  var apart = 1.0;
  var done = -1.0;
  for (var r = 0; r <= ${MATE_CAP}; r++) {
    if (r > mates) { break; }
    var j = 0;
    var next = 1e9;
    for (var i = 0; i <= ${MATE_CAP}; i++) {
      if (i <= mates && id[i] > done && id[i] < next) { next = id[i]; j = i; }
    }
    done = next;
    let sh = shapeAt(j);
    let fj = fillAt(j);
    let pj = vec4f(fj.rgb * fj.a, fj.a);
    let rj = uLens[${RIM_SLOT}][j];
    let cj = sh.center * css;
    let qj = reachOf(sh, sun, css);
    if (r == 0) { dist = f[j]; n = g[j]; gFill = pj; gRim = rj; gCenter = cj; gReach = qj; continue; }
    let h = clamp(0.5 + 0.5 * (f[j] - dist) / JOIN, 0.0, 1.0);
    dist = mix(f[j], dist, h) - JOIN * h * (1.0 - h);
    n = mix(g[j], n, h);
    gFill = mix(pj, gFill, h);
    gRim = mix(rj, gRim, h);
    gCenter = mix(cj, gCenter, h);
    gReach = mix(qj, gReach, h);
    apart *= 1.0 - 4.0 * h * (1.0 - h);
  }
  let rimW = max(uLens[8].w, 1.0);
  gKeep = 1.0 - (1.0 - apart) * smoothstep(rimW, 2.0 * rimW + 2.0, max(-dist, 0.0) / max(length(n), 1e-3));
  gMerged = true;
  return shade(pos, uv, e, css, dist, n);
}`;

export const WGSL_COMPOSITE = `${WGSL_VERTEX}${INPUT}
@fragment fn main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return vec4f(inputAt(cssUv(pos)), 1.0);
}`;
