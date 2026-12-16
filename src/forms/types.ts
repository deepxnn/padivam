export type FieldType =
  | "name" // a person's name
  | "place" // area, city, district, state
  | "addressLine" // house number and street
  | "date"
  | "phone" // Indian mobile number
  | "email"
  | "pincode"
  | "choice"
  | "yesNo"
  | "freeText" // translated into simple English
  | "sensitive"; // never asked; always filled by hand

/** How the field is shown and asked in one conversation language. */
export type SpokenField = {
  label: string;
  /** A suggested way to ask the question. Absent for fields that are never asked. */
  ask?: string;
};

export type FieldDefinition = {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Keyed by conversation language code, e.g. "ta-IN". */
  spoken: Record<string, SpokenField>;
  /** Human-readable target format, e.g. "DD/MM/YYYY". */
  format?: string;
  /** Allowed values, in English, for "choice" fields. */
  options?: string[];
  /** For dates of birth: reject dates that would make the person younger than this. */
  minAgeYears?: number;
  /** For dates of birth: reject dates that would make the person older than this. */
  maxAgeYears?: number;
};

export type FormSection = {
  id: string;
  title: string;
  /** Keyed by conversation language code. */
  spokenTitle: Record<string, string>;
  fields: FieldDefinition[];
};

/**
 * Lets the agent fill one section from another when the person says they're the
 * same ("the new address is the same as the old one"). Fields are paired by the
 * part of their id after the section id: "oldAddress.city" ↔ "newAddress.city".
 */
export type CopyRule = {
  /** Tool name the agent calls, e.g. "copy_from_old_address". */
  tool: string;
  fromSection: string;
  toSection: string;
  /**
   * Returned with any change to toSection that leaves every paired part equal
   * to fromSection. A warning, not a refusal: the person may confirm it.
   */
  identicalWarning?: string;
  /**
   * Returned when set_field stores a value containing digits (a house number,
   * a pincode) that is identical to the paired fromSection value. Speech
   * recognition tends to repeat a number it has just heard, so the agent asks
   * for it again digit by digit.
   */
  sameNumberWarning?: string;
  /** How identicalWarning is shown to the family member or helper in review mode. */
  identicalHelperWarning?: string;
  /** How sameNumberWarning is shown to the family member or helper in review mode. */
  sameNumberHelperWarning?: string;
};

export type FormDefinition = {
  id: string;
  title: string;
  organisation: string;
  /** One English sentence for the agent: what this form is for. */
  purpose: string;
  sections: FormSection[];
  copyRules?: CopyRule[];
  /**
   * URL path (under public/) of the fillable PDF version of this form. Its
   * fields are named after the field ids, so filling is a direct mapping.
   */
  pdfTemplate?: string;
};

export function sectionOf(form: FormDefinition, sectionId: string): FormSection | undefined {
  return form.sections.find((section) => section.id === sectionId);
}

export function formFields(form: FormDefinition): FieldDefinition[] {
  return form.sections.flatMap((section) => section.fields);
}
