import { expect, test, vi } from 'vitest';

import { mount, settle } from '../../testing/index.js';

import { placeAnchored, trackAnchor } from '../../anchor/index.js';

import type { DropletPopover } from './index.js';
import '../../testing/define-all.js';

function makePopover (): { host: HTMLDivElement; el: DropletPopover } {
  const host = mount(`
    <droplet-popover label="Options">
      <button slot="trigger">Open</button>
      <div slot="content"><button>Item</button></div>
    </droplet-popover>`);
  return { host, el: host.querySelector('droplet-popover') as DropletPopover };
}

test('marks the trigger with aria-haspopup and reflects expanded state', () => {
  const { host, el } = makePopover();
  const trigger = host.querySelector('[slot="trigger"]') as HTMLElement;

  expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');

  el.open();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');

  host.remove();
});

test('opens on trigger click and closes on Escape, in the document it lives in', () => {
  const { host, el } = makePopover();
  const trigger = host.querySelector('[slot="trigger"]') as HTMLButtonElement;
  const panel = el.shadowRoot!.querySelector('.panel') as HTMLElement;
  const frame = document.createElement('iframe');
  const escape = (doc: Document): boolean => doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  try {
    trigger.click();
    expect(el.isOpen).toBe(true);
    expect(panel.hasAttribute('data-open')).toBe(true);

    escape(document);
    expect(el.isOpen).toBe(false);

    document.body.append(frame);
    frame.contentDocument!.body.append(host);
    expect(panel.hasAttribute('data-open')).toBe(false);

    trigger.click();
    escape(document);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(el.isOpen).toBe(true);

    escape(frame.contentDocument!);
    expect(el.isOpen).toBe(false);

    trigger.click();
    frame.contentDocument!.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(el.isOpen).toBe(false);
  } finally {
    host.remove();
    frame.remove();
  }
});

test('one Escape closes only the newest of two nested overlays', () => {
  for (const nested of [
    '<droplet-popover id="inner"><button slot="trigger">Inner</button><div slot="content"><button>B</button></div></droplet-popover>',
    '<droplet-menu id="inner"><button slot="trigger">Inner</button><droplet-menu-item>B</droplet-menu-item></droplet-menu>',
  ]) {
    const host  = mount(`
      <droplet-popover id="outer"><button slot="trigger">Outer</button><div slot="content">${nested}</div></droplet-popover>`);
    const outer = host.querySelector('#outer') as DropletPopover;
    const inner = host.querySelector('#inner') as HTMLElement & { open (): void; isOpen: boolean };

    outer.open();
    inner.open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

    expect(inner.isOpen, nested).toBe(false);
    expect(outer.isOpen, nested).toBe(true);

    host.remove();
  }
});

test('the document listeners go when the last open overlay closes', () => {
  const host   = mount(`
    <droplet-popover><button slot="trigger">A</button><div slot="content">x</div></droplet-popover>
    <droplet-menu><button slot="trigger">B</button><droplet-menu-item>B</droplet-menu-item></droplet-menu>`);
  const popover = host.querySelector('droplet-popover') as DropletPopover;
  const menu    = host.querySelector('droplet-menu') as HTMLElement & { open (): void; close (): void };
  const removed = vi.spyOn(document, 'removeEventListener');
  const dropped = (): string[] => removed.mock.calls.map(([type]) => type).filter((type) => type === 'pointerdown' || type === 'keydown');

  try {
    popover.open();
    menu.open();
    popover.close();
    expect(dropped()).toEqual([]);

    menu.close();
    expect(dropped().sort()).toEqual(['keydown', 'pointerdown']);
  } finally {
    removed.mockRestore();
    host.remove();
  }
});

test('emits open and close events', () => {
  const { host, el } = makePopover();

  let opened = 0;
  let closed = 0;
  el.addEventListener('open', () => { opened++; });
  el.addEventListener('close', () => { closed++; });

  el.open();
  el.close();

  expect(opened).toBe(1);
  expect(closed).toBe(1);

  host.remove();
});

// The state belongs on the roled control assistive tech reads, not the host
async function expectTriggerState (triggerMarkup: string): Promise<void> {
  const host = mount(`
    <droplet-popover label="Settings">
      ${triggerMarkup}
      <div slot="content"><button>Item</button></div>
    </droplet-popover>`);
  const el      = host.querySelector('droplet-popover') as DropletPopover;
  const trigger = host.querySelector('[slot="trigger"]') as HTMLElement;

  await settle(2);

  const roled = trigger.shadowRoot?.querySelector('button') ?? trigger;

  expect(roled).toBeInstanceOf(HTMLButtonElement);
  expect(roled.getAttribute('aria-haspopup')).toBe('dialog');
  expect(roled.getAttribute('aria-expanded')).toBe('false');

  roled.click();
  expect(el.isOpen).toBe(true);
  expect(roled.getAttribute('aria-expanded')).toBe('true');

  el.close();
  expect(roled.getAttribute('aria-expanded')).toBe('false');

  host.remove();
}

