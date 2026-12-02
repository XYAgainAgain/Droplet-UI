// GLSL ES 3.00 sources for the WebGL2 lens pass; pack.ts writes every uniform they read. Mirrored by wgsl.ts

/** pack.test.ts holds what each slot of `uLens` carries: the lens in slots 0–13, the mate count in 14, 4 `vec4`s per mate, then the fill and the rims. */
export const LENS_VEC4S = 29;

/** Mates per packed lens. */
export const MATE_CAP = 3;

/** The smooth minimum's join radius `k`, CSS px. */
export const JOIN = 24;

/** The `uLens` slot that holds the mate count; the mates follow it. */
export const MATE_SLOT = 14;

/** The `uLens` slot of the fill a host left to the lens: sRGB-encoded color, then alpha. */
export const FILL_SLOT = 27;

/** The `uLens` slot of the canvas rim alphas a host left to the lens: the lens's, then each mate's. */
export const RIM_SLOT = 28;

export const GLSL_VERTEX = `#version 300 es
// Clip space from a box in CSS uv: x right, y down
uniform vec4 uBox;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 uv = mix(uBox.xy, uBox.zw, corner);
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

const LENS_HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec4 uLens[${LENS_VEC4S}];
uniform highp sampler2D uTable;
uniform highp sampler2D uMean;
out vec4 outColor;
`;

export const GLSL_MEAN = `${LENS_HEAD}${INPUT}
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

// Squircle bezel after amazing-glass (MIT, Ivan Tomac); per-channel dispersion and the smooth-minimum join after
// Liquid Glass Studio (MIT, Charles Yin)
export const GLSL_LENS = `${LENS_HEAD}${INPUT}
const float PI = 3.14159265;
const float JOIN = ${JOIN.toFixed(1)};
// CSS px between two members' fields that still counts as a tie
const float TIE = 0.01;

// The inverse map and center in canvas uv, the half sizes and radius in body px, and the table's samples, row, and perimeter
struct Shape { vec4 inv; vec2 center; vec2 hb; float r; float n; int row; float perim; };

Shape ownShape() { return Shape(uLens[0], uLens[1].xy, uLens[2].xy, uLens[2].z, uLens[6].z, int(uLens[6].w), uLens[7].w); }

// The lens at 0, then its mates
Shape shapeAt(int i) {
  if (i == 0) return ownShape();
  int b = ${MATE_SLOT} + 4 * i - 3;
  return Shape(uLens[b], uLens[b + 1].xy, uLens[b + 1].zw, uLens[b + 2].x, uLens[b + 2].y, int(uLens[b + 2].z), uLens[b + 2].w);
}

vec4 fillAt(int i) { return i == 0 ? uLens[${FILL_SLOT}] : uLens[${MATE_SLOT} + 4 * i]; }

// The canvas rim's reach along the sun, CSS px, as pack.ts writes it for the lens; 0 with no direction
float reachOf(Shape sh, vec2 sun, vec2 css) {
  if (dot(sun, sun) < 0.5) return 0.0;
  vec4 m = sh.inv;
  float det = m.x * m.w - m.y * m.z;
  vec2 u = normalize(vec2(m.x * sun.x / css.x + m.y * sun.y / css.y, m.z * sun.x / css.x + m.w * sun.y / css.y));
  return max(1.0, length(vec2(m.w, -m.z) / det * css) * sh.hb.x * abs(u.x) + length(vec2(-m.y, m.x) / det * css) * sh.hb.y * abs(u.y));
}

// Folded by main() for a merged lens or one whose host left its fill and rim to it; the lone path never reads them
bool gMerged = false;
float gKeep = 1.0;
vec4 gFill = vec4(0.0);
float gRim = 0.0;
vec2 gCenter = vec2(0.0);
float gReach = 0.0;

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

