import { onScopeChange } from '../../cascade/index.js';
import { readQuality } from '../../element/configure.js';
import type { RenderingTier } from '../../element/glass.js';
import { isLegacy } from '../../registry/index.js';
import type { Quality } from '../../resolve/index.js';
import { defaultRig, flashGuarded, isDeclared, lightGeneration, lightsFor, subscribeLights, surfaceGate } from '../../light/index.js';
import type { Light } from '../../light/index.js';
import { resolve } from '../../theme/pick.js';
import { linear, luma } from '../../utilities/color.js';
import type { RGB } from '../../utilities/color.js';
import type { Incidence } from '../common.js';
import { incidences } from '../incidence.js';
import { scrimOver } from './behind.js';
import { foldLayerTier, GlassLayer, layerWanted } from './css.js';
import type { LayerTier } from './css.js';
import { boundTone, LIGHT_CEILING } from './fill.js';
import { HALO_COLOR, HALO_INK_PROPERTY, INK_ATTRIBUTE, INK_COLOR, protects, themeInk } from './ink.js';
import { GLASS_KNOBS } from './knobs.js';
import { Outline } from './outline.js';
import { aimAt, bandsOf, capGain, glareAlpha, keyLight, NO_KEY, NO_SHEEN, reachAt, sheenLit, sheenMix, sheenOf } from './paint.js';
import type { KeyLight, Sheen } from './paint.js';
import { dropLook, GlassReader, lookBase, lookLight } from './reader.js';
import type { InkPart, Veil } from './reader.js';
import type { GlassInk, GlassRecord } from './record.js';
import { watchGuard } from './guard.js';
import { glassStyleChanged, guardNotch, lensDrawn, outlineChanged, publishesOutline, publishOutline, remeasureOutline, unpublishOutline } from './registry.js';
import { flagTier, glassTier, holdTier, joinGlass, leaveGlass, lowerQuality, noticeTier, opaqueReason, surfaceTier } from './tier.js';
import type { GlassMember } from './tier.js';

/** Set on a surface element; its component's CSS decides where each applies. */
export const SURFACE_FILL = '--droplet-glass-fill';
export const SURFACE_RIM = '--droplet-glass-rim';
// Inherited, so a matte component sitting on a panel takes its ink and highlight
export const SURFACE_INK = '--droplet-glass-ink';
export const SURFACE_HIGHLIGHT = '--droplet-glass-highlight';

// Mirrors the highlight pair in menu.css
const HIGHLIGHT: Readonly<Record<GlassInk, string>> = Object.freeze({ light: 'rgb(0 0 0 / 0.2)', dark: 'rgb(255 255 255 / 0.32)' });

// s; a frame after a stall eases no further than this
const MAX_DT = 1 / 30;

// ms; two size changes this close are motion, and this long without one is rest
const SETTLE_MS = 120;

// Flash gate samples: the edge midpoints and corners as [x, y, band], each x and y also its outward normal
const RIM_AT: ReadonlyArray<readonly [number, number, number]> = Object.freeze(Array.from({ length: 8 }, (_, i) => {
  const x = Math.cos((i * Math.PI) / 4);
  const y = Math.sin((i * Math.PI) / 4);
  const n = Math.max(Math.abs(x), Math.abs(y));

  return Object.freeze([Math.round((x / n) * 1e6) / 1e6, Math.round((y / n) * 1e6) / 1e6, 0] as const);
}));

const UNLIT = Object.freeze({ ambient: Object.freeze([0, 0, 0]) as RGB, lights: [] as Incidence[] });

const SURFACE_TOKEN = 'var(--jelly-color-background-surface, var(--droplet-color-background-surface, #fff))';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const rgba = (rgb: RGB, alpha: number): string =>
  `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha.toFixed(3)})`;

interface Panel extends InkPart {
  el: HTMLElement;
  outline: Outline;
  shown: boolean;
  fill: string;
  rim: string;
  ink: GlassInk | null;
  placed: number;
  veil: Veil | null;
  // The flash gate's share of the rim's alphas last written, 0–1
  gain: number;
  // The last step ran the gate, so an unlit step records its drop too
  gated: boolean;
  layer: GlassLayer | null;
  // The rim band's width last written, px; the layer stays inside it
  inset: number;
  // CSS px of border and padding on the thinnest side, which a free rim shadow stays inside
  room: number;
  // An in-flow panel's size is changing; a floating one counts as moving while shown
  moving: boolean;
  // NaN until the observer's first delivery, which is no change
  sizedAt: number;
  settle: number;
}

