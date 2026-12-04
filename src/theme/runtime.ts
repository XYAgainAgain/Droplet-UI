import type { ThemeMode }  from './tokens.js';
import type { TokenMap }   from './tokens.js';
import { FONT_STACK }      from './tokens.js';
import { BODY_FONT_STACK } from './tokens.js';
import { MONO_FONT_STACK } from './tokens.js';
import { FOCUS_RING }      from './tokens.js';
import { LIGHT_TOKENS }    from './tokens.js';
import { DARK_TOKENS }     from './tokens.js';
import { THEME_TOKENS }    from './token-names.js';
import { readToken }       from './token-read.js';
import { installRelink }   from './relink.js';
import { relinkFor }       from './relink.js';

function tokenDeclarations (tokens: TokenMap): string {
  return Object.entries(tokens)
    .map(([name, value]) => `  --droplet-color-${name}: ${value};`)
    .join('\n');
}

const COLOR_TOKENS = THEME_TOKENS.colors.map((name) => `color-${name}`);

// Every :root-inheritable token the canvas resolves
const PAINTED_TOKENS = [
  ...COLOR_TOKENS, ...Object.keys(THEME_TOKENS.unthemed).map((name) => `color-${name}`),
  'ring', 'ring-width', 'ring-gap', 'ring-alpha',
];

// Linked on :root, so var(--jelly-*) reads the live theme and a --jelly-* override wins
function legacyLinks (): string {
  const names = [
    'font-display', 'font-text', 'font-mono', ...THEME_TOKENS.rings, 'shadow-raised', 'shadow-overlay',
    ...COLOR_TOKENS,
  ];

  return names.map((name) => `    --jelly-${name}: var(--droplet-${name});`).join('\n');
}

// @layer droplet lets any un-layered consumer rule win. --droplet-motion mirrors the motion
// attribute for shadow styles' @container style(), since :host-context() is Chromium-only.
export function themeTokenCSS (): string {
  return `
@layer droplet {
  :root {
    color-scheme: light dark;
    --droplet-font-display:   ${FONT_STACK};
    --droplet-font-text:      ${BODY_FONT_STACK};
    --droplet-font-mono:      ${MONO_FONT_STACK};
    --droplet-ring-width:     ${FOCUS_RING.width}px;
    --droplet-ring-gap:       ${FOCUS_RING.gap}px;
    --droplet-ring-color:     color-mix(in srgb, var(--jelly-ring, var(--droplet-ring, var(--jelly-color-border-focus, var(--droplet-color-border-focus)))) ${FOCUS_RING.alpha * 100}%, transparent);
    --droplet-shadow-raised:  0 16px 42px -20px rgba(var(--jelly-color-shadow, var(--droplet-color-shadow)), 0.34);
    --droplet-shadow-overlay: 0 14px 34px -16px rgba(var(--jelly-color-shadow, var(--droplet-color-shadow)), 0.42), 0 4px 12px -8px rgba(var(--jelly-color-shadow, var(--droplet-color-shadow)), 0.28);
${tokenDeclarations(LIGHT_TOKENS)}
${legacyLinks()}
  }

  :root:is([data-droplet-mode="light"], [data-jelly-mode="light"]:not([data-droplet-mode])) {
    color-scheme: light;
  }

  :root:is([data-droplet-mode="dark"], [data-jelly-mode="dark"]:not([data-droplet-mode])) {
    color-scheme: dark;
${tokenDeclarations(DARK_TOKENS)}
  }

  @media (prefers-color-scheme: dark) {
    :root:not([data-droplet-mode="light"], [data-jelly-mode="light"]:not([data-droplet-mode])) {
      color-scheme: dark;
${tokenDeclarations(DARK_TOKENS)}
    }
  }

  :root:is([data-droplet-motion="reduce"], [data-jelly-motion="reduce"]:not([data-droplet-motion]))               { --droplet-motion: reduce; }
  :root:is([data-droplet-motion="no-preference"], [data-jelly-motion="no-preference"]:not([data-droplet-motion])) { --droplet-motion: no-preference; }
}
`;
}

const themedDocuments = new WeakSet<Document>();

// Writing either spelling moves both, so page CSS and the library agree
const ATTRIBUTE_PAIRS: ReadonlyArray<readonly [canonical: string, legacy: string]> = [
  ['data-droplet-mode', 'data-jelly-mode'],
  ['data-droplet-motion', 'data-jelly-motion'],
];

