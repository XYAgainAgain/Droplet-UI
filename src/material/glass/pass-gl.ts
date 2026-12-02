import { LENS_STRIDE, LensPack } from './pack.js';
import type { Outline } from './outline.js';
import { lensesDrawn } from './registry.js';
import type { BackdropFrame } from './registry.js';
import { GLSL_COMPOSITE, GLSL_LENS, GLSL_MEAN, GLSL_VERTEX, LENS_VEC4S } from './shader/glsl.js';

export interface GlassPassInput {
  frame: BackdropFrame;
  /** Drawn this frame: sRGB-encoded, filterable, row 0 at the bottom unless `sceneFlipY`. The composite writes alpha 1, so the scene's alpha does not carry through. */
  scene: WebGLTexture;
  sceneWidth: number;
  sceneHeight: number;
  sceneFlipY?: boolean;
  // False when the scene texture holds what it held at the last draw
  sceneChanged?: boolean;
  // The canvas when null or absent; complete, with a writable color buffer, and checked once per framebuffer object
  target?: WebGLFramebuffer | null;
  targetWidth?: number;
  targetHeight?: number;
}

/* `still` drew nothing, since nothing changed or the target has no area; `lost` drew nothing on a lost context; `failed` drew nothing, since a shader, the storage, or the target failed, and a shader failure throws once and then holds until restore() */
export type GlassPassResult = 'drawn' | 'still' | 'lost' | 'failed';

export interface GlassPass {
  /** Draws the scene with every lens over it into the target. Leaves the target bound at its full viewport, program and vertex array null, unit 0 active, units 0–3 empty, blend, depth, stencil, scissor, cull, alpha-to-coverage, and sample coverage off, all four color channels writable, and the blend function at ONE, ONE_MINUS_SRC_ALPHA; the blend equation, rasterizer discard, and the unpack state are restored. */
  draw (input: GlassPassInput): GlassPassResult;
  /* After the context's webglcontextrestored event; the next draw rebuilds everything */
  restore (): void;
  dispose (): void;
}

interface Program {
  program: WebGLProgram;
  box: WebGLUniformLocation | null;
  lens: WebGLUniformLocation | null;
  work: WebGLUniformLocation | null;
  hasPrev: WebGLUniformLocation | null;
  flip: WebGLUniformLocation | null;
}

interface Target {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
}

interface Built {
  lens: Program;
  averager: Program;
  composite: Program;
  vao: WebGLVertexArrayObject;
  linear: WebGLSampler;
  nearest: WebGLSampler;
  work: [Target | null, Target | null];
  workW: number;
  workH: number;
  table: WebGLTexture;
  // 0 until storage of that size is known good
  tableW: number;
  tableH: number;
  mean: Target;
  meanW: number;
  maxSize: number;
}

const CLEAR = new Float32Array(4);

const SCENE = 0;
const PREV = 1;
const TABLE = 2;
const MEAN = 3;

