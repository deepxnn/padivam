import { PDFDocument, PDFRadioGroup, PDFTextField, StandardFonts, rgb, type PDFField } from "pdf-lib";
import { formFields, type FormDefinition } from "../forms/types";
import type { FormState } from "./form-state";

// Runs in the browser only: the person's answers never leave their device.

const NOTE_COLOR = rgb(0.55, 0.35, 0);
const FOOTER_COLOR = rgb(0.35, 0.35, 0.35);

export class TemplateMismatchError extends Error {}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** DD/MM/YYYY, the format the form uses for dates. */
export function formDate(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function pdfFileName(form: FormDefinition, date: Date): string {
  return `padivam-${form.id}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.pdf`;
}

/** Throws if any form field has no PDF field of the same name. */
export function checkTemplate(pdf: PDFDocument, form: FormDefinition): void {
  const pdfForm = pdf.getForm();
  const missing = formFields(form)
    .map((field) => field.id)
    .filter((id) => !pdfForm.getFieldMaybe(id));
  if (missing.length > 0) {
    throw new TemplateMismatchError(
      `The PDF template has no field for: ${missing.join(", ")}. Run "npm run make:template" to rebuild it from the form definition.`,
    );
  }
}

function fillOne(pdfField: PDFField, fieldId: string, value: string | undefined): void {
  if (pdfField instanceof PDFTextField) {
    pdfField.setText(value);
  } else if (pdfField instanceof PDFRadioGroup) {
    if (value === undefined) {
      pdfField.clear();
    } else if (pdfField.getOptions().includes(value)) {
      pdfField.select(value);
    } else {
      throw new TemplateMismatchError(`The PDF field "${fieldId}" has no option "${value}".`);
    }
  } else {
    throw new TemplateMismatchError(`The PDF field "${fieldId}" is of a type we don't fill.`);
  }
}

/** Writes every filled value into its PDF field. Fill-by-hand and skipped fields are left empty. */
export function fillFields(pdf: PDFDocument, form: FormDefinition, state: FormState): void {
  checkTemplate(pdf, form);
  const pdfForm = pdf.getForm();
  for (const field of formFields(form)) {
    const fieldState = state[field.id];
    const value =
      field.type !== "sensitive" && fieldState?.status === "filled" ? fieldState.value : undefined;
    fillOne(pdfForm.getField(field.id), field.id, value);
  }
}

export function pdfFooter(date: Date, reviewed: boolean): string {
  return reviewed
    ? `Draft prepared with Padivam on ${formDate(date)}. Checked by a family member or helper. Check again before submitting.`
    : `Draft prepared with Padivam on ${formDate(date)}. Check every detail before submitting.`;
}

async function drawNotes(pdf: PDFDocument, form: FormDefinition, today: Date, reviewed: boolean): Promise<void> {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const pdfForm = pdf.getForm();

  for (const field of formFields(form).filter((f) => f.type === "sensitive")) {
    for (const widget of pdfForm.getField(field.id).acroField.getWidgets()) {
      const page = pages.find((p) => p.ref === widget.P()) ?? pages[0];
      const box = widget.getRectangle();
      page.drawText("Fill by hand", {
        x: box.x + box.width + 8,
        y: box.y + (box.height - 8) / 2 + 1,
        size: 8,
        font,
        color: NOTE_COLOR,
      });
    }
  }

  const footer = pdfFooter(today, reviewed);
  for (const page of pages) {
    page.drawText(footer, { x: 48, y: 24, size: 8, font, color: FOOTER_COLOR });
  }
}

/** Fills the template, adds the notes and footer, and flattens it so values can't be edited by accident. */
export async function fillPdf(
  templateBytes: ArrayBuffer | Uint8Array,
  form: FormDefinition,
  state: FormState,
  today: Date = new Date(),
  reviewed = false,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(templateBytes);
  fillFields(pdf, form, state);
  await drawNotes(pdf, form, today, reviewed);
  pdf.getForm().flatten();
  return pdf.save();
}

/** Fetches the form's blank template (a static file; nothing about the person is sent) and fills it. */
export async function buildFilledPdf(
  form: FormDefinition,
  state: FormState,
  today: Date = new Date(),
  reviewed = false,
): Promise<Uint8Array> {
  if (!form.pdfTemplate) throw new Error(`The form "${form.id}" has no PDF template.`);
  const res = await fetch(form.pdfTemplate);
  if (!res.ok) throw new Error(`Could not load the PDF template (HTTP ${res.status}).`);
  return fillPdf(await res.arrayBuffer(), form, state, today, reviewed);
}
