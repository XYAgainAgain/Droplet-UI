import { LENS_STRIDE, LensPack } from './pack.js';
import type { Outline } from './outline.js';
import type { GlassPassResult } from './pass-gl.js';
import { lensesDrawn } from './registry.js';
import type { BackdropFrame } from './registry.js';
import { WGSL_COMPOSITE, WGSL_LENS, WGSL_MEAN } from './shader/wgsl.js';

export interface GlassPassGPUOptions {
  /** The target's format, so the composite builds before the first draw. A draw with another format builds another. */
  format?: GPUTextureFormat;
  /** Called when a check that can refuse a draw clears: pass `handle.request`, so a renderer at rest draws again. */
  request?: () => void;
}

export interface GlassPassGPUInput {
  frame: BackdropFrame;
  /** Drawn this frame: one layer, sRGB-encoded in a filterable format without `-srgb`, with `TEXTURE_BINDING`, row 0 at the top. The composite writes alpha 1. */
  scene: GPUTexture;
  /** False when the scene texture holds what it held at the last draw. */
  sceneChanged?: boolean;
  /** Single-sample, 2D, one layer, with `RENDER_ATTACHMENT`, in a format without `-srgb`, since the pass writes encoded color. A canvas's `getCurrentTexture()` works. */
  target: GPUTexture;
}

export interface GlassPassGPU {
  /** Draws the scene with every lens over it into the target in one submit. `failed` also answers a draw made while the pipelines or new storage are being checked, and `options.request` fires when that clears. A shader failure throws once, then holds. Both textures must be live and from the pass's device: the pass cannot see a draw that the device refuses. */
  draw (input: GlassPassGPUInput): GlassPassResult;
  dispose (): void;
}

interface Storage {
  texture: GPUTexture;
  view: GPUTextureView;
  w: number;
  h: number;
}

interface Pipelines {
  lens: GPURenderPipeline;
  mean: GPURenderPipeline;
}

const LENS_BYTES = LENS_STRIDE * 4;
const PASS_BYTES = 16;
// Mean, lens, and composite, each without and with a previous depth
const PASS_SLOTS = 6;
// The WebGPU spec's flag values: this TypeScript's DOM lib has no GPUTextureUsage, GPUBufferUsage, or GPUShaderStage
export const TEXTURE = Object.freeze({ COPY_SRC: 0x01, COPY_DST: 0x02, TEXTURE_BINDING: 0x04, RENDER_ATTACHMENT: 0x10 });
export const BUFFER = Object.freeze({ MAP_READ: 0x01, COPY_DST: 0x08, UNIFORM: 0x40 });
const STAGE = Object.freeze({ VERTEX: 0x1, FRAGMENT: 0x2 });
// ms of empty submits after a draw: in Firefox 155 a draw after idle frames finished up to 90 ms late and stalled the frame
const WARM_MS = 250;
const SAMPLED: ReadonlySet<string> = new Set(['rgba8unorm', 'bgra8unorm', 'rgba16float', 'rgb10a2unorm', 'rg11b10ufloat']);

