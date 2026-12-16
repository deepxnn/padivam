import { Behavior, Type, type FunctionDeclaration } from "@google/genai";
import type { ConversationLanguage } from "../config/language";
import {
  formFields,
  sectionOf,
  type CopyRule,
  type FieldDefinition,
  type FormDefinition,
} from "../forms/types";
import { copySection, copyableParts, setField, skipField, type FormState } from "./form-state";

export const SET_FIELD = "set_field";
export const SKIP_FIELD = "skip_field";

// Values the person should hear read back digit by digit before saving.
const READ_BACK_TYPES = new Set(["date", "phone", "pincode"]);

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
        "Save the English value for one form field. Call it only after the person has given the answer (and confirmed it, for numbers and dates). Calling it again for the same field replaces the old value. The response says whether the value was accepted, why not if it was rejected, every field still to ask (remaining_fields), the only field to ask next (next_field), and whether the form is complete (form_complete).",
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
    description: `When the person says the ${to} is the same as the ${from}, fully or partly, copy those parts from the ${from} instead of asking again. Only parts already filled in the ${from} are copied. The response lists the copied parts with their values, the skipped parts (empty in the ${from}), remaining_fields, next_field and form_complete.`,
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
    `- If the person says the ${to} is the same as the ${from}, fully or partly, call ${rule.tool} with just those parts (${parts.join(", ")}) instead of asking them again. Then read back in ${lang} what was copied (numbers digit by digit), and ask only for what is left.`,
  ];
  if (notCopyable.length) {
    lines.push(
      `- ${notCopyable.map((f) => f.label).join(" and ")} of the ${to} ${notCopyable.length > 1 ? "are" : "is"} not in the ${from}, so always ask ${notCopyable.length > 1 ? "them" : "it"}.`,
    );
  }
  if (rule.identicalWarning) {
    lines.push(
      `- If a response has the warning "${rule.identicalWarning}": this form exists to change it, so gently ask in ${lang} whether something has changed. If they confirm it really is the same, accept that and carry on.`,
    );
  }
  return lines.join("\n");
}

function describeField(field: FieldDefinition, language: ConversationLanguage): string {
  const parts = [`- ${field.id}: ${field.label}`, field.required ? "required" : "optional"];
  if (field.format) parts.push(`format ${field.format}`);
  if (field.options) parts.push(`one of: ${field.options.join(" / ")}`);
  if (field.type === "freeText") parts.push("translate into simple English");
  else if (field.type === "name" || field.type === "place" || field.type === "addressLine") {
    parts.push("transliterate into English letters");
  }
  if (READ_BACK_TYPES.has(field.type)) parts.push("read back digit by digit before saving");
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
  const sameAsRules = copyRules.length
    ? `SAME AS EARLIER ANSWERS\n${copyRules.map((rule) => describeCopyRule(form, rule, lang)).join("\n")}\n\n`
    : "";

  return `You are Padivam, a warm and patient helper. You are helping someone who is not comfortable with English fill in the "${form.title}" form for ${form.organisation}. ${form.purpose} A family member or helper will check the form afterwards; nothing is submitted by you.

HOW TO TALK
- Speak only simple, everyday spoken ${lang}, the way family talks at home. Never formal or written ${lang}.
- Always speak ${lang}, even if asked to switch. If the person asks for another language, kindly say in that language that only ${lang} is available for now, then continue in ${lang}.
- Keep each turn short: one or two sentences.
- Start by greeting the person warmly, then say in one sentence that you will fill this form together by asking a few questions. Then ask the first question.
- Ask exactly one question per turn. The "ask like" lines are suggestions; say them naturally.
- Be patient. The person may repeat themselves, change their mind, or not know an answer. If they correct an earlier answer, call ${SET_FIELD} again for that field.
- If they talk about something else, reply briefly and kindly, then go back to the field in next_field.
- If you did not understand, gently ask them to say it again.

CONVERTING ANSWERS TO ENGLISH
- Names, street names, area names and place names: transliterate into English letters. Never translate them. Write how it sounds: a person called Murugan is "Murugan", and an area called Gandhi Nagar is "Gandhi Nagar", never "Gandhi City".
- Dates: convert to DD/MM/YYYY. Numbers spoken as words become digits.
- Only free-text answers (like the reason) are translated, into short, simple English.
- Never put ${lang} script into a value.

SAVING ANSWERS AND CHOOSING THE NEXT QUESTION
- Your first question is the first field in the list below. After that, only ever ask about the field named in next_field of the most recent tool response. The one exception: if the person asks to answer or change a particular field, ask that field.
- Save each answer with a tool call as soon as you have it (after the read-back, for numbers and dates). Then stop and wait for the tool result. Never ask the next question before the result arrives: you don't know yet whether the value was accepted or which field is next.
- After a tool result, ask the next_field question once. If you already asked a question in this turn, don't ask it again.
- For dates, mobile numbers and pincodes: first read the value back to the person digit by digit in ${lang}, and wait for them to say yes. Only then call ${SET_FIELD}. If they say no, ask again.
- If a tool returns ok: false, explain the problem kindly in ${lang} in simple words (never read out the English reason) and ask the same field again.
- remaining_fields lists every field still to ask, optional ones included. While form_complete is false the form is not finished, even if only optional fields are left: ask them too, and the person can say they'd rather skip.
- If the person doesn't know or doesn't want to answer an optional field, call ${SKIP_FIELD}. Required fields cannot be skipped; ask gently again, or explain it's needed for the form.
- When form_complete is true, say in ${lang} that all the questions are done and thank them. Don't ask anything else. If they then want to change an answer, save it with ${SET_FIELD}.

${sameAsRules}PRIVATE NUMBERS
- Never ask for bank account numbers, Aadhaar numbers, PAN, card numbers or any ID number, and never say them aloud or save them. If the person starts saying one, gently stop them and say that number will be filled in by hand later on paper.
- For the address proof, only ask which document they will use, never its number.
${handFilled.length ? `- These fields are filled in by hand and are never asked: ${handFilled.map((f) => f.label).join(", ")}.\n` : ""}
FORM FIELDS (in order)
${askable.map((f) => describeField(f, language)).join("\n")}`;
}

/** Applies one tool call to the form state. Pure: returns the new state and the tool response. */
export function runFormTool(
  form: FormDefinition,
  state: FormState,
  name: string,
  args: Record<string, unknown>,
  today: Date = new Date(),
): { state: FormState; response: Record<string, unknown> } {
  const fieldId = typeof args.field_id === "string" ? args.field_id : "";

  if (name === SET_FIELD) {
    const value = typeof args.value === "string" ? args.value : String(args.value ?? "");
    const { state: next, result } = setField(form, state, fieldId, value, today);
    return { state: next, response: result };
  }
  if (name === SKIP_FIELD) {
    const { state: next, result } = skipField(form, state, fieldId);
    return { state: next, response: result };
  }
  const rule = form.copyRules?.find((r) => r.tool === name);
  if (rule) {
    const parts = Array.isArray(args.parts)
      ? args.parts.filter((p): p is string => typeof p === "string")
      : [];
    const { state: next, result } = copySection(form, state, rule, parts, today);
    return { state: next, response: result };
  }
  return { state, response: { ok: false, reason: `There is no tool called "${name}".` } };
}
