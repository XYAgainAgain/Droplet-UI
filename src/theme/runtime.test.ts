import { expect, test } from 'vitest';

import '../testing/define-all.js';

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
