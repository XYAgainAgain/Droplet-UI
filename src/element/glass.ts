import type { DropletBody } from '../core/index.js';
import { anchored, flashGuarded, isDeclared, PLAIN_LIGHTS, surfaceGate } from '../light/index.js';
import type { Light } from '../light/index.js';
import { relightAfter } from '../light/relight.js';
import type { Relightable } from '../light/relight.js';
import { foldLayerTier, GlassLayer, layerWanted } from '../material/glass/css.js';
import type { LayerTier } from '../material/glass/css.js';
import { accentTone, boundTone, LIGHT_CEILING } from '../material/glass/fill.js';
import type { GlassInkState } from '../material/glass/fill.js';
import { HALO_COLOR, HALO_INK_PROPERTY, INK_ATTRIBUTE, INK_COLOR, protects, themeInk } from '../material/glass/ink.js';
import { Outline } from '../material/glass/outline.js';
import { capGain, GLASS_GRID, glassLevels, glassShade, NO_SHEEN, paintGlass, rimShows, ringBounds, shadeKey, sheenOf } from '../material/glass/paint.js';
import type { Sheen, TextHelp } from '../material/glass/paint.js';
import { dropLook, GlassReader, lookBase, lookLight, noticeLook } from '../material/glass/reader.js';
import type { GlassInk, GlassRecord } from '../material/glass/record.js';
import { watchGuard } from '../material/glass/guard.js';
import { chargeGlass, glassStyleChanged, guardMeasures, guardNotch, lensDrawn, outlineChanged, publishesOutline, publishOutline, remeasureOutline, unpublishOutline } from '../material/glass/registry.js';
import { TEXT_HELP } from '../material/glass/shader/glsl.js';
import { lifted as liftedBody } from '../material/glass/top-layer.js';
import { TextInks } from '../material/glass/text-ink.js';
import { flagTier, glassTier, holdTier, joinGlass, leaveGlass, lowerQuality, noticeTier, opaqueReason, surfaceTier } from '../material/glass/tier.js';
import type { GlassMember } from '../material/glass/tier.js';
import { glassShades } from '../material/lit/cache.js';
import type { LitPlace } from '../material/lit/index.js';
import { isLegacy } from '../registry/index.js';
import type { Quality } from '../resolve/index.js';
import type { RGB, RGBA } from '../utilities/color.js';

import { readQuality } from './configure.js';
import type { PointRing } from './painter.js';

// The least fill alpha under an author's color or an accent fill; no backdrop moves it, so it protects nothing
const COLOR_TINT = 0.25;
// Tint each glass level under a body adds in the body's tone, so nested glass reads with depth
const NEST_TINT = 0.2;

/** How a glass surface renders: `lens`, `refract`, `mirror`, `blur`, `tint`, or `opaque`. The `renderingTier` property describes each value. */
export type RenderingTier = 'lens' | 'refract' | 'mirror' | 'blur' | 'tint' | 'opaque';

export interface GlassPaint {
  // null for a track painted outside a body
  body: DropletBody | null;
  ctx: CanvasRenderingContext2D;
  path: Path2D;
  // A scratch ring the next projection overwrites
  points: PointRing;
  place: LitPlace;
  surface: string;
  opaque: boolean;
  accent: boolean;
  lights: readonly Light[] | null;
  // A track's filled part, canvas x in CSS px; it paints opaque in its color, clipped to path
  span?: { from: number; to: number; color: string };
}

// The element members glass paint reads; DropletElement has them all
export interface GlassOwner extends HTMLElement {
  readonly body: DropletBody | null;
  readonly canvas: HTMLCanvasElement | null;
  readonly lightRects: WeakMap<HTMLCanvasElement, DOMRect>;
  readonly frameDt: number;
  readonly idleWatched?: boolean;
  readonly renderingTier: RenderingTier | null;
  // The curve the body's path was traced with; 1 when absent
  readonly paintTension?: number;
  textColorCache: RGB | null | undefined;
  lightMoving: boolean;
  rgbaTuple (expr: string): RGBA;
  requestFrame (): void;
  measureLight (): void;
}

// One surface: its ink and fill state, and its tone bounded for that ink
interface Part {
  surface: string;
  ink: GlassInk;
  accent: boolean;
  rgb: number;
  tone: RGB;
  css: string;
  state: GlassInkState;
  epoch: number;
  needs?: boolean;
}

