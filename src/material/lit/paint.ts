import { anchored, flashGuarded, normalizeLight, PLAIN_LIGHTS, surfaceGate } from '../../light/index.js';
import type { Light, ResolvedRegion } from '../../light/index.js';
import { relightAfter, shownOrParked } from '../../light/relight.js';
import type { Relightable } from '../../light/relight.js';
import { lightSignature } from '../../light/signature.js';
import type { RGBA } from '../../element/types.js';
import type { PointRing } from '../../element/painter.js';
import { engine } from '../../core/engine.js';

import { capKey, causticsOf, hasLiveLayers, incidences, isRimOnlyLive, maskRegion, paintShading, sampleGrid, shade, surfaceSampler } from '../index.js';
import type { Bounds, MaterialRecord, RGB, ShadePhase } from '../index.js';
import { AREA_PAD } from '../common.js';
import { rgbOf } from '../../utilities/color.js';

import { BAND_MARGIN, bandProbeFor, innerBox, presentBanded, recordBandProbe } from './band.js';
import type { BandHost } from './band.js';
import { liveLayer, RUN_STRETCH, SHADE_SETTLE, SHADE_STRETCH, shadeCaches, SHARP_STRETCH, LIVE_PIXELS, LIVE_SIDE } from './cache.js';
import type { Shaded, ShadeEntry } from './cache.js';
import { contains, covers, MAX_ZONE_PASSES, meet, overlaps, regionKey, remainderCovered } from './region.js';
import { deviceArea, DILATE, liveLayers, scratchFor, thicken } from './scratch.js';

// The element members lit paint reads, and the flags it raises for the engine
export interface LitHost extends Relightable, BandHost {
  readonly lightRects: WeakMap<HTMLCanvasElement, DOMRect>;
  readonly materialRecordCache: Readonly<MaterialRecord>;
  readonly glossKnob: number;
  readonly reducedMotion: boolean;
  lightMoving: boolean;
  causticsPlaying?: boolean;
  rgbaTuple (expr: string): RGBA;
  materialText (): RGB | null;
}

export interface LitPlace {
  centerX: number;
  centerY: number;
  cssW: number;
  cssH: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  sheen?: { x: number; y: number };
}

