import { DEFAULT_CONFIG }         from '../core/index.js';
import { DropletBody }            from '../core/index.js';
import { engine }               from '../core/index.js';
import type { DropletComponent }  from '../core/index.js';
import type { DropletConfig }     from '../core/index.js';

import { clamp }                from '../utilities/index.js';
import { canonicalizeSize }     from '../utilities/index.js';
import { isRTL }                from '../utilities/index.js';
import { prefersReducedMotion } from '../utilities/index.js';
import { mediaList }            from '../utilities/index.js';
import { parseColor }           from '../utilities/color.js';
import { rgbOf }                from '../utilities/color.js';

import { ensureThemeTokens }    from '../theme/index.js';
import { FOCUS_RING }           from '../theme/index.js';
import { PALETTE }              from '../theme/index.js';
import { hostRelink }           from '../theme/relink.js';

import baseStyles               from '../styles/base.css?inline';

import { installScopeBridge }    from '../cascade/index.js';
import { onScopeChange }         from '../cascade/index.js';
import { readScopedAxis }        from '../cascade/index.js';

import { isConfigKey }           from '../resolve/index.js';
import { KNOBS }                 from '../resolve/index.js';
import { readKnob }              from '../resolve/index.js';
import { motionGain }            from '../resolve/index.js';
import type { Knob }             from '../resolve/index.js';
import type { Knobs }            from '../resolve/index.js';
import { resolveConfig }         from '../resolve/index.js';
import { sameConfig }            from '../resolve/index.js';
import type { Quality }          from '../resolve/index.js';
import type { Resolved }         from '../resolve/index.js';
import type { ResolveInputs }    from '../resolve/index.js';
import { DROPLET_MOTION, JELLY_MOTION } from '../resolve/index.js';
import type { MotionProfile }    from '../resolve/index.js';

import { HTMLElementBase }       from './base.js';

import { canonicalizeQualityAttribute } from './configure.js';
import { readNamedAxis }                from './configure.js';
import { readQuality }                  from './configure.js';
import { replayProperties }             from './configure.js';
import { warnUnknownFeel }              from './configure.js';
import { writeNamedAxis }               from './configure.js';
import { writeQuality }                 from './configure.js';

import { claimIdle }             from './idle.js';
import { forgetIdle }            from './idle.js';
import { release as releaseIdle } from './idle.js';
import { watchIdle }             from './idle.js';

import { buildFrame }            from './painter.js';
import { projectRing }           from './painter.js';
import { traceRing }             from './painter.js';
import { deferredPath }          from '../material/glass/paint.js';
import { glassDrew }             from '../material/glass/paint.js';
import { tracePath }             from '../material/glass/paint.js';

import { PressController }       from './press.js';
import { pointerGeometry }       from './press.js';
import { pressStartsOnControl }  from './press.js';
import type { PressOptions }     from './press.js';
import type { PainterFrame }     from './painter.js';
import type { PointRing }        from './painter.js';

import type { RGBA }             from './types.js';
import type { Shape }            from './types.js';
import type { Ring }             from './types.js';
import type { Border }           from './types.js';
import type { PaintOptions }     from './types.js';
import { LOG_PREFIX }            from '../registry/tags.js';
import { isLegacy }              from '../registry/index.js';
import { readToken } from '../theme/token-read.js';
import { syncColorPick } from '../theme/pick.js';
import { onPresetRegistered } from '../presets/index.js';

import { anchored }              from '../light/index.js';
import { defaultRig }            from '../light/index.js';
import { forEachLightSubscriber } from '../light/index.js';
import { lightGeneration }       from '../light/index.js';
import { lightsFor }             from '../light/index.js';
import { PLAIN_LIGHTS }          from '../light/index.js';
import { noteUnlit }             from '../light/index.js';
import { plainPending }          from '../light/index.js';
import { subscribeLights }       from '../light/index.js';
import type { Light }            from '../light/index.js';
import { lightSignature }        from '../light/signature.js';
import { forgetRelight }         from '../light/relight.js';
import { relight }               from '../light/relight.js';
import { watchRelight }          from '../light/relight.js';

import { capKey }                from '../material/index.js';
import { materialRecord }        from '../material/index.js';
import { MATTE }                 from '../material/index.js';
import type { MaterialRecord }   from '../material/index.js';
import type { RGB }              from '../material/index.js';
import { AREA_PAD }              from '../material/common.js';
import { covers }                from '../material/lit/index.js';
import { overlaps }              from '../material/lit/index.js';
import { paintLit as paintLitOn } from '../material/lit/index.js';
import { SHEEN_SHIFT }           from '../material/lit/index.js';
import type { LitPlace }         from '../material/lit/index.js';
import { applyGlassKnobs }       from '../material/glass/knobs.js';
import { glossSharpness }        from '../material/glass/knobs.js';
import { GLASS_KNOBS }           from '../material/glass/knobs.js';
import { readGlassKnobs }        from '../material/glass/knobs.js';
import type { GlassKnob }        from '../material/glass/knobs.js';

import { HALO_CSS }              from '../material/glass/ink.js';
import { HALO_NEST_CSS }         from '../material/glass/ink.js';
import { INK_CSS }               from '../material/glass/ink.js';
import { noticeTier }            from '../material/glass/tier.js';
import { GlassHost }             from './glass.js';
import type { RenderingTier }    from './glass.js';

export type { RGBA, Shape, Ring, Border, PaintOptions, WirePressOptions } from './types.js';
export type { PainterFrame } from './painter.js';
export type { PressMode, PressOptions } from './press.js';

// Per body, since a slider's thumb resolves separately
const appliedRecords = new WeakMap<DropletBody, Resolved>();

const warnedMaterials = new WeakMap<Document, Set<string>>();

// A material registered or replaced after use repaints the controls wearing it
onPresetRegistered((axis) => {
  if (axis !== 'material') return;

  forEachLightSubscriber((subscriber) => {
    if (subscriber instanceof DropletElement) subscriber.refreshMaterial();
  });
});

// CSS px: antialiasing clearance from the canvas edge, and the overhang ceiling; MAX_CANVAS_PX is device px per canvas side
const OVERHANG_MARGIN = 2;
const MAX_OVERHANG = 512;
const MAX_CANVAS_PX = 8192;

// Resting-ripple gain while a mouse or pen hovers
const IDLE_HOVER = 1.25;

// ms a grown overhang outlasts the motion, so back-to-back presses don't reallocate the canvas
const OVERHANG_SHRINK_DELAY = 1500;

const COLOR_PROBES = 12;

// m holds a DOMMatrix's a–f: its getters cross into the browser, which a 720-point scan can't afford
function slackAt (m: Float64Array, w: number, h: number, x: number, y: number, slack: number): number {
  const px = m[0]! * x + m[2]! * y + m[4]!;
  const py = m[1]! * x + m[3]! * y + m[5]!;

  return Math.min(slack, px, w - px, py, h - py);
}

const reachMatrix = new Float64Array(6);

// frame() implementations that draw only through paintBody() and clearDrawnCanvas()
const OWNED_FRAMES = new WeakSet<object>();

export function ownsCanvasFrame (frame: object): void {
  OWNED_FRAMES.add(frame);
}

// Exactly colorString's two outputs
const CANVAS_RGB  = /^rgb\((\d+), (\d+), (\d+)\)$/;
const CANVAS_RGBA = /^rgba\((\d+), (\d+), (\d+), (\d*\.?\d+)\)$/;

export class DropletElement extends HTMLElementBase implements DropletComponent {

  // CSS px of canvas past the shape at rest
  static PAD = 48;

  // False keeps the plain connect path, with no resolver
  static usesResolver = false;

  // False for a class with nothing focusable inside, so an authored tabindex focuses the host itself
  static delegatesFocus = true;

  // False on an element newer than Jelly UI, whose canvas then answers to ::part(droplet) alone
  static legacyPart = true;

  // Replayed through setters on upgrade; subclasses spread it so a new axis reaches every component
  static REPLAYED: readonly string[] = ['feel', 'quality', 'palette', 'material', 'idle', ...KNOBS, 'gloss', 'clarity', 'refraction', 'frost', 'tintStrength', 'bezel', 'config'];

  static AXIS_ATTRIBUTES: readonly string[] = ['feel', 'quality', 'material', 'gloss', 'color', 'idle', ...KNOBS, ...GLASS_KNOBS, 'contrast'];

  // Text sits on the fill, so light must keep it readable
  static textOnFill = true;

  body: DropletBody | null = null;
  built = false;
  // The backing store's px per CSS px, below deviceDpr only where MAX_CANVAS_PX caps it
  dpr = 1;
  deviceDpr = 1;
  canvasSize = '';
  cssW = 0;
  cssH = 0;

  // CSS px; the grown overhang while a moving outline needs more than PAD, else 0
  grownPad = 0;
  shapeSize = { width: 0, height: 0 };
  boxOffset = { x: 0, y: 0 };
  shrinkTimer = 0;
  overflows = new Map<CanvasRenderingContext2D, number>();
  paintedBodies = new Set<DropletBody>();

