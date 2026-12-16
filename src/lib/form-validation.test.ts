import { describe, expect, it } from "vitest";
import { addressChangeForm } from "../forms/address-change";
import { formFields } from "../forms/types";
import {
  validateAddressLine,
  validateChoice,
  validateDate,
  validateEmail,
  validateField,
  validateFreeText,
  validateMobile,
  validateName,
  validatePincode,
  validatePlace,
  validateYesNo,
} from "./form-validation";
import { copySection, initialFormState, setField, skipField, type FormState } from "./form-state";
import { buildSystemInstruction, formTools, runFormTool } from "./form-agent";
import { conversationLanguage } from "../config/language";

// Local time, so the test doesn't depend on the machine's time zone.
const TODAY = new Date(2026, 11, 16);

const value = (r: { ok: boolean; value?: string }) => (r.ok ? r.value : undefined);

describe("validateName", () => {
  it("accepts and capitalises names", () => {
    expect(value(validateName("murugan"))).toBe("Murugan");
    expect(value(validateName("  lakshmi   devi "))).toBe("Lakshmi Devi");
    expect(value(validateName("MURUGAN"))).toBe("Murugan");
    expect(value(validateName("R.K. Selvam"))).toBe("R.K. Selvam");
    expect(value(validateName("o’brien"))).toBe("O'brien");
  });

  it("rejects empty, Tamil script, digits and too-short names", () => {
    expect(validateName("   ").ok).toBe(false);
    expect(validateName("முருகன்").ok).toBe(false);
    expect(validateName("Murugan முருகன்").ok).toBe(false);
    expect(validateName("Murugan 2").ok).toBe(false);
    expect(validateName("K").ok).toBe(false);
  });
});

describe("validatePlace", () => {
  it("accepts and capitalises place names, keeping abbreviations", () => {
    expect(value(validatePlace("gandhi nagar"))).toBe("Gandhi Nagar");
    expect(value(validatePlace("Tamil Nadu"))).toBe("Tamil Nadu");
    expect(value(validatePlace("KK Nagar"))).toBe("KK Nagar");
  });

  it("rejects empty, Tamil script and digits", () => {
    expect(validatePlace("").ok).toBe(false);
    expect(validatePlace("காந்தி நகர்").ok).toBe(false);
    expect(validatePlace("Sector 4").ok).toBe(false);
  });
});

describe("validateAddressLine", () => {
  it("accepts house numbers and streets", () => {
    expect(value(validateAddressLine("12/4, gandhi street"))).toBe("12/4, Gandhi Street");
    expect(value(validateAddressLine("No. 5, MG Road"))).toBe("No. 5, MG Road");
    expect(value(validateAddressLine("Flat 3B, Lake View (2nd floor)"))).toBe(
      "Flat 3B, Lake View (2nd Floor)",
    );
  });

  it("rejects empty, Tamil script and odd symbols", () => {
    expect(validateAddressLine(" ").ok).toBe(false);
    expect(validateAddressLine("12, காந்தி தெரு").ok).toBe(false);
    expect(validateAddressLine("12 @ Main Road").ok).toBe(false);
  });
});

describe("validateDate", () => {
  it("accepts real past dates and pads them", () => {
    expect(value(validateDate("05/08/1958", {}, TODAY))).toBe("05/08/1958");
    expect(value(validateDate("5/8/1958", {}, TODAY))).toBe("05/08/1958");
    expect(value(validateDate("29-02-2000", {}, TODAY))).toBe("29/02/2000");
    expect(value(validateDate("16/12/2026", {}, TODAY))).toBe("16/12/2026");
  });

  it("rejects wrong formats and impossible dates", () => {
    expect(validateDate("1958-08-05", {}, TODAY).ok).toBe(false);
    expect(validateDate("5 August 1958", {}, TODAY).ok).toBe(false);
    expect(validateDate("31/04/1990", {}, TODAY).ok).toBe(false);
    expect(validateDate("29/02/1999", {}, TODAY).ok).toBe(false);
    expect(validateDate("10/13/1990", {}, TODAY).ok).toBe(false);
  });

  it("rejects future dates", () => {
    expect(validateDate("17/12/2026", {}, TODAY).ok).toBe(false);
    expect(validateDate("01/01/2030", {}, TODAY).ok).toBe(false);
  });

  it("checks plausible age when a maximum is given", () => {
    expect(validateDate("16/12/1906", { maxAgeYears: 120 }, TODAY).ok).toBe(true);
    expect(validateDate("17/12/1905", { maxAgeYears: 120 }, TODAY).ok).toBe(true);
    expect(validateDate("16/12/1905", { maxAgeYears: 120 }, TODAY).ok).toBe(false);
    expect(validateDate("01/01/1850", { maxAgeYears: 120 }, TODAY).ok).toBe(false);
  });
});

