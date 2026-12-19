import { expect, test } from 'vitest';

import { DropletBody, traceSmoothPath } from './body.js';
import { DEFAULT_CONFIG } from './config.js';
import { applyKnobs } from '../resolve/knobs.js';
import { resolveConfig } from '../resolve/index.js';

const normalsOf = (body: DropletBody): Array<[number, number]> =>
  body.membrane.map((point) => [point.nx, point.ny]);

const holdPress = (body: DropletBody, x: number, y: number, frames = 30): DropletBody => {
  body.pressAtLocal(x, y);
  for (let i = 0; i < frames; i++) body.update(1 / 60);
  return body;
};

const peakDisplacement = (body: DropletBody): number =>
  Math.max(...body.getSurfacePoints().map((s, i) => Math.hypot(s.x - body.membrane[i]!.x, s.y - body.membrane[i]!.y)));

test('size-aware reach deepens a press inside a big body and leaves a 64 px body at reach 1', () => {
  const big = { width: 1170, height: 460 };
  const fixed = new DropletBody(big);
  fixed.mode = 'jelly';

  expect(new DropletBody(big).reach).toBe(6);
  expect(fixed.reach).toBe(1);
  expect(peakDisplacement(holdPress(new DropletBody(big), 0, 0))).toBeGreaterThan(peakDisplacement(holdPress(fixed, 0, 0)) * 10);

  const small = { width: 160, height: 64 };
  expect(new DropletBody(small).reach).toBe(1);

  const peak = (hz: number, mode: 'droplet' | 'jelly'): number => {
    const body = new DropletBody({ width: 180, height: 62, radius: 20, config: { ...resolveConfig({ feel: 'plasma' }).config, pokeWave: 0 } });
    let most = 0;

    body.mode = mode;
    body.pressAtLocal(0, 0, 1.12);
    for (let t = 0; t < 0.6; t += 1 / hz) {
      if (t >= 0.3 && body.state.pointerActive) body.release();
      body.update(1 / hz);
      most = Math.max(most, peakDisplacement(body));
    }

    return most;
  };

  expect(Math.abs(peak(60, 'droplet') / peak(240, 'droplet') - 1), 'a 60 Hz display converges on 240 Hz').toBeLessThan(0.07);
  expect(Math.abs(peak(30, 'droplet') / peak(240, 'droplet') - 1), 'late frames stretch their steps and stay close').toBeLessThan(0.07);
  expect(Math.abs(peak(60, 'jelly') / peak(240, 'jelly') - 1), 'Jelly UI stepping stays rate-bound').toBeGreaterThan(0.15);

  const substeps = (dt: number, tempo = 1, mode: 'droplet' | 'jelly' = 'droplet'): number => {
    const body = new DropletBody({ ...small, config: { tempo } });
    const step = body.updateMembrane.bind(body);
    let count  = 0;

    body.mode = mode;
    body.updateMembrane = (h) => { count++; step(h); };
    body.update(dt);

    return count;
  };

  expect([1 / 240, 1 / 144, 1 / 60, 1 / 30, 0.033, 1].map((dt) => substeps(dt)), 'a late frame costs no more than a 60 Hz one').toEqual([1, 2, 4, 4, 4, 6]);
  expect([substeps(1 / 60, 4), substeps(1 / 30, 4), substeps(1 / 30, 0.1)]).toEqual([16, 16, 1]);
  expect([1 / 60, 1 / 30].map((dt) => substeps(dt, 1, 'jelly'))).toEqual([1, 2]);

  const wake = new DropletBody(small);
  const start = performance.now();

  for (const dt of [1, Number.POSITIVE_INFINITY, Number.NaN, -1]) wake.update(dt);
  expect(performance.now() - start, 'a tab wake does bounded work').toBeLessThan(200);
  expect(wake.membrane.every((p) => Number.isFinite(p.d))).toBe(true);
});

