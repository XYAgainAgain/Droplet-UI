import { afterEach, describe, expect, test } from 'vitest';
import { page, server } from 'vitest/browser';

import { engine } from '../../core/engine.js';
import type { DropletElement } from '../../element/index.js';
import { mount, raf } from '../../testing/index.js';
import '../../testing/define-all.js';

import { registerPreset } from '../../presets/index.js';

import { LAYER_REFRACT, refractEngine, setGlassRefraction } from './css.js';
import { GLASS_SOURCE_ATTRIBUTE } from './mirror.js';
import { SURFACE_FILL } from './surface.js';

// Playwright's Firefox and WebKit screenshots show no backdrop-filter at all, even headed
const chromiumOnly = server.browser !== 'chromium';

const STRIPES = 'background:repeating-linear-gradient(90deg,#000 0 2px,#fff 2px 4px)';

// 2 px stripes step 255 every other column
const STRIPE_CONTRAST = 127.5;
// Blurred stripes keep less than this share of the contrast sharp ones show through the same fill
const BLURRED = 0.15;
const SHARP = 0.8;
// Levels the flat middle may change when the term goes on: byte 128 pushes scale / 510 px, under one px
const MIDDLE = 1;

const cleanup: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  for (const undo of cleanup.splice(0)) await undo();
});

async function until (done: () => boolean, ms = 8000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

interface Shot {
  at (x: number, y: number): number;
  // Mean luminance step between neighbor columns over `run` px from (x, y), stepping `dir` px per column
  contrast (x: number, y: number, run?: number, dir?: number): number;
}

// Page px, relative to `frame`
async function shoot (frame: HTMLElement): Promise<Shot> {
  const img = new Image();

  img.src = `data:image/png;base64,${await page.screenshot({ element: frame, save: false })}`;
  await img.decode();

  const canvas = document.createElement('canvas');

  canvas.width = img.width;
  canvas.height = img.height;

  const ctx = canvas.getContext('2d')!;

  ctx.drawImage(img, 0, 0);

  const data = ctx.getImageData(0, 0, img.width, img.height).data;
  const scale = img.width / frame.getBoundingClientRect().width;
  const at = (x: number, y: number): number => {
    const i = 4 * (Math.round(y * scale) * img.width + Math.round(x * scale));

    return (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
  };

  return {
    at,
    contrast (x, y, run = 8, dir = 1) {
      let sum = 0;

      for (let i = 0; i < run; i++) sum += Math.abs(at(x + dir * (i + 1), y) - at(x + dir * i, y));

      return sum / run;
    },
  };
}

const settled = (): boolean => !(engine as unknown as { running: boolean }).running;

const layerOf = (el: Element): HTMLElement | null => el.shadowRoot!.querySelector<HTMLElement>('[part~="glass"]');

const faded = (el: Element): boolean => {
  const layer = layerOf(el);

  return !!layer && layer.getAnimations().length === 0 && getComputedStyle(layer).opacity === '1';
};

describe.skipIf(chromiumOnly)('the CSS layer in real pixels', () => {

  test('a card blurs inside its body and its corners, nothing past its edge, and nothing at low', async () => {
    const of = refractEngine.of;

    // The bezel's stretch outlives the blur, so this reads the blur alone
    refractEngine.of = () => 'gecko';
    cleanup.push(() => {
      refractEngine.of = of;
    });

    const host = mount(`<div style="position:relative;width:420px;height:300px;${STRIPES}"><droplet-card material="smoked" quality="high" contrast="none" idle="none" style="position:absolute;left:40px;top:40px;display:block;width:320px;height:220px"></droplet-card></div>`);
    const frame = host.firstElementChild as HTMLElement;

    cleanup.push(() => host.remove());

    const card = frame.querySelector('droplet-card') as DropletElement;

    await until(() => settled() && card.renderingTier === 'blur' && faded(card));
    await raf();

    const shot = await shoot(frame);
    const radius = Number.parseFloat(getComputedStyle(card.shadowRoot!.querySelector('.card')!).borderTopLeftRadius) || 22;
    const arc = radius * (1 - Math.SQRT1_2);
    const box = { left: 40, top: 40, right: 360, bottom: 260 };
    const center = shot.contrast(192, 150, 16);
    const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => {
      const x = sx! > 0 ? box.left + arc + 3 : box.right - arc - 3;
      const y = sy! > 0 ? box.top + arc + 3 : box.bottom - arc - 3;

      return shot.contrast(x, y, 5, sx!);
    });
    const side = shot.contrast(200, box.top - 3, 16);
    const outsideCorner = shot.contrast(box.left + arc - 3, box.top + arc - 3, 4, -1);

    card.setAttribute('quality', 'low');
    await until(() => settled() && card.renderingTier === 'tint' && layerOf(card)?.style.getPropertyValue('opacity') !== '1');
    await raf();

    const sharpUnder = (await shoot(frame)).contrast(192, 150, 16);

    console.log(`chromium card contrast: fill alpha ${(1 - sharpUnder / STRIPE_CONTRAST).toFixed(3)}, center at low ${sharpUnder.toFixed(1)}, center ${center.toFixed(1)}, corners ${corners.map((c) => c.toFixed(1)).join(' ')}, 3 px off the side ${side.toFixed(1)}, 3 px off the corner ${outsideCorner.toFixed(1)}`);

    expect(sharpUnder, 'the stripes show through the fill at low').toBeGreaterThan(10);
    expect(center).toBeLessThan(BLURRED * sharpUnder);

    for (const corner of corners) expect(corner).toBeLessThan(BLURRED * sharpUnder);

    expect(side).toBeGreaterThan(SHARP * STRIPE_CONTRAST);
    expect(outsideCorner).toBeGreaterThan(SHARP * STRIPE_CONTRAST);
  });

  test('a card at high bends the stripes in its bezel and leaves its middle', async () => {
    registerPreset('material', 'css-deep-clear', { specular: 0.8, glass: { blur: 0.5 } }, { override: true });
    setGlassRefraction(true);
    cleanup.push(() => setGlassRefraction(false));

    const host = mount(`<div style="position:relative;width:420px;height:300px;${STRIPES}"><droplet-card material="css-deep-clear" quality="high" contrast="none" idle="none" style="position:absolute;left:40px;top:40px;display:block;width:320px;height:220px"></droplet-card></div>`);
    const frame = host.firstElementChild as HTMLElement;

    cleanup.push(() => host.remove());

    const card = frame.querySelector('droplet-card') as DropletElement;

    await until(() => settled() && card.renderingTier === 'refract' && faded(card));
    await raf();

    const on = await shoot(frame);
    const layer = layerOf(card)!;
    const term = layer.style.getPropertyValue(LAYER_REFRACT);

    layer.style.removeProperty(LAYER_REFRACT);
    await raf();
    await raf();

    const off = await shoot(frame);

    layer.style.setProperty(LAYER_REFRACT, term);

    const differ = (x0: number, y0: number, x1: number, y1: number): number => {
      let sum = 0;
      let n = 0;

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++, n++) sum += Math.abs(on.at(x, y) - off.at(x, y));
      }

      return sum / n;
    };
    // Vertical stripes show only the x push, so the bands are the left and right sides
    const left = differ(43, 120, 70, 180);
    const right = differ(330, 120, 357, 180);
    const middle = differ(140, 110, 260, 190);

    console.log(`chromium refraction, mean level change against the term off: left bezel ${left.toFixed(1)}, right bezel ${right.toFixed(1)}, middle ${middle.toFixed(2)}`);

    expect(left).toBeGreaterThan(20);
    expect(right).toBeGreaterThan(20);
    expect(middle).toBeLessThan(MIDDLE);
  });

  test('an open popover at medium blurs past its entrance', async () => {
    const host = mount(`<div style="position:relative;width:840px;height:400px;${STRIPES}"><droplet-popover material="smoked" quality="medium" style="position:absolute;left:300px;top:40px"><button slot="trigger">Open</button><p slot="content" style="width:240px;height:120px;margin:0">Body</p></droplet-popover></div>`);
    const frame = host.firstElementChild as HTMLElement;

    cleanup.push(() => host.remove());

    const popover = frame.querySelector('droplet-popover')!;

    popover.open();

    const panel = popover.shadowRoot!.querySelector<HTMLElement>('.panel')!;

    await until(() => panel.getAnimations().length === 0 && faded(popover));
    await raf();

    const shot = await shoot(frame);
    const frameBox = frame.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const alpha = Number(/,\s*([\d.]+)\)$/.exec(panel.style.getPropertyValue(SURFACE_FILL))?.[1] ?? 1);
    const sharpUnder = (1 - alpha) * STRIPE_CONTRAST;
    const under = shot.contrast(box.left - frameBox.left + box.width / 2 - 8, box.top - frameBox.top + box.height - 20, 16);

    console.log(`chromium popover contrast: fill alpha ${alpha.toFixed(3)}, sharp under the fill ${sharpUnder.toFixed(1)}, under the panel ${under.toFixed(1)}`);

    expect(sharpUnder, 'the fill leaves the stripes visible').toBeGreaterThan(10);
    expect(under).toBeLessThan(BLURRED * sharpUnder);
  });

});

