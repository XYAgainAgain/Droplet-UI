import { expect, test } from 'vitest';

import { DropletBody, traceSmoothPath } from './body.js';
import { DEFAULT_CONFIG } from './config.js';
import { applyKnobs } from '../resolve/knobs.js';

const normalsOf = (body: DropletBody): Array<[number, number]> =>
  body.membrane.map((point) => [point.nx, point.ny]);

const holdPress = (body: DropletBody, x: number, y: number, frames = 30): DropletBody => {
  body.pressAtLocal(x, y);
  for (let i = 0; i < frames; i++) body.update(1 / 60);
  return body;
};

const peakDisplacement = (body: DropletBody): number =>
  Math.max(...body.getSurfacePoints().map((s, i) => Math.hypot(s.x - body.membrane[i]!.x, s.y - body.membrane[i]!.y)));

test('size-aware reach deepens a press inside a big body and leaves a 64 px body bit-identical', () => {
  const big = { width: 1170, height: 460 };
  const fixed = new DropletBody(big);
  fixed.sizeAwareReach = false;

  expect(new DropletBody(big).reach).toBe(6);
  expect(peakDisplacement(holdPress(new DropletBody(big), 0, 0))).toBeGreaterThan(peakDisplacement(holdPress(fixed, 0, 0)) * 10);

  const small = { width: 160, height: 64 };
  const legacy = new DropletBody(small);
  legacy.sizeAwareReach = false;

  const aware = holdPress(new DropletBody(small), 50, 10);
  holdPress(legacy, 50, 10);
  expect(aware.reach).toBe(1);
  expect(aware.getSurfacePoints()).toEqual(legacy.getSurfacePoints());
  expect(aware.membrane).toEqual(legacy.membrane);
});

test('past maxBulge a soft body keeps its curve where the hard clamp pins a flat run, and below it the two match', () => {
  const config = { ...DEFAULT_CONFIG };
  applyKnobs(config, { softness: 1, intensity: 1, bounce: 1, viscosity: 0, spread: 1, depth: 1 });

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
  hard.softLimits = false;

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

  const gentle = holdPress(new DropletBody({ width: 160, height: 48 }), 50, 10);
  const clamped = new DropletBody({ width: 160, height: 48 });
  clamped.softLimits = false;
  holdPress(clamped, 50, 10);
  expect(gentle.membrane).toEqual(clamped.membrane);
  expect(gentle.getSurfacePoints()).toEqual(clamped.getSurfacePoints());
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

  // The membrane must be built with the clamped count, not just store it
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

test('a rim wave crosses big and small bodies at the same px/s, meets opposite, and rebounds home', () => {
  const config = { waveSpeed: 3000, waveDecay: 0.6 };
  const speeds = [[420, 200], [1360, 800]].map(([width, height]) => {
    const body = new DropletBody({ width: width!, height: height!, radius: 22, config });
    const n = body.membrane.length;
    const origin = body.nearestMembraneIndex(0, -height! / 2);

    body.wave(-Math.PI / 2, 1);
    const [home, opposite] = ringSeries(body, [origin, (origin + n / 2) % n], 1.6 * body.rimLength / 3000);
    const meet = peakTimes(opposite!, 0.5)[0]!;
    const back = peakTimes(home!, 0.5).find((t) => t > meet)!;

    expect(back).toBeCloseTo(2 * meet, 1);
    expect(Math.max(...home!.slice(Math.round(meet * 240)))).toBeLessThan(Math.max(...home!));

    return body.rimLength / 2 / meet;
  });

  expect(speeds[0]! / speeds[1]!).toBeGreaterThan(0.9);
  expect(speeds[0]! / speeds[1]!).toBeLessThan(1.1);
  for (const speed of speeds) expect(Math.abs(speed / 3000 - 1)).toBeLessThan(0.12);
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

test('a burst of waves stays under the bulge limit, a resize drops the wave, and the resting ripple needs a gain', () => {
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

  body.resize(640, 300);
  expect(body.waveActive).toBe(false);
  expect(body.waveD).toBeNull();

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