const BLACK: RGB = [0, 0, 0];


// The resting ripple bends only the membrane, so an idling body is still once its press, tilt, and wave settle
function moving (owner: GlassOwner, body: DropletBody): boolean {
  if (body.isResting()) return false;
  if (!owner.idleWatched) return true;

  const s = body.state;

  return s.pointerActive || body.waveActive || Math.abs(s.clickDepth) > 1e-3 || Math.abs(s.insidePress) > 1e-3 || Math.abs(s.insideCurveHold) > 1e-3
    || Math.abs(s.rotateZ) > 1e-4 || Math.abs(s.tiltX) > 1e-3 || Math.abs(s.tiltY) > 1e-3;
}

/** A canvas element's glass state, created only while its material resolves to glass. */
export class GlassHost implements GlassMember {

  record: Readonly<GlassRecord>;

  // contrast="none" and "halo" turn the glass's protection off; the ink stays the theme's
  protect = true;
  quality: Quality = 'medium';
  effective: Quality = 'medium';
  lensScale = 1;

  constructor (readonly host: GlassOwner, record: Readonly<GlassRecord>) {
    this.record = { ...record, ink: themeInk(host.ownerDocument) };
    this.reader = new GlassReader(host, () => host.requestFrame(), this.onMeasure);
    // The first event waits for the first paint, which resolves the layer and the lens
    flagTier(host, 'attribute');
    joinGlass(this, host.ownerDocument);
    watchGuard(host.ownerDocument);
  }

  /* A preference flip: the next paint strips or restores the layer, outline, fill, and ink */
  prefer (): void {
    this.host.requestFrame();
  }

  /* The record with the element's knobs applied */
  update (preset: Readonly<GlassRecord>): void {
    const record  = { ...preset, ink: themeInk(this.host.ownerDocument) };
    const protect = protects(this.host);
    const quality = readQuality(this.host);
    const key     = JSON.stringify(preset);

    if (quality !== this.quality || key !== this.recordKey || protect !== this.protect) {
      if (this.painted) noticeTier(this.host, 'attribute');
      else flagTier(this.host, 'attribute');
    }

    this.recordKey = key;

    if (record.ink !== this.record.ink || record.fill !== this.record.fill || protect !== this.protect) this.reader.epoch++;
    if (protect !== this.protect) this.host.requestFrame();

    this.record = record;
    this.protect = protect;
    this.quality = quality;
    this.effective = lowerQuality(quality, guardNotch(this.host.ownerDocument).cap);

    for (const [body, outline] of this.outlines) {
      if (outline.look) noticeLook(outline, lookBase(outline, record, outline.look.tint, protect && this.carriesText(body)));
    }

    this.reader.owePage();
    // A document observer sees no attribute change on a host inside a shadow root
    glassStyleChanged(this.host.ownerDocument);
  }

  private recordKey = '';
  private painted = false;
  /* True when the last paint() left its rim to the lens or drew one on the canvas that shows; either stands in for an outline-only border */
  rimDrawn = false;

