import { describe, expect, test, vi } from 'vitest';

import { GlassHost } from '../../element/glass.js';
import { mount, settle } from '../../testing/index.js';

import { installScopeBridge } from '../../cascade/index.js';
import { DEFAULT_CONFIG }     from '../../core/index.js';
import { setLights }          from '../../light/index.js';
import type { PainterFrame }  from '../../element/painter.js';
import { registerPreset }     from '../../presets/index.js';
import { PALETTE }            from '../../theme/index.js';

import { defineAll } from '../../register.js';
import { defineSlider, DropletSlider, THUMB_CONFIG } from './index.js';

defineAll({ strict: false });

function offscreen (width: number, height: number): CanvasRenderingContext2D {
  const canvas  = document.createElement('canvas');
  canvas.width  = Math.round(width);
  canvas.height = Math.round(height);

  return canvas.getContext('2d')!;
}

test('upgrades with a native range input', async () => {
  const host = mount('<droplet-slider value="40"></droplet-slider>');
  const el = host.querySelector('droplet-slider') as DropletSlider;

  await settle(3);
  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;
  expect(input.type).toBe('range');
  expect(input.value).toBe('40');

  host.remove();
});

test('forwards aria-valuetext to the inner input and leaves text it never set', async () => {
  const host = mount('<droplet-slider label="Time of Day" value="25" aria-valuetext="Sunrise"></droplet-slider>');
  const el = host.querySelector('droplet-slider') as DropletSlider;

  await settle(3);
  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;

  expect(input.getAttribute('aria-label')).toBe('Time of Day');
  expect(input.getAttribute('aria-valuetext')).toBe('Sunrise');

  el.setAttribute('aria-valuetext', 'Noon');
  el.value = '50';
  expect(input.getAttribute('aria-valuetext')).toBe('Noon');

  el.removeAttribute('aria-valuetext');
  expect(input.hasAttribute('aria-valuetext')).toBe(false);

  input.setAttribute('aria-valuetext', 'Evening');
  el.value = '80';
  expect(input.getAttribute('aria-valuetext')).toBe('Evening');

  el.setAttribute('aria-valuetext', 'Evening');
  el.removeAttribute('aria-valuetext');
  expect(input.getAttribute('aria-valuetext')).toBe('Evening');

  el.setAttribute('aria-valuetext', 'Dusk');
  input.setAttribute('aria-valuetext', 'Twilight');
  el.removeAttribute('aria-valuetext');
  expect(input.getAttribute('aria-valuetext')).toBe('Twilight');

  host.remove();
});

test('arrow keys step the value and fire input', async () => {
  const host = mount('<droplet-slider value="40" min="0" max="100" step="5"></droplet-slider>');
  const el = host.querySelector('droplet-slider') as DropletSlider;

  await settle(3);
  let inputs = 0;
  el.addEventListener('input', () => { inputs += 1; });

  const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

  expect(input.value).toBe('45');
  expect(inputs).toBeGreaterThan(0);

  host.remove();
});

test('the value property reads and writes the inner input', async () => {
  const host = mount('<droplet-slider value="10"></droplet-slider>');
  const el = host.querySelector('droplet-slider') as DropletSlider;

  await settle(3);
  expect(el.value).toBe('10');

  el.value = '75';
  expect((el.shadowRoot!.querySelector('input') as HTMLInputElement).value).toBe('75');

  host.remove();
});

test('takes the native default for an unparsable bound and keeps max="0"', async () => {
  const host = mount('<droplet-slider min="-100" max="0" value="-50" step="0"></droplet-slider><droplet-slider max="0x20" min="nope"></droplet-slider>');
  const [negative, invalid] = [...host.children] as DropletSlider[];

  await settle(3);
  expect(negative!.bounds).toEqual([-100, 0]);
  expect(negative!.fraction()).toBe(0.5);

  negative!.setFromStep(1);
  expect(negative!.value).toBe('-49');

  expect(invalid!.bounds).toEqual([0, 100]);
  expect(invalid!.fraction()).toBe(0.5);
  expect(Number.isFinite(invalid!.valueToX())).toBe(true);

  host.remove();
});

test('participates in a form', async () => {
  const host = mount('<form><droplet-slider name="vol" value="30"></droplet-slider></form>');
  await settle(3);

  const data = new FormData(host.querySelector('form') as HTMLFormElement);
  expect(data.get('vol')).toBe('30');

  host.remove();
});

