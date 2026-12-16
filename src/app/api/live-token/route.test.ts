import { describe, expect, it } from "vitest";
import { findForm } from "@/forms";
import { POST } from "./route";

function post(body: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost/api/live-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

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
});

describe("form allowlist", () => {
  it("allows the quick test form only in development", () => {
    expect(findForm("quick-test", true)?.id).toBe("quick-test");
    expect(findForm("quick-test", false)).toBeUndefined();
    expect(findForm("address-change", false)?.id).toBe("address-change");
    expect(findForm("nope", true)).toBeUndefined();
  });
});
