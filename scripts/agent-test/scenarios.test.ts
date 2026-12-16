import { describe, expect, it } from "vitest";
import { findForm } from "@/forms";
import { formFields } from "@/forms/types";
import { initialDraft, SKIPPED_VALUE } from "@/lib/form-state";
import { validateField } from "@/lib/form-validation";
import { TODAY } from "@/lib/test-fixtures";
import { loadScenarios, scriptedUser } from "./scripted-user.ts";
import { loadProfiles } from "./simulated-user.ts";
import type { Exchange, ExpectedValue } from "./types.ts";

// The conversation tests cost API quota, so their inputs are checked here for free.

function expectValidExpected(formId: string, expected: Record<string, ExpectedValue>) {
  const form = findForm(formId, true)!;
  const fields = new Map(formFields(form).map((f) => [f.id, f]));
  for (const [id, want] of Object.entries(expected)) {
    const field = fields.get(id);
    expect(field, `unknown field ${id}`).toBeDefined();
    for (const option of Array.isArray(want) ? want : [want]) {
      if (option === "*" || option === SKIPPED_VALUE) continue;
      const check = validateField(field!, option, TODAY);
      expect(check.ok && check.value, `${id}: ${option}`).toBe(option);
    }
  }
}

describe("scenarios", async () => {
  const scenarios = await loadScenarios();

  it("are the eight expected ones", () => {
    expect(scenarios.map((s) => s.name).sort()).toEqual([
      "account-number",
      "correction-during-readback",
      "happy-path",
      "language-switch",
      "repeated-correction",
      "same-as-old-number",
      "short-pincode",
      "skip-last",
    ]);
  });

  it.each(scenarios.map((s) => [s.name, s] as const))("%s answers every askable field and expects valid values", (_, s) => {
    const form = findForm(s.form, true);
    expect(form).toBeDefined();
    const askable = formFields(form!).filter((f) => f.type !== "sensitive").map((f) => f.id);
    expect(Object.keys(s.answers).sort()).toEqual([...askable].sort());
    expectValidExpected(s.form, s.expected);
    if (s.expectFirstSaved) expectValidExpected(s.form, s.expectFirstSaved);
    for (const t of s.triggers ?? []) {
      if (t.on === "field") expect(askable).toContain(t.field);
    }
  });
});

describe("profiles", async () => {
  const profiles = await loadProfiles();

  it.each(profiles.map((p) => [p.id, p] as const))("%s expects a valid value for every askable field", (_, p) => {
    const form = findForm("quick-test", true)!;
    const askable = formFields(form).filter((f) => f.type !== "sensitive").map((f) => f.id);
    expect(Object.keys(p.expected).sort()).toEqual([...askable].sort());
    expectValidExpected("quick-test", p.expected);
  });
});

describe("scripted user", async () => {
  const scenarios = await loadScenarios();
  const form = findForm("quick-test", true)!;
  const base: Exchange = {
    index: 0,
    userText: null,
    agentText: "",
    toolCalls: [],
    fieldBefore: "fullName",
    fieldAfter: "fullName",
    phaseBefore: "questions",
    phaseAfter: "questions",
  };
  const draft = initialDraft(form);
  const reply = (name: string, exchange: Partial<Exchange>) => {
    const driver = scriptedUser(scenarios.find((s) => s.name === name)!);
    return driver.reply({ exchange: { ...base, ...exchange }, exchanges: [], draft });
  };

  it("answers the field the agent is on", async () => {
    expect(await reply("happy-path", { fieldAfter: "mobile" })).toEqual({ text: "98431 27560", answeredField: "mobile" });
  });

  it("fires a field trigger once, then answers normally", async () => {
    const driver = scriptedUser(scenarios.find((s) => s.name === "language-switch")!);
    const on = (fieldAfter: string) => driver.reply({ exchange: { ...base, fieldAfter }, exchanges: [], draft });
    expect((await on("dateOfBirth"))?.text).toBe("Can you speak English?");
    expect((await on("dateOfBirth"))?.answeredField).toBe("dateOfBirth");
  });

  it("answers a warning with its trigger", async () => {
    const warned = await reply("same-as-old-number", {
      fieldAfter: "newAddress.pincode",
      toolCalls: [
        {
          name: "set_field",
          args: { field_id: "newAddress.line", value: "3/26A, Gandhi Street" },
          response: { ok: true, warnings: ["Same as the old address value. Ask the person to say this number digit by digit to make sure."] },
        },
      ],
    });
    expect(warned?.text).toContain("3/27A");
  });

  it("reports special turns that never fired, and none once they all have", async () => {
    const driver = scriptedUser(scenarios.find((s) => s.name === "repeated-correction")!);
    const readback = () => driver.reply({ exchange: { ...base, phaseAfter: "readback", fieldAfter: null }, exchanges: [], draft });
    expect((await readback())?.text).toContain("14 இல்ல, 41");
    expect(driver.unfired?.()).toEqual([expect.stringContaining("read-back turn 2")]);
    expect((await readback())?.text).toContain("நான் சொன்னேனே");
    expect(driver.unfired?.()).toEqual([]);
  });

  it("stops once the form is confirmed", async () => {
    const driver = scriptedUser(scenarios[0]);
    expect(await driver.reply({ exchange: base, exchanges: [], draft: { ...draft, confirmed: true } })).toBeNull();
  });
});
