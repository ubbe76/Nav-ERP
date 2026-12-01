// Skapa det som saknas (KO → TO → inköp, etapp 1, the user's choice
// 2026-12-01): the order's new rows go on the supplier's OLDEST open draft
// instead of a new purchase order each time — fewer small orders. Purchase
// and lego stay apart, as in Skapa ordrar: a purchase draft has no lego row
// (an empty draft counts), a lego draft has rows and only lego rows. ONE
// rule, read by the preview (unlocked) and again by writeSupplyOrdersInTx
// under the order lock.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { purchaseOrders, type Db, type Tx } from "@navet/db";

export interface SupplyDraftTarget {
  purchaseOrderId: string;
  orderNumber: string;
  currency: string;
  exchangeRate: number;
  expectedDeliveryDate: string | null;
}

// Whether the order carries a lego row / a row that is not lego.
const hasLegoSql = sql<boolean>`EXISTS (SELECT 1 FROM purchase_order_rows r WHERE r.purchase_order_id = ${purchaseOrders.id} AND r.mo_operation_id IS NOT NULL)`;
const hasPlainSql = sql<boolean>`EXISTS (SELECT 1 FROM purchase_order_rows r WHERE r.purchase_order_id = ${purchaseOrders.id} AND r.mo_operation_id IS NULL)`;

export async function draftTargetsForSuppliers(
  dbc: Db | Tx,
  supplierIds: string[]
): Promise<Map<string, { purchase: SupplyDraftTarget | null; subcontract: SupplyDraftTarget | null }>> {
  const result = new Map<string, { purchase: SupplyDraftTarget | null; subcontract: SupplyDraftTarget | null }>();
  const ids = [...new Set(supplierIds)];
  if (ids.length === 0) return result;
  const rows = await dbc
    .select({
      purchaseOrderId: purchaseOrders.id,
      orderNumber: purchaseOrders.orderNumber,
      supplierId: purchaseOrders.supplierId,
      currency: purchaseOrders.currency,
      exchangeRate: purchaseOrders.exchangeRate,
      expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
      hasLego: hasLegoSql,
      hasPlain: hasPlainSql,
    })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.status, "draft"), inArray(purchaseOrders.supplierId, ids)))
    // Oldest first; the number breaks a tie of the same instant.
    .orderBy(asc(purchaseOrders.createdAt), asc(purchaseOrders.orderNumber));
  for (const row of rows) {
    const entry = result.get(row.supplierId) ?? { purchase: null, subcontract: null };
    const target: SupplyDraftTarget = {
      purchaseOrderId: row.purchaseOrderId,
      orderNumber: row.orderNumber,
      currency: row.currency,
      exchangeRate: Number(row.exchangeRate),
      expectedDeliveryDate: row.expectedDeliveryDate,
    };
    if (!row.hasLego && entry.purchase === null) entry.purchase = target;
    if (row.hasLego && !row.hasPlain && entry.subcontract === null) entry.subcontract = target;
    result.set(row.supplierId, entry);
  }
  return result;
}

// The draft locked FOR UPDATE (the order lock every row write takes) and
// read again with its kind, so the write can verify it is still a draft of
// the same supplier, kind, currency and rate. null = gone.
export async function lockDraftTargetInTx(tx: Tx, purchaseOrderId: string) {
  const [locked] = await tx
    .select({ id: purchaseOrders.id })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, purchaseOrderId))
    .for("update");
  if (!locked) return null;
  const [row] = await tx
    .select({
      id: purchaseOrders.id,
      orderNumber: purchaseOrders.orderNumber,
      status: purchaseOrders.status,
      supplierId: purchaseOrders.supplierId,
      currency: purchaseOrders.currency,
      exchangeRate: purchaseOrders.exchangeRate,
      hasLego: hasLegoSql,
      hasPlain: hasPlainSql,
    })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, purchaseOrderId));
  return row ?? null;
}
