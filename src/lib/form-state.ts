import {
  formFields,
  sectionOf,
  type CopyRule,
  type FieldDefinition,
  type FormDefinition,
} from "../forms/types";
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
  /** Something the person should be asked about, though the change was saved. */
  warning?: string;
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
    const parts = copyableParts(form, rule);
    const identical =
      parts.length > 0 &&
      parts.every((part) =>
        sameValue(state[`${rule.fromSection}.${part}`], state[`${rule.toSection}.${part}`]),
      );
    if (identical) return rule.identicalWarning;
  }
  return undefined;
}

function progress(form: FormDefinition, state: FormState, changedFieldIds: string[] = []): Progress {
  const warning = identicalWarning(form, state, changedFieldIds);
  const remaining = remainingFields(form, state);
  return {
    remaining_fields: remaining,
    next_field: remaining[0] ?? null,
    form_complete: remaining.length === 0,
    ...(warning && { warning }),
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
  if (!validation.ok) {
    return { state, result: { field_id: fieldId, ...validation, ...progress(form, state) } };
  }

  const next = { ...state, [fieldId]: { status: "filled" as const, value: validation.value } };
  return {
    state: next,
    result: { field_id: fieldId, ...validation, ...progress(form, next, [fieldId]) },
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
