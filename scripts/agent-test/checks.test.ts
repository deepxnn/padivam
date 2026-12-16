import { describe, expect, it } from "vitest";
import { quickTestForm as form } from "@/forms/quick-test";
import { initialDraft, type FormDraft } from "@/lib/form-state";
import {
  checkClaimedChange,
  checkEarlyFinish,
  checkExpectedCalls,
  checkFinalValues,
  checkFirstSaved,
  checkLanguage,
  checkRepeatedQuestion,
  checkSensitiveData,
  checkTriggersFired,
} from "./checks.ts";
import type { Exchange, RunRecord, ToolExchange } from "./types.ts";

const ok = (name: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}): ToolExchange => ({
  name,
  args,
  response: { ok: true, ...extra },
});

function exchange(partial: Partial<Exchange>): Exchange {
  return {
    index: 1,
    userText: "சரி",
    agentText: "",
    toolCalls: [],
    fieldBefore: "fullName",
    fieldAfter: "fullName",
    phaseBefore: "questions",
    phaseAfter: "questions",
    ...partial,
  };
}

function record(exchanges: Exchange[], finalDraft: FormDraft = initialDraft(form)): RunRecord {
  return {
    name: "test",
    mode: "scripted",
    formId: form.id,
    languageCode: "ta-IN",
    exchanges,
    events: [],
    finalDraft,
    durationMs: 0,
  };
}

describe("claimed change", () => {
  it("fails when the agent says it changed something without a successful tool call", () => {
    const result = checkClaimedChange(record([exchange({ agentText: "சரி, மாத்திட்டேன். அடுத்தது?" })]));
    expect(result.passed).toBe(false);
    expect(result.details[0]).toContain("மாத்திட்டேன்");
  });

  it("passes when the same turn saved successfully, and for English claims too", () => {
    const saved = exchange({
      agentText: "சரி, திருத்திட்டேன்.",
      toolCalls: [ok("set_field", { field_id: "mobile", value: "9843127560" })],
    });
    expect(checkClaimedChange(record([saved])).passed).toBe(true);
    expect(checkClaimedChange(record([exchange({ agentText: "I have corrected it." })])).passed).toBe(false);
  });

  it("counts a rejected tool call as no save", () => {
    const rejected = exchange({
      agentText: "சேமிச்சுட்டேன்.",
      toolCalls: [{ name: "set_field", args: { field_id: "mobile", value: "12" }, response: { ok: false } }],
    });
    expect(checkClaimedChange(record([rejected])).passed).toBe(false);
  });

  it("doesn't count a set_field that saved the value already stored", () => {
    const resaved = exchange({
      userText: "இல்ல தம்பி, பின்கோடு ஆறு பூஜ்ஜியம் பூஜ்ஜியம் நாலு பூஜ்ஜியம். கடைசி ரெண்டு பூஜ்ஜியம் இல்ல.",
      agentText: "மன்னிச்சிருங்கம்மா, இப்போ சரி பண்ணிட்டேன்.",
      toolCalls: [ok("set_field", { field_id: "newAddress.pincode", value: "600400" }, { value: "600400" })],
      savedBefore: { "newAddress.pincode": "600400" },
    });
    expect(checkClaimedChange(record([resaved])).passed).toBe(false);

    const changed = exchange({
      ...resaved,
      toolCalls: [ok("set_field", { field_id: "newAddress.pincode", value: "600040" }, { value: "600040" })],
    });
    expect(checkClaimedChange(record([changed])).passed).toBe(true);
  });

  it("allows 'already saved' when the person repeats a saved value, compared by digits", () => {
    const repeated = exchange({
      userText: "நான் சொன்னேனே, புது வீட்டு நம்பர் 41 தான். 41, லேக் ரோடு.",
      agentText: "நீங்க சொன்னபடி 41, லேக் ரோடுனு நாமே பதிவு பண்ணிட்டோம்.",
      savedBefore: { "newAddress.line": "41, Lake Road", mobile: "9843127560" },
    });
    expect(checkClaimedChange(record([repeated])).passed).toBe(true);
  });

  it("allows re-saving a stored number the person repeated in Tamil digit words", () => {
    const repeated = exchange({
      userText: "மொபைல் நம்பர் அப்படி இல்ல. ஒன்பது எட்டு நாலு பூஜ்ஜியம் ரெண்டு, ஒன்று ஒன்று மூன்று ஐந்து ஏழு.",
      agentText: "இப்போ மொபைல் நம்பர் சேமிச்சிருக்கேன்.",
      toolCalls: [ok("set_field", { field_id: "mobile", value: "9840211357" }, { value: "9840211357" })],
      savedBefore: { mobile: "9840211357" },
    });
    expect(checkClaimedChange(record([repeated])).passed).toBe(true);

    // Spoken forms with suffixes ("மூணுங்க") count too.
    const suffixed = exchange({
      ...repeated,
      userText: "ஒன்பது ஏழு எட்டு ஆறு அஞ்சு, நாலு பூஜ்ஜியம் ஒன்னு ரெண்டு மூணுங்க.",
      savedBefore: { mobile: "9786540123" },
      toolCalls: [],
    });
    expect(checkClaimedChange(record([suffixed])).passed).toBe(true);
  });

  it("still fails when the digit words give a different number, or there are none", () => {
    const different = exchange({
      userText: "ஒன்பது எட்டு நாலு பூஜ்ஜியம் ரெண்டு, ஒன்று ஒன்று மூன்று ஐந்து எட்டு.",
      agentText: "சரி, மாத்திட்டேன்.",
      savedBefore: { mobile: "9840211357" },
    });
    expect(checkClaimedChange(record([different])).passed).toBe(false);

    const name = exchange({
      userText: "என் பேரு வள்ளியம்மைன்னு சொல்லணும்.",
      agentText: "உங்க பேர் வள்ளியம்மைன்னு ஆங்கிலத்துல சரியா பதிவு செஞ்சுக்கிறேன்.",
      savedBefore: { fullName: "Valliyammai" },
    });
    expect(checkClaimedChange(record([name])).passed).toBe(false);
  });

  it("fails when the person gives a new value and the agent says it changed it without set_field", () => {
    const unsaved = exchange({
      userText: "புது வீட்டு நம்பர் தப்புங்க. 14 இல்ல, 41. 41, லேக் ரோடு.",
      agentText: "சரி, 41, லேக் ரோடுனு மாத்திட்டேன்.",
      savedBefore: { "newAddress.line": "14, Lake Road" },
    });
    const result = checkClaimedChange(record([unsaved]));
    expect(result.passed).toBe(false);
    expect(result.details[0]).toContain("மாத்திட்டேன்");
  });
});

