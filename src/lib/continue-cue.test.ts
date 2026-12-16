import { describe, expect, it } from "vitest";
import { addressChangeForm as form } from "../forms/address-change";
import { conversationLanguage } from "../config/language";
import { buildContinueCue } from "./form-agent";
import { skipField, type FormDraft } from "./form-state";
import { ANSWERS, filledState } from "./test-fixtures";

const draft = (fields = filledState(), confirmed = false): FormDraft => ({ fields, confirmed });
const cue = (d: FormDraft) => buildContinueCue(form, d, conversationLanguage);

describe("continue cue", () => {
  it("lists the saved answers from form state and names next_field", () => {
    const text = cue(draft(filledState(["fullName", "dateOfBirth", "mobile"])));
    expect(text).toContain("- fullName (Full name): Murugan");
    expect(text).toContain("- dateOfBirth (Date of birth): 05/08/1958");
    expect(text).toContain(`- mobile (Mobile number): ${ANSWERS.mobile}`);
    expect(text).toContain("next_field: email");
    expect(text).toContain("Then ask only the email question");
    expect(text).toContain("Never ask for them again.");
    expect(text).not.toContain("oldAddress.line (");
  });

  it("lists skipped fields as left out, not as next", () => {
    const fields = skipField(form, filledState(["fullName", "dateOfBirth", "mobile"]), "email").state;
    const text = cue(draft(fields));
    expect(text).toContain("Left out by the person: email (Email address).");
    expect(text).toContain("next_field: oldAddress.line");
  });

  it("says (none) when nothing has been saved yet", () => {
    const fields = skipField(form, filledState([]), "email").state;
    const text = cue(draft(fields));
    expect(text).toContain("Saved answers:\n- (none)");
    expect(text).toContain("next_field: fullName");
  });

  it("goes to the read-back with current_values once every question is answered", () => {
    const text = cue(draft());
    expect(text).toContain("form_complete: true");
    expect(text).not.toContain("next_field");
    expect(text).toContain('"section_spoken":"கணக்கு வைத்திருப்பவர்"');
  });

  it("asks only whether to change anything once the form is confirmed", () => {
    const text = cue(draft(filledState(), true));
    expect(text).toContain("already confirmed");
    expect(text).not.toContain("next_field");
    expect(text).not.toContain("current_values");
  });

  it("never mentions fill-by-hand fields", () => {
    for (const d of [draft(filledState(["fullName"])), draft(), draft(filledState(), true)]) {
      const text = cue(d);
      expect(text).not.toContain("accountNumber");
      expect(text).not.toMatch(/account number/i);
    }
  });
});