describe('droplet-slider contracts', () => {

  test('registers through the helper and is a no-op the second time', () => {
    expect(defineSlider().alreadyDefined).toEqual(['droplet-slider']);
  });

  test('reads feel from the nearest scope and lets the element override it', async () => {
    installScopeBridge(document);
    registerPreset('feel', 'slider-stiff', { pressure: 900 }, { override: true });

    const host = mount('<div data-droplet-feel="slider-stiff"><droplet-slider></droplet-slider><droplet-slider feel="gel"></droplet-slider></div>');
    await settle();

    const [a, b] = host.querySelectorAll('droplet-slider') as NodeListOf<DropletSlider>;

    expect(a!.feel).toBe('slider-stiff');
    expect(a!.resolvedConfig.pressure).toBe(900);
    expect(b!.feel).toBe('gel');
    expect(b!.resolvedConfig.pressure).toBe(DEFAULT_CONFIG.pressure);

    host.remove();
  });

  test('keeps the thumb profile under a feel preset', async () => {
    registerPreset('feel', 'test-soft', { pressure: 300 }, { override: true });

    const host = mount('<droplet-slider feel="test-soft"></droplet-slider>');
    await settle();

    const el = host.firstElementChild as DropletSlider;

    expect(el.resolvedConfig.pressure).toBe(300);
    expect(el.thumbConfig.pressure).toBe(300);
    expect(el.thumbConfig.membraneSpring).toBe(THUMB_CONFIG.membraneSpring);
    expect(el.thumbConfig.rippleWidth).toBe(THUMB_CONFIG.rippleWidth);
    expect(el.resolvedConfig.membraneSpring).toBe(DEFAULT_CONFIG.membraneSpring);
    expect(el.thumbBody!.config.membraneSpring).toBe(THUMB_CONFIG.membraneSpring);

    host.remove();
  });

  test('re-resolves both bodies on an attribute change without rebuilding the thumb', async () => {
    const host = mount('<droplet-slider></droplet-slider>');
    await settle(6);

    const el = host.firstElementChild as DropletSlider;
    const resize = vi.spyOn(el.thumbBody!, 'resize');

    el.setAttribute('quality', 'high');
    el.resolve();

    expect(el.thumbConfig.membraneSpring).toBe(THUMB_CONFIG.membraneSpring);
    expect(resize).not.toHaveBeenCalled();

    resize.mockRestore();
    host.remove();
  });

  test('applies the quality cap to both bodies and reflects the canonical alias', async () => {
    const host = mount('<droplet-slider quality="med"></droplet-slider>');
    await settle(6);

    const el = host.firstElementChild as DropletSlider;

    expect(el.quality).toBe('medium');
    expect(el.getAttribute('quality')).toBe('medium');

    el.quality = 'low';
    await settle();

    expect(el.getAttribute('quality')).toBe('low');
    expect(el.resolvedConfig.samples).toBeLessThanOrEqual(120);
    expect(el.thumbConfig.samples).toBeLessThanOrEqual(120);
    expect(el.thumbBody!.config.samples).toBe(el.thumbConfig.samples);

    host.remove();
  });

  test('replays a value assigned before upgrade', async () => {
    const el = document.createElement('jelly-slider-not-yet') as HTMLElement & { value?: string };
    el.value = '17';
    document.body.appendChild(el);

    customElements.define('jelly-slider-not-yet', class extends DropletSlider {});
    await settle(3);

    const slider = el as unknown as DropletSlider;

    expect(slider.value).toBe('17');
    expect((slider.shadowRoot!.querySelector('input') as HTMLInputElement).value).toBe('17');

    el.remove();
  });

  test('lets a markup value attribute win over a pre-upgrade property', async () => {
    const el = document.createElement('jelly-slider-markup-wins') as HTMLElement & { value?: string };
    el.setAttribute('value', '80');
    el.value = '17';
    document.body.appendChild(el);

    customElements.define('jelly-slider-markup-wins', class extends DropletSlider {});
    await settle(3);

    expect((el as unknown as DropletSlider).value).toBe('80');

    el.remove();
  });

  test('emits nothing for a programmatic value set', async () => {
    const host = mount('<droplet-slider value="10"></droplet-slider>');
    await settle(3);

    const el = host.firstElementChild as DropletSlider;
    const onInput = vi.fn();
    const onChange = vi.fn();

    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);

    el.value = '55';
    el.setAttribute('value', '60');
    await settle();

    expect(onInput).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();

    host.remove();
  });

  test('stays silent for a native change that committed no new value', async () => {
    const host = mount('<droplet-slider value="100"></droplet-slider>');
    await settle();

    const el = host.firstElementChild as DropletSlider;
    const onChange = vi.fn();
    const onInput = vi.fn();

    el.addEventListener('change', onChange);
    el.addEventListener('input', onInput);

    // Firefox fires change for PageUp at max with the value unchanged
    el.input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await settle();

    expect(onChange).not.toHaveBeenCalled();
    expect(onInput).not.toHaveBeenCalled();

    el.input.value = '90';
    el.input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await settle();

    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    host.remove();
  });

  test('emits exactly one input and one change per keyboard step', async () => {
    const host = mount('<droplet-slider value="40" min="0" max="100" step="5"></droplet-slider>');
    await settle(3);

    const el = host.firstElementChild as DropletSlider;
    const onInput = vi.fn();
    const onChange = vi.fn();

    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);

    const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));

    expect(el.value).toBe('45');
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    host.remove();
  });

  test('does not let the hidden input\'s own events escape as duplicates', async () => {
    const host = mount('<droplet-slider value="40"></droplet-slider>');
    await settle(3);

    const el = host.firstElementChild as DropletSlider;
    const onInput = vi.fn();
    const onChange = vi.fn();

    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);

    const input = el.shadowRoot!.querySelector('input') as HTMLInputElement;

    input.value = '55';
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));

    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(el.value).toBe('55');

    host.remove();
  });

  test('emits one input per drag move and one change on release', async () => {
    const host = mount('<droplet-slider value="40"></droplet-slider>');
    await settle(6);

    const el = host.firstElementChild as DropletSlider;
    const onInput = vi.fn();
    const onChange = vi.fn();

    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);

    const track = el.shadowRoot!.querySelector('.track') as HTMLElement;
    const rect  = track.getBoundingClientRect();
    const down  = { bubbles: true, composed: true, pointerId: 7, isPrimary: true, clientY: rect.top + rect.height / 2 };

    track.dispatchEvent(new PointerEvent('pointerdown', { ...down, clientX: rect.left + rect.width * 0.25 }));
    track.dispatchEvent(new PointerEvent('pointermove', { ...down, buttons: 1, clientX: rect.left + rect.width * 0.5 }));
    track.dispatchEvent(new PointerEvent('pointerup',   { ...down, clientX: rect.left + rect.width * 0.5 }));

    expect(onInput).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);

    host.remove();
  });

  test('exposes dragging through :state() and clears it on pointer cancel', async () => {
    const host = mount('<droplet-slider></droplet-slider>');
    await settle(6);

    const el    = host.firstElementChild as DropletSlider;
    const track = el.shadowRoot!.querySelector('.track') as HTMLElement;
    const rect  = track.getBoundingClientRect();
    const base  = { bubbles: true, composed: true, pointerId: 3, isPrimary: true, clientX: rect.left + 10, clientY: rect.top + rect.height / 2 };

    const start = el.value;
    const change = vi.fn();
    const inputs: string[] = [];
    el.addEventListener('change', change);
    el.addEventListener('input', () => inputs.push(el.value));
    const touch = { ...base, pointerType: 'touch' };

    track.dispatchEvent(new PointerEvent('pointerdown', touch));
    expect(el.matches(':state(dragging)')).toBe(true);

    track.dispatchEvent(new PointerEvent('pointercancel', touch));
    expect(inputs).toEqual(['0', start]);
    expect(el.value).toBe(start);
    expect(change).not.toHaveBeenCalled();
    expect(el.matches(':state(dragging)')).toBe(false);

    host.remove();
  });

  test('keeps dragging through a pointerup from a different pointer', async () => {
    const host = mount('<droplet-slider></droplet-slider>');
    await settle(6);

    const el    = host.firstElementChild as DropletSlider;
    const track = el.shadowRoot!.querySelector('.track') as HTMLElement;
    const rect  = track.getBoundingClientRect();

    track.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, composed: true, pointerId: 5, isPrimary: true,
      clientX: rect.left + 10, clientY: rect.top + rect.height / 2,
    }));

    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 99 }));

    expect(el.matches(':state(dragging)')).toBe(true);
    expect(el.dragging).toBe(true);

    host.remove();
  });

  test('ends the drag when pointer capture is lost without a pointerup', async () => {
    const host = mount('<droplet-slider></droplet-slider>');
    await settle(6);

    const el    = host.firstElementChild as DropletSlider;
    const track = el.shadowRoot!.querySelector('.track') as HTMLElement;
    const rect  = track.getBoundingClientRect();

    track.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, composed: true, pointerId: 6, isPrimary: true,
      clientX: rect.left + 10, clientY: rect.top + rect.height / 2,
    }));

    expect(el.dragging).toBe(true);
    const rollback = vi.fn();
    el.addEventListener('input', rollback);

    track.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, composed: true, pointerId: 6 }));

    expect(el.matches(':state(dragging)')).toBe(false);
    expect(el.dragging).toBe(false);
    expect(el.pointerId).toBe(null);
    expect(rollback).toHaveBeenCalledTimes(1);

    // frame() parks only when settled, so a stuck drag flag never ends this loop
    let live = true;

    for (let i = 0; i < 1200 && live; i++) {
      live = el.frame(1 / 60);
    }

    expect(live).toBe(false);

    host.remove();
  });

  test('cancels the drag when the window blurs or the page hides', async () => {
    const host = mount('<droplet-slider value="50"></droplet-slider>');
    await settle(6);

    const el      = host.firstElementChild as DropletSlider;
    const rect    = el.track.getBoundingClientRect();
    const press   = { bubbles: true, composed: true, isPrimary: true, clientX: rect.left, clientY: rect.top + rect.height / 2 };
    const changes = vi.fn();
    el.addEventListener('change', changes);

    el.track.dispatchEvent(new PointerEvent('pointerdown', { ...press, pointerId: 3 }));
    expect(el.value).toBe('0');
    window.dispatchEvent(new Event('blur'));
    expect([el.dragging, el.value, el.gesture.bound]).toEqual([false, '50', false]);

    el.track.dispatchEvent(new PointerEvent('pointerdown', { ...press, pointerId: 4 }));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });

    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      Reflect.deleteProperty(document, 'hidden');
    }

    expect([el.dragging, el.value]).toEqual([false, '50']);
    expect(changes).not.toHaveBeenCalled();

    host.remove();
  });

  test('ignores a second pointer while a drag is in flight', async () => {
    const host = mount('<droplet-slider value="50"></droplet-slider>');
    await settle(6);

    const el    = host.firstElementChild as DropletSlider;
    const track = el.shadowRoot!.querySelector('.track') as HTMLElement;
    const rect  = track.getBoundingClientRect();
    const y     = rect.top + rect.height / 2;

    track.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, composed: true, pointerId: 1, isPrimary: true,
      clientX: rect.left + rect.width * 0.25, clientY: y,
    }));

    const first = el.value;

    track.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, composed: true, pointerId: 2, isPrimary: false,
      clientX: rect.left + rect.width * 0.9, clientY: y,
    }));

    expect(el.pointerId).toBe(1);
    expect(el.value).toBe(first);

    host.remove();
  });

  test('clears dragging state on disconnect', async () => {
    const host = mount('<droplet-slider></droplet-slider>');
    await settle(6);

    const el    = host.firstElementChild as DropletSlider;
    const track = el.shadowRoot!.querySelector('.track') as HTMLElement;
    const rect  = track.getBoundingClientRect();

    track.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, composed: true, pointerId: 4, isPrimary: true,
      clientX: rect.left + 10, clientY: rect.top + rect.height / 2,
    }));

    expect(el.matches(':state(dragging)')).toBe(true);

    host.remove();
    await settle();

    expect(el.matches(':state(dragging)')).toBe(false);
  });

  test('paints the track identically through the extracted painter slot', async () => {
    const host = mount('<droplet-slider value="35"></droplet-slider>');
    await settle(10);

    const el     = host.firstElementChild as DropletSlider;
    const w      = el.cssW;
    const h      = el.cssH;
    const cx     = w / 2;
    const cy     = h / 2;
    const tW     = el.trackW;
    const trackH = el.trackH || el.sizeConfig.track;
    const track  = el.resolveColor(`var(--droplet-track, ${PALETTE['background-neutral']})`);
    const accent = el.resolveColor(`var(--droplet-accent, ${PALETTE['background-accent']})`);

    const direct = offscreen(w, h);
    direct.save();
    direct.beginPath();
    direct.roundRect(cx - tW / 2, cy - trackH / 2, tW, trackH, trackH / 2);
    direct.fillStyle = track;
    direct.fill();
    direct.clip();
    direct.fillStyle = accent;
    direct.fillRect(cx - tW / 2, cy - trackH / 2, el.thumbX + tW / 2, trackH);
    direct.restore();

    const viaSlot = offscreen(w, h);

    el.paintTrackPass(viaSlot);

    const pw = Math.round(w);
    const ph = Math.round(h);
    const a  = direct.getImageData(0, 0, pw, ph).data;
    const b  = viaSlot.getImageData(0, 0, pw, ph).data;

    let painted = 0;
    let diffs   = 0;

    for (let i = 0; i < a.length; i += 4) {
      if ((a[i + 3] ?? 0) > 0) {
        painted++;
      }
    }

    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        diffs++;
      }
    }

    expect(painted).toBeGreaterThan(100);
    expect(diffs).toBe(0);

    host.remove();
  });

  test('isolates a throwing track painter and logs once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    customElements.define('jelly-slider-hostile', class extends DropletSlider {
      calls = 0;

      override paintTrack (): void {
        this.calls++;
        throw new Error('boom');
      }
    });

    const host = mount('<jelly-slider-hostile></jelly-slider-hostile>');
    await settle(8);

    const el = host.firstElementChild as DropletSlider & { calls: number };

    expect(el.calls).toBe(1);
    expect(error).toHaveBeenCalledTimes(1);

    el.frame(16);

    expect(el.calls).toBe(1);
    expect(error).toHaveBeenCalledTimes(1);

    const parent = el.parentElement!;

    el.remove();
    parent.appendChild(el);
    await settle(4);

    expect(el.calls).toBe(2);

    error.mockRestore();
    host.remove();
  });

  test('isolates a track painter that throws only on a lit redraw', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    customElements.define('droplet-slider-hostile-lit', class extends DropletSlider {
      redraws = 0;

      override paintTrack (frame: PainterFrame): void {
        if (frame.ctx.canvas !== this.canvas) {
          this.redraws++;
          throw new Error('boom');
        }

        super.paintTrack(frame);
      }
    });

    setLights([{ kind: 'ambient', intensity: 0.6 }], { flashSafety: false });

    const host = mount('<droplet-slider-hostile-lit style="--droplet-track: rgba(255, 0, 0, 0.4)"></droplet-slider-hostile-lit>');

    try {
      await settle(8);

      const el = host.firstElementChild as DropletSlider & { redraws: number };

      expect(() => el.frame(16)).not.toThrow();
      expect(el.redraws).toBe(1);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      setLights(null, { flashSafety: false });
      error.mockRestore();
      host.remove();
    }
  });

  test('builds the track frame from the real render path', async () => {
    customElements.define('jelly-slider-frame-probe', class extends DropletSlider {
      seen: PainterFrame | null = null;

      override paintTrack (frame: PainterFrame): void {
        this.seen = frame;
        super.paintTrack(frame);
      }
    });

    const host = mount('<jelly-slider-frame-probe value="35"></jelly-slider-frame-probe>');
    await settle(8);

    const el = host.firstElementChild as DropletSlider & { seen: PainterFrame | null };

    el.seen = null;
    el.paintTrackPass();

    expect(el.seen).not.toBeNull();
    expect(el.seen!.width).toBe(el.cssW);
    expect(el.seen!.height).toBe(el.cssH);

    const local = el.body!.projectPoint(el.body!.getSurfacePoints()[0]!);

    expect(el.seen!.points[0]!.x).toBeCloseTo(local.x + el.cssW / 2, 5);
    expect(el.seen!.points[0]!.y).toBeCloseTo(local.y + el.cssH / 2, 5);

    host.remove();
  });

  test('keeps the track pass alive when the surface painter throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    customElements.define('jelly-slider-bad-surface', class extends DropletSlider {
      trackCalls = 0;

      override paintSurface (): void {
        throw new Error('boom');
      }

      override paintTrack (frame: PainterFrame): void {
        this.trackCalls++;
        super.paintTrack(frame);
      }
    });

    const host = mount('<jelly-slider-bad-surface></jelly-slider-bad-surface>');
    await settle(8);

    const el     = host.firstElementChild as DropletSlider & { trackCalls: number };
    const before = el.trackCalls;

    el.frame(1 / 60);

    expect(before).toBeGreaterThan(0);
    expect(el.trackCalls).toBeGreaterThan(before);

    error.mockRestore();
    host.remove();
  });

  test('reveals an operable native range input when there is no 2D context', async () => {
    const original = HTMLCanvasElement.prototype.getContext;

    HTMLCanvasElement.prototype.getContext = function () { return null; } as typeof original;

    const host = mount('<droplet-slider value="40" min="0" max="100" step="5"></droplet-slider>');

    HTMLCanvasElement.prototype.getContext = original;

    const el = host.firstElementChild as DropletSlider;

    await settle(3);

    expect(el.hasAttribute('data-droplet-nocanvas')).toBe(true);

    const input  = el.shadowRoot!.querySelector('input') as HTMLInputElement;
    const styles = getComputedStyle(input);

    expect(styles.opacity).toBe('1');
    expect(styles.pointerEvents).toBe('auto');
    expect(input.tabIndex).toBe(0);

    expect(el.cssW).toBe(0);
    expect(() => { el.applyShape(); el.paintTrackPass(); el.frame(16); }).not.toThrow();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
    expect(el.value).toBe('45');

    host.remove();
  });

});

