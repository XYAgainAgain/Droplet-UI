import { FOCUS_RING }   from './tokens.js';
import { LIGHT_TOKENS } from './tokens.js';
import { THEME_TOKENS } from './token-names.js';

type Relinked = readonly [name: string, syntax: string, initial: string];

// A dependency cycle of registered typed properties inherits; fonts and box shadows have no typed syntax.
// <image> because the background shorthand took gradients; percentages because rgba() takes them.
const COLORS: ReadonlyArray<Relinked> = THEME_TOKENS.colors.map((key) =>
  [`color-${key}`, key === 'shadow' ? '<number># | <percentage>#' : '<color> | <image>', LIGHT_TOKENS[key]!]);

// Widths feed border and outline, so their keywords stay valid; canvas reads numbers through parseFloat()
const RING_TYPES: Record<(typeof THEME_TOKENS.rings)[number], readonly [syntax: string, initial: string]> = {
  'ring-width': ['<length-percentage> | <number> | thin | medium | thick', `${FOCUS_RING.width}px`],
  'ring-gap':   ['<length-percentage> | <number>',                         `${FOCUS_RING.gap}px`],
  'ring-color': ['<color>',                                                'transparent'],
};

const RINGS: ReadonlyArray<Relinked> = THEME_TOKENS.rings.map((name) => [name, ...RING_TYPES[name]]);

// Shared across library copies on one page, since a second registration throws
const REGISTERED = Symbol.for('droplet.relinked');

type RegistryHost = typeof globalThis & { [REGISTERED]?: Set<string> };

interface Relink {
  names: Set<string>;
  colors: string;
  rings: string;
  states: boolean;
}

const relinks = new WeakMap<Document, Relink | null>();

function register (view: RegistryHost, [name, syntax, initial]: Relinked): boolean {
  const owned = (view[REGISTERED] ??= new Set());

  // Legacy first, so a page that registered a --jelly-* name leaves the canonical one untouched
  return ['jelly', 'droplet'].every((prefix) => {
    const property = `--${prefix}-${name}`;

    if (owned.has(property)) {
      return true;
    }

    try {
      view.CSS.registerProperty({ name: property, syntax, inherits: true, initialValue: initial });
      owned.add(property);
      return true;
    } catch {
      // Registered elsewhere first
      return false;
    }
  });
}

const pair = ([name]: Relinked): string => `--jelly-${name}: var(--droplet-${name}); --droplet-${name}: var(--jelly-${name});`;

// null when styles can't be read yet (Firefox computes nothing in a display: none iframe)
function probe (doc: Document, view: Window, [name]: Relinked): boolean | null {
  const outer = doc.createElementNS('http://www.w3.org/1999/xhtml', 'i') as HTMLElement;
  const inner = doc.createElementNS('http://www.w3.org/1999/xhtml', 'i') as HTMLElement;
  const read  = (el: Element): string => view.getComputedStyle(el).getPropertyValue(`--droplet-${name}`).trim();

  outer.style.cssText = `display: none; --droplet-${name}: rgb(1, 2, 3)`;
  inner.style.cssText = pair([name, '', '']);
  outer.append(inner);

  try {
    doc.documentElement.append(outer);

    return read(outer) === 'rgb(1, 2, 3)' ? read(inner) === 'rgb(1, 2, 3)' : null;
  } catch {
    return null;
  } finally {
    outer.remove();
  }
}

// Null where registration or the cycle fallback is missing, since a relink would then erase tokens.
// An unreadable probe isn't cached, so a later call retries; each probe forces one style flush.
export function relinkFor (doc: Document): Relink | null {
  if (relinks.has(doc)) {
    return relinks.get(doc)!;
  }

  const view = doc.defaultView as (Window & RegistryHost) | null;

  if (!view || !doc.documentElement) {
    return null;
  }

  let result: Relink | null = null;

  if (typeof view.CSS?.registerProperty === 'function') {
    const colors = COLORS.filter((token) => register(view, token));
    const rings  = RINGS.filter((token) => register(view, token));
    const first  = colors.find(([name]) => name !== 'color-shadow');
    const works  = first ? probe(doc, view, first) : false;

    if (works === null) {
      return null;
    }

    if (works) {
      result = {
        names:  new Set([...colors, ...rings].flatMap(([name]) => [`--droplet-${name}`, `--jelly-${name}`])),
        colors: colors.map(pair).join(' '),
        rings:  rings.map(pair).join(' '),
        states: view.CSS.supports('selector(:state(droplet-scope))'),
      };
    }
  }

  relinks.set(doc, result);
  installRelink(doc);

  return result;
}

// A document rule never reaches a host inside another shadow tree, so library hosts carry the relink too
export function hostRelink (doc: Document): string {
  const relink = relinkFor(doc);

  return relink ? `:host { ${relink.colors} ${relink.rings} }` : '';
}

// An unnamed layer prepended to <head> sorts below every named one, droplet included.
// droplet-scope mirrors the custom state DropletTheme sets, since a document rule beats its :host tokens.
export function installRelink (doc: Document): void {
  const relink = relinks.get(doc) ?? relinkFor(doc);

  if (!relink || !doc.head || doc.querySelector('style[data-droplet-relink]')) {
    return;
  }

  const sheet = doc.createElement('style');

  sheet.setAttribute('data-droplet-relink', '');
  sheet.textContent = `@layer {
  ${relink.states ? `:where(:root *:not(:state(droplet-scope))) { ${relink.colors} }` : ''}
  :where(:root *) { ${relink.rings} }
}`;

  doc.head.prepend(sheet);
}
