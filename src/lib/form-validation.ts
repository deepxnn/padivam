import type { FieldDefinition } from "../forms/types";

// `reason` is read by the agent, which explains the problem to the person in
// their language, so it says what is wrong and what a correct value looks like.
// `helper` is shown to the family member or helper in review mode, and never
// sent to the agent.
export type ValidationResult =
  | { ok: true; value: string }
  | { ok: false; reason: string; helper: string };

const ok = (value: string): ValidationResult => ({ ok: true, value });
const fail = (reason: string, helper: string): ValidationResult => ({ ok: false, reason, helper });

const NON_ASCII = /[^\x00-\x7F]/;
const NOT_LATIN_REASON =
  "It still contains non-English letters. Write it in English letters: transliterate names and places, don't translate them.";
const ENGLISH_ONLY = "Use English letters only.";

function tidy(raw: string): string {
  return raw.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
}

function capitaliseWord(word: string, fixAllCaps: boolean): string {
  const letters = word.replace(/[^A-Za-z]/g, "");
  if (!letters) return word;
  const allLower = letters === letters.toLowerCase();
  // Short all-caps words are usually initials or abbreviations (R.K., MG Road).
  const shouting = fixAllCaps && letters.length >= 3 && letters === letters.toUpperCase();
  if (!allLower && !shouting) return word;
  const lower = word.toLowerCase();
  const first = lower.search(/[a-z0-9]/);
  // "2nd", "3b": a leading digit means there's nothing to capitalise.
  if (/[0-9]/.test(lower[first])) return word;
  return lower.slice(0, first) + lower[first].toUpperCase() + lower.slice(first + 1);
}

function capitaliseWords(value: string, fixAllCaps: boolean): string {
  return value
    .split(" ")
    .map((word) => capitaliseWord(word, fixAllCaps))
    .join(" ");
}

export function validateName(raw: string): ValidationResult {
  const value = tidy(raw);
  if (!value) return fail("The name is empty.", "Enter the name.");
  if (NON_ASCII.test(value)) return fail(NOT_LATIN_REASON, ENGLISH_ONLY);
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(value)) {
    return fail(
      "A name can only contain English letters, spaces, dots, hyphens and apostrophes.",
      "Use English letters only. Spaces, dots (.), hyphens (-) and apostrophes (') are allowed.",
    );
  }
  if (value.replace(/[^A-Za-z]/g, "").length < 2) {
    return fail("The name is too short.", "The name must have at least 2 letters.");
  }
  return ok(capitaliseWords(value, true));
}

export function validatePlace(raw: string): ValidationResult {
  const value = tidy(raw);
  if (!value) return fail("The place name is empty.", "Enter the place name.");
  if (NON_ASCII.test(value)) return fail(NOT_LATIN_REASON, ENGLISH_ONLY);
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(value)) {
    return fail(
      "A place name can only contain English letters, spaces, dots, hyphens and apostrophes.",
      "Use English letters only, without numbers. Spaces, dots (.), hyphens (-) and apostrophes (') are allowed.",
    );
  }
  return ok(capitaliseWords(value, false));
}

export function validateAddressLine(raw: string): ValidationResult {
  const value = tidy(raw);
  if (!value) return fail("The address line is empty.", "Enter the address line.");
  if (NON_ASCII.test(value)) return fail(NOT_LATIN_REASON, ENGLISH_ONLY);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ,./#'()&-]*$/.test(value)) {
    return fail(
      "An address line can only contain English letters, digits, spaces and the symbols , . / # ' ( ) & -",
      "Use English letters and numbers only. These symbols are allowed: , . / # ' ( ) & -",
    );
  }
  return ok(capitaliseWords(value, false));
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The age limits as words, e.g. "18 to 120", "at least 18". */
function ageRange(min: number | undefined, max: number | undefined): string {
  if (min !== undefined && max !== undefined) return `${min} to ${max}`;
  return min !== undefined ? `at least ${min}` : `at most ${max}`;
}

export function validateDate(
  raw: string,
  options: { minAgeYears?: number; maxAgeYears?: number } = {},
  today: Date = new Date(),
): ValidationResult {
  const value = tidy(raw);
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (!match) {
    return fail(
      "A date must be in DD/MM/YYYY format, for example 05/08/1958.",
      "Write the date as DD/MM/YYYY, for example 05/08/1958.",
    );
  }

  const [day, month, year] = match.slice(1).map(Number);
  if (month < 1 || month > 12) {
    return fail(`There is no month ${month}. The month must be 1 to 12.`, "The month must be from 01 to 12.");
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    return fail(
      `${pad2(month)}/${year} does not have a day ${day}.`,
      `That month doesn't have a day ${day}. Check the day.`,
    );
  }

  const t = { y: today.getFullYear(), m: today.getMonth() + 1, d: today.getDate() };
  const asNumber = (y: number, m: number, d: number) => y * 10000 + m * 100 + d;
  if (asNumber(year, month, day) > asNumber(t.y, t.m, t.d)) {
    return fail("That date is in the future.", "The date can't be in the future.");
  }

  const { minAgeYears: min, maxAgeYears: max } = options;
  if (min !== undefined || max !== undefined) {
    const hadBirthday = asNumber(0, t.m, t.d) >= asNumber(0, month, day);
    const age = t.y - year - (hadBirthday ? 0 : 1);
    if ((min !== undefined && age < min) || (max !== undefined && age > max)) {
      const range = ageRange(min, max);
      return fail(
        `That would make the person ${age} years old, but the age must be ${range}. Check the year with the person.`,
        `The person must be ${range} years old. This date makes them ${age}. Check the year.`,
      );
    }
  }

  return ok(`${pad2(day)}/${pad2(month)}/${year}`);
}

