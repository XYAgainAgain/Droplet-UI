import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { engine } from '../core/index.js';
import { mount, settle } from '../testing/index.js';
import '../testing/define-all.js';
import { defineCompat } from '../compat/index.js';
import { setLights } from '../light/index.js';

import type { DropletElement } from './index.js';
import { MAX_IDLING, idlingCount, waitingCount } from './idle.js';

const awake = (el: DropletElement): boolean => (engine as unknown as { active: Set<unknown> }).active.has(el);

async function until (check: () => boolean, frames = 400): Promise<boolean> {
  for (let i = 0; i < frames; i++) {
    if (check()) return true;
    await settle(1);
  }
  return check();
}

afterEach(() => {
  document.documentElement.removeAttribute('data-droplet-motion');
});

test('a liquid card idles while it is on screen and leaves the engine for every reason it should stop', async () => {
  await page.viewport(900, 700);
  const host = mount('<droplet-card feel="liquid" style="display:block;width:160px;height:64px"></droplet-card><droplet-card style="display:block;width:160px;height:64px"></droplet-card>');
  const [liquid, gel] = host.querySelectorAll('droplet-card') as unknown as [DropletElement, DropletElement];

  expect(await until(() => !awake(gel))).toBe(true);
  await settle(60);
  expect(awake(liquid)).toBe(true);
  expect(liquid.body!.isResting()).toBe(false);

  const stops: Array<[string, () => void, () => void]> = [
    ['idle="none"', () => liquid.setAttribute('idle', 'none'), () => liquid.removeAttribute('idle')],
    ['quality="low"', () => liquid.setAttribute('quality', 'low'), () => liquid.removeAttribute('quality')],
    ['intensity="0"', () => liquid.setAttribute('intensity', '0'), () => liquid.removeAttribute('intensity')],
    ['reduced motion', () => document.documentElement.setAttribute('data-droplet-motion', 'reduce'), () => document.documentElement.removeAttribute('data-droplet-motion')],
    ['off screen', () => { liquid.style.marginTop = '4000px'; }, () => { liquid.style.marginTop = ''; }],
    ['hidden tab', () => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      liquid.requestFrame();
    }, () => {
      delete (document as { hidden?: boolean }).hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }],
  ];

  try {
    for (const [reason, stop, resume] of stops) {
      stop();
      expect(await until(() => !awake(liquid)), `${reason} left it in the engine`).toBe(true);
      resume();
      expect(await until(() => awake(liquid) && !liquid.body!.isResting()), `${reason} never resumed`).toBe(true);
    }

    liquid.ripple();
    expect(liquid.body!.waveActive).toBe(true);
    document.documentElement.setAttribute('data-droplet-motion', 'reduce');
    await settle(2);
    expect(liquid.body!.waveActive, 'reduced motion left a wave traveling').toBe(false);
  } finally {
    delete (document as { hidden?: boolean }).hidden;
    host.remove();
  }
});

test('presses launch a rim wave on liquid only, ripple() needs a strength on a feel with no pokeWave, and a jelly-* tag never waves', async () => {
  defineCompat({ strict: false });
  const host = mount([
    '<droplet-button feel="liquid">Liquid</droplet-button>',
    '<droplet-button>Gel</droplet-button>',
    '<jelly-card feel="liquid" style="display:block;width:160px;height:64px"></jelly-card>',
    '<droplet-slider feel="liquid"></droplet-slider>',
    '<droplet-checkbox feel="liquid"></droplet-checkbox>',
  ].join(''));
  const [liquid, gel, legacy, slider, checkbox] = [...host.children] as DropletElement[];
  await settle(6);

  // Neither integrates this.body each frame, so neither may take an idle slot
  expect(await until(() => !awake(slider!) && !awake(checkbox!))).toBe(true);

  slider!.ripple();
  checkbox!.ripple();
  expect((slider as unknown as { thumbBody: { waveActive: boolean } }).thumbBody.waveActive).toBe(true);
  expect([slider!.body!.waveActive, checkbox!.body!.waveActive]).toEqual([false, false]);

  for (const el of [liquid!, gel!, legacy!]) {
    const box = el.getBoundingClientRect();
    el.pressAt(box.left + box.width / 2, box.top + 2);
    el.releaseBody();
  }

  expect(liquid!.body!.waveActive).toBe(true);
  expect(gel!.body!.waveActive).toBe(false);
  expect(legacy!.body!.waveActive).toBe(false);
  expect(await until(() => !awake(legacy!))).toBe(true);

  gel!.ripple();
  expect(gel!.body!.waveActive).toBe(false);
  gel!.ripple(-Math.PI / 2, 1);
  expect(gel!.body!.waveActive).toBe(true);

  liquid!.body!.stopWave();
  liquid!.centerPulse(1.12);
  legacy!.centerPulse(1.12);
  expect(liquid!.body!.waveActive).toBe(true);
  expect(legacy!.body!.waveActive).toBe(false);
  liquid!.releaseBody();
  legacy!.releaseBody();
  legacy!.ripple();
  legacy!.ripple(0, 1);
  expect(legacy!.body!.waveActive).toBe(false);

  document.documentElement.setAttribute('data-droplet-motion', 'reduce');
  gel!.body!.stopWave();
  gel!.ripple(0, 1);
  expect(gel!.body!.waveActive).toBe(false);

  host.remove();
});

