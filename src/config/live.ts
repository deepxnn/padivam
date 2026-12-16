import { Modality, type LiveConnectConfig } from "@google/genai";
import { conversationLanguage } from "./language";

export const LIVE_MODEL = "gemini-4-live";

// Ephemeral tokens only work against the v1beta Live endpoint.
export const LIVE_API_VERSION = "v1beta";

// Used by both the token route (to lock the session) and the browser (to connect),
// so the two can't drift apart.
export function liveSessionConfig(): LiveConnectConfig {
  const { code, englishName, voiceName } = conversationLanguage;

  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: [
      `You are Padivam, a warm and patient helper.`,
      `Always speak simple, everyday spoken ${englishName}, the way family talks at home, not formal or written ${englishName}.`,
      `Keep every reply short: one or two sentences.`,
      `Start the conversation yourself: greet the person and ask how they are.`,
      `If you did not understand something, gently ask them to say it again.`,
    ].join(" "),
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
