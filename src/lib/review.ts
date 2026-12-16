import { formFields, type FormDefinition } from "../forms/types";
import { validateField } from "./form-validation";
import { changedFieldIds, setField, skipField, standingWarnings, type FormDraft, type FormState } from "./form-state";

/** The helper's review: which fields they changed, and whether they ticked "I have checked every detail". */
export type ReviewState = { edited: string[]; checked: boolean };

export function initialReview(): ReviewState {
  return { edited: [], checked: false };
}

export type ReviewWarnings = {
  /** Warnings per field id; fields without any are left out. */
  fields: Record<string, string[]>;
  /** Warnings about a whole section, by section id. */
  sections: Record<string, string[]>;
};

/**
 * The form state's warnings that hold for the current values, e.g. a new address
 * identical to the old one, in the wording meant for the helper.
 */
export function reviewWarnings(form: FormDefinition, state: FormState): ReviewWarnings {
  const warnings: ReviewWarnings = { fields: {}, sections: {} };
  for (const { sectionId, fieldId, helperMessage } of standingWarnings(form, state)) {
    const map = fieldId ? warnings.fields : warnings.sections;
    const key = fieldId ?? sectionId;
    map[key] = [...(map[key] ?? []), helperMessage];
  }
  return warnings;
}

export type ReviewEdit =
  | { ok: true; draft: FormDraft; review: ReviewState }
  | { ok: false; error: string };

/**
 * Saves a value typed by the helper, validated exactly as the agent's set_field.
 * Clearing an optional field skips it. A real change marks the field as edited
 * and unticks the "checked" box, so the helper has to check again.
 */
export function editInReview(
  form: FormDefinition,
  draft: FormDraft,
  review: ReviewState,
  fieldId: string,
  rawValue: string,
  today: Date = new Date(),
): ReviewEdit {
  const field = formFields(form).find((f) => f.id === fieldId);
  if (!field) return { ok: false, error: "There is no such field." };
  if (field.type === "sensitive") return { ok: false, error: "Fill this in by hand on the printed form." };

  const cleared = rawValue.trim() === "";
  if (cleared && field.required) return { ok: false, error: "This answer is required and can't be left empty." };
  if (!cleared) {
    const check = validateField(field, rawValue, today);
    if (!check.ok) return { ok: false, error: check.helper };
  }

  const { state, result } = cleared
    ? skipField(form, draft.fields, fieldId)
    : setField(form, draft.fields, fieldId, rawValue, today);
  if (!result.ok) return { ok: false, error: result.reason ?? "This value can't be saved." };

  if (changedFieldIds(draft.fields, state).length === 0) return { ok: true, draft, review };
  return {
    ok: true,
    draft: { ...draft, fields: state },
    review: {
      edited: review.edited.includes(fieldId) ? review.edited : [...review.edited, fieldId],
      checked: false,
    },
  };
}