describe.skipIf(server.browser !== 'firefox')('the Firefox mirror in real pixels', () => {

  test('a card at high bends a marked sibling in its bezel and leaves its middle', async () => {
    // Gecko draws a filtered element at 1× and then scales it, which smears 2 px stripes in a frame scaled below 1
    await page.viewport(800, 600);
    cleanup.push(() => page.viewport(414, 896));
    registerPreset('material', 'css-deep-clear', { specular: 0.8, glass: { blur: 0.5 } }, { override: true });

    const host = mount(`<div style="position:relative;width:420px;height:300px"><div class="src" style="position:absolute;inset:0;${STRIPES}" ${GLASS_SOURCE_ATTRIBUTE}></div><droplet-card material="css-deep-clear" quality="high" contrast="none" idle="none" style="position:absolute;left:40px;top:40px;display:block;width:320px;height:220px"></droplet-card></div>`);
    const frame = host.firstElementChild as HTMLElement;
    const source = frame.querySelector('.src')!;

    cleanup.push(() => host.remove());

    const card = frame.querySelector('droplet-card') as DropletElement;

    await until(() => settled() && card.renderingTier === 'mirror' && faded(card));
    await raf();

    const on = await shoot(frame);

    source.removeAttribute(GLASS_SOURCE_ATTRIBUTE);
    await until(() => settled() && card.renderingTier === 'blur');
    await raf();

    const off = await shoot(frame);
    const differ = (x0: number, y0: number, x1: number, y1: number): number => {
      let sum = 0;
      let n = 0;

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++, n++) sum += Math.abs(on.at(x, y) - off.at(x, y));
      }

      return sum / n;
    };
    const left = differ(43, 120, 70, 180);
    const right = differ(330, 120, 357, 180);
    const middle = differ(140, 110, 260, 190);

    console.log(`firefox mirror, mean level change against the mark removed: left bezel ${left.toFixed(1)}, right bezel ${right.toFixed(1)}, middle ${middle.toFixed(2)}`);

    expect(left).toBeGreaterThan(20);
    expect(right).toBeGreaterThan(20);
    expect(middle).toBeLessThan(MIDDLE);
  });

});