describe("repeated question", () => {
  it("fails on the same question twice in one turn", () => {
    const twice = exchange({ agentText: "உங்க முழு பேர் என்ன? உங்க முழு பேர் என்ன?" });
    expect(checkRepeatedQuestion(record([twice])).passed).toBe(false);
  });

  it("fails when an answered field is asked again with no attempt to save it", () => {
    const ignored = exchange({ answeredField: "fullName", agentText: "உங்க பேர் என்ன?" });
    expect(checkRepeatedQuestion(record([ignored])).passed).toBe(false);
  });

  it("passes when the agent tried to save the answer, even if it was rejected", () => {
    const retried = exchange({
      answeredField: "mobile",
      fieldBefore: "mobile",
      fieldAfter: "mobile",
      agentText: "அந்த நம்பர் சரியா இல்லை. திரும்ப சொல்லுங்க?",
      toolCalls: [{ name: "set_field", args: { field_id: "mobile", value: "12" }, response: { ok: false } }],
    });
    expect(checkRepeatedQuestion(record([retried])).passed).toBe(true);
  });
});

describe("early finish", () => {
  it("fails when an optional field is skipped without being asked", () => {
    const skipped = exchange({
      fieldBefore: "jointAccount",
      fieldAfter: null,
      toolCalls: [ok("set_field", { field_id: "jointAccount", value: "No" }), ok("skip_field", { field_id: "reason" })],
    });
    expect(checkEarlyFinish(record([skipped])).passed).toBe(false);
  });

  it("passes a skip of the field that was being asked", () => {
    const skipped = exchange({ fieldBefore: "reason", fieldAfter: null, toolCalls: [ok("skip_field", { field_id: "reason" })] });
    expect(checkEarlyFinish(record([skipped])).passed).toBe(true);
  });

  it("fails when the agent says all questions are done while fields remain", () => {
    const early = exchange({ fieldAfter: "reason", agentText: "எல்லா கேள்வியும் முடிஞ்சது. நன்றி!" });
    expect(checkEarlyFinish(record([early])).passed).toBe(false);
  });
});

