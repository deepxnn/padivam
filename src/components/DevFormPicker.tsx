"use client";

import { useSearchParams } from "next/navigation";
import { DEFAULT_FORM_ID, findForm } from "@/forms";
import VoiceSession from "./VoiceSession";

/** Development only: picks the form from ?form=<id>, e.g. ?form=quick-test. */
export default function DevFormPicker() {
  const requested = useSearchParams().get("form");
  const formId = findForm(requested, true)?.id ?? DEFAULT_FORM_ID;
  return <VoiceSession key={formId} formId={formId} />;
}
