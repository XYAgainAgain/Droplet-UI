import type { RGB } from '../../utilities/color.js';
import { INK_HYSTERESIS, passesBare, shadeAlpha } from './fill.js';
import { GLOW, GLOW_SPREAD, HALO_COLOR, HALO_INK_PROPERTY, HALO_PROPERTY, INK_COLOR, INK_RGB, TEXT_SHADE_ATTRIBUTE } from './ink.js';
import type { Outline } from './outline.js';
import { lensDrawn, outlineBacked, outlineChanged, textBehind } from './registry.js';
import { tinted } from './reader.js';
import type { GlassInk } from './record.js';

/** Set on an element inside a glass host whose text takes another ink than it would inherit, and on a nested host whose label sits on the glass. */
export const TEXT_INK_ATTRIBUTE = 'data-droplet-ink';

// 0–1, inline on a glowing element: the alpha of each shadow in GLOW
const SHADE_PROPERTY = '--droplet-shade';

// Coverage per second; a glow rises at once and falls this slowly, so specks drifting past cannot make it pulse
const SHADE_FALL = 0.3;

// Coverage per second a glow with no report rises at; it drops to its target at once, since it rests on no reading
const SHADE_EASE = 0.4;

// ms an element keeps its ink and glow after its report goes, as when a lens drops to a canvas tier for a moment
const SHADE_HOLD = 1500;

// The least coverage one GLOW set gives within 2 px of a glyph at alpha 0, 1/4, 1/2, 3/4, and 1: the lowest of
// Chromium, Firefox, and WebKit over Providence Sans at 12.5–60 px, less a tenth
const GLOW_COVER = [0, 0.06, 0.12, 0.17, 0.23];
const GLOW_SETS = 4;

// Coverage cap with no report: the backdrop is unknown, so the text may sit under its ratio for a moment
const GENTLE = 0.2;

const shadow = (sets: number): string => Array.from({ length: sets }, () => GLOW).join(', ');

// Zero specificity, so any author color or shadow on the element wins. An empty nest toggle drops the glow in a nested host
const SHEET = [
  ...(Object.keys(INK_COLOR) as GlassInk[]).map((ink) => `:where([${TEXT_INK_ATTRIBUTE}="${ink}"]) { color: ${INK_COLOR[ink]}; --droplet-label: ${INK_COLOR[ink]}; --jelly-label: ${INK_COLOR[ink]}; ${HALO_INK_PROPERTY}: ${HALO_COLOR[ink]}; }`),
  `:where([${TEXT_SHADE_ATTRIBUTE}="none"]) { text-shadow: none; }`,
  ...(Object.keys(INK_COLOR) as GlassInk[]).flatMap((ink) => Array.from({ length: GLOW_SETS }, (_, i) => `:where([${TEXT_SHADE_ATTRIBUTE}="${ink} ${i + 1}"]) { ${HALO_PROPERTY}: color-mix(in srgb, ${HALO_COLOR[ink]} calc(var(${SHADE_PROPERTY}, 0) * 100%), transparent); --droplet-halo-nest: ; text-shadow: ${shadow(i + 1)}; }`)),
].join('\n');

const sheets = new WeakMap<Document, CSSStyleSheet>();
const installed = new WeakSet<Document | ShadowRoot>();

function install (root: Document | ShadowRoot): void {
  if (installed.has(root)) return;

  const doc = root.nodeType === 9 ? root as Document : root.ownerDocument!;
  const View = doc.defaultView;

  if (!View) return;

  let sheet = sheets.get(doc);

  if (!sheet) {
    sheet = new View.CSSStyleSheet();
    sheet.replaceSync(SHEET);
    sheets.set(doc, sheet);
  }

  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  installed.add(root);
}

const sameRgb = (css: string, rgb: RGB): boolean => {
  const m = css.match(/[\d.]+/g);

  return !!m && m.length >= 3 && [0, 1, 2].every((i) => Math.abs(Number(m[i]) - Math.round(rgb[i]! * 255)) < 1);
};

function alphaFor (cover: number): number {
  for (let i = 1; i < GLOW_COVER.length; i++) {
    if (cover <= GLOW_COVER[i]!) return (i - 1 + (cover - GLOW_COVER[i - 1]!) / (GLOW_COVER[i]! - GLOW_COVER[i - 1]!)) / (GLOW_COVER.length - 1);
  }

  return 1;
}

// px of font size: below the first, one set at most, and below the second, two; the spread is full from the second
const GLOW_SIZES = [14, 20];

/* The fewest GLOW sets, up to `most`, and their alpha, whose stack covers `need` 2 px from every glyph at full spread; [0, 0] for none */
function glow (need: number, most = GLOW_SETS): [number, number] {
  if (!(need > 0)) return [0, 0];

  for (let sets = 1; sets <= most; sets++) {
    // Identical sets stack: what one leaves uncovered, the next covers again
    const per = 1 - (1 - need) ** (1 / sets);

    if (per <= GLOW_COVER.at(-1)!) return [sets, alphaFor(per)];
  }

  return [most, 1];
}