test('removing an open popover leaves its trigger collapsed', () => {
  const { host, el } = makePopover();
  const trigger = host.querySelector('[slot="trigger"]') as HTMLElement;

  el.open();
  host.remove();

  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});

test('reflects trigger state onto a native <button> trigger', async () => {
  await expectTriggerState('<button slot="trigger">Open</button>');
});

test('reflects trigger state onto the inner button of a droplet-button trigger', async () => {
  await expectTriggerState('<droplet-button slot="trigger">Open</droplet-button>');
});

test('reflects trigger state onto the inner button of a droplet-icon-button trigger', async () => {
  await expectTriggerState('<droplet-icon-button slot="trigger" label="Settings">⚙</droplet-icon-button>');
});

test('lands on its anchor inside a scaled containing block, and as a float scaled on its own', () => {
  const cases = [
    '<div style="position: fixed; top: 40px; left: 60px; transform: scale(0.5); transform-origin: 0 0"><button style="margin: 100px 0 0 200px">A</button><div style="position: fixed; width: 80px; height: 30px"></div></div>',
    '<div><button style="margin: 100px 0 0 200px">A</button><div style="position: fixed; width: 80px; height: 30px; transform: scale(0.5)"></div></div>',
  ];

  for (const markup of cases) {
    const host   = mount(markup);
    const anchor = host.querySelector('button')!;
    const float  = host.firstElementChild!.lastElementChild as HTMLElement;

    placeAnchored(anchor, float, 'bottom', 8);

    const a = anchor.getBoundingClientRect();
    const f = float.getBoundingClientRect();

    expect(Math.abs(f.top - (a.bottom + 8)), markup).toBeLessThan(2);
    expect(Math.abs(f.left + f.width / 2 - (a.left + a.width / 2)), markup).toBeLessThan(2);

    host.remove();
  }
});

test('follows an anchor scrolled inside a shadow root, or slotted into one, and stops after cleanup', async () => {
  const box = '<div style="height: 120px; overflow: auto"><div style="height: 40px"></div>%</div>';

  for (const slotted of [false, true]) {
    const host   = mount('<div><button>A</button></div><div style="position: fixed; width: 80px; height: 30px"></div>');
    const outer  = host.firstElementChild!;
    const shadow = outer.attachShadow({ mode: 'open' });

    shadow.innerHTML = box.replace('%', slotted ? '<slot></slot><div style="height: 400px"></div>' : '<button>A</button><div style="height: 400px"></div>');

    const scroller = shadow.firstElementChild as HTMLElement;
    const anchor   = (slotted ? outer : shadow).querySelector('button')!;
    const float    = host.lastElementChild as HTMLElement;
    const stop     = trackAnchor(anchor, float, 'bottom', 8);
    const moved    = (): number => float.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom;
    const scrolled = (): Promise<unknown> => new Promise(resolve => scroller.addEventListener('scroll', resolve, { once: true }));

    placeAnchored(anchor, float, 'bottom', 8);
    scroller.scrollTop = 20;
    await scrolled();
    expect(Math.abs(moved() - 8), `slotted: ${slotted}`).toBeLessThan(2);

    stop();
    scroller.scrollTop = 0;
    await scrolled();
    expect(Math.abs(moved() - 8), `slotted: ${slotted}`).toBeGreaterThan(10);

    host.remove();
  }
});

test('reopening during the exit keeps the panel shown, and focus skips a disabled control', async () => {
  const host = mount(`
    <droplet-popover>
      <button slot="trigger">Open</button>
      <div slot="content"><button disabled>Off</button><button>On</button></div>
    </droplet-popover>`);
  const el    = host.querySelector('droplet-popover') as DropletPopover;
  const panel = el.shadowRoot!.querySelector('.panel') as HTMLElement;

  el.open();
  expect(document.activeElement?.textContent).toBe('On');

  el.close();
  expect(panel.getAnimations().length).toBeGreaterThan(0);
  el.open();
  await new Promise((resolve) => setTimeout(resolve, 250));

  expect(panel.hasAttribute('data-open')).toBe(true);

  host.remove();
});
