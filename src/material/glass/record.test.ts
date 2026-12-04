import { describe, it, expect } from 'vitest';

import { PresetError, getPreset, registerPreset } from '../../presets/index.js';
import { materialRecord, resolveMaterialName } from '../index.js';
import type { MaterialRecord } from '../common.js';
import { CLEAR, FROSTED, GLASS_BOUNDS, GLASS_FIELDS, SEAGLASS, TINTED } from './record.js';

function themed (mode: 'light' | 'dark'): Document {
  const doc = document.implementation.createHTMLDocument('');
  doc.documentElement.setAttribute('data-droplet-mode', mode);
  return doc;
}

describe('glass record', () => {
  it('resolves the four presets by name and drops smoked and lagoon', () => {
    const presets = { clear: CLEAR, tinted: TINTED, frosted: FROSTED, seaglass: SEAGLASS };

    for (const [name, look] of Object.entries(presets)) {
      expect(getPreset<MaterialRecord>('material', name)!.glass).toEqual(look);
      expect(materialRecord(name)!.glass).toEqual(look);
    }

    expect(materialRecord('smoked')).toBeNull();
    expect(materialRecord('lagoon')).toBeNull();
  });

  it('keeps every preset inside the bounds', () => {
    for (const look of [CLEAR, TINTED, FROSTED, SEAGLASS]) {
      for (const field of GLASS_FIELDS) {
        const [min, max] = GLASS_BOUNDS[field];
        expect(look[field]).toBeGreaterThanOrEqual(min);
        expect(look[field]).toBeLessThanOrEqual(max);
      }
    }
  });

  it('resolves glass to clear in both modes, in any document', () => {
    for (const mode of ['light', 'dark'] as const) {
      expect(resolveMaterialName('glass', themed(mode))).toBe('clear');
      expect(materialRecord('glass', themed(mode))!.glass).toEqual(CLEAR);
    }

    expect(resolveMaterialName('gloss', themed('dark'))).toBe('gloss');
    expect(resolveMaterialName('glass', new Document())).toBe('clear');
  });

  it('leaves matte and gloss without a glass block', () => {
    expect(materialRecord('matte')).not.toHaveProperty('glass');
    expect(materialRecord('gloss')).not.toHaveProperty('glass');
  });

  it('registers a custom glass preset and fills its missing fields', () => {
    registerPreset('material', 'record-test-frost', { specular: 0.2, glass: { blur: 18, ink: 'dark' } });
    const record = materialRecord('record-test-frost')!;
    expect(record.specular).toBe(0.2);
    expect(record.glass).toEqual({ ...CLEAR, blur: 18, ink: 'dark' });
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
