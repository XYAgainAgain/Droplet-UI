// GLSL ES 3.00 sources for the WebGL2 lens pass; pack.ts writes every uniform they read. Mirrored by wgsl.ts
// The shading in refractedAt() and finish() is adapted from Liquid Glass Studio (MIT, Charles Yin): fragment-main.glsl and lib/color.glsl

import { DARK_FLOOR, DARK_FLOOR_LARGE, LIGHT_CEILING, LIGHT_CEILING_LARGE } from '../fill.js';
import { NORMAL_GAIN, REFERENCE_HEIGHT } from './reference.js';

export { NORMAL_GAIN, REFERENCE_HEIGHT };

/** `vec4`s in `uLens`; pack.test.ts lists each slot. */
export const LENS_VEC4S = 38;

/** Mates per packed lens. */
export const MATE_CAP = 3;

/** The smooth minimum's join radius `k`, CSS px: the Studio's `mergeRate` 0.05 of the reference height. */
export const JOIN = 0.05 * REFERENCE_HEIGHT;

/** The `uLens` slot that holds the mate count, then each mate's host opacity; the mates follow it. */
export const MATE_SLOT = 14;

/** The `uLens` slot of the fill a host left to the lens: sRGB-encoded color, then alpha. */
export const FILL_SLOT = 27;

/** The `uLens` slot of the light scales of the glare and Fresnel a host left to the lens: the lens's, then each mate's. */
export const LIGHT_SLOT = 28;

/** The `uLens` slot of each member's ink limit on protected glass, the lens's then each mate's: light ink's luminance ceiling, minus dark ink's floor, `NO_INK` with no ink known, or 0 unprotected. */
export const LIMIT_SLOT = 29;

/** The limit of a protected member whose ink is not known yet; above any ceiling, so the shaders can tell it apart. */
export const NO_INK = 2;

/** The `uLens` slots of each member's corners, the lens's then each mate's: the top and side transitions' turns in radians (0 for a circular arc), then their unit-radius lengths. */
export const CORNER_SLOT = 30;

/** The `uLens` slots of the union of each member's text boxes in body px, min x and y, then max x and y: the lens's, then each mate's. */
export const LABEL_SLOT = 34;

/** Off: no pixel in a text box moves toward an ink limit, on the lens or the canvas; the text's ink and shadow are the levers. The pack withholds the ink limit, so the shaders keep every read and binding. */
export const TEXT_HELP = false;

/** Text boxes per outline in the lens table. */
export const TEXT_CAP = 12;

/** CSS px past a text box where its protection starts to fade, then where it ends. */
export const TEXT_NEAR = 2;
export const TEXT_FAR = 6;

/** Work texels the work stage's quad reaches past the draw box, so the canvas stage's filtered reads near the rim find refracted texels. */
export const GROW = 2;

/** Work texels past the rim over which the refracted output stays valid, at full weight to 1.5 texels. */
export const REACH = 2.5;

/** GLSL ES 3.00 source: the vertex stage of every program in `createGlassPass()`. */
export const GLSL_VERTEX = `#version 300 es
// Clip space from a box in CSS uv, x right and y down, grown by uGrow texels of uWork
uniform vec4 uBox;
uniform vec2 uWork;
uniform float uGrow;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 grow = uGrow / uWork;
  vec2 uv = mix(uBox.xy - grow, uBox.zw + grow, corner);
  gl_Position = vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
}`;

// The scene and pass textures hold sRGB-encoded color, row 0 at the bottom as a framebuffer renders it
const INPUT = `
uniform sampler2D uScene;
uniform sampler2D uPrev;
uniform bool uHasPrev;
uniform bool uSceneFlip;
uniform vec2 uWork;
vec2 cssUv() { return vec2(gl_FragCoord.x / uWork.x, 1.0 - gl_FragCoord.y / uWork.y); }
vec3 inputAt(vec2 uv) {
  vec3 s = texture(uScene, uSceneFlip ? uv : vec2(uv.x, 1.0 - uv.y)).rgb;
  if (uHasPrev) {
    vec4 w = texture(uPrev, vec2(uv.x, 1.0 - uv.y));
    s = w.rgb + (1.0 - w.a) * s;
  }
  return s;
}
// Mirrors linear() and luminance() in utilities/color.ts
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toEncoded(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float lum(vec3 linearRgb) { return dot(linearRgb, vec3(0.2126, 0.7152, 0.0722)); }
`;

const LENS_HEAD = `precision highp float;
precision highp int;
uniform vec4 uLens[${LENS_VEC4S}];
uniform highp sampler2D uTable;
uniform highp sampler2D uMean;
`;

/** GLSL ES 3.00 source: the fragment stage that writes each lens's mean luminance, which the contrast protection reads. */
export const GLSL_MEAN = `#version 300 es
${LENS_HEAD}${INPUT}
out vec4 outColor;
// One texel per lens: the mean luminance of the flat top, 16 bits across red and green
void main() {
  vec4 a = uLens[11];
  vec2 t = uLens[1].xy;
  vec2 inner = uLens[10].zw;
  float sum = 0.0;
  for (int j = 0; j < 6; j++) {
    for (int i = 0; i < 6; i++) {
      vec2 p = (vec2(float(i), float(j)) + 0.5) / 6.0 * 2.0 - 1.0;
      p *= inner;
      sum += lum(toLinear(inputAt(t + vec2(a.x * p.x + a.y * p.y, a.z * p.x + a.w * p.y))));
    }
  }
  float v = floor(clamp(sum / 36.0, 0.0, 1.0) * 65535.0 + 0.5);
  outColor = vec4(floor(v / 256.0) / 255.0, mod(v, 256.0) / 255.0, 0.0, 1.0);
}`;

