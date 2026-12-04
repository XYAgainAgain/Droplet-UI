// WGSL sources for the WebGPU lens pass. They mirror glsl.ts function for function and constant for constant, in the same
// order, so a change to one is a mechanical change to the other; only the bindings, the texture row order, and field()'s struct differ
import { DARK_FLOOR, DARK_FLOOR_LARGE, LIGHT_CEILING, LIGHT_CEILING_LARGE } from '../fill.js';
import { CORNER_SLOT, FILL_SLOT, GROW, JOIN, LABEL_SLOT, LENS_VEC4S, LIGHT_SLOT, LIMIT_SLOT, MATE_CAP, MATE_SLOT, NORMAL_GAIN, REACH, TEXT_CAP, TEXT_FAR, TEXT_NEAR } from './glsl.js';

/** `uLens` is the pack's whole stride as `vec4f`s: the GLSL block, then the draw box at index `LENS_VEC4S`. */
export const WGSL_LENS_VEC4S = LENS_VEC4S + 1;

const LENS_BLOCK = `
@group(1) @binding(0) var<uniform> uLens: array<vec4f, ${WGSL_LENS_VEC4S}>;
`;

/** WGSL source of the vertex stage that the other three modules include. */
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

/** WGSL module of `createGlassPassGPU()` that writes each lens's mean luminance, which the contrast protection reads. */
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

