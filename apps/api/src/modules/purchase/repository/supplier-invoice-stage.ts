import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { paymentBatchItems, paymentBatches, supplierInvoices } from "@navet/db";
import type { SupplierInvoiceStage } from "@navet/shared";

// Betalningsläge (2026-12-08): THE rule for where a supplier invoice stands on
// its way to Betald — read by the list (its column and the tabs' filter) and
// the card (its steps), never stored:
//
//   draft / paid / cancelled  = the status
//   approved + a live payment-file row that is exported = at_bank (Skickad
//     till banken — the file went to the bank, the payment is not confirmed)
//   approved + a live row that is pending = in_batch (in a betalfil not yet
//     exported)
//   approved otherwise = to_pay
//
// A live row is pending/exported: at most one per invoice (the partial unique
// index payment_batch_items_invoice_live), so the LEFT JOIN below never
// multiplies a row. A confirmed/returned/rejected row is history — a
// confirmed one has made the invoice Betald through the U-registration, a
// returned or rejected one leaves it to_pay.
export function supplierInvoiceLiveBatch() {
  const item = alias(paymentBatchItems, "stage_batch_item");
  const batch = alias(paymentBatches, "stage_batch");
  const itemJoin = and(eq(item.supplierInvoiceId, supplierInvoices.id), inArray(item.status, ["pending", "exported"]))!;
  const stage = sql<SupplierInvoiceStage>`(CASE
    WHEN ${supplierInvoices.status} = 'approved' AND ${item.status} = 'exported' THEN 'at_bank'
    WHEN ${supplierInvoices.status} = 'approved' AND ${item.status} = 'pending' THEN 'in_batch'
    WHEN ${supplierInvoices.status} = 'approved' THEN 'to_pay'
    ELSE ${supplierInvoices.status}::text
  END)`;
  // The flow's order, for sorting the list's Status column.
  const stageOrder: SQL = sql`(CASE ${stage}
    WHEN 'draft' THEN 0 WHEN 'to_pay' THEN 1 WHEN 'in_batch' THEN 2 WHEN 'at_bank' THEN 3 WHEN 'paid' THEN 4 ELSE 5
  END)`;
  return { item, batch, itemJoin, stage, stageOrder };
}
