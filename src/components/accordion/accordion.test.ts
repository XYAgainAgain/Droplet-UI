import { expect, test } from 'vitest';

import { defineCompat } from '../../compat/index.js';
import { mount, raf } from '../../testing/index.js';

import type { DropletCollapsible } from '../collapsible/index.js';
import '../../testing/define-all.js';

test('single mode closes siblings when one item opens', async () => {
  const host = mount(`
    <droplet-accordion single>
      <droplet-collapsible open><span slot="header">One</span>1</droplet-collapsible>
      <droplet-collapsible><span slot="header">Two</span>2</droplet-collapsible>
    </droplet-accordion>`);
  await raf();

  const [one, two] = [...host.querySelectorAll('droplet-collapsible')] as [DropletCollapsible, DropletCollapsible];

  (two.shadowRoot!.querySelector('.head') as HTMLButtonElement).click();

  expect(two.open).toBe(true);
  expect(one.open).toBe(false);

  host.remove();
});

test('propagates its size to child collapsibles', async () => {
  const host = mount(`
    <droplet-accordion size="large">
      <droplet-collapsible><span slot="header">One</span>1</droplet-collapsible>
    </droplet-accordion>`);
  await raf();

  expect(host.querySelector('droplet-collapsible')!.getAttribute('size')).toBe('large');

  host.remove();
});

test('a single accordion ignores toggles from an inner accordion and nested collapsibles', async () => {
  const host = mount(`
    <droplet-accordion single>
      <droplet-collapsible open><span slot="header">Outer</span>
        <droplet-accordion single>
          <droplet-collapsible><span slot="header">Inner</span>i</droplet-collapsible>
        </droplet-accordion>
        <droplet-collapsible><span slot="header">Nested</span>n</droplet-collapsible>
      </droplet-collapsible>
    </droplet-accordion>`);
  await raf();

  const [outer, inner, nested] = [...host.querySelectorAll('droplet-collapsible')] as [DropletCollapsible, DropletCollapsible, DropletCollapsible];

  (inner.shadowRoot!.querySelector('.head') as HTMLButtonElement).click();
  (nested.shadowRoot!.querySelector('.head') as HTMLButtonElement).click();

  expect(inner.open).toBe(true);
  expect(nested.open).toBe(true);
  expect(outer.open).toBe(true);

  host.remove();
});

test('a glass slab gives its ink to an item on it, and a host with a fill between them ends it', async () => {
  defineCompat({ strict: false });

  const host = mount(`
    <droplet-accordion material="tinted">
      <droplet-collapsible open id="slab"><span slot="header">On the slab</span>1</droplet-collapsible>
      <droplet-collapsible open>
        <span slot="header">Holds a card and a dialog</span>
        <droplet-card><droplet-collapsible id="card"><span slot="header">On the card</span>2</droplet-collapsible></droplet-card>
        <droplet-dialog><droplet-collapsible id="dialog"><span slot="header">In the dialog</span>3</droplet-collapsible></droplet-dialog>
      </droplet-collapsible>
      <jelly-collapsible id="legacy"><span slot="header">Legacy</span>4</jelly-collapsible>
    </droplet-accordion>`);
  const ink = (id: string): string => getComputedStyle(host.querySelector(`#${id}`)!).getPropertyValue('--droplet-glass-ink').trim();

  for (let i = 0; i < 120 && !ink('slab'); i++) await raf();

  expect(ink('slab')).not.toBe('');
  expect(ink('card'), 'through a card').toBe('');
  expect(ink('dialog'), 'through a matte dialog').toBe('');
  expect(ink('legacy'), 'a jelly-* item').toBe('');

  host.remove();
});

test('a jelly-accordion lays its items out under a flex the page sets on it', async () => {
  defineCompat({ strict: false });

  const host = mount(`
    <jelly-accordion style="display: flex; gap: 8px">
      <jelly-collapsible><span slot="header">One</span>1</jelly-collapsible>
      <jelly-collapsible><span slot="header">Two</span>2</jelly-collapsible>
    </jelly-accordion>`);
  await raf();

  const [one, two] = [...host.querySelectorAll('jelly-collapsible')].map((item) => item.getBoundingClientRect());

  expect(two!.left).toBeGreaterThanOrEqual(one!.right + 8);
  expect(two!.top).toBe(one!.top);

  host.remove();
});
