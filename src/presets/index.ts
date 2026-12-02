// Every preset, built-in included, comes through registerPreset and is stored as a deep copy

import { INTEGER_KEYS, SAFETY_BOUNDS, isConfigKey } from '../resolve/bounds.js';
import { KNOBS, isKnob } from '../resolve/knobs.js';
import { GLASS_BOUNDS, GLASS_FIELDS, GLASS_INKS, isGlassField } from '../material/glass/record.js';

export type PresetAxis = 'feel' | 'material' | 'palette' | 'substance';

export interface RegisterOptions {
  document?: Document;
  override?: boolean;
}

export class PresetError extends Error {
  constructor (message: string) {
    super(message);
    this.name = 'PresetError';
  }
}

type AxisRegistry = Map<PresetAxis, Map<string, object>>;

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

const BUILT_INS: Readonly<Record<PresetAxis, ReadonlySet<string>>> = Object.freeze({
  feel: new Set<string>(['gel', 'solid', 'liquid', 'goo', 'plasma', 'gas']),
  material: new Set<string>(['matte', 'gloss', 'smoked', 'lagoon']),
  palette: new Set<string>(),
  substance: new Set<string>(),
});

// No document means the module registry, so registration never reads globalThis.document
const documentRegistries = new WeakMap<Document, AxisRegistry>();
const moduleRegistry: AxisRegistry = new Map();

function axisMap (registry: AxisRegistry, axis: PresetAxis): Map<string, object> {
  let byName = registry.get(axis);
  if (!byName) {
    byName = new Map<string, object>();
    registry.set(axis, byName);
  }
  return byName;
}

function scopeFor (doc: Document | undefined, create: boolean): AxisRegistry | null {
  if (!doc) return moduleRegistry;
  const existing = documentRegistries.get(doc);
  if (existing) return existing;
  if (!create) return null;
  const created: AxisRegistry = new Map();
  documentRegistries.set(doc, created);
  return created;
}

const ARRAY_INDEX = /^(0|[1-9][0-9]*)$/;

// Rejects what a JSON round trip reshapes: getters, hidden or symbol keys, array holes
function assertJsonSafe (value: unknown, path: string, seen: Set<object>): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new PresetError(`preset value at ${path} must be a finite number`);
    return;
  }
  if (typeof value !== 'object') throw new PresetError(`preset value at ${path} is not JSON-safe`);

  const object = value as object;
  if (seen.has(object)) throw new PresetError(`preset record is cyclic at ${path}`);
  seen.add(object);

  const isArray = Array.isArray(object);
  if (!isArray) {
    // Chain depth, not identity, so a record from another realm passes
    const prototype = Object.getPrototypeOf(object) as object | null;
    if (prototype !== null && Object.getPrototypeOf(prototype) !== null) {
      throw new PresetError(`preset value at ${path} must be a plain object`);
    }
  }

  // JSON.stringify calls an inherited toJSON, so the stored copy could differ from the validated record
  if (typeof (object as { toJSON?: unknown }).toJSON === 'function') {
    throw new PresetError(`preset value at ${path} must not carry a toJSON method`);
  }

  if (Object.getOwnPropertySymbols(object).length > 0) {
    throw new PresetError(`preset value at ${path} must not carry symbol-keyed properties`);
  }

  for (const key of Object.getOwnPropertyNames(object)) {
    if (isArray && key === 'length') continue;
    const descriptor = Object.getOwnPropertyDescriptor(object, key)!;
    if (!descriptor.enumerable) {
      throw new PresetError(`preset value at ${path} must not carry the non-enumerable property "${key}"`);
    }
    if (!('value' in descriptor)) {
      throw new PresetError(`preset value at ${path} must not carry the accessor property "${key}"`);
    }
    if (isArray && !ARRAY_INDEX.test(key)) {
      throw new PresetError(`preset array at ${path} must not carry the non-index property "${key}"`);
    }
    assertJsonSafe(descriptor.value, isArray ? `${path}[${key}]` : `${path}.${key}`, seen);
  }

  if (isArray) {
    const list = object as unknown[];
    for (let index = 0; index < list.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(list, index)) {
        throw new PresetError(`preset array at ${path} must not be sparse (hole at ${index})`);
      }
    }
  }

  seen.delete(object);
}

// diffuse, specular, sharpness, and rim are 0–1; defaultLight uses the default rig on an unlit page
const MATERIAL_KEYS = new Set(['diffuse', 'specular', 'sharpness', 'rim', 'glint', 'transmission', 'meniscus']);

