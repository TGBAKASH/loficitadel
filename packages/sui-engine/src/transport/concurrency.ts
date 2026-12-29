/**
 * Bounded async concurrency utilities (`concurrency.ts`).
 *
 * Zero-dependency helpers shared across browser clients, `sui-engine`, Cloudflare Workers,
 * and CLI audit scripts so parallel fan-outs never trigger upstream HTTP 429 bursts.
 */

export interface Semaphore {
  acquire(): Promise<() => void>;
  run<T>(fn: () => Promise<T>): Promise<T>;
}

export function createSemaphore(maxConcurrency: number): Semaphore {
  const limit = Math.max(1, Math.floor(Number.isFinite(maxConcurrency) ? maxConcurrency : 1));
  let active = 0;
  const waiters: Array<() => void> = [];

  const release = () => {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) {
      active += 1;
      next();
    }
  };

  const acquire = (): Promise<() => void> => {
    if (active < limit) {
      active += 1;
      let released = false;
      return Promise.resolve(() => {
        if (released) return;
        released = true;
        release();
      });
    }
    return new Promise<() => void>((resolve) => {
      waiters.push(() => {
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          release();
        });
      });
    });
  };

  const run = async <T>(fn: () => Promise<T>): Promise<T> => {
    const done = await acquire();
    try {
      return await fn();
    } finally {
      done();
    }
  };

  return { acquire, run };
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  options?: { signal?: AbortSignal },
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(items.length, Math.floor(Number.isFinite(concurrency) ? concurrency : 1)));
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  let firstError: unknown;
  let hasError = false;

  const runner = async () => {
    while (!hasError) {
      if (options?.signal?.aborted) {
        hasError = true;
        firstError = options.signal.reason ?? new Error('Aborted');
        return;
      }
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) return;
      try {
        results[idx] = await worker(items[idx]!, idx);
      } catch (err) {
        hasError = true;
        firstError = err;
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runner()));
  if (hasError) throw firstError;
  return results;
}

export async function allSettledWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  options?: { signal?: AbortSignal },
): Promise<PromiseSettledResult<R>[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(items.length, Math.floor(Number.isFinite(concurrency) ? concurrency : 1)));
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let nextIdx = 0;

  const runner = async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) return;
      if (options?.signal?.aborted) {
        results[idx] = {
          status: 'rejected',
          reason: options.signal.reason ?? new Error('Aborted'),
        };
        continue;
      }
      try {
        const value = await worker(items[idx]!, idx);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runner()));
  return results;
}