describe('droplet-slider origin', () => {

  function rgbaOf (color: string): number[] {
    const ctx = offscreen(1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);

    return [...ctx.getImageData(0, 0, 1, 1).data];
  }

  // Offsets from the track center
  async function fillAt (html: string, offsets: number[], dir = 'ltr'): Promise<boolean[]> {
    const host = mount(`<div dir="${dir}">${html}</div>`);
    await settle(30);

    const el     = host.querySelector('droplet-slider') as DropletSlider;
    const ctx    = offscreen(el.cssW, el.cssH);
    const accent = rgbaOf(el.resolveColor(`var(--droplet-accent, ${PALETTE['background-accent']})`));

    el.thumbX = el.thumbTarget;
    el.paintTrackPass(ctx);

    const cy     = Math.floor(el.cssH / 2);
    const result = offsets.map((offset) => {
      const x = Math.floor(el.cssW / 2 + offset * el.travel / 2);
      const p = [...ctx.getImageData(x, cy, 1, 1).data];

      return p.every((channel, i) => Math.abs(channel - (accent[i] ?? 0)) <= 2);
    });

    host.remove();

    return result;
  }

  test('reads start by default and canonicalizes what it accepts', async () => {
    const host = mount('<droplet-slider></droplet-slider>');
    const el   = host.firstElementChild as DropletSlider;

    expect(el.origin).toBe('start');

    for (const [written, read] of [['CENTER', 'center'], [' end ', 'end'], ['0', '0'], ['-0.50', '-0.5'], ['1e2', '100'], ['middle', 'start'], ['', 'start'], ['NaN', 'start']]) {
      el.setAttribute('origin', written!);
      expect(el.origin).toBe(read);
    }

    el.origin = 3;
    expect(el.getAttribute('origin')).toBe('3');

    el.origin = null;
    expect(el.hasAttribute('origin')).toBe(false);

    host.remove();
  });

  test('fills from the middle toward the thumb with origin="center"', async () => {
    const below = await fillAt('<droplet-slider min="-1" max="1" step="0.01" value="-0.5" origin="center"></droplet-slider>', [-0.25, 0.25, -0.9]);

    expect(below).toEqual([true, false, false]);

    const above = await fillAt('<droplet-slider min="-1" max="1" step="0.01" value="0.5" origin="center"></droplet-slider>', [0.25, -0.25, 0.9]);

    expect(above).toEqual([true, false, false]);
  });

  test('fills from a numeric origin in value units', async () => {
    const fills = await fillAt('<droplet-slider min="0" max="100" value="80" origin="40"></droplet-slider>', [0.4, -0.5, 0.9]);

    expect(fills).toEqual([true, false, false]);
  });

  test('pins a numeric origin to min when the span collapses', async () => {
    const equal    = await fillAt('<droplet-slider min="10" max="10" value="10" origin="20"></droplet-slider>', [0.5, 0.9, -0.5]);
    const reversed = await fillAt('<droplet-slider min="10" max="0" value="5" origin="5"></droplet-slider>', [0.5, 0.9, -0.5]);

    expect(equal).toEqual([false, false, false]);
    expect(reversed).toEqual([false, false, false]);
  });

  test('fills from the far edge with origin="end"', async () => {
    const fills = await fillAt('<droplet-slider value="50" origin="end"></droplet-slider>', [0.5, -0.5]);

    expect(fills).toEqual([true, false]);
  });

  test('mirrors a center origin in RTL', async () => {
    const fills = await fillAt('<droplet-slider min="-1" max="1" step="0.01" value="-0.5" origin="center"></droplet-slider>', [0.25, -0.25], 'rtl');

    expect(fills).toEqual([true, false]);
  });

  test('repaints at rest when origin changes', async () => {
    const host = mount('<droplet-slider min="-1" max="1" step="0.01" value="0.5"></droplet-slider>');
    const el   = host.firstElementChild as DropletSlider;

    await settle(30);

    const frame = vi.spyOn(el, 'frame');

    el.origin = 'center';
    await settle(3);

    expect(frame).toHaveBeenCalled();

    host.remove();
  });

  test('replays an origin assigned before upgrade', async () => {
    const el = document.createElement('droplet-slider-origin-replay') as HTMLElement & { origin?: string };
    el.origin = 'center';
    document.body.appendChild(el);

    customElements.define('droplet-slider-origin-replay', class extends DropletSlider {});
    await settle(3);

    expect((el as unknown as DropletSlider).origin).toBe('center');
    expect(el.getAttribute('origin')).toBe('center');

    el.remove();
  });

});

