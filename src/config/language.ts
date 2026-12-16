export type ConversationLanguage = {
  /** BCP-47 locale, passed to the Live API as speechConfig.languageCode. */
  code: string;
  /** Name in English, used in UI text and in the model's instructions. */
  englishName: string;
  /** Name in the language itself. */
  nativeName: string;
  /** Optional Live API prebuilt voice. Unset means the API's default voice for `code`. */
  voiceName?: string;
};

const TAMIL: ConversationLanguage = {
  code: "ta-IN",
  englishName: "Tamil",
  nativeName: "தமிழ்",
};

export const conversationLanguage: ConversationLanguage = TAMIL;
