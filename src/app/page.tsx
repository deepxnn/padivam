import { Suspense } from "react";
import DevFormPicker from "@/components/DevFormPicker";
import VoiceSession from "@/components/VoiceSession";
import { conversationLanguage } from "@/config/language";
import { DEFAULT_FORM_ID } from "@/forms";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center gap-8 p-8 pt-16 text-center">
      <div className="flex flex-col gap-3">
        <h1 className="text-4xl font-semibold">Padivam</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Speak in {conversationLanguage.englishName}, fill English forms.
        </p>
      </div>
      {/* Only development reads ?form= from the URL; production always uses the default form. */}
      {process.env.NODE_ENV === "development" ? (
        <Suspense fallback={null}>
          <DevFormPicker />
        </Suspense>
      ) : (
        <VoiceSession formId={DEFAULT_FORM_ID} />
      )}
    </main>
  );
}
