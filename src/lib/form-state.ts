import {
  formFields,
  sectionOf,
  type CopyRule,
  type FieldDefinition,
  type FieldType,
  type FormDefinition,
} from "../forms/types";
import { findLanguage } from "../config/language";
import { validateField } from "./form-validation";

export type FieldStatus = "empty" | "filled" | "skipped" | "handFill";
export type FieldState = { status: FieldStatus; value?: string };
export type FormState = Record<string, FieldState>;

type Progress = {
  /** Every field not yet filled or skipped, required and optional, in form order. */
  remaining_fields: string[];
  /** The first of remaining_fields: the only field to ask about next. */
  next_field: string | null;
  /** True only when remaining_fields is empty. */
  form_complete: boolean;
  /** Things the person should be asked about, though the change was saved. */
  warnings?: string[];
};

/**
 * What we stored, by section, for the read-back. Labels come from the form
 * definition in both English and the conversation language, so the model
 * never has to translate them. Fill-by-hand fields are left out.
 */
export type CurrentValues = {
  section_en: string;
  section_spoken: string;
  fields: { label_en: string; label_spoken: string; value: string; value_spoken?: string }[];
}[];

export type FormStatus = "in_progress" | "ready_to_confirm" | "confirmed";

/** The field values plus whether the person has confirmed them all. */
export type FormDraft = { fields: FormState; confirmed: boolean };

/** Sent back to the model as the response to confirm_form. */
export type ConfirmResult = {
  ok: boolean;
  form_status: FormStatus;
  reason?: string;
  fields_to_fix?: { field_id: string; problem: string }[];
};

/** Sent back to the model as the response to set_field / skip_field. */
export type ToolResult = Progress & {
  ok: boolean;
  field_id: string;
  value?: string;
  reason?: string;
};

/** Sent back to the model as the response to a copy rule's tool. */
export type CopyResult = Progress & {
  ok: boolean;
  /** Parts copied into the target section, with their values. */
  copied: Record<string, string>;
  /** Parts not copied because the source field is empty. */
  skipped: string[];
  reason?: string;
};

export function initialFormState(form: FormDefinition): FormState {
  return Object.fromEntries(
    formFields(form).map((field) => [
      field.id,
      { status: field.type === "sensitive" ? "handFill" : "empty" },
    ]),
  );
}

/** Fields still to ask, in form order. Fill-by-hand fields are never "empty", so never listed. */
export function remainingFields(form: FormDefinition, state: FormState): string[] {
  return formFields(form)
    .filter((field) => state[field.id]?.status === "empty")
    .map((field) => field.id);
}

export function nextField(form: FormDefinition, state: FormState): string | null {
  return remainingFields(form, state)[0] ?? null;
}

function findField(form: FormDefinition, fieldId: string): FieldDefinition | undefined {
  return formFields(form).find((field) => field.id === fieldId);
}

/** Parts that exist in both sections of a copy rule, in the target section's order. */
export function copyableParts(form: FormDefinition, rule: CopyRule): string[] {
  const prefix = `${rule.toSection}.`;
  return (sectionOf(form, rule.toSection)?.fields ?? [])
    .map((field) => field.id.slice(prefix.length))
    .filter((part) => findField(form, `${rule.fromSection}.${part}`));
}

function sameValue(a: FieldState | undefined, b: FieldState | undefined): boolean {
  return (
    a?.status === "filled" &&
    b?.status === "filled" &&
    a.value?.toLowerCase() === b.value?.toLowerCase()
  );
}

/** The warning for any copy rule whose target section was touched and now matches its source. */
function identicalWarning(
  form: FormDefinition,
  state: FormState,
  changedFieldIds: string[],
): string | undefined {
  for (const rule of form.copyRules ?? []) {
    if (!rule.identicalWarning) continue;
    if (!changedFieldIds.some((id) => id.startsWith(`${rule.toSection}.`))) continue;
    if (sectionsIdentical(form, state, rule)) return rule.identicalWarning;
  }
  return undefined;
}

function sectionsIdentical(form: FormDefinition, state: FormState, rule: CopyRule): boolean {
  const parts = copyableParts(form, rule);
  return (
    parts.length > 0 &&
    parts.every((part) => sameValue(state[`${rule.fromSection}.${part}`], state[`${rule.toSection}.${part}`]))
  );
}

/** The warning for a value with digits that was just set to exactly its paired source value. */
function sameNumberWarning(form: FormDefinition, state: FormState, fieldId: string): string | undefined {
  const target = state[fieldId];
  if (!target?.value || !/[0-9]/.test(target.value)) return undefined;
  for (const rule of form.copyRules ?? []) {
    if (!rule.sameNumberWarning || !fieldId.startsWith(`${rule.toSection}.`)) continue;
    const part = fieldId.slice(rule.toSection.length + 1);
    if (!copyableParts(form, rule).includes(part)) continue;
    if (sameValue(state[`${rule.fromSection}.${part}`], target)) return rule.sameNumberWarning;
  }
  return undefined;
}

