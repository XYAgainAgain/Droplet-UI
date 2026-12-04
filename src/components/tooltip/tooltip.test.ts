import { expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { defineCompat } from '../../compat/index.js';
import { mount } from '../../testing/index.js';

import type { DropletTooltip } from './index.js';
import '../../testing/define-all.js';

// An engine without CSS anchor positioning places the bubble from script
function scripted (view: Window & typeof globalThis = window): void {
  const supports = view.CSS.supports.bind(view.CSS) as (property: string, value?: string) => boolean;
  const spy = vi.spyOn(view.CSS, 'supports').mockImplementation(((property: string, value?: string) =>
    property === 'position-try-fallbacks' ? false : value === undefined ? supports(property) : supports(property, value)) as typeof CSS.supports);

  onTestFinished(() => spy.mockRestore());
}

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
  scripted();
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
  scripted();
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
  scripted();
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
  scripted();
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
  scripted();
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
  scripted();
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
    scripted(frame.contentWindow as Window & typeof globalThis);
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

test('with CSS anchor positioning, the bubble rides the top layer and follows a scroll with no script', async () => {
  defineCompat();

  const host = mount('<div style="height: 200px; overflow: auto"><div style="height: 100px"></div><droplet-tooltip text="Info"><button>Trigger</button></droplet-tooltip><div style="height: 600px"></div></div><jelly-tooltip text="Legacy"><button>J</button></jelly-tooltip>');
  const scroller = host.firstElementChild as HTMLElement;
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;
  const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const gap = (): number => el.getBoundingClientRect().top - bubble.getBoundingClientRect().bottom;

  expect(host.querySelector('jelly-tooltip')!.shadowRoot!.querySelector('.bubble')!.hasAttribute('popover')).toBe(false);

  el.show();
  bubble.getAnimations().forEach((animation) => animation.finish());
  expect(bubble.matches(':popover-open')).toBe(true);
  expect(Math.abs(gap() - 8)).toBeLessThan(1.5);

  scroller.scrollTop = 30;
  await frame();
  await frame();

  expect(Math.abs(gap() - 8)).toBeLessThan(1.5);
  expect([bubble.style.left, bubble.style.top, bubble.style.translate]).toEqual(['', '', '']);

  el.setAttribute('placement', 'bottom');
  el.reposition();
  expect(Math.abs(bubble.getBoundingClientRect().top - el.getBoundingClientRect().bottom - 8)).toBeLessThan(1.5);

  el.hide();
  expect(bubble.matches(':popover-open')).toBe(false);

  host.remove();
});

test('with CSS anchor positioning, a canceled opening commits nothing and an unknown placement is top', () => {
  const host = mount('<droplet-tooltip text="Info" placement="Top" style="position: fixed; left: 150px; top: 200px"><button>Trigger</button></droplet-tooltip>');
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

  bubble.addEventListener('beforetoggle', (event) => event.preventDefault(), { once: true });
  el.show();
  expect([bubble.hasAttribute('data-show'), bubble.matches(':popover-open')]).toEqual([false, false]);

  el.show();
  bubble.getAnimations().forEach((animation) => animation.finish());
  expect(bubble.matches(':popover-open')).toBe(true);
  expect(bubble.getBoundingClientRect().bottom).toBeLessThanOrEqual(el.getBoundingClientRect().top);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect([bubble.hasAttribute('data-show'), bubble.matches(':popover-open')]).toEqual([false, false]);

  document.implementation.createHTMLDocument().body.append(host);
  expect(() => el.show()).not.toThrow();

  el.hide();
});

test('with CSS anchor positioning, a bubble that fits on neither side keeps the 8 px viewport margin', () => {
  const host = mount(`<droplet-tooltip placement="left" style="position: fixed; left: ${innerWidth / 2 - 30}px; top: 200px" text="A long tooltip that is wide enough to fill most of a narrow viewport"><button style="width: 60px">T</button></droplet-tooltip>`);
  const el = host.querySelector('droplet-tooltip') as DropletTooltip;
  const bubble = el.shadowRoot!.querySelector('.bubble') as HTMLElement;

  bubble.style.width = `${innerWidth / 2}px`;
  el.show();
  bubble.getAnimations().forEach((animation) => animation.finish());

  const box = bubble.getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(7.5);
  expect(innerWidth - box.right).toBeGreaterThanOrEqual(7.5);

  el.hide();
  host.remove();
});
