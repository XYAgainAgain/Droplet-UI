import { expect, test } from 'vitest';

import { mount, settle } from '../../testing/index.js';

import type { DropletRadio } from './index.js';
import '../../testing/define-all.js';

test('upgrades with a role=radio control', async () => {
  const host = mount('<droplet-radio>One</droplet-radio>');
  const el = host.querySelector('droplet-radio') as DropletRadio;

  await settle(3);
  const control = el.shadowRoot!.querySelector('.control')!;
  expect(control.getAttribute('role')).toBe('radio');

  host.remove();
});

test('reflects checked into aria-checked', async () => {
  const host = mount('<droplet-radio checked>One</droplet-radio>');
  const el = host.querySelector('droplet-radio') as DropletRadio;

  await settle(3);
  expect(el.shadowRoot!.querySelector('.control')!.getAttribute('aria-checked')).toBe('true');

  host.remove();
});

test('selecting one radio deselects its group siblings and fires change', async () => {
  const host = mount(`
    <droplet-radio name="plan" value="a" checked>A</droplet-radio>
    <droplet-radio name="plan" value="b">B</droplet-radio>`);
  const [a, b] = [...host.querySelectorAll('droplet-radio')] as [DropletRadio, DropletRadio];

  await settle(3);
  let fired = 0;
  b.addEventListener('change', () => { fired += 1; });

  (b.shadowRoot!.querySelector('.wrap') as HTMLElement).click();

  expect(b.checked).toBe(true);
  expect(a.checked).toBe(false);
  expect(fired).toBe(1);

  host.remove();
});

test('selected mint variant paints the accent fill', async () => {
  const host = mount('<droplet-radio checked variant="mint">One</droplet-radio>');
  const el = host.querySelector('droplet-radio') as DropletRadio;

  await settle(12);
  const canvas = el.shadowRoot!.querySelector('canvas') as HTMLCanvasElement;
  const pixel = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;

  expect(Math.abs(pixel[0]! - 23)).toBeLessThan(10);
  expect(Math.abs(pixel[1]! - 135)).toBeLessThan(10);
  expect(Math.abs(pixel[2]! - 70)).toBeLessThan(10);

  host.remove();
});

test('submits the selected value in a form', async () => {
  const host = mount(`
    <form>
      <droplet-radio name="plan" value="a">A</droplet-radio>
      <droplet-radio name="plan" value="b" checked>B</droplet-radio>
    </form>`);

  await settle(3);
  const data = new FormData(host.querySelector('form') as HTMLFormElement);
  expect(data.get('plan')).toBe('b');

  host.remove();
});

test('a group keeps one checked radio and one tab stop as radios are checked and removed', async () => {
  const host = mount(`
    <form>
      <droplet-radio name="plan" value="a" checked>A</droplet-radio>
      <droplet-radio name="plan" value="b" checked>B</droplet-radio>
      <droplet-radio name="plan" value="c">C</droplet-radio>
    </form>`);
  const form = host.querySelector('form') as HTMLFormElement;
  const [a, b, c] = [...host.querySelectorAll('droplet-radio')] as [DropletRadio, DropletRadio, DropletRadio];
  const stops = (): number => [a, b, c].filter((radio) => radio.isConnected && radio.control.tabIndex === 0).length;

  await settle(3);
  expect(new FormData(form).getAll('plan')).toEqual(['b']);

  a.checked = true;
  expect(new FormData(form).getAll('plan')).toEqual(['a']);

  a.remove();
  await settle(1);
  expect(stops()).toBe(1);
  expect(b.control.tabIndex).toBe(0);

  b.checked = false;
  b.remove();
  await settle(1);
  expect(c.control.tabIndex).toBe(0);
  form.prepend(b);
  await settle(1);
  expect(stops()).toBe(1);

  b.disabled = true;
  b.formStateRestoreCallback('on');
  expect(b.checked).toBe(true);
  b.formStateRestoreCallback('off');
  expect(b.checked).toBe(false);

  const box = document.createElement('div');

  box.innerHTML = '<droplet-radio name="late" checked>X</droplet-radio><droplet-radio name="late" checked>Y</droplet-radio>';
  const [x, y] = [...box.querySelectorAll('droplet-radio')] as [DropletRadio, DropletRadio];

  form.append(box);
  expect([x.checked, y.checked]).toEqual([false, true]);
  expect([x.defaultChecked, y.defaultChecked]).toEqual([true, true]);

  host.remove();
});

test('a checked radio with tabindex="-1" hands the group Tab stop to a peer', async () => {
  const host = mount('<droplet-radio name="tab-opt" checked tabindex="-1">A</droplet-radio><droplet-radio name="tab-opt">B</droplet-radio>');
  const [a, b] = [...host.children] as DropletRadio[];

  await settle(3);
  expect(a!.getAttribute('tabindex')).toBe('-1');
  expect([a!.control.tabIndex, b!.control.tabIndex]).toEqual([-1, 0]);

  host.remove();
});
