import { isDeclared, watchMeasure } from '../../light/index.js';
import type { Light } from '../../light/index.js';
import type { RGB } from '../../utilities/color.js';
import { pageBehind } from './behind.js';
import { fillOver, settleInk, stepInk } from './fill.js';
import type { GlassInkState } from './fill.js';
import { lightBehind } from './paint.js';
import type { KeyLight } from './paint.js';
import { GLASS_FIELDS } from './record.js';
import type { GlassInk, GlassRecord } from './record.js';
import { backdropBehind, lensDrawn, outlineChanged, outlineCovered } from './registry.js';
import type { GlassLook, Outline } from './outline.js';

const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [1, 1, 1];

// ms between the page reads an active surface owes
const PAGE_EVERY = 1000;

/** A flat color over the bounds, sRGB 0–1 with alpha last, such as a modal's scrim. */
export type Veil = [number, number, number, number];

// In-flow readers per document; a background transition's end color reaches them through one listener
const inFlow = new WeakMap<Document, { readers: Set<GlassReader>; onEnd: (event: Event) => void }>();

function joinInFlow (reader: GlassReader): void {
  const doc = reader.host.ownerDocument;
  let group = inFlow.get(doc);

  if (!group) {
    const readers = new Set<GlassReader>();
    const onEnd = (event: Event): void => {
      if ((event as TransitionEvent).propertyName !== 'background-color') return;

      for (const each of readers) each.owePage();
    };

    group = { readers, onEnd };
    inFlow.set(doc, group);
    doc.addEventListener('transitionend', onEnd, true);
  }

  group.readers.add(reader);
}

function leaveInFlow (reader: GlassReader, doc: Document): void {
  const group = inFlow.get(doc);

  if (!group?.readers.delete(reader) || group.readers.size > 0) return;

  doc.removeEventListener('transitionend', group.onEnd, true);
  inFlow.delete(doc);
}

// Mirrors tinted() in shader/glsl.ts; sRGB-encoded, clamped as the lens's output is
export function tinted (look: GlassLook, c: number, ch: number): number {
  const { glass, tint } = look;
  const w = Math.min(1, Math.max(0, glass.tint * 0.8 + glass.body));
  const v = c * (1 - w) + tint[ch]! * w;

  return Math.min(1, Math.max(0, v)) || 0;
}

// Looks written since their last notice
const owed = new WeakSet<GlassLook>();

/* The look's record, tone, and protection, written before the bounds are read, since a drawn lens tints them */
export function lookBase (outline: Outline, glass: Readonly<GlassRecord>, tone: RGB, protect: boolean): GlassLook {
  let look = outline.look;

  if (!look) {
    look = outline.look = { glass, tint: [tone[0], tone[1], tone[2]], protect, dirX: 0, dirY: 0, dirZ: 1, color: [1, 1, 1], power: 0, ambient: 0, declared: false, guard: false, ink: null, gain: 1 };
    owed.add(look);
    return look;
  }

  // A refresh builds a new record each time, so only a changed value is news
  if (look.glass !== glass && !sameGlass(look.glass, glass)) owed.add(look);

  look.glass = glass;

  if (look.protect !== protect || look.tint[0] !== tone[0] || look.tint[1] !== tone[1] || look.tint[2] !== tone[2]) {
    look.protect = protect;
    look.tint[0] = tone[0];
    look.tint[1] = tone[1];
    look.tint[2] = tone[2];
    owed.add(look);
  }

  return look;
}

/* Writes the look's light, ink, guard, and gain; calls outlineChanged() once when any field moved */
export function lookLight (outline: Outline, key: Readonly<KeyLight>, gain: number, declared: boolean, guard: boolean, ink: GlassInk): void {
  const look = outline.look;

  if (!look) return;

  if (look.dirX !== key.dirX || look.dirY !== key.dirY || look.dirZ !== key.dirZ || look.power !== key.power || look.ambient !== key.ambient || look.gain !== gain
    || look.declared !== declared || look.guard !== guard || look.ink !== ink
    || look.color[0] !== key.color[0] || look.color[1] !== key.color[1] || look.color[2] !== key.color[2]) {
    look.dirX = key.dirX;
    look.dirY = key.dirY;
    look.dirZ = key.dirZ;
    look.power = key.power;
    look.ambient = key.ambient;
    look.gain = gain;
    look.declared = declared;
    look.guard = guard;
    look.ink = ink;
    look.color[0] = key.color[0];
    look.color[1] = key.color[1];
    look.color[2] = key.color[2];
    owed.add(look);
  }

  noticeLook(outline, look);
}

