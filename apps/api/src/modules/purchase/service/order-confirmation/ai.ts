import { emptyOrderConfirmationResult, emptyScanField, type OrderConfirmationResult, type ScanField } from "@navet/shared";
import { aiSupplierFields } from "../invoice-scan/ai-postprocess.js";
import { daysBetween } from "../invoice-scan/invoice-values.js";
import type { PdfTextLine } from "../invoice-scan/pdf-text.js";
import type { CompanyIdentity, SupplierIdentity } from "../invoice-scan/rules-interpreter.js";
import type { AiOrderConfirmationFields } from "./ai-fields.js";

// Ordererkännanden — the AI's answer through the same local checks as the
// rules (step 3 of the spec): the supplier matched on the identifiers it read
// (the company's own dropped, check digits verified — the invoice's own
// block, aiSupplierFields), the dates validated and checked for plausibility
// (the same windows as the rules), our number never taken as the supplier's.
// The AI's confidence is only ever lowered, never raised. The service then
// matches the purchase order and its rows (postProcess). Pure.

type Conf = "high" | "low";

function ai<T>(value: T | null, confidence: Conf): ScanField<T> {
  return value === null ? emptyScanField("ai") : { value, confidence, source: "ai" };
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function interpretOrderConfirmationAi(input: {
  fields: AiOrderConfirmationFields;
  company: CompanyIdentity;
  suppliers: SupplierIdentity[];
  today: string;
  lines: PdfTextLine[];
}): OrderConfirmationResult {
  const { fields, company, suppliers, today, lines } = input;
  const result = emptyOrderConfirmationResult();
  const checks: string[] = [];
  result.supplier = aiSupplierFields({
    supplier: fields.supplier,
    company,
    suppliers,
    lines,
    checks,
    doc: { definite: "ordererkännandet", genitive: "ordererkännandets" },
  });

  const reference = fields.purchaseOrderReference.value?.slice(0, 50) ?? null;
  result.purchaseOrderReference = ai(reference, fields.purchaseOrderReference.confidence);
  const supplierNumber = fields.supplierOrderNumber.value?.slice(0, 50) ?? null;
  // Our own number in the supplier's field is no supplier number.
  if (supplierNumber !== null && supplierNumber !== reference) {
    result.supplierOrderNumber = ai(supplierNumber, fields.supplierOrderNumber.confidence);
  }

  const date = (read: { value: string | null; confidence: Conf }, label: string): ScanField<string> => {
    if (read.value === null) return emptyScanField("ai");
    if (!isIsoDate(read.value)) {
      checks.push(`${label} ${read.value} är inget giltigt datum — fyll i det för hand`);
      return emptyScanField("ai");
    }
    return ai(read.value, read.confidence);
  };
  result.confirmationDate = date(fields.confirmationDate, "Datumet");
  if (result.confirmationDate.value !== null && Math.abs(daysBetween(result.confirmationDate.value, today)) > 400) {
    result.confirmationDate.confidence = "low";
    checks.push(`Datumet ${result.confirmationDate.value} ligger mer än 400 dagar från i dag`);
  }
  result.deliveryDate = date(fields.deliveryDate, "Leveransdatumet");
  const plausibleDelivery = (value: string) => {
    const offset = daysBetween(today, value);
    return offset >= -31 && offset <= 730;
  };
  if (result.deliveryDate.value !== null && !plausibleDelivery(result.deliveryDate.value)) {
    result.deliveryDate.confidence = "low";
    checks.push(`Leveransdatumet ${result.deliveryDate.value} ligger långt från i dag — kontrollera det`);
  }

  result.rows = fields.rows.map((row) => {
    const own = row.deliveryDate !== null && isIsoDate(row.deliveryDate) ? row.deliveryDate : null;
    // Our article number (Ert art.nr) goes into the text the row matching
    // searches for it, and shows on the review page.
    const ours = row.ourArticleNumber && !row.description.includes(row.ourArticleNumber) ? ` · Ert art.nr ${row.ourArticleNumber}` : "";
    return {
      description: `${row.description}${ours}`.slice(0, 500),
      supplierArticleNumber: row.supplierArticleNumber?.slice(0, 100) ?? null,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      deliveryDate: own,
      articleId: null,
      purchaseOrderRowId: null,
      confidence: own !== null && !plausibleDelivery(own) ? "low" : row.confidence,
    };
  });
  if (result.deliveryDate.value === null && !result.rows.some((r) => r.deliveryDate !== null)) {
    checks.push("Inget leveransdatum hittades — fyll i Bekräftat leveransdatum");
  }
  result.checks = checks;
  return result;
}
