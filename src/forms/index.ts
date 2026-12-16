// Files in src/forms import each other with explicit .ts extensions, so the
// template script (scripts/make-form-template.mjs) can load them with plain Node.
import { addressChangeForm } from "./address-change.ts";
import { quickTestForm } from "./quick-test.ts";
import type { FormDefinition } from "./types.ts";

type FormEntry = { form: FormDefinition; devOnly?: boolean };

const FORMS: Record<string, FormEntry> = {
  [addressChangeForm.id]: { form: addressChangeForm },
  [quickTestForm.id]: { form: quickTestForm, devOnly: true },
};

export const DEFAULT_FORM_ID = addressChangeForm.id;

/** Every form definition, development-only ones included. */
export const allForms: FormDefinition[] = Object.values(FORMS).map((entry) => entry.form);

/** The allowlisted form with this id, or undefined. Development-only forms need allowDevOnly. */
export function findForm(id: unknown, allowDevOnly: boolean): FormDefinition | undefined {
  if (typeof id !== "string" || !Object.hasOwn(FORMS, id)) return undefined;
  const entry = FORMS[id];
  return entry.devOnly && !allowDevOnly ? undefined : entry.form;
}

export function isDevOnlyForm(id: string): boolean {
  return Object.hasOwn(FORMS, id) && FORMS[id].devOnly === true;
}

export function defaultForm(): FormDefinition {
  return FORMS[DEFAULT_FORM_ID].form;
}
