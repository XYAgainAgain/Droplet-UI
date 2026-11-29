import { expect, test, vi } from 'vitest';

import { mount, raf, roundColor, settle } from '../../testing/index.js';

import { DARK_TOKENS, LIGHT_TOKENS } from '../../theme/index.js';
import { resolve } from '../../theme/pick.js';

import type { DropletTheme } from './index.js';
import '../../testing/define-all.js';

test('mode="dark" scopes the dark tokens to its subtree', async () => {
  const host = mount('<droplet-theme mode="dark"><span class="child">x</span></droplet-theme>');
  const el = host.querySelector('droplet-theme') as DropletTheme;
  await raf();

  expect(el.resolvedMode).toBe('dark');

  const child = host.querySelector('.child') as HTMLElement;
  const bg = getComputedStyle(child).getPropertyValue('--droplet-color-background-default').trim();
  expect(bg).toContain('0.2198');

  host.remove();
});

test('a custom accent publishes a resolved accent + readable on-color', async () => {
  const host = mount('<droplet-theme accent="#7C3AED"><span class="child">x</span></droplet-theme>');
  await raf();

  const child = host.querySelector('.child') as HTMLElement;
  const accent = getComputedStyle(child).getPropertyValue('--droplet-color-background-accent').trim();
  const onAccent = getComputedStyle(child).getPropertyValue('--droplet-color-foreground-on-accent').trim();

  expect(accent).toBe('rgb(124, 58, 237)');
  expect(onAccent).toBe('rgb(255, 255, 255)');

  const theme = host.querySelector('droplet-theme') as DropletTheme;
  let events = 0;
  const count = (): void => void events++;

  theme.style.setProperty('--brand', '#000');
  theme.setAttribute('accent', 'var(--brand)');
  await settle(3);

  window.addEventListener('droplet-theme-change', count);
  theme.style.setProperty('--brand', '#123');
  await expect.poll(() => events).toBeGreaterThan(0);
  window.removeEventListener('droplet-theme-change', count);

  host.remove();
});

test('an accent token set on an ancestor rescores the on-color and notifies when it changes', async () => {
  const sheet = document.createElement('style');

  sheet.textContent = '.theme-brand-light { --brand: #fff; }';
  document.head.append(sheet);

  const host  = mount('<div class="outer"><div class="wrap" style="--brand: #000"><droplet-theme mode="light" accent="var(--brand)"><span class="child">x</span></droplet-theme></div></div>');
  const outer = host.querySelector('.outer') as HTMLElement;
  const wrap  = host.querySelector('.wrap') as HTMLElement;
  const child = host.querySelector('.child') as HTMLElement;
  const root  = document.documentElement;
  const read  = (name: string): string => roundColor(getComputedStyle(child).getPropertyValue(`--droplet-color-${name}`));
  let events = 0;
  const count = (): void => void events++;

  await settle(3);
  expect(read('background-accent')).toBe('rgb(0, 0, 0)');
  expect(read('foreground-on-accent')).toBe('rgb(255, 255, 255)');
  window.addEventListener('droplet-theme-change', count);

  const placements: Array<[string, () => void, () => void]> = [
    ['inline on a wrapper', () => wrap.style.setProperty('--brand', '#fff'), () => wrap.style.setProperty('--brand', '#000')],
    ['inline on :root', () => { wrap.style.removeProperty('--brand'); root.style.setProperty('--brand', '#fff'); }, () => { root.style.removeProperty('--brand'); wrap.style.setProperty('--brand', '#000'); }],
    ['a class on an ancestor', () => { wrap.style.removeProperty('--brand'); outer.classList.add('theme-brand-light'); }, () => { outer.classList.remove('theme-brand-light'); wrap.style.setProperty('--brand', '#000'); }],
  ];

  try {
    for (const [where, flip, back] of placements) {
      events = 0;
      flip();
      await expect.poll(() => read('background-accent'), { message: where }).toBe('rgb(255, 255, 255)');
      await expect.poll(() => read('foreground-on-accent'), { message: where }).toBe('oklch(0.2 0 0)');
      expect(events, where).toBeGreaterThan(0);

      back();
      await expect.poll(() => read('foreground-on-accent'), { message: where }).toBe('rgb(255, 255, 255)');
    }

    const elsewhere = document.createElement('div');
    const theme     = host.querySelector('droplet-theme')!;

    await settle(3);

    const sync = vi.spyOn(theme, 'sync');

    wrap.style.setProperty('translate', '1px');
    await settle(3);
    expect(sync).not.toHaveBeenCalled();
    sync.mockRestore();

    elsewhere.style.setProperty('--brand', '#000');
    host.append(elsewhere);
    elsewhere.append(theme);
    await settle(3);
    elsewhere.style.setProperty('--brand', '#fff');
    await expect.poll(() => read('foreground-on-accent')).toBe('oklch(0.2 0 0)');
    await settle(2);

    events = 0;
    wrap.style.setProperty('--brand', '#123');
    await settle(3);
    expect(events).toBe(0);

    const slots = document.createElement('div');

    slots.attachShadow({ mode: 'open' }).innerHTML = '<div style="--brand: #000"><slot name="dark"></slot></div><div style="--brand: #fff"><slot name="light"></slot></div>';
    host.append(slots);
    theme.slot = 'dark';
    slots.append(theme);
    await settle(3);
    expect(read('foreground-on-accent')).toBe('rgb(255, 255, 255)');

    theme.slot = 'light';
    await expect.poll(() => read('foreground-on-accent'), { message: 'a slot change' }).toBe('oklch(0.2 0 0)');
  } finally {
    window.removeEventListener('droplet-theme-change', count);
    root.style.removeProperty('--brand');
    sheet.remove();
    host.remove();
  }
});

