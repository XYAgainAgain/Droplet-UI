import { normalizeLight } from './model.js';
import type { Light } from './model.js';

const STATIC_ANGLES: Readonly<Record<string, number>> = {
  'top': 0, 'top-right': 45, 'right': 90, 'bottom-right': 135, 'bottom': 180,
  'bottom-left': 225, 'left': 270, 'top-left': 315,
};

const LOGICAL_ANGLES: Readonly<Record<string, number>> = {
  'top-start': 330, 'top-end': 30, 'start': 270, 'end': 90, 'bottom-start': 210, 'bottom-end': 150,
};

// Soft key plus ambient, for a static direction or a lit material's default
export function keyRig (angle: number, elevation = 50): Light[] {
  return [
    normalizeLight({ kind: 'ambient', intensity: 0.72, id: 'rig-ambient' }),
    normalizeLight({ kind: 'directional', angle, elevation, intensity: 0.4, softness: 0.4, id: 'rig-key' }),
  ];
}

// Logical keywords mirror in RTL; "overhead" points straight down at the page
export function staticLights (value: string, rtl: boolean): Light[] | null {
  const word = value.trim().toLowerCase();

  if (word === '') return null;
  if (word === 'none') return [];
  if (word === 'overhead') return keyRig(0, 90);

  if (Object.hasOwn(STATIC_ANGLES, word)) {
    return keyRig(STATIC_ANGLES[word]!);
  }

  if (Object.hasOwn(LOGICAL_ANGLES, word)) {
    const angle = LOGICAL_ANGLES[word]!;

    return keyRig(rtl ? (360 - angle) % 360 : angle);
  }

  const degrees = parseFloat(word);

  return Number.isFinite(degrees) && /^-?[\d.]+(deg)?$/.test(word) ? keyRig(((degrees % 360) + 360) % 360) : null;
}

export function defaultRig (rtl: boolean): Light[] {
  return keyRig(rtl ? 30 : 330);
}
