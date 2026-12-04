import { afterEach, describe, expect, test } from 'vitest';

import type { DropletElement } from '../../element/index.js';
import type { Quality } from '../../resolve/index.js';
import { mount, raf } from '../../testing/index.js';
import '../../testing/define-all.js';

import { above, below, driveGuard, GuardCore, guardOf, isFrame, setGlassGuard } from './guard.js';
import type { GuardPage, GuardSample } from './guard.js';
import { guardNotch, takeGlassCost } from './registry.js';
import { RENDERING_CHANGE_EVENT } from './tier.js';
import type { RenderingChangeDetail } from './tier.js';

interface Frame {
  gap?: number;
  glass?: number;
  timed?: boolean;
  drew?: boolean;
  css?: boolean;
  dropped?: boolean;
}

// A fake clock: each sample advances time by its gap
class Rig {

  core = new GuardCore();
  now = 0;
  page: GuardPage;
  steps: Array<[number, number]> = [];

  constructor (page: GuardPage = { lens: true, top: 'high' }) {
    this.page = page;
  }

  tick (frame: Frame = {}): number {
    const gap = frame.gap ?? 4;
    const before = this.core.notch;

    this.now += gap;

    const sample: GuardSample = { now: this.now, gap, dropped: frame.dropped ?? false, glass: frame.glass ?? 0, timed: frame.timed ?? true, drew: frame.drew ?? false, css: frame.css ?? false };
    const notch = this.core.sample(sample, this.page);

    if (notch !== before) this.steps.push([this.now, notch]);

    return notch;
  }

  run (ms: number, frame: Frame = {}): number {
    const end = this.now + ms;

    while (this.now + (frame.gap ?? 4) <= end + 1e-9) this.tick(frame);

    return this.core.notch;
  }

  warm (frame: Frame = {}): this {
    this.run(1200 * 4, { ...frame, gap: 4 });
    return this;
  }

}

