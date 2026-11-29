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

test('snaps attribute and default values to the step grid like a native range', async () => {
  const host = mount('<droplet-range min="5" max="22" step="10" low="11"></droplet-range>');
  const el = host.querySelector('droplet-range') as DropletRange;

  await settle(3);
  expect(el.value).toBe('15,15');

  el.setAttribute('low', '9');
  expect(el.value).toBe('5,15');

  el.shadowRoot!.querySelectorAll('.knob')[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(el.value).toBe('5,5');

  el.setAttribute('step', 'any');
  el.setAttribute('high', '10.5');
  expect(el.value).toBe('5,10.5');

  el.setAttribute('min', '0');
  el.setAttribute('low', '0');
  el.setAttribute('high', '1');
  el.setAttribute('max', '0.00000000003');
  el.setAttribute('step', '0.00000000001');
  expect(el.value).toBe('0,3e-11');

  el.setAttribute('max', '0.12345678906');
  el.setAttribute('step', '0.12345678906');
  el.setAttribute('high', '2');
  expect(el.topValue).toBe(0.12345678906);
  expect(el.value).toBe('0,0.12345678906');

  el.setAttribute('min', '-100000000000000000000');
  el.setAttribute('max', '-1');
  el.setAttribute('step', '1');
  el.setAttribute('high', '5');
  expect(el.topValue).toBe(-1);
  expect(el.value).toBe('-1,-1');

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

test('an authored tabindex="-1" stays on the host and takes both knobs out of the Tab order', async () => {
  const host = mount('<droplet-range tabindex="-1"></droplet-range>');
  const el = host.firstElementChild as DropletRange;

  await settle(3);
  expect(el.getAttribute('tabindex')).toBe('-1');
  expect([...el.shadowRoot!.querySelectorAll<HTMLElement>('.knob')].map((knob) => knob.tabIndex)).toEqual([-1, -1]);

  host.remove();
});

test('aria-valuetext reaches both knobs, a per-thumb text beats it, and removal restores the numbers', async () => {
  const host = mount('<droplet-range label="Price" low="20" high="70" aria-valuetext="Mid-range"></droplet-range>');
  const el = host.firstElementChild as DropletRange;

  await settle(3);
  const [low, high] = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.knob')];
  const texts = (): (string | null)[] => [low!.getAttribute('aria-valuetext'), high!.getAttribute('aria-valuetext')];

  expect(low!.getAttribute('aria-label')).toBe('Price minimum');
  expect(texts()).toEqual(['Mid-range', 'Mid-range']);

  el.setAttribute('low-valuetext', '$20');
  expect(texts()).toEqual(['$20', 'Mid-range']);

  el.setAttribute('high-valuetext', '$70');
  el.removeAttribute('aria-valuetext');
  expect(texts()).toEqual(['$20', '$70']);

  el.removeAttribute('low-valuetext');
  el.removeAttribute('high-valuetext');
  expect(texts()).toEqual(['20', '70']);

  host.remove();
});

test('per-thumb value text names the thumb, so swapped bounds keep it on the minimum and maximum', async () => {
  const host = mount('<droplet-range low="70" high="20" low-valuetext="Minimum text" high-valuetext="Maximum text"></droplet-range>');
  const el = host.firstElementChild as DropletRange;

  await settle(3);
  const knobs = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.knob')];

  expect(knobs.map((knob) => knob.getAttribute('aria-valuenow'))).toEqual(['20', '70']);
  expect(knobs.map((knob) => knob.getAttribute('aria-valuetext'))).toEqual(['Minimum text', 'Maximum text']);

  host.remove();
});