describe('droplet-slider width', () => {

  test('keeps each size\'s default width', async () => {
    const host = mount('<droplet-slider></droplet-slider><droplet-slider size="small"></droplet-slider><droplet-slider size="large"></droplet-slider><droplet-slider size="small" style="--jelly-slider-width: 260px"></droplet-slider>');
    await settle(3);

    const widths = [...host.children].map((el) => el.getBoundingClientRect().width);

    expect(widths).toEqual([240, 200, 300, 260]);

    host.remove();
  });

  test('takes --droplet-slider-width from any ancestor and lays the track out to it', async () => {
    const host = mount('<div style="--droplet-slider-width: 100%; width: 400px"><droplet-slider size="small" value="100"></droplet-slider></div>');
    await settle(30);

    const el = host.querySelector('droplet-slider') as DropletSlider;

    expect(el.getBoundingClientRect().width).toBe(400);
    expect(el.trackW).toBe(400);
    expect(el.thumbTarget).toBeCloseTo((400 - el.sizeConfig.thumb) / 2, 5);

    (host.firstElementChild as HTMLElement).style.width = '300px';
    await settle(30);

    expect(el.trackW).toBe(300);
    expect(el.thumbTarget).toBeCloseTo((300 - el.sizeConfig.thumb) / 2, 5);

    host.remove();
  });

  test('stays harmless narrower than its thumb', async () => {
    const host = mount('<droplet-slider style="--droplet-slider-width: 12px" value="70"></droplet-slider>');
    await settle(10);

    const el = host.firstElementChild as DropletSlider;

    expect(el.travel).toBe(0);
    expect(() => { el.setFromClientX(el.getBoundingClientRect().left + 6); el.frame(16); }).not.toThrow();
    expect(Number.isFinite(Number(el.value))).toBe(true);

    host.remove();
  });

  test('lets a page width rule win over the token', async () => {
    const host = mount('<div style="width: 360px; --droplet-slider-width: 50px"><droplet-slider style="width: 100%"></droplet-slider></div>');
    await settle(3);

    expect(host.querySelector('droplet-slider')!.getBoundingClientRect().width).toBe(360);

    host.remove();
  });

});