  /* True when glass painted the surface, so the lit and matte paths sit out */
  paint (input: GlassPaint): boolean {
    const owner  = this.host;
    const doc    = owner.ownerDocument;
    const reason = opaqueReason(doc);
    const timing = guardMeasures(doc);
    const begin  = timing ? performance.now() : 0;
    const ink    = themeInk(doc);

    this.rimDrawn = false;

    // A theme flip repaints every host, which picks up the new ink here
    if (this.record.ink !== ink) {
      this.record = { ...this.record, ink };
      this.reader.epoch++;
    }

    // A lens draws under the page, so it cannot show through to a body on a floating panel or in the top layer, such as
    // a select's open panel or a dialog's button; what lies under it is unknown, so the reader takes black to white
    const lifted = liftedBody(input.ctx.canvas);

    this.reader.lifted = lifted;

    const label  = input.body !== null && input.body === owner.body;

    // An opaque part beside the label, such as a switch's thumb, shows no glass, so it has no lens to publish
    this.captureOutline(input, reason === null && !lifted && !(input.opaque && !label));
    const now    = performance.now();

    if (timing) chargeGlass(doc, now - begin);

    const outline = this.outlines.get(input.body);

    if (reason === 'forced-colors') {
      this.dropInks(input.body ?? input.points);
      if (outline) dropLook(outline);
      this.layers.get(input.body)?.hold(false, this.record, false);
      this.showInk(null);
      return false;
    }

    this.reader.pageDue(now);

    const ownInk = (owner.constructor as { textOnFill?: boolean }).textOnFill === false;

    // An accent part paints at full alpha through the lit and matte paths, which a glass host's record still drives
    if (input.opaque && !(label && ownInk)) {
      this.dropInks(input.body ?? input.points);
      if (outline) dropLook(outline);
      this.layers.get(input.body)?.hold(false, this.record, false);
      if (label) this.showInk(null);
      return false;
    }

    const key  = input.body ?? input.points;
    const part = this.partFor(key, input.surface, input.accent);
    const thin = reason === 'reduced-transparency';
    const shield = this.protect && this.carriesText(input.body);

    // An opaque part or page shows no glass, so it has no lens under it
    if (outline && (thin || input.opaque)) dropLook(outline);
    else if (outline) lookBase(outline, this.record, part.tone, shield);

    // A body without an outline gets no glow, so its fill is the only help its text has
    if (!thin) this.step(part, input.lights, outline, shield && (TEXT_HELP || !outline));

    this.holdLayer(input, outline, thin);

    if (label) this.showInk(ink);
    else if (input.body && input.ctx.canvas !== owner.canvas) this.showPanelInk(input.body, input.ctx.canvas, ink);

    if (input.opaque) return false;

    const { ctx, place, points } = input;
    const canvas = ctx.canvas;
    const size   = this.sizes.get(canvas);

    if (!size) this.sizes.set(canvas, [place.cssW, place.cssH]);
    else if (place.cssW !== size[0] || place.cssH !== size[1]) {
      size[0] = place.cssW;
      size[1] = place.cssH;
      this.reader.owePage();
    }

    const bounds = ringBounds(points);
    const shade  = this.shadeInput;
    const rect   = 'getBoundingClientRect' in canvas ? owner.lightRects.get(canvas as HTMLCanvasElement) : undefined;
    const unitX  = rect && place.cssW > 0 ? rect.width / place.cssW : 1;
    const unitY  = rect && place.cssH > 0 ? rect.height / place.cssH : 1;
    const cos    = Math.cos(place.rotation);
    const sin    = Math.sin(place.rotation);
    const midX   = (bounds.x + bounds.w / 2) * place.scaleX;
    const midY   = (bounds.y + bounds.h / 2) * place.scaleY;
    const halfW  = (bounds.w / 2) * place.scaleX;
    const halfH  = (bounds.h / 2) * place.scaleY;

    // sizeCanvas() drops the rects, and a point light or region aims wrong until one is measured again
    if (!rect && input.lights?.some(anchored) && 'getBoundingClientRect' in canvas) this.oweRect(canvas as HTMLCanvasElement);

    shade.key = key;
    shade.points = points;
    shade.bounds = bounds;
    shade.layoutW = input.body?.width ?? bounds.w;
    shade.layoutH = input.body?.height ?? bounds.h;
    shade.glass = this.record;
    shade.lights = input.lights;
    // Mirrors the viewport box in paintLit (src/material/lit/paint.ts)
    shade.viewX = (rect?.left ?? 0) + (place.centerX + cos * midX - sin * midY) * unitX;
    shade.viewY = (rect?.top ?? 0) + (place.centerY + sin * midX + cos * midY) * unitY;
    shade.extentX = (Math.abs(cos) * halfW + Math.abs(sin) * halfH) * unitX;
    shade.extentY = (Math.abs(sin) * halfW + Math.abs(cos) * halfH) * unitY;
    shade.measured = !!rect;
    shade.rotation = place.rotation;

    if (glassShade(shade, now) === 'pending') owner.lightMoving = true;

    // The last pass drew this lens, so this frame's pass draws the fill, rim, and glare under the content
    const handed = !!outline?.look && lensDrawn(outline);
    const entry  = glassShades.get(key);
    const light  = shadeKey(entry);
    const sheen  = sheenOf(this.record, light, isDeclared(input.lights), place.rotation, part.tone, this.sheen);
    const tint   = Math.min(1, (input.accent || owner.hasAttribute('color') ? COLOR_TINT : 0) + (outline?.depth ?? 0) * NEST_TINT);
    const alpha  = thin ? 1 : Math.max(part.state.fill, tint);

    sheen.ground = this.over(part.tone, alpha, this.reader.darkest, this.overDark);
    const gain   = sheen.weight > 0 && input.lights && flashGuarded(input.lights) ? this.gate(key, sheen, bounds, part.tone, alpha, input.lights, now) : 1;

    // The body keeps the glass's fill and never flattens; any help stays in the text boxes, and only while TEXT_HELP is on
    const local = shield && !thin && !!outline;
    const help  = this.help;

    help.floor = Math.min(alpha, Math.max(tint, this.record.fill));
    help.texts = outline?.texts ?? help.texts;
    if (local) {
      let inks = this.textInks.get(key);

      if (!inks) this.textInks.set(key, inks = new TextInks(owner as HTMLElement, label ? owner : canvas !== owner.canvas && 'parentElement' in canvas ? canvas.parentElement : null));
      inks.update(outline!, part.tone, part.state.ink, help.floor, this.reader, now);
    } else this.dropInks(key);
    help.version = outline?.textVersion ?? 0;
    if (outline?.look) lookLight(outline, light, gain, isDeclared(input.lights), false, part.state.ink);
    if (outline) this.handOver(outline, handed, part.tone, ctx.globalAlpha * (local ? help.floor : alpha));

    // The lens caps each pixel; the canvas holds light ink's limit over the brightest bound where the label can sit, once measured
    const capped = !handed && local && TEXT_HELP && !!outline!.label && part.state.ink === 'light' ? Math.min(gain, capGain(sheen, this.over(part.tone, alpha), LIGHT_CEILING)) : gain;
    const box    = capped < gain ? outline?.label ?? null : null;
    const region = box ? this.labelBounds(box) : null;
    // The rim runs along the outline, which a label region reaching the edge of the body covers
    const inset  = !!box && box[0] > bounds.x && box[1] > bounds.y && box[2] < bounds.x + bounds.w && box[3] < bounds.y + bounds.h;

    this.rimDrawn = handed || rimShows(sheen, inset ? gain : capped);

    paintGlass(ctx, input.path, points, part.css, alpha, entry, input.span, bounds, gain, handed, sheen, owner.paintTension ?? 1, capped, region, local ? help : null);
    shade.key = this;
    shade.points = null as unknown as PointRing;
    shade.lights = null;

    return true;
  }

