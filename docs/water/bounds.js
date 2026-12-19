// Per-channel bounds of a scene texture behind each glass lens, for BackdropHandle.reportBehind()

// Cells in the pooled grid
const MAX_CELLS = 4096;
// Scene texels per side that the first pool pass folds into one
const FIRST_FOLD = 8;
// Least ms of frame time between two readback starts
const CADENCE = 100;
// ms of frame time before an unsignaled WebGL2 fence is dropped
const STALL = 2000;
// ms of each release window: a bound narrows only at a window's end, to that window's extreme
const HOLD = 2000;
// 0–1: the most a bound narrows per window
const RELEASE = 64 / 255;
// 0–1: a widened bound reaches this far past the scene, and narrows only when it sits farther out than SLACK
const HEADROOM = 16 / 255;
const SLACK = 32 / 255;
// The registry stores a report only past this, per channel
const STEP = 2 / 255;
// CSS px an outline may move before its report is sent again; the registry drops it at 8
const MOVE = 4;
// Mirror pack.ts: the draw box's pad and the join radius a merged neck grows within, CSS px
const PAD = 2;
const JOIN = 24;
// Half the bezel slope cap in the lens shaders
const TILT = 5;
// Mirror TEXT_FAR in the lens shaders: CSS px past a text box that its guard reaches
const TEXT_FAR = 6;

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1), 0.0, 1.0);
}`;

// Rows below uHalf hold the min pool and the rest the max pool; source rows from uMaxAt hold the source's max pool
const POOL_GLSL = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uSrc;
uniform ivec2 uSize;
uniform int uFold;
uniform int uHalf;
uniform int uMaxAt;
uniform bool uFlip;
out vec4 outColor;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy);
  bool high = o.y >= uHalf;
  ivec2 base = ivec2(o.x, high ? o.y - uHalf : o.y) * uFold;
  ivec2 end = min(base + uFold, uSize);
  vec3 acc = high ? vec3(0.0) : vec3(1.0);
  for (int y = base.y; y < end.y; y++) {
    int row = (uFlip ? uSize.y - 1 - y : y) + (high ? uMaxAt : 0);
    for (int x = base.x; x < end.x; x++) {
      vec3 c = texelFetch(uSrc, ivec2(x, row), 0).rgb;
      acc = high ? max(acc, c) : min(acc, c);
    }
  }
  outColor = vec4(acc, 1.0);
}`;

// Mirrors POOL_GLSL
const POOL_WGSL = /* wgsl */`
struct Pool { size: vec2i, fold: i32, half: i32, maxAt: i32, flip: i32 }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<uniform> pool: Pool;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i & 1u) * 4u) - 1.0, f32((i & 2u) * 2u) - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let o = vec2i(at.xy);
  let high = o.y >= pool.half;
  let base = vec2i(o.x, select(o.y, o.y - pool.half, high)) * pool.fold;
  let end = min(base + vec2i(pool.fold), pool.size);
  var acc = select(vec3f(1.0), vec3f(0.0), high);
  for (var y = base.y; y < end.y; y++) {
    let row = select(y, pool.size.y - 1 - y, pool.flip != 0) + select(0, pool.maxAt, high);
    for (var x = base.x; x < end.x; x++) {
      let c = textureLoad(src, vec2i(x, row), 0).rgb;
      acc = select(min(acc, c), max(acc, c), high);
    }
  }
  return vec4f(acc, 1.0);
}`;

/* The grid for a scene: scene texels per cell side, the fold of each pool pass, and the grid's columns and rows */
export function poolPlan (width, height) {
  let cell = Math.max(1, Math.ceil(Math.sqrt((width * height) / MAX_CELLS)));
  for (;;) {
    const first = Math.min(FIRST_FOLD, cell);
    const second = Math.ceil(cell / first);
    cell = first * second;
    const cols = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    if (cols * rows <= MAX_CELLS) return { cell, folds: second > 1 ? [first, second] : [first], cols, rows };
    cell += 1;
  }
}