test('past maxBulge a soft body keeps its curve where the hard clamp pins a flat run', () => {
  const config = { ...DEFAULT_CONFIG };
  applyKnobs(config, { softness: 1, intensity: 1, bounce: 1, viscosity: 0, spread: 1, depth: 1 });
  // Pushes past it, since the dials raise the cap with the push
  config.maxBulge = 30;

  const flatRun = (body: DropletBody): number => {
    let run = 1;
    let longest = 1;

    body.membrane.forEach((p, i, ring) => {
      run = i > 0 && p.d > 1 && Math.abs(p.d - ring[i - 1]!.d) < 1e-9 ? run + 1 : 1;
      longest = Math.max(longest, run);
    });

    return longest;
  };

  const soft = new DropletBody({ width: 1170, height: 460, config: { ...config } });
  const hard = new DropletBody({ width: 1170, height: 460, config: { ...config } });
  hard.mode = 'jelly';

  let hardRun = 0;
  let softRun = 0;
  let softPeak = 0;

  for (let frame = 0; frame < 90; frame++) {
    for (const body of [soft, hard]) {
      if (frame % 4 === 0) body.pressAtLocal(490, 138, 1.12);
      if (frame % 4 === 2) body.release();
      body.update(1 / 60);
    }

    hardRun = Math.max(hardRun, flatRun(hard));
    softRun = Math.max(softRun, flatRun(soft));
    softPeak = Math.max(softPeak, ...soft.membrane.map((p) => p.d));
  }

  expect(hardRun).toBeGreaterThan(4);
  expect(softRun).toBeLessThan(3);
  expect(softPeak).toBeGreaterThan(config.maxBulge);
  expect(softPeak).toBeLessThan(config.maxBulge * 1.5);
});

test('membrane sampling rejects non-finite counts and clamps undersized counts', () => {
  const fallback = new DropletBody({ width: 100, height: 40, config: { samples: Infinity } });
  const clamped = new DropletBody({ width: 100, height: 40, config: { samples: 0 } });
  const fractional = new DropletBody({ width: 100, height: 40, config: { samples: 4.2 } });

  expect(fallback.membrane).toHaveLength(DEFAULT_CONFIG.samples);
  expect(clamped.membrane).toHaveLength(4);
  expect(fractional.membrane).toHaveLength(5);
});

test('tracing an empty path clears any path already on the context', () => {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;

  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(0, 10);
  context.lineTo(20, 10);
  expect(context.isPointInStroke(10, 10)).toBe(true);

  traceSmoothPath(context, []);
  expect(context.isPointInStroke(10, 10)).toBe(false);
});

test('normalBlendPasses changes the membrane normals when overridden', () => {
  const base = { width: 120, height: 40, radius: 20 };
  const smooth = new DropletBody({ ...base, config: { normalBlendPasses: 6 } });
  const raw = new DropletBody({ ...base, config: { normalBlendPasses: 0 } });

  const differs = smooth.membrane.some((p, i) => {
    const q = raw.membrane[i]!;
    return Math.abs(p.nx - q.nx) > 1e-6 || Math.abs(p.ny - q.ny) > 1e-6;
  });

  expect(differs).toBe(true);
});

test('normalBlendPasses clamps to the 0-6 safety bound at the constructor', () => {
  const base = { width: 100, height: 40, radius: 18 };
  const high   = new DropletBody({ ...base, config: { normalBlendPasses: 99 } });
  const capped = new DropletBody({ ...base, config: { normalBlendPasses: 6 } });
  const low    = new DropletBody({ ...base, config: { normalBlendPasses: -3 } });
  const zero   = new DropletBody({ ...base, config: { normalBlendPasses: 0 } });
  const bogus  = new DropletBody({ ...base, config: { normalBlendPasses: Number.NaN } });
  const fallback = new DropletBody({ ...base, config: { normalBlendPasses: DEFAULT_CONFIG.normalBlendPasses } });

  expect(high.config.normalBlendPasses).toBe(6);
  expect(low.config.normalBlendPasses).toBe(0);
  expect(bogus.config.normalBlendPasses).toBe(DEFAULT_CONFIG.normalBlendPasses);

  expect(normalsOf(high)).toEqual(normalsOf(capped));
  expect(normalsOf(low)).toEqual(normalsOf(zero));
  expect(normalsOf(bogus)).toEqual(normalsOf(fallback));
});

