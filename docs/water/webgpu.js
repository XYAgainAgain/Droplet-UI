import { WGSL } from './shaders/wgsl.js';
import { UNIFORM_VEC4S, MAP_SIZE_AT, GRID_AT, CURTAIN_AT, seabedShown, gridIndices } from './layout.js';
import { VOLUME_SIZE } from './noise.js';
import { RIPPLE_N } from './ripple.js';
import { BLUE_NOISE, BLUE_SIZE } from './bluenoise.js';
import { sharedDevice } from './device.js';

const ema = (prev, x) => (prev ? prev * 0.9 + x * 0.1 : x);
const ADD = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
// showScene()'s filtered upsample; the uv arithmetic is the glass pass's composite, so the two match byte for byte
const SHOW = `
@group(0) @binding(0) var<uniform> size: vec4f;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var scene: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
  let uv = vec2f(f32(id & 1u), f32(id >> 1u));
  return vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let fc = vec2f(pos.x, size.y - pos.y);
  let uv = vec2f(fc.x / size.x, 1.0 - fc.y / size.y);
  return vec4f(textureSampleLevel(scene, smp, uv, 0.0).rgb, 1.0);
}
`;

/* A WebGPU renderer on canvas, on the document's shared device; onLost(why) fires once it has been handed out; an aborted signal rejects with its reason */
export async function createWebGPU (canvas, volume, onLost, signal = null) {
  const gpu = canvas.ownerDocument.defaultView?.navigator.gpu;
  if (!gpu) throw new Error('no navigator.gpu');
  const device = await sharedDevice(canvas.ownerDocument);
  signal?.throwIfAborted();
  const owned = [];
  try {
    return await setup(canvas, volume, onLost, signal, gpu, device, device.features.has('timestamp-query'), owned);
  } catch (err) {
    // setup() frees what it made before it throws; this covers every other throw, and a second free is safe
    for (const free of owned) free();
    throw err;
  }
}

