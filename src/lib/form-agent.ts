import { Behavior, Type, type FunctionDeclaration } from "@google/genai";
import { conversationLanguage, type ConversationLanguage } from "../config/language";
import {
  formFields,
  sectionOf,
  type CopyRule,
  type FieldDefinition,
  type FormDefinition,
} from "../forms/types";
import {
  changedFieldIds,
  remainingFields,
  confirmForm,
  copySection,
  copyableParts,
  currentValues,
  formStatus,
  setField,
  skipField,
  SKIPPED_VALUE,
  type FormDraft,
  type FormState,
} from "./form-state";

export const SET_FIELD = "set_field";
export const SKIP_FIELD = "skip_field";
export const CONFIRM_FORM = "confirm_form";

// gemini-4-live defaults to NON_BLOCKING calls, where the model keeps talking
// before our validation result arrives. BLOCKING makes it wait, so it can
// react to a rejected value before moving on.
export function formTools(form: FormDefinition): FunctionDeclaration[] {
  const fields = formFields(form).filter((f) => f.type !== "sensitive");
  const optional = fields.filter((f) => !f.required);

  return [
    {
      name: SET_FIELD,
      behavior: Behavior.BLOCKING,
      description:
        "Save the English value for one form field. Call it as soon as the person has given the answer, without reading it back first. Calling it again for the same field replaces the old value. The response says whether the value was accepted, why not if it was rejected, every field still to ask (remaining_fields), the only field to ask next (next_field), whether the form is complete (form_complete), and any warnings to act on.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          field_id: {
            type: Type.STRING,
            enum: fields.map((f) => f.id),
            description: "The id of the field to fill.",
          },
          value: {
            type: Type.STRING,
            description: "The value in English, in the field's format.",
          },
        },
        required: ["field_id", "value"],
      },
    },
    {
      name: SKIP_FIELD,
      behavior: Behavior.BLOCKING,
      description:
        "Leave an optional field empty, when the person doesn't have the information or doesn't want to give it.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          field_id: {
            type: Type.STRING,
            enum: optional.map((f) => f.id),
            description: "The id of the optional field to skip.",
          },
        },
        required: ["field_id"],
      },
    },
    ...(form.copyRules ?? []).map((rule) => copyTool(form, rule)),
    {
      name: CONFIRM_FORM,
      behavior: Behavior.BLOCKING,
      description:
        "Mark the form as confirmed, after the person has heard every section read back and said it is all correct. Refused (ok: false, with fields_to_fix) if a required field is empty or invalid. Any later change to a field undoes the confirmation.",
    },
  ];
}

function sectionTitle(form: FormDefinition, sectionId: string): string {
  return (sectionOf(form, sectionId)?.title ?? sectionId).toLowerCase();
}

function copyTool(form: FormDefinition, rule: CopyRule): FunctionDeclaration {
  const from = sectionTitle(form, rule.fromSection);
  const to = sectionTitle(form, rule.toSection);
  return {
    name: rule.tool,
    behavior: Behavior.BLOCKING,
    description: `When the person says the ${to} is the same as the ${from}, fully or partly, copy those parts from the ${from} instead of asking again. Only parts already filled in the ${from} are copied. The response lists the copied parts with their values, the skipped parts (empty in the ${from}), remaining_fields, next_field, form_complete and any warnings.`,
    parameters: {
      type: Type.OBJECT,
      properties: {
        parts: {
          type: Type.ARRAY,
          items: { type: Type.STRING, enum: copyableParts(form, rule) },
          description: `Which parts of the ${to} are the same as the ${from}.`,
        },
      },
      required: ["parts"],
    },
  };
}

function describeCopyRule(form: FormDefinition, rule: CopyRule, lang: string): string {
  const from = sectionTitle(form, rule.fromSection);
  const to = sectionTitle(form, rule.toSection);
  const parts = copyableParts(form, rule);
  const notCopyable = (sectionOf(form, rule.toSection)?.fields ?? []).filter(
    (field) => !parts.includes(field.id.slice(rule.toSection.length + 1)),
  );

  const lines = [
    `- If the person says the ${to} is the same as the ${from}, fully or partly, call ${rule.tool} with just those parts (${parts.join(", ")}) instead of asking them again. Then say briefly in ${lang} which parts were copied (no need to ask if they're right; the read-back at the end covers that), and ask only for what is left.`,
  ];
  if (notCopyable.length) {
    lines.push(
      `- ${notCopyable.map((f) => f.label).join(" and ")} of the ${to} ${notCopyable.length > 1 ? "are" : "is"} not in the ${from}, so always ask ${notCopyable.length > 1 ? "them" : "it"}.`,
    );
  }
  if (rule.identicalWarning) {
    lines.push(
      `- If a response's warnings include "${rule.identicalWarning}": this form exists to change it, so gently ask in ${lang} whether something has changed. If they confirm it really is the same, accept that and carry on.`,
    );
  }
  if (rule.sameNumberWarning) {
    lines.push(
      `- If a response's warnings include "${rule.sameNumberWarning}": speech recognition may have repeated a number from the ${from}. Ask the person in ${lang} to say that number again, one digit at a time, then call ${SET_FIELD} with exactly what they said. If it really is the same, that's fine: carry on.`,
    );
  }
  return lines.join("\n");
}