/** `message` is the agent's wording; `helperMessage` is shown in review mode. */
export type StandingWarning = { sectionId: string; fieldId?: string; message: string; helperMessage: string };

/**
 * Copy-rule warnings that hold for the values as they are now, whenever they
 * were set: the identical-section warning on the target section, and the
 * same-number warning on each target field with digits that equals its source.
 */
export function standingWarnings(form: FormDefinition, state: FormState): StandingWarning[] {
  const warnings: StandingWarning[] = [];
  for (const rule of form.copyRules ?? []) {
    if (rule.identicalWarning && sectionsIdentical(form, state, rule)) {
      warnings.push({
        sectionId: rule.toSection,
        message: rule.identicalWarning,
        helperMessage: rule.identicalHelperWarning ?? rule.identicalWarning,
      });
    }
    for (const part of copyableParts(form, rule)) {
      const fieldId = `${rule.toSection}.${part}`;
      const message = sameNumberWarning(form, state, fieldId);
      if (message) {
        warnings.push({
          sectionId: rule.toSection,
          fieldId,
          message,
          helperMessage: rule.sameNumberHelperWarning ?? message,
        });
      }
    }
  }
  return warnings;
}

export const UNCHANGED_VALUE_WARNING =
  "This is the value already saved. If the person said it was wrong, you may have read it out wrong or heard it wrong: read the value back exactly (value_spoken, if it has one), digit by digit, and ask. If they still say it's wrong, ask them to say it digit by digit.";

// How fixed-length numbers are grouped when read back: mobile 5+5, pincode 3+3.
const SPOKEN_GROUPS: Partial<Record<FieldType, number[]>> = { phone: [5, 5], pincode: [3, 3] };

/**
 * A number as words, one per digit, in groups ("ஒன்பது ஏழு …, நாலு …"), so the
 * model reads it exactly instead of composing number words itself. Undefined
 * when the field has no grouping, the language has no digit words, or the
 * value doesn't fit the grouping.
 */
export function spokenDigits(type: FieldType, value: string, digitWords: string[] | undefined): string | undefined {
  const groups = SPOKEN_GROUPS[type];
  if (!groups || !digitWords || digitWords.length !== 10) return undefined;
  if (!/^\d+$/.test(value) || value.length !== groups.reduce((a, b) => a + b, 0)) return undefined;
  const words: string[] = [];
  let start = 0;
  for (const size of groups) {
    words.push([...value.slice(start, start + size)].map((d) => digitWords[Number(d)]).join(" "));
    start += size;
  }
  return words.join(", ");
}

export const SKIPPED_VALUE = "(skipped)";

export function currentValues(form: FormDefinition, state: FormState, languageCode: string): CurrentValues {
  return form.sections.map((section) => ({
    section_en: section.title,
    section_spoken: section.spokenTitle[languageCode] ?? section.title,
    fields: section.fields
      .filter((field) => field.type !== "sensitive")
      .map((field) => {
        const fieldState = state[field.id];
        const value = fieldState?.status === "filled" ? fieldState.value ?? "" : SKIPPED_VALUE;
        const valueSpoken = spokenDigits(field.type, value, findLanguage(languageCode)?.digitWords);
        return {
          label_en: field.label,
          label_spoken: field.spoken[languageCode]?.label ?? field.label,
          value,
          ...(valueSpoken && { value_spoken: valueSpoken }),
        };
      }),
  }));
}

function progress(
  form: FormDefinition,
  state: FormState,
  changedFieldIds: string[] = [],
  extraWarnings: (string | undefined)[] = [],
): Progress {
  const warnings = [identicalWarning(form, state, changedFieldIds), ...extraWarnings].filter(
    (w): w is string => Boolean(w),
  );
  const remaining = remainingFields(form, state);
  return {
    remaining_fields: remaining,
    next_field: remaining[0] ?? null,
    form_complete: remaining.length === 0,
    ...(warnings.length > 0 && { warnings }),
  };
}

function refusal(form: FormDefinition, state: FormState, fieldId: string): ToolResult | null {
  const field = findField(form, fieldId);
  if (!field) {
    return { ok: false, field_id: fieldId, reason: `There is no field "${fieldId}".`, ...progress(form, state) };
  }
  if (field.type === "sensitive") {
    return {
      ok: false,
      field_id: fieldId,
      reason: "This field is filled in by hand on paper. Never ask for it or say its value.",
      ...progress(form, state),
    };
  }
  return null;
}