const sameVeil = (a: Veil | null, b: Veil | null): boolean => a === b || (!!a && !!b && a.every((v, i) => Math.abs(v - b[i]!) < 0.5 / 255));

/** The glass on a plain element's panels: outline, fill, ink, and a CSS rim from the shared light. */
export class GlassSurface implements GlassMember {

  readonly doc: Document;
  record!: Readonly<GlassRecord>;
  defaultLight = false;
  protect = true;
  quality: Quality = 'medium';
  effective: Quality = 'medium';
  lensScale = 1;

  /* A `floats` host sits over the page, so it never reads the page; `scrim` dims what is behind its panels */
  constructor (readonly host: HTMLElement & { readonly renderingTier: RenderingTier | null }, record: Readonly<GlassRecord>, defaultLight: boolean, readonly floats = false, readonly scrim: HTMLElement | null = null) {
    this.doc = host.ownerDocument;
    this.view = this.doc.defaultView;
    this.reader = new GlassReader(host, this.wake, this.onMeasure, floats);
    this.unsubscribe = subscribeLights({ ownerDocument: this.doc, measureLight: () => {}, lightsChanged: this.onLights });
    if (!floats) this.view?.addEventListener('resize', this.onResize);
    flagTier(host, 'attribute');
    joinGlass(this, this.doc);
    watchGuard(this.doc);
    this.update(record, defaultLight);
  }

  /* Steps every shown panel at once, so a preference flip or a lens let go lands before the flush */
  prefer (): void {
    this.stepAll(0);
    this.wake();
  }

  /* The record with the host's knobs applied; also rereads the tone, which a theme or color change moves */
  update (preset: Readonly<GlassRecord>, defaultLight: boolean): void {
    const record  = { ...preset, ink: themeInk(this.doc) };
    const protect = protects(this.host);
    const key     = JSON.stringify(preset);
    const color   = this.host.getAttribute('color')?.trim() ?? '';
    const quality = readQuality(this.host);

    if (this.record && (key !== this.recordKey || protect !== this.protect || quality !== this.quality)) noticeTier(this.host, 'attribute');

    if (!this.record || record.ink !== this.record.ink || record.fill !== this.record.fill || protect !== this.protect) this.reader.epoch++;
    // A document observer sees no attribute change on a host inside a shadow root
    if (key !== this.recordKey || protect !== this.protect) glassStyleChanged(this.doc);

    this.record = record;
    this.recordKey = key;
    this.protect = protect;
    this.quality = quality;
    this.effective = lowerQuality(quality, guardNotch(this.doc).cap);
    this.defaultLight = defaultLight;
    this.lightGen = -1;

    this.color = color;
    this.toneOwed = true;
    this.reader.queueMeasure();
    // A move to another parent reconnects through here with the surface kept
    this.reader.owePage();
    // A theme flip recolors the scrim
    this.oweScrim();

    this.retone();
    this.wake();
  }