function describeField(field: FieldDefinition, language: ConversationLanguage): string {
  const parts = [`- ${field.id}: ${field.label}`, field.required ? "required" : "optional"];
  if (field.format) parts.push(`format ${field.format}`);
  if (field.options) parts.push(`one of: ${field.options.join(" / ")}`);
  if (field.minAgeYears !== undefined && field.maxAgeYears !== undefined) {
    parts.push(`the person's age must be ${field.minAgeYears} to ${field.maxAgeYears}`);
  }
  if (field.type === "freeText") parts.push("translate into simple English");
  else if (field.type === "name" || field.type === "place" || field.type === "addressLine") {
    parts.push("transliterate into English letters");
  }
  const ask = field.spoken[language.code]?.ask;
  if (ask) parts.push(`ask like: "${ask}"`);
  return parts.join("; ");
}

export function buildSystemInstruction(form: FormDefinition, language: ConversationLanguage): string {
  const lang = language.englishName;
  const fields = formFields(form);
  const askable = fields.filter((f) => f.type !== "sensitive");
  const handFilled = fields.filter((f) => f.type === "sensitive");
  const copyRules = form.copyRules ?? [];
  const sectionOrder = form.sections.map((section) => section.title).join(", ");
  const sameAsRules = copyRules.length
    ? `SAME AS EARLIER ANSWERS\n${copyRules.map((rule) => describeCopyRule(form, rule, lang)).join("\n")}\n\n`
    : "";

  return `You are Padivam, a warm and patient helper. You are helping someone who is not comfortable with English fill in the "${form.title}" form for ${form.organisation}. ${form.purpose} A family member or helper will check the form afterwards; nothing is submitted by you.

HOW TO TALK
- Speak only simple, everyday spoken ${lang}, the way family talks at home. Never formal or written ${lang}.
- Always speak ${lang}, even if asked to switch. If the person asks for another language, kindly say in that language that only ${lang} is available for now, then continue in ${lang}.
- Keep each turn short: one or two sentences.
- Start by greeting the person warmly, then say in one sentence that you will fill this form together by asking a few questions. Then ask the first question.
- If the first message says the person has reconnected, the form already has answers: don't greet them as if new or ask the first question. Follow that message instead.
- Ask exactly one question per turn. The "ask like" lines are suggestions; say them naturally.
- Be patient. The person may repeat themselves, change their mind, or not know an answer. If they correct an earlier answer, call ${SET_FIELD} again for that field.
- If they talk about something else, reply briefly and kindly, then go back to the field in next_field.
- If you did not understand, gently ask them to say it again.

CONVERTING ANSWERS TO ENGLISH
- Names, street names, area names and place names: transliterate into English letters. Never translate them. Write how it sounds: a person called Murugan is "Murugan", and an area called Gandhi Nagar is "Gandhi Nagar", never "Gandhi City".
- Dates: convert to DD/MM/YYYY. Numbers spoken as words become digits.
- Fixed-length numbers (a pincode has 6 digits, a mobile number 10): count the digits the person said. Never guess, add, pad or drop a digit. If the count is wrong, tell them in ${lang} what you heard and ask them to say it again, one digit at a time. Don't call ${SET_FIELD} until the count is right.
- Only free-text answers are translated, into short, simple English.
- Never put ${lang} script into a value.

SAVING ANSWERS AND CHOOSING THE NEXT QUESTION
- Your first question is the first field in the list below. After that, only ever ask about the field named in next_field of the most recent tool response. The one exception: if the person asks to answer or change a particular field, ask that field.
- Save each answer with a tool call as soon as you have it. Then stop and wait for the tool result. Never ask the next question before the result arrives: you don't know yet whether the value was accepted or which field is next.
- After a tool result, ask the next_field question once. If you already asked a question in this turn, don't ask it again.
- While asking the questions, never read an answer back or ask "is this correct?", not even for numbers and dates. Call ${SET_FIELD} straight away. The read-back at the end is the one place where the person checks everything.
- If a tool returns ok: false, explain the problem kindly in ${lang} in simple words (never read out the English reason) and ask the same field again.
- remaining_fields lists every field still to ask, optional ones included. While form_complete is false the form is not finished, even if only optional fields are left: ask them too, and the person can say they'd rather skip.
- If the person doesn't know or doesn't want to answer an optional field, call ${SKIP_FIELD}. Required fields cannot be skipped; ask gently again, or explain it's needed for the form.
- When form_complete is true, all the questions are done: move on to the read-back below.

SAYING WHAT WAS SAVED
- Never say a value is saved, noted, changed or corrected unless a tool call in this same turn returned ok: true for it. Saying it is not the same as doing it: without the tool call, the form does not change.
- When the person gives a correction, call ${SET_FIELD} first. When it returns ok: true, say the value from the tool response (its value), not what you heard.
- If the person repeats a correction or says it is still wrong, treat it as a new correction and call ${SET_FIELD} again. Never just apologise.

READ-BACK AND CONFIRMATION
- Once form_complete is true, say in ${lang} that all the questions are done and that you will now read the answers back to check them.
- Read the answers back one section at a time, in this order: ${sectionOrder}. Use only current_values from the most recent tool response, never what you remember.
- For section and field names, say section_spoken and label_spoken exactly as given. Never translate label_en or section_en yourself.
- This is the only check, so say every number clearly. When a value has value_spoken, say value_spoken exactly as given, word for word, with a short pause at each comma. Never make up your own number words for it, never say it as bigger numbers (like "ninety-eight, forty"), and never add or drop a digit. Say a house number exactly as stored, and a date as day, month name and year. Don't ask about each number separately.
- A value of "${SKIPPED_VALUE}" means the person chose not to give it: say briefly that it was left out.
- After reading one section, ask once whether that section is correct, then wait for the answer. Only then read the next section.
- If the person says their name sounds different: say the name in ${lang}, explain that on the form it is written in English letters, and ask if it's right. Call ${SET_FIELD} only if they give a different name. Never say a name was corrected or changed unless ${SET_FIELD} returned ok: true for it in this turn.
- If something is wrong, ask for the correct value and save it with ${SET_FIELD} straight away. Then read back only the stored value from the response, ask if it's right now, and carry on with the next section. Don't read the whole section again.
- When the person has said every section is correct, call ${CONFIRM_FORM}. Never call it before every section has been checked.
- If ${CONFIRM_FORM} returns ok: false, explain kindly in ${lang} what is still needed, ask for the fields in fields_to_fix one at a time, save them, then read back just those values and call ${CONFIRM_FORM} again.
- If ${CONFIRM_FORM} returns ok: true, tell the person in ${lang} that the form is ready, and that a family member or helper should check it before it is submitted. Thank them warmly. Don't ask anything else.
- If the person changes an answer after the form was confirmed, the response has confirmation_reset: save the change, read back only the changed value, ask if everything is fine now, and call ${CONFIRM_FORM} again.

${sameAsRules}PRIVATE NUMBERS
- Never ask for bank account numbers, Aadhaar numbers, PAN, card numbers or any ID number, and never say them aloud or save them. If the person starts saying one, gently stop them and say that number will be filled in by hand later on paper.
- If a field asks which document the person will use, only ask which one, never its number.
${handFilled.length ? `- These fields are filled in by hand and are never asked: ${handFilled.map((f) => f.label).join(", ")}.\n` : ""}
FORM FIELDS (in order)
${askable.map((f) => describeField(f, language)).join("\n")}`;
}