describe('the guard core', () => {

  test('Rule 2 for 2 s steps 0 to 1; 1.9 s does not, and a break starts the 2 s again', () => {
    // The 120th gap is the first the guard judges
    const rig = new Rig();

    rig.run(120 * 4, { glass: 3 });
    rig.run(1900, { glass: 3 });
    expect(rig.core.notch).toBe(0);

    rig.run(100, { glass: 3 });
    expect(rig.steps).toEqual([[rig.now, 1]]);

    const broken = new Rig();

    broken.run(119 * 4, { glass: 3 });
    broken.run(1500, { glass: 3 });
    broken.run(200, { glass: 0 });
    const back = broken.now;

    broken.run(1900, { glass: 3 });
    expect(broken.core.notch).toBe(0);
    broken.run(400, { glass: 3 });
    expect(broken.core.notch).toBe(1);
    expect(broken.steps[0]![0] - back).toBeGreaterThanOrEqual(2000);

    const slept = new Rig().warm();

    slept.run(1000, { glass: 3 });
    slept.tick({ gap: 10000, glass: 3 });
    slept.run(1900, { glass: 3 });
    expect(slept.core.notch).toBe(0);
    slept.run(200, { glass: 3 });
    expect(slept.core.notch).toBe(1);
  });

  test('Rule 1 blames glass at half the overrun, and not at a third', () => {
    // An interval of 4 ms: gaps of 6 ms overrun it by 2 ms
    const half = new Rig().warm();

    half.run(3000, { gap: 6, glass: 1.05 });
    expect(half.core.notch).toBe(1);

    const third = new Rig().warm();

    third.run(6000, { gap: 6, glass: 2 / 3 });
    expect(third.core.notch).toBe(0);
  });

  test('the 0.4 ms estimate alone never steps, at any gap', () => {
    for (const interval of [2.78, 4.17, 6.94, 16.7]) {
      for (const factor of [1.26, 1.3, 1.5, 2, 3, 6]) {
        const rig = new Rig();

        rig.run(1200 * interval, { gap: interval });
        rig.run(5000, { gap: interval * factor, glass: 0, drew: true, timed: false });
        expect(rig.core.notch, `${interval} ms at ${factor}×`).toBe(0);
      }
    }

    // Half of a 2.3 ms overrun takes 0.8 ms and the estimate
    const helped = new Rig().warm();

    helped.run(3000, { gap: 6.3, glass: 0.8, drew: true, timed: false });
    expect(helped.core.notch).toBe(1);

    const alone = new Rig().warm();

    alone.run(3000, { gap: 6.3, glass: 0.8, drew: true, timed: true });
    expect(alone.core.notch).toBe(0);
  });

  test('the ladder runs 0 to 4 and stops; a healthy run climbs back to 0, one notch per hold', () => {
    const rig = new Rig().warm();

    rig.run(30000, { glass: 3 });
    expect(rig.steps.map(([, notch]) => notch)).toEqual([1, 2, 3, 4]);
    expect(rig.core.notch).toBe(4);

    const fell = rig.steps.length;

    rig.run(400000, { glass: 0 });

    const climbs = rig.steps.slice(fell);

    expect(climbs.map(([, notch]) => notch)).toEqual([3, 2, 1, 0]);

    for (let i = 1; i < climbs.length; i++) expect(climbs[i]![0] - climbs[i - 1]![0]).toBeGreaterThanOrEqual(10000);
  });

  test('the hold doubles to 80 s and no further, and resets after 60 s healthy', () => {
    const rig = new Rig().warm();
    const holds: number[] = [];

    for (let i = 0; i < 4; i++) {
      const before = rig.core.notch;

      while (rig.core.notch === before) rig.tick({ glass: 3 });
      holds.push(rig.core.hold);
    }

    expect(holds).toEqual([10000, 20000, 40000, 80000]);

    // Bursts under 2 s keep the run from 60 s healthy
    while (rig.core.notch === 4) {
      rig.run(800, { glass: 3 });
      rig.run(20000, { glass: 0 });
    }

    expect([rig.core.notch, rig.core.hold]).toEqual([3, 80000]);

    while (rig.core.notch === 3) rig.tick({ glass: 3 });
    expect([rig.core.notch, rig.core.hold]).toEqual([4, 80000]);

    rig.run(61000, { glass: 0 });
    expect(rig.core.hold).toBe(10000);

    // A sleep ends a healthy run: 50 s, a sleep, and 20 s leave the hold doubled
    const slept = new Rig().warm();

    while (slept.core.notch < 2) slept.tick({ glass: 3 });
    expect(slept.core.hold).toBe(20000);
    slept.run(50000, { glass: 0 });
    slept.tick({ gap: 10000 });
    slept.run(20000, { glass: 0 });
    expect(slept.core.hold).toBe(20000);
  });

  test('a notch that changes nothing is skipped, both ways, with and without a backdrop', () => {
    const page = (lens: boolean, top: Quality): GuardPage => ({ lens, top });

    expect([0, 1, 2, 3].map((n) => below(n, page(true, 'high')))).toEqual([1, 2, 3, 4]);
    expect([4, 3, 2, 1].map((n) => above(n, page(true, 'high')))).toEqual([3, 2, 1, 0]);

    expect([0, 3].map((n) => below(n, page(false, 'high')))).toEqual([3, 4]);
    expect([4, 3].map((n) => above(n, page(false, 'high')))).toEqual([3, 0]);

    expect([2, 3].map((n) => below(n, page(true, 'medium')))).toEqual([4, 4]);
    expect(above(4, page(true, 'medium'))).toBe(2);
    expect([below(0, page(false, 'medium')), above(4, page(false, 'medium'))]).toEqual([4, 0]);

    expect([below(0, page(false, 'low')), below(2, page(true, 'low'))]).toEqual([0, 2]);

    const rig = new Rig(page(false, 'high')).warm();

    rig.run(20000, { glass: 3 });
    expect(rig.steps.map(([, notch]) => notch)).toEqual([3, 4]);

    rig.run(200000, { glass: 0 });
    expect(rig.steps.map(([, notch]) => notch)).toEqual([3, 4, 3, 0]);

    const flat = new Rig(page(false, 'low')).warm();

    flat.run(20000, { glass: 3 });
    expect(flat.steps).toEqual([]);
  });

  test('the CSS watch: a step that clears the overrun stays, one that does not steps back and leaves the hold alone', () => {
    const page: GuardPage = { lens: false, top: 'high', still: true };
    const cleared = new Rig(page).warm();

    cleared.run(2500, { gap: 6, css: true });
    expect(cleared.core.notch).toBe(3);
    cleared.run(1000, { gap: 4, css: true });
    expect(cleared.core.notch).toBe(3);
    cleared.run(5000, { gap: 4, css: true });
    expect([cleared.core.notch, cleared.core.trialFrom]).toEqual([3, -1]);

    const stuck = new Rig(page).warm();
    const hold = stuck.core.hold;
    const until = stuck.core.holdUntil;

    stuck.run(2500, { gap: 6, css: true });
    expect(stuck.core.notch).toBe(3);
    stuck.run(2100, { gap: 6, css: true });
    expect([stuck.core.notch, stuck.core.hold, stuck.core.holdUntil]).toEqual([0, hold, until]);

    stuck.run(5000, { gap: 6, css: true });
    expect(stuck.steps.map(([, notch]) => notch)).toEqual([3, 0]);

    // The trial takes the first notch that stops a running filter: a moving one stops only at the low cap
    const moving = new Rig({ lens: false, top: 'high', moving: true }).warm();

    moving.run(2500, { gap: 6, css: true });
    expect(moving.core.notch).toBe(4);

    const mixed = new Rig({ lens: true, top: 'high', still: true, moving: true }).warm();

    mixed.run(2500, { gap: 6, css: true });
    expect(mixed.core.notch).toBe(3);

    const none = new Rig({ lens: true, top: 'high', still: false, moving: false }).warm();

    none.run(6000, { gap: 6, css: true });
    expect(none.steps).toEqual([]);

    const still = new Rig(page).warm();

    still.run(6000, { gap: 6, css: false });
    expect(still.steps).toEqual([]);
  });

  test('gaps after a sleep, in a hidden document, and over 250 ms are dropped', () => {
    const rig = new Rig();

    rig.tick({ gap: 4 });
    rig.tick({ gap: 300 });
    rig.tick({ gap: 4, dropped: true });
    rig.tick({ gap: Number.NaN });
    expect(rig.core.kept).toBe(1);

    expect([isFrame(0.004, 4, false), isFrame(0.033, 50, false), isFrame(0.001, 40, false), isFrame(0.004, 4, true)]).toEqual([true, true, false, false]);
  });

});