  rawConfig: Partial<DropletConfig> | undefined = undefined;

  resolvedRecord: Resolved | undefined = undefined;
  configWarned: Set<string> | undefined = undefined;
  scopeUnsubscribe: (() => void) | null = null;

  refreshMaterial (): void {
    const lit    = this.motionProfile.lit;
    const name   = lit ? this.material : 'matte';
    let record   = lit ? materialRecord(name, this.ownerDocument) : MATTE;

    if (!record) {
      let seen = warnedMaterials.get(this.ownerDocument);

      if (!seen) {
        seen = new Set();
        warnedMaterials.set(this.ownerDocument, seen);
      }

      if (!seen.has(name)) {
        seen.add(name);
        console.warn(`${LOG_PREFIX} unknown material "${name}"; painting as matte`, this);
      }

      record = MATTE;
    }

    if (record.glass) {
      record = { ...record, glass: applyGlassKnobs(record.glass, readGlassKnobs((name) => this.getAttribute(name))) };
    }

    if (record.glass && this.isConnected) {
      (this.glassHost ??= new GlassHost(this, record.glass)).update(record.glass);
    } else if (this.glassHost) {
      this.glassHost.detach();
      this.glassHost = null;
    }

    const gloss  = lit ? glossSharpness(record.sharpness, readKnob(this.getAttribute('gloss'))) : record.sharpness;
    const before = lightSignature(this.litLights());

    const changed = gloss !== this.glossKnob || JSON.stringify(record) !== JSON.stringify(this.materialRecordCache);

    this.materialRecordCache = record;
    this.glossKnob           = gloss;
    this.litGeneration       = -1;
    this.textColorCache      = undefined;

    // A scope change re-resolves every control; one whose look is unchanged stays parked
    if (changed || lightSignature(this.litLights()) !== before) {
      this.requestFrame();
    }
  }

  extraBodies = new Map<DropletBody, readonly [Partial<DropletConfig>, Partial<DropletConfig>]>();

  materialRecordCache: Readonly<MaterialRecord> = MATTE;
  glossKnob = MATTE.sharpness;
  glassHost: GlassHost | null = null;

  /** Read-only. Reports the glass rendering tier. At `lens`, the shader of the canvas you supply to `registerBackdrop()` draws the glass and bends that canvas. At `refract`, Chromium bends the page behind the glass. At `mirror`, Firefox bends the marked elements behind the glass. At `blur`, the glass blurs the page without bending it. `tinted`, `frosted`, and `seaglass` also blur at `lens`, `refract`, and `mirror`. At `tint`, the glass paints its fill, rim, and glare without blur or refraction. At `opaque`, forced colors or reduced transparency hides the page behind the glass. The tier is `null` for a material other than glass or a `jelly-*` tag. The element fires `droplet-renderingchange` when the tier, effective quality, or lens scale changes. The glass guard can lower the effective quality and the lens scale. The event fires at most once per frame, after painting. It bubbles and crosses shadow roots. You cannot cancel it. Its `detail` contains `tier`, `quality`, `lensScale`, and `reason`. The migration guide lists the reasons. */
  get renderingTier (): RenderingTier | null {
    return this.glassHost?.tier ?? null;
  }

  // Viewport rects from the light service's read phase
  lightRects = new WeakMap<HTMLCanvasElement, DOMRect>();
  litGeneration = -1;
  litCache: readonly Light[] | null = null;
  litSignature = '';

  // The label color for the contrast floor; anything that can restyle the control clears it
  textColorCache: RGB | null | undefined = undefined;
  lightUnsubscribe: (() => void) | null = null;

  // Frozen, so editing in place can't skip validation; resolvedConfig holds the resolved record
  get config (): Partial<DropletConfig> | undefined {
    return this.rawConfig;
  }

  set config (value: Partial<DropletConfig> | null | undefined) {
    if (!this.usesResolver) {
      this.rawConfig = value ?? undefined;
      return;
    }

    this.rawConfig = value ? Object.freeze(this.validateConfig(value)) : undefined;
    this.resolve();
  }

  get usesResolver (): boolean {
    return (this.constructor as typeof DropletElement).usesResolver;
  }

  // After the cascade and the unknown-name fallback, never the raw attribute
  get feel (): string {
    return this.resolution().feel;
  }

  set feel (value: string | null | undefined) {
    if (value === null || value === undefined) {
      this.removeAttribute('feel');
    } else {
      this.setAttribute('feel', value);
    }
  }

  get quality (): Quality {
    return readQuality(this);
  }

  set quality (value: Quality | string | null | undefined) {
    writeQuality(this, value);
  }

  // "none" stills the resting motion; anything else leaves the feel in charge
  get idle (): 'auto' | 'none' {
    return this.getAttribute('idle')?.trim().toLowerCase() === 'none' ? 'none' : 'auto';
  }

  // True when every canvas write goes through paintBody() and clearDrawnCanvas(), so a blank canvas can skip its clear;
  // false after a frame with a custom draw until the next clear, which wipes what canvasDrawn can't see
  get ownsCanvas (): boolean {
    return !this.foreignPaint && drawsOwned(this);
  }

  set idle (value: string | null | undefined) {
    if (value === null || value === undefined || value === 'auto') {
      this.removeAttribute('idle');
    } else {
      this.setAttribute('idle', value);
    }
  }

  // Parsed and reported only
  get palette (): string | null {
    return readNamedAxis(this, 'palette');
  }

  set palette (value: string | null | undefined) {
    writeNamedAxis(this, 'palette', value);
  }

  get material (): string {
    return readNamedAxis(this, 'material') ?? 'matte';
  }

  set material (value: string | null | undefined) {
    writeNamedAxis(this, 'material', value);
  }

  // 0–1, where 0.5 keeps the feel preset's value; null when unset
  get softness (): number | null { return this.knob('softness'); }
  set softness (value: number | string | null) { this.setKnob('softness', value); }
  get bounce (): number | null { return this.knob('bounce'); }
  set bounce (value: number | string | null) { this.setKnob('bounce', value); }
  get viscosity (): number | null { return this.knob('viscosity'); }
  set viscosity (value: number | string | null) { this.setKnob('viscosity', value); }
  get spread (): number | null { return this.knob('spread'); }
  set spread (value: number | string | null) { this.setKnob('spread', value); }
  get depth (): number | null { return this.knob('depth'); }
  set depth (value: number | string | null) { this.setKnob('depth', value); }
  get intensity (): number | null { return this.knob('intensity'); }
  set intensity (value: number | string | null) { this.setKnob('intensity', value); }

  // Material knobs, 0–1, where 0.5 keeps the material preset's value
  get gloss (): number | null { return readKnob(this.getAttribute('gloss')); }
  set gloss (value: number | string | null) { this.setKnob('gloss', value); }
  get clarity (): number | null { return readKnob(this.getAttribute('clarity')); }
  set clarity (value: number | string | null) { this.setKnob('clarity', value); }
  get refraction (): number | null { return readKnob(this.getAttribute('refraction')); }
  set refraction (value: number | string | null) { this.setKnob('refraction', value); }
  get frost (): number | null { return readKnob(this.getAttribute('frost')); }
  set frost (value: number | string | null) { this.setKnob('frost', value); }
  get tintStrength (): number | null { return readKnob(this.getAttribute('tint-strength')); }
  set tintStrength (value: number | string | null) { this.setKnob('tint-strength', value); }
  get bezel (): number | null { return readKnob(this.getAttribute('bezel')); }
  set bezel (value: number | string | null) { this.setKnob('bezel', value); }

  /* Intensity's share of the motion outside the physics record (lean, travel overshoot); 1 at 0.5 and above */
  get motionGain (): number {
    return motionGain(this.resolvedRecord?.knobs.intensity);
  }

  knob (name: Knob): number | null {
    return readKnob(this.getAttribute(name));
  }

  setKnob (name: Knob | GlassKnob, value: number | string | null | undefined): void {
    if (value === null || value === undefined) {
      this.removeAttribute(name);
    } else {
      this.setAttribute(name, String(value));
    }
  }

  get resolvedConfig (): Readonly<DropletConfig> {
    return this.resolution().config;
  }

  // Before the first resolve, the tag decides it as the resolver will
  get motionProfile (): MotionProfile {
    return this.resolvedRecord?.motion ?? (isLegacy(this) ? JELLY_MOTION : DROPLET_MOTION);
  }

  // From the baseline, not the record: config.curveTension never reached paint in Jelly UI
  get paintTension (): number {
    return this.motionProfile.baseline.curveTension;
  }

  // Sits below any feel preset
  profile (): Partial<DropletConfig> {
    return {};
  }