/** The WebGL2 lens pass for a registered backdrop. Builds lazily on the renderer's context, which it never owns. */
export function createGlassPass (gl: WebGL2RenderingContext): GlassPass {
  const pack = new LensPack();
  let built: Built | null = null;
  let broken = false;
  // The outline and version each table row holds
  let rowOutline: Array<Outline | null> = [];
  let rowVersion = new Float64Array(0);
  let drew = false;
  let lastTarget: WebGLFramebuffer | null = null;
  let lastW = 0;
  let lastH = 0;
  let lastSceneW = 0;
  let lastSceneH = 0;
  let lastScale = 0;
  let lastScene: WebGLTexture | null = null;
  let lastFlip = false;
  // A renderer's framebuffer passes the completeness check once
  let checked: WebGLFramebuffer | null = null;

  // The renderer's unpack state, saved before the first allocation or upload of a draw
  let unpackSaved = false;
  let alignment = 4;
  let flipY = false;
  let premultiply = false;
  let rowLength = 0;
  let skipPixels = 0;
  let skipRows = 0;
  let unpack: WebGLBuffer | null = null;

  const forget = (): void => {
    built = null;
    broken = false;
    rowOutline = [];
    rowVersion = new Float64Array(0);
    drew = false;
    checked = null;
    lastScene = null;
    pack.outlines.fill(null);
  };

  return {
    draw (input) {
      const { frame } = input;

      if (gl.isContextLost()) {
        lensesDrawn(frame, pack.outlines, 0);
        return 'lost';
      }

      if (broken) {
        lensesDrawn(frame, pack.outlines, 0);
        return 'failed';
      }

      const target = input.target ?? null;
      const targetW = input.targetWidth ?? gl.drawingBufferWidth;
      const targetH = input.targetHeight ?? gl.drawingBufferHeight;
      const sceneW = input.sceneWidth;
      const sceneH = input.sceneHeight;

      const flip = input.sceneFlipY === true;

      // A buffer that lost its area comes back cleared, so the last draw is gone
      if (!(targetW > 0 && targetH > 0 && sceneW > 0 && sceneH > 0)) {
        drew = false;
        lensesDrawn(frame, pack.outlines, 0);
        return 'still';
      }

      if (drew && !frame.dirty && input.sceneChanged === false && target === lastTarget && targetW === lastW && targetH === lastH
        && input.scene === lastScene && flip === lastFlip && sceneW === lastSceneW && sceneH === lastSceneH && frame.lensScale === lastScale) {
        return 'still';
      }

      drew = false;

      const equationRgb = gl.getParameter(gl.BLEND_EQUATION_RGB) as number;
      const equationAlpha = gl.getParameter(gl.BLEND_EQUATION_ALPHA) as number;
      const discard = gl.isEnabled(gl.RASTERIZER_DISCARD);

      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.RASTERIZER_DISCARD);
      // Setup binds land on a unit the draws rebind
      gl.activeTexture(gl.TEXTURE0 + MEAN);

      try {
        let b: Built;

        try {
          b = built ??= build(gl);
        } catch (error) {
          broken = true;
          throw error;
        }

        if (!render(b, input, target, targetW, targetH)) {
          lensesDrawn(frame, pack.outlines, 0);
          return 'failed';
        }
      } catch (error) {
        lensesDrawn(frame, pack.outlines, 0);
        throw error;
      } finally {
        leave(target, targetW, targetH);
        gl.blendEquationSeparate(equationRgb, equationAlpha);
        if (discard) gl.enable(gl.RASTERIZER_DISCARD);
        restoreUnpack();
      }

      drew = true;
      lastTarget = target;
      lastW = targetW;
      lastH = targetH;
      lastSceneW = sceneW;
      lastSceneH = sceneH;
      lastScale = frame.lensScale;
      lastScene = input.scene;
      lastFlip = flip;
      lensesDrawn(frame, pack.outlines, pack.count);

      return 'drawn';
    },

    restore: forget,

    dispose () {
      if (built && !gl.isContextLost()) {
        const b = built;

        for (const p of [b.lens, b.averager, b.composite]) gl.deleteProgram(p.program);
        for (const t of [...b.work, b.mean]) {
          if (!t) continue;
          gl.deleteFramebuffer(t.fbo);
          gl.deleteTexture(t.texture);
        }

        gl.deleteTexture(b.table);
        gl.deleteVertexArray(b.vao);
        gl.deleteSampler(b.linear);
        gl.deleteSampler(b.nearest);
      }

      forget();
    },
  };

  function render (b: Built, input: GlassPassInput, target: WebGLFramebuffer | null, targetW: number, targetH: number): boolean {
    const { frame, scene } = input;

    if (target && target !== checked) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      checked = target;
    }

    pack.pack(frame, b.maxSize);

    const workW = Math.min(b.maxSize, Math.max(1, Math.round(input.sceneWidth * frame.lensScale)));
    const workH = Math.min(b.maxSize, Math.max(1, Math.round(input.sceneHeight * frame.lensScale)));

    if (!sizeMean(b, pack.count) || !sizeWork(b, workW, workH) || !uploadTables(b)) {
      return false;
    }

    settle();
    gl.bindVertexArray(b.vao);
    bindUnit(gl, SCENE, scene, b.linear);
    bindUnit(gl, PREV, null, b.linear);
    bindUnit(gl, TABLE, b.table, b.nearest);
    bindUnit(gl, MEAN, null, b.nearest);

    const flip = input.sceneFlipY === true;
    let prev: Target | null = null;

    for (let start = 0; start < pack.count;) {
      let end = start + 1;

      while (end < pack.count && pack.depths[end] === pack.depths[start]) end++;

      const dst: Target = (b.work[0] === prev ? b.work[1] : b.work[0])!;

      if (prev) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prev.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst.fbo);
        gl.blitFramebuffer(0, 0, b.workW, b.workH, 0, 0, b.workW, b.workH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.clearBufferfv(gl.COLOR, 0, CLEAR);
      }

      bindUnit(gl, PREV, prev?.texture ?? null, b.linear);
      meanPass(b, start, end, prev !== null, flip);

      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, b.workW, b.workH);
      bindUnit(gl, MEAN, b.mean.texture, b.nearest);
      use(b.lens, prev !== null, flip, b.workW, b.workH);
      gl.enable(gl.BLEND);

      for (let i = start; i < end; i++) drawLens(b.lens, i);

      gl.disable(gl.BLEND);
      bindUnit(gl, MEAN, null, b.nearest);
      prev = dst;
      start = end;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, targetW, targetH);
    bindUnit(gl, PREV, prev?.texture ?? null, b.linear);
    use(b.composite, prev !== null, flip, targetW, targetH);
    gl.uniform4f(b.composite.box, 0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    return true;
  }

  function settle (): void {
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.SAMPLE_COVERAGE);
    gl.colorMask(true, true, true, true);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  // The state the GlassPass doc line promises, after a draw or a failed setup
  function leave (target: WebGLFramebuffer | null, w: number, h: number): void {
    settle();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, w, h);

    for (let unit = MEAN; unit >= SCENE; unit--) bindUnit(gl, unit, null, null);

    gl.bindVertexArray(null);
    gl.useProgram(null);
  }

  function use (p: Program, hasPrev: boolean, flip: boolean, w: number, h: number): void {
    gl.useProgram(p.program);
    gl.uniform1i(p.hasPrev, hasPrev ? 1 : 0);
    gl.uniform1i(p.flip, flip ? 1 : 0);
    gl.uniform2f(p.work, w, h);
  }

  // `whole` covers the viewport, which the mean pass's one-texel viewport needs
  function drawLens (p: Program, i: number, whole = false): void {
    const at = i * LENS_STRIDE;

    gl.uniform4fv(p.lens, pack.data, at, LENS_VEC4S * 4);
    if (whole) gl.uniform4f(p.box, 0, 0, 1, 1);
    else gl.uniform4fv(p.box, pack.data, at + LENS_VEC4S * 4, 4);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // One texel per flattening lens, read from the same input its lens samples
  function meanPass (b: Built, start: number, end: number, hasPrev: boolean, flip: boolean): void {
    let any = false;

    for (let i = start; i < end; i++) any ||= pack.data[i * LENS_STRIDE + 25]! > 0;

    if (!any) {
      return;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, b.mean.fbo);
    use(b.averager, hasPrev, flip, 1, 1);

    for (let i = start; i < end; i++) {
      gl.viewport(i, 0, 1, 1);
      drawLens(b.averager, i, true);
    }
  }

  function saveUnpack (): void {
    if (unpackSaved) {
      return;
    }

    unpackSaved = true;
    alignment = gl.getParameter(gl.UNPACK_ALIGNMENT) as number;
    flipY = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) as boolean;
    premultiply = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) as boolean;
    rowLength = gl.getParameter(gl.UNPACK_ROW_LENGTH) as number;
    skipPixels = gl.getParameter(gl.UNPACK_SKIP_PIXELS) as number;
    skipRows = gl.getParameter(gl.UNPACK_SKIP_ROWS) as number;
    unpack = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING) as WebGLBuffer | null;
    // A bound unpack buffer turns a null or typed-array upload into an error
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }

  function restoreUnpack (): void {
    if (!unpackSaved) {
      return;
    }

    unpackSaved = false;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, rowLength);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, skipPixels);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, skipRows);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, unpack);
    unpack = null;
  }

  function sizeMean (b: Built, n: number): boolean {
    if (n <= b.meanW) {
      return true;
    }

    let w = Math.max(b.meanW, 4);

    while (w < n) w *= 2;

    w = Math.min(w, b.maxSize);
    saveUnpack();
    gl.bindTexture(gl.TEXTURE_2D, b.mean.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.mean.fbo);
    b.meanW = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? w : 0;

    return b.meanW > 0;
  }

  /* Exact size, since a lens maps gl_FragCoord through it; reallocated only when the canvas or lens scale changes */
  function sizeWork (b: Built, w: number, h: number): boolean {
    if (w === b.workW && h === b.workH && b.work[0]) {
      return true;
    }

    for (const t of b.work) {
      if (!t) continue;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.texture);
    }

    saveUnpack();
    b.work = [renderTarget(gl, w, h), renderTarget(gl, w, h)];

    const complete = b.work.every((t) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t!.fbo);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    });

    if (!complete) {
      for (const t of b.work) {
        gl.deleteFramebuffer(t!.fbo);
        gl.deleteTexture(t!.texture);
      }

      b.work = [null, null];
    }

    b.workW = complete ? w : 0;
    b.workH = complete ? h : 0;

    return complete;
  }

  function uploadTables (b: Built): boolean {
    const width = pack.tableWidth();
    let fresh = false;

    if (width > b.tableW || pack.count > b.tableH) {
      let w = Math.max(b.tableW, 64);
      let h = Math.max(b.tableH, 4);

      while (w < width) w *= 2;
      while (h < pack.count) h *= 2;

      saveUnpack();
      gl.bindTexture(gl.TEXTURE_2D, b.table);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, Math.min(w, b.maxSize), Math.min(h, b.maxSize), 0, gl.RG, gl.FLOAT, null);
      gl.bindTexture(gl.TEXTURE_2D, null);

      b.tableW = Math.min(w, b.maxSize);
      b.tableH = Math.min(h, b.maxSize);
      fresh = true;
    }

    if (rowVersion.length < b.tableH) {
      const versions = new Float64Array(b.tableH);

      versions.set(rowVersion);
      rowVersion = versions;
    }

    for (let i = 0; i < pack.count; i++) {
      const outline = pack.outlines[i]!;

      if (!fresh && rowOutline[i] === outline && rowVersion[i] === outline.version) continue;

      if (outline.count > 0) {
        saveUnpack();
        gl.bindTexture(gl.TEXTURE_2D, b.table);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i, outline.count, 1, gl.RG, gl.FLOAT, outline.table, 0);
      }

      rowOutline[i] = outline;
      rowVersion[i] = outline.version;
    }

    for (let i = pack.count; i < rowOutline.length; i++) rowOutline[i] = null;

    gl.bindTexture(gl.TEXTURE_2D, null);

    return true;
  }
}

