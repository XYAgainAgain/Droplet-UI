import { parseColor } from '../../utilities/color.js';
import type { RGBA } from '../../utilities/color.js';

const normalizers = new WeakMap<Document, CanvasRenderingContext2D | null>();

// Canvas serializes any color it accepts as hex or rgba(), which parseColor reads
function readColor (doc: Document, value: string): RGBA | null {
  const direct = parseColor(value);

  if (direct) return direct;

  let ctx = normalizers.get(doc);

  if (ctx === undefined) {
    ctx = doc.createElement('canvas').getContext('2d');
    normalizers.set(doc, ctx);
  }

  if (!ctx) return null;

  // A rejected value leaves the seed in place, so two seeds tell it from a real color
  ctx.fillStyle = '#010203';
  ctx.fillStyle = value;

  const first = String(ctx.fillStyle);

  ctx.fillStyle = '#040506';
  ctx.fillStyle = value;

  return first === String(ctx.fillStyle) ? parseColor(first) : null;
}

// The flat tree, where a slotted element paints inside its slot
function above (el: Element): Element | null {
  if (el.assignedSlot) return el.assignedSlot;
  if (el.parentElement) return el.parentElement;

  const root = el.parentNode;

  return root && 'host' in root ? (root as ShadowRoot).host : null;
}

/** Writes the background colors behind `host` at rest, composited, into `out` (sRGB 0–1); false at a background image or an unreadable color. */
// Reads computed styles, so it runs in the measure phase only
export function pageBehind (host: Element, out: [number, number, number]): boolean {
  const doc  = host.ownerDocument;
  const view = doc.defaultView;

  if (!view) return false;

  const layers: RGBA[] = [];
  let opaque = false;

  for (let el: Element | null = host; el && !opaque; el = above(el)) {
    const style = view.getComputedStyle(el);

    // No box, so no background paints
    if (style.display === 'contents') continue;
    if (style.backgroundImage !== 'none') return false;

    const color = readColor(doc, style.backgroundColor);

    if (!color) return false;
    if (color[3] <= 0) continue;

    layers.push(color);
    opaque = color[3] >= 1;
  }

  if (!opaque) {
    const page = doc.documentElement && readColor(doc, view.getComputedStyle(doc.documentElement).getPropertyValue('--droplet-color-background-default').trim());

    if (!page) return false;

    page[3] = 1;
    layers.push(page);
  }

  // sRGB-encoded source-over, as CSS composites backgrounds
  for (let c = 0; c < 3; c++) {
    let value = 0;

    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i]!;

      value = layer[c]! * layer[3] + value * (1 - layer[3]);
    }

    out[c] = Math.min(1, Math.max(0, value));
  }

  return true;
}

/** Writes the flat color `scrim` lays over `panel` into `out` (sRGB 0–1, alpha last); false when it is hidden, clear, unreadable, or misses part of the panel. */
// Reads computed styles and layout, so it runs in the measure phase only
export function scrimOver (scrim: Element, panel: Element, out: [number, number, number, number]): boolean {
  const doc  = scrim.ownerDocument;
  const view = doc.defaultView;

  if (!view || !scrim.isConnected) return false;

  const style = view.getComputedStyle(scrim);

  if (style.display === 'none' || style.visibility !== 'visible' || style.backgroundImage !== 'none') return false;

  const color   = readColor(doc, style.backgroundColor);
  const opacity = Number.parseFloat(style.opacity);

  if (!color || !(opacity > 0) || color[3] <= 0) return false;

  const over  = scrim.getBoundingClientRect();
  const under = panel.getBoundingClientRect();

  if (over.left > under.left || over.top > under.top || over.right < under.right || over.bottom < under.bottom) return false;

  out[0] = color[0];
  out[1] = color[1];
  out[2] = color[2];
  out[3] = color[3] * Math.min(1, opacity);

  return true;
}
