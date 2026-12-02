import { afterEach, expect, test } from 'vitest';

import { forcedColorsActive, prefersReducedMotion, prefersReducedTransparency } from './motion.js';
import { glassTier, opaqueReason } from '../material/glass/tier.js';
import '../testing/define-all.js';

afterEach(() => {
  document.documentElement.removeAttribute('data-jelly-motion');
  document.documentElement.removeAttribute('data-droplet-transparency');
});

test('an in-page override can force reduced motion', () => {
  document.documentElement.setAttribute('data-jelly-motion', 'reduce');

  expect(prefersReducedMotion()).toBe(true);
});

test('an in-page override can force motion on', () => {
  document.documentElement.setAttribute('data-jelly-motion', 'no-preference');

  expect(prefersReducedMotion()).toBe(false);
});

test('a control in an iframe follows that frame, and a motion change there wakes it', async () => {
  const frame = document.createElement('iframe');

  document.body.append(frame);

  try {
    const inner = frame.contentDocument!;
    const button = document.createElement('droplet-button');
    let heard = 0;
    let woke = 0;

    document.documentElement.setAttribute('data-jelly-motion', 'no-preference');
    inner.body.append(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    button.requestFrame = (): void => { woke += 1; };
    frame.contentWindow!.addEventListener('droplet-motion-change', () => { heard += 1; });
    inner.documentElement.setAttribute('data-droplet-motion', 'reduce');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(prefersReducedMotion()).toBe(false);
    expect(prefersReducedMotion(inner)).toBe(true);
    expect(button.reducedMotion).toBe(true);
    expect(heard).toBe(1);
    expect(woke).toBeGreaterThan(0);

    woke = 0;
    window.dispatchEvent(new CustomEvent('droplet-motion-change'));
    expect(woke, 'a page dispatching on the window that loaded the library still reaches it').toBe(1);
  } finally {
    frame.remove();
  }
});

test('with no override, each window answers for its own documents, and adoption switches the answer', () => {
  const frame = document.createElement('iframe');

  document.body.append(frame);

  try {
    const view = frame.contentWindow!;
    const real = view.matchMedia.bind(view);
    const top = matchMedia('(prefers-reduced-motion: reduce)').matches;

    view.matchMedia = (query: string): MediaQueryList => query.includes('reduced-motion')
      ? { matches: !top, media: query, addEventListener () {}, removeEventListener () {} } as unknown as MediaQueryList
      : real(query);

    const button = document.createElement('droplet-button');

    document.body.append(button);
    expect(button.reducedMotion).toBe(top);
    frame.contentDocument!.body.append(button);
    expect(button.reducedMotion).toBe(!top);
    expect(prefersReducedMotion(frame.contentDocument)).toBe(!top);
    expect(prefersReducedMotion()).toBe(top);
  } finally {
    frame.remove();
  }
});

test('the transparency override beats the OS setting both ways, and reduce makes glass opaque', () => {
  const frame = document.createElement('iframe');

  document.body.append(frame);

  try {
    const view = frame.contentWindow!;
    const doc = frame.contentDocument!;
    const real = view.matchMedia.bind(view);
    let reduce = true;
    let forced = false;

    // Getters, since the query list is cached per document
    view.matchMedia = (query: string): MediaQueryList => query.includes('transparency') || query.includes('forced-colors')
      ? { get matches () { return query.includes('transparency') ? reduce : forced; }, media: query } as unknown as MediaQueryList
      : real(query);

    expect(prefersReducedTransparency(doc)).toBe(true);
    expect(glassTier(doc, 'lens')).toBe('opaque');
    doc.documentElement.setAttribute('data-droplet-transparency', 'no-preference');
    expect(prefersReducedTransparency(doc)).toBe(false);
    expect(glassTier(doc, 'lens')).toBe('lens');

    reduce = false;
    doc.documentElement.setAttribute('data-droplet-transparency', 'reduce');
    expect(prefersReducedTransparency(doc)).toBe(true);
    expect(opaqueReason(doc)).toBe('reduced-transparency');
    doc.documentElement.removeAttribute('data-droplet-transparency');
    expect(glassTier(doc, 'blur')).toBe('blur');

    doc.documentElement.setAttribute('data-jelly-transparency', 'reduce');
    expect(prefersReducedTransparency(doc), 'no jelly-* twin').toBe(false);

    forced = true;
    doc.documentElement.setAttribute('data-droplet-transparency', 'no-preference');
    expect(forcedColorsActive(doc)).toBe(true);
    expect(opaqueReason(doc), 'the transparency override never lifts forced colors').toBe('forced-colors');
    expect(glassTier(doc, 'lens')).toBe('opaque');
  } finally {
    frame.remove();
  }
});

test('the root override alone gives the opaque tier in this document', () => {
  document.documentElement.setAttribute('data-droplet-transparency', 'reduce');

  expect(prefersReducedTransparency()).toBe(true);
  expect(glassTier(document, 'tint')).toBe('opaque');
  expect(prefersReducedTransparency(null)).toBe(false);
});
