import { expect, test, vi } from 'vitest';

import '../testing/define-all.js';
import type { DropletButton } from '../components/button/index.js';
import { mount, settle } from '../testing/index.js';

import { hostRelink } from './relink.js';
import { ensureThemeTokens, notifyThemeChange, onThemeChange, setThemeMode } from './runtime.js';

// MutationObserver callbacks land as microtasks; a macrotask turn clears them all
const flush = (): Promise<void> => new Promise(resolve => { setTimeout(resolve, 0); });

async function bodylessFrame (): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');

  frame.srcdoc = '<!doctype html><html><head></head><body></body></html>';
  document.body.appendChild(frame);

  await new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  frame.contentDocument!.body.remove();

  return frame;
}

test("observes dir on a body that arrives after the tokens were installed, and tells the iframe's window of it and of a mode flip", async () => {
  const frame = await bodylessFrame();
  const doc = frame.contentDocument!;

  ensureThemeTokens(doc);

  doc.documentElement.appendChild(doc.createElement('body'));
  await flush();

  let fired = 0;
  let inFrame = 0;
  const off = onThemeChange(() => { fired += 1; });

  frame.contentWindow!.addEventListener('droplet-theme-change', () => { inFrame += 1; });
  doc.body.setAttribute('dir', 'rtl');
  await flush();
  expect([fired, inFrame]).toEqual([1, 1]);

  doc.documentElement.setAttribute('data-droplet-mode', 'dark');
  await flush();
  off();
  frame.remove();

  expect([fired, inFrame]).toEqual([2, 2]);
});

test('a mode attribute written by hand notifies once per change, setThemeMode() once per call, and motion likewise', async () => {
  ensureThemeTokens(document);

  const root = document.documentElement;
  let fired  = 0;
  const off  = onThemeChange(() => { fired += 1; });

  try {
    root.setAttribute('data-jelly-mode', 'dark');
    await flush();
    expect(fired).toBe(1);

    root.setAttribute('data-droplet-mode', 'dark');
    await flush();
    expect(fired).toBe(1);

    setThemeMode('light');
    await flush();
    expect(fired).toBe(2);

    let woke = 0;
    const wake = (): void => { woke += 1; };

    window.addEventListener('jelly-motion-change', wake);
    root.setAttribute('data-jelly-motion', 'reduce');
    await flush();
    root.removeAttribute('data-jelly-motion');
    await flush();
    window.removeEventListener('jelly-motion-change', wake);
    expect(woke).toBe(2);
  } finally {
    setThemeMode('auto');
    await flush();
    off();
  }
});

test('leaves a headless document unmarked so a later call still installs the sheet', () => {
  const doc = document.implementation.createHTMLDocument('headless');

  doc.head.remove();
  ensureThemeTokens(doc);
  expect(doc.querySelector('style[data-droplet-tokens]')).toBe(null);

  doc.documentElement.prepend(doc.createElement('head'));
  ensureThemeTokens(doc);
  expect(doc.querySelector('style[data-droplet-tokens]')).not.toBe(null);
});

test('keeps observing dir on documentElement when there is no body', async () => {
  const frame = await bodylessFrame();
  const doc = frame.contentDocument!;

  ensureThemeTokens(doc);

  let fired = 0;
  const off = onThemeChange(() => { fired += 1; });

  doc.documentElement.setAttribute('dir', 'rtl');
  await flush();
  off();
  frame.remove();

  expect(fired).toBe(1);
});

test('a plain component adopted into a same-origin iframe installs the tokens there', async () => {
  const frame = await bodylessFrame();
  const doc   = frame.contentDocument!;

  expect(doc.querySelector('style[data-droplet-tokens]')).toBe(null);
  doc.adoptNode(document.createElement('droplet-divider'));
  expect(doc.querySelector('style[data-droplet-tokens]')).not.toBe(null);

  frame.remove();
});