/* CSS px past an outline's box that its lens can read: refraction at the steepest bezel and the densest index, blur, the draw box's pad, and one scene texel of filtering */
export function lensReach (glass, texel = 1, merged = false) {
  // 1.01 mirrors the lens shaders' floor on the red channel's index
  const eta = Math.max(1.01, Math.max(1, glass.ior || 1) + Math.max(0, glass.dispersion || 0));
  const bend = Math.atan(TILT) - Math.asin(TILT / Math.hypot(TILT, 1) / eta);
  return Math.max(0, glass.strength || 0) * Math.tan(bend) + Math.max(0, glass.blur || 0) + PAD + Math.max(1, texel) + (merged ? JOIN : 0);
}

/* Measures a scene texture's bounds behind each lens on a cadence and reports them through `handle`; options: { handle, gl } or { handle, device }, and `bottomUp` (row 0 is the bottom; GL's default) */
export function createSceneBounds (options) {
  const { handle } = options;
  const bottomUp = options.bottomUp ?? !!options.gl;
  const pool = options.gl ? glPool(options.gl) : gpuPool(options.device, () => handle.request());
  // Rises on a new scene target or size and on dispose; a readback from an older one is dropped
  let gen = 0;
  let sceneKey = null;
  let sceneW = 0;
  let sceneH = 0;
  let owed = true;
  let lastStart = -Infinity;
  let pending = null;
  let grid = null;
  let whole = null;
  // A grid landed that no update has reported from
  let fresh = false;
  // A bound narrowed or held in the last report pass
  let settling = false;
  let stamp = 0;
  let disposed = false;
  const envs = new Map();
  const target = { dark: [0, 0, 0], bright: [0, 0, 0] };
  const typical = { dark: [0, 0, 0], bright: [0, 0, 0] };
  const box = { left: 0, top: 0, right: 0, bottom: 0, cx: 0, cy: 0, w: 0, h: 0 };
  const corner = { x: 0, y: 0 };
  // `record` true collects main-thread ms per update and per GPU map, and the value reports sent per outline (null for the whole canvas)
  const stats = { started: 0, landed: 0, dropped: 0, record: false, sent: new Map(), widened: 0, narrowed: 0, anchored: 0, ms: [], mapMs: [] };

  function drop (p) {
    stats.dropped++;
    pool.free(p);
  }

  function land (p, data) {
    if (p !== pending) return;
    pending = null;
    if (disposed || !data || p.gen !== gen || !handle.canvas.isConnected) {
      drop(p);
      if (!disposed && p.gen === gen) {
        owed = true;
        // A failed GPU map lands outside a frame, so it asks for the one that reads again
        if (handle.canvas.isConnected) handle.request();
      }
      return;
    }
    stats.landed++;
    if (stats.record && p.ms !== undefined) stats.mapMs.push(p.ms);
    grid = { cols: p.plan.cols, rows: p.plan.rows, cell: p.plan.cell, width: p.width, height: p.height, data };
    whole = null;
    fresh = true;
    handle.request();
  }

  /* Call on every frame that has a scene, after the scene draws; `drew` is true when the scene changed this frame */
  function update (frame, texture, width, height, drew) {
    if (disposed) return;
    const t0 = performance.now();
    let wants = false;
    if (texture !== sceneKey || width !== sceneW || height !== sceneH) {
      gen++;
      sceneKey = texture;
      sceneW = width;
      sceneH = height;
      grid = null;
      whole = null;
      owed = true;
    }
    if (drew) owed = true;
    if (pending) {
      const data = pool.poll(pending);
      if (data) land(pending, data);
      // A GPU map lands by itself and asks for its frame
      else if (pool.polls) {
        if (data === false || frame.now - lastStart > STALL) land(pending, null);
        else wants = true;
      }
    }
    if (!pending && owed && width > 0 && height > 0) {
      // A pool that cannot start yet (a GPU pipeline building, a lost context) asks for no frames
      if (frame.now - lastStart < CADENCE) wants = true;
      else {
        const plan = poolPlan(width, height);
        pending = pool.start(texture, width, height, bottomUp, plan, (p, data) => land(p, data));
        if (pending) {
          Object.assign(pending, { gen, plan, width, height });
          lastStart = frame.now;
          owed = false;
          stats.started++;
          wants = pool.polls;
        }
      }
    }
    settling = !!grid && reportAll(frame);
    if (settling) wants = true;
    if (wants) handle.request();
    if (stats.record) stats.ms.push(performance.now() - t0);
  }

  // True while a bound narrows
  function reportAll (frame) {
    const rect = frame.rect;
    if (!rect || !(rect.width > 0 && rect.height > 0)) return false;
    const sx = grid.width / rect.width;
    const sy = grid.height / rect.height;
    stamp++;
    fresh = false;
    let busy = false;
    whole ??= cellBounds(grid, 0, 0, grid.cols - 1, grid.rows - 1, { dark: [0, 0, 0], bright: [0, 0, 0] });
    box.cx = box.cy = box.w = box.h = 0;
    busy = feed(null, whole, frame.now, rect) || busy;
    for (const lens of frame.lenses) {
      const outline = lens.outline;
      // A nested lens reads its parent's output, which these scene bounds do not describe
      if (!outline.look || outline.depth > 0 || !sampleRect(lens, rect, Math.max(1 / sx, 1 / sy))) continue;
      const c0 = Math.max(0, Math.floor((box.left * sx) / grid.cell));
      const r0 = Math.max(0, Math.floor((box.top * sy) / grid.cell));
      const c1 = Math.min(grid.cols - 1, Math.floor((Math.ceil(box.right * sx) - 1) / grid.cell));
      const r1 = Math.min(grid.rows - 1, Math.floor((Math.ceil(box.bottom * sy) - 1) / grid.cell));
      if (c1 < c0 || r1 < r0) continue;
      busy = feed(outline, cellBounds(grid, c0, r0, c1, r1, target), frame.now, rect) || busy;
      feedTexts(outline, rect, sx, sy);
    }
    for (const [key, env] of envs) {
      if (env.stamp !== stamp) envs.delete(key);
    }
    return busy;
  }

  // The outline's box in canvas CSS px, cut to its clip, grown by its reach, and cut to the canvas; false when empty
  function sampleRect (lens, rect, texel) {
    const o = lens.outline;
    const r = o.rect;
    if (!r || !(o.frameW > 0 && o.frameH > 0)) return false;
    const kx = r.width / o.frameW;
    const ky = r.height / o.frameH;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = 0; i < 4; i++) {
      o.toFrame(i & 1 ? o.maxX : o.minX, i & 2 ? o.maxY : o.minY, corner);
      const x = r.left + corner.x * kx - rect.left;
      const y = r.top + corner.y * ky - rect.top;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
    box.cx = (left + right) / 2;
    box.cy = (top + bottom) / 2;
    box.w = right - left;
    box.h = bottom - top;
    const clip = lens.clip;
    if (clip) {
      left = Math.max(left, clip.x);
      top = Math.max(top, clip.y);
      right = Math.min(right, clip.x + clip.width);
      bottom = Math.min(bottom, clip.y + clip.height);
    }
    if (!(right > left && bottom > top)) return false;
    const reach = lensReach(o.look.glass, texel, !!lens.group);
    box.left = Math.max(0, left - reach);
    box.top = Math.max(0, top - reach);
    box.right = Math.min(rect.width, right + reach);
    box.bottom = Math.min(rect.height, bottom + reach);
    return box.right > box.left && box.bottom > box.top;
  }

  // Each text box's extremes, which its shadow reads, and its medians, which its ink reads so a few specks do not pin it;
  // from the grid under the box and TEXT_FAR past it
  function feedTexts (o, rect, sx, sy) {
    const n = o.texts?.[0];
    const r = o.rect;
    if (!(n > 0) || !r || !(o.frameW > 0 && o.frameH > 0)) return false;
    const kx = r.width / o.frameW;
    const ky = r.height / o.frameH;
    for (let i = 0; i < n; i++) {
      const at = 2 + 6 * i;
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (let c = 0; c < 4; c++) {
        o.toFrame(o.texts[at + (c & 1 ? 2 : 0)], o.texts[at + (c & 2 ? 3 : 1)], corner);
        const x = r.left + corner.x * kx - rect.left;
        const y = r.top + corner.y * ky - rect.top;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
      const c0 = Math.max(0, Math.floor((Math.max(0, left - TEXT_FAR) * sx) / grid.cell));
      const r0 = Math.max(0, Math.floor((Math.max(0, top - TEXT_FAR) * sy) / grid.cell));
      const c1 = Math.min(grid.cols - 1, Math.floor((Math.ceil(Math.min(rect.width, right + TEXT_FAR) * sx) - 1) / grid.cell));
      const r1 = Math.min(grid.rows - 1, Math.floor((Math.ceil(Math.min(rect.height, bottom + TEXT_FAR) * sy) - 1) / grid.cell));
      if (c1 < c0 || r1 < r0) continue;
      cellBounds(grid, c0, r0, c1, r1, target);
      cellTypical(grid, c0, r0, c1, r1, typical);
      handle.reportBehind(o, target.dark, target.bright, i, typical.dark, typical.bright);
    }
    return false;
  }

  // Widens at once past HEADROOM; true while a narrowing waits for its window's end
  function feed (key, t, now, rect) {
    let env = envs.get(key);
    let first = false;
    if (!env) {
      env = { dark: [...t.dark], bright: [...t.bright], sentDark: [0, 0, 0], sentBright: [1, 1, 1], lowest: [...t.dark], highest: [...t.bright], since: now, cx: 0, cy: 0, w: 0, h: 0, cw: 0, ch: 0, stamp };
      envs.set(key, env);
      first = true;
    }
    env.stamp = stamp;
    const ends = now - env.since >= HOLD;
    let waiting = false;
    for (let i = 0; i < 3; i++) {
      env.lowest[i] = Math.min(env.lowest[i], t.dark[i]);
      env.highest[i] = Math.max(env.highest[i], t.bright[i]);
      // Waits on the sample, not the window's extreme, which holds an old one after the scene freezes
      if (t.dark[i] < env.dark[i]) env.dark[i] = Math.max(0, t.dark[i] - HEADROOM);
      else if (t.dark[i] - env.dark[i] > SLACK) {
        if (ends && env.lowest[i] - env.dark[i] > SLACK) env.dark[i] = Math.min(env.lowest[i] - HEADROOM, env.dark[i] + RELEASE);
        waiting = true;
      }
      if (t.bright[i] > env.bright[i]) env.bright[i] = Math.min(1, t.bright[i] + HEADROOM);
      else if (env.bright[i] - t.bright[i] > SLACK) {
        if (ends && env.bright[i] - env.highest[i] > SLACK) env.bright[i] = Math.max(env.highest[i] + HEADROOM, env.bright[i] - RELEASE);
        waiting = true;
      }
      if (ends) {
        env.lowest[i] = t.dark[i];
        env.highest[i] = t.bright[i];
      }
    }
    if (ends) env.since = now;
    let wider = false;
    let narrower = false;
    for (let i = 0; i < 3; i++) {
      // A sent bound holds the sample, also where the clamp at 0 or 1 moves it less than STEP
      if (env.dark[i] < env.sentDark[i] - STEP || env.bright[i] > env.sentBright[i] + STEP || t.dark[i] < env.sentDark[i] || t.bright[i] > env.sentBright[i]) wider = true;
      if (env.dark[i] > env.sentDark[i] + STEP || env.bright[i] < env.sentBright[i] - STEP) narrower = true;
    }
    const values = first || wider || narrower;
    const moved = Math.abs(box.cx - env.cx) >= MOVE || Math.abs(box.cy - env.cy) >= MOVE || Math.abs(box.w - env.w) >= MOVE
      || Math.abs(box.h - env.h) >= MOVE || rect.width !== env.cw || rect.height !== env.ch;
    if (values || moved) {
      handle.reportBehind(key, env.dark, env.bright);
      env.cx = box.cx;
      env.cy = box.cy;
      env.w = box.w;
      env.h = box.h;
      env.cw = rect.width;
      env.ch = rect.height;
      if (values) {
        env.sentDark.splice(0, 3, ...env.dark);
        env.sentBright.splice(0, 3, ...env.bright);
        if (stats.record) {
          stats.sent.set(key, (stats.sent.get(key) ?? 0) + 1);
          if (wider) stats.widened++;
          if (narrower) stats.narrowed++;
        }
      } else if (stats.record) stats.anchored++;
    }
    return waiting;
  }

  return {
    stats,
    /* True when no readback is owed or in flight and no bound is narrowing; the scene then needs no more frames */
    get idle () {
      return !pending && !owed && !fresh && !settling;
    },
    /* The last grid that landed: { cols, rows, cell, width, height, data } with the min pool's rows first, row 0 at the top, RGBA bytes; or null */
    get grid () {
      return grid;
    },
    update,
    /* Call on a frame with no lens: the registry dropped each outline's report, so one that returns is reported again */
    forget () {
      envs.clear();
    },
    /* Frees the pool and drops a readback in flight. `lost`: the context or device is gone, so nothing is deleted */
    dispose (lost = false) {
      if (disposed) return;
      disposed = true;
      gen++;
      if (pending) drop(pending);
      pending = null;
      grid = null;
      envs.clear();
      pool.dispose(lost);
    },
  };
}

// Per channel, the median of the cells' minimums and of their maximums
const lows = [[], [], []];
const highs = [[], [], []];
function cellTypical (grid, c0, r0, c1, r1, out) {
  const { cols, rows, data } = grid;
  for (let k = 0; k < 3; k++) lows[k].length = highs[k].length = 0;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const lo = (r * cols + c) * 4;
      const hi = ((r + rows) * cols + c) * 4;
      for (let k = 0; k < 3; k++) {
        lows[k].push(data[lo + k]);
        highs[k].push(data[hi + k]);
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    lows[k].sort((a, b) => a - b);
    highs[k].sort((a, b) => a - b);
    out.dark[k] = lows[k][lows[k].length >> 1] / 255;
    out.bright[k] = highs[k][highs[k].length >> 1] / 255;
  }
  return out;
}

// Per-channel lowest of the min pool and highest of the max pool over cells c0..c1 × r0..r1, as 0–1
function cellBounds (grid, c0, r0, c1, r1, out) {
  const { cols, rows, data } = grid;
  let dr = 255, dg = 255, db = 255, br = 0, bg = 0, bb = 0;
  for (let r = r0; r <= r1; r++) {
    let lo = (r * cols + c0) * 4;
    let hi = ((r + rows) * cols + c0) * 4;
    for (let c = c0; c <= c1; c++, lo += 4, hi += 4) {
      if (data[lo] < dr) dr = data[lo];
      if (data[lo + 1] < dg) dg = data[lo + 1];
      if (data[lo + 2] < db) db = data[lo + 2];
      if (data[hi] > br) br = data[hi];
      if (data[hi + 1] > bg) bg = data[hi + 1];
      if (data[hi + 2] > bb) bb = data[hi + 2];
    }
  }
  out.dark[0] = dr / 255;
  out.dark[1] = dg / 255;
  out.dark[2] = db / 255;
  out.bright[0] = br / 255;
  out.bright[1] = bg / 255;
  out.bright[2] = bb / 255;
  return out;
}

// Each pass writes a target twice its pooled height: the min pool, then the max pool
function passSizes (width, height, folds) {
  const sizes = [];
  let w = width, h = height;
  for (const fold of folds) {
    w = Math.ceil(w / fold);
    h = Math.ceil(h / fold);
    sizes.push([w, h]);
  }
  return sizes;
}

/* Leaves GL at its defaults (default framebuffer, null program, vertex array, pack buffer, and unit 0, every flag off); rasterizer discard is put back */
function glPool (gl) {
  const flags = [gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.CULL_FACE, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.SAMPLE_COVERAGE];
  let built = null;
  let targets = [];
  let sized = '';
  let pbo = null;
  let pboBytes = 0;

  function build () {
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    const vs = shader(gl.VERTEX_SHADER, VERTEX);
    const fs = shader(gl.FRAGMENT_SHADER, POOL_GLSL);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`scene bounds: the pool shader failed: ${log}`);
    }
    const at = (name) => gl.getUniformLocation(program, name);
    return { program, vao: gl.createVertexArray(), src: at('uSrc'), size: at('uSize'), fold: at('uFold'), half: at('uHalf'), maxAt: at('uMaxAt'), flip: at('uFlip') };
  }

  function size (plan, width, height) {
    const key = `${width}x${height}`;
    if (key === sized) return;
    for (const t of targets) {
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.texture);
    }
    targets = passSizes(width, height, plan.folds).map(([w, h]) => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, 2 * h);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, fbo, w, h };
    });
    const bytes = plan.cols * plan.rows * 2 * 4;
    if (bytes !== pboBytes) {
      if (pbo) gl.deleteBuffer(pbo);
      pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      pboBytes = bytes;
    }
    sized = key;
  }

  // Reading state back costs about 1 ms in Chromium, so the pool leaves a fixed state instead, as the lens pass does
  function leave (discard) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(null);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindSampler(0, null);
    if (discard) gl.enable(gl.RASTERIZER_DISCARD);
  }

  return {
    polls: true,
    start (texture, width, height, bottomUp, plan) {
      if (gl.isContextLost()) return null;
      const discard = gl.isEnabled(gl.RASTERIZER_DISCARD);
      try {
        built ??= build();
        gl.activeTexture(gl.TEXTURE0);
        size(plan, width, height);
        for (const f of flags) gl.disable(f);
        gl.colorMask(true, true, true, true);
        gl.useProgram(built.program);
        gl.bindVertexArray(built.vao);
        gl.bindSampler(0, null);
        gl.uniform1i(built.src, 0);
        let src = texture;
        let srcW = width, srcH = height, maxAt = 0;
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fbo);
          gl.viewport(0, 0, t.w, 2 * t.h);
          gl.bindTexture(gl.TEXTURE_2D, src);
          gl.uniform2i(built.size, srcW, srcH);
          gl.uniform1i(built.fold, plan.folds[i]);
          gl.uniform1i(built.half, t.h);
          gl.uniform1i(built.maxAt, maxAt);
          gl.uniform1i(built.flip, i === 0 && bottomUp ? 1 : 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          src = t.texture;
          srcW = t.w;
          srcH = t.h;
          maxAt = t.h;
        }
        const last = targets[targets.length - 1];
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, last.fbo);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
        gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
        gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0);
        gl.pixelStorei(gl.PACK_SKIP_ROWS, 0);
        gl.readPixels(0, 0, last.w, 2 * last.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        // A fence is never signaled until its commands reach the GPU
        gl.flush();
        return { sync, bytes: pboBytes };
      } finally {
        leave(discard);
      }
    },
    poll (p) {
      if (gl.isContextLost()) return null;
      const status = gl.clientWaitSync(p.sync, 0, 0);
      if (status === gl.WAIT_FAILED) return false;
      if (status !== gl.ALREADY_SIGNALED && status !== gl.CONDITION_SATISFIED) return null;
      gl.deleteSync(p.sync);
      p.sync = null;
      const data = new Uint8Array(p.bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return data;
    },
    free (p) {
      if (p.sync && !gl.isContextLost()) gl.deleteSync(p.sync);
      p.sync = null;
    },
    dispose (lost) {
      if (lost || gl.isContextLost() || !built) return;
      for (const t of targets) {
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.texture);
      }
      gl.deleteBuffer(pbo);
      gl.deleteProgram(built.program);
      gl.deleteVertexArray(built.vao);
      targets = [];
      built = null;
    },
  };
}

