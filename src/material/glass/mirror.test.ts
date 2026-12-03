import { afterEach, describe, expect, test } from 'vitest';
import { server } from 'vitest/browser';

import type { DropletElement } from '../../element/index.js';
import { mount, raf } from '../../testing/index.js';
import '../../testing/define-all.js';

import { mapCache } from './map.js';
import { GLASS_SOURCE_ATTRIBUTE, mirrorWatch } from './mirror.js';
import { RENDERING_CHANGE_EVENT } from './tier.js';
import type { RenderingChangeDetail } from './tier.js';

const gecko = server.browser === 'firefox';

const STRIPES = 'background:repeating-linear-gradient(90deg,#000 0 2px,#fff 2px 4px)';

async function until (done: () => boolean, ms = 6000): Promise<void> {
  const end = performance.now() + ms;

  while (!done()) {
    if (performance.now() > end) throw new Error(`until: not done after ${ms} ms`);

    await raf();
  }
}

const layerOf = (el: Element): HTMLElement | null => el.shadowRoot!.querySelector<HTMLElement>('[part~="glass"]');
const pictureOf = (el: Element): HTMLElement | null => layerOf(el)?.querySelector<HTMLElement>(':scope > div > div') ?? null;

// A distinct width per test keeps its map uncached, so the bake lands while the test watches
function scene (mark: 'sibling' | 'ancestor' | 'none', width: number, quality = 'high', material = 'smoked'): { root: HTMLElement; source: HTMLElement; card: DropletElement } {
  const root = mount(`<div style="position:relative;width:${width + 120}px;height:300px"${mark === 'ancestor' ? ` ${GLASS_SOURCE_ATTRIBUTE}` : ''}>
    <div class="src" style="position:absolute;left:20px;top:30px;width:${width + 40}px;height:200px;${STRIPES}"${mark === 'sibling' ? ` ${GLASS_SOURCE_ATTRIBUTE}` : ''}></div>
    <droplet-card material="${material}" quality="${quality}" idle="none" style="position:absolute;left:40px;top:50px;display:block;width:${width}px;height:150px"></droplet-card>
  </div>`).firstElementChild as HTMLElement;

  return { root, source: root.querySelector<HTMLElement>('.src')!, card: root.querySelector('droplet-card') as DropletElement };
}

// px
function aimError (card: Element, source: HTMLElement): number {
  const picture = pictureOf(card)!;
  const [x, y] = picture.style.backgroundPosition.split(',')[0]!.trim().split(/\s+/).map((v) => Number.parseFloat(v));
  const layer = layerOf(card)!.getBoundingClientRect();
  const box = source.getBoundingClientRect();

  return Math.max(Math.abs(x! - (box.left - layer.left)), Math.abs(y! - (box.top - layer.top)));
}

