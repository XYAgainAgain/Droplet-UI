import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { mount } from '../../testing/index.js';

import type { DropletMenu } from './index.js';
import '../../testing/define-all.js';

function makeMenu (): { host: HTMLDivElement; el: DropletMenu } {
  const host = mount(`
    <droplet-menu>
      <button slot="trigger">Actions</button>
      <droplet-menu-item value="edit">Edit</droplet-menu-item>
      <droplet-menu-item value="del" danger>Delete</droplet-menu-item>
    </droplet-menu>`);
  return { host, el: host.querySelector('droplet-menu') as DropletMenu };
}

test('marks the trigger as a menu button', () => {
  const { host } = makeMenu();
  const trigger = host.querySelector('[slot="trigger"]') as HTMLElement;

  expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');

  host.remove();
});

test('renders one row per item when opened', () => {
  const { host, el } = makeMenu();
  const trigger = host.querySelector('[slot="trigger"]') as HTMLElement;

  el.open();

  expect(el.shadowRoot!.querySelectorAll('.item').length).toBe(2);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(el.shadowRoot!.querySelector('.item[data-danger]')).not.toBeNull();

  host.remove();
});

test('picking a row fires select with the item value and closes', () => {
  const { host, el } = makeMenu();

  let picked = '';
  el.addEventListener('select', (event) => { picked = (event as CustomEvent).detail.value; });

  el.open();
  const rows = el.shadowRoot!.querySelectorAll('.item');
  (rows[1] as HTMLElement).click();

  expect(picked).toBe('del');
  expect(el.isOpen).toBe(false);

  host.remove();
});

test('reopening during the exit keeps the menu shown, and an adopted menu starts closed', async () => {
  const { host, el } = makeMenu();
  const menu = el.shadowRoot!.querySelector<HTMLElement>('.menu')!;
  const trigger = host.querySelector('[slot="trigger"]')!;
  const frame = document.createElement('iframe');
  const press = (doc: Document): boolean => doc.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));

  try {
    el.open();
    el.close();
    el.open();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(menu.hasAttribute('data-open')).toBe(true);

    document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.body.append(host);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    el.open();
    press(document);
    expect(el.isOpen).toBe(true);
    press(doc);
    expect(el.isOpen).toBe(false);

    document.body.append(host);
    expect(menu.hasAttribute('data-open')).toBe(false);
  } finally {
    host.remove();
    frame.remove();
  }
});

test('a link item is an anchor that tracks its item while open, Enter follows it, and following it closes the menu', async () => {
  const host = mount(`
    <droplet-menu>
      <button slot="trigger">Actions</button>
      <droplet-menu-item href="#docs" target="_blank">Docs</droplet-menu-item>
      <droplet-menu-item href="#off" disabled>Off</droplet-menu-item>
    </droplet-menu>`);
  const el = host.querySelector('droplet-menu') as DropletMenu;
  const onClick = vi.fn((event: Event) => event.preventDefault());
  let picked = '';

  el.addEventListener('select', (event) => { picked = (event as CustomEvent).detail.value; });
  el.open();
  const [first, off] = el.shadowRoot!.querySelectorAll<HTMLAnchorElement>('.item');
  expect(first!.tagName).toBe('A');
  expect(first!.getAttribute('href')).toBe('#docs');
  expect(first!.target).toBe('_blank');
  expect(first!.getAttribute('role')).toBe('menuitem');
  expect(off!.hasAttribute('href')).toBe(false);
  expect(off!.getAttribute('aria-disabled')).toBe('true');

  const source = host.querySelector('droplet-menu-item')!;
  source.setAttribute('href', '#moved');
  await Promise.resolve();
  const [moved] = el.shadowRoot!.querySelectorAll<HTMLAnchorElement>('.item');
  expect(moved!.getAttribute('href')).toBe('#moved');
  expect(el.shadowRoot!.activeElement).toBe(moved);
  source.setAttribute('disabled', '');
  await Promise.resolve();
  expect(el.shadowRoot!.querySelector('.item')!.hasAttribute('href')).toBe(false);
  source.removeAttribute('disabled');
  await Promise.resolve();
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>('.item')!;

  link.addEventListener('click', onClick);
  link.focus();
  await userEvent.keyboard('{Enter}');
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(picked).toBe('Docs');
  expect(el.isOpen).toBe(false);

  host.remove();
});
