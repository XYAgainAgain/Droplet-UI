// The water's GLSL ES 3.0: the curtain, main, caustic, and accumulate programs over one prelude
// Mirrors shaders/wgsl.js line for line; pack.js fills U[]
import { UNIFORM_VEC4S, WAVE_BASE, WAVE_COUNT, SWELL_COUNT, CURTAIN_WAVES, DETAIL_COUNT, SAND_WAVES, CLOCK_BASE, MOTE_BASE, MOTE_LAYERS, SCENE_BASE, HAZE } from '../layout.js';
import { SAND } from '../spectrum.js';

const S = SCENE_BASE;
const ALL = WAVE_COUNT + DETAIL_COUNT;
const f = (v) => v.toFixed(4);

export const GLSL_VS =`#version 300 es
out vec2 vUv;
void main() {
  vec2 xy = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vUv = xy * 0.5 + 0.5;
  gl_Position = vec4(xy, 0.0, 1.0);
}
`;

const GLSL_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
// ES 3.0 defaults sampler2D to lowp, whose range can clip the caustic map's values above 2
precision highp sampler2D;
uniform vec4 U[${UNIFORM_VEC4S}];
uniform sampler3D vol;
uniform sampler2D rip;
uniform sampler2D blue;
uniform sampler2D curtainTex;
uniform sampler2D history;
uniform sampler2D causticMap;
uniform sampler2D causticFresh;
uniform sampler2D causticPrev;
uniform sampler2D causticFrom;
`;

const GLSL_FUNCS = `
uint hash(uint v) {
  uint x = v;
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

float wrap(float x, float p) { return x - p * floor(x / p); }

float vn(vec3 p) { return textureLod(vol, p * (1.0 / 16.0), 0.0).r; }

float amp(int i, vec4 w, float gust) { return w.z * (i < ${SWELL_COUNT} ? 1.0 : gust); }

float gustAt(vec2 q, float gustClock) { return 0.15 + 1.7 * smoothstep(0.3, 0.7, vn(vec3(q * 0.35, gustClock))); }

vec2 ripUv(vec2 q) { vec4 r = U[${S + 11}]; return q * r.z - r.xy; }
vec2 ripSlope(vec2 uv) { return textureLod(rip, uv, 0.0).xy; }

vec2 slopeAt(vec2 q, float gust, bool ripOn) {
  vec2 g = vec2(0.0);
  for (int i = 0; i < ${CURTAIN_WAVES}; i++) {
    vec4 w = U[${WAVE_BASE} + i];
    g += w.xy * (amp(i, w, gust) * cos(dot(w.xy, q) - w.w));
  }
  if (ripOn) { g += ripSlope(ripUv(q)); }
  return g;
}

float caustic(vec2 q, vec2 lens, float eps, float gust, bool ripOn) {
  vec2 s = q - slopeAt(q, gust, ripOn) * lens;
  vec3 h = vec3(0.0);
  for (int i = 0; i < ${CURTAIN_WAVES}; i++) {
    vec4 w = U[${WAVE_BASE} + i];
    h -= vec3(w.x * w.x, w.y * w.y, w.x * w.y) * (amp(i, w, gust) * sin(dot(w.xy, s) - w.w));
  }
  if (ripOn) {
    vec4 r = U[${S + 11}];
    vec2 uv = ripUv(s);
    vec2 g0 = ripSlope(uv);
    vec2 gx = ripSlope(uv + vec2(r.w, 0.0)) - g0;
    vec2 gy = ripSlope(uv + vec2(0.0, r.w)) - g0;
    h += vec3(gx.x, gy.y, gx.y) * (r.z / r.w);
  }
  float det = (1.0 + lens.x * h.x) * (1.0 + lens.y * h.y) - lens.x * lens.y * h.z * h.z;
  return 1.0 / max(abs(det), eps);
}

vec3 viewDir(vec2 uv, float aspect) {
  vec4 cam = U[${S}];
  vec2 ndc = vec2((uv.x * 2.0 - 1.0) * aspect, uv.y * 2.0 - 1.0) * cam.z;
  return normalize(vec3(ndc.x, cam.y - cam.x * ndc.y, cam.x + cam.y * ndc.y));
}

float sandAt(vec2 uv, float aspect) {
  vec4 fl = U[${S + 17}];
  if (fl.x <= 0.0) return 1e6;
  vec3 vf = viewDir(vec2(uv.x, uv.y - fl.y), aspect);
  return vf.z < -1e-4 ? fl.z / -vf.z : 1e6;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3(0.0), vec3(1.0));
}