test('a token write on :root repaints canvas controls once per frame, and an unrelated inline style never notifies', async () => {
  const host  = mount('<droplet-button>A</droplet-button>');
  const el    = host.firstElementChild as DropletButton;
  const root  = document.documentElement;
  const sheet = document.createElement('style');
  let fired   = 0;

  sheet.textContent = '.token-swap { --jelly-color-background-accent: rgb(7, 8, 9) }';
  document.head.append(sheet);
  await settle(2);

  const off     = onThemeChange(() => { fired += 1; });
  const repaint = vi.spyOn(el, 'requestFrame');

  try {
    root.style.setProperty('--droplet-color-background-accent', 'rgb(1, 2, 3)');
    root.style.setProperty('--droplet-color-background-mint', 'rgb(4, 5, 6)');
    await settle(2);
    expect(fired).toBe(1);
    expect(repaint).toHaveBeenCalled();

    root.style.setProperty('--jelly-color-background-accent', 'rgb(3, 2, 1)');
    await settle(2);
    expect(fired).toBe(2);

    root.classList.add('token-swap');
    root.style.removeProperty('--jelly-color-background-accent');
    await settle(2);
    expect(fired).toBe(3);

    el.focusVisible = true;
    repaint.mockClear();
    root.style.setProperty('--droplet-ring-alpha', '0.9');
    await settle(2);
    expect(fired).toBe(4);
    expect(repaint).toHaveBeenCalled();
    expect(el.focusRing()!.color).toMatch(/, 0\.9\)$/);

    for (let i = 0; i < 3; i++) {
      root.style.setProperty('--unrelated', String(i));
      root.style.scrollPaddingTop = `${i}px`;
      await settle(1);
    }

    await settle(1);
    expect(fired).toBe(4);

    setThemeMode('dark');
    await settle(2);
    expect(fired).toBe(5);
  } finally {
    off();
    setThemeMode('auto');
    root.classList.remove('token-swap');
    for (const name of ['--droplet-color-background-accent', '--droplet-color-background-mint', '--jelly-color-background-accent', '--droplet-ring-alpha', '--unrelated', 'scroll-padding-top']) {
      root.style.removeProperty(name);
    }
    sheet.remove();
    host.remove();
    await settle(2);
  }
});

test('a :root token write before the first frame still notifies once', async () => {
  const frame = await bodylessFrame();
  const doc   = frame.contentDocument!;
  const host  = mount('<droplet-button>A</droplet-button>');
  const el    = host.firstElementChild as DropletButton;
  let fired   = 0;

  await settle(2);

  const off     = onThemeChange(() => { fired += 1; });
  const repaint = vi.spyOn(el, 'requestFrame');

  try {
    ensureThemeTokens(doc);
    doc.documentElement.style.setProperty('--droplet-color-background-accent', 'rgb(1, 2, 3)');
    await settle(3);
    expect(fired).toBe(1);
    expect(repaint).toHaveBeenCalled();
  } finally {
    off();
    frame.remove();
    host.remove();
  }
});

function centerPixel (el: Element): number[] {
  const canvas = el.shadowRoot!.querySelector('canvas') as HTMLCanvasElement;

  return [...canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data].slice(0, 3);
}

const distance = (actual: number[], expected: number[]): number => Math.max(...actual.map((c, i) => Math.abs(c - expected[i]!)));

test('the canvas paints a theme token set below the root, the nearer name winning, and repaints on notify', async () => {
  const host = mount('<div style="--jelly-color-background-accent: rgb(200, 30, 30)"><droplet-button style="--droplet-color-background-accent: rgb(23, 135, 70)">Go</droplet-button></div>');
  const el   = host.querySelector('droplet-button')!;

  try {
    await expect.poll(() => distance(centerPixel(el), [23, 135, 70])).toBeLessThan(8);

    el.style.removeProperty('--droplet-color-background-accent');
    notifyThemeChange();
    await expect.poll(() => distance(centerPixel(el), [200, 30, 30])).toBeLessThan(8);
  } finally {
    host.remove();
  }
});

