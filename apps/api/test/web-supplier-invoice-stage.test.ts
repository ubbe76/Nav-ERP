// Betalningsläge in the web (2026-12-08): the list's tabs, the payable
// selection's blockers and the card's steps — apps/web/lib/supplierInvoiceStage.ts.
import { describe, expect, it } from "vitest";
import { listSupplierInvoicesQuerySchema, supplierInvoiceStageSchema } from "@navet/shared";
import {
  activeSupplierInvoiceTab,
  payableSelectBlocker,
  paymentFileBlocker,
  paymentRegistrationBlocker,
  SUPPLIER_INVOICE_STAGE_LABELS,
  SUPPLIER_INVOICE_TABS,
  supplierInvoiceNextStep,
  supplierInvoiceStagePill,
  supplierInvoiceSteps,
  tabStageParam,
  type PayableInvoice,
} from "../../web/lib/supplierInvoiceStage";

const invoice = (over: Partial<PayableInvoice> = {}): PayableInvoice => ({
  id: "a",
  registrationNumber: "LF-1",
  supplierId: "s1",
  supplierName: "Plåtlagret AB",
  currency: "SEK",
  openAmount: 100,
  paymentBatch: null,
  supplierPaymentMethod: "bankgiro",
  ...over,
});

describe("the tabs", () => {
  it("cover the API's stages and send what the list takes", () => {
    expect(Object.keys(SUPPLIER_INVOICE_STAGE_LABELS).sort()).toEqual([...supplierInvoiceStageSchema.options].sort());
    for (const tab of SUPPLIER_INVOICE_TABS) {
      expect(listSupplierInvoicesQuerySchema.safeParse({ stage: tabStageParam(tab) }).success).toBe(true);
    }
    // Alla names every stage, so the table stays a table (an address
    // without filters draws the narrow list).
    expect(tabStageParam(SUPPLIER_INVOICE_TABS[0]!).split(",").sort()).toEqual([...supplierInvoiceStageSchema.options].sort());
    expect(SUPPLIER_INVOICE_TABS.map((t) => t.label)).toEqual(["Alla", "Att godkänna", "Att betala", "Väntar på banken", "Betalda"]);
    // An invoice in a file not yet sent is still to pay.
    expect(SUPPLIER_INVOICE_TABS.find((t) => t.key === "pay")!.stages).toEqual(["to_pay", "in_batch"]);
  });

  it("the address picks its tab whatever the order; other choices are no tab's", () => {
    expect(activeSupplierInvoiceTab(null)!.key).toBe("all");
    expect(activeSupplierInvoiceTab("")!.key).toBe("all");
    expect(activeSupplierInvoiceTab("cancelled,paid,at_bank,in_batch,to_pay,draft")!.key).toBe("all");
    expect(activeSupplierInvoiceTab("in_batch,to_pay")!.key).toBe("pay");
    expect(activeSupplierInvoiceTab("at_bank")!.key).toBe("bank");
    expect(activeSupplierInvoiceTab("to_pay")).toBeNull();
    expect(activeSupplierInvoiceTab("cancelled")).toBeNull();
  });

  it("names the payment file on the row", () => {
    expect(supplierInvoiceStagePill("in_batch", "BO-7").label).toBe("I betalfil BO-7");
    expect(supplierInvoiceStagePill("at_bank", "BO-7").label).toBe("Skickad till banken · BO-7");
    expect(supplierInvoiceStagePill("to_pay", null)).toEqual({ status: "running", label: "Att betala" });
    expect(supplierInvoiceStagePill("paid").status).toBe("done");
  });
});

describe("Betala: what can go together", () => {
  it("an invoice in a live payment file cannot be ticked", () => {
    expect(payableSelectBlocker(invoice())).toBeNull();
    expect(payableSelectBlocker(invoice({ paymentBatch: { batchNumber: "BO-7" } }))).toBe("Ingår i betalfil BO-7");
  });

  it("a payment file takes no credit note, no supplier without payment details and needs System → Bank", () => {
    expect(paymentFileBlocker([], true)).toBeNull();
    expect(paymentFileBlocker([invoice()], false)).toBeNull();
    expect(paymentFileBlocker([invoice()], true)).toContain("System → Bank");
    expect(paymentFileBlocker([invoice(), invoice({ id: "b", registrationNumber: "LF-2", openAmount: -50 })], false)).toContain("LF-2 är en kreditfaktura");
    expect(paymentFileBlocker([invoice({ supplierPaymentMethod: null })], false)).toContain("Plåtlagret AB saknar betalningsuppgifter");
    // Several suppliers and currencies are fine in one file.
    expect(paymentFileBlocker([invoice(), invoice({ id: "b", supplierId: "s2", currency: "EUR" })], false)).toBeNull();
  });

  it("one registered payment is one supplier's, in one currency — a credit note can be set off in it", () => {
    expect(paymentRegistrationBlocker([invoice(), invoice({ id: "b", openAmount: -50 })])).toBeNull();
    expect(paymentRegistrationBlocker([invoice(), invoice({ id: "b", supplierId: "s2" })])).toContain("en leverantör i taget");
    expect(paymentRegistrationBlocker([invoice(), invoice({ id: "b", currency: "EUR" })])).toContain("blanda valutor");
  });
});

describe("the card", () => {
  it("steps through Utkast, Godkänd, the payment and Betald; Avbruten stands outside", () => {
    const labels = (stage: Parameters<typeof supplierInvoiceSteps>[0], batch: string | null = null) => {
      const s = supplierInvoiceSteps(stage, batch);
      return { labels: s.steps.map((x) => x.label), current: s.current };
    };
    expect(labels("draft")).toEqual({ labels: ["Utkast", "Godkänd", "Betalning", "Betald"], current: "draft" });
    expect(labels("to_pay").current).toBe("approved");
    expect(labels("in_batch", "BO-7")).toEqual({ labels: ["Utkast", "Godkänd", "I betalfil BO-7", "Betald"], current: "paying" });
    expect(labels("at_bank", "BO-7")).toEqual({ labels: ["Utkast", "Godkänd", "Skickad till banken", "Betald"], current: "paying" });
    expect(labels("paid").current).toBe("paid");
    expect(supplierInvoiceSteps("cancelled", null)).toEqual({ steps: [], current: null, outside: { status: "stopped", label: "Avbruten" } });
  });

  it("says what to do next until the invoice is paid", () => {
    expect(supplierInvoiceNextStep("draft", null)).toContain("tryck Godkänn");
    expect(supplierInvoiceNextStep("to_pay", null)).toContain("Registrera betalning…");
    expect(supplierInvoiceNextStep("in_batch", "BO-7")).toContain("exportera betalfilen");
    expect(supplierInvoiceNextStep("at_bank", "BO-7")).toContain("debiteringsavi");
    expect(supplierInvoiceNextStep("paid", null)).toBeNull();
    expect(supplierInvoiceNextStep("cancelled", null)).toBeNull();
  });
});