  private sheen: Sheen = { ...NO_SHEEN, lift: [1, 1, 1], ground: [0, 0, 0] };
  private help: TextHelp = { floor: 0, texts: new Float32Array(1), version: 0 };
  // By body, since each body's text sits on its own backdrop
  private textInks = new Map<object, TextInks>();

  private dropInks (key: object): void {
    this.textInks.get(key)?.clear();
    this.textInks.delete(key);
  }
  private labelRect = { x: 0, y: 0, w: 0, h: 0 };

  private labelBounds (box: readonly number[]): { x: number; y: number; w: number; h: number } {
    const rect = this.labelRect;

    rect.x = box[0]!;
    rect.y = box[1]!;
    rect.w = box[2]! - box[0]!;
    rect.h = box[3]! - box[1]!;
    return rect;
  }
  private overBright: [number, number, number] = [1, 1, 1];
  private overDark: [number, number, number] = [0, 0, 0];

  // A track and the bodies of an element whose text sits off its fill (a skeleton, a switch, a slider) hold no text to protect
  private carriesText (body: DropletBody | null): boolean {
    return body !== null && (this.host.constructor as { textOnFill?: boolean }).textOnFill !== false;
  }

  // The fill at `alpha` over a bound
  private over (tone: RGB, alpha: number, bound: RGB = this.reader.brightest, out = this.overBright): RGB {
    for (let c = 0; c < 3; c++) out[c] = bound[c]! * (1 - alpha) + tone[c]! * alpha;

    return out;
  }

