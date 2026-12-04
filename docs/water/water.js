import { prefersReducedMotion } from 'droplet-ui';
import { UNIFORM_VEC4S } from './layout.js';
import { finite, sstep, lerp, smooth } from './math.js';
import { THEMES, QUALITY } from './themes.js';
import { normalizeSun } from './sun.js';
import { pokeAt } from './camera.js';
import { createPacker, START_TIME, DEFAULT_SCREENS, FADE_MS, easeFade } from './pack.js';
import { bakeVolume } from './noise.js';
import { createRipples } from './ripple.js';
import { createWebGPU } from './webgpu.js';
import { createWebGL2 } from './webgl2.js';
import { engineDriver } from './driver.js';

// s; the longest clock step one frame takes
const MAX_STEP = 0.1;
// ms; moving water rereads the page's scroll metrics at least this often, since a late image can grow the page unseen
const METRICS_MS = 500;
const ema = (prev, x) => (prev ? prev * 0.9 + x * 0.1 : x);

// driver(draw) returns { request(), remove() }; draw(now, job?) draws when due and returns whether it wants another.
// job { toScene, force } keeps it off the canvas or forces it, and gets drew, scene (the target holding it, or null), and shown
/** @param {{ backend?: 'auto' | 'webgpu' | 'webgl2', driver?: typeof engineDriver, signal?: AbortSignal | null, onRenderer?: ((renderer: object | null) => void) | null }} [options] */
export async function createWater (host, options = {}) {
  const { backend = 'auto', driver = engineDriver, signal = null, onRenderer = null } = options;
  signal?.throwIfAborted();
  const doc = host.ownerDocument;
  const view = doc.defaultView;
  const motionQuery = view.matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    theme: 'dark', depth: 0, sun: null, quality: 'high', scale: QUALITY.high.scale,
    time: START_TIME, frames: 0, last: null, cpuMs: 0, intervalMs: 0, light: null, abyssPath: false,
    fallbackReason: '', width: 0, height: 0, ripplesOn: false, rippleMs: 0, fade: null, pageScreens: DEFAULT_SCREENS,
  };
  const volume = bakeVolume();
  const ripples = createRipples();
  const uniforms = new Float32Array(UNIFORM_VEC4S * 4);
  const scratch = new Float32Array(UNIFORM_VEC4S * 4);
  const framePacker = createPacker();
  const lightPacker = createPacker();
  const frameListeners = new Set();
  let gpu = null;
  let destroyed = false;
  let handle = null;
  let due = false;
  let wants = false;
  // A number pins the depth; null follows the page's scroll
  let pinned = null;
  // Set wherever the scene changes, so the curtain history restarts instead of blending across the change
  let sceneChanged = true;
  let lastW = 0, lastH = 0, lastDpr = 0;
  let metricsDirty = true;
  let metricsAt = -Infinity;
  // The last drawn frame reached the canvas
  let shown = false;

  const reducedMotion = () => prefersReducedMotion(doc);
  const hidden = () => doc.visibilityState === 'hidden';
  const animating = () => !hidden() && !reducedMotion();
  const live = () => !!gpu && !gpu.lost;
  const notify = () => onRenderer?.(live() ? gpu : null);

  function stopReason () {
    if (gpu?.lost) return `GPU lost: ${gpu.lost}`;
    if (hidden()) return 'hidden tab';
    if (reducedMotion()) return 'reduced motion';
    return '';
  }

  // A fade lives only on a running loop with a live GPU; anywhere else it ends at once, so no reader sees it stuck
  function syncFade () {
    if (!state.fade) return;
    const p = animating() && live() ? (view.performance.now() - state.fade.start) / FADE_MS : 1;
    if (p >= 1) {
      state.fade = null;
      sceneChanged = true;
    } else state.fade.mix = easeFade(Math.max(0, p));
  }

  // Moving water picks up any change; frozen water draws exactly one frame
  function invalidate () {
    if (destroyed) return;
    due = true;
    handle?.request();
  }

  // The water draws at the tier's scale into the scene target; the canvas stays at full device resolution, so glass
  // edges drawn into it stay crisp, and takes the water through a filtered upsample
  function renderFrame (toScene) {
    const dpr = view.devicePixelRatio || 1;
    const { innerWidth, innerHeight } = view;
    // Each held inside what the backend can allocate, keeping the screen's shape
    const fit = Math.min(1, gpu.maxSize / Math.max(innerWidth * dpr * state.scale, innerHeight * dpr * state.scale, 1));
    const w = Math.max(1, Math.floor(innerWidth * dpr * state.scale * fit));
    const h = Math.max(1, Math.floor(innerHeight * dpr * state.scale * fit));
    const fitFull = Math.min(1, gpu.maxSize / Math.max(innerWidth * dpr, innerHeight * dpr, 1));
    let cw = Math.max(w, Math.floor(innerWidth * dpr * fitFull));
    let ch = Math.max(h, Math.floor(innerHeight * dpr * fitFull));
    const scene = toScene || cw !== w || ch !== h ? gpu.sceneTarget(w, h) : null;
    // A scene size the driver refuses leaves the canvas at the scene's size, drawn straight
    if (!scene) {
      cw = w;
      ch = h;
    }
    if (gpu.canvas.width !== cw || gpu.canvas.height !== ch) {
      gpu.canvas.width = cw;
      gpu.canvas.height = ch;
    }
    state.width = w;
    state.height = h;
    state.ripplesOn = ripples.alive;
    state.rippleCenter = ripples.center;
    state.frame = state.frames;
    state.light = framePacker.pack(uniforms, state);
    const t0 = view.performance.now();
    gpu.render(uniforms, ripples, framePacker.pair(), scene && (scene.view ?? scene.framebuffer));
    shown = !scene || (!toScene && gpu.showScene());
    state.cpuMs = ema(state.cpuMs, view.performance.now() - t0);
    state.frames++;
    state.abyssPath = uniforms[3] >= 1;
    // A snapshot, so a listener that resubscribes during the loop runs once per frame
    if (frameListeners.size) for (const fn of [...frameListeners]) {
      if (!frameListeners.has(fn)) continue;
      try {
        fn(structuredClone(state.light));
      } catch (err) {
        view.reportError(err);
      }
    }
    return scene;
  }

  function draw (now, job = null) {
    if (job) {
      job.drew = false;
      job.scene = null;
      job.shown = false;
    }
    if (destroyed || !live() || hidden()) {
      state.last = null;
      due = false;
      return (wants = false);
    }
    const moving = animating();
    if (metricsDirty || (moving && now - metricsAt >= METRICS_MS)) readMetrics(now);
    if (!due && !moving && !job?.force) return (wants = false);
    due = false;
    const { innerWidth, innerHeight, devicePixelRatio } = view;
    // The curtain history carries over only between consecutive running frames of the same scene
    const sameScene = !sceneChanged && innerWidth === lastW && innerHeight === lastH && devicePixelRatio === lastDpr;
    state.blend = 1;
    if (moving && state.last !== null) {
      const dt = (now - state.last) / 1000;
      // A time constant of about 50 ms at any refresh rate
      if (sameScene) state.blend = Math.min(1, Math.max(0.15, 1 - Math.exp(-dt / 0.05)));
      state.intervalMs = ema(state.intervalMs, dt * 1000);
      // The whole water, rings included, slows to half pace by the bottom of the page
      const pace = 1 - 0.5 * smooth(state.depth);
      state.time += Math.min(dt, MAX_STEP) * pace;
      if (ripples.alive) {
        ripples.step(Math.min(dt, MAX_STEP) * pace);
        state.rippleMs = ema(state.rippleMs, ripples.stepMs);
      }
    }
    if (!moving) ripples.clear();
    if (state.fade) {
      syncFade();
      state.blend = 1;
    }
    if (ripples.events !== state.rippleEvents) {
      state.rippleEvents = ripples.events;
      state.blend = 1;
    }
    state.last = moving ? now : null;
    sceneChanged = false;
    lastW = innerWidth;
    lastH = innerHeight;
    lastDpr = devicePixelRatio;
    const scene = renderFrame(!!job?.toScene);
    if (job) {
      job.drew = true;
      job.scene = scene;
      job.shown = shown;
    }
    // A subscriber may have changed state or destroyed the water
    return (wants = !destroyed && (due || animating()));
  }

  function onMotion () {
    syncFade();
    invalidate();
  }

  // Handlers only mark the metrics; the next frame reads layout once, so scrolling never forces extra layouts
  function markMetrics () {
    if (destroyed) return;
    metricsDirty = true;
    handle?.request();
  }
  function onResize () {
    markMetrics();
    invalidate();
  }
  function setDepthTo (next) {
    if (next === state.depth) return;
    state.depth = next;
    sceneChanged = true;
    due = true;
  }
  // Screens of page below the first, from the document's scroll height over the viewport's, and the scroll depth
  function readMetrics (now) {
    metricsDirty = false;
    metricsAt = now;
    const height = Math.max(1, view.innerHeight);
    const max = (doc.scrollingElement ?? doc.documentElement).scrollHeight - view.innerHeight;
    const range = Math.max(0, max) / height;
    // A page that barely scrolls eases from the default toward its length, so the seabed never jumps
    const screens = lerp(DEFAULT_SCREENS, range, sstep(0, 0.5, range));
    if (screens !== state.pageScreens) {
      state.pageScreens = screens;
      sceneChanged = true;
      due = true;
    }
    setDepthTo(pinned ?? (max > 0 ? Math.min(1, Math.max(0, view.scrollY / max)) : 0));
  }
  const pageObserver = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(markMetrics) : null;
  const motionObserver = new view.MutationObserver(onMotion);

  function onVisibility () {
    syncFade();
    state.last = null;
    if (!hidden()) invalidate();
    // One more call, so a driver that draws over the water can see the tab hide
    else handle?.request();
  }

  // Moving between displays changes devicePixelRatio without always firing resize
  let dprQuery = null;
  function watchPixelRatio () {
    dprQuery?.removeEventListener('change', onPixelRatio);
    dprQuery = view.matchMedia(`(resolution: ${view.devicePixelRatio}dppx)`);
    dprQuery.addEventListener('change', onPixelRatio);
  }
  function onPixelRatio () {
    watchPixelRatio();
    invalidate();
  }

  function newCanvas () {
    const canvas = doc.createElement('canvas');
    canvas.style.cssText = 'display: block; width: 100%; height: 100%;';
    return canvas;
  }

  // Each attempt builds on a detached canvas and swaps in only on success. A shown renderer's loss falls back at
  // once, or, while a switch is pending, is left for that switch to resolve
  let switchToken = 0;
  let pendingToken = 0;
  let started = false;
  async function useBackend (kind, reason = '') {
    if (destroyed) return;
    const token = ++switchToken;
    let next = null;
    // A lost renderer parks the loop until it's replaced: WebGPU falls back at once, WebGL2 waits for its restore
    const park = () => {
      syncFade();
      state.last = null;
    };
    const onLost = (why) => {
      if (!next || gpu !== next) return;
      next.lost = why;
      park();
      notify();
      if (pendingToken !== switchToken) useBackend('webgl2', `WebGPU lost: ${why}`);
    };
    const glEvents = {
      onLost: (why) => {
        if (!next || gpu !== next) return;
        next.lost = why;
        park();
        notify();
      },
      // A switch in flight decides the renderer, and falls back to WebGL2 if it fails
      onRestored: () => {
        if (gpu === next && !destroyed && !pendingToken) useBackend('webgl2');
      },
    };
    if (kind !== 'webgl2') {
      pendingToken = token;
      try {
        next = await createWebGPU(newCanvas(), volume, onLost, started ? null : signal, () => { if (gpu === next) invalidate(); });
        reason = '';
      } catch (err) {
        reason = `WebGPU unavailable: ${err?.message ?? err}`;
      }
      if (token !== switchToken) {
        next?.destroy();
        return;
      }
      // A device lost between its handoff and here is never shown
      if (next?.lost) {
        reason = `WebGPU lost: ${next.lost}`;
        next.destroy();
        next = null;
      }
    }
    pendingToken = 0;
    if (!started && signal?.aborted) {
      next?.destroy();
      throw signal.reason;
    }
    if (!next) {
      try {
        next = createWebGL2(newCanvas(), volume, glEvents);
        if (next.lost) {
          next.destroy();
          next = null;
          throw new Error('context lost before mounting');
        }
      } catch (err) {
        const failed = [reason, `WebGL2 failed: ${err.message}`].filter(Boolean);
        if (gpu?.lost) {
          const lost = gpu.kind === 'webgpu' ? `WebGPU lost: ${gpu.lost}` : gpu.lost;
          if (!failed.includes(lost)) failed.unshift(lost);
          gpu.destroy();
          gpu = null;
          host.replaceChildren();
          notify();
        }
        state.fallbackReason = failed.join('; ');
        if (!started) throw reason && !signal?.aborted ? new Error(state.fallbackReason, { cause: err }) : err;
        return;
      }
    }
    state.last = null;
    const old = gpu;
    gpu = next;
    sceneChanged = true;
    host.replaceChildren(next.canvas);
    // Before the old renderer's teardown, so whatever drew on its context lets go of it first
    notify();
    old?.destroy();
    state.fallbackReason = reason;
    invalidate();
  }

  await useBackend(backend);
  if (signal?.aborted) {
    gpu?.canvas.remove();
    gpu?.destroy();
    gpu = null;
    destroyed = true;
    notify();
    throw signal.reason;
  }
  started = true;
  handle = driver(draw);
  readMetrics(view.performance.now());
  invalidate();
  doc.addEventListener('visibilitychange', onVisibility);
  motionQuery.addEventListener('change', onMotion);
  motionObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-droplet-motion', 'data-jelly-motion'] });
  view.addEventListener('resize', onResize);
  view.addEventListener('scroll', markMetrics, { passive: true });
  pageObserver?.observe(doc.documentElement);
  if (doc.body) pageObserver?.observe(doc.body);
  doc.fonts?.addEventListener('loadingdone', markMetrics);
  watchPixelRatio();
  const onAbort = () => api.destroy();
  signal?.addEventListener('abort', onAbort, { once: true });

  const api = {
    /* The light for setLights(), from the current settings and clock, so it's ready before the first frame */
    getLight () {
      syncFade();
      return lightPacker.pack(scratch, state);
    },
    /* fn(light) after every drawn frame, a lone frame on frozen water included; returns an unsubscribe */
    onFrame (fn) {
      if (destroyed) return () => false;
      frameListeners.add(fn);
      return () => frameListeners.delete(fn);
    },
    /* 'dark' or 'light', over FADE_MS on moving water; a call mid-fade turns it back from where it is */
    setTheme (name) {
      if (destroyed) return;
      const next = Object.hasOwn(THEMES, name) ? name : 'dark';
      if (next === state.theme) return;
      syncFade();
      const now = view.performance.now();
      const old = state.fade;
      const back = old?.from === next ? 1 - Math.min(1, (now - old.start) / FADE_MS) : 0;
      // Turning back keeps the old fade's phase gaps, reversed, so the waves don't jump
      const latch = back && old.latch ? { time: old.latch.time, gap: old.latch.gap.map((g) => -g) } : undefined;
      state.fade = animating() && live() ? { from: state.theme, start: now - back * FADE_MS, mix: easeFade(back), latch } : null;
      state.theme = next;
      sceneChanged = true;
      invalidate();
    },
    /* 0 (surface) to 1 (seabed) pins the depth; null follows the page's scroll */
    setDepth (d) {
      if (destroyed) return;
      pinned = d === null ? null : Math.min(1, Math.max(0, Number(d) || 0));
      if (pinned === null) markMetrics();
      else {
        setDepthTo(pinned);
        handle?.request();
      }
    },
    /* Rereads the page's scroll height and draws one frame, for a page whose overflow changed while the water is still */
    invalidate () {
      if (destroyed) return;
      metricsDirty = true;
      invalidate();
    },
    /* { angle, color, intensity, ambient, night, murk, diffuse }, each optional; null hands the light back to the theme */
    setSun (sun) {
      if (destroyed) return;
      const next = normalizeSun(sun);
      if (JSON.stringify(next) === JSON.stringify(state.sun)) return;
      state.sun = next;
      sceneChanged = true;
      invalidate();
    },
    /* x, y in viewport px, strength 0–2; false when frozen, destroyed, or given no number */
    ripple ({ x, y, strength = 1 } = {}) {
      if (destroyed || !animating() || !finite(x) || !finite(y) || !finite(strength)) return false;
      const w = Math.max(1, view.innerWidth), h = Math.max(1, view.innerHeight);
      lightPacker.pack(scratch, state);
      const at = pokeAt(scratch, state.depth, view.innerWidth / h, x / w, 1 - y / h);
      const ok = ripples.stamp(at[0], at[1], strength);
      if (ok) invalidate();
      return ok;
    },
    /* Share of the screen's resolution, 0.1–1 */
    setScale (s) {
      if (destroyed) return;
      const n = Number(s);
      const next = Number.isFinite(n) ? Math.min(1, Math.max(0.1, n)) : QUALITY.high.scale;
      if (next === state.scale) return;
      state.scale = next;
      sceneChanged = true;
      invalidate();
    },
    /* 'high' or 'low'; resets the scale to the tier's */
    setQuality (q) {
      if (destroyed) return;
      const quality = Object.hasOwn(QUALITY, q) ? q : 'high';
      if (quality === state.quality && QUALITY[quality].scale === state.scale) return;
      state.quality = quality;
      state.scale = QUALITY[quality].scale;
      sceneChanged = true;
      invalidate();
    },
    /* 'webgpu', 'webgl2', or 'auto'; resolves once the switch settles */
    setBackend: (kind) => useBackend(kind),
    /* The shown renderer ({ kind, canvas, gl } or { kind, canvas, device, format }, with sceneTarget()); a new object after any switch */
    renderer: () => gpu,
    status () {
      gpu?.poll?.();
      syncFade();
      return {
        backend: gpu?.kind ?? 'none',
        fallbackReason: state.fallbackReason,
        running: wants && animating() && live(),
        lost: gpu?.lost ?? '',
        stopReason: stopReason(),
        abyss: state.abyssPath,
        frames: state.frames,
        time: state.time,
        width: state.width,
        height: state.height,
        scale: state.scale,
        quality: state.quality,
        theme: state.theme,
        depth: state.depth,
        sun: structuredClone(state.sun),
        reducedMotion: reducedMotion(),
        cpuMs: state.cpuMs,
        intervalMs: state.intervalMs,
        ripples: ripples.alive,
        fade: state.fade ? { from: state.fade.from, to: state.theme, mix: state.fade.mix } : null,
        pageScreens: state.pageScreens,
        rippleMs: state.rippleMs,
        gpuMs: gpu?.gpuMs ?? null,
        gpuNote: gpu?.gpuNote ?? '',
      };
    },
    /* Stops drawing, drops every listener, removes the canvas, and frees the GPU; safe to call twice or mid-frame */
    destroy () {
      if (destroyed) return;
      destroyed = true;
      switchToken++;
      handle?.remove();
      signal?.removeEventListener('abort', onAbort);
      doc.removeEventListener('visibilitychange', onVisibility);
      motionQuery.removeEventListener('change', onMotion);
      motionObserver.disconnect();
      view.removeEventListener('resize', onResize);
      view.removeEventListener('scroll', markMetrics);
      pageObserver?.disconnect();
      doc.fonts?.removeEventListener('loadingdone', markMetrics);
      dprQuery?.removeEventListener('change', onPixelRatio);
      frameListeners.clear();
      gpu?.canvas.remove();
      gpu?.destroy();
      gpu = null;
      notify();
    },
  };
  return api;
}
