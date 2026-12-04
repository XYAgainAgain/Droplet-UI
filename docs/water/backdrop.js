import { createGlassPass, createGlassPassGPU, getLights, lensesDrawn, registerBackdrop, setLights } from 'droplet-ui';
import { createSceneBounds } from './bounds.js';
import { sharedDevice } from './device.js';
import { createLensLayers } from './layers.js';
import { createWater } from './water.js';

const NONE = Object.freeze([]);
const AMBIENT_ID = 'water-ambient';
const SUN_ID = 'water-sun';
// The least change that moves the scene's lights: degrees, a 0–1 color channel, intensity
export const LIGHT_STEP = { angle: 1, color: 2 / 255, intensity: 0.01 };
// Degrees; the water's light has no elevation
const SUN_ELEVATION = 55;
// Flash safety eases a dark key in from a share of all light, so a key this dim is 0
const KEY_FLOOR = 0.02;
// ms after a renderer arrives when the scene bounds start if no lens has drawn, as the seabed's pipelines do
const BOUNDS_LATE_MS = 4000;
// ms without a scroll before WebGL2 lenses return
const SCROLL_SETTLE = 150;
// The mount that fed each light scope last, so one mount never clears another's lights
const feeders = new WeakMap();

/* The scene lights for one water light ({ angle, intensity, color, ambient: { color, intensity } }), unscaled so glass ink reads the water's real brightness */
export function lightsOf (light) {
  return [
    { kind: 'ambient', id: AMBIENT_ID, color: light.ambient.color, intensity: light.ambient.intensity },
    { kind: 'directional', id: SUN_ID, angle: light.angle, elevation: SUN_ELEVATION, color: light.color, intensity: light.intensity < KEY_FLOOR ? 0 : light.intensity, softness: 0.5 },
  ];
}

/* True when any light in b moved past LIGHT_STEP from its twin in a */
export function lightsMoved (a, b) {
  if (!a || a.length !== b.length) return true;
  return b.some((next, i) => {
    const prev = a[i];
    const turn = Math.abs((((next.angle ?? 0) - (prev.angle ?? 0)) % 360 + 540) % 360 - 180);
    return turn >= LIGHT_STEP.angle || Math.abs(next.intensity - prev.intensity) >= LIGHT_STEP.intensity
      || next.color.some((c, k) => Math.abs(c - prev.color[k]) >= LIGHT_STEP.color);
  });
}

