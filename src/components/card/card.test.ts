import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { mount, settle } from '../../testing/index.js';

import { DropletBody } from '../../core/index.js';
import { parseColor } from '../../utilities/color.js';

import type { DropletCard } from './index.js';
import '../../testing/define-all.js';

test('upgrades and renders its slotted content in a surface', async () => {
  const host = mount('<droplet-card><h3>Title</h3></droplet-card>');
  const el = host.querySelector('droplet-card') as DropletCard;

  await settle(3);
  expect(el.shadowRoot!.querySelector('.card')).toBeTruthy();
  expect(el.querySelector('h3')?.textContent).toBe('Title');

  const surface = el.fill();
  const themeBorder = el.surfaceBorder().color;
  const sum = (color: string): number => parseColor(color)!.slice(0, 3).reduce((a, b) => a + b, 0);

  el.setAttribute('color', '#7C3AED');
  expect(el.fill()).toBe('#7C3AED');
  expect(getComputedStyle(el).color).toBe('rgb(255, 255, 255)');
  expect(el.surfaceBorder().color).not.toBe(themeBorder);
  expect(el.surfaceBorder().color).not.toBe(getComputedStyle(el).color);
  expect(sum(el.surfaceBorder().color)).toBeLessThan(sum('rgb(124, 58, 237)') - 0.1);

  el.removeAttribute('color');
  expect(el.fill()).toBe(surface);
  expect(el.surfaceBorder().color).toBe(themeBorder);

  host.remove();
});

test('squish cards become keyboard-activatable buttons, pressable down to the bottom of a tall host, fixed or min-height', async () => {
  const host = mount('<droplet-card squish style="height:300px">Tap</droplet-card>');
  const el = host.querySelector('droplet-card') as DropletCard;

  await settle(3);
  const card = el.shadowRoot!.querySelector('.card') as HTMLElement;
  expect(card.getAttribute('role')).toBe('button');
  expect(card.getAttribute('tabindex')).toBe('0');

  let clicked = 0;
  el.addEventListener('click', () => { clicked += 1; });
  card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  card.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  expect(clicked).toBe(1);

  let pressed = 0;
  card.addEventListener('pointerdown', () => { pressed += 1; });
  await userEvent.click(el, { position: { x: 20, y: el.getBoundingClientRect().height - 10 } });
  expect(pressed).toBe(1);
  expect(clicked).toBe(2);

  el.style.cssText = 'min-height:300px';
  await userEvent.click(el, { position: { x: 20, y: el.getBoundingClientRect().height - 10 } });
  expect([el.getBoundingClientRect().height, pressed, clicked]).toEqual([300, 2, 3]);

  el.style.cssText = 'width:min-content';
  expect(el.getBoundingClientRect().width).toBeGreaterThan(20);

  host.remove();
});

async function squishCard (html = '<droplet-card squish>Tap</droplet-card>'): Promise<{ host: HTMLDivElement; card: HTMLElement; clicks: () => number }> {
  const host = mount(html);
  const el = host.querySelector('droplet-card') as DropletCard;
  let clicked = 0;

  await settle(3);
  el.addEventListener('click', () => { clicked += 1; });

  return { host, card: el.shadowRoot!.querySelector('.card') as HTMLElement, clicks: () => clicked };
}

const key = (target: EventTarget, type: string, init: KeyboardEventInit): boolean =>
  target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, composed: true, cancelable: true, ...init }));

test('Enter activates on keydown, once per press', async () => {
  const { host, card, clicks } = await squishCard();

  key(card, 'keydown', { key: 'Enter' });
  expect(clicks()).toBe(1);

  key(card, 'keydown', { key: 'Enter', repeat: true });
  key(card, 'keyup', { key: 'Enter' });
  expect(clicks()).toBe(1);

  host.remove();
});

test('Space activates only on its own keyup and never scrolls', async () => {
  const { host, card, clicks } = await squishCard();

  expect(key(card, 'keydown', { key: ' ' })).toBe(false);
  expect(key(card, 'keydown', { key: ' ', repeat: true })).toBe(false);
  expect(clicks()).toBe(0);

  key(card, 'keyup', { key: 'a' });
  key(card, 'keyup', { key: 'Enter' });
  expect(clicks()).toBe(0);

  key(card, 'keyup', { key: ' ' });
  expect(clicks()).toBe(1);

  key(card, 'keyup', { key: ' ' });
  expect(clicks()).toBe(1);

  host.remove();
});

test('focus loss cancels a pending Space press', async () => {
  const { host, card, clicks } = await squishCard();

  key(card, 'keydown', { key: ' ' });
  card.dispatchEvent(new FocusEvent('blur'));
  key(card, 'keyup', { key: ' ' });
  expect(clicks()).toBe(0);

  host.remove();
});

test('keys from focusable slotted content do not activate the card', async () => {
  const { host, clicks } = await squishCard('<droplet-card squish><button type="button">Inner</button></droplet-card>');
  const inner = host.querySelector('button')!;

  key(inner, 'keydown', { key: 'Enter' });
  key(inner, 'keydown', { key: ' ' });
  key(inner, 'keyup', { key: ' ' });
  expect(clicks()).toBe(0);

  host.remove();
});