  /* Publishes the outlines of `shown` and withdraws the rest; a panel that left the host's tree is dropped */
  show (shown: readonly HTMLElement[]): void {
    let dropped = false;

    for (const panel of this.panels.values()) {
      if (shown.includes(panel.el)) continue;
      if (panel.shown) {
        panel.shown = false;
        panel.veil = null;
        dropLook(panel.outline);
        unpublishOutline(panel.outline);
        panel.layer?.hold(false, this.record, false);
      }
      if (!panel.el.isConnected) {
        this.drop(panel);
        dropped = true;
      }
    }

    // Siblings in a stack (the toaster's rail) shift with no resize when one leaves
    if (dropped) this.remeasure();

    let opened = false;

    for (const el of shown) {
      let panel = this.panels.get(el);

      if (!panel) {
        panel = { el, outline: new Outline(this.host, el, true), shown: false, fill: '', rim: '', ink: null, placed: -1, veil: null, gain: 1, gated: false, layer: null, inset: 0, room: 0, moving: false, sizedAt: Number.NaN, settle: 0, tone: this.tone ?? [0, 0, 0], state: { ink: this.record.ink, fill: 0 }, epoch: -1 };
        this.panels.set(el, panel);
        this.sizes ??= this.view && 'ResizeObserver' in this.view ? new (this.view as Window & typeof globalThis).ResizeObserver(this.onSize) : null;
        this.sizes?.observe(el);
      }

      if (!panel.shown) {
        panel.shown = true;
        panel.epoch = -1;
        panel.room = roomOf(el);
        opened = true;
      }

      this.afterAnimations(panel, panel.el);
      if (this.scrim) this.afterAnimations(panel, this.scrim);
    }

    if (shown.length === 0) this.showInk(null);

    noticeTier(this.host);

    if (!opened) return;

    this.veiling = true;
    this.oweScrim();

    // The tone is read at once so a panel never opens a frame without its glass
    if (!this.raw) this.readTone();

    this.stepAll(0);
    this.wake();
  }

  /* False drops the scrim from the bounds: a modal's exit fades the scrim under a panel still shown */
  veiled (on: boolean): void {
    this.veiling = on;

    if (on) this.oweScrim();
    else this.readScrim();
  }

  /* Rereads every shown panel's rect, after a placement moves it */
  remeasure (): void {
    for (const panel of this.panels.values()) {
      if (panel.shown) remeasureOutline(panel.outline);
    }
  }

  /* `lens` while a backdrop draws the lens under any shown panel, `blur` while a layer's filter is on */
  get tier (): RenderingTier {
    let drawn = false;
    let shown: LayerTier | null = null;

    for (const panel of this.panels.values()) {
      drawn ||= panel.shown && lensDrawn(panel.outline);
      shown = foldLayerTier(shown, panel.layer?.tier ?? null);
    }

    return glassTier(this.doc, drawn ? 'lens' : shown ?? 'tint');
  }

  /* On disconnect and when the material stops being glass */
  detach (): void {
    if (this.raf) this.view?.cancelAnimationFrame(this.raf);

    this.raf = 0;
    this.reader.remove();
    this.unsubscribe();
    this.sizes?.disconnect();
    this.sizes = null;
    this.view?.removeEventListener('resize', this.onResize);

    for (const panel of [...this.panels.values()]) this.drop(panel);

    this.showInk(null);
    leaveGlass(this);
    // A disconnect fires nothing; a material that leaves glass fires null
    noticeTier(this.host, 'attribute');
  }

  // Starts a frame loop that runs only while a fill eases
  wake = (): void => {
    if (this.raf || !this.view || !this.host.isConnected) return;

    for (const panel of this.panels.values()) {
      if (panel.shown) {
        this.raf = this.view.requestAnimationFrame(this.frame);
        return;
      }
    }
  };

  private view: Window | null;
  private reader: GlassReader;
  private unsubscribe: () => void;
  private panels = new Map<HTMLElement, Panel>();
  private recordKey = '';
  private color = '';
  // The host's surface color, read in the measure phase; null until read or when unreadable
  private raw: RGB | null = null;
  private tone: RGB | null = null;
  private toneOwed = true;
  private raf = 0;
  private last = 0;
  private shownInk: GlassInk | null = null;
  private lightGen = -1;
  private lightCache: readonly Light[] | null = null;
  private hooked = new WeakSet<Animation>();
  // Fires each frame a panel's size changes, so it follows a height transition and stops when the size holds
  private sizes: ResizeObserver | null = null;

  private onSize = (entries: ResizeObserverEntry[]): void => {
    const now = performance.now();

    for (const entry of entries) {
      const panel = this.panels.get(entry.target as HTMLElement);

      if (!panel?.shown) continue;

      remeasureOutline(panel.outline);
      if (panel.layer) this.reader.queueMeasure();
      // One change alone is a snap (tabs, reduced motion), not motion
      if (!this.floats && now - panel.sizedAt < SETTLE_MS) this.moved(panel);
      panel.sizedAt = Number.isNaN(panel.sizedAt) ? -Infinity : now;
    }
  };

