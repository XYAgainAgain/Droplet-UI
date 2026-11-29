import { expect, test } from 'vitest';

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