/* The water in `host` as a registered backdrop that lights the page; the water's API plus scope, lens, setLens(), and onRender() */
/** @param {HTMLElement} host @param {{ backend?: 'auto' | 'webgpu' | 'webgl2', scope?: Element | null, lights?: boolean, lens?: boolean, bounds?: boolean, signal?: AbortSignal | null }} [options] */
export async function mountWater (host, options = {}) {
  const { backend = 'auto', scope = null, lights = true, signal = null } = options;
  const doc = host.ownerDocument;
  const view = doc.defaultView;
  const lightScope = scope ? { scope } : {};
  const job = { toScene: false, force: false, drew: false, scene: null, shown: false };
  const listeners = new Set();
  let lensOn = options.lens !== false;
  let boundsOn = options.bounds !== false;
  const token = {};
  let destroyed = false;
  let draw = null;
  let water = null;
  let pageQuality = 'high';
  let pageScale = null;
  let low = false;
  let fed = null;
  let unfeed = null;
  let toLights = lightsOf;
  // One registration and pass per renderer, since each renderer has a new canvas
  let held = null;
  // A WebGPU pass made when the device arrives, so its pipelines compile beside the water's; the first WebGPU renderer on that device takes it
  let early = null;

  function passGPU (device, format) {
    const made = { device, reg: null, pass: null };
    made.pass = createGlassPassGPU(device, {
      format,
      request: () => {
        if (!made.reg) return;
        made.reg.passAsked = true;
        made.reg.handle.request();
      },
    });
    return made;
  }

  function dropEarly () {
    early?.pass.dispose();
    early = null;
  }

  function attach (renderer) {
    detach();
    if (destroyed || !renderer) return;
    const reg = {
      renderer,
      handle: null,
      pass: null,
      // The pass threw, so the water draws straight to the canvas until the next renderer
      broken: false,
      // The scene target that holds the current water, or null
      sceneHeld: null,
      // 'water', 'pass' (the pass's last draw), or 'unknown'
      canvas: 'unknown',
      last: '',
      passAsked: false,
      bounds: null,
      // Lenses go into layers over the water canvas, so they scroll with their content; made at the first lens
      layers: null,
      layersDrawn: false,
      // WebGL2 copies its lenses out through a canvas with alpha; without one its lenses give way to tint while the page scrolls
      layerable: renderer.kind === 'webgpu' || !!renderer.gl.getContextAttributes()?.alpha,
      // The scroll offset WebGL2 last saw, and when its lenses may return
      scrollX: NaN,
      scrollY: NaN,
      settle: 0,
      seen: -Infinity,
      lensDrawn: false,
      // The first lens's frame is out, so the scene bounds may start; they wait to keep their pipeline off its path
      settled: false,
      boundsFailed: false,
      late: 0,
    };
    held = reg;
    reg.late = view.setTimeout(() => afterLens(reg), BOUNDS_LATE_MS);
    register(reg);
    if (renderer.kind === 'webgl2') {
      dropEarly();
      reg.pass = createGlassPass(renderer.gl, { request: () => reg.handle.request() });
    } else {
      const made = early?.device === renderer.device ? early : passGPU(renderer.device, renderer.format);
      if (made !== early) dropEarly();
      early = null;
      made.reg = reg;
      reg.pass = made.pass;
    }
  }

  function layersOf (reg) {
    if (reg.layers || !reg.layerable) return reg.layers;
    try {
      reg.layers = createLensLayers(host, reg.renderer);
    } catch (err) {
      reg.layerable = false;
      view.reportError(err);
    }
    return reg.layers;
  }

  function register (reg) {
    reg.handle = registerBackdrop({
      canvas: reg.renderer.canvas, scope, api: reg.renderer.kind,
      render: (frame) => render(reg, frame),
      // The registry stops rendering then, and hands each owner back its paint
      drawable: (on) => {
        if (on) return;
        reg.layers?.hide();
        releaseLayers(reg);
      },
    });
  }

  function detach () {
    const reg = held;
    held = null;
    if (!reg) return;
    view.clearTimeout(reg.late);
    reg.handle.unregister();
    reg.bounds?.dispose(!!reg.renderer.lost);
    reg.layers?.dispose();
    // A pass on a lost context or device is dropped, never restored
    if (!reg.renderer.lost) reg.pass?.dispose();
  }

  function step (reg, frame, toScene, force) {
    job.toScene = toScene;
    job.force = force;
    const wants = draw(frame.now, job);
    if (job.drew) {
      reg.sceneHeld = job.scene;
      if (job.shown) reg.canvas = 'water';
    }
    return wants;
  }

  // The water alone on the canvas: an upsample of the scene target when it holds it, else a draw
  function showWater (reg, frame) {
    if (reg.canvas === 'water') return false;
    if (reg.sceneHeld && reg.sceneHeld === reg.renderer.sceneTarget() && reg.renderer.showScene()) {
      reg.canvas = 'water';
      return false;
    }
    return step(reg, frame, false, true);
  }

  function render (reg, frame) {
    const { renderer, handle } = reg;
    let wants = false;
    let pass = 'none';
    // The water cannot draw: destroyed, lost, or a hidden tab
    if (destroyed || !draw || renderer.lost || doc.visibilityState === 'hidden') {
      clearLayers(reg);
      lensesDrawn(frame, NONE, 0);
      return trace(frame, 'none', pass);
    }
    syncQuality(frame.quality === 'low');
    const yielding = scrolling(reg, frame);
    const wanted = lensOn && frame.lenses.length > 0;
    const lenses = wanted && !yielding && !reg.broken;
    // A broken pass draws no lens, but the scene bounds still read the water under the glass, scrolling or not
    const seam = wanted && reg.broken && (!!reg.bounds || (boundsOn && reg.settled && !reg.boundsFailed));
    if (yielding && lensOn && !reg.broken && frame.lenses.length > 0) handle.request();
    if (!lenses) releaseLayers(reg);
    // No lens: the water draws straight to the canvas when a frame is due or it moves
    if (!lenses && !seam) {
      reg.bounds?.forget();
      wants = step(reg, frame, false, false);
      if (gone(reg)) return;
      if (!job.drew) wants = showWater(reg, frame) || wants;
      if (gone(reg)) return;
      lensesDrawn(frame, NONE, 0);
      if (wants) handle.request();
      return trace(frame, job.drew ? (job.shown ? 'canvas' : 'scene') : 'none', pass);
    }
    // Lenses: the water draws into the scene target when due, when it moves, or when the target lacks the current water
    wants = step(reg, frame, true, false);
    if (gone(reg)) return;
    let drew = job.drew;
    let scene = drew ? job.scene : renderer.sceneTarget();
    if (!drew && scene && scene !== reg.sceneHeld) {
      wants = step(reg, frame, true, true);
      if (gone(reg)) return;
      drew = job.drew;
      scene = job.scene;
    }
    // No scene target (a lost context, or a size the driver refuses): the water goes to the canvas as with no lens
    if (!scene) {
      clearLayers(reg);
      wants = showWater(reg, frame) || wants;
      if (gone(reg)) return;
      lensesDrawn(frame, NONE, 0);
      if (wants) handle.request();
      return trace(frame, drew ? 'canvas' : 'none', pass);
    }
    sceneSeam(reg, frame, scene, drew);
    if (gone(reg)) return;
    if (!lenses) {
      if ((drew || reg.canvas !== 'water') && renderer.showScene()) reg.canvas = 'water';
      lensesDrawn(frame, NONE, 0);
      if (wants) handle.request();
      return trace(frame, drew ? 'scene' : 'none', pass);
    }
    if (layersOf(reg)) return layered(reg, frame, scene, drew, wants);
    // Frozen water under a moved lens runs the pass over the old scene; a canvas showing anything else counts as a new scene
    const changed = drew || reg.canvas !== 'pass';
    if (renderer.kind === 'webgl2') {
      pass = runPass(reg, () => reg.pass.draw({ frame, scene: scene.texture, sceneWidth: scene.width, sceneHeight: scene.height, sceneChanged: changed }));
    } else if (frame.dirty || changed || reg.passAsked || reg.last !== 'drawn') {
      // WebGPU presents a fetched canvas texture cleared, so the pass runs only when something is owed
      reg.passAsked = false;
      pass = runPass(reg, () => reg.pass.draw({ frame, scene: scene.texture, sceneChanged: changed, target: renderer.canvasTexture() }));
    } else pass = 'skipped';
    // The passes clear the record themselves on 'failed', 'lost', and a throw inside draw(), but not on a throw before it
    if (pass === 'threw') lensesDrawn(frame, NONE, 0);
    if (pass === 'drawn') {
      reg.canvas = 'pass';
      drewLens(reg);
    }
    else if (pass !== 'skipped' && !(pass === 'still' && renderer.kind === 'webgl2')) {
      // The pass drew nothing, so the scene target goes onto the canvas in the same frame: one upsample on the GPU
      reg.canvas = renderer.showScene() ? 'water' : 'unknown';
    }
    if (pass !== 'skipped') reg.last = pass;
    if (wants) handle.request();
    return trace(frame, drew ? 'scene' : 'none', pass);
  }

  function layered (reg, frame, scene, drew, wants) {
    if (reg.renderer.kind === 'webgl2') return layeredGL(reg, frame, scene, drew, wants);
    const { renderer, handle } = reg;
    if ((drew || reg.canvas !== 'water') && renderer.showScene()) reg.canvas = 'water';
    let pass = 'skipped';
    if (frame.dirty || drew || !reg.layersDrawn || reg.layers.stale || reg.passAsked || reg.last !== 'drawn') {
      reg.passAsked = false;
      // Fetching the layers' textures presents them, so a pass still building leaves them as they are; it asks for a frame when ready
      if (!reg.pass.ready(renderer.format, true)) {
        pass = 'failed';
        clearLayers(reg);
        lensesDrawn(frame, NONE, 0);
      } else {
        pass = runPass(reg, () => reg.pass.draw({ frame, scene: scene.texture, sceneChanged: drew || !reg.layersDrawn, layers: reg.layers.textures(frame) }));
        reg.layersDrawn = pass === 'drawn';
        if (reg.layersDrawn) drewLens(reg);
        if (pass === 'threw') lensesDrawn(frame, NONE, 0);
      }
      reg.last = pass;
    }
    if (wants) handle.request();
    return trace(frame, drew ? 'scene' : 'none', pass);
  }

  // The pass draws each layer on the water canvas and copies it out, so the water goes back on after any draw, a failed or thrown one included
  function layeredGL (reg, frame, scene, drew, wants) {
    const { renderer, handle } = reg;
    let pass = 'skipped';
    if (frame.dirty || drew || !reg.layersDrawn || reg.layers.stale || reg.passAsked || reg.last !== 'drawn') {
      reg.passAsked = false;
      pass = runPass(reg, () => reg.pass.draw({ frame, scene: scene.texture, sceneWidth: scene.width, sceneHeight: scene.height, sceneChanged: drew || !reg.layersDrawn, layers: reg.layers.carrier(frame) }));
      reg.layersDrawn = pass === 'drawn';
      if (reg.layersDrawn) drewLens(reg);
      else if (pass !== 'still') clearLayers(reg);
      if (pass === 'threw') lensesDrawn(frame, NONE, 0);
      if (pass !== 'still') reg.canvas = 'unknown';
      reg.last = pass;
    }
    if ((drew || reg.canvas !== 'water') && renderer.showScene()) reg.canvas = 'water';
    if (wants) handle.request();
    return trace(frame, drew ? 'scene' : 'none', pass);
  }

  // The water's remaining pipelines and the scene bounds wait for the first lens, since each compile can hold the frames before it
  function drewLens (reg) {
    if (reg.lensDrawn) return;
    reg.lensDrawn = true;
    if (reg.renderer.kind !== 'webgpu') return afterLens(reg);
    // Once the lens's frame is out: two frames after its work is done
    const later = () => view.requestAnimationFrame(() => view.requestAnimationFrame(() => afterLens(reg)));
    reg.renderer.device.queue.onSubmittedWorkDone().then(later, later);
  }

  function afterLens (reg) {
    if (reg.settled || held !== reg || destroyed) return;
    reg.settled = true;
    view.clearTimeout(reg.late);
    reg.renderer.prepare?.();
    if (boundsOn) reg.handle.request();
  }

  // Without layers, WebGL2 draws its lenses on the fixed water canvas, which the page outruns while it scrolls, so they give way to tint until the scroll settles
  function scrolling (reg, frame) {
    if (reg.layerable || reg.renderer.kind !== 'webgl2') return false;
    const sx = frame.scrollX ?? 0;
    const sy = frame.scrollY ?? 0;
    // A move seen only after renders stopped for a while is no scroll in progress
    if ((sx !== reg.scrollX || sy !== reg.scrollY) && frame.now - reg.seen < SCROLL_SETTLE) reg.settle = frame.now + SCROLL_SETTLE;
    reg.scrollX = sx;
    reg.scrollY = sy;
    reg.seen = frame.now;
    return frame.now < reg.settle;
  }

  function clearLayers (reg) {
    if (!reg.layers || gone(reg)) return;
    reg.layers.clear();
    reg.layersDrawn = false;
  }

  // No lens over the water: the layers and the WebGL2 pass's overscan target give back their storage
  function releaseLayers (reg) {
    if (!reg.layers || gone(reg)) return;
    reg.layers.release();
    reg.layersDrawn = false;
    reg.pass.trim?.();
  }

  function runPass (reg, call) {
    try {
      return call();
    } catch (err) {
      reg.broken = true;
      view.reportError(err);
      return 'threw';
    }
  }

  // A water draw runs page callbacks, which can destroy the water or swap its renderer
  function gone (reg) {
    return destroyed || held !== reg || reg.renderer.lost;
  }

  // Every lens frame, before the pass; `drew` is true when the water drew into `scene` this frame
  function sceneSeam (reg, frame, scene, drew) {
    if (!reg.bounds && (!boundsOn || !reg.settled || reg.boundsFailed)) return;
    try {
      const { renderer, handle } = reg;
      reg.bounds ??= createSceneBounds(renderer.kind === 'webgl2' ? { handle, gl: renderer.gl } : { handle, device: renderer.device });
      reg.bounds.update(frame, scene.texture, scene.width, scene.height, drew);
    } catch (err) {
      reg.bounds?.dispose();
      reg.bounds = null;
      reg.boundsFailed = true;
      view.reportError(err);
    }
  }

  function trace (frame, waterDrew, pass) {
    if (!listeners.size) return;
    const entry = { now: frame.now, lenses: frame.lenses.length, water: waterDrew, pass, renderer: held?.renderer ?? null, layers: held?.layers?.canvases ?? null };
    for (const fn of [...listeners]) {
      try {
        fn(entry);
      } catch (err) {
        view.reportError(err);
      }
    }
  }

  function syncQuality (isLow) {
    if (isLow === low) return;
    low = isLow;
    applyQuality();
  }
  function applyQuality () {
    if (low) return water.setQuality('low');
    water.setQuality(pageQuality);
    if (pageScale !== null) water.setScale(pageScale);
  }

  function feed (light) {
    const next = toLights(light);
    // toLights() can be page code, which can destroy the water
    if (!destroyed && lightsMoved(fed, next)) apply(next);
  }

  function apply (next) {
    fed = next;
    feeders.set(scope ?? doc, token);
    setLights(next, lightScope);
  }

  // Clears the scope's lights only while this mount fed them last and the page set none since; ids alone match another mount's feed
  function unsetLights () {
    if (!fed) return;
    const target = scope ?? doc;
    const applied = getLights(target);
    if (feeders.get(target) === token && applied.length && applied.every((l) => l.id === AMBIENT_ID || l.id === SUN_ID)) {
      setLights(null, lightScope);
      feeders.delete(target);
    }
    fed = null;
  }

  function teardown () {
    if (destroyed) return;
    destroyed = true;
    dropEarly();
    detach();
    unfeed?.();
    unsetLights();
    listeners.clear();
  }

  // The registry's render() is the water's one loop: request() asks the current registration for a frame
  const driver = (fn) => {
    draw = fn;
    return { request: () => held?.handle.request(), remove: teardown };
  };

  const making = createWater(host, { backend, signal, driver, onRenderer: attach });
  // After createWater() asks for the device, so the water's first pipelines queue ahead of the glass's
  if (backend !== 'webgl2' && view.navigator.gpu) {
    sharedDevice(doc).then((device) => {
      if (!destroyed && !held) early = passGPU(device, view.navigator.gpu.getPreferredCanvasFormat());
    }, () => {});
  }
  try {
    water = await making;
  } catch (err) {
    dropEarly();
    throw err;
  }
  if (lights && !destroyed) {
    feed(water.getLight());
    unfeed = water.onFrame(feed);
  }

  return {
    ...water,
    scope,
    get lens () {
      return lensOn;
    },
    /* Off draws the water with no lens, and glass over it falls back to its tint */
    setLens (on) {
      if (destroyed || lensOn === !!on) return;
      lensOn = !!on;
      held?.handle.request();
    },
    /* fn(light) must return lightsOf()'s two lights, same order and ids; null restores lightsOf() */
    setLightMap (fn) {
      if (destroyed) return;
      toLights = fn ?? lightsOf;
      if (!fed) return;
      const next = toLights(water.getLight());
      if (!destroyed) apply(next);
    },
    /* The current registration's scene bounds (createSceneBounds()), or null while they are off or there is no renderer */
    get bounds () {
      return held?.bounds ?? null;
    },
    /* On starts them on a lens frame once the first lens is out. Off ends every report: the backdrop registers anew, since the registry keeps a report until its outline moves */
    setBounds (on) {
      if (destroyed || boundsOn === !!on) return;
      boundsOn = !!on;
      const reg = held;
      if (!reg) return;
      if (boundsOn) return reg.handle.request();
      reg.bounds?.dispose(!!reg.renderer.lost);
      reg.bounds = null;
      reg.handle.unregister();
      register(reg);
      reg.layersDrawn = false;
      reg.last = '';
      reg.handle.request();
    },
    /* fn({ now, lenses, water, pass, renderer, layers }) after each frame; water is 'scene', 'canvas', or 'none', pass a pass result, 'skipped', 'threw', or 'none', and layers the lens layers' canvases, or null before the first lens */
    onRender (fn) {
      if (destroyed) return () => false;
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /* 'high' or 'low'; the guard's low frames run the water's low tier, and the water returns to this one after */
    setQuality (q) {
      pageQuality = q === 'low' ? 'low' : 'high';
      pageScale = null;
      if (!low) water.setQuality(pageQuality);
    },
    setScale (s) {
      pageScale = s;
      if (!low) water.setScale(s);
    },
    destroy () {
      teardown();
      water.destroy();
    },
  };
}
