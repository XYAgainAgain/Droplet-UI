import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { mount, settle } from '../../testing/index.js';

import type { DropletSnippet } from './index.js';
import '../../testing/define-all.js';

// The engines grant clipboard writes differently under automation, so the write itself is stubbed
const stubClipboard = () => vi.spyOn(navigator.clipboard, 'writeText');

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const status = (el: DropletSnippet): string => el.shadowRoot!.querySelector('.status')!.textContent ?? '';

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const snippetIn = async (html: string): Promise<{ host: HTMLElement; el: DropletSnippet }> => {
  const host = mount(html);
  const el = host.querySelector('droplet-snippet') as DropletSnippet;

  await settle(3);

  return { host, el };
};

test('a click copies the trimmed one-line text, fires copied with it, and a value override wins', async () => {
  const write = stubClipboard().mockResolvedValue(undefined);
  const { host, el } = await snippetIn('<droplet-snippet>\n  npm i   droplet-ui\n</droplet-snippet>');
  const copied: string[] = [];

  host.addEventListener('copied', (event) => copied.push((event as CustomEvent<{ text: string }>).detail.text));

  expect(el.button.getAttribute('aria-label')).toBe('Copy');
  await userEvent.click(el.button);
  await vi.waitFor(() => expect(copied).toEqual(['npm i droplet-ui']));
  expect(write).toHaveBeenCalledWith('npm i droplet-ui');
  expect(el.matches(':state(copied)')).toBe(true);
  await vi.waitFor(() => expect(status(el)).toBe('Copied'));

  el.value = '<script type="module" src="/droplet.js"></script>';
  expect(await el.copy()).toBe(true);
  expect(write).toHaveBeenLastCalledWith('<script type="module" src="/droplet.js"></script>');
  expect(status(el), 'a repeat copy empties the live region so it speaks again').toBe('');
  await vi.waitFor(() => expect(status(el)).toBe('Copied'));
  el.value = null;
  expect(el.value).toBe('npm i droplet-ui');

  host.remove();
});

test('a refused clipboard resolves false, shows and announces the failure, fires nothing, and the state clears', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  stubClipboard().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
  const { host, el } = await snippetIn('<droplet-snippet failed-label="Kopieren fehlgeschlagen">abc</droplet-snippet>');
  const copied = vi.fn();

  host.addEventListener('copied', copied);

  expect(await el.copy()).toBe(false);
  expect(copied).not.toHaveBeenCalled();
  expect(el.matches(':state(failed)')).toBe(true);
  expect(el.matches(':state(copied)')).toBe(false);
  await frame();
  expect(status(el)).toBe('Kopieren fehlgeschlagen');

  vi.advanceTimersByTime(1600);
  expect(el.matches(':state(failed)')).toBe(false);
  expect(status(el)).toBe('');

  host.remove();
});

test('Enter on the focused button copies, and disabled stops copying but keeps the text selectable', async () => {
  const write = stubClipboard().mockResolvedValue(undefined);
  const { host, el } = await snippetIn('<droplet-snippet label="Copy command">abc</droplet-snippet>');

  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(el.button);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith('abc'));
  expect(el.button.getAttribute('aria-label')).toBe('Copy command');

  el.disabled = true;
  write.mockClear();
  expect(el.button.disabled).toBe(true);
  expect(await el.copy()).toBe(false);
  expect(write).not.toHaveBeenCalled();
  const style = getComputedStyle(el.shadowRoot!.querySelector('.text')!);
  // WebKit 26 computes only the prefixed property
  expect(style.getPropertyValue('user-select') || style.getPropertyValue('-webkit-user-select')).toBe('text');

  host.remove();
});

test('multiline keeps whitespace as authored, and a scroller takes a Tab stop only while it overflows', async () => {
  const { host, el } = await snippetIn('<droplet-snippet multiline>line one\n  line two</droplet-snippet><droplet-snippet style="width: 90px">a long one-line command that overflows</droplet-snippet>');
  const narrow = host.querySelectorAll('droplet-snippet')[1] as DropletSnippet;
  const scroller = (snippet: DropletSnippet): HTMLElement => snippet.shadowRoot!.querySelector('.text')!;

  expect(el.value).toBe('line one\n  line two');
  await vi.waitFor(() => expect(scroller(narrow).tabIndex).toBe(0));
  expect(scroller(el).hasAttribute('tabindex')).toBe(false);

  narrow.style.width = '600px';
  await vi.waitFor(() => expect(scroller(narrow).hasAttribute('tabindex')).toBe(false));

  host.remove();
});

