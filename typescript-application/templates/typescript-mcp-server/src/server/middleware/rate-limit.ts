export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

/**
 * The hook the HTTP entry calls once per request, keyed by caller. Implement it
 * against a shared store (Redis, a gateway) when more than one instance serves
 * traffic: the default below counts in process memory, so each instance enforces its
 * own limit and a restart resets it.
 */
export interface RateLimiter {
  check(key: string): RateLimitDecision;
}

export interface FixedWindowOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly now?: () => number;
  /** Upper bound on distinct keys held in memory; the oldest windows are evicted first. */
  readonly maxKeys?: number;
}

export function createFixedWindowLimiter(options: FixedWindowOptions): RateLimiter {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 10_000;
  const windows = new Map<string, { start: number; count: number }>();

  return {
    check(key) {
      const current = now();
      const entry = windows.get(key);
      if (entry === undefined || current - entry.start >= options.windowMs) {
        if (windows.size >= maxKeys && !windows.has(key)) {
          const oldest = windows.keys().next();
          if (oldest.done !== true) windows.delete(oldest.value);
        }
        windows.delete(key); // re-insert so Map iteration order tracks window age
        windows.set(key, { start: current, count: 1 });
        return { allowed: true, retryAfterSeconds: 0 };
      }
      entry.count += 1;
      if (entry.count <= options.limit) return { allowed: true, retryAfterSeconds: 0 };
      const retryMs = entry.start + options.windowMs - current;
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
    },
  };
}
