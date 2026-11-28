import { expect, test } from 'vitest';

import { mount, raf } from '../../testing/index.js';

import type { DropletPagination } from './index.js';
import '../../testing/define-all.js';

test('renders a windowed page list with a current page', async () => {
  const host = mount('<droplet-pagination total="12" page="3"></droplet-pagination>');
  const el = host.querySelector('droplet-pagination') as DropletPagination;
  await raf();

  expect(el.page).toBe(3);
  const current = el.shadowRoot!.querySelector('droplet-button[aria-current]');
  expect(current?.textContent).toBe('3');

  host.remove();
});

test('clicking a page button navigates and fires change', async () => {
  const host = mount('<droplet-pagination total="5" page="1"></droplet-pagination>');
  const el = host.querySelector('droplet-pagination') as DropletPagination;
  await raf();

  let detailPage = 0;
  el.addEventListener('change', (event) => { detailPage = (event as CustomEvent).detail.page; });

  const buttons = [...el.shadowRoot!.querySelectorAll('droplet-button')];
  const pageTwo = buttons.find((b) => b.textContent === '2')!;
  pageTwo.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(el.page).toBe(2);
  expect(detailPage).toBe(2);

  host.remove();
});

test('moving from page 1 to 6 does not duplicate page numbers', async () => {
  const host = mount('<droplet-pagination total="12" page="1"></droplet-pagination>');
  const el = host.querySelector('droplet-pagination') as DropletPagination;
  await raf();

  for (let i = 0; i < 5; i++) {
    const next = [...el.shadowRoot!.querySelectorAll('droplet-button')].find((button) => button.getAttribute('label') === 'Next page');

    next?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await raf();
  }

  expect(el.page).toBe(6);

  const labels = [...el.shadowRoot!.querySelectorAll('droplet-button')].map((button) => button.textContent?.trim() ?? '');
  const pages  = labels.filter((label) => /^\d+$/.test(label));

  expect(pages.filter((label) => label === '5')).toHaveLength(1);
  expect(new Set(pages).size).toBe(pages.length);

  host.remove();
});

test('focus follows the arrow across a page change, then the current page once it disables', async () => {
  const host = mount('<droplet-pagination total="3" page="1"></droplet-pagination>');
  const el = host.querySelector('droplet-pagination') as DropletPagination;
  await raf();

  const next = (): HTMLElement => el.shadowRoot!.querySelector('droplet-button[label="Next page"]')!;

  next().focus();
  next().dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(el.page).toBe(2);
  expect(el.shadowRoot!.activeElement).toBe(next());

  next().dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(el.page).toBe(3);
  expect(el.shadowRoot!.activeElement?.textContent).toBe('3');

  host.remove();
});
