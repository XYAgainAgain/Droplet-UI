import { expect, test } from 'vitest';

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
