import { expect, test, vi } from 'vitest';

import { defineCompat } from '../../compat/index.js';
import { GlassHost } from '../../element/glass.js';
import { mount, settle } from '../../testing/index.js';

import type { DropletSegmented } from './index.js';
import '../../testing/define-all.js';

test('renders one button per segment as a radiogroup', async () => {
  const host = mount(`
    <droplet-segmented value="week">
      <droplet-segment value="day">Day</droplet-segment>
      <droplet-segment value="week">Week</droplet-segment>
      <droplet-segment value="month">Month</droplet-segment>
    </droplet-segmented>`);
  const el = host.querySelector('droplet-segmented') as DropletSegmented;
  await settle(8);

  const wrap = el.shadowRoot!.querySelector('.wrap')!;
  expect(wrap.getAttribute('role')).toBe('radiogroup');
  expect(wrap.querySelectorAll('.segment').length).toBe(3);
  expect(el.value).toBe('week');

  host.remove();
});

test('clicking a segment selects it and fires change', async () => {
  const host = mount(`
    <droplet-segmented value="day">
      <droplet-segment value="day">Day</droplet-segment>
      <droplet-segment value="week">Week</droplet-segment>
    </droplet-segmented>`);
  const el = host.querySelector('droplet-segmented') as DropletSegmented;
  await settle(8);

  let changed = '';
  el.addEventListener('change', (event) => { changed = (event as CustomEvent).detail.value; });

  const week = el.shadowRoot!.querySelectorAll('.segment')[1] as HTMLButtonElement;
  const touch = { pointerId: 17, pointerType: 'touch', bubbles: true, composed: true };
  const x = Math.round((el.cssW / 2 + el.segX(1)) * el.dpr);
  const y = Math.round(el.cssH / 2 * el.dpr);
  const pixel = (): Uint8ClampedArray => el.ctx.getImageData(x, y, 1, 1).data;
  el.frame(0);
  const clean = pixel();

  week.dispatchEvent(new PointerEvent('pointerdown', touch));
  el.frame(0);
  expect(pixel()).not.toEqual(clean);
  expect(el.pressedButton).toBe(week);
  expect(el.pressAlpha).toBe(0.06);
  expect(el.value).toBe('day');
  window.dispatchEvent(new PointerEvent('pointercancel', touch));
  el.frame(0.09);
  expect(el.pressAlpha).toBe(0);
  expect(pixel()).toEqual(clean);

  week.click();

  expect(el.value).toBe('week');
  expect(changed).toBe('week');
  expect(week.getAttribute('aria-checked')).toBe('true');

  week.focus();
  el.querySelectorAll('droplet-segment')[1]!.textContent = 'Weekly';
  await settle(2);

  const rebuilt = el.shadowRoot!.querySelectorAll('.segment')[1] as HTMLButtonElement;
  expect(rebuilt).not.toBe(week);
  expect(el.shadowRoot!.activeElement).toBe(rebuilt);

  host.remove();
});

test('submits the selected value in a form', async () => {
  const host = mount(`
    <form>
      <droplet-segmented name="range" value="week">
        <droplet-segment value="day">Day</droplet-segment>
        <droplet-segment value="week">Week</droplet-segment>
      </droplet-segmented>
    </form>`);
  await settle(8);

  const data = new FormData(host.querySelector('form') as HTMLFormElement);
  expect(data.get('range')).toBe('week');

  host.remove();
});

test('an authored tabindex="-1" stays on the host and leaves no segment in the Tab order', async () => {
  const host = mount('<droplet-segmented tabindex="-1"><droplet-segment value="a">A</droplet-segment><droplet-segment value="b">B</droplet-segment></droplet-segmented>');
  const el = host.firstElementChild as DropletSegmented;

  await settle(3);
  expect(el.getAttribute('tabindex')).toBe('-1');
  expect([...el.shadowRoot!.querySelectorAll<HTMLElement>('.segment')].map((button) => button.tabIndex)).toEqual([-1, -1]);

  host.remove();
});

test('a jelly-* tag gets no held cue, even under a feel scope', async () => {
  defineCompat({ strict: false });
  const host = mount('<jelly-segmented><jelly-segment value="one">One</jelly-segment></jelly-segmented><div data-droplet-feel="gel"><jelly-segmented><jelly-segment value="one">One</jelly-segment></jelly-segmented></div>');
  const [plain, scoped] = [...host.querySelectorAll('jelly-segmented')] as [DropletSegmented, DropletSegmented];
  await settle(3);

  for (const el of [plain, scoped]) {
    const target = el.shadowRoot!.querySelector('.segment')!;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  }

  expect(plain.pressAlpha).toBe(0);
  expect(scoped.pressAlpha).toBe(0);
  host.remove();
});

test('on glass, the pill paints opaque under its on-accent label', async () => {
  const opaque = new Map<unknown, boolean>();
  const paint  = vi.spyOn(GlassHost.prototype, 'paint').mockImplementation((input) => {
    opaque.set(input.body, input.opaque);
    return false;
  });
  const host = mount('<droplet-segmented material="glass" value="a"><droplet-segment value="a">A</droplet-segment><droplet-segment value="b">B</droplet-segment></droplet-segmented>');
  const el = host.firstElementChild as DropletSegmented;

  await settle(16);

  expect(opaque.get(el.pill)).toBe(true);

  paint.mockRestore();
  host.remove();
});
