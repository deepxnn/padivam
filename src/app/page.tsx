import VoiceSession from "@/components/VoiceSession";
import { conversationLanguage } from "@/config/language";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center gap-8 p-8 pt-16 text-center">
      <div className="flex flex-col gap-3">
        <h1 className="text-4xl font-semibold">Padivam</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Speak in {conversationLanguage.englishName}, fill English forms.
        </p>
      </div>
      <VoiceSession />
    </main>
  );
}
