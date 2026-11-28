import { expect, test, vi } from 'vitest';

import { mount } from '../../testing/index.js';

import type { DropletDialog } from './index.js';
import type { DropletDrawer } from '../drawer/index.js';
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

function closeEvent (el: HTMLElement): Promise<void> {
  return new Promise((resolve) => el.addEventListener('close', () => resolve(), { once: true }));
}

test('Escape closes only the top of two stacked dialogs, and the lower one takes back focus and interaction', async () => {
  await vi.waitFor(() => expect(document.body.style.overflow).toBe(''));

  const host  = mount('<droplet-dialog label="Lower"><button>Inner</button><droplet-dialog label="Upper"><p>Top</p></droplet-dialog></droplet-dialog>');
  const lower = host.querySelector('droplet-dialog[label="Lower"]') as DropletDialog;
  const upper = host.querySelector('droplet-dialog[label="Upper"]') as DropletDialog;
  const inner = host.querySelector('button') as HTMLButtonElement;

  lower.open = true;
  inner.focus();
  upper.open = true;

  expect(lower.inert).toBe(true);
  expect(upper.inert).toBe(false);

  const upperClosed = closeEvent(upper);
  escape();
  expect(upper.closing).toBe(true);
  expect(lower.closing).toBe(false);
  await upperClosed;

  expect(lower.open).toBe(true);
  expect(lower.inert).toBe(false);
  expect(host.inert).toBe(true);
  expect(document.activeElement).toBe(inner);
  expect(document.body.style.overflow).toBe('hidden');

  const lowerClosed = closeEvent(lower);
  escape();
  await lowerClosed;

  expect(document.querySelector('[inert]')).toBeNull();
  expect(document.body.style.overflow).toBe('');

  host.remove();
});

test('a drawer over a dialog closes alone on Escape, and outlives the dialog being removed beneath it', async () => {
  await vi.waitFor(() => expect(document.body.style.overflow).toBe(''));

  const host   = mount('<droplet-dialog label="Dialog"><p>x</p></droplet-dialog><droplet-drawer label="Nav"><nav>x</nav></droplet-drawer>');
  const dialog = host.querySelector('droplet-dialog') as DropletDialog;
  const drawer = host.querySelector('droplet-drawer') as DropletDrawer;

  dialog.open = true;
  drawer.open = true;
  expect(dialog.inert).toBe(true);

  const drawerClosed = closeEvent(drawer);
  escape();
  expect(dialog.closing).toBe(false);
  await drawerClosed;

  expect(dialog.open).toBe(true);
  expect(dialog.inert).toBe(false);

  drawer.open = true;
  dialog.remove();
  await Promise.resolve();

  expect(dialog.modalActive).toBe(false);
  expect(drawer.modalActive).toBe(true);
  expect(host.inert).toBe(true);
  expect(document.body.style.overflow).toBe('hidden');

  drawer.removeAttribute('open');

  expect(document.querySelector('[inert]')).toBeNull();
  expect(document.body.style.overflow).toBe('');
  expect([...host.childNodes].some((node) => node.nodeType === Node.COMMENT_NODE)).toBe(false);

  host.remove();
});

test('an open popover in an inert part of the modal leaves Escape to the modal', () => {
  const { host, el } = modal(`
    <droplet-dialog label="Outer">
      <section><droplet-popover><button slot="trigger">Open</button><div slot="content">x</div></droplet-popover></section>
      <button>Other</button>
    </droplet-dialog>`);
  const popover = el.querySelector('droplet-popover') as HTMLElement & { open (): void; isOpen: boolean };

  el.open = true;
  popover.open();
  el.querySelector('section')!.inert = true;
  (el.querySelector('droplet-dialog > button') as HTMLButtonElement).focus();
  escape();

  expect(el.closing).toBe(true);

  el.removeAttribute('open');
  host.remove();
});

test('modals closed and reopened out of order, or removed, still hand focus back to the page opener', async () => {
  const host   = mount('<button id="page">Page</button><droplet-dialog label="A"><button id="in-a">A</button></droplet-dialog><droplet-dialog label="B"><button id="in-b">B</button></droplet-dialog>');
  const a      = host.querySelector('droplet-dialog[label="A"]') as DropletDialog;
  const b      = host.querySelector('droplet-dialog[label="B"]') as DropletDialog;
  const button = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;

  button('page').focus();
  a.open = true;
  button('in-a').focus();
  b.open = true;
  a.removeAttribute('open');

  button('in-b').focus();
  a.open = true;
  b.removeAttribute('open');
  a.removeAttribute('open');

  expect(document.activeElement).toBe(button('page'));
  expect(document.querySelector('[inert]')).toBeNull();
  expect([a.openers.targets, b.openers.targets]).toEqual([[], []]);

  a.open = true;
  button('in-a').focus();
  b.open = true;
  a.removeAttribute('open');
  button('in-a').remove();
  b.remove();
  await Promise.resolve();

  expect(document.activeElement).toBe(button('page'));
  expect(b.openers.targets).toEqual([]);

  host.remove();
});

test('inert an author sets on a page element while a modal is open outlives the modal', async () => {
  const page  = mount('<p>Before</p>');
  const later = mount('<p>After</p>');
  const { host, el } = modal('<droplet-dialog label="X"><p>Body</p></droplet-dialog>');

  el.open = true;
  expect([page.inert, later.inert]).toEqual([true, true]);

  page.inert = true;
  await Promise.resolve();
  later.inert = true;
  el.removeAttribute('open');

  expect([page.inert, later.inert, host.inert]).toEqual([true, true, false]);

  el.open = true;
  el.removeAttribute('open');
  expect([page.inert, later.inert]).toEqual([true, true]);

  page.remove();
  later.remove();
  host.remove();
});

test('an open native modal dialog, slotted in the modal or beside it, keeps Escape from the stack', () => {
  const { host, el } = modal('<droplet-dialog label="X"><dialog id="inner"><button>In</button></dialog></droplet-dialog>');
  const beside = document.createElement('dialog');

  document.body.append(beside);
  el.open = true;

  for (const native of [el.querySelector('dialog')!, beside]) {
    native.showModal();
    escape();
    expect(el.closing).toBe(false);
    native.close();
  }

  escape();
  expect(el.closing).toBe(true);

  el.removeAttribute('open');
  beside.remove();
  host.remove();
});

test('a modal closed by focusin while it moves to a new parent keeps no openers', () => {
  const { host, el } = modal('<button id="opener">Open</button><droplet-dialog label="X"><p>Body</p></droplet-dialog>');
  const other = mount('');
  let closed = false;

  (host.querySelector('#opener') as HTMLButtonElement).focus();
  el.open = true;
  expect(el.openers.targets.length).toBeGreaterThan(0);

  el.addEventListener('focusin', () => {
    closed = true;
    el.removeAttribute('open');
  }, { once: true });

  other.append(el);

  expect(closed).toBe(true);
  expect(el.modalActive).toBe(false);
  expect(el.openers.targets).toEqual([]);

  host.remove();
  other.remove();
});