function gpuPool (device, ready) {
  let pipeline = null;
  let failed = null;
  let targets = [];
  let sized = '';
  let first = null;
  let disposed = false;
  // One readback is in flight at a time, so its MAP_READ buffer is reused until the size changes
  let staging = null;
  const module = device.createShaderModule({ code: POOL_WGSL });
  device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
    primitive: { topology: 'triangle-list' },
  }).then((p) => {
    if (disposed) return;
    pipeline = p;
    ready();
  }, (err) => { failed = err; });

  function size (plan, width, height, bottomUp) {
    const key = `${width}x${height}`;
    if (key === sized) return;
    for (const t of targets) {
      t.texture.destroy();
      t.uniform.destroy();
    }
    first = null;
    const sizes = passSizes(width, height, plan.folds);
    targets = sizes.map(([w, h], i) => {
      const texture = device.createTexture({
        size: [w, 2 * h], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
      const uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const [srcW, srcH] = i === 0 ? [width, height] : sizes[i - 1];
      device.queue.writeBuffer(uniform, 0, new Int32Array([srcW, srcH, plan.folds[i], h, i === 0 ? 0 : srcH, i === 0 && bottomUp ? 1 : 0, 0, 0]));
      return { texture, view: texture.createView(), uniform, w, h, group: null };
    });
    for (let i = 1; i < targets.length; i++) targets[i].group = bind(targets[i - 1].view, targets[i].uniform);
    sized = key;
  }

  function bind (view, uniform) {
    return device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: view }, { binding: 1, resource: { buffer: uniform } }] });
  }

  return {
    polls: false,
    start (texture, width, height, bottomUp, plan, landed) {
      if (failed) throw failed;
      if (!pipeline || disposed) return null;
      size(plan, width, height, bottomUp);
      if (first?.texture !== texture) first = { texture, group: bind(texture.createView(), targets[0].uniform) };
      targets[0].group = first.group;
      const last = targets[targets.length - 1];
      const rowBytes = Math.ceil((last.w * 4) / 256) * 256;
      const bytes = rowBytes * 2 * last.h;
      if (!staging || staging.busy || staging.size !== bytes) {
        if (staging && !staging.busy) staging.buffer.destroy();
        staging = { buffer: device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), size: bytes, busy: false };
      }
      const stage = staging;
      const buffer = stage.buffer;
      stage.busy = true;
      const encoder = device.createCommandEncoder();
      for (const t of targets) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: t.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, t.group);
        pass.draw(3);
        pass.end();
      }
      encoder.copyTextureToBuffer({ texture: last.texture }, { buffer, bytesPerRow: rowBytes, rowsPerImage: 2 * last.h }, [last.w, 2 * last.h]);
      device.queue.submit([encoder.finish()]);
      const p = { buffer, data: null };
      buffer.mapAsync(GPUMapMode.READ).then(() => {
        if (p.buffer !== buffer) return;
        const t0 = performance.now();
        const mapped = new Uint8Array(buffer.getMappedRange());
        const width4 = last.w * 4;
        const data = new Uint8Array(width4 * 2 * last.h);
        for (let r = 0; r < 2 * last.h; r++) data.set(mapped.subarray(r * rowBytes, r * rowBytes + width4), r * width4);
        buffer.unmap();
        if (staging === stage) stage.busy = false;
        else buffer.destroy();
        p.buffer = null;
        p.ms = performance.now() - t0;
        landed(p, data);
      }, () => {
        if (p.buffer !== buffer) return;
        buffer.destroy();
        if (staging === stage) staging = null;
        p.buffer = null;
        landed(p, null);
      });
      return p;
    },
    poll: () => null,
    free (p) {
      p.buffer?.destroy();
      if (p.buffer && staging?.buffer === p.buffer) staging = null;
      p.buffer = null;
    },
    dispose () {
      disposed = true;
      pipeline = null;
      if (staging && !staging.busy) staging.buffer.destroy();
      staging = null;
      for (const t of targets) {
        t.texture.destroy();
        t.uniform.destroy();
      }
      targets = [];
      first = null;
    },
  };
}