vec3 acesInv(vec3 y) {
  vec3 a = 2.51 - 2.43 * y;
  vec3 b = 0.03 - 0.59 * y;
  return (sqrt(b * b + 0.56 * a * y) - b) / (2.0 * a);
}

vec3 sky(vec3 r) {
  vec4 zen = U[${S + 3}]; vec4 hor = U[${S + 4}]; vec3 warm = U[${S + 5}].xyz;
  vec3 moonC = U[${S + 7}].xyz; vec3 moonDir = U[${S + 8}].xyz; vec3 sunAir = U[${S + 2}].xyz;
  float up = clamp(r.z, 0.0, 1.0);
  vec3 c = mix(hor.xyz, zen.xyz, sqrt(up));
  c += warm * pow(dot(r, sunAir) * 0.5 + 0.5, 6.0) * (1.0 - 0.7 * up);
  float cm = dot(r, moonDir);
  c += moonC * (0.45 * exp((cm - 1.0) * 900.0) + 0.2 * exp((cm - 1.0) * 70.0) + 0.06 * exp((cm - 1.0) * 6.0));
  if (zen.w > 0.0) {
    vec2 g = vec2(atan(r.x, r.y) + 3.14159265, asin(up)) * 38.197;
    uvec2 id = uvec2(vec2(wrap(floor(g.x), 240.0), floor(g.y)));
    uint h = hash(id.x + hash(id.y + 911u));
    vec2 c2 = vec2(float(h & 255u), float((h >> 8u) & 255u)) / 255.0 * 0.6 + 0.2;
    float k = max(1.0 - length(fract(g) - c2) * 3.5, 0.0);
    c += vec3(0.85, 0.9, 1.0) * (k * k * step(0.975, float(h >> 24u) / 255.0) * zen.w * (1.0 + 2.0 * float((h >> 16u) & 255u) / 255.0));
  }
  return c;
}

vec2 polarUv(vec2 f, vec4 ca) { return vec2(atan(f.x, f.y) / ca.y + 0.5, log(max(length(f), 1e-3) / ca.x) / ca.y); }