// The shading in refractedAt() and finish() is adapted from Liquid Glass Studio (MIT, Charles Yin): fragment-main.wgsl and lib/color.wgsl
/** WGSL module of `createGlassPassGPU()` with both stages: `workVertex` and `main`, the work stage, then `boxVertex` and `canvasMain`, the canvas stage, as in glsl.ts. */
export const WGSL_LENS = `${LENS_HEAD}${INPUT}
@group(2) @binding(0) var uTable: texture_2d<f32>;
@group(2) @binding(1) var uMean: texture_2d<f32>;
@group(3) @binding(0) var uRefr: texture_2d<f32>;
const PI = 3.14159265;
const JOIN = ${JOIN.toFixed(4)};
const NORMAL_GAIN = ${NORMAL_GAIN.toFixed(6)};
const TIE = 0.01;

@vertex fn boxVertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
  return clipOf(uLens[${LENS_VEC4S}], id);
}
@vertex fn workVertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
  let box = uLens[${LENS_VEC4S}];
  let grow = ${GROW.toFixed(1)} / uPass.work;
  return clipOf(vec4f(box.xy - grow, box.zw + grow), id);
}

struct Shape { inv: vec4f, center: vec2f, hb: vec2f, r: f32, n: f32, row: i32, perim: f32, turn: vec4f }

fn ownShape() -> Shape { return Shape(uLens[0], uLens[1].xy, uLens[2].xy, uLens[2].z, uLens[6].z, i32(uLens[6].w), uLens[7].w, uLens[${CORNER_SLOT}]); }

fn shapeAt(i: i32) -> Shape {
  if (i == 0) { return ownShape(); }
  let b = ${MATE_SLOT} + 4 * i - 3;
  return Shape(uLens[b], uLens[b + 1].xy, uLens[b + 1].zw, uLens[b + 2].x, uLens[b + 2].y, i32(uLens[b + 2].z), uLens[b + 2].w, uLens[${CORNER_SLOT} + i]);
}

fn fillAt(i: i32) -> vec4f {
  if (i == 0) { return uLens[${FILL_SLOT}]; }
  return uLens[${MATE_SLOT} + 4 * i];
}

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

fn transitionOf(a: f32) -> vec4f {
  if (a < 0.0001) { return vec4f(0.0); }
  let sine = sin(a);
  let d = 2.0 * sin(0.5 * a) * sin(0.5 * a);
  let c = d / tan(a);
  let b = 3.0 * d * d / (2.0 * sine * sine * sine);
  return vec4f(b, c, d, 3.0 * b + c - sine);
}

fn cubicAt(t: f32, k: vec4f) -> vec2f { return vec2f(k.x * (6.0 * t - 3.0 * t * t) + k.y * t * t * t, k.z * t * t * t); }
fn cubicTangent(t: f32, k: vec4f) -> vec2f { return vec2f(6.0 * k.x * (1.0 - t) + 3.0 * k.y * t * t, 3.0 * k.z * t * t); }

fn cubicLength(k: vec4f, t: f32) -> f32 {
  let h = 0.5 * t;
  return h * (0.236926885056189 * (length(cubicTangent(h * 0.093820154061336, k)) + length(cubicTangent(h * 1.906179845938664, k)))
    + 0.478628670499366 * (length(cubicTangent(h * 0.461530689894317, k)) + length(cubicTangent(h * 1.538469310105683, k)))
    + 0.568888888888889 * length(cubicTangent(h, k)));
}

fn boxGap(p: vec2f, k: vec4f) -> f32 {
  let o = max(max(-p, p - vec2f(3.0 * k.x + k.y, k.z)), vec2f(0.0));
  return dot(o, o);
}

fn cubicNearest(p: vec2f, k: vec4f) -> vec3f {
  var low = 0.0;
  var high = 1.0;
  var t = 0.0;
  var best = 1e30;
  var prev = vec2f(0.0);
  for (var i = 0; i < 8; i++) {
    let start = f32(i) / 8.0;
    let next = cubicAt(start + 0.125, k);
    let edge = next - prev;
    let along = clamp(dot(p - prev, edge) / max(dot(edge, edge), 1e-12), 0.0, 1.0);
    let delta = p - (prev + edge * along);
    let dd = dot(delta, delta);
    if (dd < best) { best = dd; t = start + along / 8.0; low = max(0.0, start - 0.125); high = min(1.0, start + 0.25); }
    prev = next;
  }
  for (var i = 0; i < 10; i++) {
    let o = cubicAt(t, k) - p;
    let tg = cubicTangent(t, k);
    let f = dot(o, tg);
    if (f > 0.0) { high = t; } else { low = t; }
    let dv = dot(tg, tg) + dot(o, vec2f(-6.0 * k.x + 6.0 * k.y * t, 6.0 * k.z * t));
    var next = t - f / max(dv, 1e-8);
    if (abs(next - t) < 5e-7) { break; }
    if (next <= low || next >= high || dv <= 0.0) { next = 0.5 * (low + high); }
    t = next;
  }
  let o = p - cubicAt(t, k);
  let tg = cubicTangent(t, k);
  var out3 = vec3f(dot(o, o), o.x * tg.y - o.y * tg.x, t);
  if (dot(p, p) < out3.x) { out3 = vec3f(dot(p, p), -p.y, 0.0); }
  let end = p - vec2f(3.0 * k.x + k.y, k.z);
  if (dot(end, end) < out3.x) { out3 = vec3f(dot(end, end), end.x * k.z - end.y * k.y, 1.0); }
  return out3;
}

struct Corner { kt: vec4f, ks: vec4f, b: vec2f, lt: f32, ls: f32, span: f32, len: f32, circular: bool }

fn cornerOf(sh: Shape) -> Corner {
  if (sh.turn.x <= 0.0 && sh.turn.y <= 0.0) { return Corner(vec4f(0.0), vec4f(0.0), max(sh.hb - sh.r, vec2f(0.0)), 0.0, 0.0, 0.5 * PI, 0.5 * PI * sh.r, true); }
  let kt = transitionOf(sh.turn.x);
  let ks = transitionOf(sh.turn.y);
  let span = max(0.5 * PI - sh.turn.x - sh.turn.y, 0.0);
  let b = max(sh.hb - sh.r * (1.0 + vec2f(kt.w, ks.w)), vec2f(0.0));
  return Corner(kt, ks, b, sh.turn.z, sh.turn.w, span, sh.r * (sh.turn.z + span + sh.turn.w), false);
}

fn cornerAt(sh: Shape, cn: Corner, a: vec2f) -> vec4f {
  let r = sh.r;
  let pp = a / r;
  let h = sh.hb / r;
  let st = cn.b / r;
  var o = vec2f(pp.x - clamp(pp.x, 0.0, st.x), pp.y - h.y);
  var best = dot(o, o);
  var sg = o.y;
  var sp = 0.0;
  var nn = vec2f(0.0, 1.0);
  o = vec2f(pp.x - h.x, pp.y - clamp(pp.y, 0.0, st.y));
  if (dot(o, o) < best) { best = dot(o, o); sg = o.x; sp = cn.len; nn = vec2f(1.0, 0.0); }
  let rad = pp - (h - 1.0);
  let to = 0.5 * PI - sh.turn.x;
  let sn = vec2f(cos(sh.turn.y), sin(sh.turn.y));
  let tn = vec2f(cos(to), sin(to));
  var cp = sn;
  if (length(rad) > 1e-12) { cp = rad / length(rad); }
  if (sn.x * rad.y - sn.y * rad.x < 0.0) { cp = sn; }
  else if (rad.x * tn.y - rad.y * tn.x < 0.0) { cp = tn; }
  o = rad - cp;
  if (dot(o, o) < best) { best = dot(o, o); sg = dot(o, cp); sp = r * (cn.lt + clamp(to - atan2(cp.y, cp.x), 0.0, cn.span)); nn = cp; }
  // Both cubics, as nearest() tests them: a ray between them splits their regions only when the two turns match
  for (var side = 0; side < 2; side++) {
    let top = side == 0;
    let k = select(cn.ks, cn.kt, top);
    let q = select(vec2f(pp.y - st.y, h.x - pp.x), vec2f(pp.x - st.x, h.y - pp.y), top);
    if (k.z > 0.0 && boxGap(q, k) < best) {
      let hit = cubicNearest(q, k);
      let tg = normalize(cubicTangent(hit.z, k));
      let run = r * cubicLength(k, hit.z);
      if (hit.x < best) { best = hit.x; sg = hit.y; sp = select(cn.len - run, run, top); nn = select(tg, tg.yx, top); }
    }
  }
  return vec4f(sqrt(max(best, 0.0)) * select(1.0, -1.0, sg < 0.0) * r, sp, nn);
}

fn terms(sh: Shape, cn: Corner, p: vec2f, s: vec2f, arc: bool, hit: vec4f, at: vec2f) -> array<f32, 5> {
  let hb = sh.hb;
  let r = sh.r;
  let b = cn.b;
  let c = clamp(p, -b, b);
  let lx = 2.0 * b.x;
  let ly = 2.0 * b.y;
  let q4 = cn.len;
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
  if (!cn.circular) {
    let d = (p - at) * s;
    let dist = hit.x + dot(d, hit.zw);
    let along = clamp(hit.y + dot(d, vec2f(hit.w, -hit.z)), 0.0, q4);
    var unblended = 0.0;
    if (sh.n >= 1.0) {
      var par: f32;
      if (s.x > 0.0 && s.y < 0.0) { par = lx + along; }
      else if (s.x > 0.0) { par = lx + q4 + ly + q4 - along; }
      else if (s.y > 0.0) { par = 2.0 * lx + 2.0 * q4 + ly + along; }
      else { par = 2.0 * lx + 3.0 * q4 + 2.0 * ly + q4 - along; }
      let ends = max(select(off.w, off.y, s.x > 0.0), select(off.x, off.z, s.y > 0.0));
      unblended = offsetAt(sh, par);
      a = mix(ends, unblended, smoothstep(0.0, max(0.5 * r, 1e-3), r + dist));
    }
    // As in glsl.ts, each adjacent plane takes the corner at the table's offset where it is lower
    t[4] = dist - a;
    let clip = dist - unblended;
    if (s.y < 0.0) { t[0] = min(t[0], clip); } else { t[2] = min(t[2], clip); }
    if (s.x > 0.0) { t[1] = min(t[1], clip); } else { t[3] = min(t[3], clip); }
    return t;
  }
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

fn textGap(box: vec4f, p: vec2f) -> f32 { return length(max(max(box.xy - p, p - box.zw), vec2f(0.0))); }

fn textAt(i: i32, sh: Shape, p: vec2f) -> vec2f {
  if (uLens[${LIMIT_SLOT}][i] == 0.0 || textGap(uLens[${LABEL_SLOT} + i], p) >= ${TEXT_FAR.toFixed(1)}) { return vec2f(0.0); }
  let at = i32(sh.n);
  let count = textureLoad(uTable, vec2i(at, sh.row), 0).r;
  var s = vec2f(0.0);
  for (var k = 0; k < ${TEXT_CAP}; k++) {
    if (f32(k) >= count) { break; }
    let t = at + 1 + 3 * k;
    let box = vec4f(textureLoad(uTable, vec2i(t, sh.row), 0).rg, textureLoad(uTable, vec2i(t + 1, sh.row), 0).rg);
    let kind = textureLoad(uTable, vec2i(t + 2, sh.row), 0).rg;
    if (kind.y != 0.0) { continue; }
    let w = 1.0 - smoothstep(${TEXT_NEAR.toFixed(1)}, ${TEXT_FAR.toFixed(1)}, textGap(box, p));
    if (kind.x > 0.5) { s.y = max(s.y, w); } else { s.x = max(s.x, w); }
  }
  return s;
}

fn largeLimit(k: f32) -> f32 {
  if (k > 0.0) { return ${LIGHT_CEILING_LARGE.toFixed(6)}; }
  if (k < 0.0) { return -${DARK_FLOOR_LARGE.toFixed(6)}; }
  return 0.0;
}

fn addGuard(g0: vec4f, limit: f32, share: f32) -> vec4f {
  var g = g0;
  if (share <= 0.0 || limit == 0.0) { return g; }
  if (limit > 0.0 && (share > g.z || (share == g.z && limit < g.x))) { g.x = limit; g.z = share; }
  if (limit < 0.0 && (share > g.w || (share == g.w && -limit > g.y))) { g.y = -limit; g.w = share; }
  return g;
}

// Mirrors textGuard() in glsl.ts
fn textGuard(i: i32, sh: Shape, p: vec2f) -> vec4f {
  var g = vec4f(0.0);
  if (uLens[${LIMIT_SLOT}][i] == 0.0 || textGap(uLens[${LABEL_SLOT} + i], p) >= ${TEXT_FAR.toFixed(1)}) { return g; }
  let at = i32(sh.n);
  let count = textureLoad(uTable, vec2i(at, sh.row), 0).r;
  for (var k = 0; k < ${TEXT_CAP}; k++) {
    if (f32(k) >= count) { break; }
    let t = at + 1 + 3 * k;
    let kind = textureLoad(uTable, vec2i(t + 2, sh.row), 0).rg;
    if (kind.y == 0.0) { continue; }
    let box = vec4f(textureLoad(uTable, vec2i(t, sh.row), 0).rg, textureLoad(uTable, vec2i(t + 1, sh.row), 0).rg);
    let w = 1.0 - smoothstep(${TEXT_NEAR.toFixed(1)}, ${TEXT_FAR.toFixed(1)}, textGap(box, p));
    var limit = -select(${DARK_FLOOR.toFixed(6)}, ${DARK_FLOOR_LARGE.toFixed(6)}, kind.x > 0.5);
    if (kind.y > 0.0) { limit = select(${LIGHT_CEILING.toFixed(6)}, ${LIGHT_CEILING_LARGE.toFixed(6)}, kind.x > 0.5); }
    g = addGuard(g, limit, w);
  }
  return g;
}

fn tinted(c: vec3f) -> vec3f {
  return mix(c, uLens[4].rgb, clamp(uLens[4].w * 0.8 + uLens[5].x, 0.0, 1.0));
}

fn bodyAt(sh: Shape, uv: vec2f) -> vec2f {
  let m = sh.inv;
  let o = uv - sh.center;
  return vec2f(m.x * o.x + m.y * o.y, m.z * o.x + m.w * o.y);
}

struct Field { dist: f32, n: vec2f }

fn field(sh: Shape, uv: vec2f, e: vec2f, css: vec2f) -> Field {
  let cn = cornerOf(sh);
  let p = bodyAt(sh, uv);
  let s = vec2f(select(1.0, -1.0, p.x < 0.0), select(1.0, -1.0, p.y < 0.0));
  let q = abs(p) - cn.b;
  let corner = q.x > 0.0 && q.y > 0.0;
  var hit = vec4f(0.0);
  if (corner && !cn.circular) { hit = cornerAt(sh, cn, p * s); }
  var t0 = terms(sh, cn, p, s, corner, hit, p);
  var tx = terms(sh, cn, bodyAt(sh, uv + vec2f(e.x, 0.0)), s, corner, hit, p);
  var ty = terms(sh, cn, bodyAt(sh, uv + vec2f(0.0, e.y)), s, corner, hit, p);
  let d0 = max(max(max(t0[0], t0[1]), max(t0[2], t0[3])), t0[4]);
  let k = 0.5 + 0.5 * max(-d0, 0.0);
  var arcW = 0.0;
  if (corner) { arcW = smoothstep(0.0, max(0.25 * sh.r, 1e-3), min(q.x, q.y)); }
  if (!cn.circular) { arcW *= 1.0 - smoothstep(0.5 * sh.r, sh.r, -t0[4]); }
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
  return Field(d0 / max(lsum / wsum, 1e-4), gsum / max(length(gsum), 1e-6) * sin(0.5 * PI * min(agree / 0.7, 1.0)));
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

fn uncompand(a: f32) -> f32 { if (a > 0.04045) { return pow((a + 0.055) / 1.055, 2.4); } return a / 12.92; }
fn compand(a: f32) -> f32 { if (a <= 0.0031308) { return 12.92 * a; } return 1.055 * pow(max(a, 0.0), 0.41666666666) - 0.055; }
fn labF(x: f32) -> f32 { if (x > 0.00885645167) { return pow(x, 0.333333333); } return 7.78703703704 * x + 0.13793103448; }
fn labInverse(x: f32) -> f32 { if (x > 0.206897) { return x * x * x; } return 0.12841854934 * (x - 0.137931034); }
const D65 = vec3f(0.95045592705, 1.0, 1.08905775076);

fn srgbToLch(c: vec3f) -> vec3f {
  let rgb = vec3f(uncompand(c.r), uncompand(c.g), uncompand(c.b));
  let xyz = vec3f(dot(rgb, vec3f(0.4124, 0.3576, 0.1805)), dot(rgb, vec3f(0.2126, 0.7152, 0.0722)), dot(rgb, vec3f(0.0193, 0.1192, 0.9505)));
  let f = vec3f(labF(xyz.x / D65.x), labF(xyz.y / D65.y), labF(xyz.z / D65.z));
  let lab = vec3f(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
  let chroma = length(lab.yz);
  var hue = 0.0;
  if (chroma > 1e-6) { hue = atan2(lab.z, lab.y) * 57.2957795131; }
  return vec3f(lab.x, chroma, hue);
}

fn lchToSrgb(lch: vec3f) -> vec3f {
  let lab = vec3f(lch.x, lch.y * cos(lch.z * 0.01745329251), lch.y * sin(lch.z * 0.01745329251));
  let w = (lab.x + 16.0) / 116.0;
  let xyz = D65 * vec3f(labInverse(w + lab.y / 500.0), labInverse(w), labInverse(w - lab.z / 200.0));
  let rgb = vec3f(dot(xyz, vec3f(3.2406255, -1.537208, -0.4986286)), dot(xyz, vec3f(-0.9689307, 1.8757561, 0.0415175)), dot(xyz, vec3f(0.0557101, -0.2040211, 1.0569959)));
  return vec3f(compand(rgb.r), compand(rgb.g), compand(rgb.b));
}

fn edgeReach(dist: f32, range: f32, hardness: f32) -> f32 {
  return clamp(pow(max(1.0 + dist / 1500.0 * pow(500.0 / range, 2.0) + hardness, 0.0), 5.0), 0.0, 1.0);
}

fn dispersed(uv: vec2f, off: vec2f, css: vec2f, spread: f32) -> vec3f {
  if (dot(off, off) < 1e-8) { return inputAt(uv); }
  if (spread <= 0.0) { return inputAt(uv + off / css); }
  return vec3f(inputAt(uv + off * (1.0 + 0.02 * spread) / css).r, inputAt(uv + off / css).g, inputAt(uv + off * (1.0 - 0.02 * spread) / css).b);
}

// Mirrors blurDispersed in glsl.ts
fn blurDispersed(uv: vec2f, off: vec2f, css: vec2f, spread: f32, blur: vec2f, taps: i32, a0: f32) -> vec3f {
  let g = blurAt(uv + off / css, blur, taps, a0);
  if (spread <= 0.0) { return g; }
  return vec3f(blurAt(uv + off * (1.0 + 0.02 * spread) / css, blur, taps, a0).r, g.g, blurAt(uv + off * (1.0 - 0.02 * spread) / css, blur, taps, a0).b);
}

fn refractedAt(pos: vec4f, uv: vec2f, css: vec2f, dist: f32, n: vec2f, share: f32) -> vec3f {
  let thickness = uLens[2].w;
  let depth = max(-dist, 0.0);
  let ior = uLens[3].y;
  var edge = 0.0;
  if (thickness > 0.0 && depth < thickness) {
    let ti = asin(clamp(pow(1.0 - depth / thickness, 2.0), -1.0, 1.0));
    let tt = asin(clamp(sin(ti) / ior, -1.0, 1.0));
    edge = -tan(tt - ti);
  }

  let blur = uLens[3].w / css;
  let taps = i32(uLens[10].x);
  let a0 = fract(52.9829189 * fract(dot(fragCoord(pos), vec2f(0.06711056, 0.00583715)))) * 6.2831853;
  var col: vec3f;
  if (edge > 0.0) {
    let off = -n * edge * uLens[3].x;
    col = dispersed(uv, off, css, uLens[3].z);
    if (taps > 0) { col = mix(col, blurDispersed(uv, off, css, uLens[3].z, blur, taps, a0), mix(depth / thickness, 1.0, uLens[5].y)); }
  } else if (taps > 0) {
    col = blurAt(uv, blur, taps, a0);
  } else {
    col = inputAt(uv);
  }

  let flatten = uLens[6].y * share;
  if (flatten > 0.0) {
    let m = textureLoad(uMean, vec2i(i32(uLens[10].y), 0), 0);
    let mean = (floor(m.r * 255.0 + 0.5) * 256.0 + floor(m.g * 255.0 + 0.5)) / 65535.0;
    var lin = toLinear(clamp(col, vec3f(0.0), vec3f(1.0)));
    let y = lum(lin);
    let want = mix(y, mean, flatten);
    if (want < y) { lin = lin * (want / max(y, 1e-6)); } else { lin = mix(lin, vec3f(1.0), (want - y) / max(1.0 - y, 1e-6)); }
    col = toEncoded(clamp(lin, vec3f(0.0), vec3f(1.0)));
  }

  if (uLens[12].w > 0.0) { col = mix(col, clamp(col, uLens[12].rgb, uLens[13].rgb), share); }
  return col;
}

fn finish(refracted: vec3f, cover: f32, dist: f32, n: vec2f, fill: vec4f, light: f32, opacity: f32, guard: vec4f, label: f32) -> vec4f {
  let tint = uLens[4].rgb;
  let tintMix = uLens[4].w * 0.5;
  var col = tinted(refracted);
  col = clamp(col, vec3f(0.0), vec3f(1.0)) * (1.0 - fill.a) + fill.rgb;
  let base = col;

  let weight = length(n) * NORMAL_GAIN * light;
  if (weight > 0.0) {
    let fresnel = uLens[5].z;
    let near = edgeReach(dist, uLens[8].x, uLens[8].y);
    if (near * fresnel > 0.0) {
      var lift = srgbToLch(mix(vec3f(1.0), tint, tintMix));
      lift.x = clamp(lift.x + 20.0 * near * fresnel, 0.0, 100.0);
      col = mix(col, lchToSrgb(lift), min(near * fresnel * 0.7 * weight, 1.0));
    }

    let c = dot(n / max(length(n), 1e-8), uLens[7].xy);
    var aim = c * c * 1.2 * select(1.0, uLens[9].y, c < 0.0) * uLens[5].w;
    if (aim > 0.0) { aim = clamp(pow(aim, 0.1 + uLens[9].x * 2.0), 0.0, 1.0); } else { aim = 0.0; }
    let glare = aim * edgeReach(dist, uLens[8].z, uLens[8].w);
    if (glare > 0.0) {
      var shine = srgbToLch(mix(refracted, tint, tintMix));
      shine.x = clamp(shine.x + 150.0 * glare, 0.0, 120.0);
      shine.y += 30.0 * glare;
      col = mix(col, lchToSrgb(shine), min(glare * weight, 1.0));
    }
  }

  // Mirrors the ink guard in glsl.ts
  let lo = clamp(tinted(uLens[12].rgb), vec3f(0.0), vec3f(1.0)) * (1.0 - fill.a) + fill.rgb;
  if (uLens[12].w > 0.0 && label > 0.0) {
    let hi = clamp(tinted(uLens[13].rgb), vec3f(0.0), vec3f(1.0)) * (1.0 - fill.a) + fill.rgb;
    col = mix(col, clamp(col, min(base, lo), max(base, hi)), label);
  }
  if (guard.z > 0.0) {
    let lin = toLinear(clamp(select(col, max(col, min(base, lo)), uLens[12].w > 0.0), vec3f(0.0), vec3f(1.0)));
    let y = lum(lin);
    var under = toEncoded(lin);
    if (y > guard.x) { under = toEncoded(lin * (guard.x / y)); }
    col = mix(col, under, guard.z);
  }
  if (guard.w > 0.0) {
    let lin = toLinear(clamp(select(col, max(col, min(base, lo)), uLens[12].w > 0.0), vec3f(0.0), vec3f(1.0)));
    let y = lum(lin);
    var over = toEncoded(lin);
    if (y < guard.y) { over = toEncoded(mix(lin, vec3f(1.0), (guard.y - y) / max(1.0 - y, 1e-6))); }
    col = mix(col, over, guard.w);
  }

  let alpha = cover * opacity;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)) * alpha, alpha);
}

struct Merged { dist: f32, n: vec2f, fill: vec4f, light: f32, opacity: f32, guard: vec4f, label: f32, share: f32, owned: bool }

fn merged(uv: vec2f, e: vec2f, css: vec2f) -> Merged {
  var none: Merged;
  let count = uLens[${MATE_SLOT}].x;
  var mates = i32(abs(count));
  var f: array<f32, ${MATE_CAP + 1}>;
  var g: array<vec2f, ${MATE_CAP + 1}>;
  var id: array<f32, ${MATE_CAP + 1}>;
  var txt: array<vec2f, ${MATE_CAP + 1}>;
  var flip: array<vec4f, ${MATE_CAP + 1}>;
  for (var i = 0; i <= ${MATE_CAP}; i++) {
    if (i > mates) { break; }
    let sh = shapeAt(i);
    let fi = field(sh, uv, e, css);
    f[i] = fi.dist;
    g[i] = fi.n;
    id[i] = f32(sh.row);
    let at = bodyAt(sh, uv);
    txt[i] = textAt(i, sh, at);
    flip[i] = textGuard(i, sh, at);
  }
  // As in glsl.ts, a bridge keeps its shape inside itself
  if (count < 0.0 && f[0] < 0.0) { mates = 0; }
  for (var i = 1; i <= ${MATE_CAP}; i++) {
    if (i > mates) { break; }
    if (select(f[i] < f[0] - 2.0 * TIE, f[i] <= f[0] + TIE, id[i] < id[0])) { return none; }
  }
  var dist = 0.0;
  var n = vec2f(0.0);
  var fill = vec4f(0.0);
  var light = 0.0;
  var opacity = 1.0;
  var label = 0.0;
  var share = 0.0;
  var guard = vec4f(0.0);
  var done = -1.0;
  for (var r = 0; r <= ${MATE_CAP}; r++) {
    if (r > mates) { break; }
    var j = 0;
    var next = 1e9;
    for (var i = 0; i <= ${MATE_CAP}; i++) {
      if (i <= mates && id[i] > done && id[i] < next) { next = id[i]; j = i; }
    }
    done = next;
    let fj = fillAt(j);
    let sj = txt[j];
    let pj = vec4f(fj.rgb * fj.a, fj.a);
    let lj = uLens[${LIGHT_SLOT}][j];
    let oj = select(uLens[${MATE_SLOT}][j], uLens[7].z, j == 0);
    // As in glsl.ts, the text's shares by max
    let kj = uLens[${LIMIT_SLOT}][j];
    let ij = select(kj, 0.0, kj > 1.0);
    guard = addGuard(addGuard(guard, ij, sj.x), largeLimit(ij), sj.y);
    label = max(label, select(0.0, max(sj.x, sj.y), kj > 1.0));
    let fl = flip[j];
    guard = addGuard(addGuard(guard, fl.x, fl.z), -fl.y, fl.w);
    share = max(share, max(max(sj.x, sj.y), max(fl.z, fl.w)));
    if (r == 0) { dist = f[j]; n = g[j]; fill = pj; light = lj; opacity = oj; continue; }
    let h = clamp(0.5 + 0.5 * (f[j] - dist) / JOIN, 0.0, 1.0);
    dist = mix(f[j], dist, h) - JOIN * h * (1.0 - h);
    n = mix(g[j], n, h);
    fill = mix(pj, fill, h);
    light = mix(lj, light, h);
    opacity = mix(oj, opacity, h);
  }
  // As in glsl.ts, the larger share's ink rules alone, the owner's on a tie
  if (guard.z > 0.0 && guard.w > 0.0) {
    if (guard.z > guard.w || (guard.z == guard.w && uLens[${LIMIT_SLOT}].x >= 0.0)) { guard.w = 0.0; } else { guard.z = 0.0; }
  }
  return Merged(dist, n, fill, light, opacity, guard, label, share, true);
}

fn lensCss() -> vec2f { return uLens[1].zw; }

// Mirrors main() in glsl.ts without CANVAS
@fragment fn main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = cssUv(pos);
  let css = lensCss();
  let e = 1.0 / uPass.work;
  let m = merged(uv, e, css);
  var valid = 0.0;
  if (m.owned) { valid = clamp(${REACH.toFixed(1)} - m.dist / (e.x * css.x), 0.0, 1.0); }
  if (valid <= 0.0) { return vec4f(0.0); }
  return vec4f(refractedAt(pos, uv, css, m.dist, m.n, m.share) * valid, valid);
}

// Mirrors main() in glsl.ts with CANVAS
@fragment fn canvasMain(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = cssUv(pos);
  let css = lensCss();
  let e = 1.0 / uPass.work;
  let m = merged(uv, e, css);
  let cover = clamp(0.5 - m.dist / (e.x * css.x), 0.0, 1.0);
  let r = textureSampleLevel(uRefr, uLinear, uv, 0.0);
  if (!m.owned || cover <= 0.0 || r.a <= 0.0) { return vec4f(0.0); }
  return finish(r.rgb / r.a, cover, m.dist, m.n, m.fill, m.light, m.opacity, m.guard, m.label);
}`;

/** WGSL module of `createGlassPassGPU()` that copies the scene into the target, with alpha 1. */
export const WGSL_COMPOSITE = `${WGSL_VERTEX}${INPUT}
@fragment fn main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return vec4f(inputAt(cssUv(pos)), 1.0);
}`;