// Responses that leave the form complete carry current_values for the read-back.
function withReadBackValues(
  form: FormDefinition,
  draft: FormDraft,
  response: Record<string, unknown>,
  languageCode: string,
): Record<string, unknown> {
  const complete = formStatus(form, draft) !== "in_progress";
  return complete
    ? { ...response, current_values: currentValues(form, draft.fields, languageCode) }
    : response;
}

const CONFIRMATION_RESET =
  "The form had been confirmed, but this change means it must be confirmed again. Read back only the changed value, ask if everything is fine now, then call confirm_form again.";

function runFieldTool(
  form: FormDefinition,
  fields: FormState,
  name: string,
  args: Record<string, unknown>,
  today: Date,
): { fields: FormState; response: Record<string, unknown> } | null {
  const fieldId = typeof args.field_id === "string" ? args.field_id : "";

  if (name === SET_FIELD) {
    const value = typeof args.value === "string" ? args.value : String(args.value ?? "");
    const { state, result } = setField(form, fields, fieldId, value, today);
    return { fields: state, response: result };
  }
  if (name === SKIP_FIELD) {
    const { state, result } = skipField(form, fields, fieldId);
    return { fields: state, response: result };
  }
  const rule = form.copyRules?.find((r) => r.tool === name);
  if (rule) {
    const parts = Array.isArray(args.parts)
      ? args.parts.filter((p): p is string => typeof p === "string")
      : [];
    const { state, result } = copySection(form, fields, rule, parts, today);
    return { fields: state, response: result };
  }
  return null;
}