vec4 curtainAt(vec2 uv) {
  vec4 tgt = U[${S + 14}];
  vec2 t = tgt.w / tgt.xy;
  vec4 c = vec4(0.0);
  for (int i = 0; i < 9; i++) {
    vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0);
    vec4 s = textureLod(curtainTex, uv + o * t, 0.0);
    c += vec4(s.rgb * s.rgb, s.a) * ((2.0 - abs(o.x)) * (2.0 - abs(o.y)));
  }
  c *= 1.0 / 16.0;
  return c;
}
`;

const GLSL_COMMON = GLSL_HEAD + `
in vec2 vUv;
out vec4 outColor;
` + GLSL_FUNCS;

export const GLSL_CAUSTIC_VS = GLSL_HEAD + `
out vec2 vFlat;
out vec2 vBent;
` + GLSL_FUNCS + `
const vec4 SAND_WAVES_TABLE[${SAND_WAVES}] = vec4[${SAND_WAVES}](${SAND.map((w) => `vec4(${w.join(', ')})`).join(', ')});
void main() {
  vec4 ca = U[${S + 21}]; vec4 cb = U[${S + 22}];
  bool ripOn = U[0].z > 0.5; float gustClock = U[15].z;
  float waveScale = U[${S + 1}].w; vec3 sunAir = U[${S + 2}].xyz;
  uint n = uint(cb.z);
  uint vi = uint(gl_VertexID);
  vec2 g = vec2(float(vi % (n + 1u)), float(vi / (n + 1u))) / float(n);
  vec3 down = refract(-sunAir, vec3(0.0, 0.0, 1.0), 0.75);
  vec2 lean = down.xy * (ca.w / -down.z);
  vec2 w = (g * 1.2 - 0.1) * ca.y;
  vec2 land = vec2(sin(w.x - 0.5 * ca.y), cos(w.x - 0.5 * ca.y)) * ca.x * exp(w.y);
  vec2 p = land - lean;
  vec2 q = p * waveScale;
  float gn = 0.62 * vn(vec3(mat2(0.799, 0.602, -0.602, 0.799) * q * 0.09 + vec2(3.7, 9.1), gustClock * 0.6))
    + 0.38 * vn(vec3(mat2(0.276, -0.961, 0.961, 0.276) * q * 0.157 + vec2(11.3, 5.9), gustClock * 0.9 + 4.0));
  float fine = 0.15 + 1.7 * vn(vec3(mat2(0.485, 0.875, -0.875, 0.485) * q * (ca.z * 0.18) + vec2(7.9, 2.3), gustClock + 8.0));
  float gust = (0.15 + 3.2 * gn * gn) * fine;
  float cellW = length(land) * ca.y * 1.2 / float(n) * waveScale;
  vec2 sl = vec2(0.0);
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    vec4 w = U[${WAVE_BASE} + i];
    float seen = clamp(6.2832 / (length(w.xy) * cellW) / 3.0 - 1.0, 0.0, 1.0);
    float lk = log(length(w.xy) / ca.z) * 2.0;
    sl += w.xy * (w.z * cb.x * exp(-0.5 * lk * lk) * seen * cos(dot(w.xy, q) - w.w));
  }
  vec4 clk2 = U[${CLOCK_BASE + 2}];
  for (int j = 0; j < ${SAND_WAVES}; j++) {
    vec4 w = SAND_WAVES_TABLE[j];
    float kr = length(w.xy);
    vec2 kv = w.xy * ca.z;
    float seen = clamp(6.2832 / (ca.z * kr * cellW) / 3.0 - 1.0, 0.0, 1.0);
    sl += kv * (${(Math.sqrt(2 / SAND_WAVES)).toFixed(6)} / (ca.z * kr * ca.z * kr) * gust * seen * cos(dot(kv, q) - w.z + w.w * clk2.w));
  }
  if (ripOn) { sl += ripSlope(ripUv(q)); }
  vec3 ray = refract(-sunAir, normalize(vec3(-sl * cb.y, 1.0)), 0.75);
  ray.z = min(ray.z, -0.05);
  vFlat = land;
  vBent = p + ray.xy * (ca.w / -ray.z);
  float b = w.x - 0.5 * ca.y;
  float turn = atan(vBent.x * cos(b) - vBent.y * sin(b), vBent.x * sin(b) + vBent.y * cos(b));
  gl_Position = vec4(vec2((b + turn) / ca.y + 0.5, polarUv(vBent, ca).y) * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const GLSL_CAUSTIC_FS = GLSL_HEAD + `
in vec2 vFlat;
in vec2 vBent;
out vec4 outColor;
void main() {
  vec2 fx = dFdx(vFlat), fy = dFdy(vFlat), bx = dFdx(vBent), by = dFdy(vBent);
  float flatArea = abs(fx.x * fy.y - fx.y * fy.x);
  float bentArea = abs(bx.x * by.y - bx.y * by.x);
  outColor = vec4(min(flatArea / max(bentArea, 1e-12), 6.0) * U[${S + 22}].w, 0.0, 0.0, 1.0);
}
`;

export const GLSL_ACC_FS = GLSL_COMMON + `
float mapAt(vec2 uv) {
  float to = textureLod(causticFresh, uv, 0.0).r;
  return U[${S + 16}].z >= 1.0 ? to : mix(textureLod(causticFrom, uv, 0.0).r, to, U[${S + 16}].z);
}
void main() {
  float r = max(U[${S + 20}].x * exp(-vUv.y * U[${S + 21}].y), U[${S + 20}].y);
  float fresh = mapAt(vUv);
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0471976;
    fresh += mapAt(vUv + r * 0.5 * vec2(cos(a), sin(a)));
    fresh += mapAt(vUv + r * vec2(cos(a + 0.5235988), sin(a + 0.5235988)));
  }
  fresh /= 13.0;
  float prev = textureLod(causticPrev, vUv, 0.0).r;
  outColor = vec4(mix(prev, fresh, U[${S + 16}].y), 0.0, 0.0, 1.0);
}
`;

export const GLSL_CURTAIN_FS = GLSL_COMMON + `
void main() {
  bool ripOn = U[0].z > 0.5; float abyssMix = U[0].w;
  vec4 clk0 = U[${CLOCK_BASE}];
  int steps = int(U[1].x); float rayAmt = U[1].z;
  float blur = U[15].x; float gustClock = U[15].z; float stretch = U[15].w;
  vec4 cam = U[${S}]; vec3 sunW = U[${S + 1}].xyz; float waveScale = U[${S + 1}].w;
  float curtainPow = U[${S + 5}].w; float curtainGain = U[${S + 6}].w;
  float sigmaV = U[${S + 7}].w; float marchMax = U[${S + 8}].w;
  float lensPerM = U[${S + 9}].w; vec3 beamM = U[${S + 10}].xyz; float chopFall = U[${S + 10}].w;
  vec4 curt = U[${S + 12}]; vec4 curt2 = U[${S + 13}]; vec4 tgt = U[${S + 14}];
  if (rayAmt <= 0.0 || abyssMix >= 1.0) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec3 v = viewDir(vUv, U[0].x / U[0].y);
  float camZ = -cam.w;
  float tSurf = v.z > 1e-4 ? cam.w / v.z : 1e6;
  float tEnd = min(min(tSurf, marchMax), sandAt(vUv, U[0].x / U[0].y));
  uvec2 pix = uvec2(vUv * tgt.xy);
  float jit = fract(texelFetch(blue, ivec2(pix % uvec2(64u)), 0).r + tgt.z);
  vec3 acc = vec3(0.0);
  float gap = 0.0;
  float wsum = 0.0;
  float slide = max(length(v.xy - sunW.xy * (v.z / sunW.z)), 0.12) * waveScale;
  float pixel = 2.0 * cam.z / tgt.y * waveScale;
  for (int i = 0; i < steps; i++) {
    float fi = (float(i) + jit) / float(steps);
    float t = tEnd * fi * sqrt(fi);
    float dt = tEnd * 1.5 * sqrt(fi) / float(steps);
    vec3 x = v * t + vec3(0.0, 0.0, camZ);
    float d = max(-x.z, 0.0);
    vec2 q = (x.xy + sunW.xy * (d / sunW.z)) * waveScale;
    vec2 lens = vec2(stretch, 1.0) * (lensPerM * (min(d, curt2.w) + 0.4 * max(d - curt2.w, 0.0)) * (1.0 + blur));
    float foot = (slide * dt + 2.0 * pixel * t) / (1.0 + 0.5 * d);
    float raw = caustic(q, lens, curt.x + curt.y * d + 0.4 * foot, gustAt(q, gustClock) * exp(-d * chopFall - foot * curt2.y), ripOn);
    float light = (raw - 1.0) / (1.0 + curt2.x * foot);
    float lit = min(pow(max(light, 1e-6), curtainPow), 3.0);
    float silt = 0.35 + 1.3 * vn(x * 0.3 + clk0.xyz);
    float span = exp(-sigmaV * t) * dt;
    float w = span * smoothstep(0.15, 1.1, d);
    acc += exp(-beamM * (d / sunW.z + t)) * (lit * silt * w);
    gap += max(min(light, 0.0), -curt2.z) * w;
    wsum += span;
  }
  float g = curt.z;
  float ph = min(pow((1.0 + g * g) / (1.0 + g * g - 2.0 * g * dot(v, sunW)), 1.5), 1.7);
  float fill = wsum > 0.0 ? (1.0 - exp(-sigmaV * tEnd)) / wsum : 0.0;
  vec3 shaft = acc * (fill * ph * rayAmt * curtainGain);
  vec4 now = vec4(sqrt(shaft / (1.0 + shaft)), max(1.0 + gap * fill * min(rayAmt * 3.0, 1.0), 0.0));
  outColor = mix(textureLod(history, vUv, 0.0), now, U[${S + 16}].x);
}
`;

export const GLSL_FS = GLSL_COMMON + `
void main() {
  vec2 res = U[0].xy; bool ripOn = U[0].z > 0.5; float abyssMix = U[0].w;
  vec4 clk0 = U[${CLOCK_BASE}]; vec4 clk2 = U[${CLOCK_BASE + 2}];
  float tilt = U[1].y; float rayAmt = U[1].z;
  vec3 shallow = U[2].xyz; float fogLo = U[2].w;
  vec3 deep = U[3].xyz; float fogHi = U[3].w;
  vec3 abyss = U[4].xyz; float exposure = U[4].w;
  vec3 rayCol = U[5].xyz;
  vec3 moteCol = U[7].xyz; float moteAmt = U[7].w;
  vec3 glint = U[8].xyz;
  float srcH = U[9].x; float fogContrast = U[9].y; float fogScale = U[9].z; float glintAmt = U[9].w;
  float fadeAt = U[11].z; float fadeSpan = U[11].w;
  float poolLit = U[12].z;
  vec3 ambLight = U[13].xyz; vec3 beamLight = U[14].xyz;
  float gustClock = U[15].z; float stretch = U[15].w;
  vec3 glow = U[16].xyz; vec3 beamAbs = U[17].xyz; float sunSide = U[17].w;
  vec4 cam = U[${S}]; float waveScale = U[${S + 1}].w; vec3 sunAir = U[${S + 2}].xyz; float windowAmt = U[${S + 2}].w;
  vec3 hor = U[${S + 4}].xyz; float mirrorDark = U[${S + 4}].w; vec3 sunC = U[${S + 6}].xyz;
  vec3 ext = U[${S + 9}].xyz; vec4 curt = U[${S + 12}]; vec4 win = U[${S + 15}];

  vec2 uv = vUv;
  float aspect = res.x / res.y;
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);
  float tSand = sandAt(uv, aspect);

  float fog = 0.5;
  float curtain = 0.0;
  vec3 col = abyss;
  if (abyssMix < 1.0) {
    vec3 v = viewDir(uv, aspect);
    float camZ = -cam.w;
    float tSurf = v.z > 1e-4 ? cam.w / v.z : 1e6;

    // Haze sheets and motes after ideas in Holtsetio's Aurelia (MIT); caustics after Evan Wallace's webgl-water (MIT)
    vec3 churn = vec3(0.37, 0.11, clk0.w);
    float hz = 0.0;
    float hw = 0.0;
    for (int l = 0; l < 3; l++) {
      float d = l == 0 ? ${f(HAZE[0])} : (l == 1 ? ${f(HAZE[1])} : ${f(HAZE[2])});
      float w = smoothstep(0.0, d, min(tSurf, tSand) - d) * (1.0 - 0.25 * float(l));
      vec3 q = (v * d + vec3(0.0, 0.0, camZ)) * (fogScale * curt.w) + clk0.xyz + vec3(float(l) * 5.3, 0.0, 0.0);
      hz += (vn(q) * 0.65 + vn(q * 2.0 + churn) * 0.35) * w;
      hw += w;
    }
    fog = clamp(((hz + 0.075) / (hw + 0.15) - 0.5) * fogContrast + 0.5, 0.0, 1.0);

    vec2 dir = vec2(sin(tilt), -cos(tilt));
    vec2 src = vec2(0.0, 0.5) - dir * (0.5 + srcH);
    vec2 pd = vec2(p.x - (src.x - dir.x / dir.y * (src.y - 1.0)), 1.0 - uv.y) / vec2(aspect * 0.58, 1.15);
    float sunPool = exp(-1.5 * dot(pd, pd));
    float pool = sunPool * poolLit;

    vec3 sunk = exp(-beamAbs * (1.0 - uv.y));
    vec3 body = mix(shallow, deep, 1.0 - fadeAt * exp(-(1.0 - uv.y) * fadeSpan)) * (ambLight + beamLight * sunk * sunPool);
    body *= mix(fogLo, fogHi, fog);
    float over = max(body.r, max(body.g, body.b));
    if (over > 1.0) { body = mix(body / over, vec3(1.0), clamp((over - 1.0) * 0.3, 0.0, 1.0)); }
    col = acesInv(min(pow(max(body, vec3(0.0)), vec3(2.2)), vec3(0.95))) / exposure;
    col += glint * (pool * pool * 0.6) * glintAmt;
    float side = clamp(0.5 + sunSide * p.x / aspect, 0.0, 1.0);
    col += glow * (side * side * smoothstep(0.35, 1.0, uv.y) * 0.5);

    vec3 skyLight = vec3(0.0);
    if (windowAmt > 0.0 && tSurf < 80.0) {
      vec2 q0 = (v.xy * tSurf) * waveScale;
      float gust = gustAt(q0, gustClock);
      vec2 q = q0 + (vec2(vn(vec3(q0 * 0.22, gustClock * 0.5 + 7.0)), vn(vec3(q0 * 0.22 + 13.1, gustClock * 0.5 + 3.0))) - 0.5) * 1.6;
      float px = tSurf * 2.0 * cam.z / res.y * waveScale / max(v.z, 0.1);
      vec2 sl = vec2(0.0);
      vec2 slEdge = vec2(0.0);
      float spread = win.w;
      float spreadEdge = win.w;
      for (int i = 0; i < ${ALL}; i++) {
        vec4 w = U[${WAVE_BASE} + i];
        float k = length(w.xy);
        float a = w.z * (i < ${SWELL_COUNT} ? 1.0 : (i < ${WAVE_COUNT} ? gust : max(gust, 0.45)));
        float seen = clamp(6.2832 / (k * px) * 0.5 - 1.0, 0.0, 1.0);
        float share = i < ${SWELL_COUNT} ? 1.0 : (i < ${WAVE_COUNT} ? win.z * exp(-0.12 * tSurf) : 0.0);
        vec2 g = w.xy * (a * seen * cos(dot(w.xy, q) - w.w));
        sl += g;
        slEdge += g * share;
        float ak2 = 0.5 * (a * k) * (a * k);
        spread += ak2 * (1.0 - seen * seen);
        spreadEdge += ak2 * (1.0 - seen * seen * share * share);
      }
      if (ripOn) {
        vec2 rg = ripSlope(ripUv(q0));
        sl += rg;
        slEdge += rg;
      }
      vec3 n = normalize(vec3(-sl, 1.0));
      float ci = max(dot(v, n), 1e-3);
      float ce = max(dot(v, normalize(vec3(-slEdge, 1.0))), 1e-3);
      float edge = win.x + win.y * sqrt(spreadEdge) + 3.6 * v.z * sqrt(max(1.0 - v.z * v.z, 0.0)) * (2.0 * cam.z / res.y);
      float through = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, 1.776889 * (1.0 - ce * ce));
      float cte = sqrt(max(1.0 - 1.776889 * (1.0 - ce * ce), 1e-4));
      float rs = (1.333 * ce - cte) / (1.333 * ce + cte);
      float rp = (1.333 * cte - ce) / (1.333 * cte + ce);
      float T = (1.0 - 0.5 * min(rs * rs + rp * rp, 2.0)) * through;
      vec3 r = normalize(1.333 * v + (cte - 1.333 * ce) * normalize(vec3(-slEdge, 1.0)));
      vec3 rim = hor * (smoothstep(1.0 - 2.5 * edge, 1.0 - 0.3 * edge, 1.776889 * (1.0 - ce * ce)) * through * 0.7);
      vec3 h = normalize(1.333 * v - sunAir);
      h = h.z < 0.0 ? -h : h;
      float ch = max(dot(h, n), 1e-3);
      float tan2 = (1.0 - ch * ch) / (ch * ch);
      float m2 = spread + 0.006;
      float sparkle = exp(-tan2 / m2) * sqrt(0.006 / m2) * 3.0 * T;
      float flat2 = 1.776889 * (1.0 - v.z * v.z);
      float cs = dot(normalize(vec3(1.333 * v.xy, sqrt(max(1.0 - flat2, 0.0)))), sunAir) * step(flat2, 1.0);
      float halo = 0.3 * exp((cs - 1.0) * 90.0) + 0.06 * exp((cs - 1.0) * 10.0);
      vec3 light = sky(r) * T + rim + sunC * (0.5 * sparkle / (1.0 + sparkle) + halo * through);
      vec3 reach = exp(-ext * tSurf) * min(windowAmt * 4.0, 1.0);
      float shade = mix(0.75, 0.3 + 1.6 * clamp(1.0 + v.z - 2.0 * ci * n.z, 0.0, 1.0), exp(-tSurf / 6.0));
      float mirror = mirrorDark * (1.0 - T) * shade;
      col *= mix(1.0, mirror, reach.g);
      skyLight = light * (windowAmt * reach);
    }

    if (rayAmt > 0.0) {
      vec4 c = curtainAt(uv);
      col = col * c.a + rayCol * c.rgb;
      curtain = dot(c.rgb, vec3(0.3, 0.6, 0.1)) * 6.0;
    }
    col += skyLight;
  }

  col = mix(col, abyss * mix(0.75, 1.25, uv.y) * mix(0.8, 1.2, mix(fog, 0.5, abyssMix)), abyssMix);

  vec4 fl = U[${S + 17}];
  if (fl.x > 0.0) {
    vec3 vf = viewDir(vec2(uv.x, uv.y - fl.y), aspect);
    if (vf.z < -1e-4) {
      vec4 fa = U[${S + 18}]; vec4 fb = U[${S + 19}]; vec4 fc = U[${S + 20}];
      vec4 ca = U[${S + 21}]; vec4 cb = U[${S + 22}];
      float t = fl.z / -vf.z;
      vec2 fp = vf.xy * t;
      vec2 cuv = polarUv(fp, ca);
      float inside = smoothstep(0.0, 0.05, cuv.y) * smoothstep(0.0, 0.15, 1.0 - cuv.y) * smoothstep(0.0, 0.05, min(cuv.x, 1.0 - cuv.x));
      float foot = 2.0 * cam.z / res.y * t / max(-vf.z, 0.05);
      float lod = log2(max(foot * sqrt(max(-vf.z, 0.05)) * fb.w / (length(fp) * ca.y), 1.0));
      float cst = mix(1.0, textureLod(causticMap, cuv, lod).r / cb.w, inside);
      float node = pow(clamp(cst - 1.0, 1e-6, 6.0), 1.3) * fc.z;
      float grain = 1.0 + fc.w * (vn(vec3(fp * 1.3, 4.1)) - 0.5);
      vec3 lit = (fa.xyz + fb.xyz * cst) * grain;
      vec3 sandLin = acesInv(min(pow(max(lit, vec3(0.0)), vec3(2.2)), vec3(0.95))) / exposure + rayCol * node;
      col = mix(col, sandLin, exp(-t / fa.w) * fl.x);
    }
  }

  float motes = 0.0;
  for (int l = 0; l < ${MOTE_LAYERS}; l++) {
    float fl = float(l);
    vec4 layer = U[${MOTE_BASE} + l];
    float cell = layer.z;
    vec2 g = p / cell + vec2(512.0, 512.0) + layer.xy;
    uvec2 id = uvec2(vec2(wrap(floor(g.x), 1024.0), wrap(floor(g.y), 1024.0)));
    vec2 f = fract(g);
    uint h = hash(id.x + hash(id.y + hash(uint(l) + 7u)));
    float h1 = float(h & 255u) / 255.0;
    float h2 = float((h >> 8u) & 255u) / 255.0;
    float h3 = float((h >> 16u) & 255u) / 255.0;
    float h4 = float(h >> 24u) / 255.0;
    float r = min(max(cell * (l == 0 ? 0.2 : 0.09) * (0.6 + h3 * 0.8), 1.5 / res.y), cell * 0.48);
    vec2 c = clamp(0.5 + (l == 0 ? 0.4 : 1.0) * (0.5 * vec2(h1, h2) - 0.25 + 0.12 * vec2(sin(clk2.x + h3 * 6.283), cos(clk2.y + h1 * 6.283))), vec2(r / cell), vec2(1.0 - r / cell));
    float k = max(1.0 - length(f - c) * cell / r, 0.0);
    float m = l == 0 ? k * k * 0.22 : k * k * k;
    float flicker = 0.55 + 0.45 * sin(clk2.z + float((h >> 8u) & 255u) * clk2.w + h4 * 40.0);
    float dm = layer.w * (0.6 + 0.8 * float(hash(h) & 255u) / 255.0);
    float behind = smoothstep(-0.1, 0.1, (dm - tSand) / dm);
    motes += m * flicker * step(l == 0 ? 0.82 : 0.7, h4) * (1.0 - fl * 0.25) * (1.0 - behind);
  }
  col += moteCol * motes * moteAmt * (0.6 + curtain * 1.5 * (1.0 - abyssMix));

  col = pow(max(aces(col * exposure), vec3(1e-6)), vec3(1.0 / 2.2));
  uvec2 pix = uvec2(uv * res);
  col += (float(hash(pix.x + hash(pix.y)) & 255u) / 255.0 - 0.5) / 255.0;
  outColor = vec4(col, 1.0);
}
`;