test('a squish press keeps its pointer and suppresses a captured outside click', async () => {
  const { host, card } = await squishCard();
  const el = host.firstElementChild as DropletCard;
  const rect = card.getBoundingClientRect();
  const touch = { pointerId: 17, pointerType: 'touch', bubbles: true, composed: true, clientX: rect.left + 2, clientY: rect.top + 2 };
  card.dispatchEvent(new PointerEvent('pointerdown', touch));
  card.dispatchEvent(new PointerEvent('pointerup', { ...touch, pointerId: 18 }));
  expect(el.body!.state.pointerActive).toBe(true);

  const click = vi.fn();
  el.addEventListener('click', click);
  card.dispatchEvent(new PointerEvent('pointerup', { ...touch, clientX: rect.right + 2 }));
  card.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
  expect(click).not.toHaveBeenCalled();

  card.dispatchEvent(new PointerEvent('pointerdown', touch));
  card.dispatchEvent(new PointerEvent('lostpointercapture', touch));
  expect(el.body!.state.pointerActive).toBe(false);
  host.remove();
});

test('a pointer release lets the dent go even while Space is held', async () => {
  const { host, card } = await squishCard();
  const el = host.firstElementChild as DropletCard;
  const pointer = { pointerId: 21, bubbles: true, composed: true, clientX: 0, clientY: 0 };

  key(card, 'keydown', { key: ' ' });
  card.dispatchEvent(new PointerEvent('pointerdown', pointer));
  expect(el.body!.state.pointerActive).toBe(true);
  card.dispatchEvent(new PointerEvent('pointerup', pointer));
  expect(el.body!.state.pointerActive).toBe(false);

  host.remove();
});

test('a second wirePress replaces the first wiring and its callbacks', async () => {
  const { host, card, clicks } = await squishCard();
  const el = host.firstElementChild as DropletCard;
  const release = vi.fn();
  const activate = vi.fn();

  el.wirePress(card, { mode: 'button', release });
  el.wirePress(card, { mode: 'button', activate });
  key(card, 'keydown', { key: 'Enter' });
  key(card, 'keyup', { key: 'Enter' });
  expect(activate).toHaveBeenCalledTimes(1);
  expect(clicks()).toBe(0);
  expect(release).not.toHaveBeenCalled();

  host.remove();
});

test('a pointer click reaches a slotted button', async () => {
  const { host } = await squishCard('<droplet-card squish><button type="button">Inner</button></droplet-card>');
  const inner = host.querySelector('button')!;
  let innerClicks = 0;

  inner.addEventListener('click', () => { innerClicks += 1; });
  await userEvent.click(inner);
  expect(innerClicks).toBe(1);

  host.remove();
});

test('a huge card at maximum knobs grows its canvas so no painted pixel reaches an edge, then its timer shrinks it to PAD', async () => {
  const host = mount('<droplet-card squish softness="1" intensity="1" bounce="1" viscosity="0" style="display:block;width:1170px;height:460px">Big</droplet-card>');
  const el = host.querySelector('droplet-card') as DropletCard;

  await settle(3);

  const pad = (el.constructor as typeof DropletCard).PAD;
  const rest = [el.canvas.width, el.canvas.height];
  const body = el.body!;

  const edgeInk = (): number => {
    const { width, height } = el.canvas;
    const strips = [[0, 0, width, 1], [0, height - 1, width, 1], [0, 0, 1, height], [width - 1, 0, 1, height]] as const;

    return Math.max(...strips.map(([x, y, w, h]) => Math.max(...el.ctx.getImageData(x, y, w, h).data.filter((_, i) => i % 4 === 3))));
  };

  const twin = new DropletBody({ width: body.width, height: body.height, radius: body.radius, config: { ...body.config } });
  twin.membrane.forEach((p, i) => Object.assign(p, body.membrane[i]));
  Object.assign(twin.state, body.state);
  twin.baseArea = body.baseArea;

  let ink = 0;
  let widest = 0;

  for (let frame = 0; frame < 150; frame++) {
    for (const target of [body, twin]) {
      if (frame < 90 && frame % 4 === 0) target.pressAtLocal(490, 138, 1.12);
      if (frame < 90 && frame % 4 === 2) target.release();
      if (frame === 100) target.pressAtLocal(540, 180, 1.12);
    }

    el.runFrame(1 / 60);
    twin.update(1 / 60);
    ink = Math.max(ink, edgeInk());
    widest = Math.max(widest, el.pad);
  }

  expect(body.membrane).toEqual(twin.membrane);
  expect(body.state).toEqual(twin.state);
  expect(ink).toBe(0);
  expect(widest).toBeGreaterThan(pad + 64);
  expect(el.canvas.width).toBe(Math.round((1170 + el.pad * 2) * el.dpr));

  body.release();
  for (let i = 0; i < 3000 && !body.isResting(); i++) body.update(1 / 60);
  expect(body.isResting()).toBe(true);

  el.requestFrame();
  await vi.waitFor(() => expect(el.pad).toBe(pad), { timeout: 10000, interval: 100 });
  expect([el.canvas.width, el.canvas.height]).toEqual(rest);

  host.remove();
});