  // A one-shot timer finds the rest, so a still panel runs nothing
  private moved (panel: Panel): void {
    this.view?.clearTimeout(panel.settle);
    panel.settle = this.view?.setTimeout(() => {
      panel.settle = 0;
      panel.moving = false;
      this.holdLayer(panel);
    }, SETTLE_MS) ?? 0;

    if (panel.moving) return;

    panel.moving = true;
    this.holdLayer(panel);
  }

  // A panel that can take a layer keeps it from its first show, so its stacking holds still while the filter comes and goes
  private holdLayer (panel: Panel, opaque = opaqueReason(this.doc) !== null, eligible = publishesOutline(this.host)): void {
    // The guard's cap leaves the layer in place, so a step keeps the panel's stacking
    const can = eligible && layerWanted(this.record, this.doc, this.floats) && this.quality !== 'low' && !isLegacy(this.host);
    const moves = this.floats || panel.moving;
    const tier = panel.shown && can && !opaque
      ? surfaceTier(null, lensDrawn(panel.outline), this.effective, moves)
      : 'tint';

    noticeTier(this.host);

    if (!can) {
      panel.layer?.remove();
      panel.layer = null;
      return;
    }

    if (panel.shown && !panel.layer) {
      panel.layer = GlassLayer.inPanel(panel.el, this.floats);
      panel.layer.onTier = () => noticeTier(this.host, 'ready');
      panel.layer.wake = this.wake;
      this.reader.queueMeasure();
    }

    const layer = panel.layer;

    if (!layer) return;

    if (panel.shown) layer.fit(panel.inset, panel.outline.version > 0 ? panel.outline.radius : Number.NaN);

    // A floating panel at rest blurs as a moving one does, but only a size change is movement that needs a slot
    if (tier === 'blur') layer.hold(true, this.record, true, moves, panel.moving);
    else {
      layer.hold(false, this.record, tier === 'tint' && !opaque && panel.shown);
      holdTier(this.host, layer);
    }
  }

  // A viewport resize can restyle the page behind an in-flow panel
  private onResize = (): void => this.reader.owePage();

  private frame = (now: number): void => {
    this.raf = 0;

    const dt = this.last ? Math.min(MAX_DT, (now - this.last) / 1000) : 1 / 60;

    if (this.stepAll(dt)) {
      this.last = now;
      this.reader.pageDue(now);
      this.wake();
    } else {
      this.last = 0;
    }
  };

