/* Transparent canvases for the WebGPU lens pass over the water: `page` scrolls with the document, which the browser scrolls ahead of the main thread, and `view` stays fixed */
/** @param {HTMLElement} host @param {{ device: GPUDevice, format: GPUTextureFormat, canvas: HTMLCanvasElement }} renderer */
export function createLensLayers (host, renderer) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  // Children of the root take the initial containing block, whatever the host's ancestors are positioned as
  const parent = doc.documentElement;
  const made = [];
  // The page layer's canvas sits in a clipping box, which keeps it inside the content so it never holds the scroll range open
  const make = (clipped) => {
    const canvas = doc.createElement('canvas');
    const box = clipped ? doc.createElement('div') : canvas;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position: absolute; left: 0; top: 0; display: block;';
    box.style.cssText = `position: ${clipped ? 'absolute' : 'fixed'}; left: 0; top: 0; z-index: 0; pointer-events: none; overflow: clip; will-change: transform;`;
    if (clipped) box.append(canvas);
    parent.append(box);
    made.push(box);
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('no webgpu canvas context for a lens layer');
    context.configure({ device: renderer.device, format: renderer.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    made.push(context);
    return { box, canvas, context, x: NaN, y: NaN, w: -1, h: -1 };
  };
  let page;
  let view;
  try {
    page = make(true);
    view = make(false);
  } catch (err) {
    for (const item of made) 'unconfigure' in item ? item.unconfigure() : item.remove();
    throw err;
  }
  let drawn = false;
  let hidden = false;
  let stale = false;
  let limit = Infinity;

  const show = (on) => {
    for (const layer of [page, view]) layer.box.style.display = on ? '' : 'none';
  };
  // The registry renders nothing while the water canvas is out of the page or has no area, so the layers hide with it
  const watch = win && 'ResizeObserver' in win ? new win.ResizeObserver(() => {
    const r = renderer.canvas.getBoundingClientRect();
    if (renderer.canvas.isConnected && r.width > 0 && r.height > 0) return;
    hidden = true;
    stale = true;
    show(false);
  }) : null;
  watch?.observe(renderer.canvas);
  const crop = () => {
    if (page.w > 0 && !Number.isNaN(page.y)) page.box.style.height = `${Math.max(0, Math.min(page.h, limit - page.y))}px`;
  };
  // The body's bottom in document px, read as it resizes, so a shorter page clamps its scroll at once
  const content = win && doc.body && 'ResizeObserver' in win ? new win.ResizeObserver(() => {
    const body = doc.body;
    limit = body.getBoundingClientRect().bottom + win.scrollY + (parseFloat(win.getComputedStyle(body).marginBottom) || 0);
    crop();
  }) : null;
  if (doc.body) content?.observe(doc.body);

  const place = (layer, x, y, w, h) => {
    if (layer.w !== w || layer.h !== h) {
      layer.w = w;
      layer.h = h;
      layer.canvas.style.width = `${w}px`;
      layer.canvas.style.height = `${h}px`;
      layer.box.style.width = `${w}px`;
      layer.box.style.height = `${h}px`;
    }
    if (layer.canvas.width !== renderer.canvas.width || layer.canvas.height !== renderer.canvas.height) {
      layer.canvas.width = renderer.canvas.width;
      layer.canvas.height = renderer.canvas.height;
    }
    // On a whole device pixel, as browsers place scroll offsets, so the compositor never resamples the layer
    const k = win?.devicePixelRatio || 1;
    x = Math.round(x * k) / k;
    y = Math.round(y * k) / k;
    if (layer.x !== x || layer.y !== y) {
      layer.x = x;
      layer.y = y;
      layer.box.style.transform = `translate(${x}px, ${y}px)`;
    }
  };

  return {
    canvases: [page.canvas, view.canvas],
    /* True after the layers hid, until the next textures(); the pass owes a draw */
    get stale () {
      return stale;
    },
    /* Places both layers over the canvas rect, `page` at the scroll offset the frame's outlines were measured at, and fetches this frame's textures */
    textures (frame) {
      const r = frame.rect;
      place(page, r.left + (frame.scrollX ?? 0), r.top + (frame.scrollY ?? 0), r.width, r.height);
      place(view, r.left, r.top, r.width, r.height);
      crop();
      if (hidden) {
        hidden = false;
        show(true);
      }
      stale = false;
      drawn = true;
      return { page: page.context.getCurrentTexture(), view: view.context.getCurrentTexture() };
    },
    /* Empties both layers once after they last drew */
    clear () {
      if (!drawn) return;
      drawn = false;
      const encoder = renderer.device.createCommandEncoder();
      for (const layer of [page, view]) {
        encoder.beginRenderPass({ colorAttachments: [{ view: layer.context.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end();
      }
      renderer.device.queue.submit([encoder.finish()]);
    },
    dispose () {
      watch?.disconnect();
      content?.disconnect();
      for (const layer of [page, view]) {
        layer.context.unconfigure();
        layer.box.remove();
      }
    },
  };
}
