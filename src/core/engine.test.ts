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
