import { describe, expect, test } from 'vitest';

import { mount, settle } from '../testing/index.js';
import '../testing/define-all.js';

import { DEFAULT_CONFIG, DropletBody } from '../core/index.js';
import type { DropletConfig } from '../core/index.js';
import { registerPreset, PresetError } from '../presets/index.js';
import type { DropletElement } from '../element/index.js';

import { applyKnobs, KNOBS, readKnob, resolveConfig } from './index.js';
import { dial, motionGain } from './knobs.js';
import { defineCompat } from '../compat/index.js';
import { calmDamping } from '../utilities/index.js';
import type { Knob, Knobs } from './index.js';

const ratio = (config: DropletConfig): number => config.membraneDamping / (2 * Math.sqrt(config.membraneSpring));

describe('feel knobs', () => {

  test('leave the record alone at 0.5', () => {
    const config = { ...DEFAULT_CONFIG };

    applyKnobs(config, Object.fromEntries(KNOBS.map((knob) => [knob, 0.5])));

    expect(config).toEqual(DEFAULT_CONFIG);
  });

  test('drive the liquid wave and resting ripple, with intensity 0 stilling the ripple', () => {
    const liquid = resolveConfig({ feel: 'liquid' }).config;

    expect(liquid.waveSpeed).toBeCloseTo(4457, -1);
    expect(liquid.waveDecay).toBeCloseTo(0.63, 2);
    expect(liquid.idleSpin).toBeCloseTo(0.566, 2);
    expect(liquid.idleRipple).toBeGreaterThan(0);

    for (const feel of ['gel', 'solid', 'goo']) {
      const { config } = resolveConfig({ feel });
      expect([config.pokeWave, config.idleRipple, config.idleFlare, config.idleDrift], feel).toEqual([0, 0, 0, 0]);
    }
    expect([liquid.idleFlare, liquid.idleDrift]).toEqual([0, 0]);

    const plasma = resolveConfig({ feel: 'plasma' }).config;
    const gas    = resolveConfig({ feel: 'gas' }).config;
    expect(plasma.idleSpin).toBeGreaterThan(liquid.idleSpin);
    expect(plasma.waveDecay).toBeGreaterThan(liquid.waveDecay);
    expect(gas.idleSpin).toBeLessThan(liquid.idleSpin);
    expect(gas.waveDecay).toBeLessThan(liquid.waveDecay);
    expect([plasma.idleFlare > 0, plasma.idleDrift, gas.idleFlare, gas.idleDrift > 0]).toEqual([true, 0, 0, true]);
    expect(resolveConfig({ feel: 'plasma', knobs: { intensity: 0 } }).config.idleFlare).toBe(0);
    expect(resolveConfig({ feel: 'gas', knobs: { viscosity: 1 } }).config.idleDrift).toBeLessThan(gas.idleDrift);

    expect(resolveConfig({ feel: 'liquid', knobs: { intensity: 0 } }).config.idleRipple).toBe(0);
    expect(resolveConfig({ feel: 'liquid', knobs: { intensity: 0.25 } }).config.idleRipple).toBeLessThan(liquid.idleRipple);

    const decay = (bounce: number): number => resolveConfig({ feel: 'liquid', knobs: { bounce } }).config.waveDecay;
    expect(decay(0)).toBeLessThan(decay(0.5));
    expect(decay(0.5)).toBeLessThan(decay(1));

    const thick = resolveConfig({ feel: 'liquid', knobs: { viscosity: 1 } }).config;
    expect(thick.waveSpeed).toBeLessThan(liquid.waveSpeed);
    expect(thick.waveDecay).toBeLessThan(liquid.waveDecay);
    expect(resolveConfig({ feel: 'liquid', knobs: { spread: 1 } }).config.waveWidth).toBeGreaterThan(liquid.waveWidth);
  });

  test('keep the damping ratio when viscosity changes the stiffness', () => {
    const thick = { ...DEFAULT_CONFIG };
    const thin  = { ...DEFAULT_CONFIG };

    applyKnobs(thick, { viscosity: 1 });
    applyKnobs(thin, { viscosity: 0 });

    expect(thick.membraneSpring).toBeLessThan(DEFAULT_CONFIG.membraneSpring);
    expect(thin.membraneSpring).toBeGreaterThan(DEFAULT_CONFIG.membraneSpring);
    expect(ratio(thick)).toBeCloseTo(ratio(DEFAULT_CONFIG), 6);
    expect(ratio(thin)).toBeCloseTo(ratio(DEFAULT_CONFIG), 6);
  });

  test('turn bounce into a lower damping ratio and softness into bigger dents', () => {
    const bouncy = { ...DEFAULT_CONFIG };
    const soft   = { ...DEFAULT_CONFIG };

    applyKnobs(bouncy, { bounce: 1 });
    applyKnobs(soft, { softness: 1 });

    expect(ratio(bouncy)).toBeLessThan(ratio(DEFAULT_CONFIG));
    expect(soft.maxBulge).toBeCloseTo(DEFAULT_CONFIG.maxBulge * 2, 6);
    expect(soft.membraneSpring).toBe(DEFAULT_CONFIG.membraneSpring);
  });

  test('leave out-of-range and switched-off profile fields alone at 0.5', () => {
    const config = { ...DEFAULT_CONFIG, membraneSpring: 0, membraneDamping: 17, waveCoupling: 500 };

    expect(applyKnobs(config, { bounce: 0.5, viscosity: 0.5, spread: 0.5 })).toEqual([]);
    expect(config).toMatchObject({ membraneSpring: 0, membraneDamping: 17, waveCoupling: 500 });

    applyKnobs(config, { bounce: 1 });
    expect(config).toMatchObject({ membraneSpring: 0, membraneDamping: 17 });
  });

  test('scale every held depth, inside presses included', () => {
    const config = { ...DEFAULT_CONFIG, insideHeldDepthAmount: 4, holdPressAmount: 2 };

    applyKnobs(config, { depth: 1 });

    expect(config.insideHeldDepthAmount).toBeCloseTo(8, 6);
    expect(config.holdPressAmount).toBeCloseTo(4, 6);
  });

  test('run each dial smoothly down to almost none at 0, gel at 0.5, and as before above it', () => {
    const slope = (v: number): number => (Math.log(dial(v + 1e-6, 2)) - Math.log(dial(v - 1e-6, 2))) / 2e-6;

    expect(dial(0.5, 2)).toBe(1);
    expect(dial(1, 2)).toBe(2);
    expect(dial(0, 2)).toBeCloseTo(0.04, 12);
    expect(slope(0.5)).toBeCloseTo(2 * Math.log(2), 4);
    expect(slope(1e-6)).toBeCloseTo(2 * Math.log(2), 3);
    expect(dial(-1, 2)).toBeCloseTo(0.04, 12);
    expect(dial(Number.NaN, 2)).toBe(1);
    for (let v = 0; v < 0.5; v += 0.01) expect(dial(v + 0.01, 2)).toBeGreaterThan(dial(v, 2));
  });

  test('bring every body motion source to a few percent at intensity 0, and keep viscosity off the press height', () => {
    const peak = (knobs: Knobs, feel: string, stim: (body: DropletBody) => void, hold = 0, idle = 0): number => {
      const body = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...resolveConfig({ feel, knobs }).config } });
      let most = 0;

      stim(body);
      for (let t = 0; t < hold + Math.max(idle, 2); t += 1 / 120) {
        if (hold && t >= hold && body.state.pointerActive) body.release();
        if (idle) body.idle(1 / 120);
        body.update(1 / 120);
        most = Math.max(most, ...body.getSurfacePoints().map((p, i) => Math.hypot(p.x - body.membrane[i]!.x, p.y - body.membrane[i]!.y)));
      }

      return most;
    };
    const sources: Array<[string, string, (body: DropletBody) => void, number, number]> = [
      ['press', 'gel', (body) => body.pressAtLocal(0, 0, 1.12), 0.25, 0],
      ['pop', 'gel', (body) => body.centerPop(1.2), 0, 0],
      ['pulse', 'gel', (body) => body.pulseAt(0, -31, 0.34), 0, 0],
      ['stretch', 'gel', (body) => body.stretchAlong(1, 0, 0.9), 0, 0],
      ['wave', 'gel', (body) => body.wave(-Math.PI / 2, 1), 0, 0],
      ['plasma rest', 'plasma', () => {}, 0, 6],
      ['gas rest', 'gas', () => {}, 0, 6],
    ];

    for (const [name, feel, stim, hold, idle] of sources) {
      expect(peak({ intensity: 0 }, feel, stim, hold, idle), name).toBeLessThan(peak({}, feel, stim, hold, idle) * 0.05);
    }

    const press = (viscosity: number): number => peak({ viscosity }, 'gel', (body) => body.pressAtLocal(0, 0, 1.12), 0.25);
    for (const ends of [0, 1]) expect(Math.abs(press(ends) / press(0.5) - 1)).toBeLessThan(0.1);

    // A held press's steady depth answers to softness and intensity alone; the overshoot on the way is bounce's ring
    const steady = (knobs: Knobs, width: number, height: number, y: number, raw: Partial<DropletConfig> = {}): number => {
      const body = new DropletBody({ width, height, radius: 20, config: { ...resolveConfig({ knobs, raw }).config } });

      body.pressAtLocal(0, y, 1.12);
      for (let t = 0; t < 1.5; t += 1 / 120) body.update(1 / 120);

      return Math.max(...body.getSurfacePoints().map((p, i) => Math.hypot(p.x - body.membrane[i]!.x, p.y - body.membrane[i]!.y)));
    };

    for (const [width, height, y] of [[180, 62, 0], [1456, 888, -384]] as const) {
      const gel = steady({}, width, height, y);

      for (const knobs of [{ viscosity: 0 }, { viscosity: 1 }, { bounce: 0 }, { bounce: 1 }]) {
        expect(Math.abs(steady(knobs, width, height, y) / gel - 1), `${width} wide, ${JSON.stringify(knobs)}`).toBeLessThan(0.05);
      }
    }

    const corner = steady({ softness: 1 }, 180, 62, 0, { pressSize: 4 });
    for (const viscosity of [0, 1]) expect(Math.abs(steady({ softness: 1, viscosity }, 180, 62, 0, { pressSize: 4 }) / corner - 1), `pressSize 4, viscosity ${viscosity}`).toBeLessThan(0.02);

    const rings = (bounce: number): number => {
      const body = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...resolveConfig({ knobs: { bounce } }).config } });
      const at   = body.nearestMembraneIndex(0, -31);
      let count = 0;
      let last  = 0;

      body.pressAtLocal(0, 0, 1.12);
      for (let t = 0; t < 0.3; t += 1 / 120) body.update(1 / 120);
      body.release();
      for (let t = 0; t < 3; t += 1 / 120) {
        body.update(1 / 120);
        const d    = body.getSurfacePoints()[at]!;
        const out  = (d.x - body.membrane[at]!.x) * body.membrane[at]!.nx + (d.y - body.membrane[at]!.y) * body.membrane[at]!.ny;
        const sign = Math.abs(out) < 0.1 ? 0 : Math.sign(out);
        if (sign && last && sign !== last) count += 1;
        if (sign) last = sign;
      }

      return count;
    };

    // An isolated impulse peaks alike at any tempo and ring, which only the peak factor in the impulse law gives
    const kick = (knobs: Knobs): number => {
      const body = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...resolveConfig({ knobs }).config } });
      let most = 0;

      body.pulseAt(0, -31, 0.34);
      for (let t = 0; t < 1; t += 1 / 240) {
        body.update(1 / 240);
        most = Math.max(most, ...body.membrane.map((p) => p.d));
      }

      return most;
    };

    for (const knobs of [{ viscosity: 0 }, { viscosity: 1 }, { bounce: 0 }, { bounce: 1 }]) {
      expect(Math.abs(kick(knobs) / kick({}) - 1), JSON.stringify(knobs)).toBeLessThan(0.12);
    }

    expect(rings(0)).toBe(0);
    expect(rings(0.5)).toBeGreaterThanOrEqual(2);
    expect(rings(1)).toBeGreaterThan(rings(0.5));
    expect(calmDamping(300, 26, 1)).toBe(26);
    expect(calmDamping(300, 26, 0) / (2 * Math.sqrt(300))).toBeCloseTo(1, 6);
  });

  test('sink and tip a press by depth, and leave a jelly-* press flat', () => {
    const deepest = (knobs: Knobs, legacy = false): number => {
      const body = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...resolveConfig({ knobs, legacy }).config } });
      let most = 0;

      body.pressAtLocal(60, 0, 1.12);
      for (let t = 0; t < 0.4; t += 1 / 120) {
        body.update(1 / 120);
        most = Math.max(most, ...body.getSurfacePoints().map((p) => Math.abs(p.z)));
      }

      return most;
    };

    expect(deepest({ depth: 1 })).toBeGreaterThan(deepest({ depth: 0 }) * 10);
    expect(deepest({}, true)).toBe(0);
    expect(resolveConfig({ legacy: true }).config).toEqual(DEFAULT_CONFIG);
  });

  test('read intensity for the motion outside the record, and sanitize what a page passes', () => {
    expect([0, 0.25, 0.5, 1].map(motionGain)).toEqual([dial(0, 2), dial(0.25, 2), 1, 1]);
    expect([null, undefined, Number.NaN].map(motionGain)).toEqual([1, 1, 1]);
    expect(motionGain(-1)).toBe(motionGain(0));

    const bad = { ...DEFAULT_CONFIG };

    applyKnobs(bad, { softness: Number.NaN, intensity: -1, spread: null as unknown as number });
    expect(Object.values(bad).every(Number.isFinite)).toBe(true);
    expect(bad.idleRipple).toBeGreaterThanOrEqual(0);
    expect(bad.maxBulge).toBeCloseTo(DEFAULT_CONFIG.maxBulge * 0.04, 6);
  });

  test('pin the numbers that define each feel', () => {
    const pins: Record<string, Partial<DropletConfig>> = {
      liquid: { pokeWave: 1.008, idleRipple: 0.2227, waveDecay: 0.6298, waveSpeed: 4457, maxBulge: 31.41 },
      goo:    { waveDecay: 0.083, maxBulge: 34.61 },
      plasma: { pokeWave: 1.216, idleFlare: 0.2533, idleRipple: 0.2452, waveDecay: 0.758, maxBulge: 35.88 },
      gas:    { pokeWave: 0.6021, idleRipple: 0.2139, waveDecay: 0.3767, idleDrift: 0.05359, maxBulge: 47.8 },
      solid:  { maxBulge: 6.852, waveDecay: 0.05 },
    };
    const ratios: Record<string, number> = { gel: 0.5, liquid: 0.633, goo: 1.391, plasma: 0.5, gas: 1.288, solid: 1.015 };

    for (const [feel, fields] of Object.entries(pins)) {
      const { config } = resolveConfig({ feel });

      for (const [key, value] of Object.entries(fields)) expect(config[key as keyof DropletConfig] / value!, `${feel} ${key}`).toBeCloseTo(1, 2);
    }
    for (const [feel, value] of Object.entries(ratios)) expect(ratio(resolveConfig({ feel }).config), feel).toBeCloseTo(value, 2);
  });

  test('keep a jelly-* record exactly as Jelly UI had it, a profiled one included, unless a page sets a dial', async () => {
    const thumb = { ...DEFAULT_CONFIG, membraneSpring: 82, membraneDamping: 14, waveCoupling: 170, pressure: 700, volumeCorrection: 0.14, insideLocalBulgeImpulse: 330, rippleWidth: 10 };

    expect(resolveConfig({ legacy: true, knobs: { intensity: 0 } }).config.maxBulge).toBeCloseTo(DEFAULT_CONFIG.maxBulge * 0.04, 6);

    const page = document.implementation.createHTMLDocument('');
    registerPreset('feel', 'gel', { knobs: { depth: 1 } }, { document: page, override: true });
    expect(resolveConfig({ legacy: true, document: page }).config.pressSink, 'a bundle depth opts nothing in').toBe(0);
    expect(resolveConfig({ legacy: true, document: page, knobs: { depth: 1 } }).config.pressSink).toBeGreaterThan(0);

    defineCompat({ strict: false });
    const host = mount('<jelly-button>Old</jelly-button><jelly-switch intensity="0"></jelly-switch><jelly-button feel=" ">Old</jelly-button><jelly-slider></jelly-slider><jelly-range></jelly-range><droplet-slider></droplet-slider><jelly-pagination total="5" page="2"></jelly-pagination>');
    const [button, toggle, unnamed, slider, range, forked, pages] = [...host.children] as Array<DropletElement & { motionGain: number; thumbConfig: DropletConfig; thumbs: DropletBody[] }>;

    await settle(4);
    expect(button!.resolvedConfig).toEqual(DEFAULT_CONFIG);
    expect(button!.motionGain).toBe(1);
    expect(toggle!.motionGain).toBeCloseTo(0.04, 6);
    expect(unnamed!.resolvedConfig).toEqual(DEFAULT_CONFIG);
    expect(slider!.thumbConfig).toEqual(thumb);
    expect(range!.thumbs[0]!.config).toEqual(thumb);
    expect(forked!.thumbConfig.maxBulge).toBeLessThan(DEFAULT_CONFIG.maxBulge);

    const current = pages!.shadowRoot!.querySelector('jelly-button[aria-current]')!;

    expect(getComputedStyle(current).getPropertyValue('--droplet-button-height').trim()).toBe('40px');

    expect([button!.body!.sizeAwareReach, button!.body!.softLimits, button!.body!.tunedRate]).toEqual([false, false, false]);
    button!.setAttribute('feel', 'liquid');
    await settle(2);
    expect([button!.body!.sizeAwareReach, button!.body!.softLimits, button!.body!.tunedRate]).toEqual([true, true, true]);
    button!.removeAttribute('feel');
    await settle(2);
    expect([button!.body!.sizeAwareReach, button!.body!.softLimits, button!.body!.tunedRate]).toEqual([false, false, false]);
    host.remove();
  });

  test('carry tempo, ring, pressSize, and reach as settings over the feel and the dials', () => {
    const plasma = resolveConfig({ feel: 'plasma' }).config;
    const { config } = resolveConfig({ feel: 'plasma', knobs: { bounce: 1 }, raw: { ring: 0.7, pressSize: 2, reach: 0.5, tempo: 0.5 } });

    expect(ratio(config)).toBeCloseTo(0.7, 6);
    expect(config.maxBulge).toBeCloseTo(resolveConfig({ feel: 'plasma', knobs: { bounce: 1 } }).config.maxBulge * 2, 6);
    expect(config.rippleWidth).toBeCloseTo(plasma.rippleWidth * 0.5, 6);

    const ringed = (bounce: number, knobs: Knobs = {}): number => {
      const { insideLocalBulgeImpulse, idleRipple } = resolveConfig({ feel: 'liquid', knobs: { ...knobs, bounce }, raw: { ring: 0.7 } }).config;

      return insideLocalBulgeImpulse * idleRipple;
    };
    const hot = { softness: 1, intensity: 1, viscosity: 0 };
    expect(ringed(0) / ringed(1)).toBeCloseTo(1, 6);
    expect(ringed(0, hot) / ringed(1, hot), 'through the bounds at the hot corner').toBeCloseTo(1, 6);
    expect(resolveConfig({ raw: { membraneSpring: 0, pressSize: 2 } }).config.insideLocalHoldBulgeForce).toBeCloseTo(DEFAULT_CONFIG.insideLocalHoldBulgeForce * 2, 6);
    expect(resolveConfig({ feel: 'liquid', raw: { ring: 0.7, insideLocalBulgeImpulse: 500 } }).config.idleRipple, 'a pinned impulse').toBe(resolveConfig({ feel: 'liquid' }).config.idleRipple);

    registerPreset('feel', 'test-held', { insideLocalHoldBulgeForce: 300 }, { override: true });
    const held = (knobs: Knobs, pressSize = 1): number => resolveConfig({ feel: 'test-held', knobs, raw: { pressSize } }).config.insideLocalHoldBulgeForce;
    expect(held({ viscosity: 0.501 }) / held({})).toBeGreaterThan(0.99);
    expect(held({}, 0.99) / held({})).toBeCloseTo(0.99, 6);

    const slow = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...plasma, tempo: 0.5 } });
    const fast = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...plasma } });

    for (const body of [slow, fast]) body.pressAtLocal(30, 0, 1.12);
    slow.update(0.2);
    fast.update(0.1);
    expect(slow.membrane.map((p) => p.d)).toEqual(fast.membrane.map((p) => p.d));
  });

  test('read attribute text as a clamped 0–1 number or nothing', () => {
    expect(readKnob('0.25')).toBe(0.25);
    expect(readKnob('7')).toBe(1);
    expect(readKnob('-1')).toBe(0);
    expect(readKnob('soft')).toBe(null);
    expect(readKnob('')).toBe(null);
    expect(readKnob(null)).toBe(null);
  });

});