test('resize mid-press measures the rest outline, and a 0 px body stays finite', () => {
  const held = new DropletBody({ width: 100, height: 40 });
  held.pressAtLocal(10, 0);
  for (let i = 0; i < 30; i++) held.update(1 / 60);
  held.resize(120, 50);
  expect(held.baseArea).toBeCloseTo(new DropletBody({ width: 120, height: 50 }).baseArea, 6);

  const collapsed = new DropletBody({ width: 0, height: 0 });
  collapsed.pressAtLocal(0, 0);
  collapsed.update(1 / 60);
  expect(collapsed.getSurfacePoints().every((p) => Number.isFinite(p.x) && Number.isFinite(p.z))).toBe(true);

  collapsed.state.tiltX = Number.NaN;
  collapsed.recoverIfUnstable();
  expect(collapsed.state.tiltX).toBe(0);
});

test('resize keeps the 0-6 safety bound after config is mutated directly', () => {
  const base = { width: 100, height: 40, radius: 18 };
  const mutated = new DropletBody({ ...base, config: { normalBlendPasses: 2 } });
  const bounded = new DropletBody({ ...base, config: { normalBlendPasses: 6 } });

  mutated.config.normalBlendPasses = 99;
  mutated.resize(140, 50, 20);
  bounded.resize(140, 50, 20);

  expect(mutated.config.normalBlendPasses).toBe(6);
  expect(normalsOf(mutated)).toEqual(normalsOf(bounded));
});

const ringSeries = (body: DropletBody, at: number[], seconds: number, dt = 1 / 240): number[][] => {
  const series = at.map(() => [] as number[]);
  for (let t = 0; t < seconds; t += dt) {
    body.update(dt);
    at.forEach((index, k) => series[k]!.push(body.waveAt(index)));
  }
  return series;
};

const peakTimes = (series: number[], floor: number, dt = 1 / 240): number[] =>
  series.flatMap((v, i) => (i > 0 && v > floor && v >= series[i - 1]! && v > (series[i + 1] ?? -Infinity) ? [i * dt] : []));

test('a rim wave keeps waveSpeed on a big rim, laps a short rim in sqrt(rim) time, meets opposite, and rebounds home', () => {
  const config = { waveSpeed: 3000, waveDecay: 0.6 };
  const runs = [[22, 22, 11], [420, 200, 22], [1360, 800, 22]].map(([width, height, radius]) => {
    const body = new DropletBody({ width: width!, height: height!, radius, config });
    const n = body.membrane.length;
    const origin = body.nearestMembraneIndex(0, -height! / 2);

    body.wave(-Math.PI / 2, 1);
    const expected = 3000 * Math.min(1, Math.sqrt(body.rim.perimeter / 4096));
    const [home, quarter, opposite] = ringSeries(body, [origin, (origin + n / 4) % n, (origin + n / 2) % n], 1.6 * body.rim.perimeter / expected);
    const meet = peakTimes(opposite!, 0.1)[0]!;
    const back = peakTimes(home!, 0.1).find((t) => t > meet)!;

    expect(back).toBeCloseTo(2 * meet, 1);
    expect(Math.max(...home!.slice(Math.round(meet * 240)))).toBeLessThan(Math.max(...home!));
    expect(Math.abs(body.rim.perimeter / 2 / meet / expected - 1)).toBeLessThan(0.12);

    return { meet, front: Math.max(...quarter!) };
  });

  expect(runs[0]!.front).toBeGreaterThan(1);
  expect(runs[0]!.meet).toBeGreaterThan(4 / 60);
});