test.each(['mouse', 'touch'])('recovers a missed %s pointerup and commits the changed value', async (pointerType) => {
  const host = mount('<droplet-slider value="50"></droplet-slider>');
  const el = host.firstElementChild as DropletSlider;
  await settle(3);

  const changes: string[] = [];
  el.addEventListener('change', () => changes.push(el.value));
  const rect = el.track.getBoundingClientRect();
  const first = { pointerId: 17, pointerType, isPrimary: true, bubbles: true, clientX: rect.left };
  const second = { ...first, pointerId: 18, clientX: rect.right };
  el.track.dispatchEvent(new PointerEvent('pointerdown', first));

  if (pointerType === 'mouse') {
    el.track.dispatchEvent(new PointerEvent('pointermove', { ...first, buttons: 0, clientX: rect.right }));
    expect(el.pointerId).toBeNull();
  }

  el.track.dispatchEvent(new PointerEvent('pointerdown', second));
  expect(changes).toEqual(['0']);
  expect(el.pointerId).toBe(18);
  expect(el.value).toBe('100');
  host.remove();
});

test('commits a missed touch release on a primary press outside the slider', async () => {
  const host = mount('<droplet-slider value="30"></droplet-slider><button>Outside</button>');
  const el = host.firstElementChild as DropletSlider;
  const outside = host.querySelector('button')!;
  await settle(3);

  const changes: string[] = [];
  el.addEventListener('change', () => changes.push(el.value));
  const touch = { pointerId: 17, pointerType: 'touch', isPrimary: true, composed: true, bubbles: true };
  el.track.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: el.track.getBoundingClientRect().left }));
  expect(changes).toEqual([]);
  outside.dispatchEvent(new PointerEvent('pointerdown', { ...touch, pointerId: 18 }));

  expect(changes).toEqual(['0']);
  expect(el.pointerId).toBeNull();
  expect(el.gesture.bound).toBe(false);
  host.remove();
});

