"use client";

import { useEffect, useState } from "react";
import type { FormDefinition } from "@/forms/types";
import { buildFilledPdf, pdfFileName } from "@/lib/fill-pdf";
import type { FormDraft } from "@/lib/form-state";

type ReadyPdf = { url: string; file: File; canShareFile: boolean };

// Tied to what it was made from, so a later change can never show a stale PDF.
type Pdf = { draft: FormDraft; reviewed: boolean } & (ReadyPdf | { error: string });

export const BUTTON =
  "rounded-lg px-4 py-2 text-base font-medium focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300";
export const ENABLED = "bg-emerald-600 text-white hover:bg-emerald-700";
export const DISABLED = "cursor-not-allowed bg-zinc-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-500";

type ButtonsProps = {
  /** Undefined until the PDF is ready. */
  pdf?: ReadyPdf;
  /** True once the helper has ticked that they checked every detail. */
  reviewed: boolean;
  onDownload: () => void;
  onShare: () => void;
};

/** Preview is always allowed; Download and Share wait for the helper's check. */
export function PdfButtons({ pdf, reviewed, onDownload, onShare }: ButtonsProps) {
  const enabled = Boolean(pdf) && reviewed;
  return (
    <div className="flex flex-wrap gap-2">
      {pdf ? (
        <a href={pdf.url} target="_blank" rel="noopener" className={`${BUTTON} ${ENABLED}`}>
          Preview PDF
        </a>
      ) : (
        <button type="button" disabled className={`${BUTTON} ${DISABLED}`}>
          Preview PDF
        </button>
      )}
      <button
        type="button"
        disabled={!enabled}
        onClick={onDownload}
        className={`${BUTTON} ${enabled ? ENABLED : DISABLED}`}
      >
        Download PDF
      </button>
      {pdf?.canShareFile && (
        <button
          type="button"
          disabled={!enabled}
          onClick={onShare}
          className={`${BUTTON} ${enabled ? ENABLED : DISABLED}`}
        >
          Share PDF
        </button>
      )}
    </div>
  );
}

export default function PdfActions({
  form,
  draft,
  reviewed,
}: {
  form: FormDefinition;
  draft: FormDraft;
  reviewed: boolean;
}) {
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    if (!draft.confirmed) return;
    let cancelled = false;
    let url: string | null = null;
    const today = new Date();

    buildFilledPdf(form, draft.fields, today, reviewed).then(
      (bytes) => {
        if (cancelled) return;
        // pdf-lib's types predate typed-array generics; its output is ArrayBuffer-backed.
        const data = bytes as Uint8Array<ArrayBuffer>;
        const file = new File([data], pdfFileName(form, today), { type: "application/pdf" });
        url = URL.createObjectURL(file);
        // Sharing files works mostly on phones; elsewhere the Share button is hidden.
        const canShareFile = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
        setPdf({ draft, reviewed, url, file, canShareFile });
      },
      (err: unknown) => {
        if (cancelled) return;
        const detail = err instanceof Error ? err.message : String(err);
        setPdf({ draft, reviewed, error: `Could not make the PDF. ${detail}` });
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [form, draft, reviewed]);

  const current = pdf?.draft === draft && pdf.reviewed === reviewed ? pdf : null;
  const ready = current && "url" in current ? current : undefined;

  function download() {
    if (!ready || !reviewed) return;
    const link = document.createElement("a");
    link.href = ready.url;
    link.download = ready.file.name;
    link.click();
  }

  async function share() {
    if (!ready || !reviewed) return;
    setShareError(null);
    try {
      await navigator.share({ files: [ready.file], title: ready.file.name });
    } catch (err) {
      // The person closed the share sheet: nothing went wrong.
      if (err instanceof DOMException && err.name === "AbortError") return;
      setShareError("Could not share the PDF. Download it instead, then share the file.");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {current && "error" in current ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {current.error}
        </p>
      ) : (
        <PdfButtons pdf={ready} reviewed={reviewed} onDownload={download} onShare={share} />
      )}
      {!current && <p className="text-sm text-zinc-500 dark:text-zinc-400">Preparing the PDF…</p>}
      {shareError && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {shareError}
        </p>
      )}
    </div>
  );
}
