import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const generateContent = vi.hoisted(() => vi.fn());

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = { generateContent };
    },
  };
});

const TURN = "என் பேர் முருகன், மொபைல் நம்பர் 9876543210";
const TRANSLATION = "My name is Murugan, mobile number 9876543210";

let ipCounter = 0;
// A fresh address per request unless one is given, so the rate limit only applies where tested.
function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request("http://localhost/api/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost",
        "X-Forwarded-For": `192.0.2.${++ipCounter % 250}`,
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const consoleMethods = ["log", "info", "warn", "error", "debug"] as const;
let spies: ReturnType<typeof vi.spyOn>[] = [];

function everythingLogged(): string {
  return spies.flatMap((spy) => spy.mock.calls.flat()).map(String).join("\n");
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  generateContent.mockReset();
  generateContent.mockResolvedValue({ text: `  ${TRANSLATION}\n` });
  spies = consoleMethods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/translate", () => {
  it("returns only the translation, and logs nothing", async () => {
    const res = await post({ text: TURN });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ translation: TRANSLATION });
    expect(generateContent).toHaveBeenCalledOnce();
    expect(generateContent.mock.calls[0][0].contents).toBe(TURN);
    expect(everythingLogged()).toBe("");
  });

  it("never returns or logs the text when translation fails", async () => {
    generateContent.mockRejectedValue(new Error(`model failed on: ${TURN}`));
    const res = await post({ text: TURN });
    expect(res.status).toBe(502);
    const body = await res.text();
    expect(body).not.toContain("முருகன்");
    expect(body).not.toContain("9876543210");
    expect(everythingLogged()).not.toContain("முருகன்");
    expect(everythingLogged()).not.toContain("9876543210");
  });

  it("treats an empty model reply as a failure", async () => {
    generateContent.mockResolvedValue({ text: "  " });
    const res = await post({ text: TURN });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Could not translate this right now." });
  });

  it.each([
    ["no Origin header", { Origin: "" }],
    ["another site's origin", { Origin: "https://example.com" }],
  ])("refuses a request with %s", async (_, headers) => {
    const res = await post({ text: TURN }, headers);
    expect(res.status).toBe(403);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each([
    ["no text", {}],
    ["empty text", { text: "   " }],
    ["non-string text", { text: 42 }],
    ["text far longer than a turn", { text: "அ".repeat(2001) }],
    ["a body that isn't JSON", "not json"],
  ])("refuses %s", async (_, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("refuses without a server key, without calling the model", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const res = await post({ text: TURN });
    expect(res.status).toBe(500);
    expect(generateContent).not.toHaveBeenCalled();
    expect(everythingLogged()).not.toContain("முருகன்");
  });

  it("allows 200 translations per address in 10 minutes, then returns a friendly 429", async () => {
    const from = { "X-Forwarded-For": "203.0.113.50" };
    for (let i = 0; i < 200; i++) expect((await post({ text: TURN }, from)).status).toBe(200);

    const res = await post({ text: TURN }, from);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await res.json()).toEqual({
      error: "Too many translations were requested from this device. Please wait a few minutes.",
      code: "rate_limited",
    });
    expect(generateContent).toHaveBeenCalledTimes(200);
  });
});
