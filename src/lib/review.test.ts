import { describe, expect, it } from "vitest";
import { addressChangeForm as form } from "../forms/address-change";
import { setField, type FormDraft } from "./form-state";
import { editInReview, initialReview, reviewWarnings, type ReviewState } from "./review";
import { ANSWERS, TODAY, filledState } from "./test-fixtures";

const confirmedDraft = (): FormDraft => ({ fields: filledState(), confirmed: true });
const edit = (draft: FormDraft, review: ReviewState, fieldId: string, value: string) =>
  editInReview(form, draft, review, fieldId, value, TODAY);

describe("editing in review", () => {
  it("rejects an invalid value with the same reason set_field gives, and changes nothing", () => {
    const draft = confirmedDraft();
    const result = edit(draft, initialReview(), "mobile", "12345");
    const viaSetField = setField(form, draft.fields, "mobile", "12345", TODAY).result;

    expect(result.ok).toBe(false);
    expect(viaSetField.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(viaSetField.reason);
    expect(draft.fields.mobile.value).toBe(ANSWERS.mobile);
  });

  it("rejects non-English script in a name", () => {
    expect(edit(confirmedDraft(), initialReview(), "fullName", "முருகன்").ok).toBe(false);
  });

  it("saves a valid value normalised like set_field, and marks the field edited", () => {
    const result = edit(confirmedDraft(), initialReview(), "mobile", "+91 98431 27560");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.fields.mobile).toEqual({ status: "filled", value: "9843127560" });
    expect(result.draft.confirmed).toBe(true);
    expect(result.review.edited).toEqual(["mobile"]);
  });

  it("does not mark a field edited when the saved value is unchanged", () => {
    const draft = confirmedDraft();
    const result = edit(draft, initialReview(), "fullName", "murugan");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.draft).toBe(draft);
      expect(result.review.edited).toEqual([]);
    }
  });

  it("skips an optional field that is cleared, but refuses to clear a required one", () => {
    const skipped = edit(confirmedDraft(), initialReview(), "email", "  ");
    expect(skipped.ok).toBe(true);
    if (skipped.ok) expect(skipped.draft.fields.email).toEqual({ status: "skipped" });

    expect(edit(confirmedDraft(), initialReview(), "fullName", "").ok).toBe(false);
  });

  it("never saves a fill-by-hand field", () => {
    const result = edit(confirmedDraft(), initialReview(), "accountNumber", "1234567890");
    expect(result.ok).toBe(false);
  });

  it("unticks the checked box after a change", () => {
    const ticked: ReviewState = { edited: [], checked: true };
    const result = edit(confirmedDraft(), ticked, "newAddress.city", "Coimbatore");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.review.checked).toBe(false);
      expect(result.review.edited).toEqual(["newAddress.city"]);
    }
  });

  it("keeps the box ticked when nothing changed", () => {
    const ticked: ReviewState = { edited: [], checked: true };
    const result = edit(confirmedDraft(), ticked, "newAddress.city", "Chennai");
    expect(result.ok && result.review.checked).toBe(true);
  });
});

describe("review warnings", () => {
  it("has none for an ordinary filled form, so no field is singled out", () => {
    expect(reviewWarnings(form, filledState())).toEqual({ fields: {}, sections: {} });
  });

  it("shows the warning when the new address is identical to the old one", () => {
    let state = filledState();
    for (const part of ["line", "area", "city", "pincode"]) {
      state = setField(form, state, `newAddress.${part}`, ANSWERS[`oldAddress.${part}`], TODAY).state;
    }
    const warnings = reviewWarnings(form, state);
    expect(warnings.sections).toEqual({ newAddress: [form.copyRules![0].identicalWarning] });
    expect(warnings.fields["newAddress.pincode"]).toEqual([form.copyRules![0].sameNumberWarning]);
  });
});
