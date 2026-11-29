import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';

import { mount } from '../../testing/index.js';

import type { DropletTooltip } from './index.js';
import '../../testing/define-all.js';

test('mirrors text into the bubble and describes the trigger', () => {
  const detached = document.createElement('droplet-tooltip');
  detached.show();

  const host = mount('<droplet-tooltip text="Copy link"><button>Copy</button></droplet-tooltip>');
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;

  const content = el.shadowRoot!.querySelector('slot[name="content"]') as HTMLElement;
  expect(content.textContent).toBe('Copy link');
  expect((host.querySelector('button') as HTMLElement).ariaDescription).toBe('Copy link');

  host.remove();
});

test('stays open while the pointer is on the bubble, closes after it leaves, and Escape closes it while hovered', async () => {
  const host = mount('<droplet-tooltip text="Info"><button>Trigger</button></droplet-tooltip>');
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;
  const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

  const trigger = host.querySelector('button')!;

  await userEvent.hover(trigger);
  expect(bubble.hasAttribute('data-show')).toBe(true);

  // Not a timed gap crossing: under parallel load it races the 200 ms close delay
  await userEvent.hover(bubble, { force: true });
  await wait(300);
  expect(bubble.hasAttribute('data-show')).toBe(true);

  el.dispatchEvent(new PointerEvent('pointerleave'));
  el.dispatchEvent(new PointerEvent('pointerenter'));
  await wait(300);
  expect(bubble.hasAttribute('data-show')).toBe(true);

  await userEvent.unhover(bubble);
  await wait(300);
  expect(bubble.hasAttribute('data-show')).toBe(false);

  await userEvent.hover(trigger);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(bubble.hasAttribute('data-show')).toBe(false);

  await userEvent.unhover(trigger);
  host.remove();
});

test('hovering the next trigger in a row closes the previous bubble at once, unless keyboard focus holds it', async () => {
  const host = mount('<button id="before">0</button><droplet-tooltip text="A"><button>A</button></droplet-tooltip><droplet-tooltip text="B"><button>B</button></droplet-tooltip><droplet-tooltip text="C"><input aria-label="C"></droplet-tooltip>');
  const tips = [...host.querySelectorAll('droplet-tooltip')] as DropletTooltip[];
  const shown = (): boolean[] => tips.map((tip) => tip.shadowRoot!.querySelector('.bubble')!.hasAttribute('data-show'));
  const [before, a, b] = [...host.querySelectorAll('button')];
  const c = host.querySelector('input')!;

  await userEvent.hover(a!);
  await userEvent.hover(b!);
  expect(shown()).toEqual([false, true, false]);

  await userEvent.hover(a!);
  before!.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(a);

  await userEvent.hover(b!);
  expect(shown()).toEqual([true, true, false]);

  await userEvent.keyboard('{Escape}');
  expect(shown()).toEqual([false, false, false]);

  await userEvent.click(c);
  expect(document.activeElement).toBe(c);
  await userEvent.keyboard('{ArrowLeft}');
  await userEvent.hover(b!);
  expect(shown()).toEqual([false, true, false]);

  await userEvent.unhover(b!);
  host.remove();
});

test('follows a scrolling container by translate, leaving left and top alone, and inside a transformed block at the origin', async () => {
  const content = '<div style="height: 100px"></div><droplet-tooltip text="Info"><button>Trigger</button></droplet-tooltip><div style="height: 600px"></div>';
  const markups = [
    `<div style="height: 200px; overflow: auto">${content}</div>`,
    `<div style="position: fixed; inset: 0 auto auto 0; width: 300px; height: 200px; overflow: auto"><div style="transform: translateZ(0)">${content}</div></div>`,
  ];

  for (const [i, markup] of markups.entries()) {
    const host = mount(markup);
    const scroller = host.firstElementChild as HTMLElement;
    const el = host.querySelector('droplet-tooltip') as DropletTooltip;
    const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

    el.show();
    const { left, top } = bubble.style;
    const gap = (): number => el.getBoundingClientRect().top - bubble.getBoundingClientRect().bottom;
    const before = gap();

    scroller.scrollTop = 30;
    await new Promise(resolve => scroller.addEventListener('scroll', resolve, { once: true }));

    expect(Math.abs(gap() - before), markup).toBeLessThan(2);

    if (i === 0) {
      expect([bubble.style.left, bubble.style.top]).toEqual([left, top]);
    }

    el.hide();
    expect(bubble.style.translate).toBe('');

    host.remove();
  }
});

