import { Modality, type LiveConnectConfig } from "@google/genai";
import { activeForm } from "@/forms";
import { buildSystemInstruction, formTools } from "@/lib/form-agent";
import { conversationLanguage } from "./language";

export const LIVE_MODEL = "gemini-4-live";

// Ephemeral tokens only work against the v1beta Live endpoint.
export const LIVE_API_VERSION = "v1beta";

// Used by both the token route (to lock the session) and the browser (to connect),
// so the two can't drift apart.
export function liveSessionConfig(): LiveConnectConfig {
  const { code, voiceName } = conversationLanguage;

  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: buildSystemInstruction(activeForm, conversationLanguage),
    tools: [{ functionDeclarations: formTools(activeForm) }],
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