describe("validateMobile", () => {
  it("normalises valid Indian mobile numbers", () => {
    expect(value(validateMobile("98765 43210"))).toBe("9876543210");
    expect(value(validateMobile("+91 98765-43210"))).toBe("9876543210");
    expect(value(validateMobile("919876543210"))).toBe("9876543210");
    expect(value(validateMobile("09876543210"))).toBe("9876543210");
    expect(value(validateMobile("6000000000"))).toBe("6000000000");
  });

  it("rejects wrong length, wrong first digit and letters", () => {
    expect(validateMobile("987654321").ok).toBe(false);
    expect(validateMobile("98765432101").ok).toBe(false);
    expect(validateMobile("5876543210").ok).toBe(false);
    expect(validateMobile("98765abcde").ok).toBe(false);
  });
});

describe("validatePincode", () => {
  it("accepts 6-digit pincodes", () => {
    expect(value(validatePincode("600 040"))).toBe("600040");
    expect(value(validatePincode("641001"))).toBe("641001");
  });

  it("rejects wrong length, a leading 0 and letters", () => {
    expect(validatePincode("60004").ok).toBe(false);
    expect(validatePincode("6000401").ok).toBe(false);
    expect(validatePincode("060040").ok).toBe(false);
    expect(validatePincode("6000AB").ok).toBe(false);
  });
});

describe("validateEmail", () => {
  it("accepts and lowercases emails", () => {
    expect(value(validateEmail("Murugan.K@Example.com"))).toBe("murugan.k@example.com");
    expect(value(validateEmail("murugan @ gmail . com"))).toBe("murugan@gmail.com");
  });

  it("rejects malformed emails", () => {
    expect(validateEmail("").ok).toBe(false);
    expect(validateEmail("murugan.gmail.com").ok).toBe(false);
    expect(validateEmail("murugan@gmail").ok).toBe(false);
    expect(validateEmail("முருகன்@gmail.com").ok).toBe(false);
  });
});

describe("validateChoice", () => {
  const options = ["Aadhaar card", "Voter ID", "Ration card"];

  it("returns the canonical option, ignoring case", () => {
    expect(value(validateChoice("voter id", options))).toBe("Voter ID");
    expect(value(validateChoice(" Ration Card ", options))).toBe("Ration card");
  });

  it("rejects anything not in the list", () => {
    expect(validateChoice("PAN card", options).ok).toBe(false);
    expect(validateChoice("", options).ok).toBe(false);
  });
});

describe("validateYesNo", () => {
  it("normalises yes and no", () => {
    expect(value(validateYesNo("yes"))).toBe("Yes");
    expect(value(validateYesNo("N"))).toBe("No");
    expect(value(validateYesNo("false"))).toBe("No");
  });

  it("rejects anything else", () => {
    expect(validateYesNo("maybe").ok).toBe(false);
    expect(validateYesNo("ஆமா").ok).toBe(false);
  });
});

describe("validateFreeText", () => {
  it("accepts English text and capitalises the first letter", () => {
    expect(value(validateFreeText("moved to live with my son"))).toBe("Moved to live with my son");
  });

  it("rejects empty, untranslated and overlong text", () => {
    expect(validateFreeText(" ").ok).toBe(false);
    expect(validateFreeText("மகன் வீட்டுக்கு போனேன்").ok).toBe(false);
    expect(validateFreeText("a".repeat(301)).ok).toBe(false);
  });
});

describe("validateField", () => {
  it("never accepts a value for a sensitive field", () => {
    const account = formFields(addressChangeForm).find((f) => f.id === "accountNumber")!;
    expect(validateField(account, "1234567890").ok).toBe(false);
  });
});

describe("form state", () => {
  const form = addressChangeForm;

  it("starts with sensitive fields marked fill-by-hand", () => {
    const state = initialFormState(form);
    expect(state.accountNumber.status).toBe("handFill");
    expect(state.fullName.status).toBe("empty");
  });

  it("stores a valid value and reports what is still missing", () => {
    const { state, result } = setField(form, initialFormState(form), "fullName", "murugan", TODAY);
    expect(result.ok).toBe(true);
    expect(state.fullName).toEqual({ status: "filled", value: "Murugan" });
    expect(result.remaining_fields).not.toContain("fullName");
    expect(result.remaining_fields).not.toContain("accountNumber");
    expect(result.next_field).toBe("dateOfBirth");
  });

  it("overwrites an earlier value on correction", () => {
    let state = setField(form, initialFormState(form), "mobile", "9876543210", TODAY).state;
    state = setField(form, state, "mobile", "9123456780", TODAY).state;
    expect(state.mobile.value).toBe("9123456780");
  });

  it("keeps the state unchanged on an invalid value", () => {
    const start = initialFormState(form);
    const { state, result } = setField(form, start, "newAddress.pincode", "12345", TODAY);
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(state).toBe(start);
  });

  it("refuses sensitive and unknown fields", () => {
    const start = initialFormState(form);
    expect(setField(form, start, "accountNumber", "1234", TODAY).result.ok).toBe(false);
    expect(setField(form, start, "aadhaar", "1234", TODAY).result.ok).toBe(false);
  });

  it("skips only optional fields", () => {
    const start = initialFormState(form);
    const skipped = skipField(form, start, "email");
    expect(skipped.result.ok).toBe(true);
    expect(skipped.state.email.status).toBe("skipped");
    expect(skipField(form, start, "fullName").result.ok).toBe(false);
  });
});

