import { describe, expect, it } from "vitest";
import { addressChangeForm } from "../forms/address-change";
import { quickTestForm } from "../forms/quick-test";
import { formTools } from "./form-agent";
import { copySection, setField } from "./form-state";
import { TODAY, filledState } from "./test-fixtures";

const SAME_NUMBER = addressChangeForm.copyRules![0].sameNumberWarning!;
const IDENTICAL = addressChangeForm.copyRules![0].identicalWarning!;

// Old address from the fixture: "12, Gandhi Street", Gandhi Nagar, Madurai, 625020.
const withOldAddress = () =>
  filledState(["oldAddress.line", "oldAddress.area", "oldAddress.city", "oldAddress.pincode"]);

const warningsFor = (fieldId: string, value: string) =>
  setField(addressChangeForm, withOldAddress(), fieldId, value, TODAY).result.warnings ?? [];

describe("same number as the old address", () => {
  it("warns when a house number line or pincode is identical to the old one", () => {
    expect(warningsFor("newAddress.line", "12, Gandhi Street")).toContain(SAME_NUMBER);
    expect(warningsFor("newAddress.line", "12, gandhi street")).toContain(SAME_NUMBER);
    expect(warningsFor("newAddress.pincode", "625 020")).toContain(SAME_NUMBER);
  });

  it("doesn't warn when the value differs", () => {
    expect(warningsFor("newAddress.line", "13, Gandhi Street")).not.toContain(SAME_NUMBER);
    expect(warningsFor("newAddress.pincode", "625021")).not.toContain(SAME_NUMBER);
  });

  it("doesn't warn for values without digits, or outside the new address", () => {
    expect(warningsFor("newAddress.city", "Madurai")).not.toContain(SAME_NUMBER);
    expect(warningsFor("oldAddress.pincode", "625020")).not.toContain(SAME_NUMBER);
  });

  it("doesn't warn when the person chose to copy from the old address", () => {
    const { result } = copySection(
      addressChangeForm,
      withOldAddress(),
      addressChangeForm.copyRules![0],
      ["line", "area", "city", "pincode"],
      TODAY,
    );
    expect(result.warnings).toEqual([IDENTICAL]);
  });

  it("comes with the identical-address warning when both apply", () => {
    const state = copySection(
      addressChangeForm,
      withOldAddress(),
      addressChangeForm.copyRules![0],
      ["line", "area", "city"],
      TODAY,
    ).state;
    const { result } = setField(addressChangeForm, state, "newAddress.pincode", "625020", TODAY);
    expect(result.warnings).toEqual([IDENTICAL, SAME_NUMBER]);
  });

  it("works on the quick test form too", () => {
    let state = filledState(["oldAddress.line", "oldAddress.pincode"]);
    // filledState builds an address-change state; keep only the quick test's fields.
    state = Object.fromEntries(
      quickTestForm.sections.flatMap((s) => s.fields).map((f) => [f.id, state[f.id]]),
    );
    const { result } = setField(quickTestForm, state, "newAddress.pincode", "625020", TODAY);
    expect(result.warnings).toContain(SAME_NUMBER);
  });
});

describe("tools per form", () => {
  it("declares the copy tool only for forms with a copy rule", () => {
    const names = (form: typeof quickTestForm) => formTools(form).map((t) => t.name);
    expect(names(quickTestForm)).toContain("copy_from_old_address");
    expect(names({ ...quickTestForm, copyRules: undefined })).toEqual([
      "set_field",
      "skip_field",
      "confirm_form",
    ]);
  });

  it("only offers the quick test form's own fields to set_field", () => {
    const setFieldTool = formTools(quickTestForm).find((t) => t.name === "set_field")!;
    const ids = (setFieldTool.parameters!.properties!.field_id.enum ?? []) as string[];
    expect(ids).toEqual([
      "fullName",
      "dateOfBirth",
      "mobile",
      "oldAddress.line",
      "oldAddress.pincode",
      "newAddress.line",
      "newAddress.pincode",
      "jointAccount",
      "reason",
    ]);
  });
});
