export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

export type RateLimiter = {
  /** Counts one request for `key`, unless it is over the limit. */
  check: (key: string, now?: number) => RateLimitResult;
};

// Above this many keys, keys with no request inside the window are dropped,
// so a flood of different addresses can't grow memory without bound.
const SWEEP_AT = 10_000;

/**
 * At most `limit` requests per key in any `windowMs` period (a sliding window).
 * Kept in this process's memory only.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }): RateLimiter {
  const hits = new Map<string, number[]>();

  function recent(key: string, now: number): number[] {
    return (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  }

  return {
    check(key, now = Date.now()) {
      if (hits.size > SWEEP_AT) {
        for (const k of [...hits.keys()]) if (recent(k, now).length === 0) hits.delete(k);
      }
      const times = recent(key, now);
      if (times.length >= limit) {
        hits.set(key, times);
        return { ok: false, retryAfterMs: times[0] + windowMs - now };
      }
      hits.set(key, [...times, now]);
      return { ok: true };
    },
  };
}
