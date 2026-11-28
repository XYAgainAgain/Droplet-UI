import { expect, test, vi } from 'vitest';

import '../testing/define-all.js';
import type { DropletButton } from '../components/button/index.js';
import { mount, settle } from '../testing/index.js';

import { ensureThemeTokens, onThemeChange, setThemeMode } from './runtime.js';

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

test('observes dir on a body that arrives after the tokens were installed', async () => {
  const frame = await bodylessFrame();
  const doc = frame.contentDocument!;

  ensureThemeTokens(doc);

  doc.documentElement.appendChild(doc.createElement('body'));
  await flush();

  let fired = 0;
  const off = onThemeChange(() => { fired += 1; });

  doc.body.setAttribute('dir', 'rtl');
  await flush();
  off();
  frame.remove();

  expect(fired).toBe(1);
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
