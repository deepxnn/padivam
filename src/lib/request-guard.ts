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

// On Vercel these are set by its proxy, which overwrites anything the client
// sends; x-vercel-forwarded-for stays correct even if another proxy is put in
// front. Without such a proxy (e.g. `next start` on its own), they can be faked.
export function clientIp(request: Request): string {
  for (const header of ["x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"]) {
    const ip = request.headers.get(header)?.split(",")[0]?.trim();
    if (ip) return ip;
  }
  return "unknown";
}

/** A friendly 429 with Retry-After. `code` lets the page show its own message. */
export function tooManyRequests(error: string, retryAfterMs: number): Response {
  return Response.json(
    { error, code: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } },
  );
}