  // The fill as part.css rounds it, at the alpha the canvas would paint it; zeros while the canvas paints it
  private handOver (outline: Outline, handed: boolean, tone: RGB, alpha: number): void {
    const fill = outline.fill;
    let changed = outline.handed !== handed;

    outline.handed = handed;

    for (let c = 0; c < 4; c++) {
      const v = !handed ? 0 : c < 3 ? Math.round(tone[c]! * 255) / 255 : alpha;

      if (fill[c] !== v) {
        fill[c] = v;
        changed = true;
      }
    }

    if (changed) outlineChanged(outline);
  }

  // The light gain that keeps every sampled point clear of a general flash, as the lit path holds its lights
  private gate (key: object, sheen: Readonly<Sheen>, bounds: { x: number; y: number; w: number; h: number }, tone: RGB, alpha: number, lights: readonly Light[], now: number): number {
    const back   = this.back;
    const levels = this.levels;
    const gate   = surfaceGate(this.host, key, GLASS_GRID, this.host.ownerDocument, now, () => glassLevels(null, bounds, tone, alpha, back, 0, []));
    // The plain stand-in lands on the fill alone, which is what an unlit paint draws next
    const plain  = lights === PLAIN_LIGHTS;
    const want   = plain ? 0 : 1;
    const asked  = gate.check(glassLevels(sheen, bounds, tone, alpha, back, want, levels));
    let   gain   = want;

    if (!asked.ok) {
      relightAfter(this.host as unknown as Relightable, asked.wait);

      const fits = (g: number): boolean => gate.check(glassLevels(sheen, bounds, tone, alpha, back, g, levels)).ok;

      if (gate.gain < 1 && fits(gate.gain)) gain = gate.gain;
      else {
        let lo = 0;
        let hi = 1;

        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;

          if (fits(mid)) lo = mid;
          else hi = mid;
        }

        gain = [lo, gate.gain, 0].find(fits) ?? 0;
      }

      glassLevels(sheen, bounds, tone, alpha, back, gain, levels);
    }

    gate.record(levels, plain && gain === 0 ? 1 : gain, plain, gain !== want);

