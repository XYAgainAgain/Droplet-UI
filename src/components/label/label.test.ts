import { expect, test } from 'vitest';

import { mount, settle } from '../../testing/index.js';

import type { DropletLabel } from './index.js';
import '../../testing/define-all.js';

test('renders a label with a required marker', () => {
  const host = mount('<droplet-label required>Email</droplet-label>');
  const el = host.querySelector('droplet-label') as DropletLabel;

  expect(el.shadowRoot!.querySelector('label')).toBeTruthy();
  expect(el.shadowRoot!.querySelector('.required')?.textContent).toBe('*');

  host.remove();
});

test('gives its `for` target an accessible name across shadow roots', async () => {
  const host = mount('<droplet-label for="email">Email</droplet-label><droplet-input id="email"></droplet-input>');
  await settle(3);

  const input = host.querySelector('droplet-input')!;
  expect(input.getAttribute('label')).toBe('Email');

  host.remove();
});

test('updates and clears only the name and aria-required it wrote', async () => {
  const host = mount('<droplet-label for="email" required>Email</droplet-label><droplet-input id="email"></droplet-input><droplet-input id="own" label="Mine"></droplet-input>');
  await settle(3);

  const label = host.querySelector('droplet-label') as DropletLabel;
  const input = host.querySelector('#email')!;

  expect(input.getAttribute('aria-required')).toBe('true');

  label.textContent = 'Work email';
  await settle(1);
  expect(input.getAttribute('label')).toBe('Work email');

  (label.firstChild as Text).data = 'Home email';
  await settle(1);
  expect(input.getAttribute('label')).toBe('Home email');

  label.remove();
  (label.firstChild as Text).data = 'Office email';
  host.prepend(label);
  expect(input.getAttribute('label')).toBe('Office email');

  label.removeAttribute('required');
  expect(input.hasAttribute('aria-required')).toBe(false);

  label.setAttribute('for', 'own');
  expect(input.hasAttribute('label')).toBe(false);
  expect(host.querySelector('#own')!.getAttribute('label')).toBe('Mine');

  host.remove();
});
