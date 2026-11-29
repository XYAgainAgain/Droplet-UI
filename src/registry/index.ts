// The whole batch is preflighted, so a strict collision never half-defines the library

import { LOG_PREFIX } from './tags.js';

export { anyTag, hasLegacyTag, isLibraryTag, LEGACY_PREFIX, LEGACY_TAGS, LOG_PREFIX, TAG_PREFIX, TAGS } from './tags.js';
export type { LegacyTagKey, TagKey, TagName } from './tags.js';

export interface Collision {
  tag: string;
  existing: CustomElementConstructor;
  requested: CustomElementConstructor;
}

export interface DefineResult {
  defined: string[];
  alreadyDefined: string[];
  collisions: Collision[];
}

export interface DefineOptions {
  registry?: CustomElementRegistry;
  strict?: boolean;
}

export type DefineEntry = readonly [tag: string, ctor: CustomElementConstructor];

export class RegistrationError extends Error {
  readonly result: DefineResult;

  constructor (result: DefineResult) {
    super(`${LOG_PREFIX} ${[...new Set(result.collisions.map((c) => c.tag))].join(', ')} already owned by another constructor`);
    this.name = 'RegistrationError';
    this.result = result;
  }
}

// One warning per tag per registry
const warnedTags = new WeakMap<CustomElementRegistry, Set<string>>();

function warnOnce (registry: CustomElementRegistry, tag: string): void {
  let seen = warnedTags.get(registry);
  if (!seen) {
    seen = new Set<string>();
    warnedTags.set(registry, seen);
  }
  if (seen.has(tag)) return;
  seen.add(tag);
  console.warn(`${LOG_PREFIX} ${tag} is already owned by another constructor; skipping`);
}

export function defineElements (entries: ReadonlyArray<DefineEntry>, options: DefineOptions = {}): DefineResult {
  const registry = options.registry ?? globalThis.customElements;
  const result: DefineResult = { defined: [], alreadyDefined: [], collisions: [] };
  if (!registry) return result;

  const pending: DefineEntry[] = [];
  // A tag repeated in one batch is classified against its earlier entry; a constructor
  // reused under a second tag still throws NotSupportedError.
  const claimed = new Map<string, CustomElementConstructor>();
  for (const [tag, ctor] of entries) {
    const existing = claimed.get(tag) ?? registry.get(tag);
    if (!existing) {
      claimed.set(tag, ctor);
      pending.push([tag, ctor]);
    } else if (existing === ctor) result.alreadyDefined.push(tag);
    else result.collisions.push({ tag, existing, requested: ctor });
  }

  if (result.collisions.length && options.strict) throw new RegistrationError(result);

  for (const collision of result.collisions) warnOnce(registry, collision.tag);
  for (const [tag, ctor] of pending) {
    // An earlier define's upgrade callbacks can claim a later tag
    const existing = registry.get(tag);
    if (existing === ctor) {
      result.alreadyDefined.push(tag);
      continue;
    }
    if (existing) {
      result.collisions.push({ tag, existing, requested: ctor });
      if (options.strict) throw new RegistrationError(result);
      warnOnce(registry, tag);
      continue;
    }
    registry.define(tag, ctor);
    result.defined.push(tag);
  }
  return result;
}

// The explicit helpers throw on a foreign constructor instead of warning
export function defineStrict (entries: ReadonlyArray<DefineEntry>, options: DefineOptions = {}): DefineResult {
  return defineElements(entries, { ...options, strict: options.strict ?? true });
}

/* True for the generated Jelly* classes in src/compat and anything subclassing them */
export function isLegacy (element: object): boolean {
  return (element.constructor as { legacy?: unknown }).legacy === true;
}