// Body px, negative inside: the top, right, bottom, and left planes minus their offsets, then the arc of corner s
// (-1e9 unless arc). Near the arc's center its offset blends to the larger end offset, so the max stays continuous
void terms(Shape sh, vec2 p, vec2 s, bool arc, out float t[5]) {
  vec2 hb = sh.hb;
  float r = sh.r;
  vec2 b = max(hb - r, 0.0);
  vec2 c = clamp(p, -b, b);
  float lx = 2.0 * b.x, ly = 2.0 * b.y, q4 = 0.5 * PI * r;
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

// Mirrored by the host's tint transform
vec3 tinted(vec3 c) {
  vec3 tint = uLens[4].rgb;
  return c * mix(vec3(1.0), tint / max(max(tint.r, tint.g), max(tint.b, 1e-3)), uLens[4].w) * uLens[5].y + tint * uLens[5].x;
}

vec2 bodyAt(Shape sh, vec2 uv) {
  vec4 m = sh.inv;
  vec2 o = uv - sh.center;
  return vec2(m.x * o.x + m.y * o.y, m.z * o.x + m.w * o.y);
}

// CSS px, negative inside; n is the unit gradient, cut toward 0 where opposite planes tie
float field(Shape sh, vec2 uv, vec2 e, vec2 css, out vec2 n) {
  vec2 p = bodyAt(sh, uv);
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 q = abs(p) - max(sh.hb - sh.r, 0.0);
  bool corner = q.x > 0.0 && q.y > 0.0;
  float t0[5], tx[5], ty[5];
  terms(sh, p, s, corner, t0);
  terms(sh, bodyAt(sh, uv + vec2(e.x, 0.0)), s, corner, tx);
  terms(sh, bodyAt(sh, uv + vec2(0.0, e.y)), s, corner, ty);
  // The hard max: the outline exactly where the canvas above draws it
  float d0 = max(max(max(t0[0], t0[1]), max(t0[2], t0[3])), t0[4]);
  // The normal averages each term's gradient by a soft max over k body px, which widens with depth so a tie turns it gradually;
  // the arc's share fades to 0 at its quadrant's edges, where its term ends
  float k = 0.5 + 0.5 * max(-d0, 0.0);
  float arcW = corner ? smoothstep(0.0, max(0.25 * sh.r, 1e-3), min(q.x, q.y)) : 0.0;
  vec2 gsum = vec2(0.0);
  float lsum = 0.0, wsum = 0.0;
  for (int i = 0; i < 5; i++) {
    float wi = i < 4 ? exp((t0[i] - d0) / k) : arcW * exp((t0[4] - d0) / k);
    vec2 gi = vec2(tx[i] - t0[i], ty[i] - t0[i]) / (e * css);
    gsum += wi * gi;
    lsum += wi * length(gi);
    wsum += wi;
  }
  // Opposite planes cancel where they tie, so the tilt fades to a flat ridge there; perpendicular ties keep at least 0.707
  float agree = length(gsum) / max(lsum, 1e-6);
  n = gsum / max(length(gsum), 1e-6) * smoothstep(0.0, 0.7, agree);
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

vec4 shade(vec2 uv, vec2 e, vec2 css, float dist, vec2 n) {
  float cover = clamp(0.5 - dist / (e.x * css.x), 0.0, 1.0);
  if (cover <= 0.0) return vec4(0.0);

  float bezel = uLens[2].w;
  float depth = max(-dist, 0.0);
  float x = bezel > 0.0 ? clamp(depth / bezel, 0.0, 1.0) : 1.0;
  float om = 1.0 - x;
  float om4 = om * om * om * om;
  // The squircle h = (1 - (1 - x)^4)^(1/4), steep at the rim and flat where the top begins
  float slope = min(om * om * om * pow(max(1.0 - om4, 1e-4), -0.75), 10.0);
  vec3 N = normalize(vec3(n * slope * 0.5, 1.0));

  float strength = uLens[3].x, ior = uLens[3].y, disp = uLens[3].z;
  vec2 blur = uLens[3].w / css;
  int taps = int(uLens[10].x);
  vec3 I = vec3(0.0, 0.0, -1.0);
  vec3 T = refract(I, N, 1.0 / ior);
  vec3 col;
  float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  if (taps > 0) col = blurAt(uv + T.xy / max(-T.z, 0.25) * strength / css, blur, taps, a0);
  else col = inputAt(uv + T.xy / max(-T.z, 0.25) * strength / css);
  if (disp > 0.0 && taps > 0 && x < 1.0) {
    vec3 Tr = refract(I, N, 1.0 / max(ior - disp, 1.01));
    vec3 Tb = refract(I, N, 1.0 / (ior + disp));
    // Faded before the flat top, so the cheaper blur leaves no ring where the bezel ends
    float wd = 1.0 - smoothstep(0.55, 1.0, x);
    col.r = mix(col.r, blurAt(uv + Tr.xy / max(-Tr.z, 0.25) * strength / css, blur, max(taps / 2, 1), a0).r, wd);
    col.b = mix(col.b, blurAt(uv + Tb.xy / max(-Tb.z, 0.25) * strength / css, blur, max(taps / 2, 1), a0).b, wd);
  }

  // Luminance toward the flat top's mean, hue kept: darkening scales, brightening mixes toward white,
  // which reaches any target below 1 without clipping a channel
  float flatten = uLens[6].y;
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
  if (uLens[12].w > 0.0) col = clamp(col, uLens[12].rgb, uLens[13].rgb);

  vec3 tint = uLens[4].rgb;
  col = tinted(col);
  vec3 base = col;

  vec3 Ld = uLens[7].xyz;
  vec3 Lc = uLens[8].rgb;
  float power = uLens[6].x;
  float ambient = uLens[9].w;
  float gain = gMerged ? uLens[13].w * gKeep : uLens[13].w;
  vec3 sheen = 1.0 + (Lc - 1.0) * 0.6;
  // Every light term stays on the curved bezel, so the flat top under the label keeps the clamped color
  float curve = 1.0 - smoothstep(0.35, 1.0, x);
  float F0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  float F = F0 + (1.0 - F0) * pow(1.0 - N.z, 5.0);
  // A zero rim peak from the host turns the glare off with the rim
  col += gain * step(1e-6, uLens[9].y) * sheen * F * uLens[5].w * curve * min(ambient * 0.5 + power * 1.2 * pow(max(dot(reflect(I, N), Ld), 0.0), 3.0), 0.6);
  vec3 H = Ld + vec3(0.0, 0.0, 1.0);
  // A light straight behind the lens has no half vector
  float lit = length(H) > 1e-4 ? pow(max(dot(N, H / length(H)), 0.0), 80.0) : 0.0;
  col += gain * Lc * lit * uLens[9].x * curve;
  // Light entering the bezel that faces the light focuses on the edge across from it
  vec2 sun = length(Ld.xy) > 1e-3 ? normalize(Ld.xy) : vec2(0.0);
  col += gain * Lc * tint * power * uLens[5].z * om * om * max(dot(N.xy, -sun), 0.0) * 2.6;

  // The rim: where and how bright paint.ts strokes it, so the canvas rim above lands on this one
  float rimW = uLens[8].w;
  float band = rimW > 0.0 ? mix(0.6, 1.0, 1.0 - smoothstep(0.0, 0.5 * rimW, depth)) * (1.0 - smoothstep(0.5 * rimW, rimW, depth)) : 0.0;
  vec2 rel = (uv - uLens[1].xy) * css;
  float reach = uLens[9].z;
  if (gMerged) { rel = uv * css - gCenter; reach = gReach; }
  float facing = reach > 0.0 ? 0.15 + 0.85 * pow(clamp(dot(rel, sun) / reach, 0.0, 1.0), 1.5) : 0.39;
  col = mix(col, sheen, clamp(gain * uLens[9].y * band * facing, 0.0, 1.0));
  // Light lifts a protected pixel no higher than the brightest tinted color the backdrop reported
  if (uLens[12].w > 0.0) col = min(col, max(base, tinted(uLens[13].rgb)));
  // The canvas fill over the clamped lens, then the canvas rim: a solid band rimW deep, as paint.ts strokes it
  if (gMerged) {
    col = clamp(col, 0.0, 1.0) * (1.0 - gFill.a) + gFill.rgb;
    float stroke = rimW > 0.0 ? clamp((rimW - depth) / (e.x * css.x) + 0.5, 0.0, 1.0) : 0.0;
    col = mix(col, sheen, clamp(gRim * gKeep * stroke * facing, 0.0, 1.0));
  }

  return vec4(clamp(col, 0.0, 1.0) * cover, cover);
}

void main() {
  vec2 uv = cssUv();
  vec2 css = uLens[1].zw;
  vec2 e = 1.0 / uWork;
  int mates = int(uLens[${MATE_SLOT}].x);
  float f[${MATE_CAP + 1}];
  vec2 g[${MATE_CAP + 1}];
  float id[${MATE_CAP + 1}];
  // One call site for the lens and its mates, so every member's field is the same arithmetic in every owner's draw
  for (int i = 0; i <= ${MATE_CAP}; i++) {
    if (i > mates) break;
    Shape sh = shapeAt(i);
    vec2 gi;
    f[i] = field(sh, uv, e, css, gi);
    g[i] = gi;
    id[i] = float(sh.row);
  }
  if (mates == 0 && uLens[${FILL_SLOT}].a <= 0.0 && uLens[${RIM_SLOT}].x <= 0.0) { outColor = shade(uv, e, css, f[0], g[0]); return; }
  for (int i = 1; i <= ${MATE_CAP}; i++) {
    if (i > mates) break;
    // The member with the smallest field draws the pixel, the lower index on a tie; the uneven margins make two
    // owners that round apart both draw it rather than neither
    if (id[i] < id[0] ? f[i] <= f[0] + TIE : f[i] < f[0] - 2.0 * TIE) { outColor = vec4(0.0); return; }
  }
  // Folded in pack-index order, since the smooth minimum is not associative and every owner must get one field;
  // the normal, fill, rim, and rim center take the fold's weights, so no step falls on the ownership line
  vec2 Ld = uLens[7].xy;
  vec2 sun = length(Ld) > 1e-3 ? normalize(Ld) : vec2(0.0);
  float dist = 0.0;
  vec2 n = vec2(0.0);
  float apart = 1.0;
  float done = -1.0;
  for (int r = 0; r <= ${MATE_CAP}; r++) {
    if (r > mates) break;
    int j = 0;
    float next = 1e9;
    for (int i = 0; i <= ${MATE_CAP}; i++) {
      if (i <= mates && id[i] > done && id[i] < next) { next = id[i]; j = i; }
    }
    done = next;
    Shape sh = shapeAt(j);
    vec4 fj = fillAt(j);
    vec4 pj = vec4(fj.rgb * fj.a, fj.a);
    float rj = uLens[${RIM_SLOT}][j];
    vec2 cj = sh.center * css;
    float qj = reachOf(sh, sun, css);
    if (r == 0) { dist = f[j]; n = g[j]; gFill = pj; gRim = rj; gCenter = cj; gReach = qj; continue; }
    float h = clamp(0.5 + 0.5 * (f[j] - dist) / JOIN, 0.0, 1.0);
    dist = mix(f[j], dist, h) - JOIN * h * (1.0 - h);
    n = mix(g[j], n, h);
    gFill = mix(pj, gFill, h);
    gRim = mix(rj, gRim, h);
    gCenter = mix(cj, gCenter, h);
    gReach = mix(qj, gReach, h);
    apart *= 1.0 - 4.0 * h * (1.0 - h);
  }
  // Light fades where two fields tie, except within reach of the merged outline: dist over the gradient's length
  // estimates how far that is, and the crease, where the gradient vanishes, reads as far
  float rimW = max(uLens[8].w, 1.0);
  gKeep = 1.0 - (1.0 - apart) * smoothstep(rimW, 2.0 * rimW + 2.0, max(-dist, 0.0) / max(length(n), 1e-3));
  gMerged = true;
  outColor = shade(uv, e, css, dist, n);
}`;

export const GLSL_COMPOSITE = `#version 300 es
precision highp float;
${INPUT}
out vec4 outColor;
void main() {
  outColor = vec4(inputAt(cssUv()), 1.0);
}`;
