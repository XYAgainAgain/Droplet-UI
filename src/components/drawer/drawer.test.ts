import { expect, test } from 'vitest';

import { mount } from '../../testing/index.js';

import type { DropletDrawer } from './index.js';
import '../../testing/define-all.js';

test('defaults to the end side and presents as a modal dialog', () => {
  const host = mount('<droplet-drawer><nav>Links</nav></droplet-drawer>');
  const el = host.querySelector('droplet-drawer') as DropletDrawer;

  expect(el.getAttribute('side')).toBe('end');

  const sheet = el.shadowRoot!.querySelector('.sheet') as HTMLElement;
  expect(sheet.getAttribute('role')).toBe('dialog');
  expect(sheet.getAttribute('aria-modal')).toBe('true');

  host.remove();
});

test('opening emits open, locks scroll and mirrors the heading name, following it while open', async () => {
  const host = mount('<droplet-drawer><h2>Filters</h2></droplet-drawer>');
  const el = host.querySelector('droplet-drawer') as DropletDrawer;

  let opened = 0;
  el.addEventListener('open', () => { opened++; });

  el.open = true;

  const sheet = el.shadowRoot!.querySelector('.sheet') as HTMLElement;
  expect(opened).toBe(1);
  expect(document.body.style.overflow).toBe('hidden');
  expect(sheet.getAttribute('aria-label')).toBe('Filters');
  expect(el.shadowRoot!.activeElement).toBe(sheet);

  el.querySelector('h2')!.textContent = 'Sort';
  await new Promise((resolve) => queueMicrotask(() => resolve(null)));
  expect(sheet.getAttribute('aria-label')).toBe('Sort');

  el.open = false;
  host.remove();
});

test('the close button dismisses the drawer and emits close', async () => {
  const host = mount('<droplet-drawer><nav>Links</nav></droplet-drawer>');
  const el = host.querySelector('droplet-drawer') as DropletDrawer;

  el.open = true;

  const close = el.shadowRoot!.querySelector('.close') as HTMLButtonElement;
  expect(close.getAttribute('aria-label')).toBe('Close');

  const closed = new Promise<void>((resolve) => el.addEventListener('close', () => resolve(), { once: true }));
  close.click();
  await closed;

  expect(el.open).toBe(false);

  host.remove();
});

test('resolvedSide maps start / end to physical sides', () => {
  const host = mount('<droplet-drawer side="start"><p>x</p></droplet-drawer>');
  const el = host.querySelector('droplet-drawer') as DropletDrawer;

  expect(el.resolvedSide).toBe('left');

  el.setAttribute('side', 'bottom');
  expect(el.resolvedSide).toBe('bottom');

  host.remove();
});

test('an authored open activates, reopening mid-exit wins, and removing open mid-exit releases it', async () => {
  const host = mount('<droplet-drawer open label="Nav"><nav>Links</nav></droplet-drawer>');
  const el   = document.body.lastElementChild as DropletDrawer;

  expect(el.modalActive).toBe(true);
  expect(host.inert).toBe(true);

  el.removeAttribute('label');
  expect(el.shadowRoot!.querySelector('.sheet')!.hasAttribute('aria-label')).toBe(false);

  el.open = false;
  expect(el.closing).toBe(true);

  el.open = true;
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(el.open).toBe(true);

  el.open = false;
  expect(el.closing).toBe(true);
  el.removeAttribute('open');

  expect(el.modalActive).toBe(false);
  expect(host.inert).toBe(false);
  expect(el.parentNode).toBe(host);

  host.remove();
});
