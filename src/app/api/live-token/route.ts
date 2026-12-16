import { GoogleGenAI } from "@google/genai";
import { LIVE_API_VERSION, LIVE_MODEL, liveSessionConfig } from "@/config/live";
import { findForm } from "@/forms";

const PLACEHOLDER_KEY = "paste_your_key_here";

// Must start a session within 1 minute; the session itself can't outlive
// the Live API's 15-minute cap on audio sessions anyway.
const START_WINDOW_MS = 60 * 1000;
const SESSION_WINDOW_MS = 15 * 60 * 1000;

const FRIENDLY_ERROR = "Could not start a voice session right now. Please try again.";
const UNKNOWN_FORM_ERROR = "This form isn't available.";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const formId = typeof body === "object" && body !== null ? (body as { formId?: unknown }).formId : undefined;
  // Allowlist only: development-only forms are refused in production.
  const form = findForm(formId, process.env.NODE_ENV === "development");
  if (!form) {
    return Response.json({ error: UNKNOWN_FORM_ERROR }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === PLACEHOLDER_KEY) {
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
