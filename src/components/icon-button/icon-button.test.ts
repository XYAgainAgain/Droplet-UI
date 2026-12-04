import { expect, test, vi } from 'vitest';

import { GlassHost } from '../../element/glass.js';
import { mount, settle } from '../../testing/index.js';

import type { DropletIconButton } from './index.js';
import '../../testing/define-all.js';

test('upgrades with a labeled inner button', async () => {
  const host = mount('<droplet-icon-button label="Search">🔍</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;

  await settle(3);
  const button = el.shadowRoot!.querySelector('button') as HTMLButtonElement;
  expect(button).toBeInstanceOf(HTMLButtonElement);
  expect(button.getAttribute('aria-label')).toBe('Search');

  host.remove();
});

test('disabled reflects onto the inner button', async () => {
  const host = mount('<droplet-icon-button label="Close" disabled>✕</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;

  await settle(3);
  expect((el.shadowRoot!.querySelector('button') as HTMLButtonElement).disabled).toBe(true);

  host.remove();
});

test('does not activate when a pointer is released outside the button', async () => {
  const host = mount('<droplet-icon-button label="Close">✕</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;
  const onClick = vi.fn();

  el.addEventListener('click', onClick);
  await settle(3);

  const button = el.shadowRoot!.querySelector('button') as HTMLButtonElement;

  button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 0, clientY: 0 }));
  button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: -100, clientY: -100 }));
  button.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));

  expect(onClick).not.toHaveBeenCalled();

  host.remove();
});

const inner = (el: DropletIconButton): HTMLButtonElement => el.shadowRoot!.querySelector('button')!;

test('aria-label names the inner button when label is absent, and label wins', async () => {
  const host = mount('<droplet-icon-button aria-label="Next image">→</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;

  await settle(2);
  expect(inner(el).getAttribute('aria-label')).toBe('Next image');

  el.setAttribute('aria-label', 'Previous image');
  expect(inner(el).getAttribute('aria-label')).toBe('Previous image');

  el.setAttribute('label', 'Close');
  expect(inner(el).getAttribute('aria-label')).toBe('Close');

  el.removeAttribute('label');
  expect(inner(el).getAttribute('aria-label')).toBe('Previous image');

  host.remove();
});

test('forwards expanded, haspopup, pressed, and controls state onto the inner button', async () => {
  const host = mount(`
    <droplet-icon-button label="Settings" aria-expanded="false" aria-haspopup="dialog" aria-pressed="true" aria-controls="ib-tray">⚙</droplet-icon-button>
    <div id="ib-tray">Tray</div>`);
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;

  await settle(2);
  const button = inner(el);

  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.getAttribute('aria-haspopup')).toBe('dialog');
  expect(button.getAttribute('aria-pressed')).toBe('true');

  el.setAttribute('aria-expanded', 'true');
  expect(button.getAttribute('aria-expanded')).toBe('true');

  el.removeAttribute('aria-pressed');
  expect(button.hasAttribute('aria-pressed')).toBe(false);

  if ('ariaControlsElements' in button) {
    expect(button.ariaControlsElements).toEqual([host.querySelector('#ib-tray')]);
  }

  host.remove();
});