  // True while any shown fill is short of its target or a rim is held by its flash gate
  private stepAll (dt: number): boolean {
    const reason   = opaqueReason(this.doc);
    const eligible = publishesOutline(this.host);
    // A floating panel sits over page content a lens cannot show: it publishes no look, so the pack skips it
    const lensed   = eligible && !this.floats;
    const notch    = guardNotch(this.doc);

    this.effective = lowerQuality(this.quality, notch.cap);
    this.lensScale = 1;

    for (const panel of this.panels.values()) {
      if (panel.shown && eligible) publishOutline(panel.outline);
      else {
        dropLook(panel.outline);
        unpublishOutline(panel.outline);
      }
    }

    if (reason === 'forced-colors') {
      for (const panel of this.panels.values()) this.clear(panel);

      this.showInk(null);
      return false;
    }

    // Catches a theme flip the document watcher missed
    if (this.record.ink !== themeInk(this.doc)) {
      this.record = { ...this.record, ink: themeInk(this.doc) };
      this.reader.epoch++;
      this.retone();
    }

    const record = this.record;
    const thin   = reason === 'reduced-transparency';
    const lights = this.lights();
    const now    = performance.now();
    let   owed   = false;
    let   ink: GlassInk | null = null;

    for (const panel of this.panels.values()) {
      if (!panel.shown || !this.tone) continue;

      if (!lensed && panel.outline.look) dropLook(panel.outline);

      const look = thin || !lensed ? null : lookBase(panel.outline, record, this.tone, this.protect);

      if (!thin) {
        this.reader.behind(lights, panel.outline, panel.veil);
        owed = this.reader.step(record, panel, dt, this.protect) || owed;
      }

      const shown  = thin ? record.ink : panel.state.ink;
      const alpha  = thin ? 1 : panel.state.fill;
      // The last pass drew this lens, so the lens draws the fill, rim, and glare in place of the CSS
      const handed = !!look && lensDrawn(panel.outline);
      const sheen  = this.sheenOf(panel.outline, lights);

      if (lensDrawn(panel.outline)) this.lensScale = notch.lensScale;
      const back   = thin ? this.tone : this.reader.darkest;

      sheen.ground = this.over(alpha, this.reader.darkest, this.dark);

      panel.gated = lights ? flashGuarded(lights) : panel.gated;
      panel.gain = panel.gated ? this.gate(panel, sheen, alpha, back, now) : 1;
      owed ||= panel.gain < 1 && sheen.weight > 0;

      if (look) lookLight(panel.outline, this.key, panel.gain, isDeclared(lights), this.protect && !thin && panel.needs === true, panel.state.ink);

      handOver(panel.outline, handed, this.tone, alpha);

      // As the canvas host holds it: light ink's limit over the brightest bound, for a shadow that reaches the label region
      const capped = !handed && this.protect && !thin && panel.state.ink === 'light' ? Math.min(panel.gain, capGain(sheen, this.over(alpha), LIGHT_CEILING)) : panel.gain;
      const rim  = handed || thin ? '' : rimCss(sheen, panel.gain, capped, panel.room);

      panel.inset = rim ? Math.ceil(Math.max(sheen.fresnel > 0 ? bandsOf(sheen.fresnelSlope, sheen.fresnelHardness, this.bands)[1] : 0, sheen.glare > 0 ? bandsOf(sheen.glareSlope, sheen.glareHardness, this.bands)[1] : 0)) : 0;
      this.holdLayer(panel, thin, eligible);

      ink ??= shown;
      panel.placed = panel.outline.placed;
      this.write(panel, SURFACE_FILL, 'fill', handed ? '' : rgba(this.tone, alpha));
      this.write(panel, SURFACE_RIM, 'rim', rim);

      if (panel.ink !== shown) {
        panel.ink = shown;
        panel.el.style.setProperty('color', INK_COLOR[shown]);
        panel.el.style.setProperty(SURFACE_INK, INK_COLOR[shown]);
        panel.el.style.setProperty(SURFACE_HIGHLIGHT, HIGHLIGHT[shown]);
        panel.el.style.setProperty(HALO_INK_PROPERTY, HALO_COLOR[shown]);
      }
    }

    if (ink) this.showInk(ink);

    return owed;
  }

  private write (panel: Panel, property: string, field: 'fill' | 'rim', value: string): void {
    if (panel[field] === value) return;

    panel[field] = value;

    if (value) panel.el.style.setProperty(property, value);
    else panel.el.style.removeProperty(property);
  }

  private bands: [number, number] = [0, 0];
  private bright: [number, number, number] = [1, 1, 1];
  private dark: [number, number, number] = [0, 0, 0];

  // The fill at `alpha` over a bound
  private over (alpha: number, bound: RGB = this.reader.brightest, out = this.bright): RGB {
    const tone = this.tone!;

    for (let c = 0; c < 3; c++) out[c] = bound[c]! * (1 - alpha) + tone[c]! * alpha;

    return out;
  }

  // The light gain that keeps every edge sample clear of a general flash, as GlassHost.gate() holds the canvas's
  private gate (panel: Panel, sheen: Readonly<Sheen>, alpha: number, back: RGB, now: number): number {
    const tone   = this.tone!;
    const levels = this.levels;
    const gate   = surfaceGate(this.host, panel, RIM_AT, this.doc, now, () => rimLevels(null, 0, tone, alpha, back, []));
    const want   = 1;
    const asked  = gate.check(rimLevels(sheen, want, tone, alpha, back, levels));
    let   gain   = want;

    if (!asked.ok) {
      const fits = (g: number): boolean => gate.check(rimLevels(sheen, g, tone, alpha, back, levels)).ok;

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

      rimLevels(sheen, gain, tone, alpha, back, levels);
    }

    gate.record(levels, gain, sheen.weight <= 0, gain !== want);

    return gain;
  }

  private levels: number[] = [];

