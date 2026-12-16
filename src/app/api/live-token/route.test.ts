import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findForm } from "@/forms";
import { POST } from "./route";

function post(body: unknown, headers: Record<string, string> = { Origin: "http://localhost" }): Promise<Response> {
  return POST(
    new Request("http://localhost/api/live-token", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

// No key, so allowed requests stop at a 500 before any call to the Gemini API.
beforeEach(() => vi.stubEnv("GEMINI_API_KEY", ""));
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/live-token", () => {
  it.each([
    ["an unknown form id", { formId: "loan-application" }],
    ["a missing form id", {}],
    ["a non-string form id", { formId: 42 }],
    ["an inherited property name", { formId: "toString" }],
    ["a body that isn't JSON", "not json"],
    // Tests don't run in development, so the dev-only form is refused, as in production.
    ["a development-only form outside development", { formId: "quick-test" }],
  ])("refuses %s before creating a token", async (_, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "This form isn't available." });
  });

  it.each([
    ["no Origin header", {}],
    ["another site's origin", { Origin: "https://example.com" }],
    ["a malformed origin", { Origin: "not a url" }],
  ])("refuses a request with %s", async (_, headers) => {
    const res = await post({ formId: "address-change" }, headers);
    expect(res.status).toBe(403);
  });

  it("accepts its own origin behind a proxy that sets X-Forwarded-Host", async () => {
    const res = await post(
      { formId: "address-change" },
      { Origin: "https://padivam.example", "X-Forwarded-Host": "padivam.example", "X-Forwarded-For": "198.51.100.1" },
    );
    expect(res.status).toBe(500);
  });

  it("allows 5 tokens per address, then returns a friendly 429", async () => {
    const from = (ip: string) => ({ Origin: "http://localhost", "X-Forwarded-For": `${ip}, 10.0.0.1` });
    for (let i = 0; i < 5; i++) {
      expect((await post({ formId: "address-change" }, from("203.0.113.7"))).status).toBe(500);
    }
    const res = await post({ formId: "address-change" }, from("203.0.113.7"));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await res.json()).toEqual({
      error: "Too many voice sessions were started from this device. Please wait a few minutes and try again.",
      code: "rate_limited",
    });

    // Another address is unaffected.
    expect((await post({ formId: "address-change" }, from("203.0.113.8"))).status).toBe(500);
  });
});

describe("form allowlist", () => {
  it("allows the quick test form only in development", () => {
    expect(findForm("quick-test", true)?.id).toBe("quick-test");
    expect(findForm("quick-test", false)).toBeUndefined();
    expect(findForm("address-change", false)?.id).toBe("address-change");
    expect(findForm("nope", true)).toBeUndefined();
  });
});