test.each(['reset', 'set', 'attribute', 'bounds', 'restore'])('preserves a %s applied during input when the drag ends later', async (action) => {
  const host = mount('<form><droplet-slider value="30"></droplet-slider></form>');
  const form = host.querySelector('form')!;
  const el = form.firstElementChild as DropletSlider;
  await settle(3);

  for (const ending of ['pointercancel', 'pointerup', 'missed']) {
    form.reset();
    el.value = "65";
    const inputs: string[] = [];
    const changes: string[] = [];
    const recordInput = (): void => { inputs.push(el.value); };
    const recordChange = (): void => { changes.push(el.value); };
    el.addEventListener('input', recordInput);
    el.addEventListener('change', recordChange);
    let expected = '';
    el.addEventListener('input', () => {
      if (action === 'reset') { form.reset(); expected = '30'; }
      if (action === 'set') { el.value = "80"; expected = '80'; }
      if (action === 'attribute') { el.setAttribute("value", "85"); expected = '85'; }
      if (action === 'bounds') { el.setAttribute('max', '90'); expected = el.value; }
      if (action === 'restore') { el.formRestore('82'); expected = '82'; }
    }, { once: true });

    const touch = { pointerId: 17, pointerType: 'touch', isPrimary: true, composed: true, bubbles: true };
    el.track.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: el.track.getBoundingClientRect().left }));

    if (ending === 'missed') {
      form.dispatchEvent(new PointerEvent('pointerdown', { ...touch, pointerId: 18 }));
    } else {
      el.track.dispatchEvent(new PointerEvent(ending, touch));
    }

    expect(el.value).toBe(expected);
    expect(inputs).toHaveLength(1);
    expect(changes).toEqual([]);
    expect(el.pointerId).toBeNull();
    el.removeEventListener('input', recordInput);
    el.removeEventListener('change', recordChange);
    el.setAttribute('value', '30');
    el.removeAttribute('max');
  }

  host.remove();
});

test('on glass, the track hands its filled span to the glass paint', async () => {
  const tracks: { from: number; to: number; color: string; left: number; right: number; surface: string }[] = [];
  const paint = vi.spyOn(GlassHost.prototype, 'paint').mockImplementation((input) => {
    if (input.span) tracks.push({ ...input.span, left: input.points.x[0]!, right: input.points.x[1]!, surface: input.surface });
    return false;
  });
  const host = mount('<droplet-slider material="glass" min="0" max="100" value="25"></droplet-slider>');

  await settle(16);

  const track = tracks.at(-1)!;
  expect(track.from).toBeGreaterThanOrEqual(track.left);
  expect(track.to).toBeGreaterThan(track.from);
  expect(track.to).toBeLessThanOrEqual(track.right);
  expect(track.color).not.toBe(track.surface);

  paint.mockRestore();
  host.remove();
});
