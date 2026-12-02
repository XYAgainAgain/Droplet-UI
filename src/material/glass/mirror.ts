import { engine } from '../../core/engine.js';
import type { AfterFrameHandle } from '../../core/engine.js';
import type { MapImage } from './map.js';

/** Marks an element that glass in Firefox paints and bends. It takes no value. */
export const GLASS_SOURCE_ATTRIBUTE = 'data-droplet-glass-source';

const MAX_SOURCES = 2;

const SVG_NS = 'http://www.w3.org/2000/svg';
const SELECTOR = `[${GLASS_SOURCE_ATTRIBUTE}]`;

export interface MirrorHost {
  readonly el: HTMLElement;
  // From no painted source to some, or back
  sourcesChanged (): void;
}

type MozDocument = Document & { mozSetImageElement?: (name: string, element: Element | null) => void };

interface Watch {
  readonly doc: MozDocument;
  readonly mirrors: Set<Mirror>;
  readonly sources: Set<Element>;
  readonly names: Map<Element, string>;
  observer: MutationObserver | null;
  sized: ResizeObserver | null;
  scrolling: boolean;
  ticker: AfterFrameHandle | null;
  // null after the set changes
  ordered: Element[] | null;
  prune: boolean;
  onScroll: () => void;
}

const watches = new WeakMap<Document, Watch>();
let named = 0;
let filters = 0;

function watchOf (doc: Document): Watch {
  let watch = watches.get(doc);

  if (watch) return watch;

  const made: Watch = { doc, mirrors: new Set(), sources: new Set(), names: new Map(), observer: null, sized: null, scrolling: false, ticker: null, ordered: null, prune: false, onScroll: () => aimAll(made) };
  const Observer = doc.defaultView?.MutationObserver;

  if (Observer) {
    made.observer = new Observer((records) => noticeMarks(made, records));
    made.observer.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: [GLASS_SOURCE_ATTRIBUTE] });
  }

  for (const el of doc.querySelectorAll(SELECTOR)) made.sources.add(el);

  watches.set(doc, made);
  syncListeners(made);

  return made;
}

function endWatch (watch: Watch): void {
  watch.observer?.disconnect();
  watch.observer = null;

  for (const el of [...watch.sources]) forget(watch, el);

  syncListeners(watch);
  watch.ticker?.remove();
  watch.ticker = null;
  watches.delete(watch.doc);
}

// One added subtree costs a matches() and a querySelectorAll() over that subtree; a removal is checked once per frame
function noticeMarks (watch: Watch, records: MutationRecord[]): void {
  let changed = false;

  for (const record of records) {
    if (record.type === 'attributes') {
      const el = record.target as Element;

      if (el.hasAttribute(GLASS_SOURCE_ATTRIBUTE) && el.isConnected) changed = add(watch, el) || changed;
      else if (watch.sources.has(el)) {
        forget(watch, el);
        changed = true;
      }

      continue;
    }

    for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;

      const el = node as Element;

      if (el.matches(SELECTOR)) changed = add(watch, el) || changed;
      for (const inner of el.querySelectorAll(SELECTOR)) changed = add(watch, inner) || changed;
    }

    if (record.removedNodes.length > 0 && watch.sources.size > 0) watch.prune = true;
  }

  if (watch.prune) changed = true;
  if (changed) {
    syncListeners(watch);
    aimAll(watch);
  }
}

function add (watch: Watch, el: Element): boolean {
  if (!el.isConnected) return false;

  // A known source in an added subtree moved in the tree, which changes the paint order
  watch.ordered = null;

  if (watch.sources.has(el)) return true;

  watch.sources.add(el);
  watch.sized?.observe(el);

  return true;
}

function forget (watch: Watch, el: Element): void {
  const name = watch.names.get(el);

  if (name) watch.doc.mozSetImageElement?.(name, null);

  watch.names.delete(el);
  watch.sources.delete(el);
  watch.sized?.unobserve(el);
  watch.ordered = null;
}

// The scroll listener and the source ResizeObserver live only while a mirror has a source to find
function syncListeners (watch: Watch): void {
  const live = watch.mirrors.size > 0 && watch.sources.size > 0;
  const view = watch.doc.defaultView;

  if (live !== watch.scrolling) {
    watch.scrolling = live;

    if (live) {
      watch.doc.addEventListener('scroll', watch.onScroll, { capture: true, passive: true });
      view?.addEventListener('resize', watch.onScroll, { passive: true });
    } else {
      watch.doc.removeEventListener('scroll', watch.onScroll, { capture: true });
      view?.removeEventListener('resize', watch.onScroll);
    }
  }

  if (!live) {
    watch.sized?.disconnect();
    watch.sized = null;
    return;
  }

  if (!watch.sized) {
    const Observer = view?.ResizeObserver;

    if (!Observer) return;

    watch.sized = new Observer(() => aimAll(watch));

    for (const mirror of watch.mirrors) watch.sized.observe(mirror.host.el);
    for (const el of watch.sources) watch.sized.observe(el);
  }
}

