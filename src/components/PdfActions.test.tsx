import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PdfButtons } from "./PdfActions";

const noop = () => {};
const pdf = (canShareFile: boolean) => ({
  url: "blob:pdf",
  file: new File([], "form.pdf", { type: "application/pdf" }),
  canShareFile,
});

function buttons(html: string): Record<string, boolean> {
  const found: Record<string, boolean> = {};
  for (const [, attrs, label] of html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)) {
    found[label] = / disabled=""/.test(attrs);
  }
  return found;
}

describe("PDF buttons", () => {
  it("keep Download and Share disabled until the helper has ticked the check", () => {
    const html = renderToStaticMarkup(<PdfButtons pdf={pdf(true)} reviewed={false} onDownload={noop} onShare={noop} />);
    expect(buttons(html)).toEqual({ "Download PDF": true, "Share PDF": true });
    expect(html).toContain('href="blob:pdf"');
  });

  it("enable Download and Share once ticked", () => {
    const html = renderToStaticMarkup(<PdfButtons pdf={pdf(true)} reviewed onDownload={noop} onShare={noop} />);
    expect(buttons(html)).toEqual({ "Download PDF": false, "Share PDF": false });
  });

  it("hide Share when the browser can't share files", () => {
    const html = renderToStaticMarkup(<PdfButtons pdf={pdf(false)} reviewed onDownload={noop} onShare={noop} />);
    expect(buttons(html)).toEqual({ "Download PDF": false });
  });

  it("stay disabled while the PDF is being made, even when ticked", () => {
    const html = renderToStaticMarkup(<PdfButtons reviewed onDownload={noop} onShare={noop} />);
    expect(buttons(html)).toEqual({ "Preview PDF": true, "Download PDF": true });
  });
});