  // Warns once per element per key, so a bad value in a frame loop can't spam
  validateConfig (value: Partial<DropletConfig>): Partial<DropletConfig> {
    const copy: Record<string, number> = {};

    for (const [key, entry] of Object.entries(value)) {
      if (isConfigKey(key) && typeof entry === 'number' && Number.isFinite(entry)) {
        copy[key] = entry;
        continue;
      }

      if (!this.configWarned) {
        this.configWarned = new Set();
      }

      if (!this.configWarned.has(key)) {
        this.configWarned.add(key);
        console.warn(`${LOG_PREFIX} config.${key} is not a finite DropletConfig field; ignoring`, this);
      }
    }

    return copy as Partial<DropletConfig>;
  }

  // Recomputes from canonical inputs on every change, so attribute order is unobservable
  resolve (): Resolved {
    this.refreshMaterial();

    const inputs = this.axisInputs();
    const next   = resolveConfig({ profile: this.profile(), ...inputs });
    const before = this.resolvedRecord?.quality;

    this.resolvedRecord = next;

    // quality="low" stills the resting ripple even where its caps leave the config alone
    if (before !== undefined && before !== next.quality) {
      this.requestFrame();
    }

    // Reading feel on an unconverted component must stay side-effect free
    if (!this.usesResolver) {
      return next;
    }

    // A supplied name that resolved to something else is invalid, feel="" included
    if (inputs.feel !== null && next.feel !== inputs.feel) {
      warnUnknownFeel(inputs.feel, this.ownerDocument);
    }

    this.applyResolved(next);

    for (const [body, [profile, jelly]] of this.extraBodies) {
      this.applyResolved(this.resolveFor(profile, jelly), body);
    }

    return next;
  }

  // True when the change was an axis and is fully handled
  axisAttributeChanged (name: string): boolean {
    // holdLayer() reads disabled inside a paint, and a resting host paints only when asked
    if (name === 'disabled' && this.glassHost) {
      noticeTier(this, 'attribute');
      this.requestFrame();
    }

    if (name === 'material' || name === 'gloss' || name === 'contrast' || (GLASS_KNOBS as readonly string[]).includes(name)) {
      this.refreshMaterial();
      return true;
    }

    if (name === 'color') {
      syncColorPick(this);
      this.textColorCache = undefined;
      this.requestFrame();
      return true;
    }

    if (name === 'idle') {
      this.requestFrame();
      return true;
    }

    if (name !== 'feel' && name !== 'quality' && !(KNOBS as readonly string[]).includes(name)) {
      return false;
    }

    if (name === 'quality') {
      canonicalizeQualityAttribute(this);
    }

    this.resolve();
    return true;
  }

  // Re-resolved with the main body; profile is its layer, like profile() for the main body
  createBody (shape: Shape, profile: Partial<DropletConfig> = {}, jelly: Partial<DropletConfig> = profile): DropletBody {
    if (!this.usesResolver) {
      return this.adoptBody(new DropletBody({ ...shape, config: { ...(this.motionProfile.extras ? profile : jelly) } }));
    }

    const record = this.resolveFor(profile, jelly);
    const body   = this.adoptBody(new DropletBody({ ...shape, config: { ...record.config } }));

    this.seedResolved(body, record);
    this.extraBodies.set(body, [profile, jelly]);

    return body;
  }

  // Call on every body built outside createBody
  adoptBody (body: DropletBody): DropletBody {
    body.leanGain = this.motionGain;
    body.mode     = this.motionProfile.body;

    return body;
  }

  bodyRecord (body: DropletBody): Resolved | undefined {
    return appliedRecords.get(body);
  }

  resolution (): Resolved {
    return this.resolvedRecord ?? this.resolve();
  }

  // Shared by every body, so a multi-membrane component can't drift between them
  axisInputs (): Omit<ResolveInputs, 'profile'> & { feel: string | null } {
    if (isLegacy(this)) {
      return { feel: null, knobs: {}, raw: this.rawConfig, quality: 'medium', document: this.ownerDocument, legacy: true };
    }

    const attribute = this.getAttribute('feel');
    // Trimmed like the scope path, whose custom property the CSS engine trims
    const feel = attribute === null ? readScopedAxis(this, 'feel') : attribute.trim();

    const knobs: Knobs = {};

    for (const knob of KNOBS) {
      const value = readKnob(this.getAttribute(knob));

      if (value !== null) knobs[knob] = value;
    }

    return {
      feel,
      knobs,
      raw:      this.rawConfig,
      quality:  this.quality,
      document: this.ownerDocument,
    };
  }

  // A jelly-* tag resolves with `jelly`, a droplet-* tag with `profile`
  resolveFor (profile: Partial<DropletConfig>, jelly: Partial<DropletConfig> = profile): Resolved {
    const inputs = this.axisInputs();

    return resolveConfig({ profile: inputs.legacy ? jelly : profile, ...inputs });
  }

  // So the next applyResolved compares against it instead of rebuilding a matching membrane
  seedResolved (body: DropletBody, resolved: Resolved): void {
    appliedRecords.set(body, resolved);
  }

  applyResolved (resolved: Resolved, body: DropletBody | null = this.body): void {
    if (!body) {
      return;
    }

    body.leanGain = this.motionGain;

    const next = resolved.config;
    // Not body.config, which the body rewrites as it stores, so that comparison never settles
    const previous = appliedRecords.get(body)?.config;

    appliedRecords.set(body, resolved);

    // An unchanged record must not wake a body parked at rest
    if (previous && sameConfig(previous, next)) {
      return;
    }

    const rebuild  = !previous
      || previous.samples !== next.samples
      || previous.normalBlendPasses !== next.normalBlendPasses;

    body.config = { ...next };

    if (rebuild) {
      body.resize(body.width, body.height, body.radius);
    }

    this.requestFrame();
  }

  // Populated in build(); ctx stays unset when getContext('2d') returns null
  canvas!: HTMLCanvasElement;
  ctx!: CanvasRenderingContext2D;
  overhang!: SVGForeignObjectElement;

  // Canvas is decoration: false makes every paint path no-op instead of throwing
  hasContext = false;
  contextLost = false;
  // True unless the canvas is known blank: cleared, or reallocated, with nothing drawn since
  canvasDrawn = true;
  foreignPaint = false;

  painterFailed = false;
  asyncPainterWarned = false;

  resizeObserver: ResizeObserver | null = null;
  attributeObserver: MutationObserver | null = null;

  focusVisible = false;
  frameDt = 0;
  wakeDt: number | undefined = undefined;
  deferrable = false;
  colorEasing = false;
  lightMoving = false;
  causticsPlaying = false;
  eased: Record<string, RGBA | undefined> = {};
  colorProbes?: Map<string, { span: HTMLSpanElement; style: CSSStyleDeclaration }>;
  probe?: HTMLSpanElement;
  hostFocusTarget?: HTMLElement | null;
  hostFocusHandler?: (event: FocusEvent) => void;
  idleWatched = false;
  idleHover: boolean | undefined = undefined;
  // True while a wave may be traveling, so runFrame scans for one only then
  waving = false;
  pressControl = new PressController(this);
  // Windows it hears droplet-motion-change from, so a document move unsubscribes the right ones
  motionViews: Window[] = [];
  motionQuery: MediaQueryList | null = null;

  // Base listeners are bound fields, which leaves handleEvent to subclasses

  // A theme or direction change can move the box without a resize the observer would catch
  onThemeChange = (): void => {
    // material="glass" names a different preset in each mode
    if (this.motionProfile.lit && this.material === 'glass') this.refreshMaterial();
    this.textColorCache = undefined;
    this.litGeneration  = -1;
    syncColorPick(this);

    if (this.built) {
      this.applyShape();
      this.onShape();
    }

    this.requestFrame();
  };

  // From the root's data-droplet-motion or the OS setting; either can unfreeze a resting body
  onMotionChange = (): void => this.requestFrame();

  onWindowResize = (): void => this.applyShape();

  // No preventDefault: the browser only attempts a restore if the event goes unhandled
  onContextLost = (): void => {
    this.contextLost = true;
    this.setAttribute('data-droplet-nocanvas', '');
    engine.drop(this);
    forgetIdle(this);
    this.idleWatched = false;
  };

  // The restored context comes back untransformed
  onContextRestored = (): void => {
    this.contextLost = false;
    this.canvasDrawn = false;
    this.removeAttribute('data-droplet-nocanvas');
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // A resize during the loss lands here; applyShape skips the repaint on an unchanged size
    this.applyShape();
    this.requestFrame();
  };

  constructor () {
    super();

    this.attachShadow({ mode: 'open', delegatesFocus: isLegacy(this) || (this.constructor as typeof DropletElement).delegatesFocus });
  }

  // Subclass hooks

  styles (): string {
    return '';
  }

  // Interactive markup above the canvas
  content (): string {
    return '<slot></slot>';
  }

  shape (width: number, height: number): Shape {
    return { width, height, radius: Math.min(width, height) / 2 };
  }

  fill (): string {
    const custom = readToken(getComputedStyle(this), 'fill').trim();

    return custom || PALETTE['background-accent']!;
  }

  // Once, after the shadow DOM and canvas exist; wire events here
  onBuilt (): void {}

