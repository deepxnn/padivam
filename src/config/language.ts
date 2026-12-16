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
};

const TAMIL: ConversationLanguage = {
  code: "ta-IN",
  englishName: "Tamil",
  nativeName: "தமிழ்",
  digitWords: ["பூஜ்ஜியம்", "ஒன்னு", "ரெண்டு", "மூணு", "நாலு", "அஞ்சு", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"],
};

const LANGUAGES: ConversationLanguage[] = [TAMIL];

export const conversationLanguage: ConversationLanguage = TAMIL;

export function findLanguage(code: string): ConversationLanguage | undefined {
  return LANGUAGES.find((language) => language.code === code);
}
