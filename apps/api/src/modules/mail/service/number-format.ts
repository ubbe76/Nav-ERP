import type { DocumentLanguage } from "@navet/shared";
import { documentTexts } from "./document-texts.js";

// The one number format of the documents and reports — a leaf without
// pdfkit, so pure files (year-end-checks.ts, configuration-lines.ts) can
// import it; document-pdf.ts re-exports it.
// Exported for the B6a economy reports, which format their own amounts
// (economy owns the content, mail owns the paper) and therefore need this
// function's minus handling — a balance sheet is full of negative numbers.
// `language` picks the locale (sv-SE "1 234,50", en-GB "1,234.50" — #7);
// the default keeps every internal caller Swedish.
export function formatNumber(value: number, decimals = 2, language: DocumentLanguage = "sv"): string {
  // sv-SE renders a negative sign as U+2212 (MINUS SIGN), which the old
  // Helvetica standard font (WinAnsi) had no glyph for. The embedded
  // Liberation Sans (pdf-fonts.ts) has one, but the documents and their
  // tests print the plain ASCII hyphen-minus since the credit notes, and
  // every caller that copies this text (economy reports, CSV) expects it —
  // so the normalization stays. Kept for every locale — ICU data differs
  // between builds.
  return value
    .toLocaleString(documentTexts(language).locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    .replace("−", "-");
}

// min–max decimals on the document's language (the quantity and price
// columns).
export function formatDecimals(value: number, min: number, max: number, language: DocumentLanguage): string {
  return value
    .toLocaleString(documentTexts(language).locale, { minimumFractionDigits: min, maximumFractionDigits: max })
    .replace("−", "-");
}

// Antal: a whole number without decimals, else 2–4 (the columns are
// numeric(14,4)). Also the purchase reminder's rows (reminder-rows.ts).
export function formatQuantity(raw: string | number, language: DocumentLanguage = "sv"): string {
  const n = Number(raw);
  return Number.isInteger(n) ? formatDecimals(n, 0, 0, language) : formatDecimals(n, 2, 4, language);
}