// The name written last in a batch wins; with no batch (install), the canonical one
function syncRootAttributes (root: Element, changed: ReadonlyArray<string | null> | null): void {
  for (const pair of ATTRIBUTE_PAIRS) {
    const [canonical, legacy] = pair;
    const last = changed ? changed.filter((name) => name === canonical || name === legacy).at(-1) : undefined;
    const source = last ?? (root.hasAttribute(canonical) ? canonical : legacy);

    if (changed && last === undefined) {
      continue;
    }

    const partner = source === canonical ? legacy : canonical;
    const value = root.getAttribute(source);

    if (root.getAttribute(partner) === value) {
      continue;
    }

    if (value === null) {
      root.removeAttribute(partner);
    } else {
      root.setAttribute(partner, value);
    }
  }
}

const notifiedModes = new WeakMap<Document, string | null>();

function modeOf (doc: Document): string | null {
  // new Document() has no root element
  const root = doc.documentElement as Element | null;

  return root ? root.getAttribute('data-droplet-mode') ?? root.getAttribute('data-jelly-mode') : null;
}

// The observer's mirrored write and setThemeMode() find the mode unchanged, so one change notifies once
function notifyIfModeChanged (doc: Document): void {
  const mode = modeOf(doc);

  if (notifiedModes.get(doc) === mode) {
    return;
  }

  notifiedModes.set(doc, mode);
  notifyThemeChange(doc.defaultView);
}

const notifiedMotions = new WeakMap<Document, string | null>();

function motionOf (doc: Document): string | null {
  const root = doc.documentElement;

  return root.getAttribute('data-droplet-motion') ?? root.getAttribute('data-jelly-motion');
}

// A canvas that settled under reduce sleeps until this wakes it
function notifyIfMotionChanged (doc: Document): void {
  const motion = motionOf(doc);

  if (notifiedMotions.get(doc) === motion) {
    return;
  }

  notifiedMotions.set(doc, motion);

  const view = doc.defaultView;

  if (view) {
    ensureEventBridge(view);
    view.dispatchEvent(new CustomEvent('droplet-motion-change'));
  }
}

interface TokenWatch {
  signature: string | null;
  frame: number | null;
  notify: boolean;
}

const tokenWatches = new WeakMap<Document, TokenWatch>();

// Read jelly-first, as the canvas does, so a legacy write on :root counts too
function tokenSignature (view: Window, doc: Document): string {
  const styles = view.getComputedStyle(doc.documentElement);

  return PAINTED_TOKENS.map((name) => readToken(styles, name)).join('|');
}

// One check per frame; only style or class writes notify, since other callers notify for themselves
function scheduleTokenCheck (doc: Document, notify: boolean): void {
  const watch = tokenWatches.get(doc);
  const view  = doc.defaultView;

  if (!watch || !view) {
    return;
  }

  watch.notify ||= notify;

  if (watch.frame !== null) {
    return;
  }

  watch.frame = view.requestAnimationFrame(() => {
    const wanted = watch.notify;

    watch.frame  = null;
    watch.notify = false;

    // A removed iframe's document loses its view
    const live = doc.defaultView;

    if (!live) {
      return;
    }

    const signature = tokenSignature(live, doc);
    // A write before the first baseline has nothing to compare against, so it notifies once
    const changed   = watch.signature === null || signature !== watch.signature;

    watch.signature = signature;

    if (changed && wanted) {
      notifyThemeChange(live);
    }
  });
}

const TRANSPARENCY_ATTRIBUTE = 'data-droplet-transparency';
// Mirrors TRANSPARENCY_CHANGE in material/glass/tier.ts
const TRANSPARENCY_CHANGE = 'droplet-transparency-change';

const EVENT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['droplet-theme-change', 'jelly-theme-change'],
  ['droplet-motion-change', 'jelly-motion-change'],
];

const bridgedViews = new WeakSet<Window>();
let relaying = false;

// Whoever dispatches one name, listeners of the other hear it exactly once
function ensureEventBridge (view: Window): void {
  if (bridgedViews.has(view)) {
    return;
  }

  bridgedViews.add(view);

  const relay = (name: string): void => {
    if (relaying) {
      return;
    }

    relaying = true;

    try {
      view.dispatchEvent(new CustomEvent(name));
    } finally {
      relaying = false;
    }
  };

  for (const [canonical, legacy] of EVENT_PAIRS) {
    view.addEventListener(canonical, () => relay(legacy));
    view.addEventListener(legacy, () => relay(canonical));
  }
}