export function noticeLook (outline: Outline, look: GlassLook): void {
  if (owed.delete(look)) outlineChanged(outline);
}

function sameGlass (a: Readonly<GlassRecord>, b: Readonly<GlassRecord>): boolean {
  return a.ink === b.ink && GLASS_FIELDS.every((field) => a[field] === b[field]);
}

/* Call before unpublishing the outline, so the backdrop hears of it */
export function dropLook (outline: Outline): void {
  if (!outline.look) return;

  owed.delete(outline.look);
  outline.look = null;
  outlineChanged(outline);
}

/** One surface's ink and fill; an `epoch` behind the reader's settles on the next step, with no easing. */
export interface InkPart {
  tone: RGB;
  state: GlassInkState;
  epoch: number;
  // The last step's ink needs more than the fill's floor against the bounds
  needs?: boolean;
}

/** What is behind a glass host and its inks: the page read, the bounds rule, and settle or step. Canvas and plain glass share it. */
export class GlassReader {

  // Rises when held ink and fill state stops meaning anything: a new preset or floor, a new page read, or contrast
  epoch = 0;

  darkest: RGB = BLACK;
  brightest: RGB = WHITE;
  // Set per paint by a canvas host whose body floats over the page, which reads as floating
  lifted = false;
  // The last bounds came from a backdrop's report
  reported = false;

  /* `wake` asks the host for a step; `extra` runs first in each of the host's measure phases. A `floating` host reads no page, report, or light: it takes black to white */
  constructor (readonly host: Element, private readonly wake: () => void, private readonly extra?: () => void, readonly floating = false) {
    this.doc = host.ownerDocument;
    this.measure = watchMeasure(this.doc, this.onMeasure);
    this.view = this.doc.defaultView;

    if (floating) return;

    this.view?.addEventListener('droplet-theme-change', this.onTheme);
    joinInFlow(this);
    this.owePage();
  }

  owePage (): void {
    if (this.floating) return;

    this.pageOwed = true;
    this.pageAt = performance.now();
    this.measure.queue();
  }

  /* A background can change with no resize or theme event, so an active host reads it again */
  pageDue (now: number): void {
    if (now - this.pageAt >= PAGE_EVERY) this.owePage();
  }

  queueMeasure (): void {
    this.measure.queue();
  }

  /* A registered backdrop's report stands alone, and its absence is the widest spread; otherwise every known source widens the bounds. `veil` composites over either */
  behind (lights: readonly Light[] | null, outline: Outline | undefined, veil: Veil | null = null): void {
    if (lights !== this.lightsSeen) {
      this.lightsSeen = lights;
      this.lit = isDeclared(lights) && lights!.length > 0;

      if (this.lit) lightBehind(lights!, this.litDark, this.litBright);
    }

    let darkest: RGB   = BLACK;
    let brightest: RGB = WHITE;

    // A floating panel sits over page content that no backdrop report describes
    this.reported = !this.floating && !this.lifted && outline !== undefined && backdropBehind(outline, this.drawnDark, this.drawnBright);

    if (this.reported) {
      const look = outline!.look;

      // Behind the fill of a drawn lens is the lens's output, which tints the report
      if (look && lensDrawn(outline!)) {
        for (let c = 0; c < 3; c++) {
          this.drawnDark[c] = tinted(look, this.drawnDark[c]!, c);
          this.drawnBright[c] = tinted(look, this.drawnBright[c]!, c);
        }
      }

      darkest = this.drawnDark;
      brightest = this.drawnBright;
    } else if (outline !== undefined && outlineCovered(outline)) {
      // As reflatten() in registry.ts: the page color says nothing about the canvas over it
    } else if (this.floating || this.lifted) {
      // Nor do lights
    } else if (this.estimate()) {
      darkest = this.estimated.darkest;
      brightest = this.estimated.brightest;
    }

    // The scrim lies between the panel and any source, a backdrop's canvas included; sRGB-encoded source-over, as the browser blends it
    if (veil) {
      const a = veil[3];

      for (let c = 0; c < 3; c++) {
        this.veiledDark[c] = darkest[c]! * (1 - a) + veil[c]! * a;
        this.veiledBright[c] = brightest[c]! * (1 - a) + veil[c]! * a;
      }

      darkest = this.veiledDark;
      brightest = this.veiledBright;
    }

    this.darkest = darkest;
    this.brightest = brightest;
  }

