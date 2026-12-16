import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

const MINUTE = 60 * 1000;

describe("rate limiter", () => {
  it("allows the limit within the window, then refuses with the time until the oldest request expires", () => {
    const limiter = createRateLimiter({ limit: 5, windowMs: 10 * MINUTE });
    for (let i = 0; i < 5; i++) expect(limiter.check("1.2.3.4", i * MINUTE).ok).toBe(true);
    expect(limiter.check("1.2.3.4", 5 * MINUTE)).toEqual({ ok: false, retryAfterMs: 5 * MINUTE });
  });

  it("counts each key separately", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE });
    expect(limiter.check("a", 0).ok).toBe(true);
    expect(limiter.check("b", 0).ok).toBe(true);
    expect(limiter.check("a", 1).ok).toBe(false);
  });

  it("allows again once the oldest request leaves the window (sliding, not fixed)", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 10 * MINUTE });
    expect(limiter.check("ip", 0).ok).toBe(true);
    expect(limiter.check("ip", 6 * MINUTE).ok).toBe(true);
    expect(limiter.check("ip", 9 * MINUTE).ok).toBe(false);
    expect(limiter.check("ip", 10 * MINUTE).ok).toBe(true);
    // The request at 6 minutes still counts until 16 minutes.
    expect(limiter.check("ip", 15 * MINUTE).ok).toBe(false);
    expect(limiter.check("ip", 16 * MINUTE).ok).toBe(true);
  });

  it("doesn't count refused requests", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE });
    expect(limiter.check("ip", 0).ok).toBe(true);
    for (let t = 1; t < MINUTE; t += 1000) limiter.check("ip", t);
    expect(limiter.check("ip", MINUTE).ok).toBe(true);
  });
});
