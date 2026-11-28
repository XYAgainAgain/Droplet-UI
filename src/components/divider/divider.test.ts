import { expect, test } from 'vitest';

import { mount } from '../../testing/index.js';

import type { DropletDivider } from './index.js';
import '../../testing/define-all.js';

test('upgrades as a separator with a plain rule', () => {
  const host = mount('<droplet-divider></droplet-divider>');
  const el = host.querySelector('droplet-divider') as DropletDivider;

  expect(el.getAttribute('role')).toBe('separator');
  expect(el.shadowRoot!.querySelector('.line')).toBeTruthy();

  host.remove();
});

test('renders a live labeled rule from slotted content', async () => {
  const host = mount('<droplet-divider>or</droplet-divider>');
  const el = host.querySelector('droplet-divider') as DropletDivider;
  const line = el.shadowRoot!.querySelector<HTMLElement>('.line')!;
  const labeled = el.shadowRoot!.querySelector<HTMLElement>('.labeled')!;
  const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

  expect(labeled.querySelector('slot')!.assignedNodes()[0]!.textContent).toBe('or');
  expect([line.hidden, labeled.hidden]).toEqual([true, false]);

  (el.firstChild as Text).data = '  ';
  await tick();
  expect([line.hidden, labeled.hidden]).toEqual([false, true]);

  el.innerHTML = '<i></i>';
  await tick();
  expect([line.hidden, labeled.hidden]).toEqual([true, false]);

  el.textContent = '';
  await tick();
  expect([line.hidden, labeled.hidden]).toEqual([false, true]);

  host.remove();
});

test('vertical dividers expose aria-orientation', () => {
  const host = mount('<droplet-divider direction="vertical"></droplet-divider>');
  const el = host.querySelector('droplet-divider') as DropletDivider;

  expect(el.getAttribute('aria-orientation')).toBe('vertical');

  host.remove();
});