  // The key light of the last sheenOf() call, which the look takes
  private key: KeyLight = { ...NO_KEY, color: [1, 1, 1] };
  private sheen: Sheen = { ...NO_SHEEN, lift: [1, 1, 1], ground: [0, 0, 0] };

  private sheenOf (outline: Outline, lights: readonly Light[] | null): Sheen {
    if (!lights || lights.length === 0) keyLight(UNLIT, this.key);
    else {
      const rect = outline.rect;

      keyLight(incidences(lights, rect ? rect.left + rect.width / 2 : 0, rect ? rect.top + rect.height / 2 : 0), this.key);
    }

    return sheenOf(this.record, this.key, isDeclared(lights), 0, this.tone ?? [1, 1, 1], this.sheen);
  }

  // A canvas host's lights, the default rig included, as DropletElement.litLights picks them
  private lights (): readonly Light[] | null {
    const generation = lightGeneration();

    if (this.lightGen !== generation) {
      this.lightGen = generation;

      const page = this.host.isConnected ? lightsFor(this.host) : null;

      this.lightCache = page === null && this.defaultLight ? defaultRig(getComputedStyle(this.host).direction === 'rtl') : page;
    }

    return this.lightCache;
  }

  private onLights = (): void => {
    this.lightGen = -1;
    this.wake();
  };

  private onMeasure = (): void => {
    if (this.toneOwed && this.readTone()) this.wake();
    if (this.scrimOwed) this.readScrim();

    for (const panel of this.panels.values()) {
      if (panel.shown && panel.layer?.measure()) this.wake();
    }

    // The outline store measures in the same phase, maybe after this
    queueMicrotask(this.checkPlaced);
  };

  // A point light aims the rim from the panel's center
  private checkPlaced = (): void => {
    for (const panel of this.panels.values()) {
      if (panel.shown && panel.placed !== panel.outline.placed) this.wake();
    }
  };

  private scrimOwed = false;
  private veiling = true;
  private veilRead: Veil = [0, 0, 0, 0];

  private oweScrim (): void {
    if (!this.scrim) return;

    this.scrimOwed = true;
    this.reader.queueMeasure();
  }

  private readScrim (): void {
    this.scrimOwed = false;

    for (const panel of this.panels.values()) {
      if (!panel.shown || !this.scrim) continue;

      const veil = this.veiling && scrimOver(this.scrim, panel.el, this.veilRead) ? this.veilRead : null;

      if (sameVeil(panel.veil, veil)) continue;

      panel.veil = veil && [veil[0], veil[1], veil[2], veil[3]];
      this.reader.epoch++;
      this.wake();
    }
  }

  // True when the tone changed; reads computed style, so it runs in the measure phase or beside a layout read
  private readTone (): boolean {
    this.toneOwed = false;

    const pick = this.color && typeof CSS !== 'undefined' && CSS.supports('color', this.color) ? this.color : SURFACE_TOKEN;
    const read = resolve(this.host, pick) ?? resolve(this.host, SURFACE_TOKEN);
    const raw: RGB | null = read ? [clamp(read[0], 0, 1), clamp(read[1], 0, 1), clamp(read[2], 0, 1)] : null;

    if (!raw || (this.raw && raw.every((c, i) => Math.abs(c - this.raw![i]!) < 0.5 / 255))) return false;

    this.raw = raw;
    this.retone();

    return true;
  }

  // The tone keeps the hue and takes the lightness where the ink passes at full alpha
  private retone (): void {
    if (!this.raw) return;

    const tone = boundTone(this.record.ink, this.raw);

    if (this.tone && tone.every((c, i) => c === this.tone![i])) return;

    this.tone = tone;

    for (const panel of this.panels.values()) panel.tone = tone;
  }

  private afterAnimations (panel: Panel, el: HTMLElement): void {
    for (const animation of el.getAnimations?.() ?? []) {
      if (this.hooked.has(animation)) continue;

      this.hooked.add(animation);

      // An entrance scales the panel and fades the scrim, so neither read at open is the resting one
      const settle = (): void => {
        if (!panel.shown) return;

        remeasureOutline(panel.outline);
        this.oweScrim();
      };

      animation.finished.then(settle, settle);
    }
  }