test('bounce sets how many times a wave rebounds, and every wave lets the body sleep at its rest outline', () => {
  const rebounds = [0.1, 0.5, 0.9].map((bounce) => {
    const config = { ...DEFAULT_CONFIG };
    applyKnobs(config, { bounce });
    const body = new DropletBody({ width: 900, height: 500, radius: 22, config });
    const origin = body.nearestMembraneIndex(0, -250);

    body.wave(-Math.PI / 2, 1);
    const [home] = ringSeries(body, [origin], 12);
    const first = Math.max(...home!);

    expect(body.waveActive).toBe(false);
    expect(body.isResting()).toBe(true);
    expect(body.getSurfacePoints().every((p, i) => Math.hypot(p.x - body.membrane[i]!.x, p.y - body.membrane[i]!.y) < 0.2)).toBe(true);

    return peakTimes(home!, first * 0.1).length;
  });

  expect(rebounds[0]).toBeLessThan(rebounds[1]!);
  expect(rebounds[1]).toBeLessThan(rebounds[2]!);
  expect(rebounds[2]).toBeGreaterThanOrEqual(3);
});

test('a wave rides through resizes without gaining energy, keeps its timing, and stops on a zero-size rim', () => {
  const config = { waveDecay: 0.6 };
  const peak = (body: DropletBody): number => Math.max(...body.rim.d!.map(Math.abs));
  // Displacement slope and velocity in lap units, which a correct re-map carries unchanged
  const energy = (body: DropletBody): number => {
    const w = body.rim.d!, v = body.rim.v!, n = w.length, lap = body.rim.perimeter / body.rim.travel;
    return w.reduce((sum, value, i) => sum + (n * (w[(i + 1) % n]! - value)) ** 2 + (v[i]! * lap) ** 2, 0) / n;
  };

  const eased = new DropletBody({ width: 600, height: 300, radius: 22, config });
  const counts = new Set<number>();
  let gained = -Infinity;

  eased.wave(-Math.PI / 2, 1);
  eased.update(1 / 60);
  for (let frame = 0; frame < 90; frame++) {
    const before = energy(eased);

    // Out to 360×300 and back, which changes the ring's sample count
    eased.resize(600 - 240 * Math.sin(frame / 90 * Math.PI), 300, 22);
    gained = Math.max(gained, energy(eased) / before);
    counts.add(eased.rim.d!.length);
    eased.update(1 / 60);
  }

  expect(eased.waveActive).toBe(true);
  expect(counts.size).toBeGreaterThan(1);
  expect(gained).toBeLessThan(1.02);
  expect(Math.abs(eased.rim.d!.reduce((a, b) => a + b, 0))).toBeLessThan(1e-9 * eased.rim.d!.length);

  const jittered = new DropletBody({ width: 600, height: 300, radius: 22, config });
  const twin = new DropletBody({ width: 600, height: 300, radius: 22, config });
  const n = twin.membrane.length;
  const home = twin.nearestMembraneIndex(0, -150);
  const series = [jittered, twin].map(() => ({ home: [] as number[], opposite: [] as number[] }));
  let excess = -Infinity;

  for (const body of [jittered, twin]) body.wave(-Math.PI / 2, 1);
  for (let frame = 0; frame < 120; frame++) {
    jittered.resize(600 + Math.sin(frame * 0.7), 300, 22);
    [jittered, twin].forEach((body, k) => {
      body.update(1 / 60);
      series[k]!.home.push(body.waveAt(home));
      series[k]!.opposite.push(body.waveAt((home + n / 2) % n));
    });
    excess = Math.max(excess, peak(jittered) - peak(twin) * 1.02);
  }

  const timing = series.map(({ home: h, opposite: o }) => {
    const meet = peakTimes(o, 0.1, 1 / 60)[0]!;
    return [meet, peakTimes(h, 0.1, 1 / 60).find((t) => t > meet)!];
  });

  expect(excess).toBeLessThanOrEqual(0);
  expect(Math.abs(timing[0]![0]! - timing[1]![0]!)).toBeLessThanOrEqual(1 / 60);
  expect(Math.abs(timing[0]![1]! - timing[1]![1]!)).toBeLessThanOrEqual(1 / 60);

  eased.resize(0, 0, 0);
  expect(eased.waveActive).toBe(false);
});