describe("copy from old address", () => {
  const form = addressChangeForm;
  const rule = form.copyRules![0];

  function withOldAddress(): FormState {
    let state = initialFormState(form);
    for (const [id, v] of Object.entries({
      "oldAddress.line": "12, Gandhi Street",
      "oldAddress.area": "Gandhi Nagar",
      "oldAddress.city": "Madurai",
      "oldAddress.pincode": "625020",
    })) {
      state = setField(form, state, id, v, TODAY).state;
    }
    return state;
  }

  it("copies every requested part that is filled", () => {
    const { state, result } = copySection(form, withOldAddress(), rule, ["area", "city", "pincode"], TODAY);
    expect(result.ok).toBe(true);
    expect(result.copied).toEqual({ area: "Gandhi Nagar", city: "Madurai", pincode: "625020" });
    expect(result.skipped).toEqual([]);
    expect(state["newAddress.city"]).toEqual({ status: "filled", value: "Madurai" });
    expect(state["newAddress.line"].status).toBe("empty");
    expect(result.remaining_fields).toContain("newAddress.line");
    expect(result.remaining_fields).toContain("newAddress.district");
  });

  it("skips parts that are empty in the old address", () => {
    let start = initialFormState(form);
    start = setField(form, start, "oldAddress.city", "Madurai", TODAY).state;
    const { state, result } = copySection(form, start, rule, ["city", "pincode"], TODAY);
    expect(result.ok).toBe(true);
    expect(result.copied).toEqual({ city: "Madurai" });
    expect(result.skipped).toEqual(["pincode"]);
    expect(state["newAddress.pincode"].status).toBe("empty");
  });

  it("fails when nothing could be copied", () => {
    const start = initialFormState(form);
    const { state, result } = copySection(form, start, rule, ["line"], TODAY);
    expect(result.ok).toBe(false);
    expect(result.skipped).toEqual(["line"]);
    expect(state).toBe(start);
  });

  it("refuses district and state, which the old address doesn't have", () => {
    const start = withOldAddress();
    const { state, result } = copySection(form, start, rule, ["city", "district"], TODAY);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("district");
    expect(state).toBe(start);
  });

  it("is reachable through runFormTool with the declared tool name", () => {
    const { state } = runFormTool(form, withOldAddress(), "copy_from_old_address", { parts: ["city"] }, TODAY);
    expect(state["newAddress.city"].value).toBe("Madurai");
  });

  it("warns when the new address becomes identical to the old one", () => {
    const copied = copySection(form, withOldAddress(), rule, ["line", "area", "city", "pincode"], TODAY);
    expect(copied.result.warning).toBe("New address is identical to the old address.");

    let state = copySection(form, withOldAddress(), rule, ["line", "area", "city"], TODAY).state;
    const last = setField(form, state, "newAddress.pincode", "625 020", TODAY);
    expect(last.result.ok).toBe(true);
    expect(last.result.warning).toBe("New address is identical to the old address.");
    state = last.state;

    // District and state aren't in the old address, so they don't affect the check.
    expect(setField(form, state, "newAddress.state", "Tamil Nadu", TODAY).result.warning).toBe(
      "New address is identical to the old address.",
    );
  });

  it("ignores case when comparing", () => {
    let state = copySection(form, withOldAddress(), rule, ["area", "city", "pincode"], TODAY).state;
    const result = setField(form, state, "newAddress.line", "12, GANDHI STREET", TODAY).result;
    expect(result.warning).toBe("New address is identical to the old address.");
    state = setField(form, state, "newAddress.line", "14, Gandhi Street", TODAY).state;
    expect(state["newAddress.line"].value).toBe("14, Gandhi Street");
  });

  it("doesn't warn when any part differs or is still empty", () => {
    const partial = copySection(form, withOldAddress(), rule, ["area", "city", "pincode"], TODAY);
    expect(partial.result.warning).toBeUndefined();
    const different = setField(form, partial.state, "newAddress.line", "14, Gandhi Street", TODAY);
    expect(different.result.warning).toBeUndefined();
  });

  it("doesn't warn on changes outside the new address", () => {
    const state = copySection(form, withOldAddress(), rule, ["line", "area", "city", "pincode"], TODAY).state;
    expect(setField(form, state, "fullName", "Murugan", TODAY).result.warning).toBeUndefined();
  });
});