export function setField(
  form: FormDefinition,
  state: FormState,
  fieldId: string,
  rawValue: string,
  today: Date = new Date(),
): { state: FormState; result: ToolResult } {
  const refused = refusal(form, state, fieldId);
  if (refused) return { state, result: refused };

  const validation = validateField(findField(form, fieldId)!, rawValue, today);
  // The helper's wording is for review mode only; the agent gets `reason`.
  if (!validation.ok) {
    return {
      state,
      result: { field_id: fieldId, ok: false, reason: validation.reason, ...progress(form, state) },
    };
  }

  const previous = state[fieldId];
  const unchanged = previous?.status === "filled" && previous.value === validation.value;
  const next = { ...state, [fieldId]: { status: "filled" as const, value: validation.value } };
  return {
    state: next,
    result: {
      field_id: fieldId,
      ...validation,
      ...progress(form, next, [fieldId], [
        sameNumberWarning(form, next, fieldId),
        unchanged ? UNCHANGED_VALUE_WARNING : undefined,
      ]),
    },
  };
}

export function skipField(
  form: FormDefinition,
  state: FormState,
  fieldId: string,
): { state: FormState; result: ToolResult } {
  const refused = refusal(form, state, fieldId);
  if (refused) return { state, result: refused };

  if (findField(form, fieldId)!.required) {
    return {
      state,
      result: {
        ok: false,
        field_id: fieldId,
        reason: "This field is required and cannot be skipped. Ask again gently.",
        ...progress(form, state),
      },
    };
  }

  const next = { ...state, [fieldId]: { status: "skipped" as const } };
  return { state: next, result: { ok: true, field_id: fieldId, ...progress(form, next, [fieldId]) } };
}

/** Copies filled source parts into the target section, validated like set_field. */
export function copySection(
  form: FormDefinition,
  state: FormState,
  rule: CopyRule,
  parts: string[],
  today: Date = new Date(),
): { state: FormState; result: CopyResult } {
  const allowed = copyableParts(form, rule);
  const unknown = parts.filter((part) => !allowed.includes(part));
  if (unknown.length > 0) {
    return {
      state,
      result: {
        ok: false,
        copied: {},
        skipped: [],
        reason: `These parts can't be copied: ${unknown.join(", ")}. Only these can: ${allowed.join(", ")}. Ask for the others.`,
        ...progress(form, state),
      },
    };
  }

  let next = state;
  const copied: Record<string, string> = {};
  const skipped: string[] = [];

  for (const part of new Set(parts)) {
    const source = state[`${rule.fromSection}.${part}`];
    const targetId = `${rule.toSection}.${part}`;
    if (source?.status !== "filled" || !source.value) {
      skipped.push(part);
      continue;
    }
    const { state: updated, result } = setField(form, next, targetId, source.value, today);
    if (result.ok && result.value) {
      next = updated;
      copied[part] = result.value;
    } else {
      skipped.push(part);
    }
  }

  const changed = Object.keys(copied).map((part) => `${rule.toSection}.${part}`);
  const ok = changed.length > 0;
  return {
    state: next,
    result: {
      ok,
      copied,
      skipped,
      ...(!ok && { reason: "Nothing was copied because those parts are still empty. Ask for them." }),
      ...progress(form, next, changed),
    },
  };
}

export function initialDraft(form: FormDefinition): FormDraft {
  return { fields: initialFormState(form), confirmed: false };
}

export function formStatus(form: FormDefinition, draft: FormDraft): FormStatus {
  if (draft.confirmed) return "confirmed";
  return remainingFields(form, draft.fields).length === 0 ? "ready_to_confirm" : "in_progress";
}

/** Fields whose status or value differs between two states. */
export function changedFieldIds(before: FormState, after: FormState): string[] {
  const ids = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...ids].filter(
    (id) => before[id]?.status !== after[id]?.status || before[id]?.value !== after[id]?.value,
  );
}

/** Required fields that are empty, and stored values that no longer pass validation. */
export function confirmationProblems(
  form: FormDefinition,
  state: FormState,
  today: Date = new Date(),
): { field_id: string; problem: string }[] {
  const problems: { field_id: string; problem: string }[] = [];
  for (const field of formFields(form)) {
    if (field.type === "sensitive") continue;
    const fieldState = state[field.id];
    if (fieldState?.status === "filled") {
      const check = validateField(field, fieldState.value ?? "", today);
      if (!check.ok) problems.push({ field_id: field.id, problem: check.reason });
    } else if (field.required) {
      problems.push({ field_id: field.id, problem: "Required, but has no value yet." });
    }
  }
  return problems;
}

export function confirmForm(
  form: FormDefinition,
  draft: FormDraft,
  today: Date = new Date(),
): { draft: FormDraft; result: ConfirmResult } {
  const problems = confirmationProblems(form, draft.fields, today);
  if (problems.length > 0) {
    const unconfirmed = { ...draft, confirmed: false };
    return {
      draft: unconfirmed,
      result: {
        ok: false,
        form_status: formStatus(form, unconfirmed),
        reason: "The form can't be confirmed yet: some required answers are missing or not valid.",
        fields_to_fix: problems,
      },
    };
  }
  const confirmed = { ...draft, confirmed: true };
  return { draft: confirmed, result: { ok: true, form_status: "confirmed" } };
}
