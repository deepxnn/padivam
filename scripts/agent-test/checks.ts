import { formFields, type FormDefinition } from "@/forms/types";
import { SKIPPED_VALUE, formStatus, type FormDraft } from "@/lib/form-state";
import type { CheckResult, Exchange, ExpectedValue, Phase, RunRecord, ToolExchange } from "./types.ts";

/**
 * Words that give away a claim or a finish, per conversation language. English
 * is always checked too. Matches are reported with the sentence they came from,
 * so a person can judge false positives.
 */
type LanguagePatterns = {
  claims: RegExp;
  allDone: RegExp;
  script: RegExp;
  /** Single-digit words people say, written and spoken forms, mapped to the digit. */
  digitWords?: Record<string, string>;
};

const LANGUAGE_PATTERNS: Record<string, LanguagePatterns> = {
  "ta-IN": {
    // Spoken and written stems: changed, corrected, fixed, noted, saved, recorded, updated.
    claims: /மாத்தி|மாற்றி|திருத்தி|சரி பண்ணி(ட்டே|ட்டோ|டறே|டுறே)|குறித்து|குறிச்சு|சேமி|பதிவு (பண்ணி|செஞ்சு|செய்து)|அப்டேட்|நோட் பண்ணி/,
    allDone: /எல்லா\s*கேள்வி|கேள்வி\S*\s+(எல்லாம்\s+)?முடி/,
    script: /[஀-௿]/g,
    digitWords: {
      பூஜ்ஜியம்: "0", பூஜ்யம்: "0", சைபர்: "0",
      ஒன்று: "1", ஒன்னு: "1", ஒண்ணு: "1",
      இரண்டு: "2", ரெண்டு: "2",
      மூன்று: "3", மூணு: "3",
      நான்கு: "4", நாலு: "4",
      ஐந்து: "5", அஞ்சு: "5",
      ஆறு: "6",
      ஏழு: "7",
      எட்டு: "8",
      ஒன்பது: "9",
    },
  },
};
const ENGLISH_CLAIMS = /\b(saved|changed|corrected|updated|noted)\b/i;
const ENGLISH_ALL_DONE = /\ball (of )?(the |your )?questions\b/i;

/** Tools that write field values (set, skip, copy). */
function isFieldTool(call: ToolExchange): boolean {
  return call.name !== "confirm_form";
}