  private showInk (ink: GlassInk | null): void {
    if (ink === this.shownInk) return;

    this.shownInk = ink;

    if (ink) this.host.setAttribute(INK_ATTRIBUTE, ink);
    else this.host.removeAttribute(INK_ATTRIBUTE);
  }

  private clear (panel: Panel): void {
    dropLook(panel.outline);
    panel.layer?.hold(false, this.record, false);
    panel.gain = 1;
    this.write(panel, SURFACE_FILL, 'fill', '');
    this.write(panel, SURFACE_RIM, 'rim', '');

    if (panel.ink) {
      panel.el.style.removeProperty('color');
      panel.el.style.removeProperty(SURFACE_INK);
      panel.el.style.removeProperty(SURFACE_HIGHLIGHT);
      panel.el.style.removeProperty(HALO_INK_PROPERTY);
    }

    panel.ink = null;
  }

  private drop (panel: Panel): void {
    this.sizes?.unobserve(panel.el);
    this.view?.clearTimeout(panel.settle);
    panel.layer?.remove();
    panel.layer = null;
    dropLook(panel.outline);
    unpublishOutline(panel.outline);
    this.clear(panel);
    this.panels.delete(panel.el);
  }

}

const cssBands: [number, number] = [0, 0];

// Padding only: an inset box-shadow starts at the padding edge, inside the border
function roomOf (el: HTMLElement): number {
  const style = getComputedStyle(el);

  return Math.min(parseFloat(style.paddingLeft) || 0, parseFloat(style.paddingTop) || 0, parseFloat(style.paddingRight) || 0, parseFloat(style.paddingBottom) || 0);
}

// Three inset shadows: the Fresnel all round, then the glare on the edge facing the light and on the edge facing away
/* A shadow that reaches no deeper than `room` takes `free`; one that reaches the label region takes `capped` */
function rimCss (sheen: Readonly<Sheen>, free: number, capped: number, room: number): string {
  if (!(sheen.weight * Math.max(free, capped) > 0)) return '';

  const shadows: string[] = [];

  if (sheen.fresnel > 0) {
    const [inner, outer] = bandsOf(sheen.fresnelSlope, sheen.fresnelHardness, cssBands);
    // A spread of `inner` and a blur of `outer − inner` reach about `outer` px inward
    const w = sheen.weight * (outer <= room ? free : capped);
    const alpha = Math.min(reachAt(inner / 2, sheen.fresnelSlope, sheen.fresnelHardness) * sheen.fresnel * 0.7 * w, 1);

    if (alpha > 0) shadows.push(`inset 0 0 ${(outer - inner).toFixed(2)}px ${inner.toFixed(2)}px ${rgba(sheen.lift, alpha)}`);
  }

  if (sheen.glare > 0) {
    const [inner, outer] = bandsOf(sheen.glareSlope, sheen.glareHardness, cssBands);
    const reach = reachAt(inner / 2, sheen.glareSlope, sheen.glareHardness);
    // An offset of `outer` and a blur of `inner` reach about `outer + inner` px inward
    const w = sheen.weight * (outer + inner <= room ? free : capped);

    for (const side of [1, -1]) {
      const alpha = glareAlpha(sheen, aimAt(sheen, side) * reach, w);

      if (alpha > 0) shadows.push(`inset ${(-side * sheen.dirX * outer).toFixed(2)}px ${(-side * sheen.dirY * outer).toFixed(2)}px ${inner.toFixed(2)}px 0 rgba(255, 255, 255, ${alpha.toFixed(3)})`);
    }
  }

  return shadows.join(', ');
}

const mixed: [number, number, number] = [0, 0, 0];