const dark: [number, number, number] = [0, 0, 0];
const bright: [number, number, number] = [1, 1, 1];
const lowest: [number, number, number] = [0, 0, 0];
const highest: [number, number, number] = [1, 1, 1];
const typDark: [number, number, number] = [0, 0, 0];
const typBright: [number, number, number] = [1, 1, 1];

/** What a host knows with no report: the page and light bounds, as GlassReader.estimate() gives them. */
export interface TextEstimate {
  estimate (): boolean;
  readonly estimated: { readonly darkest: RGB; readonly brightest: RGB };
}

/** Per element over one glass body: the other ink where it passes with no help over the typical backdrop behind that element's text and the host's ink does not, then the least glow that holds the chosen ink over the extremes. */
export class TextInks {
  // The attribute this body wrote, and the ink each element's text takes
  private written = new Map<Element, GlassInk>();
  private chosen = new Map<Element, GlassInk>();
  // The coverage each glow aims at, which falls slowly, and every element holding a glow attribute
  private shades = new Map<Element, number>();
  private marked = new Set<Element>();
  private seen = new Map<Element, number>();
  // The color an author rule gave an element, while it shows
  private authoredAs = new Map<Element, string>();
  private time = 0;
  private dt = 0;
  private covered = false;
  // Set by target() for the next shade(): the goal rests on no report
  private unreported = false;
  // When the earliest hold ends, and the timer that wakes the host then, since a still host paints no frame to see it
  private deadline = Infinity;
  private waking = Infinity;
  private timer = 0;

  /* `root` glows for text that keeps the body's ink: the host, the panel around a body's canvas, or null for none */
  constructor (readonly host: HTMLElement, readonly root: HTMLElement | null) {}

  /* Writes each element's ink and glow from the backdrop reported behind its text boxes; true while a glow moves */
  update (outline: Outline, tone: RGB, ink: GlassInk, floor: number, known: TextEstimate, now: number): boolean {
    const rival: GlassInk = ink === 'light' ? 'dark' : 'light';
    const order: Element[] = [];
    let hostText = false;
    let falling = false;

    this.dt = this.time > 0 ? Math.min(0.1, Math.max(0, (now - this.time) / 1000)) : 0;
    this.time = now;
    this.covered = outlineBacked(outline);
    this.deadline = Infinity;

    for (const el of outline.textEls) {
      if (el && this.eligible(el)) {
        if (!order.includes(el)) order.push(el);
      } else hostText = true;
    }

    // The root first and then ancestors, since text takes the color and glow of the nearest element with the attribute
    order.sort((a, b) => this.depth(a) - this.depth(b));

    if (this.root) {
      const hosted = (x: Element | null): boolean => !x || !this.eligible(x);
      const large = hostText ? this.behind(outline, hosted) : null;
      const goal = hostText ? this.target(this.root, large !== null, now, known, () => this.need(ink, tone, floor, large ?? this.isLarge(outline, hosted))) : 0;

      falling = this.shade(this.root, ink, goal, this.pxOf(outline, hosted));
    }

    for (const el of order) {
      const nested = el.localName.startsWith('droplet-');
      const inherited = this.inherited(el, ink);

      if (!nested && this.isAuthored(el, inherited)) {
        this.write(outline, el, null, ink);
        this.shades.delete(el);
        this.shade(el, inherited, 0);
        continue;
      }

      const large = this.behind(outline, (x) => x === el);
      const reported = large !== null;
      const holding = !reported && now - (this.seen.get(el) ?? -Infinity) < SHADE_HOLD;
      const backFor = (k: GlassInk): RGB => (k === 'light' ? typBright : typDark);
      let want = holding ? this.chosen.get(el) ?? ink : ink;

      if (reported && (this.chosen.get(el) === rival
        ? passesBare(rival, floor, tone, backFor(rival), 0, large)
        : passesBare(rival, floor, tone, backFor(rival), INK_HYSTERESIS, large) && !passesBare(ink, floor, tone, backFor(ink), 0, large))) want = rival;

      this.chosen.set(el, want);
      // A nested host colors its label from its ink, which the attribute overrides from the page
      this.write(outline, el, nested || want !== inherited ? want : null, ink, want);
      falling = this.shade(el, want, this.target(el, reported, now, known, () => this.need(want, tone, floor, large ?? this.isLarge(outline, (x) => x === el))), this.pxOf(outline, (x) => x === el)) || falling;
    }

    for (const el of this.tracked()) {
      if (el !== this.root && !order.includes(el)) this.drop(outline, el, ink);
    }

    this.wakeAt(now);
    return falling;
  }

