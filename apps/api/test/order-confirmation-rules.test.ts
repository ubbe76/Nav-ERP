import { describe, expect, it } from "vitest";
import { allLines, extractPdfText } from "../src/modules/purchase/service/invoice-scan/pdf-text.js";
import type { CompanyIdentity, SupplierIdentity } from "../src/modules/purchase/service/invoice-scan/rules-interpreter.js";
import { interpretOrderConfirmationRules, parseDeliveryWeek } from "../src/modules/purchase/service/order-confirmation/rules.js";
import { confirmFill } from "../src/modules/purchase/service/confirm-fill.js";
import { FAKE_BUYER, FAKE_SUPPLIER } from "./helpers/invoice-pdf.js";
import { orderConfirmationPdf, type OrderConfirmationPdfOptions } from "./helpers/order-confirmation-pdf.js";

// Ordererkännanden — the pure rules: weeks, the labels, the supplier match
// and the plausibility checks. All data made up.

const TODAY = "2026-11-30";
const COMPANY: CompanyIdentity = {
  name: FAKE_BUYER.name,
  orgNumber: FAKE_BUYER.orgNumber,
  vatNumber: FAKE_BUYER.vatNumber,
  bankgiro: FAKE_BUYER.bankgiro,
  plusgiro: null,
  iban: null,
  postalCode: FAKE_BUYER.postalCode,
};
const SUPPLIER: SupplierIdentity = {
  id: "00000000-0000-4000-8000-000000000001",
  name: FAKE_SUPPLIER.name,
  orgNumber: FAKE_SUPPLIER.orgNumber,
  vatNumber: null,
  bankgiro: null,
  plusgiro: null,
  iban: null,
  currency: "SEK",
  country: "SE",
} as SupplierIdentity;

async function interpret(opts: OrderConfirmationPdfOptions) {
  const text = await extractPdfText(await orderConfirmationPdf(opts));
  return interpretOrderConfirmationRules({ lines: allLines(text), company: COMPANY, suppliers: [SUPPLIER], today: TODAY });
}

describe("delivery weeks", () => {
  it("is the Friday of the ISO week, this year or the coming one", () => {
    expect(parseDeliveryWeek("v. 49", TODAY)).toEqual({ date: "2026-12-04", week: 49, year: 2026 });
    expect(parseDeliveryWeek("Vecka 50", TODAY)).toEqual({ date: "2026-12-11", week: 50, year: 2026 });
    expect(parseDeliveryWeek("week 1", TODAY)).toEqual({ date: "2027-01-08", week: 1, year: 2027 });
    expect(parseDeliveryWeek("v2", TODAY)?.date).toBe("2027-01-15");
    // A week a little back stays this year (a late confirmation).
    expect(parseDeliveryWeek("v. 45", TODAY)?.date).toBe("2026-11-06");
    expect(parseDeliveryWeek("v52 2027", TODAY)?.date).toBe("2027-12-31");
    expect(parseDeliveryWeek("2026-W53", TODAY)?.date).toBe("2027-01-01");
  });

  it("refuses a week the year does not have, and text without one", () => {
    expect(parseDeliveryWeek("v. 53 2027", TODAY)).toBeNull();
    expect(parseDeliveryWeek("v. 0", TODAY)).toBeNull();
    expect(parseDeliveryWeek("snarast", TODAY)).toBeNull();
  });
});

describe("interpretOrderConfirmationRules", () => {
  it("reads the supplier, our order, the supplier's number and the dates", async () => {
    const result = await interpret({ ourOrder: "IO-1005", supplierOrder: "SO-77812", date: "2026-11-28", delivery: "2026-12-10" });
    expect(result.supplier).toMatchObject({ matchedSupplierId: SUPPLIER.id, matchedBy: "org_number", confidence: "high" });
    expect(result.purchaseOrderReference).toEqual({ value: "IO-1005", confidence: "high", source: "rules" });
    expect(result.supplierOrderNumber).toEqual({ value: "SO-77812", confidence: "high", source: "rules" });
    expect(result.confirmationDate).toEqual({ value: "2026-11-28", confidence: "high", source: "rules" });
    expect(result.deliveryDate).toEqual({ value: "2026-12-10", confidence: "high", source: "rules" });
    expect(result.rows).toEqual([]);
    expect(result.checks).toEqual([]);
  });

  it("takes a delivery week as its Friday, low, and says so", async () => {
    const result = await interpret({ delivery: "v. 49", labels: { delivery: "Leveransvecka:" } });
    expect(result.deliveryDate).toEqual({ value: "2026-12-04", confidence: "low", source: "rules" });
    expect(result.checks).toContain("Leveransvecka 49 2026 tolkades som fredagen 2026-12-04");
  });

  it("never takes our number in an Ert ordernr field as the supplier's", async () => {
    const result = await interpret({ supplierOrder: null, ourOrder: "IO-1006", labels: { ourOrder: "Ert ordernr:" } });
    expect(result.purchaseOrderReference.value).toBe("IO-1006");
    expect(result.supplierOrderNumber.value).toBeNull();
  });

  it("asks for a delivery date when there is none, and for a supplier it cannot find", async () => {
    const result = await interpret({ seller: { name: "Okänd Exempel AB", orgNumber: "559922-7898" } });
    expect(result.supplier.matchedSupplierId).toBeNull();
    expect(result.deliveryDate.value).toBeNull();
    expect(result.checks).toContain("Inget leveransdatum hittades — fyll i Bekräftat leveransdatum");
    expect(result.checks.some((c) => c.startsWith("Ingen leverantör i registret har ordererkännandets"))).toBe(true);
  });

  it("marks a delivery date far from today as low", async () => {
    const result = await interpret({ delivery: "2029-06-01" });
    expect(result.deliveryDate).toMatchObject({ value: "2029-06-01", confidence: "low" });
    expect(result.checks).toContain("Leveransdatumet 2029-06-01 ligger långt från i dag — kontrollera det");
  });
});

describe("confirmFill (Bekräfta fyller i datumen)", () => {
  const row = (id: string, expected: string | null, confirmed: string | null = null, received = 0) => ({
    id,
    expectedDeliveryDate: expected,
    confirmedDeliveryDate: confirmed,
    quantityOrdered: 10,
    quantityReceived: received,
  });

  it("gives the order its Önskat and a row with its own Önskat its own", () => {
    expect(confirmFill({ expectedDeliveryDate: "2026-12-10", confirmedDeliveryDate: null }, [row("a", null), row("b", "2026-12-20"), row("c", "2026-12-10")])).toEqual({
      orderDate: "2026-12-10",
      rowIds: ["b"],
    });
  });

  it("fills nothing when the order already has a confirmed date, and leaves received and confirmed rows", () => {
    expect(confirmFill({ expectedDeliveryDate: "2026-12-10", confirmedDeliveryDate: "2026-12-12" }, [row("a", "2026-12-20")])).toEqual({ orderDate: null, rowIds: [] });
    expect(confirmFill({ expectedDeliveryDate: null, confirmedDeliveryDate: null }, [row("a", "2026-12-20", "2026-12-21"), row("b", "2026-12-20", null, 10)])).toEqual({
      orderDate: null,
      rowIds: [],
    });
  });
});
