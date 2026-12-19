import { expect, test, vi } from 'vitest';

import { engine } from './engine.js';
import type { DropletComponent } from './engine.js';

const loop = (now: number): void => (engine as unknown as { loop: (now: number) => void }).loop(now);

test('an input wake runs first, and resting motion past the frame budget yields one tick and then runs', () => {
  const order: string[] = [];
  const spin = (ms: number): void => { const end = performance.now() + ms; while (performance.now() < end) { /* busy */ } };
  const make = (name: string, cost = 0, deferrable = false): DropletComponent => ({
    deferrable,
    frame: () => { order.push(name); spin(cost); return true; },
  });

  const heavy = make('heavy', 6);
  const ripple = make('ripple', 0, true);
  const pressed = make('pressed');
  const lit = make('lit', 0, true);
  lit.lightMoving = true;

  for (const component of [heavy, ripple, pressed, lit]) engine.wake(component);
  engine.prioritize(pressed);

  const t = performance.now();

  loop(t + 4);
  expect.soft(order).toEqual(['pressed', 'heavy', 'lit']);

  order.length = 0;
  loop(t + 8);
  expect.soft(order.slice(0, 3)).toEqual(['heavy', 'ripple', 'pressed']);
  expect.soft(ripple.frameDt).toBeGreaterThan(0.007);

  for (const component of [heavy, ripple, pressed, lit]) engine.drop(component);
});

const state = engine as unknown as { running: boolean };
const frames = (n: number): Promise<void> => new Promise(resolve => {
  const step = (): void => { if (--n <= 0) resolve(); else requestAnimationFrame(step); };
  requestAnimationFrame(step);
});
const settle = async (): Promise<void> => { for (let i = 0; i < 20 && state.running; i++) await frames(1); };

test('the after-phase runs once per tick, after every component has stepped', async () => {
  await settle();
  const order: string[] = [];
  const make = (name: string, ticks: number): DropletComponent => ({ frame: () => { order.push(name); return --ticks > 0; } });

  const a = make('a', 3);
  const b = make('b', 3);
  engine.wake(a);
  engine.wake(b);
  const handle = engine.afterFrame(() => { order.push('after'); return false; });

  await frames(6);
  expect(order).toEqual(['a', 'b', 'after', 'a', 'b', 'after', 'a', 'b', 'after']);
  expect(state.running).toBe(false);
  handle.remove();
});

test('an asking callback keeps the loop awake, and the loop sleeps once nothing asks', async () => {
  await settle();
  let calls = 0;
  const handle = engine.afterFrame(() => ++calls < 5);

  await frames(12);
  expect(calls).toBe(5);
  expect(state.running).toBe(false);

  let ticks = 2;
  const body: DropletComponent = { frame: () => --ticks > 0 };
  engine.wake(body);
  await frames(8);
  expect(calls).toBe(7);
  expect(state.running).toBe(false);

  handle.request();
  await frames(6);
  expect(calls).toBe(8);
  expect(state.running).toBe(false);
  handle.remove();
});

test('a component woken while only after-callbacks tick still gets a cold wake', async () => {
  await settle();
  let calls = 0;
  const handle = engine.afterFrame(() => ++calls < 8);

  await frames(3);

  let wakeDt: number | undefined;
  let steps = 0;
  const body: DropletComponent = { frame () { if (steps++ === 0) wakeDt = this.wakeDt; return false; } };
  engine.wake(body);

  await frames(12);
  expect(wakeDt).toBeGreaterThan(0);
  expect(steps).toBe(1);
  expect(state.running).toBe(false);
  handle.remove();
});

// Each case is the only wake source while it runs
test('a throwing, removed, or self-requesting callback leaves the loop able to sleep', async () => {
  await settle();

  let selfCalls = 0;
  const self = engine.afterFrame(() => { if (++selfCalls < 3) self.request(); return false; });

  await frames(8);
  expect(selfCalls).toBe(3);
  expect(state.running).toBe(false);
  self.remove();

  const ticks: string[] = [];
  let late: { remove(): void } | undefined;
  const parent = engine.afterFrame(() => {
    ticks.push('parent');
    late ??= engine.afterFrame(() => { ticks.push('late'); return false; });
    return false;
  });

  await frames(8);
  expect(ticks).toEqual(['parent', 'parent', 'late']);
  expect(state.running).toBe(false);
  parent.remove();
  late!.remove();

  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  let throwCalls = 0;
  const throwing = engine.afterFrame(() => { throwCalls++; throwing.request(); throw new Error('boom'); });

  await frames(8);
  expect(throwCalls).toBe(1);
  expect(error).toHaveBeenCalled();
  expect(state.running).toBe(false);
  throwing.remove();
  error.mockRestore();

  let removedCalls = 0;
  const removed = engine.afterFrame(() => { removedCalls++; return true; });
  removed.remove();

  let askingCalls = 0;
  const asking = engine.afterFrame(() => { if (++askingCalls === 3) asking.remove(); return true; });

  await frames(8);
  expect(removedCalls).toBe(0);
  expect(askingCalls).toBe(3);
  expect(state.running).toBe(false);
});

