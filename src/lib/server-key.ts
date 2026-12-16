const PLACEHOLDER_KEY = "paste_your_key_here";

/** The Gemini API key, for server routes only. Undefined if unset or still the .env.example placeholder. */
export function geminiApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key && key !== PLACEHOLDER_KEY ? key : undefined;
}