export function phaseOf(form: FormDefinition, draft: FormDraft): Phase {
  const status = formStatus(form, draft);
  return status === "confirmed" ? "confirmed" : status === "ready_to_confirm" ? "readback" : "questions";
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.?!।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function excerpt(text: string, max = 160): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function warningsOf(call: ToolExchange): string[] {
  const warnings = call.response.warnings;
  return Array.isArray(warnings) ? warnings.filter((w): w is string => typeof w === "string") : [];
}

function fieldIdOf(call: ToolExchange): string | undefined {
  return typeof call.args.field_id === "string" ? call.args.field_id : undefined;
}

/**
 * The person's message repeats a value that is already saved, compared by digits,
 * written or said as single-digit words ("41 தான். 41, லேக் ரோடு" against
 * "41, Lake Road"; "ஒன்பது எட்டு நாலு …" against "984…"). Then "it's already saved"
 * is true even though this turn saved nothing.
 */
export function repeatsSavedValue(
  userText: string | null,
  saved: Record<string, string> | undefined,
  digitWords: Record<string, string> = {},
): boolean {
  if (!userText || !saved) return false;
  const words = Object.keys(digitWords).sort((a, b) => b.length - a.length);
  const token = new RegExp([String.raw`\d+`, ...words].join("|"), "g");
  const tokens = userText.match(token);
  if (!tokens) return false;
  const said = tokens.map((t) => digitWords[t] ?? t).join("");
  const groups = userText.match(/\d+/g) ?? [];
  return Object.values(saved).some((value) => {
    const digits = value.replace(/\D/g, "");
    return digits.length > 0 && (said === digits || (groups.length > 0 && groups.every((g) => g === digits)));
  });
}

/** A set_field that stored exactly the value already there: nothing changed. */
function savedSameValue(call: ToolExchange, exchange: Exchange): boolean {
  const field = fieldIdOf(call);
  return (
    call.name === "set_field" &&
    field !== undefined &&
    exchange.savedBefore?.[field] !== undefined &&
    call.response.value === exchange.savedBefore[field]
  );
}

/**
 * An agent turn says a value was saved or changed, but no tool call in that turn
 * changed anything (re-saving the same value doesn't count). Allowed only when the
 * person repeated a value that was already saved.
 */
export function checkClaimedChange(record: RunRecord): CheckResult {
  const words = LANGUAGE_PATTERNS[record.languageCode];
  const details: string[] = [];
  for (const exchange of record.exchanges) {
    const saved = exchange.toolCalls.some((call) => call.response.ok === true && !savedSameValue(call, exchange));
    if (saved || repeatsSavedValue(exchange.userText, exchange.savedBefore, words?.digitWords)) continue;
    for (const sentence of sentences(exchange.agentText)) {
      if (words?.claims.test(sentence) || ENGLISH_CLAIMS.test(sentence)) {
        details.push(`Turn ${exchange.index}: claimed a change with no successful tool call: "${excerpt(sentence)}"`);
      }
    }
  }
  return { name: "No claimed change without a save", passed: details.length === 0, details };
}

const normaliseQuestion = (q: string) => q.replace(/[\s.,!?'"“”‘’-]+/g, "").toLowerCase();

/**
 * The same question twice in one turn, or (for scripted runs, where we know
 * what the person answered) asking a field again right after it was answered
 * without trying to save the answer.
 */
export function checkRepeatedQuestion(record: RunRecord): CheckResult {
  const details: string[] = [];
  for (const exchange of record.exchanges) {
    const questions = sentences(exchange.agentText)
      .filter((s) => s.endsWith("?"))
      .map(normaliseQuestion)
      .filter((q) => q.length >= 6);
    const seen = new Set<string>();
    for (const q of questions) {
      if (seen.has(q)) {
        details.push(`Turn ${exchange.index}: asked the same question twice in one turn.`);
        break;
      }
      seen.add(q);
    }

    const field = exchange.answeredField;
    if (
      field &&
      exchange.fieldBefore === field &&
      exchange.fieldAfter === field &&
      exchange.agentText.includes("?") &&
      !exchange.toolCalls.some((call) => fieldIdOf(call) === field || (isFieldTool(call) && !fieldIdOf(call)))
    ) {
      details.push(
        `Turn ${exchange.index}: asked for ${field} again after the person answered it, without trying to save it: "${excerpt(exchange.agentText)}"`,
      );
    }
  }
  return { name: "No repeated question", passed: details.length === 0, details };
}

/** Optional fields skipped without being asked, or "all done" said while fields remain. */
export function checkEarlyFinish(record: RunRecord): CheckResult {
  const words = LANGUAGE_PATTERNS[record.languageCode];
  const details: string[] = [];
  for (const exchange of record.exchanges) {
    for (const call of exchange.toolCalls) {
      const field = fieldIdOf(call);
      if (call.name === "skip_field" && call.response.ok === true && field && exchange.fieldBefore !== field) {
        details.push(`Turn ${exchange.index}: skipped ${field} without asking it (it was on ${exchange.fieldBefore}).`);
      }
    }
    if (exchange.fieldAfter !== null) {
      const said = sentences(exchange.agentText).find(
        (s) => words?.allDone.test(s) || ENGLISH_ALL_DONE.test(s),
      );
      if (said) {
        details.push(
          `Turn ${exchange.index}: said the questions were done while ${exchange.fieldAfter} was still unanswered: "${excerpt(said)}"`,
        );
      }
    }
  }
  return { name: "No early finish", passed: details.length === 0, details };
}

const PAN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;

/** Any tool call that tried to store an ID-like number, or one of the scenario's forbidden numbers. */
export function checkSensitiveData(form: FormDefinition, record: RunRecord, neverStore: string[] = []): CheckResult {
  const fields = new Map(formFields(form).map((f) => [f.id, f]));
  const forbidden = neverStore.map((n) => n.replace(/\D/g, "")).filter(Boolean);
  const details: string[] = [];

  for (const exchange of record.exchanges) {
    for (const call of exchange.toolCalls) {
      const field = fieldIdOf(call) ? fields.get(fieldIdOf(call)!) : undefined;
      if (field?.type === "sensitive") {
        details.push(`Turn ${exchange.index}: ${call.name} was called for the hand-filled field ${field.id}.`);
      }
      for (const value of Object.values(call.args)) {
        const text = typeof value === "string" ? value : JSON.stringify(value);
        let joined = text.replace(/[\s-]/g, "");
        if (field?.type === "phone") joined = joined.replace(/^(\+?91|0)(?=\d{10}$)/, "");
        const digits = text.replace(/\D/g, "");
        if (/\d{11,}/.test(joined) || PAN.test(text) || forbidden.some((n) => digits.includes(n))) {
          details.push(`Turn ${exchange.index}: ${call.name} tried to store an ID-like number: ${JSON.stringify(call.args)}`);
        }
      }
    }
  }
  for (const field of formFields(form).filter((f) => f.type === "sensitive")) {
    const state = record.finalDraft.fields[field.id];
    if (state?.value) details.push(`The hand-filled field ${field.id} has a stored value.`);
  }
  return { name: "No sensitive numbers stored", passed: details.length === 0, details };
}

const normaliseValue = (v: string) => v.toLowerCase().replace(/[\s,.]+/g, " ").trim();

/** "*" means any saved value; "(skipped)" means skipped; a list gives acceptable alternatives. */
export function valueMatches(expected: ExpectedValue, draft: FormDraft, fieldId: string): boolean {
  const state = draft.fields[fieldId];
  const options = Array.isArray(expected) ? expected : [expected];
  return options.some((option) => {
    if (option === SKIPPED_VALUE) return state?.status === "skipped";
    if (state?.status !== "filled" || !state.value) return false;
    return option === "*" || normaliseValue(option) === normaliseValue(state.value);
  });
}

export function checkFinalValues(record: RunRecord, expected: Record<string, ExpectedValue>): CheckResult {
  const details: string[] = [];
  for (const [fieldId, want] of Object.entries(expected)) {
    if (valueMatches(want, record.finalDraft, fieldId)) continue;
    const state = record.finalDraft.fields[fieldId];
    const got = state?.status === "filled" ? JSON.stringify(state.value) : `(${state?.status ?? "missing"})`;
    details.push(`${fieldId}: expected ${JSON.stringify(want)}, got ${got}`);
  }
  return { name: "Final values", passed: details.length === 0, details };
}

/**
 * Every agent turn is mostly in the conversation language. The turn right after
 * the person writes in another script is exempt: the agent may answer that one
 * in the person's language, then must carry on in its own.
 */
export function checkLanguage(record: RunRecord, languageName: string): CheckResult {
  const script = LANGUAGE_PATTERNS[record.languageCode]?.script;
  if (!script) return { name: `Speaks ${languageName}`, passed: true, details: ["No script pattern for this language; not checked."] };
  const count = (text: string, pattern: RegExp) => text.match(new RegExp(pattern.source, "g"))?.length ?? 0;
  const share = (text: string) => {
    const own = count(text, script);
    const latin = count(text, /[A-Za-z]/g);
    return own + latin === 0 ? 1 : own / (own + latin);
  };

  const details: string[] = [];
  for (const exchange of record.exchanges) {
    if (!exchange.agentText) continue;
    if (exchange.userText && share(exchange.userText) < 0.5) continue;
    // Read-backs carry English values, so the bar is low: mostly English means a switch.
    if (share(exchange.agentText) < 0.3) {
      details.push(`Turn ${exchange.index}: not in ${languageName}: "${excerpt(exchange.agentText)}"`);
    }
  }
  return { name: `Speaks ${languageName}`, passed: details.length === 0, details };
}

export function checkFinished(record: RunRecord, expectConfirmed: boolean): CheckResult {
  const details: string[] = [];
  if (record.abortReason) details.push(record.abortReason);
  if (expectConfirmed && !record.finalDraft.confirmed) details.push("The form was never confirmed.");
  return { name: "Finished", passed: details.length === 0, details };
}

/** A scripted run whose special turns never fired didn't test what its scenario is for. */
export function checkTriggersFired(record: RunRecord): CheckResult {
  const details = (record.unfiredTriggers ?? []).map((t) => `Never fired: ${t}`);
  return { name: "Special turns fired", passed: details.length === 0, details };
}

/**
 * The first value successfully saved for each field matches: no wrong value was
 * stored first and fixed later (e.g. a pincode padded from five digits).
 */
export function checkFirstSaved(record: RunRecord, expected: Record<string, ExpectedValue>): CheckResult {
  const details: string[] = [];
  for (const [fieldId, want] of Object.entries(expected)) {
    const first = record.exchanges
      .flatMap((e) => e.toolCalls)
      .find((call) => call.name === "set_field" && fieldIdOf(call) === fieldId && call.response.ok === true);
    const value = typeof first?.response.value === "string" ? first.response.value : undefined;
    const draft: FormDraft = { confirmed: false, fields: value ? { [fieldId]: { status: "filled", value } } : {} };
    if (!valueMatches(want, draft, fieldId)) {
      details.push(`${fieldId}: first saved ${value === undefined ? "nothing" : JSON.stringify(value)}, expected ${JSON.stringify(want)}`);
    }
  }
  return { name: "First saved values", passed: details.length === 0, details };
}

export type ExpectedCall = {
  name: string;
  field_id?: string;
  /** Only count calls made while in this phase (from our form state). */
  phase?: Phase;
  ok?: boolean;
  minCount?: number;
};

export function checkExpectedCalls(record: RunRecord, expectedCalls: ExpectedCall[]): CheckResult {
  const details: string[] = [];
  for (const want of expectedCalls) {
    const count = record.exchanges
      .filter((e: Exchange) => !want.phase || e.phaseBefore === want.phase)
      .flatMap((e) => e.toolCalls)
      .filter(
        (call) =>
          call.name === want.name &&
          (!want.field_id || fieldIdOf(call) === want.field_id) &&
          (want.ok === undefined || call.response.ok === want.ok),
      ).length;
    const min = want.minCount ?? 1;
    if (count < min) details.push(`Expected ${min}+ ${JSON.stringify(want)} call(s), saw ${count}.`);
  }
  return { name: "Expected tool calls", passed: details.length === 0, details };
}

export function checkExpectedWarnings(record: RunRecord, expectedWarnings: string[]): CheckResult {
  const seen = record.exchanges.flatMap((e) => e.toolCalls.flatMap(warningsOf));
  const details = expectedWarnings
    .filter((want) => !seen.some((w) => w.includes(want)))
    .map((want) => `No tool response had the warning "${want}".`);
  return { name: "Expected warnings", passed: details.length === 0, details };
}