describe('the Firefox mirror', () => {

  const cleanup: Array<() => void> = [];

  afterEach(() => {
    for (const undo of cleanup.splice(0)) undo();
  });

  test.skipIf(!gecko)('a clear card with no blur sets no filter until a mark gives it a mirror to bend', async () => {
    const { root, source, card } = scene('none', 309, 'high', 'clear');
    const reasons: string[] = [];

    cleanup.push(() => root.parentElement!.remove());
    card.addEventListener(RENDERING_CHANGE_EVENT, (event) => reasons.push((event as CustomEvent<RenderingChangeDetail>).detail.reason));
    await until(() => layerOf(card) !== null);
    for (let i = 0; i < 6; i++) await raf();
    expect([card.renderingTier, getComputedStyle(layerOf(card)!).backdropFilter]).toEqual(['tint', 'none']);

    source.setAttribute(GLASS_SOURCE_ATTRIBUTE, '');
    await until(() => card.renderingTier === 'mirror');
    expect(['ready', 'backdrop']).toContain(reasons.at(-1));
    expect(getComputedStyle(layerOf(card)!).backdropFilter, 'the mirror bends with no backdrop filter').toBe('none');
    expect(pictureOf(card)!.style.filter).toMatch(/blur\(0px\)$/);

    source.removeAttribute(GLASS_SOURCE_ATTRIBUTE);
    await until(() => card.renderingTier === 'tint');
  });

  test.skipIf(!gecko)('a high card over a marked sibling paints it and reports mirror; with no mark it blurs and holds nothing', async () => {
    const held = mapCache.held();
    const { root, source, card } = scene('sibling', 301);

    cleanup.push(() => root.parentElement!.remove());
    await until(() => card.renderingTier === 'mirror');

    const picture = pictureOf(card)!;

    expect(picture.style.backgroundImage).toMatch(/^-moz-element\(#droplet-glass-source-\d+\)$/);
    expect(picture.style.filter).toMatch(/^url\("?#droplet-glass-mirror-\d+"?\) blur\(/);
    expect(layerOf(card)!.querySelector('feDisplacementMap')).not.toBeNull();
    expect(source.id).toBe('');
    expect(aimError(card, source)).toBeLessThanOrEqual(1);
    expect(mapCache.held()).toBe(held + 1);
    expect(mirrorWatch(document)).toMatchObject({ sources: 1, mirrors: 1, observing: true, scrolling: true, sizing: true });

    const bare = scene('none', 303);

    cleanup.push(() => bare.root.parentElement!.remove());
    await until(() => bare.card.renderingTier === 'blur');
    for (let i = 0; i < 4; i++) await raf();
    expect([bare.card.renderingTier, pictureOf(bare.card), mapCache.held()]).toEqual(['blur', null, held + 1]);
  });

  test.skipIf(!gecko)('an open medium popover over a marked sibling paints it inside its panel, rounded', async () => {
    const root = mount(`<div style="position:relative;width:840px;height:400px">
      <div class="src" style="position:absolute;inset:0;${STRIPES}" ${GLASS_SOURCE_ATTRIBUTE}></div>
      <droplet-popover material="smoked" quality="medium" style="position:absolute;left:300px;top:40px"><button slot="trigger">Open</button><p slot="content" style="width:241px;height:120px;margin:0">Body</p></droplet-popover>
    </div>`).firstElementChild as HTMLElement;
    const popover = root.querySelector('droplet-popover')!;
    const source = root.querySelector<HTMLElement>('.src')!;

    cleanup.push(() => root.parentElement!.remove());
    popover.open();
    await until(() => popover.renderingTier === 'mirror');

    const layer = layerOf(popover)!;

    // The aim trails a moving panel by one frame, so it is checked once the entrance ends
    await until(() => layer.parentElement!.getAnimations().length === 0);
    await raf();
    await raf();
    const frame = pictureOf(popover)!.parentElement!;

    expect(layer.parentElement!.classList.contains('panel')).toBe(true);
    expect(getComputedStyle(frame).overflow).toBe('hidden');
    expect(Number.parseFloat(getComputedStyle(frame).borderTopLeftRadius)).toBeGreaterThan(0);
    expect(aimError(popover, source)).toBeLessThanOrEqual(1);
  });

  test.skipIf(!gecko)('a marked ancestor of the card is skipped', async () => {
    const held = mapCache.held();
    const { root, card } = scene('ancestor', 305);

    cleanup.push(() => root.parentElement!.remove());
    await until(() => card.renderingTier === 'blur');
    for (let i = 0; i < 4; i++) await raf();
    expect([card.renderingTier, pictureOf(card), mapCache.held()]).toEqual(['blur', null, held]);
  });

  test.skipIf(!gecko)('a scroll that moves the source against a sticky card re-aims the picture', async () => {
    const scroller = mount(`<div style="width:360px;height:240px;overflow:auto;position:relative">
      <droplet-card material="smoked" quality="high" idle="none" style="position:sticky;top:20px;margin-left:20px;display:block;width:307px;height:120px;z-index:1"></droplet-card>
      <div class="src" style="width:340px;height:600px;margin-top:-100px;${STRIPES}" ${GLASS_SOURCE_ATTRIBUTE}></div>
    </div>`).firstElementChild as HTMLElement;
    const card = scroller.querySelector('droplet-card') as DropletElement;
    const source = scroller.querySelector<HTMLElement>('.src')!;

    cleanup.push(() => scroller.parentElement!.remove());
    await until(() => card.renderingTier === 'mirror');

    const before = pictureOf(card)!.style.backgroundPosition;

    scroller.scrollTop = 90;
    await until(() => pictureOf(card)!.style.backgroundPosition !== before);
    await raf();
    expect(aimError(card, source)).toBeLessThanOrEqual(1);
  });

  test.skipIf(!gecko)('one aim at the start of a card\'s transform follows it to rest', async () => {
    const { root, source, card } = scene('sibling', 317);

    cleanup.push(() => root.parentElement!.remove());
    await until(() => card.renderingTier === 'mirror');
    for (let i = 0; i < 4; i++) await raf();

    card.style.transition = 'transform 200ms linear';
    card.style.transform = 'translateX(40px)';
    await raf();
    document.dispatchEvent(new Event('scroll'));
    await until(() => card.getAnimations().length === 0);
    for (let i = 0; i < 4; i++) await raf();
    expect(aimError(card, source)).toBeLessThanOrEqual(1);
  });

  test.skipIf(!gecko)('a source moved after another in the tree paints over it', async () => {
    const { root, source, card } = scene('sibling', 319);
    const second = source.cloneNode() as HTMLElement;

    cleanup.push(() => root.parentElement!.remove());
    source.after(second);
    await until(() => (pictureOf(card)?.style.backgroundImage.match(/source-\d+/g) ?? []).length === 2);

    const [top, under] = pictureOf(card)!.style.backgroundImage.match(/source-\d+/g)!;

    second.after(source);
    await until(() => pictureOf(card)!.style.backgroundImage.match(/source-\d+/g)!.join() === `${under},${top}`);
  });

  test.skipIf(!gecko)('taking the mark or the card away leaves no picture, listener, observer, or held ticket', async () => {
    const held = mapCache.held();
    const { root, source, card } = scene('sibling', 309);

    cleanup.push(() => root.parentElement?.remove());
    await until(() => card.renderingTier === 'mirror');

    source.removeAttribute(GLASS_SOURCE_ATTRIBUTE);
    await until(() => card.renderingTier === 'blur');
    expect([pictureOf(card), layerOf(card)!.querySelector('svg'), mapCache.held()]).toEqual([null, null, held]);
    expect(mirrorWatch(document)).toMatchObject({ sources: 0, scrolling: false, sizing: false });

    source.setAttribute(GLASS_SOURCE_ATTRIBUTE, '');
    await until(() => card.renderingTier === 'mirror');
    root.parentElement!.remove();
    await raf();
    expect([mirrorWatch(document), mapCache.held()]).toEqual([null, held]);
  });

  test.skipIf(!gecko)('a resting medium card holds no mirror', async () => {
    const { root, card } = scene('sibling', 311, 'medium');

    cleanup.push(() => root.parentElement!.remove());
    await until(() => card.renderingTier === 'tint' && getComputedStyle(layerOf(card) ?? card).opacity !== '1');
    for (let i = 0; i < 4; i++) await raf();
    expect([pictureOf(card), mirrorWatch(document)]).toEqual([null, null]);
  });

  test.skipIf(!gecko)('a mark under a resting high card fires one event, ready when the map lands and backdrop after', async () => {
    const { root, source, card } = scene('none', 313);
    const seen: string[] = [];
    const on = (event: Event): void => {
      if (event.target !== card) return;

      const detail = (event as CustomEvent<RenderingChangeDetail>).detail;

      seen.push(`${detail.tier}/${detail.reason}`);
    };

    cleanup.push(() => {
      document.removeEventListener(RENDERING_CHANGE_EVENT, on);
      root.parentElement!.remove();
    });
    await until(() => card.renderingTier === 'blur');
    for (let i = 0; i < 6; i++) await raf();
    document.addEventListener(RENDERING_CHANGE_EVENT, on);

    source.setAttribute(GLASS_SOURCE_ATTRIBUTE, '');
    await until(() => card.renderingTier === 'mirror');
    for (let i = 0; i < 4; i++) await raf();
    expect(seen).toEqual(['mirror/ready']);

    source.removeAttribute(GLASS_SOURCE_ATTRIBUTE);
    await until(() => card.renderingTier === 'blur');
    source.setAttribute(GLASS_SOURCE_ATTRIBUTE, '');
    await until(() => card.renderingTier === 'mirror');
    for (let i = 0; i < 4; i++) await raf();
    expect(seen).toEqual(['mirror/ready', 'blur/backdrop', 'mirror/backdrop']);
  });

  test.skipIf(gecko)('Chromium and WebKit make no picture and no watcher', async () => {
    const { root, card } = scene('sibling', 315);

    cleanup.push(() => root.parentElement!.remove());
    await until(() => card.renderingTier === 'blur');
    for (let i = 0; i < 4; i++) await raf();
    expect([pictureOf(card), mirrorWatch(document)]).toEqual([null, null]);
  });

});
