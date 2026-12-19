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
export const SCROLL_SETTLE = 150;
// ms the WebGL2 copies must stay over budget, in at least COPY_FRAMES drawn frames, before the layers drop.
// Firefox 159 on Linux reads the WebGL canvas back for them: 0.1 ms for about ten frames, then 15–22 ms on an RTX 3060 laptop
export const COPY_SPAN = 1000;
const COPY_FRAMES = 10;
// ms between one drawn frame's end and the next frame that ends a run of slow copies
export const COPY_GAP = 250;
const COPY_SHARE = 1 / 3;
// ms: 4× a Windows desktop's 1 ms copies, and half the cheapest of Firefox's slow Linux readbacks (8.5 ms)
const COPY_FLOOR = 4;
// ms: 60 Hz, so a slow display or a coarse frame clock never loosens the budget past 5.6 ms
const FRAME_CEIL = 1000 / 60;
// Drawn layered frames after which a display interval still unknown, since every gap was a slow one, budgets at COPY_FLOOR
const FRAME_GUESS = 3;
// ms: performance.now() ticks 0.1 in Chromium and 1 in Firefox and Safari, but 16.67 or more under privacy.resistFingerprinting
const COARSE_TICK = 4;
// performance.now() calls a probe spins looking for a step of COARSE_TICK or less, well under a ms
const PROBE_CALLS = 2000;
// ms a probe waits for the clock to move: twice COARSE_TICK, so a timer that fires a little early still proves a coarse step
const PROBE_WAIT = 2 * COARSE_TICK;
const PROBE_TRIES = 8;
// Each document's clock once a probe settles it: true when coarse
const clocks = new WeakMap();
// Each document's copy cost when its layers dropped, { ms, frame }, which later mounts weigh against their budget
const copyCosts = new WeakMap();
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