test('a flare rising when resting motion stops lets the control sleep', async () => {
  const host = mount('<droplet-card feel="plasma" style="display:block;width:200px;height:80px"></droplet-card>');
  const card = host.firstElementChild as DropletElement;

  card.config = { idleFlareRise: 3, idleFlareGapMin: 0.5, idleFlareGapMax: 0.5 };
  expect(await until(() => card.body!.idleMotion.flareRamp !== null)).toBe(true);

  card.setAttribute('idle', 'none');
  expect(await until(() => !awake(card))).toBe(true);
  expect(card.body!.idleMotion.flareRamp).toBeNull();

  host.remove();
});

test('no more than the idle budget ripple at once, and a freed slot goes to a waiting control', async () => {
  const count = MAX_IDLING + 2;
  const host = mount(Array.from({ length: count }, () => '<droplet-card feel="liquid" style="display:inline-block;width:40px;height:24px"></droplet-card>').join(''));
  const cards = [...host.children] as DropletElement[];

  // The queued cards settle from their mount pop and leave the engine before a slot frees
  expect(await until(() => idlingCount(document) === MAX_IDLING && waitingCount(document) === 2 && cards.filter((card) => !awake(card)).length === 2)).toBe(true);
  const parked = cards.filter((card) => !awake(card));

  // A page event such as a theme change can wake a queued card for a frame, so being awake never proves a slot
  cards.find((card) => awake(card))!.setAttribute('idle', 'none');
  expect(await until(() => idlingCount(document) === MAX_IDLING && waitingCount(document) === 1)).toBe(true);
  expect(await until(() => parked.filter((card) => awake(card) && !card.body!.isResting()).length === 1)).toBe(true);
  expect(waitingCount(document)).toBe(1);

  host.remove();
  expect(idlingCount(document)).toBe(0);
});

test('a jelly-* tag under a liquid scope with knobs, a material, and a scene light moves and paints as a plain one', async () => {
  defineCompat({ strict: false });
  setLights([{ kind: 'point', x: 0, y: 0, intensity: 1 }, { kind: 'ambient', intensity: 0.7 }], { flashSafety: false });
  const card = 'style="display:block;width:160px;height:64px"';
  const host = mount(`<jelly-card ${card}></jelly-card><div data-droplet-feel="liquid" data-droplet-material="gloss"><jelly-card ${card} softness="1" depth="1" intensity="1" material="gloss" quality="low"></jelly-card></div>`);
  const [plain, dressed] = [...host.querySelectorAll('jelly-card')] as DropletElement[];
  const pixels = (el: DropletElement): number[] => [...el.canvas.getContext('2d')!.getImageData(0, 0, el.canvas.width, el.canvas.height).data];

  try {
    await settle(4);
    dressed!.config = { pressure: 620, pokeWave: 2, idleRipple: 1 };
    expect(dressed!.resolvedConfig).toEqual(plain!.resolvedConfig);
    expect(dressed!.litLights()).toBeNull();

    for (const el of [plain!, dressed!]) {
      const box = el.getBoundingClientRect();
      el.pressAt(box.left + 40, box.top + 20);
    }
    await settle(6);
    expect(Math.max(...plain!.body!.membrane.map((p) => Math.abs(p.d)))).toBeGreaterThan(0.5);
    expect(dressed!.body!.membrane).toEqual(plain!.body!.membrane);
    for (const el of [plain!, dressed!]) el.releaseBody();

    expect(await until(() => !awake(plain!) && !awake(dressed!))).toBe(true);
    expect(dressed!.body!.waveActive).toBe(false);
    expect(pixels(dressed!)).toEqual(pixels(plain!));
  } finally {
    setLights(null, { flashSafety: false });
    host.remove();
  }
});