// With painted false, redraw draws the body; solid says it only fills path with surface; points are in ctx's current space
export function paintLit (
  host: LitHost,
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
  if (!points.length) {
    if (!painted) redraw(ctx);
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const x = points.x[i]!;
    const y = points.y[i]!;

    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  const bounds: Bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };

  const { centerX, centerY, cssW, cssH, rotation, scaleX, scaleY } = place;

  const positional = lights.some(anchored);
  const canvas     = 'getBoundingClientRect' in ctx.canvas ? ctx.canvas as HTMLCanvasElement : null;

  let rect = canvas ? host.lightRects.get(canvas) : undefined;

  if (!rect && positional && canvas) {
    const measured = canvas.getBoundingClientRect();

    if (measured.width > 0 && measured.height > 0) {
      rect = measured;
      host.lightRects.set(canvas, rect);
    }
  }

  // Canvas CSS px to viewport px per axis (an ancestor transform can scale the canvas)
  const unitX = rect && cssW > 0 ? rect.width / cssW : 1;
  const unitY = rect && cssH > 0 ? rect.height / cssH : 1;
  const cos   = Math.cos(rotation);
  const sin   = Math.sin(rotation);
  const bx    = (bounds.x + bounds.w / 2) * scaleX;
  const by    = (bounds.y + bounds.h / 2) * scaleY;
  const hw    = (bounds.w / 2) * scaleX;
  const hh    = (bounds.h / 2) * scaleY;
  const vx    = (rect?.left ?? 0) + (centerX + cos * bx - sin * by) * unitX;
  const vy    = (rect?.top ?? 0) + (centerY + sin * bx + cos * by) * unitY;
  const ex    = (Math.abs(cos) * hw + Math.abs(sin) * hh) * unitX;
  const ey    = (Math.abs(sin) * hw + Math.abs(cos) * hh) * unitY;
  const box   = { left: vx - ex, right: vx + ex, top: vy - ey, bottom: vy + ey };

  const everywhere: Light[] = [];
  const zones = new Map<string, { region: ResolvedRegion; lights: Light[] }>();

  for (const light of lights) {
    const region = light.region;

    if (!region || covers(region, box)) {
      everywhere.push(light);
      continue;
    }

    if (!overlaps(region, box)) continue;

    const key  = regionKey(region);
    const zone = zones.get(key) ?? { region, lights: [] };

    zone.lights.push(light);
    zones.set(key, zone);
  }

  // The center zone paints unmasked when the others cover the rest, so complementary regions meet seamlessly
  let baseKey: string | null = null;

  for (const [key, zone] of zones) {
    const others = [...zones.values()].filter((other) => other !== zone).map((other) => other.region);

    if (contains(zone.region, vx, vy) && remainderCovered(zone.region, others, box)) {
      baseKey = key;
      break;
    }
  }

  // With easing off a raw token or keyword arrives, so it is resolved before its channels are read
  const [r, g, b, opacity] = host.rgbaTuple(surface);
  const fill     = [r / 255, g / 255, b / 255] as const;
  const material = host.materialRecordCache;

  const gloss    = host.glossKnob;
  const text     = host.materialText();

  let hold: Light | null = null;

  if (flashGuarded(lights)) {
    const fills   = [fill, ...extra.map(rgbOf)];
    // The painter's local frame, so the samples see the rotated body's gradients
    const box     = {
      x: vx, y: vy, ex: bounds.w / 2, ey: bounds.h / 2, rotation,
      toView: [unitX * cos * scaleX, -unitX * sin * scaleY, unitY * sin * scaleX, unitY * cos * scaleY] as const,
    };
    const grid    = sampleGrid(cssW * unitX, cssH * unitY, fills.length);
    const sampler = surfaceSampler(fills, text, lights, material, gloss, box, grid);
    const plainly = (): number[] => surfaceSampler(fills, text, [], material, gloss, box, grid).levels(1);
    const gate    = surfaceGate(host, owner ?? host, grid, host.ownerDocument, performance.now(), plainly);
    const full    = sampler.levels(1);
    const asked   = gate.check(full);

    let gain    = 1;
    let only: number | undefined;
    let showing = full;

    if (!asked.ok) {
      relightAfter(host, asked.wait);

      // Side-light shadow brightens as gain falls, so a bisected gain can miss; the last held gain, then 0, back it up
      const search = (mask?: number): number | null => {
        const fits = (g: number): boolean => gate.check(sampler.levels(g, mask)).ok;

        // A hold keeps its gain until a slot frees, which spares the search and can't oscillate
        if (mask === undefined && gate.gain < 1 && fits(gate.gain)) return gate.gain;

        let lo = 0;
        let hi = 1;

        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;

          if (fits(mid)) lo = mid;
          else hi = mid;
        }

        return [lo, gate.gain, 0].find(fits) ?? null;
      };

      // Lights that reach held points only dim alone, so the rest of the surface keeps its light
      let alone = 0;

      lights.forEach((_, i) => {
        const bit = 1 << i;

        if (sampler.masks.some((mask) => mask & bit) && sampler.masks.every((mask, p) => !(mask & bit) || asked.blocked[p])) alone |= bit;
      });

      const part = alone ? search(alone) : null;

      if (part !== null) {
        gain = part;
        only = alone;
      } else {
        gain = search() ?? 0;
      }

      showing = sampler.levels(gain, only);
    }

    gate.record(showing, only === undefined ? gain : 1, lights === PLAIN_LIGHTS, gain < 1);

    if (gain < 1) {
      const dimmed = new Set(lights.filter((_, i) => only === undefined || only & (1 << i)));
      const dim    = (list: Light[]): Light[] => list.map((light) => (dimmed.has(light) ? Object.freeze({ ...light, intensity: light.intensity * gain }) : light));

      everywhere.splice(0, everywhere.length, ...dim(everywhere));

      for (const zone of zones.values()) zone.lights = dim(zone.lights);

      if (only === undefined) hold = normalizeLight({ kind: 'ambient', intensity: gain, id: '~hold' });
    }

    // A plain transition that lands draws as unlit does, so its last frame matches the unlit path exactly
    if (lights === PLAIN_LIGHTS && gain === 1) {
      if (!painted) redraw(ctx);
      return;
    }
  }

  // The painting space to viewport px, so caustics run continuously across controls
  const toViewport = new DOMMatrix()
    .translateSelf(rect?.left ?? 0, rect?.top ?? 0)
    .scaleSelf(unitX, unitY)
    .translateSelf(centerX, centerY)
    .rotateSelf((rotation * 180) / Math.PI)
    .scaleSelf(scaleX, scaleY);
  const still = host.reducedMotion;
  const step  = still ? 0 : engine.causticStep();
  const time  = step / engine.causticHz;
  // Off screen, caustics hold their frame until the control enters view
  const play  = (): void => { if (!still && shownOrParked(host)) host.causticsPlaying = true; };

  const shadingFor = (zoneLights: Light[]): Shaded => {
    const seen = incidences(zoneLights, vx, vy, rotation);

    return { shading: shade(fill, text, seen.ambient, seen.lights, material), ambient: seen.ambient, caustics: causticsOf(zoneLights) };
  };

  let listed: { x: number; y: number }[] | null = null;

  const shadeInto = (target: CanvasRenderingContext2D, zoneLights: Light[], phase: ShadePhase = 'all', known: Shaded | null = null): void => {
    if (!zoneLights.length) return;

    const { shading, ambient, caustics } = known ?? shadingFor(zoneLights);

    if (caustics.length && phase !== 'fixed') play();

    target.save();
    paintShading(target, path, bounds, shading, material, gloss, { get points () { return listed ??= pointList(points); }, fill, toViewport, time, ambient, caustics }, phase);
    target.restore();
  };

  const device = ctx.getTransform();
  const pxW    = ctx.canvas.width;
  const pxH    = ctx.canvas.height;
  const area   = deviceArea(device, bounds, pxW, pxH);

  if (area.w <= 0 || area.h <= 0) {
    if (!painted) redraw(ctx);
    return;
  }

  // A blend over a partly covered pixel paints its neutral color (screen's black, multiply's white) into
  // the uncovered part, a fringe on every edge; so light shades an opaque copy that takes its alpha back
  const faint = ctx.globalAlpha < 0.999 || opacity < 1;
  const plain = solid && !faint;

  // A wobbling or sliding body under steady light reuses its shading, stretched; only the live layers repaint
  const cachedShade = (key: object, zoneLights: Light[]): ShadeEntry | null => {
    const scale = Math.hypot(device.a, device.b) || 1;
    const sig   = [
      surface, text?.join(',') ?? '', material.diffuse, material.specular, material.sharpness, material.rim, gloss,
      lightSignature(zoneLights, true), capKey(zoneLights), Math.round(rotation * 100), Math.round(scale * 20),
      zoneLights.some((light) => light.kind === 'point') ? `${Math.round(vx / 2)},${Math.round(vy / 2)}` : '',
    ].join('|');

    const entry   = shadeCaches.get(key);
    const stretch = entry ? Math.max(Math.abs(bounds.w / entry.bounds.w - 1), Math.abs(bounds.h / entry.bounds.h - 1)) : Infinity;
    const now     = performance.now();

    // The body's layout size, which a resize sets exactly and the outline's ripple or wave never moves
    const layout  = key as { width?: number; height?: number };
    const layoutW = layout.width ?? bounds.w;
    const layoutH = layout.height ?? bounds.h;

    if (entry && (layoutW !== entry.seenW || layoutH !== entry.seenH)) {
      entry.changedAt = now;
      entry.seenW = layoutW;
      entry.seenH = layoutH;
    }

    const running = !!entry && now - entry.changedAt < SHADE_SETTLE;
    const pending = !!entry && (layoutW !== entry.shadedW || layoutH !== entry.shadedH);

    if (entry && entry.key === sig && stretch < (running ? RUN_STRETCH : SHADE_STRETCH) && (running || !pending)) {
      // Awake until the size holds, so the settled frame re-shades at the size it landed on
      if (pending) host.lightMoving = true;

      return entry;
    }

    const boxW   = bounds.w + 2 * AREA_PAD;
    const boxH   = bounds.h + 2 * AREA_PAD;
    const canvas = entry?.canvas ?? ctx.canvas.ownerDocument.createElement('canvas');
    const w      = Math.max(1, Math.ceil(boxW * scale));
    const h      = Math.max(1, Math.ceil(boxH * scale));

    if (canvas.width !== w)  canvas.width  = w;
    if (canvas.height !== h) canvas.height = h;

    const c = canvas.getContext('2d');

    if (!c) return null;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, w, h);
    c.setTransform(w / boxW, 0, 0, h / boxH, -(bounds.x - AREA_PAD) * (w / boxW), -(bounds.y - AREA_PAD) * (h / boxH));
    c.fillStyle = surface;
    c.fillRect(bounds.x - AREA_PAD, bounds.y - AREA_PAD, boxW, boxH);

    const known = shadingFor(zoneLights);

    shadeInto(c, zoneLights, 'fixed', known);

    // Decided once per entry: the stretch stays under RUN_STRETCH until the next rebuild, so the path never flips mid-run
    const reach  = 1 + RUN_STRETCH + 0.01;
    const liveOk = w * reach <= LIVE_SIDE && h * reach <= LIVE_SIDE && w * h * reach * reach <= LIVE_PIXELS;
    const live   = liveOk ? entry?.live ?? null : null;

    if (entry?.live && !live) {
      entry.live.width  = 0;
      entry.live.height = 0;
    }

    const fresh: ShadeEntry = {
      key: sig, canvas, bounds: { ...bounds }, ...known,
      live, liveOk, liveKey: '', liveW: 0, liveH: 0, liveTouched: now,
      shadedW: layoutW, shadedH: layoutH, seenW: layoutW, seenH: layoutH, changedAt: entry?.changedAt ?? -Infinity,
    };

    if (entry) liveLayers.delete(entry);
    if (live) liveLayers.add(fresh);

    shadeCaches.set(key, fresh);

    return fresh;
  };

  const lit        = baseKey ? [...everywhere, ...zones.get(baseKey)!.lights] : everywhere;
  const baseLights = lit.length || !hold ? lit : [hold];
  const zoned      = rect !== undefined && zones.size > (baseKey ? 1 : 0);
  const cached     = plain && !painted && !zoned && owner && baseLights.length ? cachedShade(owner, baseLights) : null;

  // One opaque, pre-shaded draw through the outline's clip: no blend touches an edge pixel, and a second draw
  // would apply the edge coverage twice. Not a pattern: a per-frame pattern from the live canvas stalls Firefox 90–270 ms
  if (cached) {
    const w     = cached.canvas.width;
    const h     = cached.canvas.height;
    const boxW  = bounds.w + 2 * AREA_PAD;
    const boxH  = bounds.h + 2 * AREA_PAD;
    const now   = performance.now();
    const scale = Math.hypot(device.a, device.b) || 1;

    // The live layers redraw only when the outline moves (or caustics play), so a resting body is one draw
    const moving = hasLiveLayers(material, cached.caustics.length);

    // While a resize runs, a layer stretched past SHARP_STRETCH is built at the outline's size;
    // a wobble keeps the cached size, which measures cheaper in Chromium and WebKit
    const fitW  = Math.max(1, Math.ceil(boxW * scale));
    const fitH  = Math.max(1, Math.ceil(boxH * scale));
    const sizing = now - cached.changedAt < SHADE_SETTLE || cached.shadedW !== cached.seenW || cached.shadedH !== cached.seenH;
    const nearW  = Math.abs(fitW / w - 1) < SHARP_STRETCH;
    const nearH  = Math.abs(fitH / h - 1) < SHARP_STRETCH;
    const exact  = !sizing || (nearW && nearH);
    // Firefox resamples a canvas scaled on both axes per pixel (1.6–2.1 ms at 1369 × 803) and on one in 0.3–0.45 ms, so a near axis keeps the cache's size
    const liveW = exact || nearW ? w : fitW;
    const liveH = exact || nearH ? h : fitH;

    const sheenX = place.sheen?.x ?? 0;
    const sheenY = place.sheen?.y ?? 0;

    let block: HTMLCanvasElement | null = cached.canvas;
    let blockW = w;
    let blockH = h;

    // A frame that reuses the cached caustics asks for the next step too
    if (cached.caustics.length) play();

    if (moving) {
      block = cached.liveOk ? liveLayer(host.ownerDocument, cached, liveW, liveH, exact, !sizing, now, (lc) => {
        lc.setTransform(liveW / boxW, 0, 0, liveH / boxH, -(bounds.x - AREA_PAD) * (liveW / boxW), -(bounds.y - AREA_PAD) * (liveH / boxH));
        shadeInto(lc, baseLights, 'live', cached);
      }, [
        `${material.glint},${material.transmission},${material.meniscus}`,
        outlineKey(points),
        `${Math.round(bounds.x)},${Math.round(bounds.y)},${Math.round(bounds.w)},${Math.round(bounds.h)}`,
        cached.caustics.length ? `${Math.round(toViewport.e)},${Math.round(toViewport.f)},${step}` : '',
        `${Math.round(sheenX * 4)},${Math.round(sheenY * 4)}`,
      ].join('#'), sheenX * liveW / boxW, sheenY * liveH / boxH) : null;

      blockW = cached.liveW;
      blockH = cached.liveH;
    }

    if (block) {
      // Firefox's software canvas filters a fractionally placed image per pixel; near its cached size,
      // or stretched with nothing crisp in it, unfiltered sampling stays within half a pixel
      const axisAligned = Math.abs(device.b) < 1e-6 && Math.abs(device.c) < 1e-6;
      const near        = Math.abs(device.a * boxW / blockW - 1) < SHARP_STRETCH && Math.abs(device.d * boxH / blockH - 1) < SHARP_STRETCH;
      const rimOnly     = isRimOnlyLive(material, cached.caustics.length);

      const stretched = axisAligned && !near && rimOnly && block !== cached.canvas && points.length >= 3;
      const probe = stretched ? bandProbeFor(ctx.canvas, host, material) : null;

      if (probe?.band) {
        const inner = innerBox(points, bounds, BAND_MARGIN);

        if (inner && presentBanded(ctx, block, blockW, blockH, device, path, bounds.x - AREA_PAD, bounds.y - AREA_PAD, boxW, boxH, inner)) {
          return;
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.clip(path);

      if (axisAligned && (near || block === cached.canvas)) {
        ctx.imageSmoothingEnabled = false;
      }

      // A live layer took the sheen under its rim; the bare cache slides whole
      const slide = block === cached.canvas;
      const sampling = probe !== null && probe.band === undefined;
      const start = sampling ? performance.now() : 0;

      ctx.drawImage(block, 0, 0, blockW, blockH, bounds.x - AREA_PAD + (slide ? sheenX : 0), bounds.y - AREA_PAD + (slide ? sheenY : 0), boxW, boxH);
      const elapsed = sampling ? performance.now() - start : 0;
      ctx.restore();

      if (sampling) recordBandProbe(probe, elapsed);
      return;
    }
  }

  const work  = scratchFor(0, area, device);

  if (!work) {
    if (!painted) redraw(ctx);
    return;
  }

  const base = (target: CanvasRenderingContext2D): void => {
    // A plain fill needs no edge at all: the mask cuts the shape out of an opaque block
    if (plain) {
      target.fillStyle = surface;
      target.fillRect(bounds.x - AREA_PAD, bounds.y - AREA_PAD, bounds.w + 2 * AREA_PAD, bounds.h + 2 * AREA_PAD);
      return;
    }

    if (faint) {
      redraw(target);
      thicken(target, area);
      return;
    }

    // Opaque but not plain: dilate, then draw the original over it
    const m = target.getTransform();

    for (const [dx, dy] of DILATE) {
      target.setTransform(m.a, m.b, m.c, m.d, m.e + dx, m.f + dy);
      redraw(target);
    }

    target.setTransform(m);
  };

  base(work);
  shadeInto(work, baseLights);

  if (rect && zoned) {
    const dprX  = cssW > 0 ? pxW / cssW : 1;
    const dprY  = cssH > 0 ? pxH / cssH : 1;
    const parts = [...zones.entries()];

    // Every non-base zone gets a pass, then overlaps one size at a time, so larger overlaps paint over their zones
    type Pass = { region: ResolvedRegion; lights: Light[]; last: number };

    const passes: Pass[] = [];

    let level: Pass[] = parts.map(([, zone], i) => ({ region: zone.region, lights: zone.lights, last: i }));

    level.forEach((pass, i) => {
      if (parts[i]![0] !== baseKey) passes.push(pass);
    });

    while (level.length && passes.length < MAX_ZONE_PASSES) {
      const next: Pass[] = [];

      for (const pass of level) {
        for (let i = pass.last + 1; i < parts.length && passes.length < MAX_ZONE_PASSES; i++) {
          const shared = meet(pass.region, parts[i]![1].region);

          if (!shared || !overlaps(shared, box)) continue;

          const grown = { region: shared, lights: [...pass.lights, ...parts[i]![1].lights], last: i };

          next.push(grown);
          passes.push(grown);
        }
      }

      level = next;
    }

    for (const pass of passes) {
      const side = scratchFor(1, area, device);

      if (!side) break;

      side.globalAlpha = work.globalAlpha;

      base(side);
      shadeInto(side, [...everywhere, ...pass.lights]);

      // The mask works in this canvas's CSS px, not viewport px
      const r = pass.region;

      side.setTransform(dprX, 0, 0, dprY, -area.x, -area.y);
      side.globalAlpha = 1;
      maskRegion(side, {
        top:     (r.top - rect.top) / unitY,
        bottom:  (r.bottom - rect.top) / unitY,
        left:    (r.left - rect.left) / unitX,
        right:   (r.right - rect.left) / unitX,
        feather: (2 * r.feather) / (unitX + unitY),
      }, cssW, cssH);

      work.save();
      work.setTransform(1, 0, 0, 1, 0, 0);
      work.globalAlpha = 1;
      work.globalCompositeOperation = 'source-over';
      work.drawImage(side.canvas, 0, 0, area.w, area.h, 0, 0, area.w, area.h);
      work.restore();
    }
  }

  // An unpainted body takes back its alpha map (coverage, fill alpha, and the body's alpha)
  if (!painted) {
    work.save();
    work.setTransform(1, 0, 0, 1, 0, 0);
    work.beginPath();
    work.rect(0, 0, area.w, area.h);
    work.clip();
    work.globalCompositeOperation = 'destination-in';

    if (plain) {
      work.setTransform(device.a, device.b, device.c, device.d, device.e - area.x, device.f - area.y);
      work.globalAlpha = ctx.globalAlpha;
      work.fillStyle   = surface;
      work.fill(path);
    } else {
      const mask = scratchFor(1, area, device);

      if (mask) {
        mask.globalAlpha = ctx.globalAlpha;
        redraw(mask);
        work.drawImage(mask.canvas, 0, 0, area.w, area.h, 0, 0, area.w, area.h);
      }
    }

    work.restore();
  }

  // A painted surface (a track) is the bottom layer of its canvas, so atop is exact
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = painted ? 'source-atop' : 'source-over';
  ctx.drawImage(work.canvas, 0, 0, area.w, area.h, area.x, area.y, area.w, area.h);
  ctx.restore();
}

// Only water's edge finder reads extras.points, so the objects wait for it
function pointList ({ x, y, length }: PointRing): { x: number; y: number }[] {
  const list = new Array<{ x: number; y: number }>(length);

  for (let i = 0; i < length; i++) list[i] = { x: x[i]!, y: y[i]! };

  return list;
}

function outlineKey ({ x, y, length }: PointRing): string {
  const step  = Math.max(1, Math.floor(length / 12));
  const parts: string[] = [];

  for (let i = 0; i < length; i += step) parts.push(`${Math.round(x[i]! * 4)},${Math.round(y[i]! * 4)}`);

  return parts.join(';');
}