  onShape (): void {}

  // Return true to keep animating
  frame (dt: number): boolean {
    return this.defaultFrame(dt);
  }

  // fillStyle arrives eased and globalAlpha set
  paintSurface (frame: PainterFrame): void {
    frame.ctx.fill(frame.path);
  }

  // Lifecycle

  connectedCallback (): void {
    if (this.usesResolver) {
      this.connectResolver();
    }

    ensureThemeTokens(this.ownerDocument);
    canonicalizeSize(this);
    syncColorPick(this);

    // A painter disabled by a throw gets one more chance per reconnect
    this.painterFailed = false;

    if (!this.built) {
      this.build();
    }

    // The attribute observer is off while detached, so a tabindex change then lands here
    if (!isLegacy(this)) {
      this.syncTabStops();
    }

    this.observeResize();

    // Any host attribute can restyle, observed or not
    if (!this.attributeObserver) {
      this.attributeObserver = new MutationObserver((records) => {
        this.textColorCache = undefined;

        this.pressControl.cancelIfDisabled();

        // A color= expression can lean on inline tokens or classes, so its on-color follows them
        if (this.hasAttribute('color') && records.some((record) => record.attributeName === 'style' || record.attributeName === 'class')) {
          syncColorPick(this);
        }

        if (!isLegacy(this) && records.some((record) => record.attributeName === 'tabindex')) {
          this.syncTabStops();
        }

        this.requestFrame();
      });
      this.attributeObserver.observe(this, { attributes: true });
    }

    window.addEventListener('droplet-theme-change', this.onThemeChange);
    // The runtime dispatches on the owner's window; a page may also dispatch on the one that loaded the library
    const owner = this.ownerDocument.defaultView;
    this.motionViews = owner && owner !== window ? [owner, window] : [window];
    for (const view of this.motionViews) view.addEventListener('droplet-motion-change', this.onMotionChange);
    this.motionQuery = mediaList(this.ownerDocument, '(prefers-reduced-motion: reduce)');
    this.motionQuery?.addEventListener('change', this.onMotionChange);
    // Zoom changes the DPR without firing the ResizeObserver
    window.addEventListener('resize', this.onWindowResize, { passive: true });

    if (this.motionProfile.lit) this.lightUnsubscribe ??= subscribeLights(this);

    if (this.litLights()) {
      watchRelight(this);
    }

    this.requestFrame();
  }

  // Runs before build, so the first membrane is seeded from the record it keeps
  connectResolver (): void {
    installScopeBridge(this.ownerDocument);

    replayProperties(this, (this.constructor as typeof DropletElement).REPLAYED);
    canonicalizeQualityAttribute(this);
    this.resolve();

    if (!this.scopeUnsubscribe) {
      this.scopeUnsubscribe = onScopeChange(this.ownerDocument, () => this.resolve());
    }
  }

  adoptedCallback (): void {
    ensureThemeTokens(this.ownerDocument);
  }

