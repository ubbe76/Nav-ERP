// Betalningsläge (2026-12-08): where a supplier invoice stands on its way to
// Betald — derived from the status and its live payment-file row by ONE rule
// (supplierInvoiceLiveBatch), read by the list (column, tabs' filter, sort)
// and the card. Never stored.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, supplierInvoices } from "@navet/db";
import { listSupplierInvoicesQuerySchema } from "@navet/shared";
import { createSupplierInvoiceRepository } from "../src/modules/purchase/repository/supplier-invoice.repository.js";
import {
  buildPaymentBatchService,
  configureSwedbank,
  makeApprovedSupplierInvoice,
  resetBanking,
  resetBankSettings,
  setupBanking,
  snapshotCompany,
  swedbankSupplier,
} from "./helpers/banking.js";

const batches = buildPaymentBatchService();
const repo = createSupplierInvoiceRepository(db);
let restoreCompany: () => Promise<void>;
let userId: string;

beforeAll(async () => {
  restoreCompany = await snapshotCompany();
});
beforeEach(async () => {
  await resetBanking();
  await resetBankSettings();
  userId = (await setupBanking()).user.id;
  await configureSwedbank();
});
afterAll(async () => {
  await resetBankSettings();
  await restoreCompany();
  await resetBanking();
});

const list = (query: Record<string, unknown> = {}) => repo.list(listSupplierInvoicesQuerySchema.parse(query));

// One invoice in every stage: Utkast, Att betala, I betalfil (a draft file),
// Skickad till banken (an exported file), Betald (confirmed from the file)
// and Avbruten.
async function everyStage() {
  const supplier = await swedbankSupplier();
  const make = (registrationNumber: string, gross: number) =>
    makeApprovedSupplierInvoice(supplier.id, { registrationNumber, gross, dueDate: "2024-10-09" });
  const draft = await make("LF-1", 100);
  const toPay = await make("LF-2", 200);
  const inBatch = await make("LF-3", 300);
  const atBank = await make("LF-4", 400);
  const paid = await make("LF-5", 500);
  const cancelled = await make("LF-6", 600);
  await db.update(supplierInvoices).set({ status: "draft", grossAmountSek: null }).where(eq(supplierInvoices.id, draft.id));
  await db.update(supplierInvoices).set({ status: "cancelled" }).where(eq(supplierInvoices.id, cancelled.id));

  const pending = await batches.create({ invoiceIds: [inBatch.id] }, userId);
  const sent = await batches.create({ invoiceIds: [atBank.id, paid.id] }, userId);
  await batches.export(sent.id, userId);
  const paidItem = sent.items.find((i) => i.supplierInvoiceId === paid.id)!;
  const confirmed = await batches.confirm(sent.id, { paymentDate: "2024-10-09", itemIds: [paidItem.id] }, userId);
  expect(confirmed.results).toEqual([expect.objectContaining({ ok: true })]);
  return { draft, toPay, inBatch, atBank, paid, cancelled, pending, sent };
}

describe("Betalningsläge", () => {
  it("derives the stage, the open amount and the live payment file for each invoice", async () => {
    const s = await everyStage();
    const { rows, total } = await list({ limit: 50 });
    expect(total).toBe(6);
    const byNumber = new Map(rows.map((r) => [r.registrationNumber, r]));
    expect(byNumber.get("LF-1")).toMatchObject({ paymentStage: "draft", openAmount: null, paymentBatch: null });
    expect(byNumber.get("LF-2")).toMatchObject({ paymentStage: "to_pay", openAmount: 200, paymentBatch: null, supplierPaymentMethod: "bankgiro" });
    expect(byNumber.get("LF-3")).toMatchObject({ paymentStage: "in_batch", openAmount: 300, paymentBatch: { id: s.pending.id, batchNumber: s.pending.batchNumber } });
    expect(byNumber.get("LF-4")).toMatchObject({ paymentStage: "at_bank", openAmount: 400, paymentBatch: { id: s.sent.id, batchNumber: s.sent.batchNumber } });
    expect(byNumber.get("LF-5")).toMatchObject({ status: "paid", paymentStage: "paid", openAmount: 0, paymentBatch: null });
    expect(byNumber.get("LF-6")).toMatchObject({ paymentStage: "cancelled", openAmount: null, paymentBatch: null });
  });

  it("filters on the stages (the tabs), counts with the same filter and sorts Status in the flow's order", async () => {
    await everyStage();
    const pay = await list({ stage: "to_pay,in_batch" });
    expect(pay.total).toBe(2);
    expect(pay.rows.map((r) => r.registrationNumber).sort()).toEqual(["LF-2", "LF-3"]);
    const bank = await list({ stage: "at_bank" });
    expect(bank.total).toBe(1);
    expect(bank.rows[0]!.registrationNumber).toBe("LF-4");
    // Together with the other filters.
    expect((await list({ stage: "draft,paid", search: "LF-5" })).rows.map((r) => r.registrationNumber)).toEqual(["LF-5"]);

    const sorted = await list({ sort: "status" });
    expect(sorted.rows.map((r) => r.paymentStage)).toEqual(["draft", "to_pay", "in_batch", "at_bank", "paid", "cancelled"]);
    const byOpen = await list({ sort: "-openAmount", stage: "to_pay,in_batch,at_bank" });
    expect(byOpen.rows.map((r) => r.registrationNumber)).toEqual(["LF-4", "LF-3", "LF-2"]);
    expect(listSupplierInvoicesQuerySchema.safeParse({ stage: "approved" }).success).toBe(false);
  });

  it("the card reads the same stage and its live payment file", async () => {
    const s = await everyStage();
    expect(await repo.findById(s.atBank.id)).toMatchObject({
      paymentStage: "at_bank",
      livePaymentBatchId: s.sent.id,
      livePaymentBatchNumber: s.sent.batchNumber,
      livePaymentBatchStatus: "exported",
    });
    expect(await repo.findById(s.inBatch.id)).toMatchObject({ paymentStage: "in_batch", livePaymentBatchStatus: "draft" });
    expect(await repo.findById(s.paid.id)).toMatchObject({ paymentStage: "paid", livePaymentBatchId: null });
  });

  it("a payment the bank rejected or a cancelled payment file leaves the invoice to pay again", async () => {
    const s = await everyStage();
    const atBankItem = s.sent.items.find((i) => i.supplierInvoiceId === s.atBank.id)!;
    await batches.rejectItem(s.sent.id, atBankItem.id, { reason: "Fel konto" }, userId);
    await batches.cancel(s.pending.id, userId);
    const { rows } = await list({ stage: "to_pay" });
    expect(rows.map((r) => r.registrationNumber).sort()).toEqual(["LF-2", "LF-3", "LF-4"]);
    expect(rows.every((r) => r.paymentBatch === null)).toBe(true);
    // Still approved: the stage is derived, never written.
    const stored = await db.select({ status: supplierInvoices.status }).from(supplierInvoices).where(inArray(supplierInvoices.id, [s.atBank.id, s.inBatch.id]));
    expect(stored.map((r) => r.status)).toEqual(["approved", "approved"]);
  });
});
