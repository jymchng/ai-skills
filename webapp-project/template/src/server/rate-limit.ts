import "server-only";

/**
 * Fixed-window, IN-MEMORY rate limiter.
 *
 * LIMITATION: the counters live in this process. On serverless or multi-instance
 * hosting each instance counts separately and cold starts reset them, so this
 * only slows down casual abuse. For real protection replace it with the shared
 * store described in `references/rate-limiting.md` (Upstash/Redis) behind the
 * same `check(key)` shape.
 */
export interface RateLimiter {
  check(key: string): { success: boolean; retryAfter: number };
}

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}): RateLimiter {
  const { limit, windowMs, now = Date.now } = options;
  const hits = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key) {
      const t = now();
      // Drop expired windows so the map cannot grow without bound.
      for (const [k, v] of hits) {
        if (v.resetAt <= t) hits.delete(k);
      }
      const entry = hits.get(key);
      if (!entry) {
        hits.set(key, { count: 1, resetAt: t + windowMs });
        return { success: true, retryAfter: 0 };
      }
      if (entry.count >= limit) {
        return { success: false, retryAfter: Math.ceil((entry.resetAt - t) / 1000) };
      }
      entry.count += 1;
      return { success: true, retryAfter: 0 };
    },
  };
}

/** Contact form: 5 messages per 10 minutes per client address. */
export const contactLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 });