function aimAll (watch: Watch): void {
  for (const mirror of watch.mirrors) mirror.aimed = false;

  wake(watch);
}

function wake (watch: Watch): void {
  if (watch.sources.size === 0 && !watch.prune && ![...watch.mirrors].some((mirror) => mirror.wanted)) return;

  (watch.ticker ??= engine.afterFrame(() => step(watch))).request();
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Every box is read before any mirror writes, once per frame for the whole document
function step (watch: Watch): boolean {
  watch.ticker?.remove();
  watch.ticker = null;

  if (watch.prune) {
    watch.prune = false;

    for (const el of [...watch.sources]) if (!el.isConnected) forget(watch, el);

    syncListeners(watch);
  }

  const ordered = watch.ordered ??= [...watch.sources].sort((a, b) => a.compareDocumentPosition(b) & 4 ? -1 : 1);
  const boxes = new Map<Element, Box | null>();
  const plans: Array<[Mirror, Element[], Box[], number, number, number, number]> = [];
  const moved: Mirror[] = [];

  for (const mirror of watch.mirrors) {
    if (mirror.aimed) continue;

    mirror.aimed = true;

    if (ordered.length === 0) {
      plans.push([mirror, [], [], 0, 0, 0, 0]);
      continue;
    }

    const layer = mirror.host.el;
    const rect = layer.getBoundingClientRect();
    const last = mirror.last;

    // A moved layer may be animating, which nothing else reports. Not `> 0.1`: the first aim's NaN counts as a move
    if (!(Math.abs(rect.left - last.left) + Math.abs(rect.top - last.top) + Math.abs(rect.width - last.width) + Math.abs(rect.height - last.height) <= 0.1)) {
      last.left = rect.left;
      last.top = rect.top;
      last.width = rect.width;
      last.height = rect.height;
      moved.push(mirror);
    }

    const kx = layer.offsetWidth > 0 ? rect.width / layer.offsetWidth : 0;
    const ky = layer.offsetHeight > 0 ? rect.height / layer.offsetHeight : 0;
    const chosen: Element[] = [];
    const placed: Box[] = [];

    if (kx > 0 && ky > 0) {
      const above = ancestors(layer);

      for (const el of ordered) {
        if (above.has(el)) continue;

        let box = boxes.get(el);

        if (box === undefined) {
          const r = el.getBoundingClientRect();

          box = r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
          boxes.set(el, box);
        }

        if (!box || box.left >= rect.right || box.left + box.width <= rect.left || box.top >= rect.bottom || box.top + box.height <= rect.top) continue;

        chosen.push(el);
        placed.push(box);
      }
    }

    // The picture's origin is the layer's padding box, inside any border on the part
    plans.push([mirror, chosen.slice(-MAX_SOURCES), placed.slice(-MAX_SOURCES), rect.left + layer.clientLeft * kx, rect.top + layer.clientTop * ky, kx, ky]);
  }

  for (const [mirror, chosen, placed, left, top, kx, ky] of plans) mirror.paint(chosen, placed, left, top, kx, ky);

  if (moved.length > 0) {
    for (const mirror of moved) mirror.aimed = false;

    wake(watch);
  }

  return false;
}

// A source that holds the layer would paint a picture of itself, which paints nothing
function ancestors (el: Element): Set<Node> {
  const out = new Set<Node>();
  let node: Node | null = el.parentNode;

  while (node) {
    out.add(node);
    node = node.nodeType === 11 ? (node as ShadowRoot).host ?? null : node.parentNode;
  }

  return out;
}

const sameList = (a: readonly Element[], b: readonly Element[]): boolean => a.length === b.length && a.every((el, i) => el === b[i]);

/** Paints the marked elements under one glass layer inside it, bent by the layer's map. Gecko only. */
export class Mirror {

  // False until the next frame aims it
  aimed = false;
  // The layer's box at the last aim, viewport px
  readonly last: Box = { left: Number.NaN, top: Number.NaN, width: Number.NaN, height: Number.NaN };

  constructor (readonly host: MirrorHost, doc: Document) {
    this.watch = watchOf(doc);
    this.watch.mirrors.add(this);
    this.watch.sized?.observe(host.el);
    syncListeners(this.watch);
    wake(this.watch);
  }

  /* True while at least one source overlaps the layer */
  get wanted (): boolean {
    return this.sources.length > 0;
  }

  get painted (): boolean {
    return this.picture !== null;
  }

  aim (): void {
    if (!this.aimed) return;

    this.aimed = false;
    wake(this.watch);
  }

  setMap (image: MapImage | null): void {
    if (image === this.image) return;

    this.image = image;
    this.build();
  }

  setBlur (blur: string): void {
    if (blur === this.blur) return;

    this.blur = blur;
    if (this.picture) this.picture.style.filter = this.filterText();
  }

  dispose (): void {
    this.sources = [];
    this.image = null;
    this.build();
    this.watch.mirrors.delete(this);
    this.watch.sized?.unobserve(this.host.el);

    if (this.watch.mirrors.size === 0) endWatch(this.watch);
    else syncListeners(this.watch);
  }

  /* Boxes and the picture's origin (`left`, `top`) are viewport px; `kx` and `ky` turn them into the layer's px */
  paint (chosen: Element[], boxes: Box[], left: number, top: number, kx: number, ky: number): void {
    const had = this.sources.length > 0;
    let images = '';
    let places = '';
    let sizes = '';

    if (!sameList(chosen, this.sources)) this.sources = chosen;

    for (let i = chosen.length - 1; i >= 0; i--) {
      const box = boxes[i]!;
      const sep = images ? ', ' : '';

      images += `${sep}-moz-element(#${this.nameOf(chosen[i]!)})`;
      places += `${sep}${(box.left - left) / kx}px ${(box.top - top) / ky}px`;
      sizes += `${sep}${box.width / kx}px ${box.height / ky}px`;
    }

    this.background = [images, places, sizes];

    if (had !== chosen.length > 0) this.host.sourcesChanged();
    this.build();
  }

  private readonly watch: Watch;
  private sources: Element[] = [];
  private image: MapImage | null = null;
  private blur = '0px';
  private background: [string, string, string] = ['', '', ''];
  private picture: HTMLDivElement | null = null;
  // Rounds the picture's corners in a panel layer, whose border-radius clips no child
  private frame: HTMLDivElement | null = null;
  private svg: SVGSVGElement | null = null;
  private filterId = '';
  private drawn = ['', '', ''];

  private nameOf (el: Element): string {
    let name = this.watch.names.get(el);

    if (!name) {
      name = `droplet-glass-source-${++named}`;
      this.watch.names.set(el, name);
      // A name, not an id, so the page's element stays as the page wrote it
      this.watch.doc.mozSetImageElement?.(name, el);
    }

    return name;
  }

  private filterText (): string {
    return `url(#${this.filterId}) blur(${this.blur})`;
  }

  private build (): void {
    const image = this.image;

    if (!image || this.sources.length === 0) {
      this.frame?.remove();
      this.svg?.remove();
      this.frame = null;
      this.picture = null;
      this.svg = null;
      this.drawn = ['', '', ''];
      return;
    }

    const doc = this.host.el.ownerDocument;

    if (!this.svg) {
      this.filterId = `droplet-glass-mirror-${++filters}`;
      this.svg = doc.createElementNS(SVG_NS, 'svg');
      this.svg.setAttribute('width', '0');
      this.svg.setAttribute('height', '0');
      this.svg.setAttribute('aria-hidden', 'true');
      this.svg.style.position = 'absolute';

      const filter = doc.createElementNS(SVG_NS, 'filter');

      // The filter sits in the picture's tree: a data: URL filter in Gecko loads no feImage
      for (const [key, value] of [['id', this.filterId], ['x', '0'], ['y', '0'], ['width', '1'], ['height', '1'], ['primitiveUnits', 'userSpaceOnUse'], ['color-interpolation-filters', 'sRGB']]) filter.setAttribute(key!, value!);

      filter.append(doc.createElementNS(SVG_NS, 'feImage'), doc.createElementNS(SVG_NS, 'feDisplacementMap'));
      this.svg.append(filter);
    }

    const [feImage, displace] = this.svg.firstElementChild!.children as unknown as [SVGElement, SVGElement];

    if (feImage.getAttribute('href') !== image.png) {
      feImage.setAttribute('href', image.png);
      feImage.setAttribute('preserveAspectRatio', 'none');
      feImage.setAttribute('result', 'map');

      for (const [key, value] of [['in', 'SourceGraphic'], ['in2', 'map'], ['xChannelSelector', 'R'], ['yChannelSelector', 'G']]) displace.setAttribute(key!, value!);
    }

    // Outside the href check: a strength change scales the push and can leave the map's bytes as they were
    const scale = image.scale.toFixed(2);

    if (displace.getAttribute('scale') !== scale) displace.setAttribute('scale', scale);

    if (!this.picture) {
      this.frame = doc.createElement('div');
      this.frame.style.cssText = 'position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none';
      this.picture = doc.createElement('div');
      this.picture.style.cssText = 'position:absolute;inset:0;background-repeat:no-repeat';
      this.picture.style.filter = this.filterText();
      this.frame.append(this.picture);
      this.host.el.append(this.svg, this.frame);
    }

    this.dress(this.picture);
  }

  private dress (picture: HTMLDivElement): void {
    const [images, places, sizes] = this.background;
    const drawn = this.drawn;

    if (images !== drawn[0]) picture.style.backgroundImage = drawn[0] = images;
    if (places !== drawn[1]) picture.style.backgroundPosition = drawn[1] = places;
    if (sizes !== drawn[2]) picture.style.backgroundSize = drawn[2] = sizes;
  }

}

/** What one document's watcher holds, for tests. */
export function mirrorWatch (doc: Document): { sources: number; mirrors: number; observing: boolean; scrolling: boolean; sizing: boolean } | null {
  const watch = watches.get(doc);

  return watch ? { sources: watch.sources.size, mirrors: watch.mirrors.size, observing: watch.observer !== null, scrolling: watch.scrolling, sizing: watch.sized !== null } : null;
}
