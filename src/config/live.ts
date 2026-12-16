import { Modality, type LiveConnectConfig } from "@google/genai";
import type { FormDefinition } from "@/forms/types";
import { buildSystemInstruction, formTools } from "@/lib/form-agent";
import { conversationLanguage } from "./language";

export const LIVE_MODEL = "gemini-4-live";

// Ephemeral tokens only work against the v1beta Live endpoint.
export const LIVE_API_VERSION = "v1beta";

// Used by both the token route (to lock the session) and the browser (to connect),
// so the two can't drift apart. Both must pass the same form.
export function liveSessionConfig(form: FormDefinition): LiveConnectConfig {
  const { code, voiceName } = conversationLanguage;

  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: buildSystemInstruction(form, conversationLanguage),
    tools: [{ functionDeclarations: formTools(form) }],
    speechConfig: {
      languageCode: code,
      ...(voiceName && {
        voiceConfig: { prebuiltVoiceConfig: { voiceName } },
      }),
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
}

// The model waits for input before speaking, so this nudge makes it greet first.
export const GREETING_CUE = "The person has just joined. Greet them now.";