  clear (outline: Outline | null): void {
    for (const el of this.tracked()) this.drop(outline, el, 'light');

    this.seen.clear();
    this.time = 0;
    this.deadline = Infinity;
    this.wakeAt(0);
  }

  private tracked (): Set<Element> {
    return new Set([...this.chosen.keys(), ...this.written.keys(), ...this.marked, ...this.seen.keys(), ...this.authoredAs.keys()]);
  }

  private wakeAt (now: number): void {
    if (this.deadline === this.waking) return;

    const view = this.host.ownerDocument.defaultView;

    if (this.timer) view?.clearTimeout(this.timer);

    this.timer = 0;
    this.waking = this.deadline;

    if (this.deadline < Infinity && view) {
      this.timer = view.setTimeout(() => {
        this.timer = 0;
        this.waking = Infinity;
        (this.host as Partial<{ requestFrame (): void }>).requestFrame?.();
      }, Math.max(0, this.deadline - now) + 1);
    }
  }

  // The smallest font size among the boxes `match` picks, CSS px
  private pxOf (outline: Outline, match: (el: Element | null) => boolean): number {
    let px = Infinity;

    for (let j = 0; j < outline.textEls.length; j++) if (match(outline.textEls[j] ?? null)) px = Math.min(px, outline.textPx[j] ?? Infinity);

    return px < Infinity && px > 0 ? px : GLOW_SIZES[1]!;
  }

  private drop (outline: Outline | null, el: Element, ink: GlassInk): void {
    this.write(outline, el, null, ink);
    this.shades.delete(el);
    this.shade(el, null, 0);
    this.seen.delete(el);
    this.authoredAs.delete(el);
  }

  // The coverage to aim at: solved over the report, held a while after it goes, and with none, over the page and lights, gentle under a backdrop
  private target (el: Element, reported: boolean, now: number, known: TextEstimate, solve: () => number): number {
    if (reported) {
      // The first report replaces a gentle glow at once
      if (!this.seen.has(el)) this.shades.set(el, 0);
      this.seen.set(el, now);
      return solve();
    }

    const held = (this.seen.get(el) ?? -Infinity) + SHADE_HOLD;

    if (now < held) {
      this.deadline = Math.min(this.deadline, held);
      return this.shades.get(el) ?? 0;
    }

    this.unreported = true;
    if (!known.estimate()) return this.covered ? GENTLE : 0;

    for (let c = 0; c < 3; c++) {
      lowest[c] = known.estimated.darkest[c]!;
      highest[c] = known.estimated.brightest[c]!;
    }

    return this.covered ? Math.min(GENTLE, solve()) : solve();
  }

  /* Folds the reported extremes and typical bounds behind the boxes `match` picks, through the lens's tint; whether every
     box is large text, or null when any of them has no report */
  private behind (outline: Outline, match: (el: Element | null) => boolean): boolean | null {
    const look = outline.look;
    const drawn = !!look && lensDrawn(outline);
    const els = outline.textEls;
    let large: boolean | null = null;

    lowest.fill(1);
    highest.fill(0);
    typDark.fill(1);
    typBright.fill(0);

    for (let j = 0; j < els.length; j++) {
      if (!match(els[j] ?? null)) continue;
      if (!textBehind(outline, j, dark, bright)) return null;

      large = (large ?? true) && outline.texts[2 + 6 * j + 4] === 1;

      for (let c = 0; c < 3; c++) {
        // Mirrors GlassReader.behind()
        lowest[c] = Math.min(lowest[c]!, drawn ? tinted(look, dark[c]!, c) : dark[c]!);
        highest[c] = Math.max(highest[c]!, drawn ? tinted(look, bright[c]!, c) : bright[c]!);
      }

      textBehind(outline, j, dark, bright, true);

      for (let c = 0; c < 3; c++) {
        typDark[c] = Math.min(typDark[c]!, drawn ? tinted(look, dark[c]!, c) : dark[c]!);
        typBright[c] = Math.max(typBright[c]!, drawn ? tinted(look, bright[c]!, c) : bright[c]!);
      }
    }

    return large;
  }

  private isLarge (outline: Outline, match: (el: Element | null) => boolean): boolean {
    let large = true;

    for (let j = 0; j < outline.textEls.length; j++) if (match(outline.textEls[j] ?? null)) large &&= outline.texts[2 + 6 * j + 4] === 1;

    return large;
  }

  // The coverage `ink`'s glow needs over the extremes, with the glass's fill over them first
  private need (ink: GlassInk, tone: RGB, floor: number, large: boolean): number {
    const back = ink === 'light' ? highest : lowest;

    for (let c = 0; c < 3; c++) back[c] = back[c]! * (1 - floor) + tone[c]! * floor;

    return shadeAlpha(ink, INK_RGB[ink === 'light' ? 'dark' : 'light'], back, large, INK_HYSTERESIS);
  }