test('disabled and name reflect as IDL properties', async () => {
  const host = mount('<droplet-icon-button label="Zoom" name="zoom">+</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;

  await settle(2);

  expect(el.name).toBe('zoom');
  expect(el.disabled).toBe(false);

  el.disabled = true;
  expect(el.hasAttribute('disabled')).toBe(true);
  expect(el.matches(':disabled')).toBe(true);
  expect(inner(el).disabled).toBe(true);

  el.name = 'zoom-in';
  expect(el.getAttribute('name')).toBe('zoom-in');

  host.remove();
});

test('a disabled fieldset disables it without touching the host attribute', async () => {
  const host = mount('<fieldset><droplet-icon-button label="Next">→</droplet-icon-button></fieldset>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;
  const fieldset = host.querySelector('fieldset')!;

  await settle(2);

  fieldset.disabled = true;
  await settle(1);

  expect(el.matches(':disabled')).toBe(true);
  expect(el.hasAttribute('disabled')).toBe(false);
  expect(inner(el).disabled).toBe(true);
  expect(inner(el).tabIndex).toBe(-1);

  fieldset.disabled = false;
  await settle(1);

  expect(el.matches(':disabled')).toBe(false);
  expect(inner(el).disabled).toBe(false);
  expect(inner(el).tabIndex).toBe(0);

  host.remove();
});

test('host.click() activates the inner button once and does nothing while disabled', async () => {
  const host = mount('<fieldset><droplet-icon-button label="Next">→</droplet-icon-button></fieldset>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;
  const fieldset = host.querySelector('fieldset')!;
  const onClick = vi.fn();
  const onInner = vi.fn();

  await settle(2);
  el.addEventListener('click', onClick);
  inner(el).addEventListener('click', onInner);

  el.click();
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(onInner).toHaveBeenCalledTimes(1);

  el.disabled = true;
  el.click();
  el.disabled = false;
  fieldset.disabled = true;
  el.click();
  expect(onClick).toHaveBeenCalledTimes(1);

  host.remove();
});

test('host.click() before build still dispatches one click', () => {
  const el = document.createElement('droplet-icon-button') as DropletIconButton;
  const onClick = vi.fn();

  el.addEventListener('click', onClick);
  el.click();
  expect(onClick).toHaveBeenCalledTimes(1);
});

test('forwards aria-disabled and links a late IDREF target on focusin', async () => {
  const host = mount('<droplet-icon-button label="Menu" aria-disabled="true" aria-controls="ib-late">≡</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;

  await settle(2);
  const button = inner(el);

  expect(button.getAttribute('aria-disabled')).toBe('true');

  if ('ariaControlsElements' in button) {
    const late = document.createElement('div');
    late.id = 'ib-late';
    host.append(late);

    button.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    expect(button.ariaControlsElements).toEqual([late]);
  }

  host.remove();
});

test('reassigning name or disabled to its current value writes no attribute', async () => {
  const host = mount('<droplet-icon-button label="Zoom">+</droplet-icon-button>');
  const el = host.querySelector('droplet-icon-button') as DropletIconButton;
  const observer = new MutationObserver(() => {});

  await settle(2);
  el.name = 'zoom';
  el.disabled = true;

  observer.observe(el, { attributes: true });
  el.name = 'zoom';
  el.disabled = true;
  expect(observer.takeRecords()).toEqual([]);

  observer.disconnect();
  host.remove();
});

test('centers the icon on the button and the button on the canvas at every size, filled or empty', async () => {
  const svg = '<svg viewBox="0 0 24 24"><rect width="24" height="24"/></svg>';
  const host = mount(`
    <droplet-icon-button size="small" label="Small">${svg}</droplet-icon-button>
    <droplet-icon-button size="medium" label="Medium">${svg}</droplet-icon-button>
    <droplet-icon-button size="large" shape="circle">${svg}</droplet-icon-button>
    <droplet-icon-button style="--droplet-icon-button-size: 30px" shape="circle" aria-label="Swatch">${svg}</droplet-icon-button>
    <droplet-icon-button size="small" shape="circle" label="Empty"></droplet-icon-button>
    <droplet-icon-button style="--droplet-icon-button-size: 30px" shape="circle"></droplet-icon-button>`);

  await settle(3);

  const center = (el: Element): [number, number] => {
    const rect = el.getBoundingClientRect();

    return [rect.left + rect.width / 2, rect.top + rect.height / 2];
  };

  for (const el of host.querySelectorAll<DropletIconButton>('droplet-icon-button')) {
    const [cx, cy] = center(el.shadowRoot!.querySelector('canvas')!);
    const [bx, by] = center(inner(el));

    expect(Math.abs(bx - cx)).toBeLessThan(0.5);
    expect(Math.abs(by - cy)).toBeLessThan(0.5);

    const icon = el.querySelector('svg');

    if (icon) {
      const [ix, iy] = center(icon);

      expect(Math.abs(ix - bx)).toBeLessThan(0.5);
      expect(Math.abs(iy - by)).toBeLessThan(0.5);
    }
  }

  host.remove();
});

test('on glass, an accent, intent, or picked fill takes an accent tint as on a button, and a neutral fill takes plain glass', async () => {
  const accent = new Map<HTMLElement, boolean>();
  const paint  = vi.spyOn(GlassHost.prototype, 'paint').mockImplementation(function (this: GlassHost, input) {
    accent.set(this.host, input.accent);
    return false;
  });
  const host = mount(`
    <droplet-icon-button material="glass" label="A">+</droplet-icon-button>
    <droplet-icon-button material="glass" variant="platinum" label="B">+</droplet-icon-button>
    <droplet-icon-button material="glass" variant="platinum" intent="danger" label="C">+</droplet-icon-button>
    <droplet-icon-button material="glass" intent="neutral" label="D">+</droplet-icon-button>
    <droplet-icon-button material="glass" variant="graphite" color="#d0f" label="E">+</droplet-icon-button>
  `);

  await settle(20);

  expect([...host.children].map((el) => accent.get(el as HTMLElement))).toEqual([true, false, true, false, true]);

  paint.mockRestore();
  host.remove();
});