// The OS scheme and dir change computed tokens without a resize
function installThemeWatchers (doc: Document): void {
  const view = doc.defaultView;

  if (!view) {
    return;
  }

  ensureEventBridge(view);

  // Canvases paint a transitioning token at its start value, so they repaint once it settles.
  // relinkFor() is asked per event, since an unreadable first probe leaves it undecided.
  if (typeof view.CSS?.registerProperty === 'function' && typeof view.requestAnimationFrame === 'function') {
    let queued = false;
    const settled = (event: Event): void => {
      if (queued || !relinkFor(doc)?.names.has((event as TransitionEvent).propertyName)) {
        return;
      }

      queued = true;
      view.requestAnimationFrame(() => {
        queued = false;
        notifyThemeChange(view);
        scheduleTokenCheck(doc, false);
      });
    };

    doc.addEventListener('transitionend', settled);
    doc.addEventListener('transitioncancel', settled);
  }

  if (typeof view.matchMedia === 'function') {
    view.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      notifyThemeChange(view);
      scheduleTokenCheck(doc, false);
    });
  }

  if (typeof view.MutationObserver === 'function') {
    syncRootAttributes(doc.documentElement, null);
    notifiedModes.set(doc, modeOf(doc));
    notifiedMotions.set(doc, motionOf(doc));

    const paired  = ATTRIBUTE_PAIRS.flat();
    const watched = [...paired, 'dir', TRANSPARENCY_ATTRIBUTE];

    // The baseline waits for a frame, so install never forces a style flush
    if (typeof view.requestAnimationFrame === 'function') {
      tokenWatches.set(doc, { signature: null, frame: null, notify: false });
      scheduleTokenCheck(doc, false);
      watched.push('style', 'class');
    }

    let observed: HTMLElement | null = null;

    // The body may be missing at install or replaced later
    const observeBody = (): void => {
      if (doc.body && doc.body !== observed) {
        observed = doc.body;
        observer.observe(doc.body, { attributes: true, attributeFilter: ['dir'] });
      }
    };

    const observer = new view.MutationObserver((records) => {
      // Before the listeners run, so one that sets a replacement body's dir is heard
      if (records.some((record) => record.type === 'childList')) observeBody();

      const names = records.map((record) => record.attributeName);
      const pairs = names.filter((name) => name !== null && paired.includes(name));

      if (pairs.length > 0) {
        syncRootAttributes(doc.documentElement, pairs);
        notifyIfModeChanged(doc);
        notifyIfMotionChanged(doc);
        scheduleTokenCheck(doc, false);
      }

      if (names.includes(TRANSPARENCY_ATTRIBUTE)) view.dispatchEvent(new CustomEvent(TRANSPARENCY_CHANGE));
      if (names.includes('style') || names.includes('class')) scheduleTokenCheck(doc, true);
      if (names.includes('dir')) notifyThemeChange(view);
    });

    observer.observe(doc.documentElement, { attributes: true, attributeFilter: watched, childList: true });
    observeBody();
  }
}

// Called from connectedCallback with ownerDocument, so imports stay pure and adopted elements get themed
export function ensureThemeTokens (doc: Document = globalThis.document): void {
  // A headless document stays unmarked so a later call installs
  if (!doc?.head || themedDocuments.has(doc)) {
    return;
  }

  if (!doc.querySelector('style[data-droplet-tokens]')) {
    const sheet = doc.createElement('style');

    sheet.setAttribute('data-droplet-tokens', '');
    sheet.textContent = themeTokenCSS();

    doc.head.appendChild(sheet);
  }

  installRelink(doc);

  installThemeWatchers(doc);

  themedDocuments.add(doc);
}

function forcedMode (): string | null {
  return modeOf(document);
}

// Fires droplet-theme-change
export function setThemeMode (mode: ThemeMode = 'auto'): void {
  ensureThemeTokens();

  for (const name of ['data-droplet-mode', 'data-jelly-mode']) {
    if (mode === 'light' || mode === 'dark') {
      document.documentElement.setAttribute(name, mode);
    } else {
      document.documentElement.removeAttribute(name);
    }
  }

  notifiedModes.set(document, modeOf(document));
  notifyThemeChange();
}

export function getThemeMode (): ThemeMode {
  const mode = forcedMode();

  return mode === 'light' || mode === 'dark' ? mode : 'auto';
}

/* With no document, the OS preference, or light where there is none */
export function isDarkMode (doc: Document | undefined = globalThis.document): boolean {
  const forced = doc ? modeOf(doc) : null;

  if (forced === 'dark') {
    return true;
  }

  if (forced === 'light') {
    return false;
  }

  const view = doc?.defaultView ?? globalThis;

  return typeof view.matchMedia === 'function' && view.matchMedia('(prefers-color-scheme: dark)').matches;
}

/* Fires on this window, where onThemeChange() listens, and on `view` when another document changed, such as an iframe's */
export function notifyThemeChange (view: Window | null = window): void {
  for (const each of view && view !== window ? [window, view] : [window]) {
    ensureEventBridge(each);
    each.dispatchEvent(new CustomEvent('droplet-theme-change'));
  }
}

export function onThemeChange (callback: () => void): () => void {
  window.addEventListener('droplet-theme-change', callback);

  return () => window.removeEventListener('droplet-theme-change', callback);
}