function bindUnit (gl: WebGL2RenderingContext, unit: number, texture: WebGLTexture | null, sampler: WebGLSampler | null): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.bindSampler(unit, sampler);
}

function build (gl: WebGL2RenderingContext): Built {
  const made: Array<() => void> = [];
  let vertex: WebGLShader | null = null;

  try {
    vertex = compile(gl, gl.VERTEX_SHADER, GLSL_VERTEX);

    const linear = sampler(gl, gl.LINEAR);

    made.push(() => gl.deleteSampler(linear));

    const nearest = sampler(gl, gl.NEAREST);

    made.push(() => gl.deleteSampler(nearest));

    const table = gl.createTexture()!;

    made.push(() => gl.deleteTexture(table));

    const programs: Program[] = [];

    for (const source of [GLSL_LENS, GLSL_MEAN, GLSL_COMPOSITE]) {
      const p = link(gl, vertex, source);

      programs.push(p);
      made.push(() => gl.deleteProgram(p.program));
    }

    const vao = gl.createVertexArray()!;

    made.push(() => gl.deleteVertexArray(vao));

    const mean = { texture: gl.createTexture()!, fbo: gl.createFramebuffer()! };

    made.push(() => {
      gl.deleteTexture(mean.texture);
      gl.deleteFramebuffer(mean.fbo);
    });

    gl.bindTexture(gl.TEXTURE_2D, mean.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mean.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mean.texture, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    return {
      lens: programs[0]!, averager: programs[1]!, composite: programs[2]!,
      vao, linear, nearest, table, mean,
      work: [null, null], workW: 0, workH: 0, tableW: 0, tableH: 0, meanW: 0,
      maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    };
  } catch (error) {
    for (const free of made) free();
    throw error;
  } finally {
    if (vertex) gl.deleteShader(vertex);
  }
}
function renderTarget (gl: WebGL2RenderingContext, w: number, h: number): Target {
  const texture = gl.createTexture()!;
  const fbo = gl.createFramebuffer()!;

  gl.bindTexture(gl.TEXTURE_2D, texture);
  // RGBA8 is color-renderable on every WebGL2 context, with no extension
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return { texture, fbo };
}

function sampler (gl: WebGL2RenderingContext, filter: number): WebGLSampler {
  const s = gl.createSampler()!;

  gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, filter);
  gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, filter);
  gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  return s;
}

function compile (gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader);

    gl.deleteShader(shader);
    throw new Error(`glass lens shader: ${log}`);
  }

  return shader;
}

function link (gl: WebGL2RenderingContext, vertex: WebGLShader, fragment: string): Program {
  const shader = compile(gl, gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram()!;

  gl.attachShader(program, vertex);
  gl.attachShader(program, shader);
  gl.linkProgram(program);
  gl.deleteShader(shader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = gl.getProgramInfoLog(program);

    gl.deleteProgram(program);
    throw new Error(`glass lens program: ${log}`);
  }

  gl.useProgram(program);

  for (const [name, unit] of [['uScene', SCENE], ['uPrev', PREV], ['uTable', TABLE], ['uMean', MEAN]] as const) {
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  }

  gl.useProgram(null);

  return {
    program,
    box:     gl.getUniformLocation(program, 'uBox'),
    lens:    gl.getUniformLocation(program, 'uLens'),
    work:    gl.getUniformLocation(program, 'uWork'),
    hasPrev: gl.getUniformLocation(program, 'uHasPrev'),
    flip:    gl.getUniformLocation(program, 'uSceneFlip'),
  };
}
