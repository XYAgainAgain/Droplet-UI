import { expect, test } from 'vitest';

import { mount, settle } from '../../testing/index.js';

import type { DropletTabs } from './index.js';
import '../../testing/define-all.js';

test('builds a tablist from panels and shows the active one', async () => {
  const host = mount(`
    <droplet-tabs>
      <droplet-tab-panel label="Overview" active>A</droplet-tab-panel>
      <droplet-tab-panel label="Activity">B</droplet-tab-panel>
    </droplet-tabs>`);
  const el = host.querySelector('droplet-tabs') as DropletTabs;

  let changes = 0;
  el.addEventListener('change', () => { changes++; });
  expect(el.value).toBe('0');
  expect(el.getAttribute('value')).toBe('0');
  await settle(6);

  expect(changes).toBe(0);
  expect(el.shadowRoot!.querySelector('droplet-segmented')).toBeTruthy();
  const [overview, activity] = [...host.querySelectorAll<HTMLElement>('droplet-tab-panel')] as [HTMLElement, HTMLElement];
  expect(overview.hidden).toBe(false);
  expect(activity.hidden).toBe(true);

  host.remove();
});

test('switches panels when the markup is set through a connected innerHTML', async () => {
  // Tabs connects before its panels upgrade, which resets any cached panel value
  const stage = document.createElement('div');
  document.body.appendChild(stage);

  stage.innerHTML = `
    <droplet-tabs value="overview">
      <droplet-tab-panel label="Overview" value="overview" active>A</droplet-tab-panel>
      <droplet-tab-panel label="Activity" value="activity">B</droplet-tab-panel>
    </droplet-tabs>`;

  const el = stage.querySelector('droplet-tabs') as DropletTabs;
  await settle(6);

  el.value = 'activity';
  await settle(2);

  const [overview, activity] = [...stage.querySelectorAll<HTMLElement>('droplet-tab-panel')] as [HTMLElement, HTMLElement];
  expect(activity.hidden).toBe(false);
  expect(overview.hidden).toBe(true);

  stage.remove();
});

test('setting the value activates the matching panel and fires change', async () => {
  const host = mount(`
    <droplet-tabs>
      <droplet-tab-panel label="One" value="one" active>1</droplet-tab-panel>
      <droplet-tab-panel label="Two" value="two">2</droplet-tab-panel>
    </droplet-tabs>`);
  const el = host.querySelector('droplet-tabs') as DropletTabs;
  await settle(6);

  let changed = '';
  el.addEventListener('change', (event) => { changed = (event as CustomEvent).detail.value; });

  el.value = 'two';
  await settle(2);

  const [one, two] = [...host.querySelectorAll<HTMLElement>('droplet-tab-panel')] as [HTMLElement, HTMLElement];
  expect(two.hidden).toBe(false);
  expect(one.hidden).toBe(true);
  expect(changed).toBe('two');

  host.remove();
});

test('panels arriving after connect build the bar and keep the authored selection', async () => {
  const host = mount('<droplet-tabs></droplet-tabs>');
  const el   = host.querySelector('droplet-tabs') as DropletTabs;

  el.insertAdjacentHTML('beforeend', '<droplet-tab-panel label="One">1</droplet-tab-panel>');
  await settle(2);
  el.insertAdjacentHTML('beforeend', '<droplet-tab-panel label="Two" active>2</droplet-tab-panel>');
  await settle(6);

  const [one, two] = [...host.querySelectorAll<HTMLElement>('droplet-tab-panel')] as [HTMLElement, HTMLElement];
  expect(el.shadowRoot!.querySelectorAll('droplet-segment').length).toBe(2);
  expect(two.hidden).toBe(false);
  expect(one.hidden).toBe(true);

  el.value = '1';
  const fresh = document.createElement('droplet-tab-panel');
  fresh.setAttribute('label', 'Two');
  two.replaceWith(fresh);
  await settle(2);
  expect(fresh.hidden).toBe(false);

  one.remove();
  fresh.remove();
  await settle(2);
  expect(el.shadowRoot!.querySelectorAll('droplet-segment').length).toBe(0);
  expect(el.hasAttribute('value')).toBe(false);

  host.remove();
});

test('a panel added later inside a slotted wrapper reaches the bar', async () => {
  const host = mount('<droplet-tabs><div></div></droplet-tabs>');
  const el   = host.querySelector('droplet-tabs') as DropletTabs;
  const wrap = el.querySelector('div')!;
  await settle(2);

  wrap.insertAdjacentHTML('beforeend', '<section><droplet-tab-panel label="Late">L</droplet-tab-panel></section>');
  wrap.insertAdjacentHTML('beforeend', '<droplet-tabs><droplet-tab-panel label="Inner">i</droplet-tab-panel></droplet-tabs>');
  await settle(2);

  expect([...el.shadowRoot!.querySelectorAll('droplet-segment')].map((segment) => segment.textContent)).toEqual(['Late']);
  expect(wrap.querySelector<HTMLElement>('droplet-tab-panel')!.hidden).toBe(false);

  host.remove();
});

test('an outer tab set leaves nested tab panels alone', async () => {
  const host = mount(`
    <droplet-tabs>
      <droplet-tab-panel label="Outer A" active>
        <droplet-tabs>
          <droplet-tab-panel label="Inner A">a</droplet-tab-panel>
          <droplet-tab-panel label="Inner B" active>b</droplet-tab-panel>
        </droplet-tabs>
      </droplet-tab-panel>
      <droplet-tab-panel label="Outer B">B</droplet-tab-panel>
    </droplet-tabs>`);
  const outer = host.querySelector('droplet-tabs') as DropletTabs;
  await settle(6);

  expect(outer.shadowRoot!.querySelectorAll('droplet-segment').length).toBe(2);

  outer.value = '1';
  outer.value = '0';
  await settle(2);

  const [innerA, innerB] = [...outer.querySelector('droplet-tabs')!.querySelectorAll<HTMLElement>('droplet-tab-panel')] as [HTMLElement, HTMLElement];
  expect(innerB.hidden).toBe(false);
  expect(innerA.hidden).toBe(true);

  host.remove();
});