test('the relink sorts below every author layer, under an explicit order that names droplet', async () => {
  const frame = await bodylessFrame();
  const doc   = frame.contentDocument!;
  const style = doc.createElement('style');

  style.textContent = '@layer reset, droplet, app; @layer reset { :root { color-scheme: light } .panel { --jelly-color-background-accent: rgb(4, 5, 6) } }';
  doc.head.append(style);
  doc.documentElement.append(doc.createElement('body'));
  doc.body.innerHTML = '<div class="panel"><p><i></i></p></div>';
  ensureThemeTokens(doc);
  doc.documentElement.setAttribute('data-droplet-mode', 'dark');

  const view   = frame.contentWindow!;
  const accent = view.getComputedStyle(doc.querySelector('i')!).getPropertyValue('--droplet-color-background-accent').trim();
  const scheme = view.getComputedStyle(doc.documentElement).colorScheme;

  frame.remove();
  expect(accent).toBe('rgb(4, 5, 6)');
  expect(scheme).toBe('dark');
});

test('a name the page registered first keeps the link rule, and an older token sheet relinks the rest', async () => {
  const frame = await bodylessFrame();
  const doc   = frame.contentDocument!;
  const view  = frame.contentWindow!;
  const old   = doc.createElement('style');

  old.setAttribute('data-droplet-tokens', '');
  old.textContent = `:root {
    --droplet-color-background-accent: rgb(7, 7, 7); --jelly-color-background-accent: var(--droplet-color-background-accent);
    --droplet-color-background-mint: rgb(8, 8, 8); --jelly-color-background-mint: var(--droplet-color-background-mint);
  }`;
  doc.head.append(old);
  (view as Window & typeof globalThis).CSS.registerProperty({ name: '--droplet-color-background-mint', syntax: '*', inherits: false });
  doc.documentElement.append(doc.createElement('body'));
  doc.body.innerHTML = '<div style="--droplet-color-background-accent: rgb(1, 2, 3)"><p><i></i></p></div>';
  ensureThemeTokens(doc);

  const styles = view.getComputedStyle(doc.querySelector('i')!);
  const read   = (name: string): string => styles.getPropertyValue(name).trim();
  const values = ['--jelly-color-background-accent', '--jelly-color-background-mint', '--droplet-color-background-mint'].map(read);

  frame.remove();
  expect(values).toEqual(['rgb(1, 2, 3)', 'rgb(8, 8, 8)', '']);

  // Without registerProperty nothing relinks, so every token keeps the old link rule
  const bare     = await bodylessFrame();
  const bareDoc  = bare.contentDocument!;
  const bareView = bare.contentWindow! as Window & typeof globalThis;

  Object.defineProperty(bareView.CSS, 'registerProperty', { value: undefined });
  bareDoc.documentElement.append(bareDoc.createElement('body'));
  bareDoc.body.innerHTML = '<div style="--droplet-color-background-accent: rgb(1, 2, 3)"><p><i></i></p></div>';
  ensureThemeTokens(bareDoc);

  const root    = bareView.getComputedStyle(bareDoc.documentElement);
  const deep    = bareView.getComputedStyle(bareDoc.querySelector('i')!);
  const tokens  = ['--jelly-color-background-accent', '--jelly-color-background-mint', '--droplet-color-background-mint', '--jelly-ring-width'];
  const kept    = tokens.map((name) => deep.getPropertyValue(name) === root.getPropertyValue(name) && deep.getPropertyValue(name) !== '');
  const relinks = [hostRelink(bareDoc), bareDoc.querySelector('style[data-droplet-relink]')];

  bare.remove();
  expect(kept).toEqual([true, true, true, true]);
  expect(relinks).toEqual(['', null]);
});

test('a canvas repaints once a transitioning theme token settles', async () => {
  const sheet = document.createElement('style');
  const host  = mount('<droplet-button>Go</droplet-button>');
  const el    = host.querySelector('droplet-button')!;

  // Reduced motion lets the canvas rest, so only a notify repaints it
  document.documentElement.setAttribute('data-droplet-motion', 'reduce');
  setThemeMode('light');

  try {
    await expect.poll(() => distance(centerPixel(el), [0, 119, 204])).toBeLessThan(8);
    await settle(10);

    sheet.textContent = ':root { transition: all 600ms linear, --droplet-color-background-accent 600ms linear }';
    document.head.append(sheet);
    setThemeMode('dark');
    await expect.poll(() => distance(centerPixel(el), [77, 166, 255])).toBeLessThan(8);
  } finally {
    setThemeMode('auto');
    document.documentElement.removeAttribute('data-droplet-motion');
    sheet.remove();
    host.remove();
  }
});