test('only the latest of overlapping copies shows its result, and removal cancels the pending clear', async () => {
  const write = stubClipboard();
  let refuse: (reason: unknown) => void = () => {};

  write.mockImplementationOnce(() => new Promise<void>((_, reject) => { refuse = reject; })).mockResolvedValueOnce(undefined);
  const { host, el } = await snippetIn('<droplet-snippet>abc</droplet-snippet>');

  const slow = el.copy();
  expect(await el.copy()).toBe(true);
  refuse(new DOMException('Denied', 'NotAllowedError'));
  expect(await slow).toBe(false);
  expect(el.matches(':state(copied)')).toBe(true);
  expect(el.matches(':state(failed)')).toBe(false);

  el.remove();
  expect(el.resultTimer).toBe(0);
  expect(el.matches(':state(copied)')).toBe(false);

  let accept: () => void = () => {};

  write.mockImplementationOnce(() => new Promise<void>((resolve) => { accept = resolve; }));
  host.append(el);
  const stranded = el.copy();
  el.remove();
  host.append(el);
  accept();
  expect(await stranded).toBe(true);
  expect(el.matches(':state(copied)'), 'a copy started before a reinsertion shows no result after it').toBe(false);

  host.remove();
});

test('without navigator.clipboard it copies through a selection, cleans up, and gives focus back', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => undefined });
  const exec = vi.spyOn(document, 'execCommand').mockReturnValue(true);

  try {
    const { host, el } = await snippetIn('<input id="elsewhere"><droplet-snippet>abc</droplet-snippet>');
    const elsewhere = host.querySelector('input')!;

    elsewhere.focus();
    expect(await el.copy()).toBe(true);
    expect(exec).toHaveBeenCalledWith('copy');
    expect(document.querySelector('body > textarea')).toBeNull();
    expect(document.activeElement).toBe(elsewhere);

    host.remove();
  } finally {
    delete (navigator as { clipboard?: unknown }).clipboard;
  }
});

test('a copy runs a bulge from the button to the far end, follows a dir flip at once, and sends none under reduced motion', async () => {
  stubClipboard().mockResolvedValue(undefined);
  const { host, el } = await snippetIn('<div><droplet-snippet style="inline-size: 480px">npm i droplet-ui</droplet-snippet></div>');
  const wrap  = host.firstElementChild as HTMLElement;
  const pulse = vi.spyOn(el.body!, 'pulseAt');
  const run = async (moving = true): Promise<number[]> => {
    pulse.mockClear();
    expect(await el.copy()).toBe(true);
    if (moving) expect(el.sweep, 'the bulge travels over frames, not all at once').not.toBeNull();
    await vi.waitFor(() => expect(el.sweep).toBeNull());

    return pulse.mock.calls.filter(([, y]) => y < 0).map(([x]) => x);
  };
  const half = el.body!.width / 2;

  const ltr = await run();
  expect(ltr[0]).toBeGreaterThan(half / 2);
  expect(ltr.at(-1)).toBeLessThan(-half / 2);
  expect(ltr.every((x, i) => i === 0 || Math.abs(ltr[i - 1]! - x - 24) < 0.5)).toBe(true);

  wrap.dir = 'rtl';
  const rtl = await run();
  expect(rtl[0]).toBeLessThan(-half / 2);
  expect(rtl.at(-1)).toBeGreaterThan(half / 2);
  expect(rtl.every((x, i) => i === 0 || Math.abs(x - rtl[i - 1]! - 24) < 0.5)).toBe(true);

  document.documentElement.setAttribute('data-droplet-motion', 'reduce');
  try {
    expect(await run(false)).toEqual([]);
  } finally {
    document.documentElement.removeAttribute('data-droplet-motion');
  }

  host.remove();
});
