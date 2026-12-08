// Betalningsläge (2026-12-08, the user: registering, paying and reporting a
// supplier invoice as paid "känns inte intuitivt"): the words for where an
// invoice stands on its way to Betald, the list's tabs, and which invoices
// can go together into one payment file or one registered payment — shared
// by Leverantörsfakturor (Att betala) and Öppna poster. The stage itself is
// derived by the API (supplierInvoiceLiveBatch); the server is authoritative
// for every refusal below. Import-free (types only), so the API suite can
// test it.
import type { MultiFilter } from "./listFilter";
import type { SupplierInvoiceStage } from "./types";

type Tone = "running" | "delayed" | "stopped" | "done" | "draft";

export const SUPPLIER_INVOICE_STAGE_LABELS: Record<SupplierInvoiceStage, string> = {
  draft: "Utkast",
  to_pay: "Att betala",
  in_batch: "I betalfil",
  at_bank: "Skickad till banken",
  paid: "Betald",
  cancelled: "Avbruten",
};

const STAGE_TONE: Record<SupplierInvoiceStage, Tone> = {
  draft: "draft",
  to_pay: "running",
  in_batch: "running",
  at_bank: "delayed",
  paid: "done",
  cancelled: "stopped",
};

// The row's pill: "I betalfil BO-7", "Skickad till banken · BO-7".
export function supplierInvoiceStagePill(stage: SupplierInvoiceStage, batchNumber?: string | null): { status: Tone; label: string } {
  const label = SUPPLIER_INVOICE_STAGE_LABELS[stage];
  if (batchNumber && stage === "in_batch") return { status: STAGE_TONE[stage], label: `${label} ${batchNumber}` };
  if (batchNumber && stage === "at_bank") return { status: STAGE_TONE[stage], label: `${label} · ${batchNumber}` };
  return { status: STAGE_TONE[stage], label };
}

// The narrow list's chips (Lista och kort) — the same param as the tabs.
export const SUPPLIER_INVOICE_STAGE_FILTER: MultiFilter = {
  param: "stage",
  options: (Object.keys(SUPPLIER_INVOICE_STAGE_LABELS) as SupplierInvoiceStage[]).map((value) => ({
    value,
    label: SUPPLIER_INVOICE_STAGE_LABELS[value],
  })),
};

// The table's tabs in the flow's order. Att betala holds the invoices in a
// payment file that has not gone to the bank yet — they are still to pay.
// Alla names every stage: a list page without any filter in its address
// draws the narrow list (listPageView), so an empty Alla would leave the
// table.
export interface SupplierInvoiceTab {
  key: string;
  label: string;
  stages: SupplierInvoiceStage[];
}

const ALL_STAGES = Object.keys(SUPPLIER_INVOICE_STAGE_LABELS) as SupplierInvoiceStage[];

export const SUPPLIER_INVOICE_TABS: SupplierInvoiceTab[] = [
  { key: "all", label: "Alla", stages: ALL_STAGES },
  { key: "approve", label: "Att godkänna", stages: ["draft"] },
  { key: "pay", label: "Att betala", stages: ["to_pay", "in_batch"] },
  { key: "bank", label: "Väntar på banken", stages: ["at_bank"] },
  { key: "paid", label: "Betalda", stages: ["paid"] },
];

// The address's stage param for a tab.
export function tabStageParam(tab: SupplierInvoiceTab): string {
  return tab.stages.join(",");
}

// The tab the address shows (no stage at all = Alla); null when the stages
// chosen (in the narrow list's chips, or an old link) are no tab's.
export function activeSupplierInvoiceTab(raw: string | null | undefined): SupplierInvoiceTab | null {
  const chosen = new Set((raw ?? "").split(",").map((p) => p.trim()).filter((p) => p !== ""));
  if (chosen.size === 0) return SUPPLIER_INVOICE_TABS[0]!;
  return (
    SUPPLIER_INVOICE_TABS.find((tab) => tab.stages.length === chosen.size && tab.stages.every((s) => chosen.has(s))) ?? null
  );
}

// --- Betala: what can go together -------------------------------------------

