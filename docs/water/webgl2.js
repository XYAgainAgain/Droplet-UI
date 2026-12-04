import { GLSL_VS, GLSL_FS, GLSL_CURTAIN_FS, GLSL_CAUSTIC_VS, GLSL_CAUSTIC_FS, GLSL_ACC_FS } from './shaders/glsl.js';
import { UNIFORM_VEC4S, BLEND_AT, MAP_SIZE_AT, GRID_AT, ENCODE_AT, CURTAIN_AT, seabedShown, gridIndices } from './layout.js';
import { VOLUME_SIZE } from './noise.js';
import { RIPPLE_N } from './ripple.js';
import { BLUE_NOISE, BLUE_SIZE } from './bluenoise.js';

const ema = (prev, x) => (prev ? prev * 0.9 + x * 0.1 : x);
// showScene() draws rather than blits: Chromium reads a canvas filled only by a blit as black. The uv arithmetic is the
// glass pass's composite, so the water around a lens matches byte for byte whichever of the two put it there
const COPY_FS = `#version 300 es
precision highp float;
uniform sampler2D scene;
uniform vec2 size;
out vec4 color;
void main() {
  vec2 uv = vec2(gl_FragCoord.x / size.x, 1.0 - gl_FragCoord.y / size.y);
  color = vec4(texture(scene, vec2(uv.x, 1.0 - uv.y)).rgb, 1.0);
}
`;
const SAMPLERS = ['vol', 'rip', 'blue', 'curtainTex', 'history', 'causticMap', 'causticFresh', 'causticPrev', 'causticFrom'];
const own = (d, out) => {
  if (d !== out) out.set(d);
  return out;
};