test('accent= and color= pick the same on-color for the same fill', async () => {
  const host = mount('<droplet-theme accent="#beef69"><span class="child">x</span><droplet-button color="#beef69">y</droplet-button></droplet-theme>');
  await settle(10);

  const child    = host.querySelector('.child') as HTMLElement;
  const button   = host.querySelector('droplet-button') as HTMLElement;
  const onAccent = getComputedStyle(child).getPropertyValue('--droplet-color-foreground-on-accent').trim();

  expect(onAccent).toBe('oklch(0.2 0 0)');
  expect(button.style.getPropertyValue('--droplet-pick-on')).toBe(onAccent);

  const theme = host.querySelector('droplet-theme') as DropletTheme;
  const tokens = theme.resolvedMode === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
  const read = (name: string): string => getComputedStyle(child).getPropertyValue(`--droplet-color-${name}`).trim();

  theme.setAttribute('accent', 'var(--missing)');
  expect(roundColor(read('background-accent'))).toBe(roundColor(tokens['background-accent']!));
  expect(roundColor(read('foreground-on-accent'))).toBe(roundColor(tokens['foreground-on-accent']!));

  // A translucent white reads dark over the default light surface, light over a black override
  const veil = 'rgb(255 255 255 / 0.3)';

  theme.setAttribute('mode', 'light');
  theme.setAttribute('accent', veil);
  button.setAttribute('color', veil);
  theme.style.setProperty('--droplet-color-background-surface', '#000');

  await expect.poll(() => read('foreground-on-accent')).toBe('rgb(255, 255, 255)');
  await expect.poll(() => button.style.getPropertyValue('--droplet-pick-on')).toBe('#ffffff');

  theme.removeAttribute('accent');
  await settle(3);
  theme.style.setProperty('--droplet-color-background-surface', '#fff');
  await settle(3);
  expect(button.style.getPropertyValue('--droplet-pick-on')).toBe('oklch(0.2 0 0)');

  // The override equals the surface read before the mode switch
  theme.style.removeProperty('--droplet-color-background-surface');
  await settle(3);
  theme.setAttribute('mode', 'dark');
  await expect.poll(() => button.style.getPropertyValue('--droplet-pick-on')).toBe('#ffffff');
  theme.style.setProperty('--droplet-color-background-surface', LIGHT_TOKENS['background-surface']!);
  await expect.poll(() => button.style.getPropertyValue('--droplet-pick-on')).toBe('oklch(0.2 0 0)');

  host.remove();
});

test('an accent that reads its own published on-color settles', async () => {
  const host  = mount('<droplet-theme mode="light" accent="var(--droplet-color-foreground-on-accent, white)"><span class="child">x</span></droplet-theme>');
  const theme = host.querySelector('droplet-theme') as DropletTheme;
  const child = host.querySelector('.child') as HTMLElement;
  const read  = (): string => getComputedStyle(child).getPropertyValue('--droplet-color-foreground-on-accent').trim();

  await raf();

  const settled = read();
  let events = 0;
  const count = (): void => void events++;

  window.addEventListener('droplet-theme-change', count);
  theme.sync(false);
  window.removeEventListener('droplet-theme-change', count);

  expect(events).toBe(0);
  expect(read()).toBe(settled);

  const fill = resolve(child, 'var(--droplet-color-background-accent)')!;
  const ink  = resolve(child, 'var(--droplet-color-foreground-on-accent)')!;
  const lum  = (c: readonly number[]): number => {
    const [r, g, b] = [0, 1, 2].map((i) => (c[i]! <= 0.04045 ? c[i]! / 12.92 : ((c[i]! + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [hi, lo] = [lum(fill), lum(ink)].sort((a, b) => b - a);

  expect((hi! + 0.05) / (lo! + 0.05)).toBeGreaterThan(4.5);

  // The fallback equals the base accent, so only the published token shows the cycle
  theme.setAttribute('accent', `var(--droplet-color-background-accent, ${LIGHT_TOKENS['background-accent']})`);

  const base = resolve(host, LIGHT_TOKENS['background-accent']!)!;

  for (const token of ['--droplet-color-background-accent', '--jelly-color-background-accent']) {
    const published = resolve(child, `var(${token})`);

    expect(published).not.toBeNull();
    published!.forEach((c, i) => expect(c).toBeCloseTo(base[i]!, 2));
  }

  theme.setAttribute('accent', 'color-mix(in srgb, color(display-p3 1 0 0) 100%, var(--droplet-color-background-accent))');

  const wide      = resolve(host, 'color(display-p3 1 0 0)')!;
  const published = resolve(child, 'var(--droplet-color-background-accent)')!;

  expect(wide[1]).toBeLessThan(-0.1);
  published.forEach((c, i) => expect(c).toBeCloseTo(wide[i]!, 3));

  host.remove();
});
