export type Engine = 'blink' | 'gecko' | 'webkit';

const engines = new WeakMap<Document, Engine>();
const backdrops = new WeakMap<Document, BackdropProperty>();

export type BackdropProperty = 'backdrop-filter' | '-webkit-backdrop-filter';

type View = Window & typeof globalThis;

const viewOf = (doc: Document): View | null => doc.defaultView as View | null;

/* Feature tests only; anything neither Blink nor Gecko counts as WebKit, as does a document with no window, uncached */
export function engineOf (doc: Document): Engine {
  let engine = engines.get(doc);

  if (engine) return engine;

  const view = viewOf(doc);
  const css  = view?.CSS;

  if (!view) return 'webkit';

  // userAgentData needs a secure context, and -webkit-app-region marks Blink on plain http
  if ('userAgentData' in view.navigator || css?.supports('-webkit-app-region', 'drag')) engine = 'blink';
  else if (css?.supports('background-image', '-moz-element(#a)')) engine = 'gecko';
  else engine = 'webkit';

  engines.set(doc, engine);

  return engine;
}

export function backdropProperty (doc: Document): BackdropProperty {
  let name = backdrops.get(doc);

  if (name) return name;

  const css = viewOf(doc)?.CSS;

  if (!css) return 'backdrop-filter';

  name = css.supports('backdrop-filter', 'blur(1px)') || !css.supports('-webkit-backdrop-filter', 'blur(1px)') ? 'backdrop-filter' : '-webkit-backdrop-filter';
  backdrops.set(doc, name);

  return name;
}
