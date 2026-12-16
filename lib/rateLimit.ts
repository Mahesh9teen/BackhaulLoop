/**
 * Fixed-window, in-memory limiter. It is per server instance, so on serverless it is a best-effort
 * brake against bursts, not a global quota; use an edge/WAF rule for hard limits.
 */
export function createRateLimiter(limit: number, windowMs: number, now: () => number = Date.now, maxKeys = 5000) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string): boolean => {
    const time = now();
    if (hits.size >= maxKeys) {
      for (const [k, v] of hits) if (v.resetAt <= time) hits.delete(k);
      if (hits.size >= maxKeys) hits.clear();
    }
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= time) {
      hits.set(key, { count: 1, resetAt: time + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}

/** Left-most X-Forwarded-For entry (the original client behind the platform proxy). */
export const clientKey = (headers: Headers): string =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