/* A WebGL2 renderer on canvas; a lost one is never revived, so a restore means building anew */
export function createWebGL2 (canvas, volume, { onLost, onRestored } = {}) {
  // Alpha, so the glass pass can hand its lens layers to 2D canvases through drawImage(); every water path writes alpha 1
  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 unavailable');

  const shaders = [];
  const textures = [];
  const programs = [];
  let vao = null, gridVao = null, gridIndex = null;
  let volTex = null, ripTex = null, blueTex = null;
  // Two curtain targets take turns: each frame draws into one while blending in the other's last frame
  const curtainTex = [];
  const curtainFbos = [];
  // The seabed's two mipmapped history maps, its fresh map, and a fade's second fresh map
  const causticTex = [];
  const causticFbos = [];
  // Without a float target the history would stick in 8-bit steps, so each frame then stands alone;
  // EXT_color_buffer_half_float covers RGBA16F but not R16F, which needs EXT_color_buffer_float
  const fullFloat = !!gl.getExtension('EXT_color_buffer_float');
  const floatTarget = fullFloat || !!gl.getExtension('EXT_color_buffer_half_float');
  const [curtainFormat, curtainType] = floatTarget ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
  const [causticFormat, causticType] = fullFloat ? [gl.R16F, gl.HALF_FLOAT] : [gl.R8, gl.UNSIGNED_BYTE];
  const loc = {};
  let main, curtain, caustic, acc, copy;

  const make = (target) => {
    const t = gl.createTexture();
    textures.push(t);
    gl.bindTexture(target, t);
    return t;
  };
  const params = (target, wrap, filter) => {
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, ...(target === gl.TEXTURE_3D ? [gl.TEXTURE_WRAP_R] : [])]) gl.texParameteri(target, p, wrap);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  };
  const complete = (fbo) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok;
  };
  const target2d = (format, type, mipmapped) => {
    const t = make(gl.TEXTURE_2D);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, 1, 1, 0, format === curtainFormat ? gl.RGBA : gl.RED, type, null);
    params(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, gl.LINEAR);
    if (mipmapped) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [t, fbo];
  };
  const release = () => {
    for (const s of shaders) gl.deleteShader(s);
    for (const p of programs) gl.deleteProgram(p);
    gl.deleteVertexArray(vao);
    gl.deleteVertexArray(gridVao);
    gl.deleteBuffer(gridIndex);
    for (const f of [...curtainFbos, ...causticFbos]) gl.deleteFramebuffer(f);
    for (const t of textures) gl.deleteTexture(t);
  };

  try {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      shaders.push(s);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, GLSL_VS);
    const link = (fs, vertex = vs) => {
      const p = gl.createProgram();
      programs.push(p);
      gl.attachShader(p, vertex);
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      return p;
    };
    // Every link is issued before any status is read, since a status read waits for the driver and a driver may link them side by side
    main = link(GLSL_FS);
    curtain = link(GLSL_CURTAIN_FS);
    caustic = link(GLSL_CAUSTIC_FS, compile(gl.VERTEX_SHADER, GLSL_CAUSTIC_VS));
    acc = link(GLSL_ACC_FS);
    copy = link(COPY_FS);
    for (const p of programs) {
      if (gl.getProgramParameter(p, gl.LINK_STATUS)) continue;
      const bad = shaders.find((s) => !gl.getShaderParameter(s, gl.COMPILE_STATUS));
      throw new Error(bad ? `GLSL: ${gl.getShaderInfoLog(bad)}` : `link: ${gl.getProgramInfoLog(p)}`);
    }

    const n = VOLUME_SIZE;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    volTex = make(gl.TEXTURE_3D);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, volume);
    params(gl.TEXTURE_3D, gl.REPEAT, gl.LINEAR);
    ripTex = make(gl.TEXTURE_2D);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, RIPPLE_N, RIPPLE_N, 0, gl.RG, gl.HALF_FLOAT, null);
    params(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, gl.LINEAR);
    blueTex = make(gl.TEXTURE_2D);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, BLUE_SIZE, BLUE_SIZE, 0, gl.RED, gl.UNSIGNED_BYTE, BLUE_NOISE);
    params(gl.TEXTURE_2D, gl.REPEAT, gl.NEAREST);
    for (let k = 0; k < 2; k++) {
      const [t, fbo] = target2d(curtainFormat, curtainType, false);
      curtainTex.push(t);
      curtainFbos.push(fbo);
      if (!complete(fbo)) throw new Error('curtain framebuffer incomplete');
    }
    for (let k = 0; k < 4; k++) {
      const [t, fbo] = target2d(causticFormat, causticType, k < 2);
      causticTex.push(t);
      causticFbos.push(fbo);
      if (!complete(fbo)) throw new Error('caustic framebuffer incomplete');
    }
    for (const [p, key] of [[main, 'main'], [curtain, 'curtain'], [caustic, 'caustic'], [acc, 'acc']]) {
      loc[key] = { p, U: gl.getUniformLocation(p, 'U'), samplers: SAMPLERS.map((u) => gl.getUniformLocation(p, u)) };
    }
    loc.copy = { p: copy, scene: gl.getUniformLocation(copy, 'scene'), size: gl.getUniformLocation(copy, 'size') };
    vao = gl.createVertexArray();
    // The caustic grid's index buffer is element-array state, so it lives on a second vertex array
    gridVao = gl.createVertexArray();
    gl.bindVertexArray(gridVao);
    gridIndex = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gridIndex);
    gl.bindVertexArray(null);
    // Out-of-memory surfaces only through getError
    const error = gl.getError();
    if (error !== gl.NO_ERROR || !vao) throw new Error(`setup GL error 0x${error.toString(16)}`);
  } catch (err) {
    release();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    throw err;
  }
  // deleteShader only flags an attached shader, so detach first
  for (const p of programs) for (const s of gl.getAttachedShaders(p)) gl.detachShader(p, s);
  for (const s of shaders) gl.deleteShader(s);
  shaders.length = 0;

  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending = [];
  const spare = [];
  let ripVersion = -1;
  let size = [1, 1];
  let refused = '';
  let mapSize = 1;
  let refusedMap = 0;
  let gridSize = 0;
  let turn = 0;
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), viewport[0], viewport[1]);
  const mapLimit = 2 ** Math.floor(Math.log2(maxSize));
  let scene = null;
  let refusedScene = '';
  // The size sceneTarget() was last asked for; the drawing buffer's until then
  let sceneSize = null;
  const caps = [gl.BLEND, gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE];
  const freeUnits = [3, 5, 6, 7, 8];
  const causticUnits = [6, 7, 8];
  const block = new Float32Array(UNIFORM_VEC4S * 4);
  const fadeBlocks = { from: new Float32Array(UNIFORM_VEC4S * 4), to: new Float32Array(UNIFORM_VEC4S * 4) };
  const fadePair = { from: null, to: null };
  // An 8-bit map holds an eighth of the value and can't keep a slow blend's small steps
  const eightBit = (d, out) => {
    if (fullFloat || (d[ENCODE_AT] === 0.125 && d[BLEND_AT + 1] === 1)) return d;
    d = own(d, out);
    d[ENCODE_AT] = 0.125;
    d[BLEND_AT + 1] = 1;
    return d;
  };

  // Each history starts at zeros, not uninitialized texels; a history map without its mips is incomplete and samples black
  function clearTargets () {
    gl.clearColor(0, 0, 0, 1);
    for (const f of [...curtainFbos, ...causticFbos]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const t of causticTex.slice(0, 2)) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  clearTargets();

  // Reallocates every texture in texs at size; false, with GL errors drained, when the driver refuses it
  function allocate (texs, fbos, [w, h], format, type, layout) {
    gl.getError();
    for (const t of texs) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, layout, type, null);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    return gl.getError() === gl.NO_ERROR && fbos.every(complete);
  }

  const draw = (l, data, count = 3, indexed = false) => {
    gl.useProgram(l.p);
    gl.uniform4fv(l.U, data);
    for (let unit = 0; unit < l.samplers.length; unit++) gl.uniform1i(l.samplers[unit], unit);
    if (indexed) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, count);
  };
  const bindUnit = (unit, tex, target = gl.TEXTURE_2D) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, tex);
  };
  const causticMap = (fbo, d, grid) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clear(gl.COLOR_BUFFER_BIT);
    draw(loc.caustic, d, 6 * grid * grid, true);
  };
  const freeScene = () => {
    if (!scene) return;
    gl.deleteFramebuffer(scene.framebuffer);
    gl.deleteTexture(scene.texture);
    scene = null;
  };

  // Canceling the loss event is what lets the browser restore the context later
  const lostEvent = (e) => {
    e.preventDefault();
    if (self.dead) return;
    self.lost = 'WebGL2 context lost';
    onLost?.(self.lost);
  };
  const restoredEvent = () => {
    if (!self.dead) onRestored?.();
  };
  canvas.addEventListener('webglcontextlost', lostEvent);
  canvas.addEventListener('webglcontextrestored', restoredEvent);

  const self = {
    kind: 'webgl2',
    canvas,
    gl,
    maxSize,
    lost: '',
    dead: false,
    gpuMs: null,
    gpuNote: timer ? 'EXT_disjoint_timer_query_webgl2' : 'no EXT_disjoint_timer_query_webgl2 in this browser',
    poll () {
      if (!timer || self.lost) return;
      // A disjoint flag covers every query in flight, and reading it clears it
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        for (const q of pending.splice(0)) gl.deleteQuery(q);
        return;
      }
      while (pending.length) {
        const q = pending[0];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
        pending.shift();
        self.gpuMs = ema(self.gpuMs, gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        spare.push(q);
      }
    },
    /* An RGBA8 texture and framebuffer at w × h, or the size last asked for, row 0 at the bottom; null when the driver refuses that size */
    sceneTarget (w = sceneSize?.[0] ?? gl.drawingBufferWidth, h = sceneSize?.[1] ?? gl.drawingBufferHeight) {
      sceneSize = [w, h];
      if (self.lost) return null;
      if (scene?.width === w && scene?.height === h) return scene;
      if (refusedScene === `${w}x${h}`) return null;
      freeScene();
      gl.getError();
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      params(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) {
        gl.deleteFramebuffer(framebuffer);
        gl.deleteTexture(texture);
        refusedScene = `${w}x${h}`;
        return null;
      }
      refusedScene = '';
      scene = { texture, framebuffer, width: w, height: h };
      return scene;
    },
    /* Draws the scene target onto the whole canvas, filtered; false when there is none */
    showScene () {
      if (self.lost || !scene) return false;
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      for (const cap of caps) gl.disable(cap);
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(loc.copy.p);
      gl.uniform1i(loc.copy.scene, 0);
      gl.uniform2f(loc.copy.size, w, h);
      bindUnit(0, scene.texture);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      bindUnit(0, null);
      return true;
    },
    /* ripples: a createRipples() field or null; pair: mid-fade, each theme's block; target: a framebuffer, or null for the canvas */
    render (data, ripples = null, pair = null, target = null) {
      self.poll();
      // Another pass may share this context between frames, so the state these draws assume is set here
      for (const cap of caps) gl.disable(cap);
      gl.colorMask(true, true, true, true);
      if (ripples && ripples.version !== ripVersion) {
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
        bindUnit(1, ripTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RIPPLE_N, RIPPLE_N, gl.RG, gl.HALF_FLOAT, ripples.grad);
        ripVersion = ripples.version;
      }
      const w = data[CURTAIN_AT], h = data[CURTAIN_AT + 1];
      if (!floatTarget && data[BLEND_AT] !== 1) {
        data = own(data, block);
        data[BLEND_AT] = 1;
      }
      data = eightBit(data, block);
      if (pair) {
        fadePair.from = eightBit(pair.from, fadeBlocks.from);
        fadePair.to = eightBit(pair.to, fadeBlocks.to);
        pair = fadePair;
      }
      const shown = seabedShown(data);
      // The map stays 1 × 1 until the seabed first shows, then keeps its size; a size the driver refuses falls back
      const res = shown && refusedMap !== data[MAP_SIZE_AT] ? Math.min(data[MAP_SIZE_AT], mapLimit) : mapSize;
      if (res !== mapSize) {
        if (allocate(causticTex, causticFbos, [res, res], causticFormat, causticType, gl.RED)) mapSize = res;
        else {
          refusedMap = data[MAP_SIZE_AT];
          allocate(causticTex, causticFbos, [mapSize, mapSize], causticFormat, causticType, gl.RED);
        }
        clearTargets();
      }
      if (shown && data[MAP_SIZE_AT] !== mapSize) {
        data = own(data, block);
        data[MAP_SIZE_AT] = mapSize;
      }
      if ((w !== size[0] || h !== size[1]) && refused !== `${w}x${h}`) {
        if (allocate(curtainTex, curtainFbos, [w, h], curtainFormat, curtainType, gl.RGBA)) size = [w, h];
        else {
          refused = `${w}x${h}`;
          allocate(curtainTex, curtainFbos, size, curtainFormat, curtainType, gl.RGBA);
        }
        clearTargets();
      }
      turn = 1 - turn;
      const q = timer && pending.length < 8 ? spare.pop() ?? gl.createQuery() : null;
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      bindUnit(0, volTex, gl.TEXTURE_3D);
      bindUnit(1, ripTex);
      bindUnit(2, blueTex);
      // The target being drawn into can't stay bound for sampling, or WebGL reports a feedback loop
      for (const unit of freeUnits) bindUnit(unit, null);
      bindUnit(4, curtainTex[1 - turn]);
      gl.bindVertexArray(vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, curtainFbos[turn]);
      gl.viewport(0, 0, size[0], size[1]);
      draw(loc.curtain, data);
      if (shown) {
        const grid = data[GRID_AT];
        gl.viewport(0, 0, mapSize, mapSize);
        gl.clearColor(0, 0, 0, 1);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(gridVao);
        if (grid !== gridSize) {
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, gridIndices(grid), gl.STATIC_DRAW);
          gridSize = grid;
        }
        if (pair) {
          causticMap(causticFbos[3], pair.from, grid);
          causticMap(causticFbos[2], pair.to, grid);
        } else causticMap(causticFbos[2], data, grid);
        gl.bindVertexArray(vao);
        gl.disable(gl.BLEND);
        gl.bindFramebuffer(gl.FRAMEBUFFER, causticFbos[turn]);
        bindUnit(6, causticTex[2]);
        bindUnit(7, causticTex[1 - turn]);
        bindUnit(8, causticTex[pair ? 3 : 2]);
        draw(loc.acc, data);
        for (const unit of causticUnits) bindUnit(unit, null);
        bindUnit(5, causticTex[turn]);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      bindUnit(5, causticTex[turn]);
      bindUnit(3, curtainTex[turn]);
      if (target && target === scene?.framebuffer) gl.viewport(0, 0, scene.width, scene.height);
      else gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      draw(loc.main, data);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push(q);
      }
    },
    destroy () {
      if (self.dead) return;
      self.dead = true;
      canvas.removeEventListener('webglcontextlost', lostEvent);
      canvas.removeEventListener('webglcontextrestored', restoredEvent);
      // Objects from a lost context died with it, and deleting them in a restored one is an error
      if (self.lost) return;
      for (const q of [...pending.splice(0), ...spare.splice(0)]) gl.deleteQuery(q);
      release();
      freeScene();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
  return self;
}