// One source for both stages: CANVAS builds the canvas stage
const LENS = `${LENS_HEAD}${INPUT}
#ifdef CANVAS
// The work stage's refracted output, premultiplied by its validity
uniform sampler2D uRefr;
#endif
out vec4 outColor;
const float PI = 3.14159265;
const float JOIN = ${JOIN.toFixed(4)};
const float NORMAL_GAIN = ${NORMAL_GAIN.toFixed(6)};
// CSS px between two members' fields that still counts as a tie
const float TIE = 0.01;

// The inverse map and center in canvas uv, the half sizes and radius in body px, the table's samples, row, and perimeter,
// and the corners' turns and lengths
struct Shape { vec4 inv; vec2 center; vec2 hb; float r; float n; int row; float perim; vec4 turn; };

Shape ownShape() { return Shape(uLens[0], uLens[1].xy, uLens[2].xy, uLens[2].z, uLens[6].z, int(uLens[6].w), uLens[7].w, uLens[${CORNER_SLOT}]); }

// The lens at 0, then its mates
Shape shapeAt(int i) {
  if (i == 0) return ownShape();
  int b = ${MATE_SLOT} + 4 * i - 3;
  return Shape(uLens[b], uLens[b + 1].xy, uLens[b + 1].zw, uLens[b + 2].x, uLens[b + 2].y, int(uLens[b + 2].z), uLens[b + 2].w, uLens[${CORNER_SLOT} + i]);
}

vec4 fillAt(int i) { return i == 0 ? uLens[${FILL_SLOT}] : uLens[${MATE_SLOT} + 4 * i]; }

vec2 tableAt(Shape sh, float u) {
  float f = floor(u);
  int i0 = int(mod(f, sh.n));
  int i1 = int(mod(f + 1.0, sh.n));
  return mix(texelFetch(uTable, ivec2(i0, sh.row), 0).rg, texelFetch(uTable, ivec2(i1, sh.row), 0).rg, u - f);
}

// The table's normal offset at perimeter px par, read where the tangent offset carries that point from
float offsetAt(Shape sh, float par) {
  float sp = max(sh.perim, 1e-3) / max(sh.n, 1.0);
  float u = par / sp;
  return tableAt(sh, u - tableAt(sh, u).g / sp).r;
}

// Mirrors core/corner.ts: the transition cubic of a turn, its arc length, and its nearest point, from Liquid Glass Studio's lib/sdf.wgsl
vec4 transitionOf(float a) {
  if (a < 0.0001) return vec4(0.0);
  float sine = sin(a);
  float d = 2.0 * sin(0.5 * a) * sin(0.5 * a);
  float c = d / tan(a);
  float b = 3.0 * d * d / (2.0 * sine * sine * sine);
  return vec4(b, c, d, 3.0 * b + c - sine);
}

vec2 cubicAt(float t, vec4 k) { return vec2(k.x * (6.0 * t - 3.0 * t * t) + k.y * t * t * t, k.z * t * t * t); }
vec2 cubicTangent(float t, vec4 k) { return vec2(6.0 * k.x * (1.0 - t) + 3.0 * k.y * t * t, 3.0 * k.z * t * t); }

// Gauss–Legendre with 5 nodes, as transitionLength() integrates it
float cubicLength(vec4 k, float t) {
  float h = 0.5 * t;
  return h * (0.236926885056189 * (length(cubicTangent(h * 0.093820154061336, k)) + length(cubicTangent(h * 1.906179845938664, k)))
    + 0.478628670499366 * (length(cubicTangent(h * 0.461530689894317, k)) + length(cubicTangent(h * 1.538469310105683, k)))
    + 0.568888888888889 * length(cubicTangent(h, k)));
}

float boxGap(vec2 p, vec4 k) {
  vec2 o = max(max(-p, p - vec2(3.0 * k.x + k.y, k.z)), 0.0);
  return dot(o, o);
}

// Squared distance, outward signed projection, and t, in the cubic's frame: along the side, then inward
vec3 cubicNearest(vec2 p, vec4 k) {
  float low = 0.0, high = 1.0, t = 0.0, best = 1e30;
  vec2 prev = vec2(0.0);
  for (int i = 0; i < 8; i++) {
    float start = float(i) / 8.0;
    vec2 next = cubicAt(start + 0.125, k);
    vec2 edge = next - prev;
    float along = clamp(dot(p - prev, edge) / max(dot(edge, edge), 1e-12), 0.0, 1.0);
    vec2 delta = p - (prev + edge * along);
    float dd = dot(delta, delta);
    if (dd < best) { best = dd; t = start + along / 8.0; low = max(0.0, start - 0.125); high = min(1.0, start + 0.25); }
    prev = next;
  }
  for (int i = 0; i < 10; i++) {
    vec2 o = cubicAt(t, k) - p;
    vec2 tg = cubicTangent(t, k);
    float f = dot(o, tg);
    if (f > 0.0) high = t; else low = t;
    float dv = dot(tg, tg) + dot(o, vec2(-6.0 * k.x + 6.0 * k.y * t, 6.0 * k.z * t));
    float next = t - f / max(dv, 1e-8);
    if (abs(next - t) < 5e-7) break;
    if (next <= low || next >= high || dv <= 0.0) next = 0.5 * (low + high);
    t = next;
  }
  vec2 o = p - cubicAt(t, k);
  vec2 tg = cubicTangent(t, k);
  vec3 out3 = vec3(dot(o, o), o.x * tg.y - o.y * tg.x, t);
  if (dot(p, p) < out3.x) out3 = vec3(dot(p, p), -p.y, 0.0);
  vec2 end = p - vec2(3.0 * k.x + k.y, k.z);
  if (dot(end, end) < out3.x) out3 = vec3(dot(end, end), end.x * k.z - end.y * k.y, 1.0);
  return out3;
}

// A shape's corner: each axis's cubic, the straight half lengths, the cubics' and arc's unit lengths, and one corner's CSS px
struct Corner { vec4 kt; vec4 ks; vec2 b; float lt; float ls; float span; float len; bool circular; };

Corner cornerOf(Shape sh) {
  if (sh.turn.x <= 0.0 && sh.turn.y <= 0.0) return Corner(vec4(0.0), vec4(0.0), max(sh.hb - sh.r, 0.0), 0.0, 0.0, 0.5 * PI, 0.5 * PI * sh.r, true);
  vec4 kt = transitionOf(sh.turn.x);
  vec4 ks = transitionOf(sh.turn.y);
  float span = max(0.5 * PI - sh.turn.x - sh.turn.y, 0.0);
  vec2 b = max(sh.hb - sh.r * (1.0 + vec2(kt.w, ks.w)), 0.0);
  return Corner(kt, ks, b, sh.turn.z, sh.turn.w, span, sh.r * (sh.turn.z + span + sh.turn.w), false);
}

// Mirrors RestShape.nearest() in core/corner.ts: CSS px to the corner, negative inside, the arc length of its nearest
// point from the top end, and the outward normal there, at a = |p| with y taken as up
vec4 cornerAt(Shape sh, Corner cn, vec2 a) {
  float r = sh.r;
  vec2 pp = a / r;
  vec2 h = sh.hb / r;
  vec2 st = cn.b / r;
  vec2 o = vec2(pp.x - clamp(pp.x, 0.0, st.x), pp.y - h.y);
  float best = dot(o, o), sg = o.y, sp = 0.0;
  vec2 nn = vec2(0.0, 1.0);
  o = vec2(pp.x - h.x, pp.y - clamp(pp.y, 0.0, st.y));
  if (dot(o, o) < best) { best = dot(o, o); sg = o.x; sp = cn.len; nn = vec2(1.0, 0.0); }
  vec2 rad = pp - (h - 1.0);
  float to = 0.5 * PI - sh.turn.x;
  vec2 sn = vec2(cos(sh.turn.y), sin(sh.turn.y));
  vec2 tn = vec2(cos(to), sin(to));
  vec2 cp = length(rad) > 1e-12 ? rad / length(rad) : sn;
  if (sn.x * rad.y - sn.y * rad.x < 0.0) cp = sn;
  else if (rad.x * tn.y - rad.y * tn.x < 0.0) cp = tn;
  o = rad - cp;
  if (dot(o, o) < best) { best = dot(o, o); sg = dot(o, cp); sp = r * (cn.lt + clamp(to - atan(cp.y, cp.x), 0.0, cn.span)); nn = cp; }
  // Both cubics, as nearest() tests them: a ray between them splits their regions only when the two turns match.
  // Each cubic's frame runs along its side, then inward, so its outward normal maps to (t.y, t.x) on top and t on the side
  for (int side = 0; side < 2; side++) {
    bool top = side == 0;
    vec4 k = top ? cn.kt : cn.ks;
    vec2 q = top ? vec2(pp.x - st.x, h.y - pp.y) : vec2(pp.y - st.y, h.x - pp.x);
    if (k.z > 0.0 && boxGap(q, k) < best) {
      vec3 hit = cubicNearest(q, k);
      vec2 tg = normalize(cubicTangent(hit.z, k));
      float run = r * cubicLength(k, hit.z);
      if (hit.x < best) { best = hit.x; sg = hit.y; sp = top ? run : cn.len - run; nn = top ? tg.yx : tg; }
    }
  }
  return vec4(sqrt(max(best, 0.0)) * (sg < 0.0 ? -1.0 : 1.0) * r, sp, nn);
}

// Body px, negative inside: the top, right, bottom, and left planes minus their offsets, then the corner s
// (-1e9 unless arc). Near the corner's center its offset blends to the larger end offset, so the max stays continuous
// hit: cornerAt() at body point at, which a nearby p steps from to first order along its normal and tangent
void terms(Shape sh, Corner cn, vec2 p, vec2 s, bool arc, vec4 hit, vec2 at, out float t[5]) {
  vec2 hb = sh.hb;
  float r = sh.r;
  vec2 b = cn.b;
  vec2 c = clamp(p, -b, b);
  float lx = 2.0 * b.x, ly = 2.0 * b.y, q4 = cn.len;
  vec4 off = vec4(0.0);
  if (sh.n >= 1.0) {
    off = vec4(offsetAt(sh, c.x + b.x), offsetAt(sh, lx + q4 + c.y + b.y), offsetAt(sh, lx + 2.0 * q4 + ly + b.x - c.x), offsetAt(sh, 2.0 * lx + 3.0 * q4 + ly + b.y - c.y));
  }
  t[0] = -p.y - hb.y - off.x;
  t[1] = p.x - hb.x - off.y;
  t[2] = p.y - hb.y - off.z;
  t[3] = -p.x - hb.x - off.w;
  t[4] = -1e9;
  if (!arc) return;
  vec2 q = p * s - b;
  float a = 0.0;
  if (!cn.circular) {
    vec2 d = (p - at) * s;
    float dist = hit.x + dot(d, hit.zw);
    float along = clamp(hit.y + dot(d, vec2(hit.w, -hit.z)), 0.0, q4);
    float unblended = 0.0;
    if (sh.n >= 1.0) {
      float par;
      if (s.x > 0.0 && s.y < 0.0) par = lx + along;
      else if (s.x > 0.0) par = lx + q4 + ly + q4 - along;
      else if (s.y > 0.0) par = 2.0 * lx + 2.0 * q4 + ly + along;
      else par = 2.0 * lx + 3.0 * q4 + 2.0 * ly + q4 - along;
      float ends = max(s.x > 0.0 ? off.y : off.w, s.y > 0.0 ? off.z : off.x);
      unblended = offsetAt(sh, par);
      a = mix(ends, unblended, smoothstep(0.0, max(0.5 * r, 1e-3), r + dist));
    }
    // An adjacent plane moved by its end offset could cut the transition, which starts flat, so each takes the corner where it is lower.
    // That corner takes the table's offset at its nearest point, not the blend toward the larger side's, which would pull the other side down
    t[4] = dist - a;
    float clip = dist - unblended;
    if (s.y < 0.0) t[0] = min(t[0], clip); else t[2] = min(t[2], clip);
    if (s.x > 0.0) t[1] = min(t[1], clip); else t[3] = min(t[3], clip);
    return;
  }
  if (sh.n >= 1.0) {
    // The left corners straddle atan's cut at ±π; folding keeps a point just past either end continuous.
    // atan(0, 0) is undefined in GLSL ES 3.00, and the blend below gives the center the end offsets anyway
    float th = length(q) > 1e-6 ? atan(q.y * s.y, q.x * s.x) : 0.0;
    float par;
    if (s.x > 0.0 && s.y < 0.0) par = lx + (th + 0.5 * PI) * r;
    else if (s.x > 0.0) par = lx + q4 + ly + th * r;
    else if (s.y > 0.0) par = 2.0 * lx + 2.0 * q4 + ly + ((th < -0.5 * PI ? th + 2.0 * PI : th) - 0.5 * PI) * r;
    else par = 2.0 * lx + 3.0 * q4 + 2.0 * ly + ((th > 0.5 * PI ? th - 2.0 * PI : th) + PI) * r;
    float ends = max(s.x > 0.0 ? off.y : off.w, s.y > 0.0 ? off.z : off.x);
    a = mix(ends, offsetAt(sh, par), smoothstep(0.0, max(0.5 * r, 1e-3), length(q)));
  }
  t[4] = length(q) - r - a;
}

float textGap(vec4 box, vec2 p) { return length(max(max(box.xy - p, p - box.zw), 0.0)); }

// The share of normal text, then large text, protecting member i at body point p, from the text boxes after its row;
// none while the pack withholds its limit, so no pixel near text flattens or clamps
vec2 textAt(int i, Shape sh, vec2 p) {
  if (uLens[${LIMIT_SLOT}][i] == 0.0 || textGap(uLens[${LABEL_SLOT} + i], p) >= ${TEXT_FAR.toFixed(1)}) return vec2(0.0);
  int at = int(sh.n);
  float count = texelFetch(uTable, ivec2(at, sh.row), 0).r;
  vec2 s = vec2(0.0);
  for (int k = 0; k < ${TEXT_CAP}; k++) {
    if (float(k) >= count) break;
    int t = at + 1 + 3 * k;
    vec4 box = vec4(texelFetch(uTable, ivec2(t, sh.row), 0).rg, texelFetch(uTable, ivec2(t + 1, sh.row), 0).rg);
    vec2 kind = texelFetch(uTable, ivec2(t + 2, sh.row), 0).rg;
    if (kind.y != 0.0) continue;
    float w = 1.0 - smoothstep(${TEXT_NEAR.toFixed(1)}, ${TEXT_FAR.toFixed(1)}, textGap(box, p));
    if (kind.x > 0.5) s.y = max(s.y, w); else s.x = max(s.x, w);
  }
  return s;
}

// A light ink's ceiling or a dark ink's floor (negated, as LIMIT_SLOT holds it) for large text
float largeLimit(float k) { return k > 0.0 ? ${LIGHT_CEILING_LARGE.toFixed(6)} : k < 0.0 ? -${DARK_FLOOR_LARGE.toFixed(6)} : 0.0; }

// Light ink's ceiling and share in x and z, dark ink's floor and share in y and w; the larger share's limit rules, the stricter on a tie
vec4 addGuard(vec4 g, float limit, float share) {
  if (share <= 0.0 || limit == 0.0) return g;
  if (limit > 0.0 && (share > g.z || (share == g.z && limit < g.x))) { g.x = limit; g.z = share; }
  if (limit < 0.0 && (share > g.w || (share == g.w && -limit > g.y))) { g.y = -limit; g.w = share; }
  return g;
}

// The guard of member i's boxes whose text took the other ink: 1 light, -1 dark beside the large flag
vec4 textGuard(int i, Shape sh, vec2 p) {
  vec4 g = vec4(0.0);
  if (uLens[${LIMIT_SLOT}][i] == 0.0 || textGap(uLens[${LABEL_SLOT} + i], p) >= ${TEXT_FAR.toFixed(1)}) return g;
  int at = int(sh.n);
  float count = texelFetch(uTable, ivec2(at, sh.row), 0).r;
  for (int k = 0; k < ${TEXT_CAP}; k++) {
    if (float(k) >= count) break;
    int t = at + 1 + 3 * k;
    vec2 kind = texelFetch(uTable, ivec2(t + 2, sh.row), 0).rg;
    if (kind.y == 0.0) continue;
    vec4 box = vec4(texelFetch(uTable, ivec2(t, sh.row), 0).rg, texelFetch(uTable, ivec2(t + 1, sh.row), 0).rg);
    float w = 1.0 - smoothstep(${TEXT_NEAR.toFixed(1)}, ${TEXT_FAR.toFixed(1)}, textGap(box, p));
    float limit = kind.y > 0.0 ? (kind.x > 0.5 ? ${LIGHT_CEILING_LARGE.toFixed(6)} : ${LIGHT_CEILING.toFixed(6)}) : -(kind.x > 0.5 ? ${DARK_FLOOR_LARGE.toFixed(6)} : ${DARK_FLOOR.toFixed(6)});
    g = addGuard(g, limit, w);
  }
  return g;
}

// Mirrored by tinted() in reader.ts
vec3 tinted(vec3 c) {
  return mix(c, uLens[4].rgb, clamp(uLens[4].w * 0.8 + uLens[5].x, 0.0, 1.0));
}

vec2 bodyAt(Shape sh, vec2 uv) {
  vec4 m = sh.inv;
  vec2 o = uv - sh.center;
  return vec2(m.x * o.x + m.y * o.y, m.z * o.x + m.w * o.y);
}

// CSS px, negative inside; n is the unit gradient, cut toward 0 where opposite planes tie
float field(Shape sh, vec2 uv, vec2 e, vec2 css, out vec2 n) {
  Corner cn = cornerOf(sh);
  vec2 p = bodyAt(sh, uv);
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 q = abs(p) - cn.b;
  bool corner = q.x > 0.0 && q.y > 0.0;
  float t0[5], tx[5], ty[5];
  vec4 hit = corner && !cn.circular ? cornerAt(sh, cn, p * s) : vec4(0.0);
  terms(sh, cn, p, s, corner, hit, p, t0);
  terms(sh, cn, bodyAt(sh, uv + vec2(e.x, 0.0)), s, corner, hit, p, tx);
  terms(sh, cn, bodyAt(sh, uv + vec2(0.0, e.y)), s, corner, hit, p, ty);
  // The hard max: the outline exactly where the canvas above draws it
  float d0 = max(max(max(t0[0], t0[1]), max(t0[2], t0[3])), t0[4]);
  // The normal averages each term's gradient by a soft max over k body px, which widens with depth so a tie turns it gradually;
  // the arc's share fades to 0 at its quadrant's edges, where its term ends
  float k = 0.5 + 0.5 * max(-d0, 0.0);
  float arcW = corner ? smoothstep(0.0, max(0.25 * sh.r, 1e-3), min(q.x, q.y)) : 0.0;
  // A smoothed corner's term creases where its nearest point turns from one side to the other, which starts past its radius in depth
  if (!cn.circular) arcW *= 1.0 - smoothstep(0.5 * sh.r, sh.r, -t0[4]);
  vec2 gsum = vec2(0.0);
  float lsum = 0.0, wsum = 0.0;
  for (int i = 0; i < 5; i++) {
    float wi = i < 4 ? exp((t0[i] - d0) / k) : arcW * exp((t0[4] - d0) / k);
    vec2 gi = vec2(tx[i] - t0[i], ty[i] - t0[i]) / (e * css);
    gsum += wi * gi;
    lsum += wi * length(gi);
    wsum += wi;
  }
  // Opposite planes cancel where they tie, so the tilt fades to a flat ridge there; perpendicular ties keep at least 0.707.
  // The fade is linear at the ridge, so the push crosses it with no kink
  float agree = length(gsum) / max(lsum, 1e-6);
  n = gsum / max(length(gsum), 1e-6) * sin(0.5 * PI * min(agree / 0.7, 1.0));
  return d0 / max(lsum / wsum, 1e-4);
}

vec3 blurAt(vec2 uv, vec2 radius, int taps, float a0) {
  vec3 acc = inputAt(uv);
  for (int i = 0; i < 12; i++) {
    if (i >= taps) break;
    float fi = float(i) + 0.5;
    float a = a0 + fi * 2.39996323;
    acc += inputAt(uv + sqrt(fi / float(taps)) * radius * vec2(cos(a), sin(a)));
  }
  return acc / float(taps + 1);
}

// sRGB to LCH through XYZ and Lab, D65; the pow() bases and atan()'s grey case are guarded so both passes agree
float uncompand(float a) { return a > 0.04045 ? pow((a + 0.055) / 1.055, 2.4) : a / 12.92; }
float compand(float a) { return a <= 0.0031308 ? 12.92 * a : 1.055 * pow(max(a, 0.0), 0.41666666666) - 0.055; }
float labF(float x) { return x > 0.00885645167 ? pow(x, 0.333333333) : 7.78703703704 * x + 0.13793103448; }
float labInverse(float x) { return x > 0.206897 ? x * x * x : 0.12841854934 * (x - 0.137931034); }
const vec3 D65 = vec3(0.95045592705, 1.0, 1.08905775076);

vec3 srgbToLch(vec3 c) {
  vec3 rgb = vec3(uncompand(c.r), uncompand(c.g), uncompand(c.b));
  vec3 xyz = vec3(dot(rgb, vec3(0.4124, 0.3576, 0.1805)), dot(rgb, vec3(0.2126, 0.7152, 0.0722)), dot(rgb, vec3(0.0193, 0.1192, 0.9505)));
  vec3 f = vec3(labF(xyz.x / D65.x), labF(xyz.y / D65.y), labF(xyz.z / D65.z));
  vec3 lab = vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
  float chroma = length(lab.yz);
  return vec3(lab.x, chroma, chroma > 1e-6 ? atan(lab.z, lab.y) * 57.2957795131 : 0.0);
}

vec3 lchToSrgb(vec3 lch) {
  vec3 lab = vec3(lch.x, lch.y * cos(lch.z * 0.01745329251), lch.y * sin(lch.z * 0.01745329251));
  float w = (lab.x + 16.0) / 116.0;
  vec3 xyz = D65 * vec3(labInverse(w + lab.y / 500.0), labInverse(w), labInverse(w - lab.z / 200.0));
  vec3 rgb = vec3(dot(xyz, vec3(3.2406255, -1.537208, -0.4986286)), dot(xyz, vec3(-0.9689307, 1.8757561, 0.0415175)), dot(xyz, vec3(0.0557101, -0.2040211, 1.0569959)));
  return vec3(compand(rgb.r), compand(rgb.g), compand(rgb.b));
}

// The Studio's Fresnel and glare reach into the shape: dist in CSS px, negative inside
float edgeReach(float dist, float range, float hardness) {
  return clamp(pow(max(1.0 + dist / 1500.0 * pow(500.0 / range, 2.0) + hardness, 0.0), 5.0), 0.0, 1.0);
}

// The background at a refracted offset in CSS px, red and blue spread by the Studio's per-channel indices
vec3 dispersed(vec2 uv, vec2 off, vec2 css, float spread) {
  if (dot(off, off) < 1e-8) return inputAt(uv);
  if (spread <= 0.0) return inputAt(uv + off / css);
  return vec3(inputAt(uv + off * (1.0 + 0.02 * spread) / css).r, inputAt(uv + off / css).g, inputAt(uv + off * (1.0 - 0.02 * spread) / css).b);
}

// The blur at each channel's displaced point, as the Studio frosts it; one center when nothing spreads
vec3 blurDispersed(vec2 uv, vec2 off, vec2 css, float spread, vec2 blur, int taps, float a0) {
  vec3 g = blurAt(uv + off / css, blur, taps, a0);
  if (spread <= 0.0) return g;
  return vec3(blurAt(uv + off * (1.0 + 0.02 * spread) / css, blur, taps, a0).r, g.g, blurAt(uv + off * (1.0 - 0.02 * spread) / css, blur, taps, a0).b);
}

// The background through the lens before tint and fill: refracted, dispersed, blurred, flattened, and clamped.
// n carries the merged field's gradient length, which fades the bend, Fresnel, and glare where two fields cancel
// share: how much text this pixel protects, which the flattening and the clamp follow
vec3 refractedAt(vec2 uv, vec2 css, float dist, vec2 n, float share) {
  float thickness = uLens[2].w;
  float depth = max(-dist, 0.0);
  float ior = uLens[3].y;
  // Snell's law at a profile whose height falls as (1 - depth / thickness)^2 toward the rim
  float edge = 0.0;
  if (thickness > 0.0 && depth < thickness) {
    float ti = asin(clamp(pow(1.0 - depth / thickness, 2.0), -1.0, 1.0));
    float tt = asin(clamp(sin(ti) / ior, -1.0, 1.0));
    edge = -tan(tt - ti);
  }

  vec2 blur = uLens[3].w / css;
  int taps = int(uLens[10].x);
  float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  vec3 col;
  if (edge > 0.0) {
    vec2 off = -n * edge * uLens[3].x;
    col = dispersed(uv, off, css, uLens[3].z);
    if (taps > 0) col = mix(col, blurDispersed(uv, off, css, uLens[3].z, blur, taps, a0), mix(depth / thickness, 1.0, uLens[5].y));
  } else {
    col = taps > 0 ? blurAt(uv, blur, taps, a0) : inputAt(uv);
  }

  // Luminance toward the flat top's mean, hue kept: darkening scales, brightening mixes toward white,
  // which reaches any target below 1 without clipping a channel
  float flatten = uLens[6].y * share;
  if (flatten > 0.0) {
    vec4 m = texelFetch(uMean, ivec2(int(uLens[10].y), 0), 0);
    float mean = (floor(m.r * 255.0 + 0.5) * 256.0 + floor(m.g * 255.0 + 0.5)) / 65535.0;
    vec3 lin = toLinear(clamp(col, 0.0, 1.0));
    float y = lum(lin);
    float want = mix(y, mean, flatten);
    lin = want < y ? lin * (want / max(y, 1e-6)) : mix(lin, vec3(1.0), (want - y) / max(1.0 - y, 1e-6));
    col = toEncoded(clamp(lin, 0.0, 1.0));
  }

  // Inside what the backdrop reported, which the fill solver trusts; refraction can pull from beyond it
  if (uLens[12].w > 0.0) col = mix(col, clamp(col, uLens[12].rgb, uLens[13].rgb), share);
  return col;
}

// guard: light ink's ceiling and dark ink's floor (see LIMIT_SLOT), then the light-ink and dark-ink label regions' shares;
// label: the share of a protected label region with no ink known
vec4 finish(vec3 refracted, float cover, float dist, vec2 n, vec4 fill, float light, float opacity, vec4 guard, float label) {
  vec3 col = refracted;
  vec3 tint = uLens[4].rgb;
  float tintMix = uLens[4].w * 0.5;
  col = tinted(col);
  col = clamp(col, 0.0, 1.0) * (1.0 - fill.a) + fill.rgb;
  vec3 base = col;

  float weight = length(n) * NORMAL_GAIN * light;
  // The reaches fade with depth, so no cut at the bezel's inner edge; at ior 1 the bend is 0 and the light stays.
  // A mix weight of 0 skips its LCH round trip, which leaves the color exactly as it is
  if (weight > 0.0) {
    float fresnel = uLens[5].z;
    float near = edgeReach(dist, uLens[8].x, uLens[8].y);
    if (near * fresnel > 0.0) {
      vec3 lift = srgbToLch(mix(vec3(1.0), tint, tintMix));
      lift.x = clamp(lift.x + 20.0 * near * fresnel, 0.0, 100.0);
      col = mix(col, lchToSrgb(lift), min(near * fresnel * 0.7 * weight, 1.0));
    }

    // cos² of the angle to the light, as the Studio's 0.5 + 0.5 sin(2θ) peaks on the facing and opposite arcs
    float c = dot(n / max(length(n), 1e-8), uLens[7].xy);
    float aim = c * c * 1.2 * (c < 0.0 ? uLens[9].y : 1.0) * uLens[5].w;
    aim = aim > 0.0 ? clamp(pow(aim, 0.1 + uLens[9].x * 2.0), 0.0, 1.0) : 0.0;
    float glare = aim * edgeReach(dist, uLens[8].z, uLens[8].w);
    if (glare > 0.0) {
      vec3 shine = srgbToLch(mix(refracted, tint, tintMix));
      shine.x = clamp(shine.x + 150.0 * glare, 0.0, 120.0);
      shine.y += 30.0 * glare;
      col = mix(col, lchToSrgb(shine), min(glare * weight, 1.0));
    }
  }

  // A protected pixel stays above the fill over the darkest tinted bound and inside its ink's limit, whatever the
  // eased fill and the merge gave it; with no ink known, between the fills over the two tinted bounds
  vec3 lo = clamp(tinted(uLens[12].rgb), 0.0, 1.0) * (1.0 - fill.a) + fill.rgb;
  if (uLens[12].w > 0.0 && label > 0.0) {
    vec3 hi = clamp(tinted(uLens[13].rgb), 0.0, 1.0) * (1.0 - fill.a) + fill.rgb;
    col = mix(col, clamp(col, min(base, lo), max(base, hi)), label);
  }
  // At most one ink's guard has a share here; main() picks it
  if (guard.z > 0.0) {
    vec3 lin = toLinear(clamp(uLens[12].w > 0.0 ? max(col, min(base, lo)) : col, 0.0, 1.0));
    float y = lum(lin);
    col = mix(col, y > guard.x ? toEncoded(lin * (guard.x / y)) : toEncoded(lin), guard.z);
  }
  if (guard.w > 0.0) {
    vec3 lin = toLinear(clamp(uLens[12].w > 0.0 ? max(col, min(base, lo)) : col, 0.0, 1.0));
    float y = lum(lin);
    col = mix(col, y < guard.y ? toEncoded(mix(lin, vec3(1.0), (guard.y - y) / max(1.0 - y, 1e-6))) : toEncoded(lin), guard.w);
  }

  float alpha = cover * opacity;
  return vec4(clamp(col, 0.0, 1.0) * alpha, alpha);
}

// The merged lens at a pixel this lens owns; false where a mate owns it
struct Merged { float dist; vec2 n; vec4 fill; float light; float opacity; vec4 guard; float label; float share; };

bool merged(vec2 uv, vec2 e, vec2 css, out Merged m) {
  // main() reads m.dist even when a mate owns the pixel
  m = Merged(0.0, vec2(0.0), vec4(0.0), 0.0, 1.0, vec4(0.0), 0.0, 0.0);
  float count = uLens[${MATE_SLOT}].x;
  int mates = int(abs(count));
  float f[${MATE_CAP + 1}];
  vec2 g[${MATE_CAP + 1}];
  float id[${MATE_CAP + 1}];
  vec2 txt[${MATE_CAP + 1}];
  vec4 flip[${MATE_CAP + 1}];
  // One call site for the lens and its mates, so every member's field is the same arithmetic in every owner's draw
  for (int i = 0; i <= ${MATE_CAP}; i++) {
    if (i > mates) break;
    Shape sh = shapeAt(i);
    vec2 gi;
    f[i] = field(sh, uv, e, css, gi);
    g[i] = gi;
    id[i] = float(sh.row);
    vec2 at = bodyAt(sh, uv);
    txt[i] = textAt(i, sh, at);
    flip[i] = textGuard(i, sh, at);
  }
  // A bridge (a negative count) keeps its shape inside itself, so a body it overlaps cannot swallow it
  if (count < 0.0 && f[0] < 0.0) mates = 0;
  for (int i = 1; i <= ${MATE_CAP}; i++) {
    if (i > mates) break;
    // The member with the smallest field draws the pixel, the lower index on a tie; the uneven margins make two
    // owners that round apart both draw it rather than neither
    if (id[i] < id[0] ? f[i] <= f[0] + TIE : f[i] < f[0] - 2.0 * TIE) return false;
  }
  // Folded in pack-index order, since the smooth minimum is not associative and every owner must get one field;
  // the gradient, fill, and light take the fold's weights, so no step falls on the ownership line
  float dist = 0.0;
  vec2 n = vec2(0.0);
  vec4 fill = vec4(0.0);
  float light = 0.0;
  float opacity = 1.0;
  float label = 0.0;
  float share = 0.0;
  // Each ink's limit, and its text's share by max, not the fold's weights: beside a member's text its ink rules at full
  // strength, whatever a mate's distance or ink
  vec4 guard = vec4(0.0);
  float done = -1.0;
  for (int r = 0; r <= ${MATE_CAP}; r++) {
    if (r > mates) break;
    int j = 0;
    float next = 1e9;
    for (int i = 0; i <= ${MATE_CAP}; i++) {
      if (i <= mates && id[i] > done && id[i] < next) { next = id[i]; j = i; }
    }
    done = next;
    vec4 fj = fillAt(j);
    vec2 sj = txt[j];
    vec4 pj = vec4(fj.rgb * fj.a, fj.a);
    float lj = uLens[${LIGHT_SLOT}][j];
    float oj = j == 0 ? uLens[7].z : uLens[${MATE_SLOT}][j];
    float kj = uLens[${LIMIT_SLOT}][j];
    float ij = kj > 1.0 ? 0.0 : kj;
    guard = addGuard(addGuard(guard, ij, sj.x), largeLimit(ij), sj.y);
    label = max(label, kj > 1.0 ? max(sj.x, sj.y) : 0.0);
    vec4 fl = flip[j];
    guard = addGuard(addGuard(guard, fl.x, fl.z), -fl.y, fl.w);
    share = max(share, max(max(sj.x, sj.y), max(fl.z, fl.w)));
    if (r == 0) { dist = f[j]; n = g[j]; fill = pj; light = lj; opacity = oj; continue; }
    float h = clamp(0.5 + 0.5 * (f[j] - dist) / JOIN, 0.0, 1.0);
    dist = mix(f[j], dist, h) - JOIN * h * (1.0 - h);
    n = mix(g[j], n, h);
    fill = mix(pj, fill, h);
    light = mix(lj, light, h);
    opacity = mix(oj, opacity, h);
  }
  // No luminance holds both limits, and two labels never share a pixel: the larger share's ink rules, the owner's on a tie
  if (guard.z > 0.0 && guard.w > 0.0) {
    if (guard.z > guard.w || (guard.z == guard.w && uLens[${LIMIT_SLOT}].x >= 0.0)) guard.w = 0.0; else guard.z = 0.0;
  }
  m = Merged(dist, n, fill, light, opacity, guard, label, share);
  return true;
}

// The canvas's CSS size
vec2 lensCss() { return uLens[1].zw; }

void main() {
  vec2 uv = cssUv();
  vec2 css = lensCss();
  vec2 e = 1.0 / uWork;
  Merged m;
  bool owned = merged(uv, e, css, m);
  float texels = m.dist / (e.x * css.x);
#ifdef CANVAS
  float cover = clamp(0.5 - texels, 0.0, 1.0);
  vec4 r = texture(uRefr, vec2(uv.x, 1.0 - uv.y));
  if (!owned || cover <= 0.0 || r.a <= 0.0) { outColor = vec4(0.0); return; }
  outColor = finish(r.rgb / r.a, cover, m.dist, m.n, m.fill, m.light, m.opacity, m.guard, m.label);
#else
  float valid = owned ? clamp(${REACH.toFixed(1)} - texels, 0.0, 1.0) : 0.0;
  outColor = valid > 0.0 ? vec4(refractedAt(uv, css, m.dist, m.n, m.share) * valid, valid) : vec4(0.0);
#endif
}`;

/** GLSL ES 3.00 source: the work stage, at the work size, which writes the refracted background of one depth's lenses. */
export const GLSL_LENS = `#version 300 es
${LENS}`;

/** GLSL ES 3.00 source: the canvas stage, which shapes, fills, and lights one depth's lenses from the work stage's refracted background: at the target's size over the target, and at the work size for the picture a deeper lens refracts. */
export const GLSL_LENS_CANVAS = `#version 300 es
#define CANVAS
${LENS}`;

/** GLSL ES 3.00 source: the fragment stage that copies the scene into the target, with alpha 1. */
export const GLSL_COMPOSITE = `#version 300 es
precision highp float;
${INPUT}
out vec4 outColor;
void main() {
  outColor = vec4(inputAt(cssUv()), 1.0);
}`;