// Mirrors GlassHost.handOver() in src/element/glass.ts
function handOver (outline: Outline, handed: boolean, tone: RGB, alpha: number): void {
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

const sheenMixes = { fresnel: 0, glare: 0 };

// Mirrors glassLevels() in paint.ts at the RIM_AT samples; writes `out`
function rimLevels (sheen: Readonly<Sheen> | null, gain: number, tone: RGB, alpha: number, back: RGB, out: number[]): number[] {
  out.length = RIM_AT.length;

  for (let i = 0; i < RIM_AT.length; i++) {
    const [nx, ny] = RIM_AT[i]!;

    if (sheen) sheenMix(sheen, nx, ny, 0.5, gain, sheenMixes);

    for (let c = 0; c < 3; c++) {
      const v = back[c]! * (1 - alpha) + tone[c]! * alpha;

      mixed[c] = linear(clamp(sheen ? sheenLit(sheen, v, c, sheenMixes.fresnel, sheenMixes.glare) : v, 0, 1));
    }

    out[i] = luma(mixed);
  }

  return out;
}

/** A plain element the document observer resyncs. */
export interface GlassEnrollee extends HTMLElement {
  syncGlass (): void;
}

/** The host attributes a glass resolve reads. */
export const GLASS_ATTRIBUTES: readonly string[] = Object.freeze(['material', 'color', 'contrast', 'gloss', ...GLASS_KNOBS]);

// quality picks the CSS tier; tabs forwards GLASS_ATTRIBUTES, so it stays out of that list
const WATCHED = [...GLASS_ATTRIBUTES, 'quality'];

interface Watch {
  hosts: Set<GlassEnrollee>;
  // Hosts in a shadow root, which the document's subtree observation never reaches
  direct: Set<GlassEnrollee>;
  observer: MutationObserver;
  onRecords: (records: MutationRecord[]) => void;
  unscope: () => void;
  view: Window | null;
  onTheme: () => void;
}

const watches = new WeakMap<Document, Watch>();
// Adoption changes ownerDocument before the host leaves its old watch
const enrolledIn = new WeakMap<GlassEnrollee, Document>();

/** Resyncs `host` when a watched attribute on it changes, on a scope change, and on a theme flip; one observer per document. */
export function enrollGlass (host: GlassEnrollee): void {
  const doc = host.ownerDocument;
  const prior = enrolledIn.get(host);

  if (prior && prior !== doc) unenrollGlass(host);

  let watch = watches.get(doc);

  if (!watch) {
    const hosts = new Set<GlassEnrollee>();
    const all = (): void => {
      for (const each of [...hosts]) each.syncGlass();
    };
    const onRecords = (records: MutationRecord[]): void => {
      const touched = new Set<GlassEnrollee>();

      for (const record of records) {
        if (hosts.has(record.target as GlassEnrollee)) touched.add(record.target as GlassEnrollee);
      }

      for (const each of touched) each.syncGlass();
    };
    const observer = new MutationObserver(onRecords);

    observer.observe(doc, { attributes: true, subtree: true, attributeFilter: WATCHED });
    watch = { hosts, direct: new Set(), observer, onRecords, unscope: onScopeChange(doc, all), view: doc.defaultView, onTheme: all };
    watch.view?.addEventListener('droplet-theme-change', all);
    watches.set(doc, watch);
  }

  watch.hosts.add(host);
  enrolledIn.set(host, doc);

  const shadowed = host.getRootNode() !== doc;

  if (shadowed && !watch.direct.has(host)) {
    watch.direct.add(host);
    watch.observer.observe(host, { attributes: true, attributeFilter: WATCHED });
  } else if (!shadowed && watch.direct.delete(host)) {
    reobserve(doc, watch);
  }
}

// A MutationObserver drops one target only by disconnecting from all of them
function reobserve (doc: Document, watch: Watch): void {
  const pending = watch.observer.takeRecords();

  if (pending.length > 0) queueMicrotask(() => watch.onRecords(pending));

  watch.observer.disconnect();
  watch.observer.observe(doc, { attributes: true, subtree: true, attributeFilter: WATCHED });

  for (const each of watch.direct) watch.observer.observe(each, { attributes: true, attributeFilter: WATCHED });
}

export function unenrollGlass (host: GlassEnrollee): void {
  const doc = enrolledIn.get(host);
  const watch = doc && watches.get(doc);

  enrolledIn.delete(host);

  if (!doc || !watch) return;

  watch.hosts.delete(host);

  if (watch.hosts.size > 0) {
    if (watch.direct.delete(host)) reobserve(doc, watch);
    return;
  }

  watch.observer.disconnect();
  watch.unscope();
  watch.view?.removeEventListener('droplet-theme-change', watch.onTheme);
  watches.delete(doc);
}
