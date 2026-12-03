// One GPUDevice per document, shared by every WebGPU renderer and kept while the page lives: in Firefox 155,
// after a page destroys two devices whose canvases presented, the next canvas never presents
const devices = new WeakMap();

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
  return adapter.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query') ? ['timestamp-query'] : [] });
}
