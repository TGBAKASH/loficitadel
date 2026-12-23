import { beforeEach, describe, expect, it } from 'vitest';
import { loadPersisted, savePersisted } from '../../apps/web/src/lib/persistence';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

describe('persistence.ts — versioned loader & prototype-pollution guard', () => {
  const mem = createMemoryStorage();

  beforeEach(() => {
    mem.clear();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: mem },
      configurable: true,
    });
  });

  it('round-trips valid versioned envelopes and near-miss safe keys', () => {
    const safe = { constructorName: 'ok', prototype_: 42 };
    expect(savePersisted('test_safe', 2, safe)).toBe(true);
    expect(loadPersisted('test_safe', 2, { constructorName: 'fb', prototype_: 0 })).toEqual(safe);
    expect(loadPersisted('test_safe', 3, { constructorName: 'fb', prototype_: 0 })).toEqual({ constructorName: 'fb', prototype_: 0 });
  });

  it('rejects __proto__, constructor, and prototype keys at top-level and nested paths', () => {
    const fb = { safe: true };

    mem.setItem('p1', '{"version":1,"updatedAtMs":1,"data":{"__proto__":{"polluted":true}}}');
    expect(loadPersisted('p1', 1, fb)).toBe(fb);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    mem.setItem('p2', '{"version":1,"updatedAtMs":1,"data":{"nested":[{"constructor":{"prototype":{"x":1}}}]}}');
    expect(loadPersisted('p2', 1, fb)).toBe(fb);

    mem.setItem('p3', '{"version":1,"updatedAtMs":1,"data":{"a":{"prototype":{"bad":true}}}}');
    expect(loadPersisted('p3', 1, fb)).toBe(fb);
  });

  it('falls back cleanly on malformed JSON', () => {
    const fb = { safe: true };
    mem.setItem('bad', '{not-json');
    expect(loadPersisted('bad', 1, fb)).toBe(fb);
  });
});
