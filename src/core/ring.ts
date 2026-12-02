import type { Point } from './body.js';

export function wrap (index: number, length: number): number {
  return (index + length) % length;
}

export function ringDistance (a: number, b: number, length: number): number {
  const distance = Math.abs(a - b);

  return Math.min(distance, length - distance);
}

export function gaussian (distance: number, width: number): number {
  return Math.exp(-(distance * distance) / (2 * width * width));
}

export function ringLength (points: readonly Point[]): number {
  let length = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[wrap(i + 1, points.length)]!;

    length += Math.hypot(b.x - a.x, b.y - a.y);
  }

  return length;
}
