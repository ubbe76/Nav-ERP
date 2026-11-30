import { desc, eq } from "drizzle-orm";
import { supplierOrderConfirmations, type Db, type Tx } from "@navet/db";

// Ordererkännanden on the purchase order card (the Dokument tab): the order's
// confirmations — applied, and uploaded from the card but not yet applied —
// newest first. GET /purchase-orders/:id carries them as orderConfirmations.
export async function orderConfirmationsOfOrder(dbc: Db | Tx, purchaseOrderId: string) {
  const rows = await dbc
    .select({
      id: supplierOrderConfirmations.id,
      confirmationNumber: supplierOrderConfirmations.confirmationNumber,
      filename: supplierOrderConfirmations.filename,
      contentType: supplierOrderConfirmations.contentType,
      status: supplierOrderConfirmations.status,
      source: supplierOrderConfirmations.source,
      appliedAt: supplierOrderConfirmations.appliedAt,
      createdAt: supplierOrderConfirmations.createdAt,
    })
    .from(supplierOrderConfirmations)
    .where(eq(supplierOrderConfirmations.purchaseOrderId, purchaseOrderId))
    .orderBy(desc(supplierOrderConfirmations.createdAt), desc(supplierOrderConfirmations.id));
  return rows.map((r) => ({ ...r, appliedAt: r.appliedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }));
}