const MOBILE_HELPER = "Mobile number must be 10 digits starting with 6, 7, 8 or 9.";
const PINCODE_HELPER = "Pincode must be 6 digits and can't start with 0.";

export function validateMobile(raw: string): ValidationResult {
  let digits = tidy(raw).replace(/[\s()-]/g, "");
  if (digits.startsWith("+91")) digits = digits.slice(3);
  else if (/^91\d{10}$/.test(digits)) digits = digits.slice(2);
  else if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);

  if (!/^\d+$/.test(digits)) return fail("A mobile number can only contain digits.", MOBILE_HELPER);
  if (digits.length !== 10) {
    return fail(`A mobile number needs exactly 10 digits, but this has ${digits.length}.`, MOBILE_HELPER);
  }
  if (!/^[6-9]/.test(digits)) return fail("An Indian mobile number starts with 6, 7, 8 or 9.", MOBILE_HELPER);
  return ok(digits);
}

export function validatePincode(raw: string): ValidationResult {
  const digits = tidy(raw).replace(/\s/g, "");
  if (!/^\d+$/.test(digits)) return fail("A pincode can only contain digits.", PINCODE_HELPER);
  if (digits.length !== 6) {
    return fail(`A pincode has exactly 6 digits, but this has ${digits.length}.`, PINCODE_HELPER);
  }
  if (digits.startsWith("0")) return fail("A pincode cannot start with 0.", PINCODE_HELPER);
  return ok(digits);
}

export function validateEmail(raw: string): ValidationResult {
  const value = raw.replace(/\s/g, "").toLowerCase();
  if (!value) return fail("The email address is empty.", "Enter the email address.");
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(value)) {
    return fail(
      "That is not a valid email address. It should look like name@example.com.",
      "Enter a valid email address, like name@example.com.",
    );
  }
  return ok(value);
}

export function validateChoice(raw: string, options: string[]): ValidationResult {
  const wanted = tidy(raw).toLowerCase();
  const match = options.find((option) => option.toLowerCase() === wanted);
  if (!match) return fail(`It must be one of: ${options.join(", ")}.`, `Choose one of: ${options.join(", ")}.`);
  return ok(match);
}

export function validateYesNo(raw: string): ValidationResult {
  const value = tidy(raw).toLowerCase();
  if (["yes", "y", "true"].includes(value)) return ok("Yes");
  if (["no", "n", "false"].includes(value)) return ok("No");
  return fail('The answer must be "Yes" or "No".', 'Choose "Yes" or "No".');
}

const FREE_TEXT_MAX = 300;

export function validateFreeText(raw: string): ValidationResult {
  const value = tidy(raw);
  if (!value) {
    return fail("The text is empty. Use skip_field if the person doesn't want to answer.", "Enter some text.");
  }
  if (NON_ASCII.test(value)) {
    return fail("It is not in English yet. Translate it into simple English.", "Write it in English only.");
  }
  if (value.length > FREE_TEXT_MAX) {
    return fail(
      `It is too long. Keep it under ${FREE_TEXT_MAX} characters.`,
      `Keep it under ${FREE_TEXT_MAX} characters (now ${value.length}).`,
    );
  }
  return ok(value[0].toUpperCase() + value.slice(1));
}

export function validateField(
  field: FieldDefinition,
  raw: string,
  today: Date = new Date(),
): ValidationResult {
  switch (field.type) {
    case "name":
      return validateName(raw);
    case "place":
      return validatePlace(raw);
    case "addressLine":
      return validateAddressLine(raw);
    case "date":
      return validateDate(raw, { minAgeYears: field.minAgeYears, maxAgeYears: field.maxAgeYears }, today);
    case "phone":
      return validateMobile(raw);
    case "email":
      return validateEmail(raw);
    case "pincode":
      return validatePincode(raw);
    case "choice":
      return validateChoice(raw, field.options ?? []);
    case "yesNo":
      return validateYesNo(raw);
    case "freeText":
      return validateFreeText(raw);
    case "sensitive":
      return fail("This field is filled in by hand. Never ask for it.", "Fill this in by hand on the printed form.");
  }
}