export interface PayableInvoice {
  id: string;
  registrationNumber: string;
  supplierId: string;
  supplierName: string;
  currency: string;
  openAmount: number;
  paymentBatch: { batchNumber: string } | null;
  supplierPaymentMethod: string | null;
}

// Why the row cannot be ticked at all (null = it can): an invoice in a live
// payment file is reserved until the file is done.
export function payableSelectBlocker(row: PayableInvoice): string | null {
  if (row.paymentBatch) return `Ingår i betalfil ${row.paymentBatch.batchNumber}`;
  return null;
}

// Why the ticked invoices cannot go into a payment file (null = they can).
export function paymentFileBlocker(rows: readonly PayableInvoice[], bankMissing: boolean): string | null {
  if (rows.length === 0) return null;
  if (bankMissing) return "Bankuppgifterna saknas — fyll i System → Bank först.";
  const credit = rows.find((r) => r.openAmount < 0);
  if (credit) return `${credit.registrationNumber} är en kreditfaktura — den kvittas med Registrera betalning, inte i en betalfil.`;
  const noMethod = rows.find((r) => !r.supplierPaymentMethod);
  if (noMethod) return `${noMethod.supplierName} saknar betalningsuppgifter — fyll i Betalningssätt på leverantörskortet.`;
  return null;
}

// Why the ticked invoices cannot be registered as ONE payment (null = they
// can): a payment is one supplier's, in one currency.
export function paymentRegistrationBlocker(rows: readonly PayableInvoice[]): string | null {
  if (rows.length === 0) return null;
  if (new Set(rows.map((r) => r.supplierId)).size > 1) return "En betalning gäller en leverantör — välj fakturor från en leverantör i taget.";
  if (new Set(rows.map((r) => r.currency)).size > 1) return "En betalning kan inte blanda valutor — välj fakturor i en valuta.";
  return null;
}

// --- The card: the steps and what to do next ---------------------------------

// Utkast → Godkänd → Betalning → Betald. The third step names the payment
// file while the invoice is in one ("I betalfil BO-7", "Skickad till
// banken"); an invoice paid without a file passes it as Betalning. Avbruten
// stands outside the flow (StatusStepper's outside).
export function supplierInvoiceSteps(
  stage: SupplierInvoiceStage,
  batchNumber: string | null
): { steps: { key: string; label: string }[]; current: string | null; outside: { status: Tone; label: string } | null } {
  if (stage === "cancelled") return { steps: [], current: null, outside: { status: "stopped", label: "Avbruten" } };
  const paying =
    stage === "in_batch" && batchNumber ? `I betalfil ${batchNumber}` : stage === "at_bank" ? "Skickad till banken" : "Betalning";
  const current = stage === "draft" ? "draft" : stage === "to_pay" ? "approved" : stage === "paid" ? "paid" : "paying";
  return {
    steps: [
      { key: "draft", label: "Utkast" },
      { key: "approved", label: "Godkänd" },
      { key: "paying", label: paying },
      { key: "paid", label: "Betald" },
    ],
    current,
    outside: null,
  };
}

// The card's next step in words (null = nothing left to do).
export function supplierInvoiceNextStep(stage: SupplierInvoiceStage, batchNumber: string | null): string | null {
  switch (stage) {
    case "draft":
      return "Nästa steg: kontrollera fakturan mot underlaget och tryck Godkänn. Då bokförs fakturan och hamnar under Att betala.";
    case "to_pay":
      return "Nästa steg: betala fakturan. Lägg den i en betalfil under Leverantörsfakturor → Att betala, eller tryck Registrera betalning… om den redan är betald i internetbanken.";
    case "in_batch":
      return `Fakturan ligger i betalfil ${batchNumber ?? ""}, som inte är exporterad än. Nästa steg: exportera betalfilen och ladda upp den i internetbanken.`;
    case "at_bank":
      return `Betalfil ${batchNumber ?? ""} är skickad till banken. Fakturan blir Betald när bankens debiteringsavi läses in under Bankfiler, eller med Bekräfta utförd på betalfilen.`;
    default:
      return null;
  }
}
