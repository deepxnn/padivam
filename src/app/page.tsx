import { Suspense } from "react";
import DevFormPicker from "@/components/DevFormPicker";
import VoiceSession from "@/components/VoiceSession";
import { conversationLanguage } from "@/config/language";
import { DEFAULT_FORM_ID } from "@/forms";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center gap-4 px-4 py-4 text-center lg:gap-8 lg:p-8 lg:pt-16">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold lg:text-4xl">Padivam</h1>
        <p className="hidden text-lg text-zinc-700 lg:block dark:text-zinc-300">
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