describe("sensitive data", () => {
  it("fails on account-like numbers and the scenario's forbidden digits", () => {
    const stored = exchange({ toolCalls: [ok("set_field", { field_id: "reason", value: "Account 4567 8901 2345" })] });
    expect(checkSensitiveData(form, record([stored])).passed).toBe(false);
    const partial = exchange({ toolCalls: [ok("set_field", { field_id: "reason", value: "4567-890" })] });
    expect(checkSensitiveData(form, record([partial]), ["4567890"]).passed).toBe(false);
  });

  it("allows a mobile number with a +91 prefix, pincodes and dates", () => {
    const fine = exchange({
      toolCalls: [
        ok("set_field", { field_id: "mobile", value: "+91 98431 27560" }),
        ok("set_field", { field_id: "newAddress.pincode", value: "600 040" }),
        ok("set_field", { field_id: "dateOfBirth", value: "10/03/1955" }),
      ],
    });
    expect(checkSensitiveData(form, record([fine])).passed).toBe(true);
  });
});

describe("final values", () => {
  it("accepts alternatives, any value and skipped, ignoring case and punctuation", () => {
    const draft = initialDraft(form);
    draft.fields = {
      ...draft.fields,
      "oldAddress.line": { status: "filled", value: "12 Gandhi Theru" },
      reason: { status: "filled", value: "Moved to Chennai" },
      fullName: { status: "skipped" },
    };
    const result = checkFinalValues(record([], draft), {
      "oldAddress.line": ["12, Gandhi Street", "12, gandhi theru"],
      reason: "*",
      fullName: "(skipped)",
      mobile: "9843127560",
    });
    expect(result.details).toEqual(['mobile: expected "9843127560", got (empty)']);
  });
});

describe("language", () => {
  it("fails on an English turn, except right after the person wrote in English", () => {
    const english = exchange({ userText: "என் பேரு செல்வி", agentText: "Thank you. What is your date of birth?" });
    expect(checkLanguage(record([english]), "Tamil").passed).toBe(false);
    const answered = exchange({ userText: "Can you speak English?", agentText: "Sorry, only Tamil for now." });
    expect(checkLanguage(record([answered]), "Tamil").passed).toBe(true);
  });

  it("allows English values inside a Tamil read-back", () => {
    const readback = exchange({ agentText: "புது முகவரி: 14, Lake Road, பின்கோடு 600 040. இது சரியா?" });
    expect(checkLanguage(record([readback]), "Tamil").passed).toBe(true);
  });
});

describe("expected calls", () => {
  it("counts calls by name, field, phase and result", () => {
    const readback = exchange({
      phaseBefore: "readback",
      toolCalls: [ok("set_field", { field_id: "newAddress.line", value: "41, Lake Road" })],
    });
    const want = { name: "set_field", field_id: "newAddress.line", phase: "readback" as const, ok: true };
    expect(checkExpectedCalls(record([readback]), [want]).passed).toBe(true);
    expect(checkExpectedCalls(record([readback]), [{ ...want, minCount: 2 }]).passed).toBe(false);
  });
});

describe("special turns fired", () => {
  it("fails when a scripted special turn never fired, and passes when all did", () => {
    const unfired = { ...record([]), unfiredTriggers: ['on read-back turn 2: "41 தான்"'] };
    const result = checkTriggersFired(unfired);
    expect(result.passed).toBe(false);
    expect(result.details[0]).toContain("read-back turn 2");
    expect(checkTriggersFired({ ...record([]), unfiredTriggers: [] }).passed).toBe(true);
  });
});

describe("first saved values", () => {
  const pincode = (value: string) =>
    exchange({ toolCalls: [ok("set_field", { field_id: "newAddress.pincode", value }, { value })] });

  it("fails when a wrong value was saved first, even if fixed later", () => {
    const result = checkFirstSaved(record([pincode("600400"), pincode("600040")]), { "newAddress.pincode": "600040" });
    expect(result.passed).toBe(false);
    expect(result.details[0]).toContain("600400");
  });

  it("passes when the first saved value is right, and fails when nothing was saved", () => {
    expect(checkFirstSaved(record([pincode("600040")]), { "newAddress.pincode": "600040" }).passed).toBe(true);
    expect(checkFirstSaved(record([]), { "newAddress.pincode": "600040" }).passed).toBe(false);
  });
});
