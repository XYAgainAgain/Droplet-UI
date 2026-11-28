import { expect, test } from 'vitest';

import { mount, raf, settle } from '../../testing/index.js';

import { DARK_TOKENS, LIGHT_TOKENS } from '../../theme/index.js';

import type { DropletTheme } from './index.js';
import '../../testing/define-all.js';

test('mode="dark" scopes the dark tokens to its subtree', async () => {
  const host = mount('<droplet-theme mode="dark"><span class="child">x</span></droplet-theme>');
  const el = host.querySelector('droplet-theme') as DropletTheme;
  await raf();

  expect(el.resolvedMode).toBe('dark');

  const child = host.querySelector('.child') as HTMLElement;
  const bg = getComputedStyle(child).getPropertyValue('--droplet-color-background-default').trim();
  // DARK background-default
  expect(bg).toContain('0.2198');

  host.remove();
});

test('a custom accent publishes a resolved accent + readable on-color', async () => {
  const host = mount('<droplet-theme accent="#7C3AED"><span class="child">x</span></droplet-theme>');
  await raf();

  const child = host.querySelector('.child') as HTMLElement;
  const accent = getComputedStyle(child).getPropertyValue('--droplet-color-background-accent').trim();
  const onAccent = getComputedStyle(child).getPropertyValue('--droplet-color-foreground-on-accent').trim();

  expect(accent).toBe('#7C3AED');
  expect(onAccent).toBe('#ffffff');

  host.remove();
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
  expect(read('background-accent')).toBe(tokens['background-accent']);
  expect(read('foreground-on-accent')).toBe(tokens['foreground-on-accent']);

  host.remove();
});