    return gain;
  }

  private parts = new WeakMap<object, Part>();

  private partFor (key: object, surface: string, accent: boolean): Part {
    const part = this.parts.get(key);
    const ink  = this.record.ink;

    if (part && part.surface === surface && part.ink === ink && part.accent === accent) return part;

    // Easing an alpha moves the string, not the tone
    const [r, g, b] = this.host.rgbaTuple(surface);
    const rgb = (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);

    if (part && part.ink === ink && part.accent === accent && part.rgb === rgb) {
      part.surface = surface;
      return part;
    }

    const tone = (accent ? accentTone : boundTone)(ink, [r / 255, g / 255, b / 255]);
    const css  = `rgb(${Math.round(tone[0] * 255)}, ${Math.round(tone[1] * 255)}, ${Math.round(tone[2] * 255)})`;

    if (part) {
      Object.assign(part, { surface, ink, accent, rgb, tone, css });
      return part;
    }

    const fresh: Part = { surface, ink, accent, rgb, tone, css, state: { ink, fill: 0 }, epoch: -1 };

    this.parts.set(key, fresh);

    return fresh;
  }

  private step (part: Part, lights: readonly Light[] | null, outline: Outline | undefined, protect: boolean): void {
    const reader = this.reader;

    reader.behind(lights, outline);
    this.back = reader.darkest;

    // A repaint steps by zero and the engine drops a wake asked for inside a frame, so both keep an owed fill moving
    if (reader.step(this.record, part, this.host.frameDt, protect)) {
      this.host.lightMoving = true;
      this.host.requestFrame();
    }
  }

  private shownInk: GlassInk | null = null;

  private showInk (ink: GlassInk | null): void {
    if (ink === null) this.clearPanels();
    if (ink === this.shownInk) return;

    this.shownInk = ink;
    this.host.textColorCache = undefined;

    if (ink) this.host.setAttribute(INK_ATTRIBUTE, ink);
    else this.host.removeAttribute(INK_ATTRIBUTE);
  }

  // A body on its own canvas, such as a select's panel, gives its ink to the element around that canvas
  private panels = new Map<HTMLElement, GlassInk>();

  // By body, since an opaque page publishes no outline to find the panel through
  private panelOf = new WeakMap<DropletBody, HTMLElement>();

  private showPanelInk (body: DropletBody, canvas: CanvasRenderingContext2D['canvas'], ink: GlassInk): void {
    const panel = 'parentElement' in canvas ? canvas.parentElement : null;

    if (!panel || this.panels.get(panel) === ink) return;

    this.panels.set(panel, ink);
    this.panelOf.set(body, panel);

    for (const name of ['color', '--droplet-label', '--jelly-label']) panel.style.setProperty(name, INK_COLOR[ink]);
    panel.style.setProperty(HALO_INK_PROPERTY, HALO_COLOR[ink]);
  }

  private clearPanel (panel: HTMLElement): void {
    for (const name of ['color', '--droplet-label', '--jelly-label', HALO_INK_PROPERTY]) panel.style.removeProperty(name);

    this.panels.delete(panel);
  }

  private clearPanels (): void {
    for (const panel of [...this.panels.keys()]) this.clearPanel(panel);
  }

  private shadeInput = {
    key: this as object, points: null as unknown as PointRing, bounds: { x: 0, y: 0, w: 0, h: 0 }, layoutW: 0, layoutH: 0,
    glass: null as unknown as Readonly<GlassRecord>, lights: null as readonly Light[] | null, viewX: 0, viewY: 0, extentX: 0, extentY: 0, measured: false, rotation: 0,
  };

  // The darkest bound of the last step, which the flash gate composites over
  private back: RGB = BLACK;
  private levels: number[] = [];

  private reader: GlassReader;
  private rectOwed: HTMLCanvasElement | null = null;
  private sizes = new WeakMap<object, [number, number]>();

  private oweRect (canvas: HTMLCanvasElement): void {
    if (this.rectOwed) return;

    this.rectOwed = canvas;
    this.reader.queueMeasure();
  }

  private onMeasure = (): void => {
    const canvas = this.rectOwed;

    if (!canvas) return;

    this.rectOwed = null;
    this.host.measureLight();

    // A canvas that measures empty stays unaimed, so a hidden one can't loop paint and measure
    if (this.host.lightRects.has(canvas)) this.host.requestFrame();
  };

  private unwatch (): void {
    this.reader.remove();
    this.showInk(null);
  }

  // One input reused every frame, so paint() must not keep it past the call
  private input: GlassPaint = {
    body: null, ctx: null as unknown as CanvasRenderingContext2D, path: null as unknown as Path2D, points: { x: new Float64Array(2), y: new Float64Array(2), length: 2 },
    place: { centerX: 0, centerY: 0, cssW: 0, cssH: 0, rotation: 0, scaleX: 1, scaleY: 1 }, surface: '', opaque: false, accent: false, lights: null,
  };
  private trackPoints: PointRing = { x: new Float64Array(2), y: new Float64Array(2), length: 2 };
  private trackSpan = { from: 0, to: 0, color: '' };
  private trackPath: Path2D | null = null;

  paintBody (body: DropletBody, ctx: CanvasRenderingContext2D, path: Path2D, points: PointRing, surface: string, opaque: boolean, accent: boolean, lights: readonly Light[] | null, centerX: number, centerY: number, cssW: number, cssH: number, scaleX: number, scaleY: number): boolean {
    const input = this.input;

    input.body = body;
    input.ctx = ctx;
    input.path = path;
    input.points = points;
    input.surface = surface;
    input.opaque = opaque;
    input.accent = accent;
    input.lights = lights;
    input.span = undefined;
    this.placeAt(centerX, centerY, cssW, cssH, body.state.rotateZ, scaleX, scaleY);

    return this.painting(input);
  }

  /* A capsule track and its filled span (canvas x, CSS px) */
  paintTrack (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, cssW: number, cssH: number, surface: string, lights: readonly Light[] | null, from: number, to: number, color: string): boolean {
    const input = this.input;
    const ring = this.trackPoints;

    // A Path2D can't be cleared, so it's rebuilt only when the capsule moves
    if (!this.trackPath || ring.x[0] !== x || ring.y[0] !== y || ring.x[1] !== x + width || ring.y[1] !== y + height) {
      ring.x[0] = x;
      ring.y[0] = y;
      ring.x[1] = x + width;
      ring.y[1] = y + height;
      this.trackPath = new Path2D();
      this.trackPath.roundRect(x, y, width, height, height / 2);
    }

    this.trackSpan.from = from;
    this.trackSpan.to = to;
    this.trackSpan.color = color;
    input.body = null;
    input.ctx = ctx;
    input.path = this.trackPath;
    input.points = ring;
    input.surface = surface;
    input.opaque = false;
    input.accent = false;
    input.lights = lights;
    input.span = this.trackSpan;
    this.placeAt(0, 0, cssW, cssH, 0, 1, 1);

    return this.painting(input);
  }

  private painting (input: GlassPaint): boolean {
    const notch = guardNotch(this.host.ownerDocument);

    this.effective = lowerQuality(this.quality, notch.cap);
    this.lensScale = 1;

    for (const outline of this.outlines.values()) {
      if (lensDrawn(outline)) this.lensScale = notch.lensScale;
    }

    const drew = this.paint(input);

    this.painted = true;
    noticeTier(this.host);

    return drew;
  }

  private placeAt (centerX: number, centerY: number, cssW: number, cssH: number, rotation: number, scaleX: number, scaleY: number): void {
    const place = this.input.place;

    place.centerX = centerX;
    place.centerY = centerY;
    place.cssW = cssW;
    place.cssH = cssH;
    place.rotation = rotation;
    place.scaleX = scaleX;
    place.scaleY = scaleY;
  }

  // Keyed like the outlines; created when a layer first turns on
  private layers = new Map<DropletBody | null, GlassLayer>();

  // Bodies an owner moves while the membrane rests: a thumb's slide and scale springs
  private stirred = new WeakSet<DropletBody>();

  stir (body: DropletBody, moving: boolean): void {
    if (moving) this.stirred.add(body);
    else this.stirred.delete(body);
  }

  // The layer sits before the overhang, with the canvas's box, so the outline's frame px are its px
  private holdLayer ({ body, ctx, opaque }: GlassPaint, outline: Outline | undefined, thin: boolean): void {
    const owner = this.host;
    const mover = body ?? owner.body;
    // A host below opacity 1 is a backdrop root, so its layer would blur nothing
    const dimmed = owner.hasAttribute('disabled') || owner.classList.contains('removing');
    const moves = !!mover && (this.stirred.has(mover) || moving(owner, mover));
    const tier  = outline && !thin && !opaque && !dimmed && layerWanted(this.record, owner.ownerDocument) && !isLegacy(owner)
      ? surfaceTier(null, lensDrawn(outline), this.effective, moves)
      : 'tint';
    let   layer = this.layers.get(body);

    // A lens or an opaque fill replaces the blur at once; only a settle fades it
    if (tier !== 'blur' || !outline) {
      layer?.hold(false, this.record, tier === 'tint' && !thin && !opaque && !dimmed);
      holdTier(owner, layer);
      // A fading layer still follows the body
      if (layer?.filtered && outline && this.placeLayer(layer, ctx)) layer.clip(outline);
      return;
    }

    if (!layer) {
      const svg = this.overhang(ctx);

      // A canvas outside the overhang, such as a select's panel, sits inside an opacity transition that would blur nothing
      if (!svg) return;

      layer = GlassLayer.before(svg);
      layer.onTier = () => noticeTier(owner, 'ready');
      layer.wake = () => owner.requestFrame();
      this.layers.set(body, layer);
    }

    if (!this.placeLayer(layer, ctx)) return;

    layer.hold(true, this.record, true, moves);
    layer.clip(outline);
  }

  private overhang (ctx: CanvasRenderingContext2D): Element | null {
    const frame = 'parentElement' in ctx.canvas ? ctx.canvas.parentElement : null;

    return frame?.localName === 'foreignObject' ? frame.parentElement : null;
  }

  // False when the canvas has no foreignObject box to copy
  private placeLayer (layer: GlassLayer, ctx: CanvasRenderingContext2D): boolean {
    const frame = 'parentElement' in ctx.canvas ? ctx.canvas.parentElement : null;

    if (frame?.localName !== 'foreignObject') return false;

    const x = Number.parseFloat(frame.getAttribute('x') ?? '');
    const y = Number.parseFloat(frame.getAttribute('y') ?? '');
    const w = Number.parseFloat(frame.getAttribute('width') ?? '');
    const h = Number.parseFloat(frame.getAttribute('height') ?? '');

    if (!(Number.isFinite(x) && Number.isFinite(y) && w > 0 && h > 0)) return false;

    layer.place(x, y, w, h);

    return true;
  }

  private dropLayer (body: DropletBody | null): void {
    this.layers.get(body)?.remove();
    this.layers.delete(body);
  }

  // Outlines, keyed by body; null is the track
  private outlines = new Map<DropletBody | null, Outline>();

  // Place is in the painted canvas's CSS px, so a body on a second canvas (the select panel) frames by that one
  // An opaque page publishes nothing, so a preference flip drops the outline and its layer
  private captureOutline ({ body, ctx, points, place }: GlassPaint, eligible: boolean): void {
    const canvas = ctx.canvas;

    if (!canvas.isConnected) {
      return;
    }


    let outline = this.outlines.get(body);

    if (outline?.frame !== canvas || !eligible) {
      if (outline) {
        dropLook(outline);
        unpublishOutline(outline);
        this.outlines.delete(body);
      }

      this.dropLayer(body);

      if (!eligible || !publishesOutline(this.host)) return;

      outline = new Outline(this.host, canvas);
      outline.onLabel = () => this.host.requestFrame();
      // A host's padding sits on the element around its default slot
      outline.labelEl = this.host.shadowRoot?.querySelector('slot:not([name])')?.parentElement ?? null;
      this.outlines.set(body, outline);
      publishOutline(outline);
    }

    const wrote = body
      ? outline.captureRing(points, body, place)
      : outline.captureRect(
        place.centerX + (points.x[0]! + points.x[1]!) / 2,
        place.centerY + (points.y[0]! + points.y[1]!) / 2,
        (points.x[1]! - points.x[0]!) / 2,
        (points.y[1]! - points.y[0]!) / 2,
        (points.y[1]! - points.y[0]!) / 2,
        place.rotation, place.scaleX, place.scaleY,
      );

    if (wrote) outlineChanged(outline);

    // A resize without a scroll moves no listener, so the paint that sees the new size asks for a read
    if (place.cssW !== outline.paintW || place.cssH !== outline.paintH) {
      if (outline.paintW > 0) remeasureOutline(outline);

      outline.paintW = place.cssW;
      outline.paintH = place.cssH;
    }
  }

  /* For a body that stops painting while the host stays glass, such as a closed panel or a finished blob */
  forget (body: DropletBody | null): void {
    const outline = this.outlines.get(body);
    const panel   = body ? this.panelOf.get(body) : undefined;

    if (panel && this.panels.has(panel)) this.clearPanel(panel);

    this.dropLayer(body);
    if (body) this.dropInks(body);

    if (outline) {
      dropLook(outline);
      unpublishOutline(outline);
      this.outlines.delete(body);
    }

    if (this.input.body === body) this.release();

    noticeTier(this.host);
  }

  private dropOutlines (): void {
    for (const outline of this.outlines.values()) {
      dropLook(outline);
      unpublishOutline(outline);
    }

    this.outlines.clear();

    for (const layer of this.layers.values()) layer.remove();

    this.layers.clear();
    this.release();
  }

  // The reused input holds a removed canvas's context until the next paint
  private release (): void {
    this.input.body = null;
    this.input.ctx = null as unknown as CanvasRenderingContext2D;
    this.input.path = null as unknown as Path2D;
    this.trackPath = null;
  }

  // `lens` while a backdrop draws the lens under any of the host's outlines, `blur` while a layer's filter is on
  get tier (): RenderingTier {
    let drawn = false;
    let shown: LayerTier | null = null;

    for (const outline of this.outlines.values()) drawn ||= lensDrawn(outline);
    for (const layer of this.layers.values()) shown = foldLayerTier(shown, layer.tier);

    return glassTier(this.host.ownerDocument, drawn ? 'lens' : shown ?? 'tint');
  }

  /* On disconnect and when the material stops being glass */
  detach (): void {
    for (const inks of this.textInks.values()) inks.clear();
    this.textInks.clear();
    this.dropOutlines();
    this.unwatch();
    leaveGlass(this);
    // A disconnect fires nothing; a material that leaves glass fires null
    noticeTier(this.host, 'attribute');
  }

}
