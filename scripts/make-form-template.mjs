// Generates the fillable PDF for every form that has a pdfTemplate:
//   npm run make:template
// Every PDF field is named after the form field id, so src/lib/fill-pdf.ts can
// fill it directly. Commit the generated files.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
// Node runs these .ts files directly by stripping their types. That works
// because files in src/forms import each other with explicit .ts extensions.
import { allForms } from "../src/forms/index.ts";

const A4 = [595.28, 841.89];
const MARGIN = 48;
const BOX_X = 200;
const BOX_WIDTH = A4[0] - MARGIN - BOX_X;
const BOX_HEIGHT = 18;
const ROW_GAP = 7;
// Room for "Fill by hand" to the right of the box.
const SENSITIVE_BOX_WIDTH = 200;
const MULTILINE_BOX_HEIGHT = 52;
const CHOICE_SIZE = 12;

const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.4, 0.4, 0.4);
const BORDER = rgb(0.45, 0.45, 0.5);
const BOX_FILL = rgb(0.97, 0.97, 1);
const SECTION_FILL = rgb(0.9, 0.92, 0.95);

/** Builds the template for a form definition and returns the PDF bytes. */
export async function buildTemplate(form) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${form.organisation} – ${form.title}`);
  pdf.setCreator("Padivam");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const acroForm = pdf.getForm();
  const page = pdf.addPage(A4);

  let y = A4[1] - MARGIN;
  page.drawText(`${form.organisation} – ${form.title}`, {
    x: MARGIN,
    y: y - 18,
    size: 18,
    font: bold,
    color: INK,
  });
  y -= 34;
  page.drawText(`${form.organisation} is fictional. This form is a sample and is not accepted anywhere.`, {
    x: MARGIN,
    y,
    size: 9,
    font: regular,
    color: MUTED,
  });
  y -= 12;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: A4[0] - MARGIN, y },
    thickness: 1,
    color: BORDER,
  });
  y -= 16;

  form.sections.forEach((section, index) => {
    page.drawRectangle({
      x: MARGIN,
      y: y - 18,
      width: A4[0] - 2 * MARGIN,
      height: 18,
      color: SECTION_FILL,
    });
    page.drawText(`${index + 1}. ${section.title}`, {
      x: MARGIN + 6,
      y: y - 13,
      size: 11,
      font: bold,
      color: INK,
    });
    y -= 18 + 8;

    for (const field of section.fields) {
      const multiline = field.type === "freeText";
      const height = multiline ? MULTILINE_BOX_HEIGHT : BOX_HEIGHT;
      const label = field.required ? field.label : `${field.label} (optional)`;
      page.drawText(label, { x: MARGIN, y: y - 13, size: 10, font: regular, color: INK });

      if (field.type === "yesNo") {
        addYesNo(acroForm, page, field.id, y, regular);
      } else {
        const box = acroForm.createTextField(field.id);
        if (multiline) box.enableMultiline();
        box.addToPage(page, {
          x: BOX_X,
          y: y - height,
          width: field.type === "sensitive" ? SENSITIVE_BOX_WIDTH : BOX_WIDTH,
          height,
          borderColor: BORDER,
          borderWidth: 1,
          backgroundColor: BOX_FILL,
          textColor: INK,
          font: regular,
        });
        box.setFontSize(multiline ? 9 : 10);
      }
      y -= height + ROW_GAP;
    }
    y -= 8;
  });

  y -= 30;
  for (const [x, text] of [
    [MARGIN, "Signature of account holder"],
    [BOX_X + 150, "Date"],
  ]) {
    page.drawLine({ start: { x, y }, end: { x: x + 180, y }, thickness: 0.75, color: BORDER });
    page.drawText(text, { x, y: y - 12, size: 9, font: regular, color: MUTED });
  }

  return pdf.save();
}

// Yes / No boxes for one field. A radio group keeps the two mutually exclusive.
function addYesNo(acroForm, page, fieldId, y, font) {
  const group = acroForm.createRadioGroup(fieldId);
  let x = BOX_X;
  for (const option of ["Yes", "No"]) {
    group.addOptionToPage(option, page, {
      x,
      y: y - 15,
      width: CHOICE_SIZE,
      height: CHOICE_SIZE,
      borderColor: BORDER,
      borderWidth: 1,
      backgroundColor: BOX_FILL,
      textColor: INK,
    });
    page.drawText(option, { x: x + CHOICE_SIZE + 5, y: y - 13, size: 10, font, color: INK });
    x += 70;
  }
}

async function main() {
  for (const form of allForms.filter((f) => f.pdfTemplate)) {
    const out = fileURLToPath(new URL(`../public${form.pdfTemplate}`, import.meta.url));
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, await buildTemplate(form));
    console.log(`Wrote ${out}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
