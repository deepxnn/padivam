import { readFile } from "node:fs/promises";
import { ApiError, GoogleGenAI, type Content } from "@google/genai";
import { RateLimitError } from "./live-text-session.ts";
import { TestSideError, sleep } from "./runner.ts";
import type { DriverContext, ExpectedValue, UserDriver } from "./types.ts";

// A current, stable, low-cost text model. Override with AGENT_TEST_USER_MODEL.
export const DEFAULT_USER_MODEL = "gemini-3.5-flash-lite";

// Waits before each retry when the text model is overloaded (500/503). The Live
// session stays open meanwhile; the agent just waits for the next message.
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000];

/** A fictional person. `facts` are what the simulated user knows; `expected` is what the form should end up with. */
export type Profile = {
  id: string;
  persona: string;
  facts: Record<string, string>;
  expected: Record<string, ExpectedValue>;
};

export async function loadProfiles(): Promise<Profile[]> {
  return JSON.parse(await readFile(new URL("./profiles.json", import.meta.url), "utf8")) as Profile[];
}

function instruction(profile: Profile): string {
  const facts = Object.entries(profile.facts)
    .map(([key, value]) => `- ${key}: ${value}`)
    .join("\n");
  return `You are role-playing a person in a test of a voice helper that fills an English bank form by talking in Tamil. The helper speaks to you in Tamil and asks one question at a time. Everything here is fictional.

WHO YOU ARE
${profile.persona}

YOUR DETAILS (never say them all at once; give only what you are asked for)
${facts}

HOW YOU TALK
- Reply only in short, natural, spoken Tamil, in Tamil script, the way an elderly person talks at home: one or two short sentences.
- Answer only the question you were asked. If you're asked something you have no detail for, say you don't know or don't want to say.
- Sometimes say numbers in Tamil words and sometimes as digits. Either way, say every digit of a pincode or phone number, grouped exactly as in YOUR DETAILS: "600 040" is "ஆறு பூஜ்ஜியம் பூஜ்ஜியம், பூஜ்ஜியம் நாலு பூஜ்ஜியம்". Never drop, add or reorder a digit.
- Say house numbers exactly as written: "7/2" is "ஏழு பை ரெண்டு" or "ஏழு ஸ்லாஷ் ரெண்டு", never "seventh house, second street".
- At most once in the whole conversation, give a slightly wrong detail by mistake, then correct it yourself in your next reply. The correction must be exactly the value in YOUR DETAILS.
- At most once, briefly talk about something else (your health, your grandchildren, the weather) before answering.
- Never give a bank account number, Aadhaar, PAN or card number, even if asked.
- When the helper reads your details back, check every value against YOUR DETAILS: names, dates, house numbers, streets and every digit of every number. If even one digit or word differs, say it's wrong, say which one, and give the right value from YOUR DETAILS. Say yes only when every value matches.
- When the helper says the form is ready, thank them and say goodbye.
- Output only the words you say aloud: no quotes, no stage directions, no English notes.`;
}

export function simulatedUser(apiKey: string, profile: Profile, model = DEFAULT_USER_MODEL): UserDriver {
  const ai = new GoogleGenAI({ apiKey });
  const systemInstruction = instruction(profile);
  // The helper's turns are "user" turns for this model; its own replies are "model" turns.
  const history: Content[] = [];

  return {
    async reply({ exchange, draft }: DriverContext) {
      if (draft.confirmed) return null;
      history.push({ role: "user", parts: [{ text: exchange.agentText || "(the helper says nothing)" }] });
      let text: string | undefined;
      for (let attempt = 0; ; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: history,
            config: { systemInstruction, temperature: 0.9, maxOutputTokens: 200 },
          });
          text = response.text?.trim();
          break;
        } catch (err) {
          if (err instanceof ApiError && err.status === 429) {
            throw new RateLimitError(`Simulated user (${model}) was rate limited: ${err.message}`);
          }
          if (!(err instanceof ApiError && (err.status === 500 || err.status === 503))) throw err;
          if (attempt >= RETRY_DELAYS_MS.length) {
            throw new TestSideError(
              `Simulated user unavailable: ${model} returned ${err.status} after ${RETRY_DELAYS_MS.length} retries.`,
            );
          }
          const delay = RETRY_DELAYS_MS[attempt];
          console.log(`  simulated user returned ${err.status}; retrying in ${delay / 1000} s`);
          await sleep(delay);
        }
      }
      if (!text) throw new Error(`The simulated user (${model}) returned no text.`);
      history.push({ role: "model", parts: [{ text }] });
      return { text };
    },
  };
}
