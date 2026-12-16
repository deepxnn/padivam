import { conversationLanguage } from "@/config/language";

/**
 * Text in the conversation language with its English directly underneath, at
 * the same size, so the speaker and a helper who doesn't read it both can.
 * Without the native text, shows only the English.
 */
export default function Bilingual({ native, english }: { native?: string; english: string }) {
  if (!native) return <span className="block">{english}</span>;
  return (
    <>
      <span lang={conversationLanguage.code} className="block">
        {native}
      </span>
      <span lang="en" className="block">
        {english}
      </span>
    </>
  );
}
