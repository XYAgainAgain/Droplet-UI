import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { GlassHost } from '../../element/glass.js';
import { mount, settle } from '../../testing/index.js';

import type { DropletChip } from './index.js';
import '../../testing/define-all.js';

test('a plain chip renders its label in a span', async () => {
  const host = mount('<droplet-chip>Design</droplet-chip>');
  const el = host.querySelector('droplet-chip') as DropletChip;

  await settle(3);
  expect(el.shadowRoot!.querySelector('span.main')).toBeTruthy();

  host.remove();
});

test('selectable chips toggle aria-pressed and fire change', async () => {
  const host = mount('<droplet-chip selectable>Filter</droplet-chip>');
  const el = host.querySelector('droplet-chip') as DropletChip;

  await settle(3);
  let changes = 0;
  el.addEventListener('change', () => { changes += 1; });

  const button = el.shadowRoot!.querySelector('button.main') as HTMLButtonElement;
  button.click();

  expect(el.selected).toBe(true);
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(changes).toBe(1);

  host.remove();
});

test('selectable chips follow native key timing: Enter on keydown, Space on keyup', async () => {
  const host = mount('<droplet-chip selectable>Filter</droplet-chip>');
  const el = host.querySelector('droplet-chip') as DropletChip;

  await settle(3);
  el.focus();

  await userEvent.keyboard('{Enter>}');
  expect(el.selected).toBe(true);
  await userEvent.keyboard('{/Enter}');

  await userEvent.keyboard('{Space>}');
  expect(el.selected).toBe(true);

  await userEvent.keyboard('{/Space}');
  expect(el.selected).toBe(false);

  host.remove();
});

test('removable chips fire a cancelable remove event', async () => {
  const host = mount('<droplet-chip removable>Dismiss</droplet-chip>');
  const el = host.querySelector('droplet-chip') as DropletChip;

  await settle(3);
  let removed = 0;
  el.addEventListener('remove', (event) => { removed += 1; event.preventDefault(); });

  (el.shadowRoot!.querySelector('.remove') as HTMLButtonElement).click();

  expect(removed).toBe(1);
  expect(el.isConnected).toBe(true);

  host.remove();
});

test('on glass, a selected chip takes an accent tint, with no eased fill between', async () => {
  const accent = new Map<HTMLElement, boolean>();
  const paint  = vi.spyOn(GlassHost.prototype, 'paint').mockImplementation(function (this: GlassHost, input) {
    accent.set(this.host, input.accent);
    return false;
  });
  const host = mount('<droplet-chip material="glass" selectable selected>A</droplet-chip><droplet-chip material="glass" selectable>B</droplet-chip>');

  await settle(16);

  expect([...host.children].map((el) => accent.get(el as HTMLElement))).toEqual([true, false]);

  const plain = host.children[1] as DropletChip;
  plain.setAttribute('selected', '');
  await settle(1);

  expect([accent.get(plain), plain.selectTarget]).toEqual([true, 1]);

  paint.mockRestore();
  host.remove();
});