test('a plasma card stays bounded over a minute of 8 ms and 4 ms frames, a wave survives a speed that flips with them, and paint blends its steps', () => {
  const peakOf = (b: DropletBody): number => b.membrane.reduce((most, _, i) => Math.max(most, Math.abs(b.waveAt(i))), 0);
  const body = new DropletBody({ width: 1440, height: 820, radius: 44, config: resolveConfig({ feel: 'plasma' }).config });
  let plasmaPeak = 0;

  Object.assign(body.idleMotion, { random: 7, phase: 0.25, clock: 1.75 });
  for (let frame = 0; frame < 9600; frame++) {
    const dt = frame % 2 ? 1 / 240 : 1 / 120;

    body.update(dt);
    body.idle(dt);
    plasmaPeak = Math.max(plasmaPeak, peakOf(body));
  }

  expect(plasmaPeak).toBeGreaterThan(1);
  expect(plasmaPeak).toBeLessThan(20);

  // A viscosity drag swaps the speed under a wave in flight, frame by frame
  const dragged = new DropletBody({ width: 1500, height: 750, radius: 40, config: { waveDecay: 0.95, waveSpeed: 3000 } });
  let dragPeak = 0;

  dragged.wave(-Math.PI / 2, 1);
  for (let frame = 0; frame < 240; frame++) {
    dragged.config.waveSpeed = frame % 2 ? 6000 : 3000;
    dragged.rim.update(frame % 2 ? 0.0025 : 0.005);
    dragPeak = Math.max(dragPeak, peakOf(dragged));
  }

  expect(dragged.waveActive).toBe(true);
  expect(dragPeak).toBeGreaterThan(5);
  expect(dragPeak).toBeLessThan(40);

  // Half a step with no step taken paints halfway between the last two fields
  const step = 0.8 * (dragged.rim.perimeter / dragged.rim.d!.length) / dragged.rim.travel;
  dragged.rim.clock = 0;
  dragged.rim.update(step / 2);
  const [was, now] = [dragged.rim.prev![0]!, dragged.rim.d![0]!];

  expect(Math.abs(now - was)).toBeGreaterThan(1e-3);
  expect(dragged.waveAt(0)).toBeCloseTo((was + now) / 2, 9);
});

