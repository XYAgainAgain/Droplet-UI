import { describe, it, expect, vi } from 'vitest';

import { defineElements, defineStrict, RegistrationError } from './index.js';

const uniq = () => `x-${Math.random().toString(36).slice(2)}`;

describe('defineElements', () => {
  it('defines a fresh tag and reports it', () => {
    class A extends HTMLElement {}
    const tag = uniq();
    const result = defineElements([[tag, A]]);
    expect(result.defined).toEqual([tag]);
    expect(customElements.get(tag)).toBe(A);
  });

  it('is a silent no-op for the same class twice', () => {
    class A extends HTMLElement {}
    const tag = uniq();
    defineElements([[tag, A]]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = defineElements([[tag, A]]);
    expect(result.alreadyDefined).toEqual([tag]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('warns and skips a foreign constructor by default', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    const tag = uniq();
    defineElements([[tag, A]]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = defineElements([[tag, B]]);
    expect(result.collisions).toHaveLength(1);
    expect(result.collisions[0]!.existing).toBe(A);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(customElements.get(tag)).toBe(A);
    warn.mockRestore();
  });

  it('warns only once per tag per registry', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    const tag = uniq();
    defineElements([[tag, A]]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    defineElements([[tag, B]]);
    const second = defineElements([[tag, B]]);
    expect(second.collisions).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('still defines the fresh entries alongside a collision', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    class C extends HTMLElement {}
    const taken = uniq();
    const fresh = uniq();
    defineElements([[taken, A]]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = defineElements([[taken, B], [fresh, C]]);
    expect(result.defined).toEqual([fresh]);
    expect(customElements.get(fresh)).toBe(C);
    warn.mockRestore();
  });

  it('skips a later tag that an earlier upgrade claimed and finishes the batch', () => {
    const first = uniq();
    const claimed = uniq();
    const last = uniq();
    class Foreign extends HTMLElement {}
    class A extends HTMLElement {
      constructor () {
        super();
        if (!customElements.get(claimed)) customElements.define(claimed, Foreign);
      }
    }
    class B extends HTMLElement {}
    class C extends HTMLElement {}
    const host = document.createElement('div');
    host.innerHTML = `<${first}></${first}>`;
    document.body.append(host);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = defineElements([[first, A], [claimed, B], [last, C]]);
      expect(result.defined).toEqual([first, last]);
      expect(result.collisions.map((c) => c.tag)).toEqual([claimed]);
      expect(customElements.get(last)).toBe(C);
    } finally {
      warn.mockRestore();
      host.remove();
    }
  });

  it('throws in strict mode and defines nothing else in the batch', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    class C extends HTMLElement {}
    const taken = uniq();
    const fresh = uniq();
    defineElements([[taken, A]]);
    expect(() => defineElements([[fresh, C], [taken, B]], { strict: true })).toThrow(RegistrationError);
    expect(customElements.get(fresh)).toBeUndefined();
  });

  it('carries the preflight result and the colliding tags on the thrown error', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    const taken = uniq();
    defineElements([[taken, A]]);
    try {
      defineElements([[taken, B]], { strict: true });
      expect.unreachable('strict mode should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(RegistrationError);
      const registrationError = error as RegistrationError;
      expect(registrationError.result.defined).toEqual([]);
      expect(registrationError.result.collisions).toHaveLength(1);
      expect(registrationError.message).toContain(taken);
    }
  });

  it('treats the same tag twice in one batch as already defined', () => {
    class A extends HTMLElement {}
    const tag = uniq();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = defineElements([[tag, A], [tag, A]]);
    expect(result.defined).toEqual([tag]);
    expect(result.alreadyDefined).toEqual([tag]);
    expect(warn).not.toHaveBeenCalled();
    expect(customElements.get(tag)).toBe(A);
    warn.mockRestore();
  });

  it('reports a duplicate tag with a different constructor as a collision', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    const tag = uniq();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = defineElements([[tag, A], [tag, B]]);
    expect(result.defined).toEqual([tag]);
    expect(result.collisions).toHaveLength(1);
    expect(result.collisions[0]!.existing).toBe(A);
    expect(result.collisions[0]!.requested).toBe(B);
    expect(customElements.get(tag)).toBe(A);
    warn.mockRestore();
  });

  it('throws before defining anything when one batch carries a conflicting duplicate', () => {
    class A extends HTMLElement {}
    class B extends HTMLElement {}
    const tag = uniq();
    expect(() => defineElements([[tag, A], [tag, B]], { strict: true })).toThrow(RegistrationError);
    expect(customElements.get(tag)).toBeUndefined();
  });

  it('accepts a scoped registry where the platform has one', () => {
    if (typeof CustomElementRegistry !== 'function') return;
    let registry: CustomElementRegistry;
    try { registry = new CustomElementRegistry(); } catch { return; }
    class A extends HTMLElement {}
    const tag = uniq();
    const result = defineElements([[tag, A]], { registry });
    expect(result.defined).toEqual([tag]);
    expect(customElements.get(tag)).toBeUndefined();
  });

  it('returns the empty result without logging where there is no registry at all', () => {
    vi.stubGlobal('customElements', undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(defineElements([[uniq(), class extends HTMLElement {}]], { strict: true })).toEqual({ defined: [], alreadyDefined: [], collisions: [] });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }
  });

  it('names each colliding tag once in the error message', () => {
    class A extends HTMLElement {}
    const tag = uniq();
    defineElements([[tag, A]]);
    try {
      defineElements([[tag, class extends HTMLElement {}], [tag, class extends HTMLElement {}]], { strict: true });
      expect.unreachable();
    } catch (error) {
      expect((error as RegistrationError).result.collisions).toHaveLength(2);
      expect((error as Error).message.split(tag).length - 1).toBe(1);
    }
  });
});

describe('defineStrict', () => {
  it('throws on a collision unless the caller opts out', () => {
    class A extends HTMLElement {}
    const tag = uniq();
    defineElements([[tag, A]]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => defineStrict([[tag, class extends HTMLElement {}]])).toThrow(RegistrationError);
      expect(defineStrict([[tag, class extends HTMLElement {}]], { strict: false }).collisions).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