  disconnectedCallback (): void {
    this.body?.clearFlare();

    this.pressControl.disconnect(this.body);

    engine.drop(this);

    forgetIdle(this);
    this.idleWatched = false;

    this.scopeUnsubscribe?.();
    this.scopeUnsubscribe = null;

    window.removeEventListener('droplet-theme-change', this.onThemeChange);
    for (const view of this.motionViews) view.removeEventListener('droplet-motion-change', this.onMotionChange);
    this.motionViews = [];
    this.motionQuery?.removeEventListener('change', this.onMotionChange);
    this.motionQuery = null;
    window.removeEventListener('resize', this.onWindowResize);

    this.lightUnsubscribe?.();
    this.lightUnsubscribe = null;
    forgetRelight(this);

    this.glassHost?.detach();
    this.glassHost = null;

    // A detached control holds no grown canvas, and its reconnect lands on the resting size
    this.shrinkOverhang();

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.attributeObserver) {
      this.attributeObserver.disconnect();
      this.attributeObserver = null;
    }
  }

  get canPaint (): boolean {
    return this.hasContext && !this.contextLost;
  }

  get reducedMotion (): boolean {
    return prefersReducedMotion(this.ownerDocument);
  }

  // SVG overflow is ink overflow in every engine, so the overhang paints but never scrolls an ancestor
  build (): void {
    this.shadowRoot!.innerHTML =
      `<style>${baseStyles}${hostRelink(this.ownerDocument)}${this.styles()}${INK_CSS}${(this.constructor as typeof DropletElement).textOnFill ? HALO_CSS + HALO_NEST_CSS : ''}</style>` +
      `<svg class="droplet-overhang" aria-hidden="true"><foreignObject>` +
      `<canvas class="droplet-canvas" part="${(this.constructor as typeof DropletElement).legacyPart ? 'droplet jelly' : 'droplet'}" aria-hidden="true"></canvas>` +
      `</foreignObject></svg>` +
      `<div class="droplet-content">${this.content()}</div>`;

    this.canvas   = this.shadowRoot!.querySelector<HTMLCanvasElement>('.droplet-canvas')!;
    this.overhang = this.shadowRoot!.querySelector<SVGForeignObjectElement>('.droplet-overhang > foreignObject')!;
    this.built    = true;

    const ctx = this.canvas.getContext('2d');

    if (ctx) {
      this.ctx        = ctx;
      this.hasContext = true;

      this.canvas.addEventListener('contextlost', this.onContextLost);
      this.canvas.addEventListener('contextrestored', this.onContextRestored);
    } else {
      this.setAttribute('data-droplet-nocanvas', '');
    }

    this.onBuilt();
  }

  observeResize (): void {
    if (this.resizeObserver) {
      return;
    }

    this.resizeObserver = new ResizeObserver(() => this.applyShape());
    this.resizeObserver.observe(this);

    this.applyShape();
  }

  // Host-local px; an inner `data-droplet-box` element narrows it
  dropletBox (): { width: number; height: number; offsetX: number; offsetY: number; screenX: number; screenY: number } {
    const hostRect = this.getBoundingClientRect();

    // Divides out ancestor transforms, so a body built mid-animation keeps its aspect
    const sx   = this.offsetWidth > 0 ? hostRect.width / this.offsetWidth : 1;
    const sy   = this.offsetHeight > 0 ? hostRect.height / this.offsetHeight : 1;
    const invX = sx > 0.001 ? 1 / sx : 1;
    const invY = sy > 0.001 ? 1 / sy : 1;

    const boxEl = this.shadowRoot!.querySelector('[data-droplet-box]');
    const b     = boxEl ? boxEl.getBoundingClientRect() : hostRect;

    return {
      width:   b.width * invX,
      height:  b.height * invY,
      offsetX: (b.left + b.width / 2 - hostRect.left) * invX,
      offsetY: (b.top + b.height / 2 - hostRect.top) * invY,

      screenX: b.left + b.width / 2,
      screenY: b.top + b.height / 2,
    };
  }

  // Jelly UI 1.1.0's name; library code calls this, so a subclass overriding either name takes effect
  jellyBox (): ReturnType<DropletElement['dropletBox']> {
    return this.dropletBox();
  }

  applyShape (): void {
    if (!this.built || !this.canPaint) {
      return;
    }

    const box = this.jellyBox();

    if (box.width < 1 || box.height < 1) {
      return;
    }

    const shape = this.shape(box.width, box.height);

    this.shapeSize = { width: shape.width, height: shape.height };
    this.boxOffset = { x: box.offsetX, y: box.offsetY };

    // Resizing clears the canvas and rebuilds the membrane, so a sub-pixel reflow must not
    if (!this.sizeCanvas(Math.min(window.devicePixelRatio || 1, 3), !this.body)) {
      return;
    }

    if (!this.body) {
      // Seeded so the membrane is born with its final sample count, not rebuilt after
      const resolved = this.usesResolver ? this.resolution() : null;

      this.body = this.adoptBody(new DropletBody({
        width:  shape.width,
        height: shape.height,
        radius: shape.radius,
        config: resolved ? { ...resolved.config } : this.config,
      }));

      if (resolved) {
        this.seedResolved(this.body, resolved);
      }
    } else {
      this.body.resize(shape.width, shape.height, shape.radius);
    }

    this.onShape();

    // Repaint in this frame, or a fast size transition flashes blank
    this.overflows.clear();

    try {
      paintFrame(this, 0);
    } catch (error) {
      console.error(`${LOG_PREFIX} paint error`, error);
    }

    this.settleOverhang();
    this.requestFrame();
  }

  get pad (): number {
    return Math.max((this.constructor as typeof DropletElement).PAD, this.grownPad);
  }

  padCeiling (width: number, height: number, dpr: number): number {
    return Math.min(MAX_OVERHANG, Math.floor((MAX_CANVAS_PX / dpr - Math.max(width, height)) / 2));
  }

  // The pad gives way first, then the backing store's scale, so neither side passes MAX_CANVAS_PX device px
  fitCanvas (width: number, height: number, pad: number, dpr: number): { pad: number; scale: number } {
    const side = Math.max(width, height);
    const fit  = Math.max(0, Math.min(pad, Math.floor((MAX_CANVAS_PX / dpr - side) / 2)));

    return { pad: fit, scale: Math.min(dpr, MAX_CANVAS_PX / Math.max(1, side + fit * 2)) };
  }

  // dpr is the display's; true when it reallocated the canvas
  sizeCanvas (dpr: number, force = false): boolean {
    const { width, height } = this.shapeSize;
    const { pad, scale }    = this.fitCanvas(width, height, this.pad, dpr);

    this.deviceDpr = dpr;

    if (this.grownPad > pad) {
      this.grownPad = pad > (this.constructor as typeof DropletElement).PAD ? pad : 0;
    }

    const cssW    = width + pad * 2;
    const cssH    = height + pad * 2;
    const pxW     = Math.max(1, Math.round(cssW * scale));
    const pxH     = Math.max(1, Math.round(cssH * scale));
    // The uncapped size, so a capped canvas follows its shape while a sub-pixel reflow stays put
    const wanted  = `${Math.round(cssW * dpr)}x${Math.round(cssH * dpr)}@${scale}`;
    const realloc = force || this.canvas.width !== pxW || this.canvas.height !== pxH || wanted !== this.canvasSize;

    this.canvasSize = wanted;

    if (realloc) {
      this.dpr  = scale;
      this.cssW = cssW;
      this.cssH = cssH;

      this.canvas.style.width  = `${this.cssW}px`;
      this.canvas.style.height = `${this.cssH}px`;
    }

    // Repositioning never clears the canvas; SVG user units are the host's CSS px, origin at its padding box
    this.overhang.setAttribute('x',      String(this.boxOffset.x - this.cssW / 2));
    this.overhang.setAttribute('y',      String(this.boxOffset.y - this.cssH / 2));
    this.overhang.setAttribute('width',  String(this.cssW));
    this.overhang.setAttribute('height', String(this.cssH));

    // Positions read before this move are stale for point lights and regions
    this.lightRects = new WeakMap();

    if (!realloc) {
      return false;
    }

    this.canvas.width  = pxW;
    this.canvas.height = pxH;
    this.canvasDrawn   = false;

    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);

    return true;
  }

  // The engine's entry: frame(), then a same-frame repaint into a grown canvas when an outline neared its edge
  runFrame (dt: number): boolean {
    // A droplet-* body's wake frame steps at least one engine interval; a jelly-* body keeps Jelly UI 1.1.0's raw dt
    if (this.wakeDt !== undefined && this.body?.mode === 'droplet') dt = Math.max(dt, this.wakeDt);

    this.overflows.clear();
    this.paintedBodies.clear();

    const stepped = this.body?.stepCount;
    let keep: boolean;

    // Reduced motion stills a traveling wave as well as blocking new launches
    if (this.waving) {
      const targets = this.waveTargets();

      if (this.reducedMotion) {
        for (const { body } of targets) body.stopWave();
      }

      // A body nobody steps holds its wave frozen until it's stopped
      if (this.body?.waveActive && !targets.some(({ body }) => body === this.body)) {
        this.body.stopWave();
      }

      this.waving = targets.some(({ body }) => body.waveActive);
    }

    // The engine drops a control whose frame throws, so its idle slot goes back to the queue first
    try {
      keep = paintFrame(this, dt);
    } catch (error) {
      forgetIdle(this);
      this.idleWatched = false;
      throw error;
    }

    const crowded = this.overflows.size > 0;
    // After frame(), and only when it stepped and painted this.body; a thumb-only or SVG mode would bank the impulses
    const idling  = this.idleStep(dt, !!this.body && this.body.stepCount !== stepped && this.paintedBodies.has(this.body));

    this.settleOverhang();

    // Resting motion alone never holds a grown canvas open
    const body = this.body;
    const busy = keep && !(idling && !crowded && body && !body.state.pointerActive && !body.waveActive);

    this.deferrable = body?.mode === 'droplet' && idling && !busy && !this.colorEasing && !this.lightMoving;

    if (busy || this.colorEasing || this.lightMoving) {
      clearTimeout(this.shrinkTimer);
      this.shrinkTimer = 0;
    } else if (this.overhangGrown() && !this.shrinkTimer) {
      this.shrinkTimer = window.setTimeout(() => this.shrinkOverhang(true), OVERHANG_SHRINK_DELAY);
    }

    return keep || idling;
  }

  // True when the feel asks for resting motion; on screen, motion, and the budget are checked after
  idleConfigured (): boolean {
    return (this.body?.config.idleRipple ?? 0) > 0 && this.isConnected && this.usesResolver && this.motionProfile.idle
      && this.idle !== 'none' && this.resolution().quality !== 'low';
  }

  // True while it holds the engine awake; its impulses land in the next step
  idleStep (dt: number, integrated: boolean): boolean {
    const idling = this.idleAdvance(dt, integrated);

    // A flare left rising when resting motion stops would hold the body awake with nothing to finish it
    if (!idling) this.body?.clearFlare();

    return idling;
  }

  idleAdvance (dt: number, integrated: boolean): boolean {
    // A body parked by reduced motion stays watched, so restored motion wakes it; one never stepped is never watched
    if (!this.idleConfigured() || (!integrated && !(this.reducedMotion && this.stepsBody()))) {
      if (this.idleWatched) {
        forgetIdle(this);
        this.idleWatched = false;
      }

      return false;
    }

    if (!this.idleWatched) {
      watchIdle(this);
      this.idleWatched = true;
      this.wireIdleHover();
    }

    // A queued control keeps its place in line
    if (this.reducedMotion) {
      releaseIdle(this);
      return false;
    }

    if (!claimIdle(this)) {
      return false;
    }

    this.body!.idle(dt, this.idleHover ? IDLE_HOVER : 1);

    // A flare launches a rim wave, which reduced motion has to find
    this.waving ||= this.body!.waveActive;

    return true;
  }

  // Touch fires pointerleave on lift, but a tap is no hover, so only mouse and pen count
  wireIdleHover (): void {
    if (this.idleHover !== undefined) {
      return;
    }

    this.idleHover = false;
    this.addEventListener('pointerenter', (event) => { this.idleHover = event.pointerType !== 'touch'; });
    this.addEventListener('pointerleave', () => { this.idleHover = false; });
  }

  // One grow and repaint per call, so a canvas held at its ceiling can't loop
  settleOverhang (): void {
    let grew = false;

    for (const [ctx, need] of this.overflows) {
      grew = this.growCanvas(ctx, need) || grew;
    }

    this.overflows.clear();

    if (grew) {
      this.repaint();
      this.overflows.clear();
    }
  }

  // need is CSS px past the edge; a subclass with a second canvas grows that one and returns true
  growCanvas (ctx: CanvasRenderingContext2D, need: number): boolean {
    if (ctx !== this.ctx) {
      return false;
    }

    const pad  = this.pad;
    const next = this.nextOverhang(pad, need, this.padCeiling(this.shapeSize.width, this.shapeSize.height, this.deviceDpr));

    if (next <= pad) {
      return false;
    }

    this.grownPad = next;

    return this.sizeCanvas(this.deviceDpr);
  }

  // Geometric steps, so a swelling press reallocates a few times, not every frame
  nextOverhang (pad: number, need: number, ceiling = MAX_OVERHANG): number {
    return Math.min(ceiling, MAX_OVERHANG, Math.ceil(Math.max(pad + need + 16, pad * 1.5) / 16) * 16);
  }

  overhangGrown (): boolean {
    return this.grownPad > 0;
  }

  shrinkOverhang (paint = false): void {
    clearTimeout(this.shrinkTimer);
    this.shrinkTimer = 0;

    if (!this.overhangGrown() || !this.built || !this.canPaint) {
      return;
    }

    if (this.shrinkCanvases() && paint) {
      this.repaint();
      this.settleOverhang();
    }
  }

  // True when it reallocated a canvas; a subclass with a second canvas shrinks that one too
  shrinkCanvases (): boolean {
    if (this.grownPad === 0) {
      return false;
    }

    this.grownPad = 0;

    return this.sizeCanvas(this.deviceDpr);
  }

  repaint (): void {
    const restores = [...new Set([...this.paintedBodies, ...(this.body ? [this.body] : []), ...this.extraBodies.keys()])].map((body) => body.hold());

    this.overflows.clear();
    this.frameDt = 0;

    try {
      paintFrame(this, 0);
    } catch (error) {
      console.error(`${LOG_PREFIX} paint error`, error);
    } finally {
      for (const restore of restores) restore();
    }
  }

  // For a shape change that keeps the box size, where applyShape early-returns
  reshapeMembrane (): void {
    if (!this.built || !this.body) {
      return;
    }

    const box = this.jellyBox();

    if (box.width < 1 || box.height < 1) {
      return;
    }

    const next = this.shape(box.width, box.height);

    this.body.resize(next.width, next.height, next.radius);
    this.requestFrame();
  }

  // Rendering

  clearCanvas (): void {
    if (!this.canPaint) {
      return;
    }

    this.ctx.clearRect(0, 0, this.cssW, this.cssH);
    this.canvasDrawn  = false;
    this.foreignPaint = false;
  }

  // For frames whose every draw goes through paintBody(); Firefox uploads a cleared canvas again even when it was blank
  clearDrawnCanvas (): void {
    if (this.canvasDrawn || !this.ownsCanvas) this.clearCanvas();
  }

  paintBody (body: DropletBody, options: PaintOptions = {}): void {
    if (!this.canPaint) {
      return;
    }

    const {
      fill   = this.fill(),
      cx     = 0,
      cy     = 0,
      alpha  = 1,
      ctx    = this.ctx,
      cssW   = this.cssW,
      cssH   = this.cssH,
      ring   = null,
      scaleX = 1,
      scaleY = 1,
      border = null,

      // A post-projection deform the physics shouldn't carry
      warp   = null,

      // Bodies painted in one frame pass distinct easeKeys so their colors don't share a track
      ease    = true,
      easeKey = 'body',
      opaque  = false,
      accent  = false,
    } = options;

    // Ring and border stay exact
    const surface = ease ? this.easeColor(easeKey, fill, this.frameDt || 0) : fill;

    const centerX = cssW / 2 + cx;
    const centerY = cssH / 2 + cy;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(centerX, centerY);
    ctx.rotate(body.state.rotateZ);

    if (scaleX !== 1 || scaleY !== 1) {
      ctx.scale(scaleX, scaleY);
    }

    this.paintedBodies.add(body);

    if (ring) {
      const outline = projectRing(body, ring.gap + ring.width / 2, warp, null);

      this.noteReach(ctx, outline, ring.width / 2, cssW);
      traceRing(ctx, outline, this.paintTension);
      ctx.lineWidth   = ring.width;
      ctx.strokeStyle = ring.color;
      ctx.lineJoin    = 'round';
      ctx.stroke();
    }

    // Only a custom painter reads points, so only it pays for the point objects and the frame
    const custom  = !this.painterFailed && this.paintSurface !== DropletElement.prototype.paintSurface;
    const objects = custom ? [] : null;
    const points  = projectRing(body, 0, warp, objects);
    // Traced on first use; a glass body left to a drawn lens never uses it
    const path    = deferredPath();
    const trace   = (): Path2D => tracePath(path, points, this.paintTension);

    this.noteReach(ctx, points, border ? border.width / 2 : 0, cssW);

    const frame = objects && buildFrame({
      ctx,
      points:  objects,
      resting: body.isResting(),
      dpr:     ctx === this.ctx || cssW <= 0 ? this.dpr : ctx.canvas.width / cssW,
      width:   cssW,
      height:  cssH,
      path:    trace(),
    });

    ctx.fillStyle = surface;

    const lights = this.litLights();
    const glass  = this.glassHost !== null && this.glassHost.paintBody(body, ctx, path, points, surface, opaque, accent, lights, centerX, centerY, cssW, cssH, scaleX, scaleY);
    const glazed = glassDrew();

    // paintLit or the glass host paints a lit surface entirely, so the painter and matte fill sit out here
    const isolate = lights !== null || glass;

    let painted = isolate;

    if (!isolate && frame) {
      // A custom painter must not leak state into the border pass, another body, or the next frame
      ctx.save();

      try {
        this.warnIfAsync(this.paintSurface(frame));
        painted = true;
      } catch (error) {
        this.painterFailed = true;
        console.error(`${LOG_PREFIX} painter error`, error);
      } finally {
        ctx.restore();
      }
    }

    // Outside the save/restore, so a failed painter's half-applied clip can't distort the matte fill
    if (!painted) {
      ctx.fill(trace());
    }

    if (lights && !glass) {
      // The cached sheen slides with the press tilt, inside AREA_PAD so it covers the outline
      const lean  = SHEEN_SHIFT * body.config.axisDepth / DEFAULT_CONFIG.axisDepth;
      const sheen = { x: clamp(-body.state.tiltY * lean, 1 - AREA_PAD, AREA_PAD - 1), y: clamp(-body.state.tiltX * lean, 1 - AREA_PAD, AREA_PAD - 1) };
      const place = { centerX, centerY, cssW, cssH, rotation: body.state.rotateZ, scaleX, scaleY, sheen };

      // A custom painter can paint this body again inside redraw, which reuses the scratch ring
      const lit = frame ? { x: points.x.slice(0, points.length), y: points.y.slice(0, points.length), length: points.length } : points;

      this.paintLit(ctx, trace(), lit, lights, surface, place, (target) => {
        target.fillStyle = surface;

        if (!frame || this.painterFailed) {
          target.fill(path);
          return;
        }

        target.save();

        try {
          this.warnIfAsync(this.paintSurface(Object.freeze({ ...frame, ctx: target })));
        } catch (error) {
          this.painterFailed = true;
          console.error(`${LOG_PREFIX} painter error`, error);
          target.restore();
          target.save();
          target.fill(path);
        } finally {
          target.restore();
        }
      }, !isolate, !frame, body);
    }

    const stroked = !!border && !(glass && this.borderIsOutline && this.glassHost!.rimDrawn);

    if (stroked) {
      ctx.lineWidth   = border!.width;
      ctx.strokeStyle = border!.color;
      ctx.lineJoin    = 'round';
      ctx.stroke(trace());
    }

    ctx.restore();

    if (ctx === this.ctx && (ring || !glass || stroked || glazed)) this.canvasDrawn = true;
  }

  // points are in ctx's current space; records the CSS px the curve, half its stroke, and OVERHANG_MARGIN need past the edge
  noteReach (ctx: CanvasRenderingContext2D, { x, y, length: n }: PointRing, stroke: number, cssW: number): void {
    const t0   = ctx.getTransform();
    const m    = reachMatrix;
    const w    = ctx.canvas.width;
    const h    = ctx.canvas.height;
    const unit = cssW > 0 ? w / cssW : 1;

    m[0] = t0.a;
    m[1] = t0.b;
    m[2] = t0.c;
    m[3] = t0.d;
    m[4] = t0.e;
    m[5] = t0.f;

    // Control points can overshoot the samples, so bound them the way innerBox() does
    const t = this.paintTension / 6;

    let slack = Infinity;

    for (let i = 0; i < n; i++) {
      const i0 = (i - 1 + n) % n;
      const i2 = (i + 1) % n;
      const i3 = (i + 2) % n;

      slack = slackAt(m, w, h, x[i]!, y[i]!, slack);
      slack = slackAt(m, w, h, x[i]! + (x[i2]! - x[i0]!) * t, y[i]! + (y[i2]! - y[i0]!) * t, slack);
      slack = slackAt(m, w, h, x[i2]! - (x[i3]! - x[i]!) * t, y[i2]! - (y[i3]! - y[i]!) * t, slack);
    }

    const widest = Math.max(Math.hypot(m[0]!, m[1]!), Math.hypot(m[2]!, m[3]!)) / unit;
    const need   = OVERHANG_MARGIN + stroke * widest - slack / unit;

    if (need > 0) {
      this.overflows.set(ctx, Math.max(need, this.overflows.get(ctx) ?? 0));
    }
  }

  // Light service hooks: light/index.ts measures every control before any repaints

  lightCanvases (): HTMLCanvasElement[] {
    return this.canvas ? [this.canvas] : [];
  }

  // A hidden canvas measures as an empty rect, which says nothing about where it will paint
  measureLight (): void {
    for (const canvas of this.lightCanvases()) {
      const rect = canvas.isConnected ? canvas.getBoundingClientRect() : null;

      if (rect && rect.width > 0 && rect.height > 0) {
        this.lightRects.set(canvas, rect);
      } else {
        this.lightRects.delete(canvas);
      }
    }
  }

  // A control whose light barely moved keeps sleeping, so a scene can push light every frame
  lightsChanged (): void {
    this.litGeneration = -1;

    const lights = this.litLights();

    // Point lights and regions care where the control sits, so a scroll counts
    const where = lights?.some(anchored)
      ? this.lightCanvases().map((canvas) => {
        const rect = this.lightRects.get(canvas);

        return rect ? `${Math.round(rect.left)},${Math.round(rect.top)}` : '';
      }).join(';')
      : '';

    // The cap and sheen pair come from the lights that reach the control; an unmeasured canvas counts as partly reached
    let capped = '';

    if (lights) {
      const rects = this.lightCanvases().map((canvas) => this.lightRects.get(canvas));
      const reach = lights.filter((light) => !light.region || rects.some((rect) => !rect || overlaps(light.region!, rect)));

      capped = capKey(reach, reach.some((light) => light.kind !== 'ambient' && light.region && rects.some((rect) => !rect || !covers(light.region!, rect))));
    }

    const signature = `${lightSignature(lights, true)}@${where}#${capped}${lights === PLAIN_LIGHTS ? '#plain' : ''}`;

    if (signature === this.litSignature) {
      return;
    }

    this.litSignature = signature;
    relight(this);
  }

  // null paints as unlit; a material's default rig stands in on a page with no lights
  litLights (): readonly Light[] | null {
    if (!this.motionProfile.lit) return null;

    const generation = lightGeneration();

    if (this.litGeneration !== generation) {
      this.litGeneration = generation;

      const page = this.isConnected ? lightsFor(this) : null;

      this.litCache = page === null && this.materialRecordCache.defaultLight ? defaultRig(isRTL(this)) : page;
    }

    if (this.litCache && this.litCache.length > 0) return this.litCache;

    if (plainPending(this)) return PLAIN_LIGHTS;

    noteUnlit(this);

    return null;
  }

  materialText (): RGB | null {
    if (!(this.constructor as typeof DropletElement).textOnFill) {
      return null;
    }

    // The label token where a control sets one, else the inherited text color
    if (this.textColorCache === undefined) {
      this.textColorCache = this.shadowRoot ? rgbOf(this.resolveColor('var(--jelly-label, var(--droplet-label, currentColor))')) : null;
    }

    return this.textColorCache;
  }

  paintLit (
    ctx: CanvasRenderingContext2D,
    path: Path2D,
    points: PointRing,
    lights: readonly Light[],
    surface: string,
    place: LitPlace,
    redraw: (target: CanvasRenderingContext2D) => void,
    painted = true,
    solid = false,
    owner: object | null = null,
    extra: readonly string[] = [],
  ): void {
    paintLitOn(this, ctx, path, points, lights, surface, place, redraw, painted, solid, owner, extra);
  }

  // A capsule track painted outside paintBody (slider, range); accents are redraw's other colors, for flash safety
  shadeTrack (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, surface: string, redraw: (target: CanvasRenderingContext2D) => void, accents?: () => string[]): void {
    const lights = this.litLights();

    if (!lights) {
      return;
    }

    const path  = new Path2D();
    const place = { centerX: 0, centerY: 0, cssW: this.cssW, cssH: this.cssH, rotation: 0, scaleX: 1, scaleY: 1 };

    path.roundRect(x, y, width, height, height / 2);

    this.paintLit(ctx, path, { x: Float64Array.of(x, x + width), y: Float64Array.of(y, y + height), length: 2 }, lights, surface, place, redraw, true, false, null, accents?.() ?? []);
  }

  /* True when glass painted the capsule and its filled span (canvas x, CSS px), so the track painter and shadeTrack() sit out */
  glassTrack (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, surface: string, from: number, to: number, accent: string): boolean {
    if (!this.glassHost) {
      return false;
    }

    return this.glassHost.paintTrack(ctx, x, y, width, height, this.cssW, this.cssH, surface, this.litLights(), from, to, accent);
  }

  // Painting is synchronous: whatever a returned promise draws lands on a cleared canvas
  warnIfAsync (result: unknown): void {
    if (this.asyncPainterWarned || !result || typeof (result as PromiseLike<unknown>).then !== 'function') {
      return;
    }

    this.asyncPainterWarned = true;
    console.warn(`${LOG_PREFIX} paintSurface() is synchronous; the returned promise is ignored`, this);
  }

  defaultFrame (dt: number): boolean {
    const body = this.body;

    if (!body || !this.canPaint) {
      return false;
    }

    body.update(dt);

    this.clearDrawnCanvas();
    this.paintBody(body, { ring: this.focusRing(), border: this.surfaceBorder(), accent: this.accentFill });

    return !body.isResting();
  }

  /* True when the body's fill is an accent color, which glass keeps tinted */
  get accentFill (): boolean {
    return false;
  }

  surfaceBorder (): Border | null {
    return null;
  }

  /* True when surfaceBorder() only traces the shape and shows no state, so a handed lens's rim replaces it */
  get borderIsOutline (): boolean {
    return false;
  }

  // Focus ring

  focusRing (): Ring | null {
    if (!this.focusVisible) {
      return null;
    }

    const styles = getComputedStyle(this);
    const width  = parseFloat(readToken(styles, 'ring-width')) || FOCUS_RING.width;
    const gap    = parseFloat(readToken(styles, 'ring-gap'));

    return { color: this.ringColor(styles), width, gap: Number.isFinite(gap) ? gap : FOCUS_RING.gap };
  }

  // --droplet-ring (usually the fill hue), softened, so the ring reads as part of the control
  ringColor (styles: CSSStyleDeclaration = getComputedStyle(this)): string {
    const [r, g, b, a] = this.rgbaTuple(
      `var(--jelly-ring, var(--droplet-ring, var(--jelly-color-border-focus, var(--droplet-color-border-focus, ${PALETTE['border-focus']}))))`,
    );

    // Canvas strokeStyle support for color(srgb … / .5) is inconsistent, so emit legacy rgba()
    return this.colorString([r, g, b, a * this.ringAlpha(styles)], { forceAlpha: true });
  }

  ringAlpha (styles: CSSStyleDeclaration = getComputedStyle(this)): number {
    const raw   = readToken(styles, 'ring-alpha');
    const alpha = parseFloat(raw) / (raw.endsWith('%') ? 100 : 1);

    return Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : FOCUS_RING.alpha;
  }

  // One track per key; frame-rate independent, with a 0.1 s time constant
  easeColor (key: string, expr: string, dt: number): string {
    const target = this.rgbaTuple(expr);

    const current = this.eased[key];

    if (!current || this.reducedMotion) {
      this.eased[key] = target;
      return this.colorString(target);
    }

    const settled =
      Math.abs(target[0] - current[0]) <= 0.4 &&
      Math.abs(target[1] - current[1]) <= 0.4 &&
      Math.abs(target[2] - current[2]) <= 0.4 &&
      Math.abs(target[3] - current[3]) <= 0.002;

    if (settled) {
      this.eased[key] = target;
      return this.colorString(target);
    }

    // The first frame after a park can arrive with dt = 0, which must hold the color, not snap it
    this.colorEasing = true;

    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10);

      for (const i of [0, 1, 2, 3] as const) {
        current[i] += (target[i] - current[i]) * k;
      }
    }

    return this.colorString(current);
  }

  // Keeping alpha stops short hex colors such as #fff0 from turning opaque through canvas animation
  rgbaTuple (expr: string): RGBA {
    const rgba = parseColor(this.resolveColor(String(expr)));

    if (!rgba) {
      return [0, 0, 0, 1];
    }

    const byte = (channel: number): number => Math.round(clamp(channel, 0, 1) * 255);

    return [byte(rgba[0]), byte(rgba[1]), byte(rgba[2]), clamp(rgba[3], 0, 1)];
  }

  rgbTriple (expr: string): number[] {
    return this.rgbaTuple(expr).slice(0, 3);
  }

  colorString ([r = 0, g = 0, b = 0, a = 1]: number[], { forceAlpha = false }: { forceAlpha?: boolean } = {}): string {
    const red   = Math.round(r);
    const green = Math.round(g);
    const blue  = Math.round(b);
    const alpha = Math.max(0, Math.min(1, a));

    if (!forceAlpha && alpha >= 0.9995) {
      return `rgb(${red}, ${green}, ${blue})`;
    }

    return `rgba(${red}, ${green}, ${blue}, ${Number(alpha.toFixed(4))})`;
  }

  mixColor (from: string, to: string, amount: number): string {
    const start = this.rgbaTuple(from);
    const end   = this.rgbaTuple(to);
    const t     = Math.max(0, Math.min(1, amount));
    const mixed = start.map((channel, index) => channel + ((end[index] ?? channel) - channel) * t);

    return this.colorString(mixed);
  }

  // Computed style keeps oklch() as oklch(), which rgbaTuple would misread, so color-mix forces sRGB.
  // A probe per expression keeps its color fixed, so a read never dirties style and stays live with no cache.
  resolveColor (expr: string): string {
    // colorString's output needs no probe, so a tween's per-frame strings can't flush the token probes
    const literal = CANVAS_RGB.exec(expr) ?? CANVAS_RGBA.exec(expr);

    if (literal && literal.slice(1, 4).every((channel) => Number(channel) <= 255) && Number(literal[4] ?? 1) <= 1) {
      return expr;
    }

    const probes = (this.colorProbes ??= new Map());

    let probe = probes.get(expr);

    if (probe) {
      probes.delete(expr);
    }

    // A shadow innerHTML rewrite drops the span; a disconnected host keeps it
    if (probe?.span.parentNode !== this.shadowRoot) {
      probe?.span.remove();
      probe = undefined;

      // color= values and theme token values make the set open-ended, so a full map recolors its least recently used probe
      const oldest = probes.size >= COLOR_PROBES ? probes.entries().next().value : undefined;

      if (oldest) {
        probes.delete(oldest[0]);

        if (oldest[1].span.parentNode === this.shadowRoot) probe = oldest[1];
        else oldest[1].span.remove();
      }

      if (!probe) {
        const span = document.createElement('span');

        span.setAttribute('aria-hidden', 'true');
        span.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none';
        this.shadowRoot!.appendChild(span);

        probe = { span, style: getComputedStyle(span) };
      }

      probe.span.style.color = `color-mix(in srgb, ${expr} 100%, transparent)`;
    }

    probes.set(expr, probe);

    // Jelly UI 1.1.0 declares probe, so the span last read stays reachable there
    this.probe = probe.span;

    return probe.style.color;
  }

  trackFocus (el: HTMLElement): void {
    el.addEventListener('focus', () => {
      this.focusVisible = el.matches(':focus-visible') || this.matches(':focus-visible');
      this.requestFrame();
    });

    el.addEventListener('blur', () => {
      this.focusVisible = false;
      this.requestFrame();
    });
  }

  useHostFocusTarget (el: HTMLElement | null): void {
    if (!el) {
      return;
    }

    this.hostFocusTarget = el;
    this.syncHostFocusTarget();

    if (!this.hostFocusHandler) {
      this.hostFocusHandler = (event: FocusEvent): void => {
        // An inner control holding focus keeps it, or a chip's remove button would bounce to the primary
        if (
          event.target !== this ||
          !this.hostFocusTarget ||
          this.shadowRoot?.activeElement
        ) {
          return;
        }
        this.hostFocusTarget.focus({ preventScroll: true });
      };

      this.addEventListener('focus', this.hostFocusHandler);
    }
  }

  syncHostFocusTarget (): void {
    if (!this.hostFocusTarget) {
      return;
    }

    this.hostFocusTarget.tabIndex = this.innerTabIndex(this.hasAttribute('disabled'));
  }

  // Re-run when the host tabindex changes; a control with a private inner tab stop overrides it
  syncTabStops (): void {
    this.syncHostFocusTarget();
  }

  // The host attribute places the shadow scope in page order, so the inner stop only opts in or out; jelly-* tags discard it
  innerTabIndex (disabled: boolean): number {
    if (isLegacy(this)) {
      this.removeAttribute('tabindex');
      return disabled ? -1 : 0;
    }

    return disabled || parseInt(this.getAttribute('tabindex') ?? '', 10) < 0 ? -1 : 0;
  }

  // Interaction helpers

  requestFrame (): void {
    if (!this.canPaint) {
      return;
    }

    engine.wake(this);
  }

  toLocal (clientX: number, clientY: number, body: DropletBody | null = this.body, g = pointerGeometry(this)): { x: number; y: number } {
    const vx = clientX - g.screenX;
    const vy = clientY - g.screenY;
    const m = g.inverse;
    const dx = m ? m[0] * vx + m[1] * vy : vx / g.sx;
    const dy = m ? m[2] * vx + m[3] * vy : vy / g.sy;

    const a   = -(body ? body.state.rotateZ : 0);
    const cos = Math.cos(a);
    const sin = Math.sin(a);

    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  pressAt (clientX: number, clientY: number, strength = 1.12, local?: { x: number; y: number }): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    local ??= this.toLocal(clientX, clientY);
    const poke = this.motionProfile.pressWave && this.stepsBody() ? this.body.config.pokeWave : 0;

    this.body.pressAtLocal(local.x, local.y, strength);

    // Scaled so pressAt's default strength launches pokeWave as set
    if (poke > 0) {
      this.body.wave(local, poke * strength / 1.12);
      this.waving = true;
    }

    this.requestFrame();
    if (this.body.mode === 'droplet') engine.prioritize(this);
  }

  /** Sends a wave both ways around the rim from `at`. The fronts meet on the opposite side and rebound. The feel's `bounce`, `viscosity`, and `spread` govern the wave. For an angle, give `at` in radians from the center, clockwise from `0` on the right. The default angle points up. You can also pass a viewport point such as a `PointerEvent`. A press or keyboard activation launches a wave on a `liquid`, `plasma`, or `gas` control with a stepped body. A feel without `pokeWave`, such as `gel`, `solid`, or `goo`, requires a `strength`. For example, use `ripple(undefined, 1)`. The call has no effect if you pass a `strength` that is not a positive finite number. It has no effect under reduced motion, on `jelly-*` tags, or on controls without a stepped body. The checkbox box and radio dot have no stepped body. A spinner with `type="dots"` uses SVG and has no stepped body. On `droplet-slider`, the thumb carries the wave. On `droplet-range`, an angle sends a wave around both thumbs and a point selects the nearer thumb. */
  ripple (at: number | { x: number; y: number } = -Math.PI / 2, strength?: number): void {
    const given   = strength !== undefined;
    const targets = this.reducedMotion || !this.motionProfile.pressWave || (given && !(Number.isFinite(strength) && strength > 0)) ? [] : this.waveTargets().filter((target) => given || target.body.config.pokeWave > 0);

    if (!targets.length) {
      return;
    }

    if (typeof at === 'number') {
      for (const target of targets) target.body.wave(at, strength ?? 1);
    } else {
      let nearest: { x: number; y: number; body: DropletBody } | null = null;
      let gap = Infinity;
      const geometry = pointerGeometry(this);

      for (const { body, cx } of targets) {
        const local = this.toLocal(at.x, at.y, body, geometry);

        if (Math.abs(local.x - cx) < gap) {
          gap     = Math.abs(local.x - cx);
          nearest = { x: local.x - cx, y: local.y, body };
        }
      }

      nearest!.body.wave(nearest!, strength ?? 1);
    }

    this.waving = true;
    this.requestFrame();
  }

  // The bodies frame() steps, with x offsets from the host center in CSS px; a wave on any other body never moves
  waveTargets (): Array<{ body: DropletBody; cx: number }> {
    return this.body ? [{ body: this.body, cx: 0 }] : [];
  }

  stepsBody (): boolean {
    return this.waveTargets().some((target) => target.body === this.body);
  }

  moveAt (clientX: number, clientY: number): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    const local = this.toLocal(clientX, clientY);

    this.body.moveToLocal(local.x, local.y);
    this.requestFrame();
    if (this.body.mode === 'droplet') engine.prioritize(this);
  }

  releaseBody (hold = true): void {
    if (!this.body) {
      return;
    }

    this.body.release(hold);
    this.requestFrame();
    if (this.body.mode === 'droplet') engine.prioritize(this);
  }

  centerPulse (strength = 1): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    const body = this.body;
    const poke = this.motionProfile.pressWave && this.stepsBody() ? body.config.pokeWave : 0;

    body.centerPulse(strength);

    // A wave from the center reaches the two rim points nearest it first, so it starts there at half strength each
    if (poke > 0) {
      const across = body.width >= body.height ? Math.PI / 2 : 0;

      body.wave(across, poke * strength / 2.24);
      body.wave(across - Math.PI, poke * strength / 2.24);
      this.waving = true;
    }

    this.requestFrame();
    if (this.body.mode === 'droplet') engine.prioritize(this);
  }

  centerPop (strength = 1): void {
    if (this.reducedMotion || !this.body) {
      return;
    }

    this.body.centerPop(strength);
    this.requestFrame();
  }

  pressStartsOnControl (event: Event, surface: Element): boolean {
    return pressStartsOnControl(event, surface);
  }

  get pressPointerId (): number | null {
    return this.pressControl.pointerId;
  }

  set pressPointerId (value: number | null) {
    this.pressControl.pointerId = value;
  }

  get keyboardActive (): boolean {
    return this.pressControl.keyHeld;
  }

  set keyboardActive (value: boolean) {
    this.pressControl.keyHeld = value;
  }

  preventReleaseOutsideActivation (button: HTMLElement): void {
    this.pressControl.guard(button);
  }

  protected cancelPress (keepGuard = false): void {
    this.pressControl.cancel(keepGuard);
  }

  wirePress (element: HTMLElement, options: PressOptions = {}): void {
    this.pressControl.wire(element, options);
  }

}

// Captured at load, so a wrapper later put on the base prototype also counts as a custom draw
const BASE_RUN_FRAME     = DropletElement.prototype.runFrame;
const BASE_DEFAULT_FRAME = DropletElement.prototype.defaultFrame;
const BASE_PAINT_BODY    = DropletElement.prototype.paintBody;

// Read through the instance on each call, so an instance field or a later wrapper counts as a custom draw
function drawsOwned (el: DropletElement): boolean {
  return OWNED_FRAMES.has(el.frame) && el.runFrame === BASE_RUN_FRAME && el.defaultFrame === BASE_DEFAULT_FRAME && el.paintBody === BASE_PAINT_BODY;
}

// Samples before and after, since a wrapper can remove itself mid-call; a clear inside the frame doesn't undo the mark
function paintFrame (el: DropletElement, dt: number): boolean {
  const owned = drawsOwned(el);

  try {
    return el.frame(dt);
  } finally {
    if (!owned || !drawsOwned(el)) el.foreignPaint = true;
  }
}

ownsCanvasFrame(DropletElement.prototype.frame);
