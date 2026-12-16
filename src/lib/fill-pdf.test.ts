import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { PDFDocument, PDFRadioGroup, PDFTextField } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildTemplate } from "../../scripts/make-form-template.mjs";
import { addressChangeForm as form } from "../forms/address-change";
import { allForms } from "../forms";
import { formFields, type FormDefinition } from "../forms/types";
import { skipField } from "./form-state";
import { TemplateMismatchError, checkTemplate, fillFields, fillPdf, formDate, pdfFileName } from "./fill-pdf";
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
});