test('repositions an open tooltip when its text changes', () => {
  const host = mount('<droplet-tooltip text="Info"><button>Trigger</button></droplet-tooltip>');
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

  el.show();
  bubble.style.left = '999px';
  el.setAttribute('text', 'A much longer tooltip label');

  expect(bubble.style.left).not.toBe('999px');

  host.remove();
});

test('places at fractional sizes from the rects, before and during the entrance scale', () => {
  const host = mount('<div dir="rtl" style="position: fixed; left: 120.625px; top: 100px"><droplet-tooltip text="Info" placement="end"><button style="width: 30.5px">T</button></droplet-tooltip></div>');
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

  bubble.style.width = '40.25px';

  const expected = `${Math.round(el.getBoundingClientRect().left - bubble.getBoundingClientRect().width - 8)}px`;

  el.show();

  expect(bubble.style.left).toBe(expected);

  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    expect(bubble.getBoundingClientRect().width).toBeLessThan(bubble.offsetWidth - 1);
  }

  bubble.style.left = '999px';
  el.reposition();
  expect(bubble.style.left).toBe(expected);

  el.hide();
  host.remove();
});

test('an authored scale with no entrance running flips on the rendered size and remeasures after a scale animation', async () => {
  const host = mount('<div style="position: fixed; left: 200px; top: 300px"><droplet-tooltip text="Info"><button>T</button></droplet-tooltip></div>');
  const box = host.firstElementChild as HTMLElement;
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

  const above = (): boolean => bubble.getBoundingClientRect().bottom <= el.getBoundingClientRect().top;
  const below = (): boolean => bubble.getBoundingClientRect().top >= el.getBoundingClientRect().bottom;

  try {
    el.show();
    bubble.getAnimations().forEach((animation) => animation.cancel());
    box.style.top = `${bubble.offsetHeight * 1.5 + 16}px`;
    el.reposition();
    expect(above()).toBe(true);

    bubble.style.scale = '2';
    el.reposition();
    expect(below()).toBe(true);
    bubble.style.scale = '';

    const scale = bubble.animate([{ scale: '1' }, { scale: '2' }], { duration: 1000, fill: 'forwards' });
    scale.pause();
    scale.currentTime = 0;
    el.reposition();
    expect(above()).toBe(true);

    scale.finish();
    await scale.finished;
    expect(below()).toBe(true);

    scale.play();
    scale.currentTime = 900;
    el.reposition();
    expect(below()).toBe(true);
    const canceled = scale.finished.catch(() => {});
    scale.cancel();
    await canceled;
    expect(above()).toBe(true);
  } finally {
    host.remove();
  }
});

test('an authored scale mid-entrance flips on the rendered size', () => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const host = mount('<div style="position: fixed; left: 200px; top: 300px"><droplet-tooltip text="Info"><button>T</button></droplet-tooltip></div>');
  const box = host.firstElementChild as HTMLElement;
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

  el.show();

  box.style.top = `${bubble.offsetHeight * 1.5 + 16}px`;
  bubble.style.scale = '2';
  el.reposition();

  expect(bubble.getAnimations().some((animation) => animation.playState === 'running')).toBe(true);
  expect(bubble.getBoundingClientRect().top).toBeGreaterThanOrEqual(el.getBoundingClientRect().bottom);

  el.hide();
  host.remove();
});

test('Escape dismisses the visible tooltip in its own document, and placement follows that viewport', () => {
  const host = mount('<droplet-tooltip text="Info" placement="right" style="position:fixed;left:110px;top:35px"><button>Trigger</button></droplet-tooltip>');
  const el = host.querySelector('droplet-tooltip')!;
  const bubble = el.shadowRoot!.querySelector<HTMLElement>('.bubble')!;
  const frame = document.createElement('iframe');
  frame.style.width = '175px';
  const escape = (doc: Document): boolean => doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  try {
    el.show();
    expect(bubble.hasAttribute('data-show')).toBe(true);
    document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.body.append(host);
    expect(bubble.hasAttribute('data-show')).toBe(false);

    el.show();
    expect(parseFloat(bubble.style.left)).toBeLessThan(el.getBoundingClientRect().left);
    bubble.style.left = '999px';
    doc.defaultView!.dispatchEvent(new Event('resize'));
    expect(bubble.style.left).not.toBe('999px');

    escape(document);
    expect(bubble.hasAttribute('data-show')).toBe(true);
    escape(doc);
    expect(bubble.hasAttribute('data-show')).toBe(false);
  } finally {
    host.remove();
    frame.remove();
  }
});