  /* Settles or eases `part` against the last behind() bounds; true while its fill is short of its target */
  step (record: Readonly<GlassRecord>, part: InkPart, dtSeconds: number, protect: boolean): boolean {
    const { darkest, brightest } = this;

    if (part.epoch !== this.epoch) {
      settleInk(record, part.tone, darkest, brightest, part.state, protect);
      part.epoch = this.epoch;
    } else {
      stepInk(record, part.tone, darkest, brightest, part.state, dtSeconds, protect);
    }

    const floor  = Math.min(1, Math.max(0, record.fill));
    const target = protect ? fillOver({ ink: part.state.ink, fill: floor }, part.tone, part.state.ink === 'light' ? brightest : darkest) : floor;

    part.needs = target > floor;

    return Math.abs(part.state.fill - target) > 1e-4;
  }

  remove (): void {
    this.measure.remove();
    this.view?.removeEventListener('droplet-theme-change', this.onTheme);
    leaveInFlow(this, this.doc);
  }

  private lightsSeen: readonly Light[] | null | undefined = undefined;
  private lit = false;
  private litDark: [number, number, number] = [0, 0, 0];
  private litBright: [number, number, number] = [1, 1, 1];
  private drawnDark: [number, number, number] = [0, 0, 0];
  private drawnBright: [number, number, number] = [1, 1, 1];
  private bothDark: [number, number, number] = [0, 0, 0];
  private bothBright: [number, number, number] = [1, 1, 1];
  private veiledDark: [number, number, number] = [0, 0, 0];
  private veiledBright: [number, number, number] = [1, 1, 1];

  /** The bounds the page and lights give, as for a host with no backdrop; false when neither is known. Fills `estimated` */
  estimate (): boolean {
    const out = this.estimated;

    if (this.lit && this.paged) {
      for (let c = 0; c < 3; c++) {
        this.bothDark[c] = Math.min(this.litDark[c]!, this.page[c]!);
        this.bothBright[c] = Math.max(this.litBright[c]!, this.page[c]!);
      }

      out.darkest = this.bothDark;
      out.brightest = this.bothBright;
    } else if (this.lit) {
      out.darkest = this.litDark;
      out.brightest = this.litBright;
    } else if (this.paged) {
      out.darkest = out.brightest = this.page;
    } else return false;

    return true;
  }

  readonly estimated: { darkest: RGB; brightest: RGB } = { darkest: BLACK, brightest: WHITE };

  // The flat page color behind the host, read in the measure phase
  private page: [number, number, number] = [0, 0, 0];
  private paged = false;
  private pageOwed = false;
  private pageAt = -Infinity;
  private measure: { queue (): void; remove (): void };
  private doc: Document;
  private view: Window | null;

  private onTheme = (): void => this.owePage();

  private onMeasure = (): void => {
    if (!this.host.isConnected) return;

    this.extra?.();

    if (!this.pageOwed) return;

    this.pageOwed = false;

    const [r, g, b] = this.page;
    const paged     = pageBehind(this.host, this.page);

    if (paged !== this.paged || (paged && (r !== this.page[0] || g !== this.page[1] || b !== this.page[2]))) {
      this.paged = paged;
      this.epoch++;
      this.wake();
    }
  };

}
