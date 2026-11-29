import { describe, expect, it } from "vitest";
import { createFixedWindowLimiter } from "../../src/server/middleware/rate-limit";

describe("fixed-window rate limiter", () => {
  it("allows up to the limit then refuses with a retry hint", () => {
    let now = 1_000;
    const limiter = createFixedWindowLimiter({ limit: 2, windowMs: 10_000, now: () => now });
    expect(limiter.check("a")).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(limiter.check("a").allowed).toBe(true);
    now += 2_500;
    const refused = limiter.check("a");
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBe(8);
  });

  it("opens a new window once the old one has elapsed", () => {
    let now = 0;
    const limiter = createFixedWindowLimiter({ limit: 1, windowMs: 1_000, now: () => now });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    now = 1_000;
    expect(limiter.check("a").allowed).toBe(true);
  });

  it("counts each caller separately", () => {
    const limiter = createFixedWindowLimiter({ limit: 1, windowMs: 60_000, now: () => 0 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("b").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
  });

  it("evicts the oldest window instead of growing without bound", () => {
    const limiter = createFixedWindowLimiter({
      limit: 1,
      windowMs: 60_000,
      now: () => 0,
      maxKeys: 2,
    });
    limiter.check("a");
    limiter.check("b");
    limiter.check("c"); // evicts "a"
    expect(limiter.check("a").allowed).toBe(true); // a fresh window, not a refusal
    expect(limiter.check("c").allowed).toBe(false);
  });

  it("always reports at least one second to wait", () => {
    let now = 0;
    const limiter = createFixedWindowLimiter({ limit: 1, windowMs: 1_000, now: () => now });
    limiter.check("a");
    now = 999;
    expect(limiter.check("a").retryAfterSeconds).toBe(1);
  });
});