describe('knobs in the resolver', () => {

  test('apply a preset bundle, let element knobs beat it, and let raw config beat both', () => {
    registerPreset('feel', 'test-knobby', { knobs: { softness: 1 } }, { override: true });

    const preset  = resolveConfig({ feel: 'test-knobby' });
    const element = resolveConfig({ feel: 'test-knobby', knobs: { softness: 0.5 } });
    const raw     = resolveConfig({ feel: 'test-knobby', raw: { maxBulge: 3 } });

    expect(preset.config.maxBulge).toBeCloseTo(DEFAULT_CONFIG.maxBulge * 2, 6);
    expect(preset.provenance.maxBulge).toBe('knob');
    expect(element.config.maxBulge).toBe(DEFAULT_CONFIG.maxBulge);
    expect(raw.config.maxBulge).toBe(3);
    expect(raw.provenance.maxBulge).toBe('raw');
  });

  test('ship the states of matter as knob bundles that change the physics', () => {
    for (const feel of ['solid', 'liquid', 'goo', 'plasma', 'gas']) {
      const resolved = resolveConfig({ feel });

      expect(resolved.feel).toBe(feel);
      expect(resolved.config).not.toEqual(DEFAULT_CONFIG);
    }

    expect(resolveConfig({ feel: 'gas' }).config.maxBulge).toBeGreaterThan(resolveConfig({ feel: 'solid' }).config.maxBulge);
  });

  test('reject a knob bundle with unknown dials or values off the scale', () => {
    expect(() => registerPreset('feel', 'bad-knobs', { knobs: { wobble: 0.5 } })).toThrow(PresetError);
    expect(() => registerPreset('feel', 'bad-range', { knobs: { softness: 2 } })).toThrow(PresetError);
  });

  test('reach a control through attributes and properties, live', async () => {
    const host = mount('<droplet-button softness="1">Soft</droplet-button>');
    const el   = host.firstElementChild as DropletElement & { softness: number | null; bounce: number | null };

    await settle(4);

    expect(el.softness).toBe(1);
    expect(el.resolvedConfig.maxBulge).toBeCloseTo(resolveConfig({ knobs: { softness: 1 } }).config.maxBulge, 6);
    expect(el.resolvedConfig.maxBulge).toBeCloseTo(resolveConfig({}).config.maxBulge * 2, 6);

    el.softness = null;
    el.bounce   = 0.9;

    expect(el.hasAttribute('softness')).toBe(false);
    expect(el.resolvedConfig.maxBulge).toBeCloseTo(resolveConfig({ knobs: { bounce: 0.9 } }).config.maxBulge, 6);
    expect(ratio(el.resolvedConfig)).toBeLessThan(ratio(resolveConfig({}).config));

    host.remove();
  });

});

