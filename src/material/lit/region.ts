import type { ResolvedRegion } from '../../light/index.js';

export function regionKey (region: ResolvedRegion): string {
  return `${region.top},${region.right},${region.bottom},${region.left}`;
}

export function contains (region: ResolvedRegion, x: number, y: number): boolean {
  return y >= region.top && y < region.bottom && x >= region.left && x < region.right;
}

type Box = { left: number; top: number; right: number; bottom: number };

export function covers (region: ResolvedRegion, box: Box): boolean {
  return region.left <= box.left && region.right >= box.right && region.top <= box.top && region.bottom >= box.bottom;
}

// Whether the parts of box outside region each sit wholly inside one of the others
export function remainderCovered (region: ResolvedRegion, others: ResolvedRegion[], box: Box): boolean {
  const middleTop    = Math.max(box.top, region.top);
  const middleBottom = Math.min(box.bottom, region.bottom);

  const rest: Box[] = [
    { left: box.left, right: box.right, top: box.top, bottom: Math.min(box.bottom, region.top) },
    { left: box.left, right: box.right, top: Math.max(box.top, region.bottom), bottom: box.bottom },
    { left: box.left, right: Math.min(box.right, region.left), top: middleTop, bottom: middleBottom },
    { left: Math.max(box.left, region.right), right: box.right, top: middleTop, bottom: middleBottom },
  ].filter((part) => part.right > part.left && part.bottom > part.top);

  return rest.every((part) => others.some((other) => covers(other, part)));
}

export function overlaps (region: ResolvedRegion, box: Box): boolean {
  return box.right > region.left && box.left < region.right && box.bottom > region.top && box.top < region.bottom;
}

export function meet (a: ResolvedRegion, b: ResolvedRegion): ResolvedRegion | null {
  const region = {
    top:     Math.max(a.top, b.top),
    right:   Math.min(a.right, b.right),
    bottom:  Math.min(a.bottom, b.bottom),
    left:    Math.max(a.left, b.left),
    feather: Math.max(a.feather, b.feather),
  };

  return region.top < region.bottom && region.left < region.right ? region : null;
}

// Overlap passes past this drop, zone passes never; real scenes cross a control with one or two regions
export const MAX_ZONE_PASSES = 16;