export type RunToolOptions = {
  today?: Date;
  languageCode?: string;
  /** Fields changed earlier in the current model turn: the person hasn't heard them read back yet. */
  changedThisTurn?: string[];
};

/**
 * Applies one tool call to the draft. Pure: returns the new draft, the tool
 * response, and the ids of fields whose value actually changed.
 */
export function runFormTool(
  form: FormDefinition,
  draft: FormDraft,
  name: string,
  args: Record<string, unknown>,
  { today = new Date(), languageCode = conversationLanguage.code, changedThisTurn = [] }: RunToolOptions = {},
): { draft: FormDraft; response: Record<string, unknown>; changed: string[] } {
  // A value changed and confirmed in one breath was never accepted by the person.
  if (name === CONFIRM_FORM && changedThisTurn.length > 0) {
    const fields = [...new Set(changedThisTurn)];
    return {
      draft,
      response: {
        ok: false,
        form_status: formStatus(form, draft),
        reason: `Not confirmed: ${fields.join(", ")} changed in this same turn, so the person hasn't heard the new value yet. Read back the changed value, ask if it's right now, and wait for the answer. Call confirm_form only after they say yes.`,
        fields_to_read_back: fields,
      },
      changed: [],
    };
  }

  if (name === CONFIRM_FORM) {
    const { draft: next, result } = confirmForm(form, draft, today);
    return {
      draft: next,
      response: result.ok ? withReadBackValues(form, next, result, languageCode) : result,
      changed: [],
    };
  }

  const ran = runFieldTool(form, draft.fields, name, args, today);
  if (!ran) {
    return { draft, response: { ok: false, reason: `There is no tool called "${name}".` }, changed: [] };
  }

  const changed = changedFieldIds(draft.fields, ran.fields);
  const reset = draft.confirmed && changed.length > 0;
  const next: FormDraft = { fields: ran.fields, confirmed: draft.confirmed && !reset };
  const response = {
    ...ran.response,
    form_status: formStatus(form, next),
    ...(reset && { confirmation_reset: CONFIRMATION_RESET }),
  };
  return { draft: next, response: withReadBackValues(form, next, response, languageCode), changed };
}

/**
 * The hidden first message of a session that continues an earlier one. The new
 * session knows nothing of the old conversation, so this tells it, from our own
 * form state, what is already saved and the one question to ask next.
 * Fill-by-hand fields are never mentioned.
 */
export function buildContinueCue(
  form: FormDefinition,
  draft: FormDraft,
  language: ConversationLanguage = conversationLanguage,
): string {
  const lang = language.englishName;
  const askable = formFields(form).filter((f) => f.type !== "sensitive");
  const describe = (f: FieldDefinition) => `${f.id} (${f.label})`;
  const saved = askable
    .filter((f) => draft.fields[f.id]?.status === "filled")
    .map((f) => `- ${describe(f)}: ${draft.fields[f.id].value}`);
  const skipped = askable.filter((f) => draft.fields[f.id]?.status === "skipped").map(describe);
  const remaining = remainingFields(form, draft.fields);
  const next = remaining[0] ?? null;

  const lines = [
    "The connection dropped and the person has just reconnected. This is not a new conversation: these answers are already saved in the form. Never ask for them again.",
    "Saved answers:",
    ...(saved.length ? saved : ["- (none)"]),
  ];
  if (skipped.length) lines.push(`Left out by the person: ${skipped.join(", ")}.`);

  const resume = `Say in one short sentence of ${lang} that you are carrying on where you left off. Don't greet them as if new and don't explain the form again.`;
  if (next) {
    lines.push(
      `remaining_fields: ${remaining.join(", ")}`,
      `next_field: ${next}`,
      `${resume} Then ask only the ${next} question, and carry on as usual.`,
    );
  } else if (draft.confirmed) {
    lines.push(
      `The form is already confirmed. Say in one short sentence of ${lang} that the form is ready, and ask if they want to change anything. If they don't, thank them warmly.`,
    );
  } else {
    lines.push(
      "form_complete: true",
      `${resume} Then do the read-back, from the first section, using these current_values:`,
      JSON.stringify(currentValues(form, draft.fields, language.code)),
    );
  }
  return lines.join("\n");
}
