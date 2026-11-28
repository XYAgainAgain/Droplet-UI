import { expect, test } from 'vitest';

import { mount } from '../../testing/index.js';

import type { DropletResizable } from './index.js';
import '../../testing/define-all.js';

test('lays out panes with a divider between each pair', () => {
  const host = mount('<droplet-resizable><div>L</div><div>M</div><div>R</div></droplet-resizable>');
  const el = host.querySelector('droplet-resizable') as DropletResizable;

  expect(el.shadowRoot!.querySelector('.container')).toBeTruthy();
  expect(el.shadowRoot!.querySelectorAll('.divider').length).toBe(2);
  expect((el.children[0] as HTMLElement).slot).toBe('p0');

  host.remove();
});

test('direction="both" builds a 2×2 grid with two axis dividers', () => {
  const host = mount('<droplet-resizable direction="both"><div>A</div><div>B</div><div>C</div><div>D</div></droplet-resizable>');
  const el = host.querySelector('droplet-resizable') as DropletResizable;

  expect(el.shadowRoot!.querySelector('.divider-x')).toBeTruthy();
  expect(el.shadowRoot!.querySelector('.divider-y')).toBeTruthy();
  expect(el.isBothAxes).toBe(true);

  host.remove();
});

test('panes appended after connection get slots and dividers', async () => {
  const host = mount('<droplet-resizable></droplet-resizable>');
  const el = host.querySelector('droplet-resizable') as DropletResizable;

  el.append(document.createElement('div'), document.createElement('div'));
  await new Promise((resolve) => setTimeout(resolve));

  expect((el.children[1] as HTMLElement).slot).toBe('p1');
  expect(el.shadowRoot!.querySelectorAll('.divider').length).toBe(1);

  const divider = el.shadowRoot!.querySelector<HTMLElement>('.divider')!;

  divider.focus();
  divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  const kept = [...el.grow];

  el.append(document.createElement('div'));
  await new Promise((resolve) => setTimeout(resolve));

  expect(el.grow).toEqual([...kept, 1]);
  expect((el.shadowRoot!.activeElement as HTMLElement | null)?.dataset.i).toBe('0');
  expect(parseFloat((el.children[0] as HTMLElement).style.flexGrow)).toBeCloseTo(kept[0]!, 4);

  host.remove();
});

test('Home and End keep the pair total', () => {
  const host = mount('<droplet-resizable><div>L</div><div>R</div></droplet-resizable>');
  const el = host.querySelector('droplet-resizable') as DropletResizable;
  const divider = el.shadowRoot!.querySelector('.divider')!;

  for (const key of ['End', 'Home', 'End', 'Home']) {
    divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  }

  expect(el.grow[0]! + el.grow[1]!).toBeCloseTo(2);

  host.remove();
});

test('a second pointer is ignored while a drag is live', () => {
  const host = mount('<droplet-resizable style="width: 300px"><div>A</div><div>B</div><div>C</div></droplet-resizable>');
  const el = host.querySelector('droplet-resizable') as DropletResizable;
  const [first, second] = el.shadowRoot!.querySelectorAll('.divider');
  const pointer = (type: string, pointerId: number, clientX: number, target: EventTarget = window): void => {
    target.dispatchEvent(new PointerEvent(type, { pointerId, clientX, bubbles: true, composed: true }));
  };

  let changes = 0;
  el.addEventListener('change', () => changes++);

  pointer('pointerdown', 1, 100, first!);
  pointer('pointerdown', 2, 200, second!);
  pointer('pointerup', 2, 200);

  expect(changes).toBe(0);

  pointer('pointermove', 1, 130);
  pointer('pointerup', 1, 130);

  expect(changes).toBe(1);
  expect(el.grow[0]!).toBeGreaterThan(el.grow[1]!);
  expect(el.grow[2]).toBe(1);
  expect(el.endDrag).toBeNull();

  host.remove();
});
