import { expect, test, vi } from 'vitest';

import { defineCompat } from '../../compat/index.js';
import { GlassHost } from '../../element/glass.js';
import { mount, settle } from '../../testing/index.js';

import type { DropletCheckbox } from './index.js';
import '../../testing/define-all.js';

test('upgrades with a hidden native checkbox', async () => {
  const host = mount('<droplet-checkbox>Remember me</droplet-checkbox>');
  const el = host.querySelector('droplet-checkbox') as DropletCheckbox;

  await settle(3);
  expect(el.shadowRoot!.querySelector('input[type=checkbox]')).toBeInstanceOf(HTMLInputElement);

  host.remove();
});

test('reflects the checked attribute onto the inner input', async () => {
  const host = mount('<droplet-checkbox checked>x</droplet-checkbox>');
  const el = host.querySelector('droplet-checkbox') as DropletCheckbox;

  await settle(3);
  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;
  expect(input.checked).toBe(true);

  el.checked = false;
  await settle(2);
  expect(input.checked).toBe(false);

  host.remove();
});

test('a user toggle fires change and updates the attribute', async () => {
  const host = mount('<droplet-checkbox>x</droplet-checkbox>');
  const el = host.querySelector('droplet-checkbox') as DropletCheckbox;

  await settle(3);
  let fired = 0;
  el.addEventListener('change', () => { fired += 1; });

  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;
  const touch = { pointerId: 17, pointerType: 'touch', bubbles: true, composed: true };
  input.dispatchEvent(new PointerEvent('pointerdown', touch));
  el.frame(1 / 60);
  expect(el.scale).toBeLessThan(1);
  input.dispatchEvent(new PointerEvent('lostpointercapture', touch));
  expect(el.pressPointer).toBeNull();

  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(el.pressKey).toBeNull();

  input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
  const velocity = el.scaleVelocity;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true }));
  expect(el.scaleVelocity).toBe(velocity);
  input.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));

  input.click();

  expect(fired).toBe(1);
  expect(el.hasAttribute('checked')).toBe(true);

  host.remove();
});

test('checked mint variant paints the accent fill', async () => {
  const host = mount('<droplet-checkbox checked variant="mint">x</droplet-checkbox>');
  const el = host.querySelector('droplet-checkbox') as DropletCheckbox;

  await settle(12);
  const canvas = el.shadowRoot!.querySelector('canvas') as HTMLCanvasElement;
  const pixel = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;

  expect(Math.abs(pixel[0]! - 23)).toBeLessThan(10);
  expect(Math.abs(pixel[1]! - 135)).toBeLessThan(10);
  expect(Math.abs(pixel[2]! - 70)).toBeLessThan(10);

  host.remove();
});

test('participates in a form when checked, an empty value included', async () => {
  const host = mount('<form><droplet-checkbox name="agree" checked value="yes">x</droplet-checkbox><droplet-checkbox name="blank" checked value="">y</droplet-checkbox></form>');
  await settle(3);

  const data = new FormData(host.querySelector('form') as HTMLFormElement);
  expect(data.get('agree')).toBe('yes');
  expect(data.get('blank')).toBe('');

  host.remove();
});

test('a jelly-* tag gets no held cue, even under a feel scope', async () => {
  defineCompat({ strict: false });
  const host = mount('<jelly-checkbox>Plain</jelly-checkbox><div data-droplet-feel="gel"><jelly-checkbox>Scoped</jelly-checkbox></div>');
  const [plain, scoped] = [...host.querySelectorAll('jelly-checkbox')] as [DropletCheckbox, DropletCheckbox];
  await settle(3);

  for (const el of [plain, scoped]) {
    const target = el.shadowRoot!.querySelector('input')!;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  }

  expect(plain.pressKey).toBeNull();
  expect(scoped.pressKey).toBeNull();
  host.remove();
});

test('on glass, a checked box or radio takes an accent tint under its mark and an unchecked one takes plain glass', async () => {
  const accent = new Map<HTMLElement, boolean>();
  const paint  = vi.spyOn(GlassHost.prototype, 'paint').mockImplementation(function (this: GlassHost, input) {
    accent.set(this.host, input.accent);
    return false;
  });
  const host = mount(`
    <droplet-checkbox material="glass" checked>A</droplet-checkbox>
    <droplet-checkbox material="glass" indeterminate>B</droplet-checkbox>
    <droplet-checkbox material="glass">C</droplet-checkbox>
    <droplet-radio material="glass" checked>D</droplet-radio>
    <droplet-radio material="glass">E</droplet-radio>
  `);

  await settle(16);

  expect([...host.children].map((el) => accent.get(el as HTMLElement))).toEqual([true, true, false, true, false]);

  paint.mockRestore();
  host.remove();
});
