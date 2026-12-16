import { addressChangeForm } from "./address-change.ts";
import type { FieldDefinition, FormDefinition, FormSection } from "./types.ts";

// A short form for development voice tests. It reuses the address change
// form's sections and fields, so labels and questions stay identical.

function section(id: string, fieldIds: string[]): FormSection {
  const source = addressChangeForm.sections.find((s) => s.id === id);
  if (!source) throw new Error(`No section "${id}" in the address change form.`);
  const fields = fieldIds.map((fieldId): FieldDefinition => {
    const field = source.fields.find((f) => f.id === fieldId);
    if (!field) throw new Error(`No field "${fieldId}" in section "${id}".`);
    return field;
  });
  return { ...source, fields };
}

export const quickTestForm: FormDefinition = {
  id: "quick-test",
  title: "Quick Test",
  organisation: addressChangeForm.organisation,
  purpose: "A short version of the address change form, for testing.",
  pdfTemplate: "/forms/sample-bank-quick-test.pdf",
  sections: [
    section("personal", ["fullName", "dateOfBirth", "mobile", "accountNumber"]),
    section("oldAddress", ["oldAddress.line", "oldAddress.pincode"]),
    section("newAddress", ["newAddress.line", "newAddress.pincode"]),
    section("other", ["jointAccount", "reason"]),
  ],
  copyRules: addressChangeForm.copyRules,
};
