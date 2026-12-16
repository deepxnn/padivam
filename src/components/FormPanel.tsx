import type { FormDefinition } from "@/forms/types";
import { formStatus, type FieldStatus, type FormDraft, type FormStatus } from "@/lib/form-state";
import PdfActions from "./PdfActions";

const STATUS_LABEL: Record<FieldStatus, string> = {
  empty: "Empty",
  filled: "Filled",
  skipped: "Skipped",
  handFill: "Fill by hand",
};

const STATUS_STYLE: Record<FieldStatus, string> = {
  empty: "bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200",
  filled: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100",
  skipped: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  handFill: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
};

const FORM_STATUS_LABEL: Record<FormStatus, string> = {
  in_progress: "In progress",
  ready_to_confirm: "Ready to confirm",
  confirmed: "Confirmed",
};

const FORM_STATUS_STYLE: Record<FormStatus, string> = {
  in_progress: "bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100",
  ready_to_confirm: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  confirmed: "bg-emerald-600 text-white",
};

type Props = {
  form: FormDefinition;
  draft: FormDraft;
  languageCode: string;
  /** Field to highlight as the next question, if any. */
  nextFieldId: string | null;
  /** Times each field's value has changed: a field flashes whenever its count goes up. */
  changeCounts?: Record<string, number>;
};

export default function FormPanel({ form, draft, languageCode, nextFieldId, changeCounts = {} }: Props) {
  const state = draft.fields;
  const status = formStatus(form, draft);
  return (
    <section aria-label={form.title} className="flex w-full flex-col gap-6 text-left">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{form.organisation}</p>
            <h2 className="text-2xl font-semibold">{form.title}</h2>
          </div>
          <p
            role="status"
            aria-live="polite"
            className={`rounded-full px-4 py-1.5 text-base font-semibold ${FORM_STATUS_STYLE[status]}`}
          >
            {FORM_STATUS_LABEL[status]}
          </p>
        </div>
        <PdfActions form={form} draft={draft} />
      </header>

      {form.sections.map((section) => (
        <div key={section.id} className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold">
            {section.title}
            {section.spokenTitle[languageCode] && (
              <span className="ml-2 text-base font-normal text-zinc-500 dark:text-zinc-400">
                {section.spokenTitle[languageCode]}
              </span>
            )}
          </h3>

          <ul className="flex flex-col gap-2">
            {section.fields.map((field) => {
              const fieldState = state[field.id] ?? { status: "empty" };
              const isNext = field.id === nextFieldId;
              const changes = changeCounts[field.id] ?? 0;
              return (
                // A new key remounts the row, which replays the highlight animation.
                <li
                  key={`${field.id}:${changes}`}
                  aria-current={isNext ? "step" : undefined}
                  className={`flex items-start justify-between gap-4 rounded-lg border-2 px-4 py-3 ${
                    changes > 0 ? "animate-field-changed" : ""
                  } ${
                    isNext
                      ? "border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/60"
                      : "border-transparent bg-zinc-50 dark:bg-zinc-900"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-base font-medium">
                      {field.label}
                      {!field.required && (
                        <span className="ml-1 text-sm font-normal text-zinc-500"> (optional)</span>
                      )}
                    </p>
                    {field.spoken[languageCode] && (
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        {field.spoken[languageCode].label}
                      </p>
                    )}
                    <p className="mt-1 break-words text-xl">
                      {fieldState.value ?? <span className="text-zinc-400">—</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span
                      className={`rounded-full px-3 py-1 text-sm font-medium ${STATUS_STYLE[fieldState.status]}`}
                    >
                      {STATUS_LABEL[fieldState.status]}
                    </span>
                    {isNext && (
                      <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                        Next question
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
