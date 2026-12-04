import { expect, test, vi } from 'vitest';

import { GlassHost } from '../../element/glass.js';
import { mount, settle } from '../../testing/index.js';

import type { DropletSwitch } from './index.js';
import '../../testing/define-all.js';

test('upgrades with a role=switch native input', async () => {
  const host = mount('<droplet-switch>Wi-Fi</droplet-switch>');
  const el = host.querySelector('droplet-switch') as DropletSwitch;

  await settle(3);
  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;
  expect(input.getAttribute('role')).toBe('switch');

  host.remove();
});

test('reflects checked onto the inner input and aria-checked', async () => {
  const host = mount('<droplet-switch checked>Wi-Fi</droplet-switch>');
  const el = host.querySelector('droplet-switch') as DropletSwitch;

  await settle(3);
  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;
  expect(input.checked).toBe(true);
  expect(input.getAttribute('aria-checked')).toBe('true');

  host.remove();
});

test('clicking the label toggles and fires change', async () => {
  const host = mount('<droplet-switch>Wi-Fi</droplet-switch>');
  const el = host.querySelector('droplet-switch') as DropletSwitch;

  await settle(3);
  let fired = 0;
  el.addEventListener('change', () => { fired += 1; });

  (el.shadowRoot!.querySelector('.label') as HTMLElement).click();

  expect(el.checked).toBe(true);
  expect(fired).toBe(1);

  host.remove();
});

test('on-state mint variant paints the mint track', async () => {
  const host = mount('<droplet-switch checked variant="mint">Wi-Fi</droplet-switch>');
  const el = host.querySelector('droplet-switch') as DropletSwitch;

  await settle(16);
  const canvas = el.shadowRoot!.querySelector('canvas') as HTMLCanvasElement;
  // Left third: the white thumb rests on the right when on
  const pixel = canvas.getContext('2d')!.getImageData(Math.round(canvas.width * 0.32), Math.round(canvas.height * 0.5), 1, 1).data;

  expect(Math.abs(pixel[0]! - 23)).toBeLessThan(12);
  expect(Math.abs(pixel[1]! - 135)).toBeLessThan(12);
  expect(Math.abs(pixel[2]! - 70)).toBeLessThan(12);

  host.remove();
});

test('on glass, the checked track takes an accent tint and every thumb paints opaque', async () => {
  const opaque = new Map<unknown, boolean>();
  const accent = new Map<unknown, boolean>();
  const paint  = vi.spyOn(GlassHost.prototype, 'paint').mockImplementation((input) => {
    opaque.set(input.body, input.opaque);
    accent.set(input.body, input.accent);
    return false;
  });
  const host = mount('<droplet-switch material="glass" checked>On</droplet-switch><droplet-switch material="glass">Off</droplet-switch>');
  const [on, off] = host.children as unknown as [DropletSwitch, DropletSwitch];

  await settle(16);

  expect([on.body, on.thumbBody, off.body, off.thumbBody].map((body) => opaque.get(body))).toEqual([false, true, false, true]);
  expect([on.body, off.body].map((body) => accent.get(body))).toEqual([true, false]);

  paint.mockRestore();
  host.remove();
});

test('uses the release distance and side for a drag completed within one frame', async () => {
  const host = mount('<droplet-switch checked></droplet-switch>');
  const el = host.firstElementChild as DropletSwitch;
  await settle(3);

  const rect = el.track.getBoundingClientRect();
  const touch = { pointerId: 7, pointerType: 'touch', bubbles: true };
  const changes: Event[] = [];
  el.addEventListener('change', (event) => changes.push(event));
  const left = { ...touch, clientX: rect.left + 5 };
  const right = { ...touch, clientX: rect.right - 5 };

  const sameSide = { ...touch, clientX: rect.left + rect.width / 2 + 2 };
  el.track.dispatchEvent(new PointerEvent('pointerdown', sameSide));
  el.track.dispatchEvent(new PointerEvent('pointerup', right));
  expect(el.checked).toBe(true);
  expect(changes).toHaveLength(0);

  el.checked = false;
  el.track.dispatchEvent(new PointerEvent('pointerdown', left));
  el.track.dispatchEvent(new PointerEvent('pointermove', right));
  el.track.dispatchEvent(new PointerEvent('pointerup', right));
  expect(el.checked).toBe(true);
  expect(changes).toHaveLength(1);

  host.remove();
});

test('measures a same-side drag along the axis of a rotated switch', async () => {
  const host = mount('<div style="display:inline-block;transform:rotate(90deg)"><droplet-switch checked></droplet-switch></div>');
  const el = host.querySelector('droplet-switch') as DropletSwitch;
  await settle(3);

  const rect = el.track.getBoundingClientRect();
  const touch = { pointerId: 7, pointerType: 'touch', bubbles: true, clientX: rect.left + rect.width / 2 };
  el.track.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientY: rect.top + rect.height / 2 + 2 }));
  el.track.dispatchEvent(new PointerEvent('pointerup', { ...touch, clientY: rect.bottom - 5 }));
  const checked = el.checked;
  host.remove();
  expect(checked).toBe(true);
});

test('disabling a switch mid-drag releases its pointer without committing', async () => {
  const host = mount('<droplet-switch checked></droplet-switch>');
  const el = host.firstElementChild as DropletSwitch;
  await settle(3);

  const changes: Event[] = [];
  el.addEventListener('change', (event) => changes.push(event));
  const rect = el.track.getBoundingClientRect();
  const touch = { pointerId: 7, pointerType: 'touch', bubbles: true };
  const left = { ...touch, clientX: rect.left + 5 };
  const right = { ...touch, clientX: rect.right - 5 };
  el.track.dispatchEvent(new PointerEvent('pointerdown', right));
  el.disabled = true;
  expect(el.body!.state.targetClickDepth).toBe(0);
  el.track.dispatchEvent(new PointerEvent('pointermove', left));
  el.track.dispatchEvent(new PointerEvent('pointerup', left));
  expect(el.checked).toBe(true);
  expect(changes).toHaveLength(0);
  expect(el.pointerId).toBeNull();
  host.remove();
});

test('keeps the first touch and ignores repeated activation keys', async () => {
  const host = mount('<droplet-switch></droplet-switch>');
  const el = host.firstElementChild as DropletSwitch;
  await settle(3);

  const touch = { pointerId: 7, pointerType: 'touch', bubbles: true };
  el.track.dispatchEvent(new PointerEvent('pointerdown', touch));
  el.track.dispatchEvent(new PointerEvent('pointerdown', { ...touch, pointerId: 8 }));
  expect(el.pointerId).toBe(7);
  el.track.dispatchEvent(new PointerEvent('pointercancel', touch));

  for (const key of [' ', 'Enter']) {
    const before = el.checked;
    el.input.dispatchEvent(new KeyboardEvent('keydown', { key }));
    el.input.dispatchEvent(new KeyboardEvent('keydown', { key, repeat: true }));
    expect(el.checked).toBe(!before);
  }

  host.remove();
});

test('submits its value in a form when on', async () => {
  const host = mount('<form><droplet-switch name="wifi" value="on" checked>Wi-Fi</droplet-switch></form>');
  await settle(3);

  const data = new FormData(host.querySelector('form') as HTMLFormElement);
  expect(data.get('wifi')).toBe('on');

  host.remove();
});