/** The WebGPU lens pass for a registered backdrop. The renderer owns the device; after a loss, it makes a new pass on the new device. */
export function createGlassPassGPU (device: GPUDevice, options: GlassPassGPUOptions = {}): GlassPassGPU {
  const pack = new LensPack();
  const align = device.limits.minUniformBufferOffsetAlignment;
  const lensSlot = Math.ceil(LENS_BYTES / align) * align;
  const passSlot = Math.ceil(PASS_BYTES / align) * align;
  const maxSize = device.limits.maxTextureDimension2D;
  const usage = TEXTURE;
  const stage = STAGE;

  let lost = false;
  let disposed = false;
  let pipelines: Pipelines | null = null;
  // Thrown by the next draw; every draw after it returns 'failed'
  let failure: Error | null = null;
  let thrown = false;
  let growing = false;
  const composites = new Map<GPUTextureFormat, GPURenderPipeline | 'pending' | 'failed'>();

  const inputLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: stage.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: PASS_BYTES } },
      { binding: 1, visibility: stage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: stage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 3, visibility: stage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  });
  const lensLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: stage.VERTEX | stage.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: LENS_BYTES } }],
  });
  const tablesLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: stage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: stage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    ],
  });
  const compositeLayout = device.createPipelineLayout({ bindGroupLayouts: [inputLayout] });
  const compositeModule = device.createShaderModule({ code: WGSL_COMPOSITE });

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const blank = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: usage.TEXTURE_BINDING });
  const blankView = blank.createView();
  const passBuffer = device.createBuffer({ size: passSlot * PASS_SLOTS, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
  const passData = new Float32Array((passSlot * PASS_SLOTS) / 4);
  const passWords = new Uint32Array(passData.buffer);

  let lensBuffer: GPUBuffer | null = null;
  let lensCap = 0;
  let lensData = new Float32Array(0);
  let table: Storage | null = null;
  let mean: Storage | null = null;
  let lensGroup: GPUBindGroup | null = null;
  let tableGroup: GPUBindGroup | null = null;
  let work: [Storage, Storage] | null = null;
  // The size of the work pair being checked, so a resize allocates once
  let workWant = '';
  // workGen rises with each size asked for; workUsed is the count the pair in use was asked at
  let workGen = 0;
  let workUsed = 0;
  let workFails = 0;

  // Indexed by the previous work texture plus one; 0 binds the blank
  let inputs: GPUBindGroup[] | null = null;
  let inputScene: GPUTexture | null = null;

  let rowOutline: Array<Outline | null> = [];
  let rowVersion = new Float64Array(0);

  let drew = false;
  let lastTarget: GPUTexture | null = null;
  let lastScene: GPUTexture | null = null;
  let lastW = 0;
  let lastH = 0;
  let lastSceneW = 0;
  let lastSceneH = 0;
  let lastScale = 0;

  device.lost.then(() => { lost = true; }, () => { lost = true; });

  const live = (): boolean => !disposed && !lost;

  let warmUntil = 0;
  let warmFrame = 0;
  const doc = typeof document === 'undefined' ? null : document;

  // A hidden page runs no frames; the next draw starts a fresh window
  const coolDown = (): void => {
    if (warmFrame) globalThis.cancelAnimationFrame?.(warmFrame);
    warmFrame = 0;
    doc?.removeEventListener('visibilitychange', onHide);
  };
  const onHide = (): void => {
    if (doc?.visibilityState === 'hidden') coolDown();
  };

  const keepWarm = (): void => {
    const raf = globalThis.requestAnimationFrame;

    warmUntil = performance.now() + WARM_MS;
    if (warmFrame || typeof raf !== 'function' || doc?.visibilityState === 'hidden') return;

    const tick = (now: number): void => {
      warmFrame = 0;

      if (!live() || now > warmUntil) {
        coolDown();
        return;
      }

      device.queue.submit([]);
      warmFrame = raf(tick);
    };

    doc?.addEventListener('visibilitychange', onHide);
    warmFrame = raf(tick);
  };

  // Pushed and popped in one synchronous block, so a scope the renderer holds open sees none of these errors
  const checked = (make: () => void, done: (ok: boolean) => void): void => {
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');

    let made = false;

    try {
      make();
      made = true;
    } catch {
      // A descriptor the browser refuses outright, which counts as a failed check
    }

    const validation = device.popErrorScope();
    const memory = device.popErrorScope();

    Promise.all([validation, memory]).then(([a, b]) => made && !a && !b, () => {
      lost = true;
      return false;
    }).then((ok) => {
      done(ok && live());
      if (ok && live()) options.request?.();
    });
  };

  const building = build();

  grow(16, 1024, 16);
  if (options.format) composite(options.format);

  return {
    draw (input) {
      const { frame, scene, target } = input;

      if (lost && !disposed) {
        lensesDrawn(frame, pack.outlines, 0);
        return 'lost';
      }

      if (failure || disposed) {
        lensesDrawn(frame, pack.outlines, 0);

        if (failure && !thrown && !disposed) {
          thrown = true;
          throw failure;
        }

        return 'failed';
      }

      const targetW = target.width;
      const targetH = target.height;
      const sceneW = scene.width;
      const sceneH = scene.height;

      if (!(targetW > 0 && targetH > 0 && sceneW > 0 && sceneH > 0)) {
        drew = false;
        lensesDrawn(frame, pack.outlines, 0);
        return 'still';
      }

      if (drew && !frame.dirty && input.sceneChanged === false && target === lastTarget && targetW === lastW && targetH === lastH
        && scene === lastScene && sceneW === lastSceneW && sceneH === lastSceneH && frame.lensScale === lastScale) {
        return 'still';
      }

      drew = false;

      try {
        if (!render(input)) {
          lensesDrawn(frame, pack.outlines, 0);
          return 'failed';
        }
      } catch (error) {
        lensesDrawn(frame, pack.outlines, 0);
        throw error;
      }

      drew = true;
      lastTarget = target;
      lastScene = scene;
      lastW = targetW;
      lastH = targetH;
      lastSceneW = sceneW;
      lastSceneH = sceneH;
      lastScale = frame.lensScale;
      lensesDrawn(frame, pack.outlines, pack.count);
      keepWarm();

      return 'drawn';
    },

    dispose () {
      disposed = true;
      coolDown();
      for (const s of [table, mean, ...(work ?? [])]) s?.texture.destroy();
      lensBuffer?.destroy();
      passBuffer.destroy();
      blank.destroy();
      pipelines = null;
      composites.clear();
      lensGroup = null;
      tableGroup = null;
      pack.outlines.fill(null);
      rowOutline = [];
      inputs = null;
      inputScene = null;
      lastTarget = null;
      lastScene = null;
    },
  };

  function render (input: GlassPassGPUInput): boolean {
    const { frame, scene, target } = input;
    if (!fits(scene, target)) {
      return false;
    }

    const final = composites.get(target.format) ?? composite(target.format);

    if (!pipelines || typeof final !== 'object' || !lensGroup || !tableGroup) {
      return false;
    }

    pack.pack(frame, maxSize);

    if (pack.count > 0) {
      sizeWork(Math.min(maxSize, Math.max(1, Math.round(scene.width * frame.lensScale))), Math.min(maxSize, Math.max(1, Math.round(scene.height * frame.lensScale))));
      if (!work || !capacity()) return false;
    }

    const groups = bindInputs(scene);
    const pair = work;

    uploadTables();
    writeLenses();
    writePass(0, 1, 1);
    writePass(1, pair?.[0].w ?? 1, pair?.[0].h ?? 1);
    writePass(2, target.width, target.height);
    device.queue.writeBuffer(passBuffer, 0, passData);

    const encoder = device.createCommandEncoder();
    const slot = (kind: number, hasPrev: boolean): number => (kind * 2 + (hasPrev ? 1 : 0)) * passSlot;
    let prev = -1;

    for (let start = 0; start < pack.count;) {
      let end = start + 1;

      while (end < pack.count && pack.depths[end] === pack.depths[start]) end++;

      const dst = pair![prev === 0 ? 1 : 0];
      const hasPrev = prev >= 0;
      const group = groups[prev + 1]!;

      if (hasPrev) encoder.copyTextureToTexture({ texture: pair![prev]!.texture }, { texture: dst.texture }, [dst.w, dst.h]);

      if (anyFlatten(start, end)) {
        const averager = encoder.beginRenderPass({ colorAttachments: [{ view: mean!.view, loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] });

        averager.setPipeline(pipelines.mean);
        averager.setBindGroup(0, group, [slot(0, hasPrev)]);

        for (let i = start; i < end; i++) {
          averager.setViewport(i, 0, 1, 1, 0, 1);
          averager.setBindGroup(1, lensGroup, [i * lensSlot]);
          averager.draw(4);
        }

        averager.end();
      }

      const lenses = encoder.beginRenderPass({ colorAttachments: [{ view: dst.view, loadOp: hasPrev ? 'load' : 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] });

      lenses.setPipeline(pipelines.lens);
      lenses.setBindGroup(0, group, [slot(1, hasPrev)]);
      lenses.setBindGroup(2, tableGroup);

      for (let i = start; i < end; i++) {
        lenses.setBindGroup(1, lensGroup, [i * lensSlot]);
        lenses.draw(4);
      }

      lenses.end();
      prev = dst === pair![0] ? 0 : 1;
      start = end;
    }

    const out = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView({ mipLevelCount: 1 }), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store' }] });

    out.setPipeline(final);
    out.setBindGroup(0, groups[prev + 1]!, [slot(2, prev >= 0)]);
    out.draw(4);
    out.end();
    device.queue.submit([encoder.finish()]);

    return true;
  }

  function writePass (kind: number, w: number, h: number): void {
    for (let hasPrev = 0; hasPrev < 2; hasPrev++) {
      const at = ((kind * 2 + hasPrev) * passSlot) / 4;

      passData[at] = w;
      passData[at + 1] = h;
      passWords[at + 2] = hasPrev;
    }
  }

  function anyFlatten (start: number, end: number): boolean {
    for (let i = start; i < end; i++) if (pack.data[i * LENS_STRIDE + 25]! > 0) return true;
    return false;
  }

  // A bind group or attachment that breaks these fails only in an error the draw cannot see
  function fits (scene: GPUTexture, target: GPUTexture): boolean {
    return scene !== target
      && scene.dimension === '2d' && scene.depthOrArrayLayers === 1 && scene.sampleCount === 1 && (scene.usage & usage.TEXTURE_BINDING) !== 0 && SAMPLED.has(scene.format)
      && target.dimension === '2d' && target.depthOrArrayLayers === 1 && target.sampleCount === 1 && (target.usage & usage.RENDER_ATTACHMENT) !== 0 && !target.format.endsWith('-srgb');
  }

  /* False while a larger store is being checked */
  function capacity (): boolean {
    const width = pack.tableWidth();

    if (pack.count <= lensCap && width <= table!.w && pack.count <= table!.h && pack.count <= mean!.w) {
      return true;
    }

    if (!growing) {
      const double = (have: number, need: number): number => {
        let n = Math.max(have, 1);

        while (n < need) n *= 2;
        return Math.min(n, maxSize);
      };

      grow(double(lensCap, pack.count), double(table!.w, width), double(table!.h, pack.count));
    }

    return false;
  }

  function grow (lenses: number, tableW: number, rows: number): void {
    let buffer: GPUBuffer | undefined;
    let next: Storage | undefined;
    let nextMean: Storage | undefined;

    growing = true;
    checked(() => {
      buffer = device.createBuffer({ size: lensSlot * lenses, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
      next = store(tableW, rows, 'rg32float', usage.TEXTURE_BINDING | usage.COPY_DST);
      nextMean = store(lenses, 1, 'rgba8unorm', usage.TEXTURE_BINDING | usage.RENDER_ATTACHMENT);
    }, (ok) => {
      growing = false;

      if (!ok || !buffer || !next || !nextMean) {
        buffer?.destroy();
        next?.texture.destroy();
        nextMean?.texture.destroy();
        return;
      }

      lensBuffer?.destroy();
      table?.texture.destroy();
      mean?.texture.destroy();
      lensBuffer = buffer;
      table = next;
      mean = nextMean;
      lensCap = lenses;
      lensData = new Float32Array((lensSlot * lenses) / 4);
      rowOutline = [];
      rowVersion = new Float64Array(rows);
      lensGroup = device.createBindGroup({ layout: lensLayout, entries: [{ binding: 0, resource: { buffer, size: LENS_BYTES } }] });
      tableGroup = device.createBindGroup({ layout: tablesLayout, entries: [{ binding: 0, resource: next.view }, { binding: 1, resource: nextMean.view }] });
    });
  }

  function store (w: number, h: number, format: GPUTextureFormat, flags: number): Storage {
    const texture = device.createTexture({ size: [w, h], format, usage: flags });

    return { texture, view: texture.createView(), w, h };
  }

  /* Exact size, since a lens maps its fragment position through it; the old pair draws at its size until a new pair checks out */
  function sizeWork (w: number, h: number): void {
    const want = `${w}x${h}`;

    if (work && work[0].w === w && work[0].h === h) {
      // Back at the size in use: every pair being checked for another size is dropped when it lands
      workWant = '';
      workUsed = workGen;
      return;
    }

    if (workWant === want) {
      return;
    }

    workWant = want;

    const gen = ++workGen;
    const made: Storage[] = [];
    const flags = usage.RENDER_ATTACHMENT | usage.TEXTURE_BINDING | usage.COPY_SRC | usage.COPY_DST;

    checked(() => { made.push(store(w, h, 'rgba8unorm', flags), store(w, h, 'rgba8unorm', flags)); }, (ok) => {
      if (gen === workGen) workWant = '';

      if (!ok || gen <= workUsed || made.length < 2) {
        for (const s of made) s.texture.destroy();
        // A refused pair asks for two more draws, so a renderer at rest retries without a loop
        if (gen === workGen && gen > workUsed && live() && workFails++ < 2) options.request?.();
        return;
      }

      workFails = 0;
      for (const s of work ?? []) s.texture.destroy();
      work = [made[0]!, made[1]!];
      workUsed = gen;
      inputs = null;
      // The last draw used the old pair, so the next one must render
      drew = false;
    });
  }

  function bindInputs (scene: GPUTexture): GPUBindGroup[] {
    if (scene !== inputScene) {
      inputScene = scene;
      inputs = null;
    }

    if (inputs) {
      return inputs;
    }

    const sceneView = scene.createView({ mipLevelCount: 1 });
    const prevViews = [blankView, ...(work ?? []).map((s) => s.view)];

    inputs = prevViews.map((prev) => device.createBindGroup({
      layout: inputLayout,
      entries: [
        { binding: 0, resource: { buffer: passBuffer, size: PASS_BYTES } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: sceneView },
        { binding: 3, resource: prev },
      ],
    }));

    return inputs;
  }

  function writeLenses (): void {
    if (pack.count === 0) {
      return;
    }

    for (let i = 0; i < pack.count; i++) {
      const from = i * LENS_STRIDE;
      const to = (i * lensSlot) / 4;

      for (let k = 0; k < LENS_STRIDE; k++) lensData[to + k] = pack.data[from + k]!;
    }

    device.queue.writeBuffer(lensBuffer!, 0, lensData, 0, (pack.count * lensSlot) / 4);
  }

  function uploadTables (): void {
    for (let i = 0; i < pack.count; i++) {
      const outline = pack.outlines[i]!;

      if (rowOutline[i] === outline && rowVersion[i] === outline.version) continue;

      if (outline.count > 0) {
        device.queue.writeTexture({ texture: table!.texture, origin: [0, i] }, outline.table, { bytesPerRow: outline.count * 8 }, [outline.count, 1]);
      }

      rowOutline[i] = outline;
      rowVersion[i] = outline.version;
    }

    for (let i = pack.count; i < rowOutline.length; i++) rowOutline[i] = null;
  }

  function build (): Promise<void> {
    const lensModule = device.createShaderModule({ code: WGSL_LENS });
    const meanModule = device.createShaderModule({ code: WGSL_MEAN });
    const premultiplied: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };

    return Promise.all([
      device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [inputLayout, lensLayout, tablesLayout] }),
        vertex: { module: lensModule, entryPoint: 'boxVertex' },
        fragment: { module: lensModule, entryPoint: 'main', targets: [{ format: 'rgba8unorm', blend: { color: premultiplied, alpha: premultiplied } }] },
        primitive: { topology: 'triangle-strip' },
      }),
      device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [inputLayout, lensLayout] }),
        vertex: { module: meanModule, entryPoint: 'wholeVertex' },
        fragment: { module: meanModule, entryPoint: 'main', targets: [{ format: 'rgba8unorm' }] },
        primitive: { topology: 'triangle-strip' },
      }),
    ]).then(([lens, averager]) => {
      if (!live()) return;
      pipelines = { lens, mean: averager };
      options.request?.();
    }, async (error: unknown) => {
      const found = await shaderError(error, [lensModule, meanModule]);

      if (!live()) return;
      failure = found;
      // A renderer at rest draws once more and gets the throw
      options.request?.();
    });
  }

  function composite (format: GPUTextureFormat): 'pending' {
    composites.set(format, 'pending');

    // After the lens pipelines, so a broken shader fails once and not per format
    building.then(() => {
      if (!pipelines) throw failure;

      return device.createRenderPipelineAsync({
        layout: compositeLayout,
        vertex: { module: compositeModule, entryPoint: 'wholeVertex' },
        fragment: { module: compositeModule, entryPoint: 'main', targets: [{ format }] },
        primitive: { topology: 'triangle-strip' },
      });
    }).then((pipeline) => {
      if (!live()) return;
      composites.set(format, pipeline);
      options.request?.();
    }, () => {
      if (live()) composites.set(format, 'failed');
    });

    return 'pending';
  }
}

async function shaderError (error: unknown, modules: GPUShaderModule[]): Promise<Error> {
  const lines: string[] = [];

  for (const module of modules) {
    try {
      const info = await module.getCompilationInfo();

      for (const m of info.messages) if (m.type === 'error') lines.push(`${m.lineNum}:${m.linePos} ${m.message}`);
    } catch {
      // A lost device
    }
  }

  return new Error(`glass lens shader: ${lines.length ? lines.join('\n') : error instanceof Error ? error.message : String(error)}`);
}
