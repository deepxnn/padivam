import { describe, expect, it } from "vitest";
import { addressChangeForm as form } from "../forms/address-change";
import { buildSystemInstruction, runFormTool } from "./form-agent";
import { formStatus, initialDraft, type CurrentValues, type FormDraft } from "./form-state";
import { allForms } from "../forms";
import { conversationLanguage } from "../config/language";
import { ANSWERS, TODAY, filledState } from "./test-fixtures";

const run = (draft: FormDraft, name: string, args: Record<string, unknown> = {}) =>
  runFormTool(form, draft, name, args, { today: TODAY });

const complete = (): FormDraft => ({ fields: filledState(), confirmed: false });

function confirmed(): FormDraft {
  const { draft, response } = run(complete(), "confirm_form");
  expect(response.ok).toBe(true);
  return draft;
}

describe("confirm_form", () => {
  it("refuses when a field changed earlier in the same model turn, and accepts it the turn after", () => {
    const { draft: corrected, changed } = run(complete(), "set_field", { field_id: "mobile", value: "9843127560" });
    expect(changed).toEqual(["mobile"]);

    const sameTurn = runFormTool(form, corrected, "confirm_form", {}, { today: TODAY, changedThisTurn: changed });
    expect(sameTurn.response.ok).toBe(false);
    expect(sameTurn.draft.confirmed).toBe(false);
    expect(sameTurn.response.fields_to_read_back).toEqual(["mobile"]);
    expect(sameTurn.response.reason).toContain("Read back the changed value");

    const nextTurn = runFormTool(form, corrected, "confirm_form", {}, { today: TODAY, changedThisTurn: [] });
    expect(nextTurn.response.ok).toBe(true);
  });

  it("refuses while required fields are empty, listing them", () => {
    const { draft, response } = run(initialDraft(form), "confirm_form");
    expect(response.ok).toBe(false);
    expect(draft.confirmed).toBe(false);
    expect(response.form_status).toBe("in_progress");
    const toFix = (response.fields_to_fix as { field_id: string }[]).map((f) => f.field_id);
    expect(toFix).toContain("fullName");
    expect(toFix).toContain("newAddress.pincode");
    expect(toFix).not.toContain("email");
    expect(toFix).not.toContain("accountNumber");
  });

  it("succeeds when only optional fields are unanswered", () => {
    const requiredOnly = Object.keys(ANSWERS).filter((id) => id !== "email" && id !== "reason");
    const { response } = run({ fields: filledState(requiredOnly), confirmed: false }, "confirm_form");
    expect(response.ok).toBe(true);
  });

  it("refuses when a stored required value is invalid", () => {
    const draft = complete();
    draft.fields = { ...draft.fields, mobile: { status: "filled", value: "12345" } };
    const { draft: next, response } = run(draft, "confirm_form");
    expect(response.ok).toBe(false);
    expect(next.confirmed).toBe(false);
    expect(response.fields_to_fix).toEqual([
      { field_id: "mobile", problem: expect.any(String) },
    ]);
  });

  it("succeeds when complete and returns the stored values without fill-by-hand fields", () => {
    const { draft, response } = run(complete(), "confirm_form");
    expect(response.ok).toBe(true);
    expect(draft.confirmed).toBe(true);
    expect(formStatus(form, draft)).toBe("confirmed");
    expect(response.form_status).toBe("confirmed");
    const holder = (response.current_values as CurrentValues)[0].fields;
    expect(holder.find((f) => f.label_en === "Mobile number")?.value).toBe("9876543210");
    expect(holder.map((f) => f.label_en)).not.toContain("Account number");
  });

  it("resets after a later change, and needs confirming again", () => {
    const { draft, response } = run(confirmed(), "set_field", { field_id: "mobile", value: "9123456780" });
    expect(response.ok).toBe(true);
    expect(draft.confirmed).toBe(false);
    expect(response.form_status).toBe("ready_to_confirm");
    expect(response.confirmation_reset).toEqual(expect.any(String));

    const again = run(draft, "confirm_form");
    expect(again.response.ok).toBe(true);
    expect(again.draft.confirmed).toBe(true);
  });

  it("resets when an optional answer is skipped after confirming", () => {
    const { draft, response } = run(confirmed(), "skip_field", { field_id: "email" });
    expect(draft.confirmed).toBe(false);
    expect(response.confirmation_reset).toBeDefined();
  });

  it("stays confirmed when a field is saved again with the same value or a change is rejected", () => {
    const same = run(confirmed(), "set_field", { field_id: "fullName", value: "murugan" });
    expect(same.draft.confirmed).toBe(true);
    expect(same.response.confirmation_reset).toBeUndefined();

    const rejected = run(confirmed(), "set_field", { field_id: "mobile", value: "123" });
    expect(rejected.response.ok).toBe(false);
    expect(rejected.draft.confirmed).toBe(true);
  });
});