// Every knob pair at both extremes stays finite through a press and a rim wave, then settles
describe('knob stability sweep', () => {

  const pairs: Array<[Knob, Knob]> = [];

  for (let i = 0; i < KNOBS.length; i++) {
    for (let j = i + 1; j < KNOBS.length; j++) pairs.push([KNOBS[i]!, KNOBS[j]!]);
  }

  const settles = (knobs: Knobs, dt: number, raw: Partial<DropletConfig> = {}): { rescued: boolean; rested: boolean } => {
    const { config }     = resolveConfig({ knobs, raw });
    const body           = new DropletBody({ width: 200, height: 60, radius: 30, config: { ...config } });
    const recover        = body.recoverIfUnstable.bind(body);

    let rescued = false;

    body.recoverIfUnstable = () => {
      rescued ||= body.membrane.some((p) => !Number.isFinite(p.d) || !Number.isFinite(p.v) || Math.abs(p.d) > 500)
        || (body.waveD?.some((w) => !Number.isFinite(w) || Math.abs(w) > 500) ?? false);
      recover();
    };

    body.pressAtLocal(30, 0, 1.12);

    for (let t = 0; t < 0.3; t += dt) body.update(dt);

    body.release();
    body.centerPop(1.2);
    body.wave(-Math.PI / 2, 1.5);

    let rested = false;

    for (let t = 0; t < 12; t += dt) {
      body.update(dt);

      if (body.isResting()) {
        rested = true;
        break;
      }
    }

    return { rescued, rested };
  };

  test.each(pairs)('%s × %s', (a, b) => {
    for (const [va, vb] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
      for (const dt of [1 / 240, 1 / 60, 1 / 30]) {
        const { rescued, rested } = settles({ [a]: va, [b]: vb }, dt);

        expect(rescued, `${a}=${va} ${b}=${vb} at ${Math.round(1 / dt)} Hz went unstable`).toBe(false);
        expect(rested, `${a}=${va} ${b}=${vb} at ${Math.round(1 / dt)} Hz never settled`).toBe(true);
      }
    }
  });

  test('every corner of softness, intensity, viscosity, and bounce together, at both ends of spread and pressSize', () => {
    for (let mask = 0; mask < 64; mask++) {
      const knobs: Knobs = { softness: mask & 1, intensity: (mask >> 1) & 1, viscosity: (mask >> 2) & 1, bounce: (mask >> 3) & 1, spread: (mask >> 4) & 1 };
      const raw = { pressSize: mask & 32 ? 4 : 1 };

      for (const dt of [1 / 60, 1 / 30]) {
        const { rescued, rested } = settles(knobs, dt, raw);

        expect(rescued, `${JSON.stringify({ ...knobs, ...raw })} at ${Math.round(1 / dt)} Hz went unstable`).toBe(false);
        expect(rested, `${JSON.stringify({ ...knobs, ...raw })} at ${Math.round(1 / dt)} Hz never settled`).toBe(true);
      }
    }
  });

});
