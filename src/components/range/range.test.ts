import { expect, test } from 'vitest';

import { mount, settle } from '../../testing/index.js';

import type { DropletRange } from './index.js';
import '../../testing/define-all.js';

test('upgrades with two role=slider knobs', async () => {
  const host = mount('<droplet-range min="0" max="100" low="20" high="70"></droplet-range>');
  const el = host.querySelector('droplet-range') as DropletRange;

  await settle(3);
  const knobs = el.shadowRoot!.querySelectorAll('.knob');
  expect(knobs.length).toBe(2);
  expect(knobs[0]!.getAttribute('role')).toBe('slider');

  host.remove();
});

test('reflects low/high into aria-valuenow and the value getter', async () => {
  const host = mount('<droplet-range min="0" max="100" low="20" high="70"></droplet-range>');
  const el = host.querySelector('droplet-range') as DropletRange;

  await settle(3);
  const knobs = el.shadowRoot!.querySelectorAll('.knob');
  expect(knobs[0]!.getAttribute('aria-valuenow')).toBe('20');
  expect(knobs[1]!.getAttribute('aria-valuenow')).toBe('70');
  expect(el.value).toBe('20,70');
  expect([knobs[0]!.getAttribute('aria-valuemin'), knobs[0]!.getAttribute('aria-valuemax')]).toEqual(['0', '70']);
  expect([knobs[1]!.getAttribute('aria-valuemin'), knobs[1]!.getAttribute('aria-valuemax')]).toEqual(['20', '100']);

  host.remove();
});

test('arrow key on a knob steps its bound and fires input', async () => {
  const host = mount('<droplet-range min="0" max="100" low="20" high="70" step="5"></droplet-range>');
  const el = host.querySelector('droplet-range') as DropletRange;

  await settle(3);
  let inputs = 0;
  el.addEventListener('input', () => { inputs += 1; });

  const lowKnob = el.shadowRoot!.querySelectorAll('.knob')[0];
  lowKnob!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

  expect(el.value).toBe('25,70');
  expect(inputs).toBeGreaterThan(0);

  host.remove();
});

test('submits its interval as "low,high" in a form', async () => {
  const host = mount('<form><droplet-range name="price" min="0" max="100" low="10" high="40"></droplet-range></form>');
  await settle(3);

  const data = new FormData(host.querySelector('form') as HTMLFormElement);
  expect(data.get('price')).toBe('10,40');

  host.remove();
});

test('keeps each size\'s default width and takes --droplet-range-width from an ancestor', async () => {
  const host = mount('<droplet-range></droplet-range><droplet-range size="small"></droplet-range><droplet-range size="large"></droplet-range><div style="--droplet-range-width: 100%; width: 420px"><droplet-range id="fluid"></droplet-range></div><div style="--jelly-range-width: 300px"><droplet-range id="legacy"></droplet-range></div>');
  await settle(10);

  const [a, b, c] = [...host.querySelectorAll(':scope > droplet-range')].map((el) => el.getBoundingClientRect().width);
  const fluid = host.querySelector('#fluid') as DropletRange;

  expect([a, b, c]).toEqual([260, 220, 320]);
  expect(fluid.getBoundingClientRect().width).toBe(420);
  expect(fluid.trackW).toBe(420);
  expect(host.querySelector('#legacy')!.getBoundingClientRect().width).toBe(300);

  host.remove();
});

test('snaps pointer values to steps counted from min', async () => {
  const host = mount('<droplet-range min="5" max="25" step="10"></droplet-range>');
  const el = host.querySelector('droplet-range') as DropletRange;

  await settle(3);
  expect(el.xToVal(0)).toBe(15);

  el.setAttribute('max', '22');
  expect(el.xToVal(el.travel)).toBe(15);

  const highKnob = el.shadowRoot!.querySelectorAll('.knob')[1]!;
  highKnob.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  expect(el.value).toBe('5,15');

  highKnob.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(el.value).toBe('5,15');

  host.remove();
});

test('disabling mid-drag ends the drag, and a disabled knob ignores keys', async () => {
  const host = mount('<droplet-range low="20" high="70"></droplet-range>');
  const el = host.querySelector('droplet-range') as DropletRange;

  await settle(3);
  const lowKnob = el.shadowRoot!.querySelectorAll('.knob')[0]!;
  lowKnob.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, clientX: 0, bubbles: true }));
  expect(el.drag).toBe(0);

  lowKnob.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, clientX: 9999, bubbles: true }));
  expect(el.pointerId).toBe(7);

  el.setAttribute('disabled', '');
  expect([el.drag, el.windowBound]).toEqual([null, false]);

  const before = el.value;
  lowKnob.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(el.value).toBe(before);

  host.remove();
});