describe("read-back values", () => {
  const allButReason = Object.keys(ANSWERS).filter((id) => id !== "reason");

  it("are sent once the form is complete, grouped by section, with our Tamil labels", () => {
    const draft: FormDraft = { fields: filledState(allButReason), confirmed: false };

    const before = run(draft, "set_field", { field_id: "email", value: "murugan@example.com" });
    expect(before.response.form_complete).toBe(false);
    expect(before.response.current_values).toBeUndefined();

    const { response } = run(draft, "skip_field", { field_id: "reason" });
    expect(response.form_complete).toBe(true);
    expect(response.form_status).toBe("ready_to_confirm");

    const values = response.current_values as CurrentValues;
    expect(values.map((s) => s.section_spoken)).toEqual([
      "கணக்கு வைத்திருப்பவர்",
      "பழைய முகவரி",
      "புதிய முகவரி",
      "மற்ற விவரங்கள்",
    ]);
    expect(values[0].fields[0]).toEqual({
      label_en: "Full name",
      label_spoken: "முழு பெயர்",
      value: "Murugan",
    });
    expect(values[3].fields).toEqual([
      { label_en: "Proof of new address", label_spoken: "முகவரிச் சான்று", value: "Voter ID" },
      { label_en: "Joint account", label_spoken: "கூட்டுக் கணக்கு", value: "No" },
      { label_en: "Reason for change", label_spoken: "முகவரி மாற்றக் காரணம்", value: "(skipped)" },
    ]);
    // Fill-by-hand fields are never read back.
    expect(values[0].fields.map((f) => f.label_en)).not.toContain("Account number");
  });

  it("are sent with a successful confirm_form, and not with a refused one", () => {
    expect(run(complete(), "confirm_form").response.current_values).toBeDefined();
    expect(run(initialDraft(form), "confirm_form").response.current_values).toBeUndefined();
  });

  it("have a Tamil label for every field and section of every form", () => {
    for (const f of allForms) {
      for (const section of f.sections) {
        expect(section.spokenTitle[conversationLanguage.code], section.id).toBeTruthy();
        for (const field of section.fields) {
          expect(field.spoken[conversationLanguage.code]?.label, field.id).toBeTruthy();
        }
      }
    }
  });

  it("are described in the instruction, with confirm_form", () => {
    const instruction = buildSystemInstruction(form, conversationLanguage);
    expect(instruction).toContain("confirm_form");
    expect(instruction).toContain("label_spoken");
    expect(instruction).toContain("Account holder, Old address, New address, Other details");
    expect(instruction).not.toContain("digit by digit before saving");
  });
});

describe("changed fields", () => {
  it("lists only fields whose value really changed", () => {
    const draft = complete();
    expect(run(draft, "set_field", { field_id: "mobile", value: "9123456780" }).changed).toEqual(["mobile"]);
    expect(run(draft, "set_field", { field_id: "mobile", value: "9876543210" }).changed).toEqual([]);
    expect(run(draft, "set_field", { field_id: "mobile", value: "12" }).changed).toEqual([]);
    expect(run(draft, "confirm_form").changed).toEqual([]);
  });
});
