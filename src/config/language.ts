/** Everything the voice page says to the speaker: statuses, errors and button labels. */
export type UiTextKey =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "stopped"
  | "connectionLost"
  | "connectFailed"
  | "startFailed"
  | "rateLimited"
  | "micBlocked"
  | "micMissing"
  | "start"
  | "stop"
  | "continue"
  | "newForm"
  | "newFormConfirm";

/** The English line shown under each message, for the family member or helper. */
export const UI_TEXT_ENGLISH: Record<UiTextKey, string> = {
  idle: "Press Start and speak.",
  connecting: "Connecting…",
  listening: "Listening. Speak now.",
  speaking: "Speaking…",
  stopped: "Stopped.",
  connectionLost: "The connection was lost. The answers so far are kept: press Continue.",
  connectFailed: "Could not connect to the voice service. Check the internet connection and try again.",
  startFailed: "Could not start a voice session right now. Please try again.",
  rateLimited: "Too many voice sessions were started from this device. Wait a few minutes and try again.",
  micBlocked:
    "Microphone access was blocked. Allow the microphone for this site in the browser settings, then try again.",
  micMissing: "No microphone was found. Connect one and try again.",
  start: "Start",
  stop: "Stop",
  continue: "Continue",
  newForm: "New form",
  newFormConfirm: "Start a new form? The current answers will be cleared.",
};

export type ConversationLanguage = {
  /** BCP-47 locale, passed to the Live API as speechConfig.languageCode. */
  code: string;
  /** Name in English, used in UI text and in the model's instructions. */
  englishName: string;
  /** Name in the language itself. */
  nativeName: string;
  /** Optional Live API prebuilt voice. Unset means the API's default voice for `code`. */
  voiceName?: string;
  /**
   * Spoken words for the digits 0–9, used to read numbers back one digit at a
   * time. Without them, numbers are read back as written.
   */
  digitWords?: string[];
  /** The voice page's messages in this language, shown above the English line. */
  ui: Record<UiTextKey, string>;
};

const TAMIL: ConversationLanguage = {
  code: "ta-IN",
  englishName: "Tamil",
  nativeName: "தமிழ்",
  digitWords: ["பூஜ்ஜியம்", "ஒன்னு", "ரெண்டு", "மூணு", "நாலு", "அஞ்சு", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"],
  ui: {
    idle: "தொடங்கு பட்டனை அழுத்திப் பேசுங்க.",
    connecting: "இணைக்கிறோம், கொஞ்சம் காத்திருங்க…",
    listening: "கேட்டுக்கிட்டு இருக்கேன். பேசுங்க.",
    speaking: "பேசிக்கிட்டு இருக்கேன்…",
    stopped: "நிறுத்தியாச்சு.",
    connectionLost: "இணைப்பு துண்டிச்சிடுச்சு. உங்க பதில்கள் பத்திரமா இருக்கு.",
    connectFailed: "இணைக்க முடியல. இன்டர்நெட் இருக்கான்னு பாருங்க.",
    startFailed: "இப்போ ஆரம்பிக்க முடியல. மறுபடியும் முயற்சி பண்ணுங்க.",
    rateLimited: "ரொம்ப தடவை முயற்சி பண்ணியாச்சு. கொஞ்ச நேரம் கழிச்சு முயற்சி பண்ணுங்க.",
    micBlocked: "மைக் அனுமதி இல்லை. வீட்டில் யாரிடமாவது காட்டுங்க.",
    micMissing: "மைக் கிடைக்கல. வீட்டில் யாரிடமாவது காட்டுங்க.",
    start: "தொடங்கு",
    stop: "நிறுத்து",
    continue: "தொடரவும்",
    newForm: "புதிய படிவம்",
    newFormConfirm: "புதிய படிவம் தொடங்கவா? இப்போ இருக்கிற பதில்கள் அழிஞ்சிடும்.",
  },
};

const LANGUAGES: ConversationLanguage[] = [TAMIL];

export const conversationLanguage: ConversationLanguage = TAMIL;

export function findLanguage(code: string): ConversationLanguage | undefined {
  return LANGUAGES.find((language) => language.code === code);
}
