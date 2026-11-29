import { describe, expect, it } from "vitest";

import { createRateLimiter } from "@/server/rate-limit";

describe("createRateLimiter", () => {
  it("allows up to the limit and then blocks with a retry hint", () => {
    const t = 0;
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => t });
    expect(limiter.check("a").success).toBe(true);
    expect(limiter.check("a").success).toBe(true);
    expect(limiter.check("a").success).toBe(true);
    const blocked = limiter.check("a");
    expect(blocked.success).toBe(false);
    expect(blocked.retryAfter).toBe(60);
  });

  it("counts keys independently and resets after the window", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t });
    expect(limiter.check("a").success).toBe(true);
    expect(limiter.check("b").success).toBe(true);
    expect(limiter.check("a").success).toBe(false);
    t = 1001;
    expect(limiter.check("a").success).toBe(true);
  });
});