test('plasma flares on a replayable, staggered schedule, and gas drifts both ways without leaving center', () => {
  const plasma = resolveConfig({ feel: 'plasma' }).config;
  const gas = resolveConfig({ feel: 'gas' }).config;
  const flareTimes = (seed: number, config = plasma): number[] => {
    const body = new DropletBody({ width: 600, height: 300, config });
    const sumV = (): number => body.membrane.reduce((sum, p) => sum + p.v, 0);
    const times: number[] = [];
    let tick = 0;
    body.idleMotion.random = seed;
    for (let frame = 0; frame < 60 * 40; frame++) {
      const before = body.idleMotion.flareNext;
      const v = sumV();
      body.idle(1 / 60);
      const gain = sumV() - v;
      if (before !== 0 && body.idleMotion.flareNext !== before) {
        // The burst lands on top of that tick's ripple impulses
        times.push(frame);
        expect(gain).toBeGreaterThan(tick * 1.3);
        expect(body.rim.launches.length).toBeGreaterThan(0);
      } else if (gain !== 0) {
        tick = gain;
      }
      body.update(1 / 60);
      if (config.idleFlare === 0) expect(body.waveActive).toBe(false);
    }
    return times;
  };

  expect(flareTimes(7)).toEqual(flareTimes(7));
  expect(flareTimes(7).length).toBeGreaterThan(2);
  expect(flareTimes(8)).not.toEqual(flareTimes(7));
  expect(flareTimes(7, { ...plasma, idleFlare: 0 })).toEqual([]);

  const body = new DropletBody({ width: 600, height: 300, config: gas });
  let previous = body.idleMotion.phase;
  const headings = new Set<number>();
  let centroid = 0;
  for (let frame = 0; frame < 60 * 40; frame++) {
    body.idle(1 / 60);
    body.update(1 / 60);
    const step = (body.idleMotion.phase - previous + 1.5) % 1 - 0.5;
    if (Math.abs(step) > 1e-9) headings.add(Math.sign(step));
    previous = body.idleMotion.phase;
    const surface = body.getSurfacePoints();
    centroid = Math.max(centroid, Math.hypot(...['x', 'y'].map((axis) => surface.reduce((sum, p) => sum + p[axis as 'x' | 'y'], 0) / surface.length)));
  }
  expect(headings.size).toBe(2);
  expect(centroid).toBeLessThan(1);
  expect(body.waveActive).toBe(false);

  const rising = new DropletBody({ width: 600, height: 300, config: { ...plasma, waveDecay: 0.05, idleFlareRise: 60, idleFlareGapMin: 0.5, idleFlareGapMax: 0.5 } });
  const tick = rising.idleMotion.tick.bind(rising.idleMotion);
  let ticks = 0;
  rising.idleMotion.tick = (...args): void => { ticks += 1; tick(...args); };
  const run = (done: () => boolean): boolean => {
    for (let frame = 0; frame < 60 * 20 && !done(); frame++) {
      rising.idle(1 / 60);
      rising.update(1 / 60);
    }
    return done();
  };

  rising.idle(1 / 60);
  expect(ticks).toBe(1);
  expect(run(() => rising.idleMotion.flareRamp !== null)).toBe(true);
  rising.wave(0, 0.2);
  expect(run(() => !rising.waveActive)).toBe(true);
  expect(rising.idleMotion.flareRamp).not.toBeNull();
  rising.config.idleFlare = 0;
  expect(run(() => rising.idleMotion.flareRamp === null)).toBe(true);
});

test('a burst of waves stays under the bulge limit, and the resting ripple needs a gain', () => {
  const body = new DropletBody({ width: 600, height: 300, config: { idleRipple: 0.2 } });

  for (let i = 0; i < 12; i++) {
    body.wave(i, 3);
    body.update(1 / 60);
  }
  let peak = 0;
  for (let i = 0; i < 60; i++) {
    body.update(1 / 60);
    for (let k = 0; k < body.membrane.length; k++) peak = Math.max(peak, Math.abs(body.waveAt(k)));
  }
  expect(peak).toBeLessThan(body.config.maxBulge * 1.05);

  const still = new DropletBody({ width: 600, height: 300, config: { idleRipple: 0 } });
  const rippling = new DropletBody({ width: 600, height: 300, config: { idleRipple: 0.2 } });
  for (let i = 0; i < 120; i++) {
    for (const b of [still, rippling]) {
      b.idle(1 / 60);
      b.update(1 / 60);
    }
  }
  expect(still.isResting()).toBe(true);
  expect(rippling.isResting()).toBe(false);
});

test('a body switched to jelly rebuilds a circular-cornered rest, and its rim wave measures that ring', () => {
  const body = new DropletBody({ width: 180, height: 64, radius: 20 });
  const smooth = body.rim.perimeter;

  body.mode = 'jelly';

  let length = 0;

  for (let i = 0; i < body.membrane.length; i++) {
    const a = body.membrane[i]!;
    const b = body.membrane[(i + 1) % body.membrane.length]!;

    length += Math.hypot(b.x - a.x, b.y - a.y);
    expect(Math.abs(body.sdf(a.x, a.y))).toBeLessThan(0.01);
  }

  expect(body.smoothing).toBe(0);
  expect(body.rim.perimeter).toBeCloseTo(length, 9);
  expect(body.rim.perimeter).toBeGreaterThan(smooth);
});

