import type { TestContext } from 'node:test';

export const T0 = Date.parse('2026-12-10T12:00:00Z');

const pending = new Set<Promise<unknown>>();
export function track<T>(promise: Promise<T>): Promise<T> {
  const tracked = promise.finally(() => {
    pending.delete(tracked);
  });
  pending.add(tracked);
  return tracked;
}

const realTimeout = setTimeout;
const clearRealTimeout = clearTimeout;

export async function settle(timeoutMs = 30000): Promise<void> {
  let timer!: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = realTimeout(() => reject(new Error('sync work did not settle within ' + timeoutMs + ' ms')), timeoutMs);
  });
  try {
    let quiet = 0;
    while (quiet < 3) {
      if (pending.size > 0) {
        quiet = 0;
        await Promise.race([Promise.allSettled(pending), deadline]);
      } else {
        await Promise.race([new Promise((resolve) => setImmediate(resolve)), deadline]);
        quiet = pending.size === 0 ? quiet + 1 : 0;
      }
    }
  } finally {
    clearRealTimeout(timer);
  }
}

const subtle = globalThis.crypto.subtle;
const trackedSubtle = new Proxy(subtle, {
  get(target, name) {
    const value = Reflect.get(target, name, target);
    return typeof value === 'function'
      ? (...args: unknown[]) => track(Promise.resolve(value.apply(target, args)))
      : value;
  },
});
export const trackedCrypto = {
  getRandomValues: <T extends Uint8Array<ArrayBuffer>>(array: T): T => globalThis.crypto.getRandomValues(array),
  subtle: trackedSubtle,
};

export const timers = {
  setTimeout: (callback: () => void, ms: number): unknown => setTimeout(callback, ms),
  clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (callback: () => void, ms: number): unknown => setInterval(callback, ms),
  clearInterval: (handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>),
};

export function fakeClock(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 });
  return {
    async advance(ms: number): Promise<void> {
      await settle();
      for (let left = ms; left > 0; left -= 100) {
        t.mock.timers.tick(Math.min(100, left));
        await settle();
      }
    },
  };
}
