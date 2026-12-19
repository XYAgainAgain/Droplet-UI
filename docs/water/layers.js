// CSS px the page layer reaches past the viewport's top and bottom, so a frame the compositor scrolls ahead still finds glass; a fast wheel run led by up to 65
export const OVERSCAN = 96;

/* Transparent canvases for the lens pass over the water: `page` scrolls with the document, which the browser scrolls ahead of the main thread, and `view` stays fixed.
   WebGPU draws into them; WebGL2 draws into the water canvas, and present() copies strips of that into them */
/** @param {HTMLElement} host @param {{ kind: 'webgpu' | 'webgl2', canvas: HTMLCanvasElement, maxSize: number, device?: GPUDevice, format?: GPUTextureFormat }} renderer */
export function createLensLayers (host, renderer) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const gpu = renderer.kind === 'webgpu';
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
    const context = canvas.getContext(gpu ? 'webgpu' : '2d');
    if (!context) throw new Error(`no ${gpu ? 'webgpu' : '2d'} canvas context for a lens layer`);
    if (gpu) {
      configure(context);
      made.push(context);
    }
    return { box, canvas, context, x: NaN, y: NaN, w: -1, h: -1 };
  };
  const configure = (context) => context.configure({ device: renderer.device, format: renderer.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT });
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
  let released = false;
  // The pinned hosts the view layer's z-index was last derived from
  let owners = [];
  let stale = false;
  let copyMs = 0;
  let limit = Infinity;
  let rows = 0;

  const show = (on) => {
    for (const layer of [page, view]) layer.box.style.display = on ? '' : 'none';
  };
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

  const NONE = new Set(['none', 'auto', 'normal']);
  // The flat tree's parent: a slot for slotted content, the host for a shadow root's children
  const up = (n) => n.assignedSlot ?? n.parentElement ?? n.getRootNode().host ?? null;
  // The box an element lays out in, past `display: contents` wrappers and slots
  const container = (n) => {
    let p = up(n);
    while (p && p !== parent && win.getComputedStyle(p).display === 'contents') p = up(p);
    return p;
  };
  // CSS's stacking-context triggers; a flex or grid item with a z-index forms one while static
  const forms = (n, s) => {
    if (s.position === 'fixed' || s.position === 'sticky' || s.isolation === 'isolate' || s.opacity !== '1' || s.mixBlendMode !== 'normal') return true;
    const box = s.zIndex !== 'auto' && s.position === 'static' ? container(n) : null;
    if (s.zIndex !== 'auto' && (s.position !== 'static' || /flex|grid/.test(box ? win.getComputedStyle(box).display : ''))) return true;
    if (['transform', 'translate', 'rotate', 'scale', 'filter', 'backdropFilter', 'perspective', 'clipPath', 'maskImage'].some((p) => s[p] && !NONE.has(s[p]))) return true;
    if (/layout|paint|strict|content/.test(s.contain) || (s.containerType && s.containerType !== 'normal')) return true;
    return /transform|translate|rotate|scale|opacity|filter|perspective|clip-path|mask|isolation|mix-blend-mode|z-index|contain/.test(s.willChange) || (s.viewTransitionName && s.viewTransitionName !== 'none');
  };
  // The z-index of the outermost stacking context around `el`, which is where it stacks against page content
  const stackOf = (el) => {
    let z = 0;
    for (let n = el; n && n !== parent; n = up(n)) {
      const s = win.getComputedStyle(n);
      // A `display: contents` element has no box, so its opacity or z-index stacks nothing
      if (s.display !== 'contents' && forms(n, s)) z = parseInt(s.zIndex, 10) || 0;
    }
    return z;
  };
  // Just under the lowest pinned host's stacking context, so page content scrolling beneath fixed glass passes under it while the host's text stays on top
  const relevel = () => {
    const z = owners.length && win ? Math.max(0, Math.min(...owners.map(stackOf)) - 1) : 0;
    if (view.box.style.zIndex !== String(z)) view.box.style.zIndex = String(z);
  };
  const restack = (lenses) => {
    const next = lenses.filter((l) => l.pinned).map((l) => l.outline.owner);
    if (next.length === owners.length && next.every((o, i) => o === owners[i])) return;
    owners = next;
    relevel();
  };
  // A host's z-index can change with no lens frame, so a style or class change re-derives the level in the next frame.
  // That frame can read a transition's early value, so its end re-derives it too
  let leveling = 0;
  // Only an ending on a pinned host or its flat-tree ancestors can move the level
  const holds = (target) => owners.some((o) => {
    for (let n = o; n && n !== parent; n = up(n)) if (n === target) return true;
    return false;
  });
  const schedule = (event) => {
    if (!owners.length || leveling || (event?.target && !holds(event.target))) return;
    leveling = win.requestAnimationFrame(() => {
      leveling = 0;
      relevel();
    });
  };
  const styles = win && 'MutationObserver' in win ? new win.MutationObserver((records) => {
    if (!records.every((r) => r.target === page.box || r.target === page.canvas || r.target === view.box)) schedule(null);
  }) : null;
  styles?.observe(parent, { subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  const ENDS = ['transitionend', 'transitioncancel', 'animationend', 'animationcancel'];
  if (win) for (const type of ENDS) doc.addEventListener(type, schedule, true);

  // `extra`: device px added at the top and at the bottom
  const place = (layer, x, y, w, h, extra = 0) => {
    if (layer.w !== w || layer.h !== h) {
      layer.w = w;
      layer.h = h;
      layer.canvas.style.width = `${w}px`;
      layer.canvas.style.height = `${h}px`;
      layer.box.style.width = `${w}px`;
      layer.box.style.height = `${h}px`;
    }
    if (layer.canvas.width !== renderer.canvas.width || layer.canvas.height !== renderer.canvas.height + 2 * extra) {
      layer.canvas.width = renderer.canvas.width;
      layer.canvas.height = renderer.canvas.height + 2 * extra;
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

  /* Places both layers over the canvas rect, `page` at the scroll offset the frame's outlines were measured at */
  const prepare = (frame) => {
    if (released) {
      released = false;
      if (gpu) for (const layer of [page, view]) configure(layer.context);
    }
    const r = frame.rect;
    // Whole device rows of the water canvas, which can render below the device pixel ratio, and never past the texture limit
    rows = Math.max(0, Math.min(Math.round(OVERSCAN * renderer.canvas.height / r.height), Math.floor((renderer.maxSize - renderer.canvas.height) / 2)));
    const over = rows * r.height / renderer.canvas.height;
    place(page, r.left + (frame.scrollX ?? 0), r.top + (frame.scrollY ?? 0) - over, r.width, r.height + 2 * over, rows);
    place(view, r.left, r.top, r.width, r.height);
    restack(frame.lenses);
    crop();
    if (hidden) {
      hidden = false;
      show(true);
    }
    stale = false;
    drawn = true;
  };

  return {
    canvases: [page.canvas, view.canvas],
    /* True after the layers hid, until the next draw; the pass owes one */
    get stale () {
      return stale;
    },
    /* WebGPU: places the layers and fetches this frame's textures */
    textures (frame) {
      prepare(frame);
      return { page: page.context.getCurrentTexture(), view: view.context.getCurrentTexture(), overscan: rows };
    },
    /* WebGL2: places the layers; present() copies the renderer canvas's top `rows` rows into the page layer (0) or the view layer (1) at `top` */
    carrier (frame) {
      prepare(frame);
      copyMs = 0;
      return {
        overscan: rows,
        present (layer, top, rows) {
          const start = performance.now();
          const { context, canvas } = layer === 0 ? page : view;
          if (top === 0) context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(renderer.canvas, 0, 0, canvas.width, rows, 0, top, canvas.width, rows);
          copyMs += performance.now() - start;
        },
      };
    },
    /* WebGL2: ms the last carrier's copies held the main thread */
    get copyMs () {
      return copyMs;
    },
    /* Empties both layers once after they last drew, and forgets the hosts they stacked under */
    clear () {
      owners = [];
      if (!drawn) return;
      drawn = false;
      if (!gpu) {
        for (const layer of [page, view]) layer.context.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
        return;
      }
      const encoder = renderer.device.createCommandEncoder();
      for (const layer of [page, view]) {
        encoder.beginRenderPass({ colorAttachments: [{ view: layer.context.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end();
      }
      renderer.device.queue.submit([encoder.finish()]);
    },
    /* Frees both canvases' storage and forgets the hosts while no lens is over the water; the next draw sizes them again */
    release () {
      owners = [];
      if (released) return;
      released = true;
      drawn = false;
      for (const layer of [page, view]) {
        if (gpu) layer.context.unconfigure();
        layer.canvas.width = 0;
        layer.canvas.height = 0;
      }
    },
    /* While the registry holds the water canvas undrawable: out of the page, no area, or hidden; the next draw shows them */
    hide () {
      if (hidden) return;
      hidden = true;
      stale = true;
      show(false);
    },
    dispose () {
      styles?.disconnect();
      if (win) for (const type of ENDS) doc.removeEventListener(type, schedule, true);
      if (leveling) win.cancelAnimationFrame(leveling);
      content?.disconnect();
      for (const layer of [page, view]) {
        if (gpu) layer.context.unconfigure();
        layer.canvas.width = 0;
        layer.canvas.height = 0;
        layer.box.remove();
      }
    },
  };
}