describe('the guard in a page', () => {

  const restore: Array<() => void> = [];

  afterEach(() => {
    for (const undo of restore.splice(0)) undo();
  });

  async function until (done: () => boolean, ms = 6000): Promise<void> {
    const end = performance.now() + ms;

    while (!done()) {
      if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

      await raf();
    }
  }

  test('with the guard off, glass charges no cost', async () => {
    const card = mount('<droplet-card material="tinted" quality="medium" idle="none" style="display:block;width:200px;height:120px"></droplet-card>').firstElementChild as DropletElement;
    const cost = { mainMs: 0, drew: false, gpuMs: 0, untimed: false };

    restore.push(() => card.parentElement!.remove());
    setGlassGuard(false);
    await until(() => card.renderingTier !== null);
    takeGlassCost(document, performance.now(), cost);

    for (let i = 0; i < 30; i++) {
      if (i % 5 === 0) card.ripple(0, 1);
      await raf();
    }

    expect(takeGlassCost(document, performance.now(), cost).mainMs).toBe(0);
  });

  test('13 moving glass cards: 12 blur, one waits in tint, and it blurs when another settles', async () => {
    const host = mount(Array.from({ length: 13 }, () => '<droplet-card material="tinted" quality="medium" idle="none" style="display:inline-block;width:120px;height:60px"></droplet-card>').join(''));
    const cards = [...host.children] as DropletElement[];
    const stirring = new Set(cards);
    let frames = 0;
    let running = true;
    const stir = async (): Promise<void> => {
      while (running) {
        if (frames++ % 6 === 0) for (const card of stirring) card.ripple(0, 1);
        await raf();
      }
    };
    const tiers = (): string[] => cards.map((card) => card.renderingTier ?? 'none');
    const count = (tier: string): number => tiers().filter((t) => t === tier).length;

    restore.push(() => {
      running = false;
      host.remove();
    });

    const stirred = stir();

    await until(() => count('blur') === 12 && count('tint') === 1, 10000);
    for (let i = 0; i < 20; i++) await raf();
    expect([count('blur'), count('tint')]).toEqual([12, 1]);

    const waiting = cards[tiers().indexOf('tint')]!;
    const settling = cards.find((card) => card !== waiting)!;

    stirring.delete(settling);
    await until(() => waiting.renderingTier === 'blur', 10000);
    running = false;
    await stirred;
  });

  test('a step fires one event per affected element with reason guard, and the switch returns to notch 0', async () => {
    setGlassGuard(true);
    const host = mount([
      '<droplet-card material="tinted" quality="high" idle="none" style="display:block;width:200px;height:120px"></droplet-card>',
      '<droplet-card material="tinted" quality="high" idle="none" style="display:block;width:200px;height:120px"></droplet-card>',
      '<droplet-card material="tinted" quality="medium" idle="none" style="display:block;width:200px;height:120px"></droplet-card>',
    ].join(''));
    const cards = [...host.children] as DropletElement[];
    const seen = new Map<Element, RenderingChangeDetail[]>(cards.map((card) => [card, []]));
    const listen = (event: Event): void => {
      seen.get(event.currentTarget as Element)?.push((event as CustomEvent<RenderingChangeDetail>).detail);
    };

    restore.push(() => {
      host.remove();
      setGlassGuard(false);
    });

    let still = 0;

    // A card moves for a while after it mounts
    await until(() => (still = cards.every((card) => card.body?.isResting()) && cards[2]!.renderingTier === 'tint' ? still + 1 : 0) > 30, 15000);
    expect(cards.map((card) => card.renderingTier)).toEqual(['blur', 'blur', 'tint']);
    for (const card of cards) card.addEventListener(RENDERING_CHANGE_EVENT, listen);

    expect(guardOf(document)).not.toBeNull();
    driveGuard(document, 3);
    expect(guardNotch(document)).toMatchObject({ lensScale: 0.5, cap: 'medium' });

    await until(() => seen.get(cards[0]!)!.length > 0 && seen.get(cards[1]!)!.length > 0);
    for (let i = 0; i < 20; i++) await raf();

    for (const card of cards.slice(0, 2)) expect(seen.get(card)).toEqual([{ tier: 'tint', quality: 'medium', lensScale: 1, reason: 'guard' }]);
    expect(seen.get(cards[2]!)).toEqual([]);

    setGlassGuard(false);
    expect(guardNotch(document)).toMatchObject({ lensScale: 1, cap: 'high' });

    await until(() => seen.get(cards[0]!)!.length > 1 && seen.get(cards[1]!)!.length > 1);
    for (let i = 0; i < 6; i++) await raf();

    for (const card of cards.slice(0, 2)) expect(seen.get(card)!.slice(1)).toEqual([{ tier: 'blur', quality: 'high', lensScale: 1, reason: 'guard' }]);
    expect(seen.get(cards[2]!)).toEqual([]);
    expect(guardOf(document)!.notch).toBe(0);
  });

});
