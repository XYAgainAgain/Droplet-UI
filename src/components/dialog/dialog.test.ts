import { expect, test, vi } from 'vitest';

import { mount } from '../../testing/index.js';

import type { DropletDialog } from './index.js';
import '../../testing/define-all.js';

test('opening sets aria-modal and mirrors the heading as the accessible name', () => {
  const host = mount('<droplet-dialog><h2>Confirm delete</h2><p>Sure?</p></droplet-dialog>');
  const el = host.querySelector('droplet-dialog') as DropletDialog;

  el.showModal();

  const dialog = el.shadowRoot!.querySelector('.dialog') as HTMLElement;
  expect(el.open).toBe(true);
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(dialog.getAttribute('aria-label')).toBe('Confirm delete');

  el.open = false;
  host.remove();
});

test('an explicit label wins over the heading', () => {
  const host = mount('<droplet-dialog label="Settings"><h2>Ignored</h2></droplet-dialog>');
  const el = host.querySelector('droplet-dialog') as DropletDialog;

  el.open = true;

  const dialog = el.shadowRoot!.querySelector('.dialog') as HTMLElement;
  expect(dialog.getAttribute('aria-label')).toBe('Settings');

  el.open = false;
  host.remove();
});

test('emits an open event and locks the body scroll while open, then puts the page overflow back', async () => {
  const host = mount('<droplet-dialog label="X"><p>Body</p></droplet-dialog>');
  const el = host.querySelector('droplet-dialog') as DropletDialog;

  let opened = 0;
  el.addEventListener('open', () => { opened++; });
  await vi.waitFor(() => expect(document.body.style.overflow).toBe(''));
  document.body.style.overflowX = 'hidden';

  el.open = true;
  expect(opened).toBe(1);
  expect(document.body.style.overflow).toBe('hidden');

  el.open = false;
  await vi.waitFor(() => expect(document.body.style.getPropertyValue('overflow-y')).toBe(''));
  expect(document.body.style.getPropertyValue('overflow-x')).toBe('hidden');

  document.body.style.removeProperty('overflow-x');
  host.remove();
});

function modal (html: string): { host: HTMLDivElement; el: DropletDialog } {
  const host = mount(html);
  return { host, el: (host.querySelector('droplet-dialog') ?? document.body.lastElementChild) as DropletDialog };
}

function escape (): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
}

test('an authored open activates the modal lifecycle, and repeat writes start no second session', async () => {
  const { host, el } = modal('<droplet-dialog open label="X"><p>Body</p></droplet-dialog>');

  expect(el.modalActive).toBe(true);
  expect(el.parentNode).toBe(document.body);
  expect(host.inert).toBe(true);

  el.setAttribute('open', 'open');
  el.removeAttribute('open');

  expect(el.modalActive).toBe(false);
  expect(host.inert).toBe(false);
  expect(el.parentNode).toBe(host);

  host.remove();
});

test('removing open mid-exit releases the modal, and reopening mid-exit wins', async () => {
  const { host, el } = modal('<droplet-dialog label="X"><p>Body</p></droplet-dialog>');

  let closed = 0;
  el.addEventListener('close', () => { closed++; });

  el.open = true;
  el.open = false;
  expect(el.closing).toBe(true);

  el.open = true;
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(el.open).toBe(true);
  expect(el.modalActive).toBe(true);
  expect(closed).toBe(0);

  el.open = false;
  expect(el.closing).toBe(true);
  el.removeAttribute('open');

  expect(el.modalActive).toBe(false);
  expect(host.inert).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(closed).toBe(1);

  host.remove();
});

test('removing an open portaled modal discards it without reinserting it', async () => {
  const { host, el } = modal('<droplet-dialog label="X"><p>Body</p></droplet-dialog>');

  el.open = true;
  el.remove();
  await Promise.resolve();

  expect(el.isConnected).toBe(false);
  expect(el.modalActive).toBe(false);
  expect(host.inert).toBe(false);
  expect([...host.childNodes].some((node) => node.nodeType === Node.COMMENT_NODE)).toBe(false);

  host.appendChild(el);
  expect(el.modalActive).toBe(true);

  el.removeAttribute('open');
  host.remove();
});

test('Escape closes an open popover inside the modal, not the modal', () => {
  const { host, el } = modal(`
    <droplet-dialog label="Outer">
      <droplet-popover><button slot="trigger">Open</button><div slot="content"><button>Item</button></div></droplet-popover>
    </droplet-dialog>`);
  const popover = el.querySelector('droplet-popover') as HTMLElement & { open (): void; isOpen: boolean };

  el.open = true;
  popover.open();
  escape();

  expect(popover.isOpen).toBe(false);
  expect(el.closing).toBe(false);

  el.removeAttribute('open');
  host.remove();
});

test('an open modal moved to another parent starts a fresh session there', async () => {
  const { host, el } = modal('<droplet-dialog label="X"><p>Body</p></droplet-dialog>');
  const other = mount('');

  let opened = 0;
  el.addEventListener('open', () => { opened++; });

  el.open = true;
  el.remove();
  other.append(el);
  await Promise.resolve();

  expect(el.modalActive).toBe(true);
  expect(el.parentNode).toBe(document.body);
  expect(opened).toBe(1);

  el.removeAttribute('open');

  expect(el.parentNode).toBe(other);
  expect(other.inert).toBe(false);
  expect(host.inert).toBe(false);
  expect([...host.childNodes].some((node) => node.nodeType === Node.COMMENT_NODE)).toBe(false);

  host.remove();
  other.remove();
});

test('content that closes the modal while it portals leaves no lock, inert state, or late open event', () => {
  customElements.define('close-on-connect', class extends HTMLElement {
    connectedCallback (): void {
      if (this.parentElement?.parentNode === document.body) this.closest('droplet-dialog')?.removeAttribute('open');
    }
  });

  const { host, el } = modal('<droplet-dialog label="X"><close-on-connect></close-on-connect></droplet-dialog>');
  const events: string[] = [];
  el.addEventListener('open', () => { events.push('open'); });
  el.addEventListener('close', () => { events.push('close'); });

  el.open = true;

  expect(el.modalActive).toBe(false);
  expect(el.parentNode).toBe(host);
  expect(host.inert).toBe(false);
  expect(document.body.style.getPropertyValue('overflow-y')).toBe('');
  expect(events).not.toContain('open');

  host.remove();
});
