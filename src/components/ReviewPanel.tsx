"use client";

import { useState, type FormEvent } from "react";
import type { FieldDefinition, FormDefinition } from "@/forms/types";
import { formStatus, type FormDraft } from "@/lib/form-state";
import { editInReview, reviewWarnings, type ReviewState } from "@/lib/review";
import { FormStatusBadge, STATUS_LABEL } from "./FormPanel";
import PdfActions, { BUTTON } from "./PdfActions";

type Props = {
  form: FormDefinition;
  draft: FormDraft;
  review: ReviewState;
  languageCode: string;
  onChange: (draft: FormDraft, review: ReviewState) => void;
  onClose: () => void;
};

// Every field gets the same look, so none seems more important to check than another.
const BADGE = "rounded-full bg-zinc-200 px-3 py-1 text-sm font-medium text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100";
const WARNING = "text-base text-zinc-700 dark:text-zinc-300";
const INPUT =
  "w-full rounded-lg border-2 border-zinc-300 bg-white px-3 py-2 text-lg focus:border-emerald-600 focus:outline-none dark:border-zinc-600 dark:bg-zinc-950";

function without(map: Record<string, string>, key: string): Record<string, string> {
  const rest = { ...map };
  delete rest[key];
  return rest;
}

function choicesFor(field: FieldDefinition): string[] | null {
  if (field.type === "choice") return field.options ?? [];
  if (field.type === "yesNo") return ["Yes", "No"];
  return null;
}

export default function ReviewPanel({ form, draft, review, languageCode, onChange, onClose }: Props) {
  // What the helper has typed but not saved yet, by field id.
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const warnings = reviewWarnings(form, draft.fields);

  const stored = (id: string) => draft.fields[id]?.value ?? "";
  const isDirty = (id: string) => id in inputs && inputs[id] !== stored(id);
  const unsaved = Object.keys(inputs).filter(isDirty);

  function changeInput(id: string, value: string) {
    setInputs((prev) => ({ ...prev, [id]: value }));
    setErrors((prev) => without(prev, id));
    // Any change after ticking means the helper has to check again.
    if (review.checked) onChange(draft, { ...review, checked: false });
  }

  function forget(id: string) {
    setInputs((prev) => without(prev, id));
    setErrors((prev) => without(prev, id));
  }

  function save(event: FormEvent, id: string) {
    event.preventDefault();
    if (!isDirty(id)) return forget(id);
    const result = editInReview(form, draft, review, id, inputs[id]);
    if (!result.ok) {
      setErrors((prev) => ({ ...prev, [id]: result.error }));
      return;
    }
    forget(id);
    onChange(result.draft, result.review);
  }

  return (
    <section aria-label={`Review: ${form.title}`} className="flex w-full flex-col gap-6 text-left">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{form.organisation}</p>
            <h2 className="text-2xl font-semibold">Review: {form.title}</h2>
          </div>
          <FormStatusBadge status={formStatus(form, draft)} reviewed={review.checked} />
        </div>
        <p className="text-base text-zinc-700 dark:text-zinc-300">
          For the family member or helper: check every field carefully, fix anything wrong, then download or share.
        </p>
        <div>
          <button
            type="button"
            onClick={onClose}
            className={`${BUTTON} border-2 border-zinc-300 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800`}
          >
            Back to the form
          </button>
        </div>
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
              const fieldState = draft.fields[field.id] ?? { status: "empty" };
              const fieldWarnings = warnings.fields[field.id] ?? [];
              const edited = review.edited.includes(field.id);
              const error = errors[field.id];
              const inputId = `review-${field.id}`;
              const errorId = `${inputId}-error`;
              const value = inputs[field.id] ?? stored(field.id);
              const choices = choicesFor(field);
              return (
                <li
                  key={field.id}
                  className="flex flex-col gap-2 rounded-lg bg-zinc-50 px-4 py-3 dark:bg-zinc-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <label htmlFor={field.type === "sensitive" ? undefined : inputId} className="min-w-0">
                      <span className="block text-base font-medium">
                        {field.label}
                        {!field.required && <span className="ml-1 text-sm font-normal text-zinc-500"> (optional)</span>}
                      </span>
                      {field.spoken[languageCode] && (
                        <span className="block text-sm text-zinc-500 dark:text-zinc-400">
                          {field.spoken[languageCode].label}
                        </span>
                      )}
                    </label>
                    <div className="flex flex-wrap justify-end gap-1">
                      <span className={BADGE}>{STATUS_LABEL[fieldState.status]}</span>
                      {edited && <span className={BADGE}>Edited in review</span>}
                    </div>
                  </div>

                  {field.type === "sensitive" ? (
                    <p className="text-lg">Fill by hand on the printed form</p>
                  ) : (
                    <form onSubmit={(e) => save(e, field.id)} className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1 basis-56">
                        {choices ? (
                          <select
                            id={inputId}
                            value={value}
                            onChange={(e) => changeInput(field.id, e.target.value)}
                            aria-invalid={Boolean(error)}
                            aria-describedby={error ? errorId : undefined}
                            className={INPUT}
                          >
                            {(!field.required || value === "") && <option value="">{field.required ? "—" : "(skipped)"}</option>}
                            {choices.map((choice) => (
                              <option key={choice} value={choice}>
                                {choice}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            id={inputId}
                            value={value}
                            onChange={(e) => changeInput(field.id, e.target.value)}
                            placeholder={field.required ? undefined : "(skipped)"}
                            inputMode={field.type === "phone" || field.type === "pincode" ? "numeric" : undefined}
                            type={field.type === "email" ? "email" : "text"}
                            autoComplete="off"
                            aria-invalid={Boolean(error)}
                            aria-describedby={error ? errorId : undefined}
                            className={INPUT}
                          />
                        )}
                        {error && (
                          <p id={errorId} role="alert" className="mt-1 text-base text-red-700 dark:text-red-300">
                            {error}
                          </p>
                        )}
                      </div>
                      {isDirty(field.id) && (
                        <>
                          <button type="submit" className={`${BUTTON} bg-emerald-600 text-white hover:bg-emerald-700`}>
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => forget(field.id)}
                            className={`${BUTTON} border-2 border-zinc-300 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800`}
                          >
                            Undo
                          </button>
                        </>
                      )}
                    </form>
                  )}
                  {fieldWarnings.map((warning) => (
                    <p key={warning} className={WARNING}>
                      {warning}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
          {(warnings.sections[section.id] ?? []).map((warning) => (
            <p key={warning} className={WARNING}>
              {warning}
            </p>
          ))}
        </div>
      ))}

      <div className="flex flex-col gap-3 rounded-xl border-2 border-zinc-200 bg-background p-4 dark:border-zinc-700 lg:sticky lg:bottom-0">
        <label className="flex items-start gap-3 text-lg font-medium">
          <input
            type="checkbox"
            checked={review.checked}
            disabled={unsaved.length > 0}
            onChange={(e) => onChange(draft, { ...review, checked: e.target.checked })}
            className="mt-1 h-6 w-6 shrink-0 accent-emerald-600"
          />
          I have checked every detail with the person
        </label>
        {unsaved.length > 0 && (
          <p className="text-sm text-zinc-700 dark:text-zinc-300">Save or undo your changes first.</p>
        )}
        <PdfActions form={form} draft={draft} reviewed={review.checked} />
      </div>
    </section>
  );
}
