"use client";

import { useEffect, useState } from "react";
import type { FormDefinition } from "@/forms/types";
import { buildFilledPdf, pdfFileName } from "@/lib/fill-pdf";
import { formStatus, type FormDraft } from "@/lib/form-state";

// Tied to the draft it was made from, so a later change can never show a stale PDF.
type Pdf = { draft: FormDraft } & ({ url: string; fileName: string } | { error: string });

const WAITING_REASON = {
  in_progress: "The PDF is made once every question is answered and confirmed.",
  ready_to_confirm: "The PDF is made once the answers have been read back and confirmed.",
};

const BUTTON =
  "rounded-lg px-4 py-2 text-base font-medium focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300";
const ENABLED = "bg-emerald-600 text-white hover:bg-emerald-700";
const DISABLED = "cursor-not-allowed bg-zinc-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-500";

export default function PdfActions({ form, draft }: { form: FormDefinition; draft: FormDraft }) {
  const [pdf, setPdf] = useState<Pdf | null>(null);

  useEffect(() => {
    if (!draft.confirmed) return;
    let cancelled = false;
    let url: string | null = null;
    const today = new Date();

    buildFilledPdf(form, draft.fields, today).then(
      (bytes) => {
        if (cancelled) return;
        // pdf-lib's types predate typed-array generics; its output is ArrayBuffer-backed.
        const data = bytes as Uint8Array<ArrayBuffer>;
        url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
        setPdf({ draft, url, fileName: pdfFileName(form, today) });
      },
      (err: unknown) => {
        if (cancelled) return;
        const detail = err instanceof Error ? err.message : String(err);
        setPdf({ draft, error: `Could not make the PDF. ${detail}` });
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [form, draft]);

  const status = formStatus(form, draft);
  const current = pdf?.draft === draft ? pdf : null;

  if (status !== "confirmed") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled className={`${BUTTON} ${DISABLED}`}>
            Preview PDF
          </button>
          <button type="button" disabled className={`${BUTTON} ${DISABLED}`}>
            Download PDF
          </button>
        </div>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{WAITING_REASON[status]}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {current && "url" in current ? (
        <div className="flex flex-wrap gap-2">
          <a href={current.url} target="_blank" rel="noopener" className={`${BUTTON} ${ENABLED}`}>
            Preview PDF
          </a>
          <a href={current.url} download={current.fileName} className={`${BUTTON} ${ENABLED}`}>
            Download PDF
          </a>
        </div>
      ) : current ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {current.error}
        </p>
      ) : (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Preparing the PDF…</p>
      )}
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        A family member or helper should check every detail before it is submitted.
      </p>
    </div>
  );
}
