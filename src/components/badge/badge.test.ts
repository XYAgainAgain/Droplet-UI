import { expect, test } from 'vitest';

import { mount, settle } from '../../testing/index.js';

import type { DropletBadge } from './index.js';
import '../../testing/define-all.js';

test('upgrades and renders its slotted content', async () => {
  const host = mount('<droplet-badge>3</droplet-badge>');
  const el = host.querySelector('droplet-badge') as DropletBadge;

  await settle(3);
  expect(el.shadowRoot!.querySelector('.badge')).toBeTruthy();
  expect(el.textContent).toBe('3');

  host.remove();
});

test('variant="mint" paints the mint fill', async () => {
  const host = mount('<droplet-badge variant="mint">Live</droplet-badge>');
  const el = host.querySelector('droplet-badge') as DropletBadge;

  await settle(12);
  const canvas = el.shadowRoot!.querySelector('canvas') as HTMLCanvasElement;
  const pixel = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;

  expect(Math.abs(pixel[0]! - 23)).toBeLessThan(10);
  expect(Math.abs(pixel[1]! - 135)).toBeLessThan(10);
  expect(Math.abs(pixel[2]! - 70)).toBeLessThan(10);

  host.remove();
});

test('live badges expose a polite status region', async () => {
  const host = mount('<droplet-badge live>0</droplet-badge>');
  const el = host.querySelector('droplet-badge') as DropletBadge;

  await settle(3);
  expect(el.getAttribute('role')).toBe('status');
  expect(el.getAttribute('aria-live')).toBe('polite');

  host.remove();
});

test('an authored tabindex makes the badge focusable', async () => {
  const host = mount('<droplet-badge tabindex="0">3</droplet-badge>');
  const el = host.querySelector('droplet-badge') as DropletBadge;

  await settle(3);
  el.focus();
  expect(document.activeElement).toBe(el);

  host.remove();
});

test('squish springs on a pointer or key press, claims Space, ignores a held key, and lets go on blur', async () => {
  const host = mount('<droplet-badge tabindex="0">3</droplet-badge>');
  const el = host.querySelector('droplet-badge') as DropletBadge;
  const key = (type: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true, ...init });
    el.dispatchEvent(event);
    return event;
  };

  await settle(3);
  el.focus();
  expect(key('keydown').defaultPrevented).toBe(false);

  el.squish = true;
  expect(el.hasAttribute('squish')).toBe(true);

  const box = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true }));
  expect(el.body!.state.pointerActive).toBe(true);
  el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
  expect(el.body!.state.pointerActive).toBe(false);

  expect(key('keydown').defaultPrevented).toBe(true);
  expect(el.body!.state.pointerActive).toBe(true);
  const pressV = el.body!.state.pressV;
  expect(key('keydown', { repeat: true }).defaultPrevented).toBe(true);
  expect(el.body!.state.pressV).toBe(pressV);

  el.blur();
  expect(el.keyboardActive).toBe(false);
  expect(el.body!.state.pointerActive).toBe(false);
  expect(el.hasAttribute('role')).toBe(false);

  el.focus();
  expect(key('keydown', { repeat: true }).defaultPrevented).toBe(true);
  expect(el.body!.state.pointerActive).toBe(false);

  const down = (): boolean => el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true }));
  down();
  el.remove();
  host.append(el);
  expect(el.body!.state.pointerActive).toBe(false);
  expect(el.pressPointerId).toBeNull();
  down();
  expect(el.body!.state.pointerActive).toBe(true);

  host.remove();
});