describe("session config", () => {
  it("declares the copy tool and mentions it in the instruction", () => {
    const names = formTools(addressChangeForm).map((tool) => tool.name);
    expect(names).toEqual(["set_field", "skip_field", "copy_from_old_address"]);
    const instruction = buildSystemInstruction(addressChangeForm, conversationLanguage);
    expect(instruction).toContain("copy_from_old_address");
    expect(instruction).toContain("New address is identical to the old address.");
    expect(instruction).toContain("District and State of the new address are not in the old address");
  });
});

describe("remaining fields and form completion", () => {
  const form = addressChangeForm;

  // Every askable field with a valid answer, in form order.
  const ANSWERS: Record<string, string> = {
    fullName: "Murugan",
    dateOfBirth: "05/08/1958",
    mobile: "9876543210",
    email: "murugan@example.com",
    "oldAddress.line": "12, Gandhi Street",
    "oldAddress.area": "Gandhi Nagar",
    "oldAddress.city": "Madurai",
    "oldAddress.pincode": "625020",
    "newAddress.line": "4, Lake Road",
    "newAddress.area": "Anna Nagar",
    "newAddress.city": "Chennai",
    "newAddress.district": "Chennai",
    "newAddress.state": "Tamil Nadu",
    "newAddress.pincode": "600040",
    addressProof: "Voter ID",
    jointAccount: "No",
    reason: "Moved to live with my son",
  };

  function fill(ids: string[]): FormState {
    let state = initialFormState(form);
    for (const id of ids) {
      const { state: next, result } = setField(form, state, id, ANSWERS[id], TODAY);
      expect(result.ok, id).toBe(true);
      state = next;
    }
    return state;
  }

  it("lists every askable field in form order at the start, never fill-by-hand fields", () => {
    const { result } = setField(form, initialFormState(form), "fullName", "Murugan", TODAY);
    expect(result.remaining_fields).toEqual(Object.keys(ANSWERS).slice(1));
    expect(result.remaining_fields).not.toContain("accountNumber");
    expect(result.next_field).toBe("dateOfBirth");
    expect(result.form_complete).toBe(false);
  });

  it("is not complete while optional fields are still unanswered", () => {
    const allRequired = Object.keys(ANSWERS).filter((id) => id !== "email" && id !== "reason");
    const state = fill(allRequired);
    const { result } = setField(form, state, "jointAccount", "Yes", TODAY);
    expect(result.remaining_fields).toEqual(["email", "reason"]);
    expect(result.next_field).toBe("email");
    expect(result.form_complete).toBe(false);
  });

  it("counts skipped optional fields as answered", () => {
    const state = fill(Object.keys(ANSWERS).filter((id) => id !== "email" && id !== "reason"));
    const afterEmail = skipField(form, state, "email");
    expect(afterEmail.result.remaining_fields).toEqual(["reason"]);
    expect(afterEmail.result.next_field).toBe("reason");
    expect(afterEmail.result.form_complete).toBe(false);

    const afterReason = skipField(form, afterEmail.state, "reason");
    expect(afterReason.result.remaining_fields).toEqual([]);
    expect(afterReason.result.next_field).toBeNull();
    expect(afterReason.result.form_complete).toBe(true);
  });

  it("is complete once every field is filled, with fill-by-hand fields still blank", () => {
    const state = fill(Object.keys(ANSWERS).slice(0, -1));
    const { state: done, result } = setField(form, state, "reason", ANSWERS.reason, TODAY);
    expect(result.form_complete).toBe(true);
    expect(result.remaining_fields).toEqual([]);
    expect(done.accountNumber.status).toBe("handFill");
  });

  it("reports progress on rejected values too", () => {
    const { result } = setField(form, initialFormState(form), "mobile", "123", TODAY);
    expect(result.ok).toBe(false);
    expect(result.next_field).toBe("fullName");
    expect(result.form_complete).toBe(false);
  });

  it("includes the progress fields in copy responses", () => {
    const state = fill(["oldAddress.line", "oldAddress.area", "oldAddress.city", "oldAddress.pincode"]);
    const { result } = copySection(form, state, form.copyRules![0], ["city"], TODAY);
    expect(result.next_field).toBe("fullName");
    expect(result.remaining_fields).not.toContain("newAddress.city");
    expect(result.form_complete).toBe(false);
  });
});