test('a body at an exact rest skips its step, and its motion stays bit-identical to one that steps every frame', () => {
  class Stepping extends DropletBody {
    override restsExactly (): boolean { return false; }
  }

  const config = { ...resolveConfig({ feel: 'liquid' }).config };
  const fast = new DropletBody({ width: 62, height: 34, radius: 17, config });
  const full = new Stepping({ width: 62, height: 34, radius: 17, config });

  Object.assign(full.idleMotion, { ...fast.idleMotion, host: full });
  const values = (body: DropletBody): unknown[] => [...Object.values(body.state), ...body.membrane.flatMap((p) => [p.d, p.v, p.z, p.zv]), body.stepCount];
  const same = (): boolean => { const other = values(full); return values(fast).every((value, i) => Object.is(value, other[i])); };
  const dts = [1 / 165, 1 / 60, 1 / 240, 0.033, 0, 1 / 120];
  const membrane = fast.updateMembrane.bind(fast);
  let calls = 0;
  let skipped = 0;
  let identical = true;

  fast.updateMembrane = (h) => { calls++; membrane(h); };

  const run = (frames: number, act: (body: DropletBody, i: number) => void = () => {}): void => {
    for (let i = 0; i < frames; i++) {
      const dt = dts[i % dts.length]!;

      act(fast, i);
      act(full, i);
      const before = calls;

      fast.update(dt);
      full.update(dt);
      if (calls === before) skipped++;
      identical &&= same();
    }
  };

  run(60);
  expect.soft(skipped, 'a never-touched body skips almost every step').toBe(59);

  run(120, (body, i) => body.idle(dts[i % dts.length]!, 1));
  run(60);
  run(30, (body, i) => { if (i === 0) body.pressAtLocal(4, 2, 1.12); if (i === 20) body.release(); });
  run(120);
  run(40, (body, i) => { body.leanAmount = i < 20 ? 0.5 : 0; body.lean = 1; });
  fast.resize(70, 34, 17);
  full.resize(70, 34, 17);
  run(60);

  expect(identical).toBe(true);

  const disturbances: Array<[string, (body: DropletBody) => void]> = [
    ['a zero-time step after a raised base area proves nothing', (body) => { body.baseArea *= 1.02; body.update(0); }],
    ['an in-place move of the outermost point changes the area that drives pressure', (body) => {
      body.membrane.reduce((tip, p) => (p.x > tip.x ? p : tip)).x += 0.5;
    }],
    ['a vanishing step rounds a slight pressure push to 0 and proves nothing for the next', (body) => {
      body.config.tempo = 1;
      body.baseArea *= 1 + 1e-6;
      body.update(Number.MIN_VALUE);
    }],
    ['a non-enumerable pressure is part of the rest key', (body) => {
      const pressure = body.config.pressure;

      Object.defineProperty(body.config, 'pressure', { value: 0, enumerable: false, writable: true });
      body.baseArea *= 1.02;
      body.update(1 / 240);
      body.update(1 / 240);
      body.config.pressure = pressure;
    }],
  ];

  for (const mode of ['droplet', 'jelly'] as const) for (const [name, disturb] of disturbances) {
    const [still, stepping] = [new DropletBody({ width: 62, height: 34, radius: 17, config }), new Stepping({ width: 62, height: 34, radius: 17, config })];

    for (const body of [still, stepping]) {
      body.mode = mode;
      body.update(1 / 240);
      body.update(1 / 240);
      disturb(body);
      for (let i = 0; i < 30; i++) body.update(1 / 240);
    }

    expect.soft(still.membrane.some((p) => p.d !== 0), `${mode}: ${name}`).toBe(true);
    expect.soft(values(still).every((value, i) => Object.is(value, values(stepping)[i])), `${mode}: ${name}`).toBe(true);
  }
});