/* The water in `host` as a registered backdrop that lights the page: the water's API plus scope, lens, setLens(), and onRender() */
/* `copyBudget`: ms a frame WebGL2 may spend copying lenses into layers (null: a third of the frame, at least 4; Infinity: no limit). Past it, lenses draw on the water canvas and pinned ones as tint */
/** @param {HTMLElement} host @param {{ backend?: 'auto' | 'webgpu' | 'webgl2', scope?: Element | null, lights?: boolean, lens?: boolean, bounds?: boolean, copyBudget?: number | null, signal?: AbortSignal | null }} [options] */
export async function mountWater (host, options = {}) {
  const { backend = 'auto', scope = null, lights = true, copyBudget = null, signal = null } = options;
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
      // WebGL2 copies its lenses out through a canvas with alpha while the copies stay within budget; otherwise its lenses give way to tint while the page scrolls
      layerable: renderer.kind === 'webgpu' || (!!renderer.gl.getContextAttributes()?.alpha && !overBudget(copyCosts.get(doc))),
      watchCopies: renderer.kind === 'webgl2' && copyBudget !== Infinity,
      // The current unbroken run of copies over budget
      run: null,
      copiesSlow: null,
      copies: 0,
      // The clock probe's timer, and a coarse verdict that drops the layers at the next render
      probe: 0,
      coarse: false,
      // ms: the last render's time, the last three intervals, and the least median of three, which slow copies cannot stretch
      lastNow: -Infinity,
      gaps: [],
      frame: Infinity,
      // The scroll offset WebGL2 last saw, and when its lenses may return
      scrollX: NaN,
      scrollY: NaN,
      settle: 0,
      seen: -Infinity,
      // A wheel that can scroll the page, held until the next frame reads whether a page handler cancelled it
      wheel: null,
      // drawFirst()'s split of frame.lenses
      shown: [],
      cut: { lenses: [] },
      lensDrawn: false,
      // The first lens's frame is out, so the scene bounds may start; they wait to keep their pipeline off its path
      settled: false,
      boundsFailed: false,
      late: 0,
    };
    // A coarse clock reads most copies as 0, so it can never show them slow: the lenses take the water canvas
    const coarse = clocks.get(doc);
    if (reg.watchCopies && reg.layerable && coarse) reg.layerable = false;
    held = reg;
    reg.late = view.setTimeout(() => afterLens(reg), BOUNDS_LATE_MS);
    register(reg);
    if (reg.watchCopies && reg.layerable && coarse === undefined) probeClock(reg, 1);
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
    view.clearTimeout(reg.probe);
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
    interval(reg, frame.now);
    let wants = false;
    let pass = 'none';
    // The water cannot draw: destroyed, lost, or a hidden tab
    if (destroyed || !draw || renderer.lost || doc.visibilityState === 'hidden') {
      clearLayers(reg);
      lensesDrawn(frame, NONE, 0);
      return trace(frame, 'none', pass);
    }
    // In the frame the layers leave, the water canvas takes their lenses, and the pinned among them turn tint
    if (reg.copiesSlow || reg.coarse) dropLayers(reg);
    syncQuality(frame.quality === 'low');
    const yielding = scrolling(reg, frame);
    const wanted = lensOn && frame.lenses.length > 0;
    const count = wanted ? canvasLenses(reg, frame) : 0;
    const lenses = count > 0 && !yielding && !reg.broken;
    // With a broken pass, or only pinned glass on the direct path, no lens draws, but the scene bounds read the water under the glass
    const seam = wanted && (reg.broken || count === 0) && (!!reg.bounds || (boundsOn && reg.settled && !reg.boundsFailed));
    if (yielding && count > 0 && !reg.broken) handle.request();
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
      pass = runPass(reg, () => drawFirst(reg, frame, canvasLenses(reg, frame), { frame, scene: scene.texture, sceneWidth: scene.width, sceneHeight: scene.height, sceneChanged: changed }));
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
        if (pass === 'threw') {
          lensesDrawn(frame, NONE, 0);
          // Firefox keeps a fetched layer texture's last image when nothing draws into it; release needs no GPU call that could throw again
          releaseLayers(reg);
        }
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
      if (reg.layersDrawn) {
        drewLens(reg);
        sampleCopies(reg, frame.now);
      }
      else if (pass !== 'still') clearLayers(reg);
      if (pass === 'threw') lensesDrawn(frame, NONE, 0);
      if (pass !== 'still') reg.canvas = 'unknown';
      reg.last = pass;
    }
    if ((drew || reg.canvas !== 'water') && renderer.showScene()) reg.canvas = 'water';
    if (wants) handle.request();
    return trace(frame, drew ? 'scene' : 'none', pass);
  }

  // A step of COARSE_TICK or less proves a fine clock, since a preemption only lengthens one. A reading unchanged across a timer's wait proves a coarse one; unsettled after PROBE_TRIES counts as fine
  function probeClock (reg, tries) {
    const perf = view.performance;
    let last = perf.now();
    for (let i = 0; i < PROBE_CALLS; i++) {
      const at = perf.now();
      if (at === last) continue;
      if (at - last <= COARSE_TICK) return settleClock(reg, false);
      last = at;
    }
    if (tries >= PROBE_TRIES) return settleClock(reg, false);
    reg.probe = view.setTimeout(() => {
      if (held !== reg || destroyed) return;
      if (perf.now() === last) settleClock(reg, true);
      else probeClock(reg, tries + 1);
    }, PROBE_WAIT);
  }

  function settleClock (reg, coarse) {
    clocks.set(doc, coarse);
    reg.probe = 0;
    if (!coarse || !reg.layerable) return;
    reg.coarse = true;
    reg.handle.request();
  }

  function interval (reg, now) {
    const gap = now - reg.lastNow;
    reg.lastNow = now;
    if (!(gap > 0 && gap < COPY_GAP)) return;
    const gaps = reg.gaps;
    gaps.push(gap);
    if (gaps.length > 3) gaps.shift();
    if (gaps.length < 3) return;
    const [a, b, c] = gaps;
    reg.frame = Math.min(reg.frame, FRAME_CEIL, Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)));
  }

  function budgetOf (frame) {
    return copyBudget ?? Math.max(COPY_FLOOR, COPY_SHARE * frame);
  }

  function overBudget (cost) {
    return !!cost && cost.ms > budgetOf(Math.min(cost.frame, FRAME_CEIL));
  }

  // Every copy over budget for COPY_SPAN, so a hitch or a burst shorter than that only ends the run.
  // The gap runs from the last slow frame's end, so a frame slowed by its work never ends the run, and a hidden tab or a busy page does
  function sampleCopies (reg, now) {
    if (!reg.watchCopies || gone(reg)) return;
    const ms = reg.layers.copyMs;
    if (reg.run && now - reg.run.end > COPY_GAP) reg.run = null;
    const frame = reg.frame === Infinity && ++reg.copies > FRAME_GUESS ? 0 : reg.frame;
    if (!(ms > budgetOf(frame))) {
      reg.run = null;
      return;
    }
    const run = reg.run ??= { start: now, end: 0, frames: 0, least: Infinity };
    // The engine's clock, which stamps `now`; a later iframe's view.performance has another origin
    run.end = performance.now();
    run.frames++;
    run.least = Math.min(run.least, ms);
    if (run.frames < COPY_FRAMES || now - run.start < COPY_SPAN) return;
    reg.copiesSlow = { ms: run.least, frame };
    reg.handle.request();
  }

  function dropLayers (reg) {
    // Copies timed on a coarse clock are quantized, so they never set a later mount's cost
    if (reg.copiesSlow && !reg.coarse) copyCosts.set(doc, reg.copiesSlow);
    reg.copiesSlow = null;
    reg.coarse = false;
    reg.watchCopies = false;
    reg.layerable = false;
    reg.layers?.dispose();
    reg.layers = null;
    reg.layersDrawn = false;
    reg.pass.trim?.();
    reg.canvas = 'unknown';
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

  // WebGL2 without layers draws its lenses on the fixed water canvas, which the page outruns while it scrolls
  function direct (reg) {
    return !reg.layerable && reg.renderer.kind === 'webgl2';
  }

  // Unpinned lenses come first; on the direct path the page scrolls over a pinned lens's body, so pinned glass stays tint
  function canvasLenses (reg, frame) {
    if (!direct(reg)) return frame.lenses.length;
    const first = frame.lenses.findIndex((lens) => lens.pinned);
    return first < 0 ? frame.lenses.length : first;
  }

  // Only the first `count` lenses reach the pass, through the registry's frame, since the guard charges the pass by frame
  function drawFirst (reg, frame, count, input) {
    const all = frame.lenses;
    if (count === all.length) return reg.pass.draw(input);
    for (let i = 0; i < all.length; i++) (i < count ? reg.shown : reg.cut.lenses).push(all[i]);
    let pass = 'threw';
    frame.lenses = reg.shown;
    try {
      pass = reg.pass.draw(input);
    } finally {
      frame.lenses = all;
      // lensesDrawn() visits only the frame's lenses, so the cut ones are cleared at each record. Of the 'still' exits, only the zero-area one records (mirrors pass-gl.ts)
      const gl = reg.renderer.gl;
      if (pass !== 'still' || !(gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0 && input.sceneWidth > 0 && input.sceneHeight > 0)) lensesDrawn(reg.cut, NONE, 0);
      reg.shown.length = 0;
      reg.cut.lenses.length = 0;
    }
    return pass;
  }

  // Firefox's scrollY trails the compositor's scroll by up to about 100 ms, so a wheel that will scroll the page starts the yield first
  function onWheel (event) {
    const reg = held;
    if (!reg || destroyed || !direct(reg) || event.ctrlKey) return;
    if (!reachesPage(event, 'y', event.deltaY) && !reachesPage(event, 'x', event.deltaX)) return;
    reg.wheel = { event, at: view.performance.now() };
    reg.handle.request();
  }

  // True when no scroller on the wheel's path takes `delta` or holds it with overscroll-behavior, and the page has room for it
  function reachesPage (event, axis, delta) {
    if (!delta) return false;
    const root = doc.documentElement;
    const page = doc.scrollingElement ?? root;
    const y = axis === 'y';
    // The viewport takes the root's overflow, or the body's while the root's is visible; the modal scroll lock hides the body's
    const rs = view.getComputedStyle(root);
    const lent = (y ? rs.overflowY : rs.overflowX) === 'visible' && doc.body;
    for (const node of event.composedPath()) {
      if (node === page || node === root) break;
      if (!(node instanceof view.Element) || (lent && node === doc.body)) continue;
      const s = view.getComputedStyle(node);
      const flow = y ? s.overflowY : s.overflowX;
      if (flow !== 'auto' && flow !== 'scroll') continue;
      const extent = y ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth;
      if (extent < 1) continue;
      if (room(delta, y ? node.scrollTop : node.scrollLeft, extent, reversed(s, y))) return false;
      const chain = y ? s.overscrollBehaviorY : s.overscrollBehaviorX;
      if (chain === 'contain' || chain === 'none') return false;
    }
    const vs = lent ? view.getComputedStyle(doc.body) : rs;
    const flow = y ? vs.overflowY : vs.overflowX;
    if (flow === 'hidden' || flow === 'clip') return false;
    const extent = y ? page.scrollHeight - page.clientHeight : page.scrollWidth - page.clientWidth;
    // The viewport's direction and writing mode come from the body
    return room(delta, y ? view.scrollY : view.scrollX, extent, reversed(view.getComputedStyle(doc.body ?? page), y));
  }

  // RTL and some vertical writing modes run an axis's scroll offset from 0 down to −extent
  function reversed (style, y) {
    const mode = style.writingMode;
    const rtl = style.direction === 'rtl';
    if (mode.startsWith('horizontal')) return !y && rtl;
    if (!y) return mode.endsWith('-rl');
    return mode === 'sideways-lr' ? !rtl : rtl;
  }

  function room (delta, at, extent, back) {
    const low = back ? -extent : 0;
    return delta < 0 ? at - low >= 1 : low + extent - at >= 1;
  }

  // Without layers, WebGL2 lenses give way to tint until a scroll settles
  function scrolling (reg, frame) {
    if (!direct(reg)) return false;
    // After the wheel's dispatch, so a page handler that cancelled it has had its turn
    if (reg.wheel) {
      if (!reg.wheel.event.defaultPrevented) reg.settle = Math.max(reg.settle, reg.wheel.at + SCROLL_SETTLE);
      reg.wheel = null;
    }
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
    view.removeEventListener('wheel', onWheel, true);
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

  try {
    view.addEventListener('wheel', onWheel, { capture: true, passive: true });
    const making = createWater(host, { backend, signal, driver, onRenderer: attach });
    // After createWater() asks for the device, so the water's first pipelines queue ahead of the glass's
    if (backend !== 'webgl2' && view.navigator.gpu) {
      sharedDevice(doc).then((device) => {
        if (!destroyed && !held) early = passGPU(device, view.navigator.gpu.getPreferredCanvasFormat());
      }, () => {});
    }
    water = await making;
  } catch (err) {
    dropEarly();
    view.removeEventListener('wheel', onWheel, true);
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
