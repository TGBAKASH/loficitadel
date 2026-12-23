/**
 * Versioned, corruption-safe localStorage persistence helper (`persistence.ts`).
 * All reads are guarded against SSR, private-browsing QuotaExceededError,
 * schema version mismatch, and malformed JSON.
 */

export interface PersistedEnvelope<T> {
  version: number;
  updatedAtMs: number;
  data: T;
}

export function loadPersisted<T>(
  key: string,
  expectedVersion: number,
  fallback: T,
  validate?: (candidate: unknown) => candidate is T,
): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedEnvelope<unknown>>;
    if (!parsed || parsed.version !== expectedVersion || !('data' in parsed)) {
      return fallback;
    }
    if (validate && !validate(parsed.data)) {
      return fallback;
    }
    return parsed.data as T;
  } catch {
    return fallback;
  }
}

export function savePersisted<T>(key: string, version: number, data: T): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const envelope: PersistedEnvelope<T> = {
      version,
      updatedAtMs: Date.now(),
      data,
    };
    window.localStorage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function clearPersisted(key: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
