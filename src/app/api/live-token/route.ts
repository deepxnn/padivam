import { GoogleGenAI } from "@google/genai";
import { LIVE_API_VERSION, LIVE_MODEL, liveSessionConfig } from "@/config/live";
import { findForm } from "@/forms";
import { createRateLimiter } from "@/lib/rate-limit";
import { clientIp, fromOwnOrigin, tooManyRequests } from "@/lib/request-guard";
import { geminiApiKey } from "@/lib/server-key";

// Must start a session within 1 minute; the session itself can't outlive
// the Live API's 15-minute cap on audio sessions anyway.
const START_WINDOW_MS = 60 * 1000;
const SESSION_WINDOW_MS = 15 * 60 * 1000;

const FRIENDLY_ERROR = "Could not start a voice session right now. Please try again.";
const UNKNOWN_FORM_ERROR = "This form isn't available.";
const OTHER_ORIGIN_ERROR = "Voice sessions can only be started from this site.";
const RATE_LIMITED_ERROR = "Too many voice sessions were started from this device. Please wait a few minutes and try again.";

// Each token is a paid voice session. A form normally takes one or two
// sessions, so this leaves room for reconnects. In memory only: see DEVLOG.
const TOKEN_LIMIT = 5;
const TOKEN_WINDOW_MS = 10 * 60 * 1000;
const limiter = createRateLimiter({ limit: TOKEN_LIMIT, windowMs: TOKEN_WINDOW_MS });

export async function POST(request: Request) {
  if (!fromOwnOrigin(request)) {
    return Response.json({ error: OTHER_ORIGIN_ERROR }, { status: 403 });
  }

  const body: unknown = await request.json().catch(() => null);
  const formId = typeof body === "object" && body !== null ? (body as { formId?: unknown }).formId : undefined;
  // Allowlist only: development-only forms are refused in production.
  const form = findForm(formId, process.env.NODE_ENV === "development");
  if (!form) {
    return Response.json({ error: UNKNOWN_FORM_ERROR }, { status: 400 });
  }

  const limit = limiter.check(clientIp(request));
  if (!limit.ok) {
    return tooManyRequests(RATE_LIMITED_ERROR, limit.retryAfterMs);
  }

  const apiKey = geminiApiKey();
  if (!apiKey) {
    console.error("live-token: GEMINI_API_KEY is not set");
    return Response.json({ error: FRIENDLY_ERROR }, { status: 500 });
  }

  try {
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: LIVE_API_VERSION } });
    const now = Date.now();

    // With liveConnectConstraints set and lockAdditionalFields left unset, the
    // token locks the whole session config: the browser can't change the model,
    // instructions or voice.
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        newSessionExpireTime: new Date(now + START_WINDOW_MS).toISOString(),
        expireTime: new Date(now + SESSION_WINDOW_MS).toISOString(),
        liveConnectConstraints: { model: LIVE_MODEL, config: liveSessionConfig(form) },
      },
    });

    if (!token.name) throw new Error("token response had no name");

    return Response.json({ token: token.name }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(
      "live-token: token creation failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    return Response.json({ error: FRIENDLY_ERROR }, { status: 502 });
  }
}
