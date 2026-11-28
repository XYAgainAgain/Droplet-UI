import { expect, test } from 'vitest';

import { mount } from '../../testing/index.js';

import type { DropletBreadcrumbs } from './index.js';
import '../../testing/define-all.js';

test('renders a nav trail with links and a current page', () => {
  const host = mount('<droplet-breadcrumbs><a href="/">Home</a><a href="/lib">Library</a><span>Switch</span></droplet-breadcrumbs>');
  const el = host.querySelector('droplet-breadcrumbs') as DropletBreadcrumbs;

  const links = el.shadowRoot!.querySelectorAll('a');
  expect(links.length).toBe(2);
  expect(links[0]!.getAttribute('href')).toBe('/');

  const current = el.shadowRoot!.querySelector('.current');
  expect(current?.getAttribute('aria-current')).toBe('page');
  expect(current?.textContent).toBe('Switch');

  host.remove();
});

test('a reinserted trail keeps following its light DOM', async () => {
  const host = mount('<droplet-breadcrumbs><a href="/">Home</a><span>Switch</span></droplet-breadcrumbs>');
  const el = host.querySelector('droplet-breadcrumbs') as DropletBreadcrumbs;

  el.remove();
  host.appendChild(el);

  el.lastElementChild!.textContent = 'Slider';
  await new Promise((resolve) => setTimeout(resolve));

  expect(el.shadowRoot!.querySelector('.current')?.textContent).toBe('Slider');

  host.remove();
});
