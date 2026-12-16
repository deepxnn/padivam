// Browsers always send Origin on a POST from a page, and a page can't fake it.
// This only stops other websites from using our routes through their visitors'
// browsers; scripts can send any Origin, which is what the rate limits are for.
export function fromOwnOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

// The first X-Forwarded-For entry is the client as seen by our hosting
// provider's proxy. Without a proxy in front, it can be faked.
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** A friendly 429 with Retry-After. `code` lets the page show its own message. */
export function tooManyRequests(error: string, retryAfterMs: number): Response {
  return Response.json(
    { error, code: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } },
  );
}
