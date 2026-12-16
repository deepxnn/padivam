import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { PDFDocument, PDFRadioGroup, PDFTextField } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildTemplate } from "../../scripts/make-form-template.mjs";
import { addressChangeForm as form } from "../forms/address-change";
import { allForms } from "../forms";
import { formFields, type FormDefinition } from "../forms/types";
import { skipField } from "./form-state";
import { TemplateMismatchError, checkTemplate, fillFields, fillPdf, formDate, pdfFileName, pdfFooter } from "./fill-pdf";
import { ANSWERS, TODAY, filledState } from "./test-fixtures";

async function freshTemplate(): Promise<PDFDocument> {
  return PDFDocument.load(await buildTemplate(form));
}

// Every field, sensitive ones included: those get an empty box to fill by hand.
function expectFieldsFor(pdf: PDFDocument, definition: FormDefinition) {
  const names = new Set(pdf.getForm().getFields().map((f) => f.getName()));
  const missing = formFields(definition)
    .map((f) => f.id)
    .filter((id) => !names.has(id));
  expect(missing).toEqual([]);
}

const formsWithTemplates = allForms.filter((f) => f.pdfTemplate);

describe("form definition ↔ PDF template", () => {
  it("covers both forms", () => {
    expect(formsWithTemplates.map((f) => f.id)).toEqual(["address-change", "quick-test"]);
  });

  describe.each(formsWithTemplates.map((f) => [f.id, f] as const))("%s", (_, definition) => {
    const templatePath = `public${definition.pdfTemplate}`;

    it("the committed template has a PDF field for every form field", async () => {
      expect(
        existsSync(templatePath),
        `${templatePath} is missing: run "npm run make:template" and commit it.`,
      ).toBe(true);
      expectFieldsFor(await PDFDocument.load(await readFile(templatePath)), definition);
    });

    it("the template script builds a PDF field for every form field", async () => {
      expectFieldsFor(await PDFDocument.load(await buildTemplate(definition)), definition);
    });
  });

  it("fails clearly when the template lacks a field", async () => {
    const empty = await PDFDocument.create();
    expect(() => checkTemplate(empty, form)).toThrow(TemplateMismatchError);
    expect(() => checkTemplate(empty, form)).toThrow(/fullName.*newAddress\.pincode/);
  });
});

describe("fill-pdf", () => {
  it("fills every answered field with the stored value", async () => {
    const pdf = await freshTemplate();
    fillFields(pdf, form, filledState());
    const pdfForm = pdf.getForm();

    for (const [id, value] of Object.entries(ANSWERS)) {
      const field = pdfForm.getField(id);
      if (field instanceof PDFRadioGroup) expect(field.getSelected(), id).toBe(value);
      else expect((field as PDFTextField).getText(), id).toBe(value);
    }
    expect(pdfForm.getTextField("accountNumber").getText()).toBeUndefined();
  });

  it("leaves skipped optional fields empty", async () => {
    const answered = Object.keys(ANSWERS).filter((id) => id !== "email");
    const state = skipField(form, filledState(answered), "email").state;
    const pdf = await freshTemplate();
    fillFields(pdf, form, state);
    expect(pdf.getForm().getTextField("email").getText()).toBeUndefined();
  });

  it("produces a flattened PDF with no editable fields left", async () => {
    const bytes = await fillPdf(await buildTemplate(form), form, filledState(), TODAY);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(pdf.getPageCount()).toBe(1);
  });

  it("formats the footer date and file name", () => {
    expect(formDate(TODAY)).toBe("16/12/2026");
    expect(pdfFileName(form, TODAY)).toBe("padivam-address-change-2026-12-16.pdf");
  });

  it("says the draft was checked only when the helper has reviewed it", async () => {
    const reviewed = pdfFooter(TODAY, true);
    const unreviewed = pdfFooter(TODAY, false);
    expect(reviewed).toBe(
      "Draft prepared with Padivam on 16/12/2026. Checked by a family member or helper. Check again before submitting.",
    );
    expect(unreviewed).toBe("Draft prepared with Padivam on 16/12/2026. Check every detail before submitting.");

    // Standard-font text is written into compressed page streams as hex.
    const hex = (text: string) => Buffer.from(text, "latin1").toString("hex").toUpperCase();
    const pdfText = async (isReviewed: boolean) => {
      const bytes = Buffer.from(await fillPdf(await buildTemplate(form), form, filledState(), TODAY, isReviewed));
      const raw = bytes.toString("latin1");
      const streams = [...raw.matchAll(/stream\r?\n/g)].map((m) => {
        const start = m.index + m[0].length;
        const body = bytes.subarray(start, raw.indexOf("endstream", start));
        try {
          return inflateSync(body).toString("latin1");
        } catch {
          return "";
        }
      });
      return streams.join("\n").toUpperCase();
    };
    const plain = await pdfText(false);
    expect(plain).toContain(hex(unreviewed));
    expect(plain).not.toContain(hex("Checked by a family member"));
    expect(await pdfText(true)).toContain(hex(reviewed));
  });
});