function validateGlass (glass: unknown): void {
  if (glass === null || typeof glass !== 'object' || Array.isArray(glass)) {
    throw new PresetError('material preset key "glass" must be a plain object');
  }
  for (const [key, value] of Object.entries(glass)) {
    if (key === 'ink') {
      if (!GLASS_INKS.includes(value as never)) throw new PresetError(`glass key "ink" must be one of ${GLASS_INKS.join(', ')}`);
      continue;
    }
    if (!isGlassField(key)) throw new PresetError(`glass key "${key}" is not one of ${GLASS_FIELDS.join(', ')}, ink`);
    const [min, max] = GLASS_BOUNDS[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new PresetError(`glass key "${key}" must be a number within ${min}–${max}`);
    }
  }
}

function validateMaterial (record: object): void {
  for (const [key, value] of Object.entries(record)) {
    if (key === 'defaultLight') {
      if (typeof value !== 'boolean') throw new PresetError('material preset key "defaultLight" must be a boolean');
      continue;
    }
    if (key === 'glass') {
      validateGlass(value);
      continue;
    }
    if (!MATERIAL_KEYS.has(key)) throw new PresetError(`material preset key "${key}" is not one of diffuse, specular, sharpness, rim, glint, transmission, meniscus, defaultLight, glass`);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new PresetError(`material preset key "${key}" must be a number within 0–1`);
    }
  }
}

function validateKnobs (knobs: unknown): void {
  if (knobs === null || typeof knobs !== 'object' || Array.isArray(knobs)) {
    throw new PresetError('feel preset key "knobs" must be a plain object');
  }
  for (const [key, value] of Object.entries(knobs)) {
    if (!isKnob(key)) throw new PresetError(`feel knob "${key}" is not one of ${KNOBS.join(', ')}`);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new PresetError(`feel knob "${key}" must be a number within 0–1`);
    }
  }
}

function validateFeel (record: object): void {
  for (const [key, value] of Object.entries(record)) {
    if (key === 'knobs') {
      validateKnobs(value);
      continue;
    }
    if (!isConfigKey(key)) throw new PresetError(`feel preset key "${key}" is not a physics config key`);
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new PresetError(`feel preset key "${key}" must be a finite number`);
    }
    const bound = SAFETY_BOUNDS[key];
    // Check what the resolver will store: integer keys round before they clamp
    const stored = INTEGER_KEYS.has(key) ? Math.round(value) : value;
    if (bound && (stored < bound[0] || stored > bound[1])) {
      throw new PresetError(`feel preset key "${key}" must be within ${bound[0]}–${bound[1]}`);
    }
  }
}

type PresetListener = (axis: PresetAxis, name: string) => void;

const listeners = new Set<PresetListener>();

// How a material re-registered live reaches controls already painted with it
export function onPresetRegistered (listener: PresetListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function registerPreset (axis: PresetAxis, name: string, record: object, options: RegisterOptions = {}): void {
  // Validated before any registry write, so a bad call leaves no partial state
  if (!Object.hasOwn(BUILT_INS, axis)) throw new PresetError(`preset axis "${String(axis)}" is not one of feel, material, palette, substance`);
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    throw new PresetError(`preset name "${String(name)}" must match /^[a-z][a-z0-9-]*$/`);
  }
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new PresetError(`preset "${name}" must be a plain object`);
  }
  assertJsonSafe(record, name, new Set<object>());
  // Palette and substance have no schema: any JSON-safe record passes
  if (axis === 'feel') validateFeel(record);
  if (axis === 'material') validateMaterial(record);

  // An alias for smoked or lagoon by theme, in materialRecord(), so no record may take it
  if (axis === 'material' && name === 'glass') throw new PresetError('material name "glass" is reserved for the theme-following glass alias');

  const target = scopeFor(options.document, true)!;
  const byName = axisMap(target, axis);
  const taken = byName.has(name) || BUILT_INS[axis].has(name);
  if (taken && options.override !== true) {
    throw new PresetError(`preset "${name}" is already registered on axis "${axis}"; pass { override: true } to replace it`);
  }

  byName.set(name, structuredCopy(record));

  for (const listener of listeners) listener(axis, name);
}

export function getPreset<T extends object = object> (axis: PresetAxis, name: string, doc?: Document): Readonly<T> | null {
  const scoped = scopeFor(doc, false)?.get(axis)?.get(name);
  const record = scoped ?? moduleRegistry.get(axis)?.get(name);
  if (!record) return null;
  return deepFreeze(structuredCopy(record)) as Readonly<T>;
}

export function listPresets (axis: PresetAxis, doc?: Document): string[] {
  const names = new Set<string>(moduleRegistry.get(axis)?.keys());
  for (const name of scopeFor(doc, false)?.get(axis)?.keys() ?? []) names.add(name);
  return [...names].sort();
}

function structuredCopy (record: object): object {
  return JSON.parse(JSON.stringify(record)) as object;
}

function deepFreeze (value: object): object {
  for (const entry of Object.values(value)) {
    if (entry !== null && typeof entry === 'object') deepFreeze(entry as object);
  }
  return Object.freeze(value);
}