  /* `need` carries the margin to rise; true while the glow moves toward it. A new ink starts from none, and a null ink drops
     every mark; with no glow, an element under a glowing one cancels it */
  private shade (el: Element, ink: GlassInk | null, need: number, px = GLOW_SIZES[1]!): boolean {
    const token = el.getAttribute(TEXT_SHADE_ATTRIBUTE);
    const was = ink && token?.startsWith(`${ink} `) ? this.shades.get(el) ?? 0 : 0;
    const goal = ink && need > 0 ? need : 0;
    const next = !ink ? 0 : this.unreported ? (goal < was ? goal : Math.min(goal, was + SHADE_EASE * this.dt))
      : goal >= was ? goal : Math.max(goal, was - SHADE_FALL * this.dt);
    const [sets, alpha] = glow(next, px < GLOW_SIZES[0]! ? 1 : px < GLOW_SIZES[1]! ? 2 : GLOW_SETS);
    const shown = Math.ceil(alpha * 100) / 100;
    const spread = String(Math.round(Math.min(1, Math.max(0.5, px / GLOW_SIZES[1]!)) * 20) / 20);
    const style = (el as HTMLElement).style;

    this.unreported = false;

    const value = sets > 0 ? `${ink} ${sets}` : ink && this.glowsAbove(el) ? 'none' : null;

    if (value === null || value === 'none') {
      this.shades.delete(el);
      style?.removeProperty(SHADE_PROPERTY);
      style?.removeProperty(GLOW_SPREAD);
    } else {
      this.shades.set(el, next);
      if (style?.getPropertyValue(SHADE_PROPERTY) !== String(shown)) style?.setProperty(SHADE_PROPERTY, String(shown));
      if (style?.getPropertyValue(GLOW_SPREAD) !== spread) style?.setProperty(GLOW_SPREAD, spread);
    }

    if (token !== value) {
      if (value) {
        install(el.getRootNode() as Document | ShadowRoot);
        el.setAttribute(TEXT_SHADE_ATTRIBUTE, value);
        this.marked.add(el);
      } else {
        el.removeAttribute(TEXT_SHADE_ATTRIBUTE);
        this.marked.delete(el);
      }
    }

    return next !== goal;
  }

  // Slotted text inherits through the root's slot as well as its parents
  private glowsAbove (el: Element): boolean {
    const glows = (x: Element | null): boolean => !!x && x !== el && (x.getAttribute(TEXT_SHADE_ATTRIBUTE) ?? 'none') !== 'none';

    for (let p = el.parentElement; p; p = p.parentElement) {
      if (glows(p)) return true;
      if (p === this.host) break;
    }

    return glows(this.root);
  }

  // The host's text and its shadow tree take the host's ink; a jelly-* element is never glass
  private eligible (el: Element): boolean {
    return el !== this.host && el.getRootNode() !== this.host.shadowRoot && !el.localName.startsWith('jelly-') && el.isConnected;
  }

  private depth (el: Element): number {
    let n = 0;

    for (let p = el.parentElement; p && p !== this.host; p = p.parentElement) n++;

    return n;
  }

  private inherited (el: Element, ink: GlassInk): GlassInk {
    for (let p = el.parentElement; p && p !== this.host; p = p.parentElement) {
      const k = this.written.get(p);

      if (k) return k;
    }

    return ink;
  }

  /* Read each paint. An author color that matches the ink the text would take shows only once this body's attribute loses
     to it, so that color is kept until it changes */
  private isAuthored (el: Element, inherited: GlassInk): boolean {
    const color = getComputedStyle(el).color;
    const attr = this.written.get(el);
    const authored = attr ? !sameRgb(color, INK_RGB[attr]) : !sameRgb(color, INK_RGB[inherited]) || this.authoredAs.get(el) === color;

    if (authored) this.authoredAs.set(el, color);
    else this.authoredAs.delete(el);

    return authored;
  }

  /* `attr` is the attribute to hold, null for none; `want` is the ink the text takes, which the lens table carries */
  private write (outline: Outline | null, el: Element, attr: GlassInk | null, ink: GlassInk, want: GlassInk = ink): void {
    if ((this.written.get(el) ?? null) !== attr) {
      if (attr) {
        install(el.getRootNode() as Document | ShadowRoot);
        el.setAttribute(TEXT_INK_ATTRIBUTE, attr);
        this.written.set(el, attr);
      } else {
        el.removeAttribute(TEXT_INK_ATTRIBUTE);
        this.written.delete(el);
      }
    }

    if (want === ink && !attr) this.chosen.delete(el);
    // A still backdrop repacks the lens table only when told
    if (outline?.setTextInk(el, want === ink ? 0 : want === 'light' ? 1 : -1)) outlineChanged(outline);
  }
}