test('loop() called from outside while the engine sleeps queues one frame', async () => {
  await settle();
  let calls = 0;
  const handle = engine.afterFrame(() => { if (++calls === 2) handle.request(); return false; });

  await frames(4);
  expect(calls).toBe(1);

  loop(performance.now());
  await frames(6);
  expect(calls).toBe(3);
  expect(state.running).toBe(false);
  handle.remove();
});

test('a resting body awake only for caustics runs once a caustic step, and a wake or light motion runs it every tick', async () => {
  await settle();
  const runs = { caustic: 0, moving: 0 };
  let moving = false;
  const caustic: DropletComponent = { frame () { runs.caustic++; this.causticsPlaying = true; this.lightMoving = moving; return false; } };
  const glow: DropletComponent = { frame () { runs.moving++; this.lightMoving = true; return false; } };
  const period = 1000 / engine.causticHz;
  const t = (Math.floor(performance.now() / period) + 10) * period;

  engine.wake(caustic);
  engine.wake(glow);
  loop(t + 1);
  loop(t + 5);
  loop(t + 9);
  expect.soft(runs).toEqual({ caustic: 1, moving: 3 });

  loop(t + period + 1);
  loop(t + period + 5);
  expect.soft(runs.caustic).toBe(2);
  expect.soft(engine.causticStep()).toBe(Math.floor(performance.now() / period));

  engine.wake(caustic);
  loop(t + period + 9);
  expect.soft(runs.caustic).toBe(3);

  moving = true;
  loop(t + 2 * period + 1);
  loop(t + 2 * period + 5);
  expect.soft(runs.caustic).toBe(5);

  engine.drop(caustic);
  engine.drop(glow);
});

test('a frame that drops itself or throws gets no queue placement, and a wake after it runs it again', async () => {
  await settle();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  let mode: 'drop' | 'throw' | 'drop-then-wake' | 'nested' = 'drop';
  let runs = 0;
  const self: DropletComponent = {
    frame () {
      runs++;
      this.causticsPlaying = true;
      this.lightMoving = true;
      if (mode === 'throw') throw new Error('frame');
      engine.drop(self);
      if (mode === 'drop-then-wake') engine.wake(self);
      if (mode === 'nested') loop(t + 2);
      return true;
    },
  };
  const period = 1000 / engine.causticHz;
  let t = (Math.floor(performance.now() / period) + 10) * period;
  const ticks = (): void => { loop(t + 1); loop(t + 5); loop(t + period + 1); t += 2 * period; };

  engine.wake(self);
  ticks();
  expect.soft(runs).toBe(1);

  mode = 'throw';
  engine.wake(self);
  ticks();
  expect.soft(runs).toBe(2);
  expect.soft(error).toHaveBeenCalledTimes(1);

  mode = 'drop-then-wake';
  engine.wake(self);
  ticks();
  expect.soft(runs).toBe(5);

  mode = 'nested';
  const other: DropletComponent = { frame: () => false };
  engine.wake(self);
  engine.wake(other);
  ticks();
  expect.soft(runs).toBe(6);

  engine.drop(self);
  error.mockRestore();
});

test('due caustic bodies past one tick\'s budget carry over, none twice in a tick, and frames read the tick\'s step', async () => {
  await settle();
  const spin = (ms: number): void => { const end = performance.now() + ms; while (performance.now() < end) { /* busy */ } };
  const ran: string[][] = [];
  const steps: number[] = [];
  const make = (name: string): DropletComponent => ({
    frame () { ran.at(-1)!.push(name); steps.push(engine.causticStep()); spin(3); this.causticsPlaying = true; return false; },
  });
  const bodies = ['a', 'b', 'c', 'd', 'e', 'f'].map(make);
  const period = 1000 / engine.causticHz;
  const t = (Math.floor(performance.now() / period) + 10) * period;
  const tick = (now: number): void => { ran.push([]); loop(now); };

  for (const body of bodies) engine.wake(body);
  tick(t + 1);
  tick(t + 5);
  tick(t + 9);
  expect.soft(ran.flat()).toHaveLength(6);

  ran.length = 0;
  steps.length = 0;
  for (let i = 0; i < 6; i++) tick(t + period + 1 + 4 * i);

  expect.soft(ran[0]!.length).toBeLessThan(6);
  expect.soft(ran.every((names) => new Set(names).size === names.length)).toBe(true);
  expect.soft(ran.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  expect.soft(new Set(steps)).toEqual(new Set([Math.floor((t + period + 1) * engine.causticHz / 1000)]));

  for (const body of bodies) engine.drop(body);
});
