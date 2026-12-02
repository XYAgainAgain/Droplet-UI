import { describe, it, expect } from 'vitest';

import { PresetError, getPreset, registerPreset } from '../../presets/index.js';
import { materialRecord, resolveMaterialName } from '../index.js';
import type { MaterialRecord } from '../common.js';
import { GLASS_BOUNDS, GLASS_FIELDS, LAGOON, SMOKED } from './record.js';

function themed (mode: 'light' | 'dark'): Document {
  const doc = document.implementation.createHTMLDocument('');
  doc.documentElement.setAttribute('data-droplet-mode', mode);
  return doc;
}

describe('glass record', () => {
  it('registers smoked and lagoon with their inks', () => {
    expect(getPreset<MaterialRecord>('material', 'smoked')!.glass).toEqual(SMOKED);
    expect(getPreset<MaterialRecord>('material', 'lagoon')!.glass).toEqual(LAGOON);
    expect(SMOKED.ink).toBe('light');
    expect(LAGOON.ink).toBe('dark');
  });

  it('keeps both presets inside the bounds', () => {
    for (const look of [SMOKED, LAGOON]) {
      for (const field of GLASS_FIELDS) {
        const [min, max] = GLASS_BOUNDS[field];
        expect(look[field]).toBeGreaterThanOrEqual(min);
        expect(look[field]).toBeLessThanOrEqual(max);
      }
    }
  });

  it('resolves glass to lagoon in light mode and smoked in dark', () => {
    expect(resolveMaterialName('glass', themed('light'))).toBe('lagoon');
    expect(resolveMaterialName('glass', themed('dark'))).toBe('smoked');
    expect(resolveMaterialName('gloss', themed('dark'))).toBe('gloss');
    expect(materialRecord('glass', themed('light'))!.glass).toEqual(LAGOON);
    expect(materialRecord('glass', themed('dark'))!.glass).toEqual(SMOKED);
  });

  it('follows the color scheme of the document it is given when no mode is forced', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const view = frame.contentWindow!;

    for (const [dark, name] of [[true, 'smoked'], [false, 'lagoon']] as const) {
      view.matchMedia = () => ({ matches: dark }) as MediaQueryList;
      expect(resolveMaterialName('glass', view.document)).toBe(name);
    }

    expect(() => resolveMaterialName('glass', new Document())).not.toThrow();
    frame.remove();
  });

  it('leaves matte and gloss without a glass block', () => {
    expect(materialRecord('matte')).not.toHaveProperty('glass');
    expect(materialRecord('gloss')).not.toHaveProperty('glass');
  });

  it('registers a custom glass preset and fills its missing fields', () => {
    registerPreset('material', 'record-test-frost', { specular: 0.2, glass: { blur: 18, ink: 'dark' } });
    const record = materialRecord('record-test-frost')!;
    expect(record.specular).toBe(0.2);
    expect(record.glass).toEqual({ ...SMOKED, blur: 18, ink: 'dark' });
    expect(Object.keys(record.glass!)).toEqual([...GLASS_FIELDS, 'ink']);
  });

  it('rejects bad glass blocks', () => {
    const viaToJson = Object.create(Object.assign(Object.create(null), { toJSON: () => ({ blur: 41 }) })) as object;
    const bad: unknown[] = [[], 'clear', { blur: 41 }, { ior: 0.9 }, { strength: -1 }, { ink: 'grey' }, { haze: 1 }, { tint: '0.5' }, viaToJson];
    for (const glass of bad) {
      expect(() => registerPreset('material', 'record-test-bad', { glass } as object)).toThrow(PresetError);
    }
  });

  it('reserves the name glass, even with override or a document', () => {
    expect(() => registerPreset('material', 'glass', { glass: {} })).toThrow(PresetError);
    expect(() => registerPreset('material', 'glass', {}, { override: true })).toThrow(PresetError);
    expect(() => registerPreset('material', 'glass', {}, { document: themed('dark'), override: true })).toThrow(PresetError);
    expect(() => registerPreset('feel', 'glass', {})).not.toThrow();
  });
});
