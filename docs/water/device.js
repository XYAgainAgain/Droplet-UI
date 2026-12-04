// One GPUDevice per document, shared by every WebGPU renderer and kept while the page lives: in Firefox 155,
// after a page destroys two devices whose canvases presented, the next canvas never presents
const devices = new WeakMap();
// Frames that arrive within LATE_MS of each other while the first pipeline compiles; a first compile slower than SLOW_MS without them paces the rest
const SMOOTH_FRAMES = 4;
const LATE_MS = 100;
const SLOW_MS = 250;
// ms a paced compile waits for a frame before the next starts anyway, for a document whose frames are suspended while it stays visible
const RELEASE_MS = 250;

/* The document's device, with timestamp-query when the adapter has it; requested again only after a loss or a failed request */
export function sharedDevice (doc) {
  let pending = devices.get(doc);
  if (pending) return pending;
  pending = request(doc);
  devices.set(doc, pending);
  pending.then((device) => device.lost.then(() => forget(doc, pending)), () => forget(doc, pending));
  return pending;
}

function forget (doc, pending) {
  if (devices.get(doc) === pending) devices.delete(doc);
}

async function request (doc) {
  const gpu = doc.defaultView?.navigator.gpu;
  if (!gpu) throw new Error('no navigator.gpu');
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error('no adapter');
  const device = await adapter.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query') ? ['timestamp-query'] : [] });
  pace(device, doc.defaultView);
  return device;
}

// Firefox 153 compiles pipelines one at a time in its GPU process, and a frame waits behind every queued compile;
// where the first compile is slow and frames stall behind it, the rest start one per frame
function pace (device, view) {
  const make = device.createRenderPipelineAsync.bind(device);
  const waiting = [];
  let mode = 'probe';
  let busy = false;
  let probing = false;

  const decide = (next) => {
    if (mode !== 'probe') return;
    mode = next;
    if (next === 'free') for (const go of waiting.splice(0)) go();
  };
  // A hidden page runs no frames to pace by, and nobody watches its start
  const doc = view.document;
  const onHide = () => {
    if (doc.visibilityState !== 'hidden') return;
    doc.removeEventListener('visibilitychange', onHide);
    if (mode === 'paced') mode = 'probe';
    decide('free');
  };
  doc.addEventListener('visibilitychange', onHide);
  onHide();
  const probe = (run) => {
    const begun = view.performance.now();
    let last = begun;
    let smooth = 0;
    const tick = (now) => {
      if (mode !== 'probe') return;
      smooth = now - last > LATE_MS ? 0 : smooth + 1;
      if (smooth >= SMOOTH_FRAMES) return decide('free');
      last = now;
      view.requestAnimationFrame(tick);
    };
    view.requestAnimationFrame(tick);
    const settle = () => decide(view.performance.now() - begun > SLOW_MS ? 'paced' : 'free');
    run.then(settle, settle);
  };
  const after = () => {
    if (mode === 'free') return;
    let released = false;
    const next = () => {
      if (released) return;
      released = true;
      view.clearTimeout(timer);
      view.cancelAnimationFrame(frame);
      busy = false;
      waiting.shift()?.();
    };
    const timer = view.setTimeout(next, RELEASE_MS);
    const frame = view.requestAnimationFrame(next);
  };
  const start = (descriptor) => {
    busy = true;
    const run = make(descriptor);
    run.then(after, after);
    return run;
  };

  device.createRenderPipelineAsync = (descriptor) => {
    if (mode === 'free') return make(descriptor);
    if (busy) return new Promise((go) => waiting.push(go)).then(() => (mode === 'free' ? make(descriptor) : start(descriptor)));
    const run = start(descriptor);
    if (!probing) {
      probing = true;
      probe(run);
    }
    return run;
  };
}