// `owned` collects one free() per resource and listener this renderer made; the device stays for the next renderer
async function setup (canvas, volume, onLost, signal, gpu, device, canTime, owned) {
  let dead = false;
  const release = () => {
    dead = true;
    for (const free of owned) free();
    owned.length = 0;
  };
  const fail = (message) => {
    release();
    throw new Error(message);
  };
  const checkAbort = () => {
    if (!signal?.aborted) return;
    release();
    throw signal.reason;
  };
  checkAbort();
  let ready = false;
  let lostEarly = '';
  const lose = (why) => {
    if (dead) return;
    if (ready) {
      self.lost ||= why;
      onLost(why);
    } else lostEarly ||= why;
  };
  // Only the device's loss is a loss: another renderer's error reaches every listener on the shared device
  device.lost.then((info) => lose(info.message || info.reason));
  // A scope for this renderer's work alone: pushed and popped in one synchronous block, as every user of the device must
  const scoped = (work) => {
    device.pushErrorScope('validation');
    try {
      return work();
    } finally {
      device.popErrorScope().then((error) => error && lose(error.message), () => {});
    }
  };

  const context = canvas.getContext('webgpu');
  if (!context) fail('no webgpu canvas context');
  const format = gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT });
  owned.push(() => context.unconfigure());

  device.pushErrorScope('validation');
  const module = device.createShaderModule({ code: WGSL });
  const moduleError = device.popErrorScope();
  const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
  if (errors.length) fail(`WGSL: ${errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; ')}`);
  const moduleFailed = await moduleError;
  if (moduleFailed) fail(moduleFailed.message);
  checkAbort();
  const pipeline = (entryPoint, targetFormat, vertex = 'vs', blend = undefined) => device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: vertex },
    fragment: { module, entryPoint, targets: [{ format: targetFormat, blend }] },
    primitive: { topology: 'triangle-list' },
  });
  const showModule = device.createShaderModule({ code: SHOW });
  let mainPipe, curtainPipe, causticPipe, accPipe, downPipe, showPipe;
  try {
    [mainPipe, curtainPipe, causticPipe, accPipe, downPipe, showPipe] = await Promise.all([
      pipeline('fs', format), pipeline('fsCurtain', 'rgba16float'), pipeline('fsCaustic', 'r16float', 'vsCaustic', ADD),
      pipeline('fsCausticAcc', 'r16float'), pipeline('fsCausticDown', 'r16float'),
      device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module: showModule, entryPoint: 'vs' },
        fragment: { module: showModule, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-strip' },
      }),
    ]);
  } catch (err) {
    fail(`pipeline: ${err.message}`);
  }
  checkAbort();

  // Popped right after the last synchronous call below; a throw before it pops it in release(), with no await between
  device.pushErrorScope('validation');
  let resourcesOpen = true;
  owned.push(() => {
    if (resourcesOpen) device.popErrorScope().catch(() => {});
    resourcesOpen = false;
  });

  const n = VOLUME_SIZE;
  const sampled = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
  const volTex = device.createTexture({ size: [n, n, n], dimension: '3d', format: 'r8unorm', usage: sampled });
  device.queue.writeTexture({ texture: volTex }, volume, { bytesPerRow: n, rowsPerImage: n }, [n, n, n]);
  const sampler = device.createSampler({
    addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', magFilter: 'linear', minFilter: 'linear',
  });
  const ubo = device.createBuffer({ size: UNIFORM_VEC4S * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ripTex = device.createTexture({ size: [RIPPLE_N, RIPPLE_N], format: 'rg16float', usage: sampled });
  const clampSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const blueTex = device.createTexture({ size: [BLUE_SIZE, BLUE_SIZE], format: 'r8unorm', usage: sampled });
  device.queue.writeTexture({ texture: blueTex }, BLUE_NOISE, { bytesPerRow: BLUE_SIZE }, [BLUE_SIZE, BLUE_SIZE]);
  const shared = [
    { binding: 0, resource: { buffer: ubo } },
    { binding: 1, resource: volTex.createView({ dimension: '3d' }) },
    { binding: 2, resource: sampler },
    { binding: 3, resource: ripTex.createView() },
    { binding: 4, resource: clampSampler },
  ];
  const showUbo = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const showSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  owned.push(() => { volTex.destroy(); ubo.destroy(); ripTex.destroy(); blueTex.destroy(); showUbo.destroy(); });
  const blueView = blueTex.createView();
  let ripVersion = -1;
  let curtain = null;
  let turn = 0;
  function curtainFor (w, h) {
    if (curtain?.w === w && curtain?.h === h) return curtain;
    for (const t of curtain?.tex ?? []) t.destroy();
    const tex = [0, 1].map(() => device.createTexture({
      size: [w, h], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }));
    const views = tex.map((t) => t.createView());
    const groups = [0, 1].map((k) => device.createBindGroup({
      layout: curtainPipe.getBindGroupLayout(0),
      entries: [...shared, { binding: 5, resource: blueView }, { binding: 7, resource: views[1 - k] }],
    }));
    curtain = { w, h, tex, views, groups };
    return curtain;
  }
  const causticGroup = device.createBindGroup({ layout: causticPipe.getBindGroupLayout(0), entries: shared });
  const fadeUbos = [0, 1].map(() => device.createBuffer({ size: UNIFORM_VEC4S * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
  owned.push(() => { for (const b of fadeUbos) b.destroy(); });
  const fadeGroups = fadeUbos.map((buffer) => device.createBindGroup({
    layout: causticPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }, ...shared.slice(1)],
  }));
  let seabed = null;
  function seabedFor (res) {
    if (seabed?.res === res) return seabed;
    for (const t of seabed?.tex ?? []) t.destroy();
    const levels = Math.floor(Math.log2(res)) + 1;
    const tex = [levels, levels, 1, 1].map((mipLevelCount) => device.createTexture({
      size: [res, res], format: 'r16float', mipLevelCount, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }));
    const views = tex.map((t) => t.createView());
    const level = (t, baseMipLevel) => t.createView({ baseMipLevel, mipLevelCount: 1 });
    // [turn][fading]: a fade blends the 'from' map in views[3] with the 'to' map in views[2]
    const acc = [0, 1].map((k) => [2, 3].map((from) => device.createBindGroup({
      layout: accPipe.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: ubo } }, { binding: 4, resource: clampSampler }, { binding: 9, resource: views[2] }, { binding: 10, resource: views[1 - k] }, { binding: 11, resource: views[from] }],
    })));
    const mips = [0, 1].map((k) => Array.from({ length: levels - 1 }, (_, i) => ({
      view: level(tex[k], i + 1),
      group: device.createBindGroup({
        layout: downPipe.getBindGroupLayout(0),
        entries: [{ binding: 4, resource: clampSampler }, { binding: 9, resource: level(tex[k], i) }],
      }),
    })));
    seabed = { res, tex, views, top: [0, 1].map((k) => level(tex[k], 0)), acc, mips };
    return seabed;
  }
  let grid = null;
  function gridFor (cells) {
    if (grid?.cells === cells) return grid.buffer;
    grid?.buffer.destroy();
    const data = gridIndices(cells);
    const buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data);
    grid = { cells, buffer };
    return buffer;
  }
  let mains = null;
  function mainFor (c, sb) {
    if (mains?.c === c && mains?.sb === sb) return mains.groups;
    const groups = [0, 1].map((k) => device.createBindGroup({
      layout: mainPipe.getBindGroupLayout(0),
      entries: [...shared, { binding: 6, resource: c.views[k] }, { binding: 8, resource: sb.views[k] }],
    }));
    mains = { c, sb, groups };
    return groups;
  }
  owned.push(() => {
    for (const t of [...curtain?.tex ?? [], ...seabed?.tex ?? []]) t.destroy();
    grid?.buffer.destroy();
  });
  mainFor(curtainFor(1, 1), seabedFor(1));
  resourcesOpen = false;
  const scopeError = await device.popErrorScope();
  if (scopeError) fail(scopeError.message);
  checkAbort();

  const timer = canTime ? {
    querySet: device.createQuerySet({ type: 'timestamp', count: 2 }),
    resolve: device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
    free: [0, 1, 2].map(() => device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })),
  } : null;
  if (timer) owned.push(() => { timer.querySet.destroy(); timer.resolve.destroy(); for (const b of timer.free) b.destroy(); });
  const mapLimit = 2 ** Math.floor(Math.log2(device.limits.maxTextureDimension2D));
  let scene = null;
  // The size sceneTarget() was last asked for; the canvas's until then
  let sceneSize = null;
  let showGroup = null;
  const showSize = new Float32Array(4);
  owned.push(() => scene?.texture.destroy());

  // Kept descriptors: beginRenderPass reads them at the call, so each pass sets the view and reuses the rest
  const attachment = { view: null, clearValue: BLACK, loadOp: 'clear', storeOp: 'store' };
  const plain = { colorAttachments: [attachment] };
  const timedFirst = timer && { colorAttachments: [attachment], timestampWrites: { querySet: timer.querySet, beginningOfPassWriteIndex: 0 } };
  const timedLast = timer && { colorAttachments: [attachment], timestampWrites: { querySet: timer.querySet, endOfPassWriteIndex: 1 } };
  const clamped = new Float32Array(UNIFORM_VEC4S * 4);
  const pass = (encoder, view, pipe, group, count, index = null, desc = plain) => {
    attachment.view = view;
    const p = encoder.beginRenderPass(desc);
    p.setPipeline(pipe);
    p.setBindGroup(0, group);
    if (index) {
      p.setIndexBuffer(index, 'uint32');
      p.drawIndexed(count);
    } else p.draw(count);
    p.end();
  };

  const self = {
    kind: 'webgpu',
    canvas,
    device,
    format,
    maxSize: device.limits.maxTextureDimension2D,
    lost: '',
    gpuMs: null,
    gpuNote: canTime ? 'timestamp-query' : 'no timestamp-query on this adapter',
    /* A texture at width × height, or the size last asked for, in the canvas's format, for render()'s target; row 0 is the top */
    sceneTarget (width = sceneSize?.[0] ?? canvas.width, height = sceneSize?.[1] ?? canvas.height) {
      sceneSize = [width, height];
      if (scene?.width === width && scene?.height === height) return scene;
      scene?.texture.destroy();
      const texture = device.createTexture({
        size: [width, height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
      scene = { texture, view: texture.createView(), width, height };
      showGroup = null;
      return scene;
    },
    /* The canvas's texture for this frame; fetch it only in a frame that draws into it, since it presents cleared otherwise */
    canvasTexture: () => context.getCurrentTexture(),
    /* Draws the scene target onto the whole canvas, filtered; false when there is none */
    showScene () {
      if (self.lost || !scene) return false;
      scoped(() => {
        if (showSize[0] !== canvas.width || showSize[1] !== canvas.height) {
          showSize[0] = canvas.width;
          showSize[1] = canvas.height;
          device.queue.writeBuffer(showUbo, 0, showSize);
        }
        showGroup ??= device.createBindGroup({
          layout: showPipe.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: showUbo } }, { binding: 1, resource: showSampler }, { binding: 2, resource: scene.view }],
        });
        const encoder = device.createCommandEncoder();
        attachment.view = context.getCurrentTexture().createView();
        const p = encoder.beginRenderPass(plain);
        p.setPipeline(showPipe);
        p.setBindGroup(0, showGroup);
        p.draw(4);
        p.end();
        device.queue.submit([encoder.finish()]);
      });
      return true;
    },
    /* ripples: a createRipples() field or null; pair: mid-fade, each theme's block; target: a view in `format`, or null for the canvas */
    render (data, ripples = null, pair = null, target = null) {
      scoped(() => this.encode(data, ripples, pair, target));
    },
    encode (data, ripples, pair, target) {
      const shown = seabedShown(data);
      // The map stays 1 × 1 until the seabed first shows, and never outgrows the device's texture limit
      const res = shown ? Math.min(data[MAP_SIZE_AT], mapLimit) : seabed?.res ?? 1;
      if (shown && res !== data[MAP_SIZE_AT]) {
        clamped.set(data);
        clamped[MAP_SIZE_AT] = res;
        data = clamped;
      }
      device.queue.writeBuffer(ubo, 0, data);
      if (ripples && ripples.version !== ripVersion) {
        device.queue.writeTexture({ texture: ripTex }, ripples.grad, { bytesPerRow: RIPPLE_N * 4 }, [RIPPLE_N, RIPPLE_N]);
        ripVersion = ripples.version;
      }
      const c = curtainFor(data[CURTAIN_AT], data[CURTAIN_AT + 1]);
      const sb = seabedFor(res);
      const groups = mainFor(c, sb);
      const encoder = device.createCommandEncoder();
      const readback = timer?.free.pop();
      turn = 1 - turn;
      pass(encoder, c.views[turn], curtainPipe, c.groups[turn], 3, null, readback ? timedFirst : plain);
      if (shown) {
        const cells = data[GRID_AT];
        const index = gridFor(cells);
        if (pair) {
          device.queue.writeBuffer(fadeUbos[0], 0, pair.from);
          device.queue.writeBuffer(fadeUbos[1], 0, pair.to);
          pass(encoder, sb.views[3], causticPipe, fadeGroups[0], 6 * cells * cells, index);
          pass(encoder, sb.views[2], causticPipe, fadeGroups[1], 6 * cells * cells, index);
        } else pass(encoder, sb.views[2], causticPipe, causticGroup, 6 * cells * cells, index);
        pass(encoder, sb.top[turn], accPipe, sb.acc[turn][pair ? 1 : 0], 3);
        for (const { view, group } of sb.mips[turn]) pass(encoder, view, downPipe, group, 3);
      }
      pass(encoder, target ?? context.getCurrentTexture().createView(), mainPipe, groups[turn], 3, null, readback ? timedLast : plain);
      if (readback) {
        encoder.resolveQuerySet(timer.querySet, 0, 2, timer.resolve, 0);
        encoder.copyBufferToBuffer(timer.resolve, 0, readback, 0, 16);
      }
      device.queue.submit([encoder.finish()]);
      if (readback) {
        readback.mapAsync(GPUMapMode.READ).then(() => {
          // A readback in flight at release is not in timer.free, so it is freed here; Firefox resolves, not rejects, such a map
          if (dead) return readback.destroy();
          if (readback.mapState !== 'mapped') return;
          const [a, b] = new BigUint64Array(readback.getMappedRange());
          if (b > a) self.gpuMs = ema(self.gpuMs, Number(b - a) / 1e6);
          readback.unmap();
          timer.free.push(readback);
        }, () => { if (dead) readback.destroy(); });
      }
    },
    /* Unconfigures the canvas and frees this renderer's buffers and textures; the shared device stays */
    destroy () {
      release();
    },
  };
  if (lostEarly) fail(`lost during setup: ${lostEarly}`);
  ready = true;
  return self;
}
