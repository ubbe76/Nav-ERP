// Kundorderns ändringar följer med (KO → TO → inköp etapp 5): the TO-side
// writes the kundorder's follow-ups call — Makulera inside the caller's
// transaction, the KO link removed (Behåll till lager), Minska antal — plus
// the ONE rule for what keeps a TO from being cancelled, read by the
// follow-up preview and by every Makulera (repo.cancel delegates here).
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { manufacturingOrders, moMaterialConsumptions, moOperations, moReports, purchaseOrderRows, purchaseOrders, stampSessions, type Db, type Tx } from "@navet/db";
import { round4 } from "@navet/shared";
import { legoOrderedQuantitySql } from "./lego-one-off.js";

type Dbc = Db | Tx;
type OrderRow = typeof manufacturingOrders.$inferSelect;

// The statuses Makulera and Minska antal take (planned only on old orders).
export const FOLLOW_UP_OPEN_STATUSES: ReadonlySet<OrderRow["status"]> = new Set(["planned", "released", "in_progress"]);

// What keeps a TO from being cancelled: a live report that moved quantities,
// material or goods (time-only stamps are work that was done and stay),
// material drawn outside the log, goods received, or somebody stamped in.
export type CancelBlock = "has_reports" | "open_stamps";

export async function cancelBlocks(dbc: Dbc, orders: readonly { id: string; quantityReceived: string | number }[]): Promise<Map<string, CancelBlock>> {
  const blocks = new Map<string, CancelBlock>();
  if (orders.length === 0) return blocks;
  const ids = orders.map((o) => o.id);
  for (const o of orders) if (Number(o.quantityReceived) > 0) blocks.set(o.id, "has_reports");
  const live = await dbc
    .selectDistinct({ id: moReports.manufacturingOrderId })
    .from(moReports)
    .where(
      and(
        inArray(moReports.manufacturingOrderId, ids),
        isNull(moReports.undoneAt),
        or(ne(moReports.quantityOk, "0"), ne(moReports.quantityScrapped, "0"), ne(moReports.quantityReceived, "0"), ne(moReports.kind, "operation"))
      )
    );
  const drawn = await dbc
    .selectDistinct({ id: moMaterialConsumptions.manufacturingOrderId })
    .from(moMaterialConsumptions)
    .where(and(inArray(moMaterialConsumptions.manufacturingOrderId, ids), ne(moMaterialConsumptions.quantityConsumed, "0")));
  for (const r of [...live, ...drawn]) blocks.set(r.id, "has_reports");
  const stamped = await dbc
    .selectDistinct({ id: moOperations.manufacturingOrderId })
    .from(stampSessions)
    .innerJoin(moOperations, eq(moOperations.id, stampSessions.moOperationId))
    .where(and(inArray(moOperations.manufacturingOrderId, ids), isNull(stampSessions.stoppedAt)));
  for (const r of stamped) if (!blocks.has(r.id)) blocks.set(r.id, "open_stamps");
  return blocks;
}

export type CancelInTxResult =
  | { ok: true; order: OrderRow }
  | { ok: false; reason: "order_not_found" | "invalid_status" | CancelBlock };

// Makulera order inside the caller's transaction: the order row FOR UPDATE,
// then the checks under the lock, then the status.
export async function cancelOrderInTx(tx: Tx, moId: string): Promise<CancelInTxResult> {
  const [order] = await tx.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, moId)).for("update");
  if (!order) return { ok: false, reason: "order_not_found" };
  if (!FOLLOW_UP_OPEN_STATUSES.has(order.status)) return { ok: false, reason: "invalid_status" };
  const block = (await cancelBlocks(tx, [order])).get(moId);
  if (block) return { ok: false, reason: block };
  const [updated] = await tx
    .update(manufacturingOrders)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(manufacturingOrders.id, moId))
    .returning();
  return { ok: true, order: updated! };
}

// Behåll till lager: the TOs no longer belong to their kundorder row (the
// row is removed or the order cancelled). The orders FOR UPDATE in id order,
// then one UPDATE; what each was linked to comes back for the event log.
export async function unlinkSalesRowsInTx(
  tx: Tx,
  moIds: readonly string[]
): Promise<{ id: string; orderNumber: string; salesOrderRowId: string }[]> {
  if (moIds.length === 0) return [];
  const sorted = [...new Set(moIds)].sort();
  const locked = await tx
    .select({ id: manufacturingOrders.id, orderNumber: manufacturingOrders.orderNumber, salesOrderRowId: manufacturingOrders.salesOrderRowId })
    .from(manufacturingOrders)
    .where(inArray(manufacturingOrders.id, sorted))
    .orderBy(asc(manufacturingOrders.id))
    .for("update");
  const linked = locked.filter((o): o is { id: string; orderNumber: string; salesOrderRowId: string } => o.salesOrderRowId !== null);
  if (linked.length === 0) return [];
  await tx
    .update(manufacturingOrders)
    .set({ salesOrderRowId: null, updatedAt: new Date() })
    .where(and(inArray(manufacturingOrders.id, linked.map((o) => o.id)), isNotNull(manufacturingOrders.salesOrderRowId)));
  return linked;
}

// The lowest quantity a TO can be reduced to: what any operation has
// reported OK, and above what has been received into stock (an order whose
// quantity is all received is finished with Slutför order, not reduced).
export function reduceMinimum(maxOperationOk: number, received: number): { minimum: number; aboveReceived: boolean } {
  return received > 0 && received >= maxOperationOk ? { minimum: received, aboveReceived: true } : { minimum: maxOperationOk, aboveReceived: false };
}

export function quantityAllowed(quantity: number, min: { minimum: number; aboveReceived: boolean }): boolean {
  const q = round4(quantity);
  return min.aboveReceived ? q > round4(min.minimum) : q >= round4(min.minimum);
}

// The largest OK any operation of the orders has reported (the floor of
// Minska antal), per order.
export async function maxOperationOk(dbc: Dbc, moIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (moIds.length === 0) return out;
  const rows = await dbc
    .select({
      id: moOperations.manufacturingOrderId,
      ok: sql<string>`coalesce(max(${moOperations.quantityCompleted}), 0)`,
    })
    .from(moOperations)
    .where(inArray(moOperations.manufacturingOrderId, [...moIds]))
    .groupBy(moOperations.manufacturingOrderId);
  for (const r of rows) out.set(r.id, Number(r.ok));
  return out;
}

export interface LegoOverOrdered {
  sequenceNo: number;
  orderedQuantity: number;
  purchaseOrderNumbers: string[];
}

export type ReduceQuantityResult =
  | { ok: true; order: OrderRow; before: string; legoOverOrdered: LegoOverOrdered[] }
  | { ok: false; reason: "order_not_found" | "invalid_status" | "not_reduced" }
  | { ok: false; reason: "quantity_changed"; currentQuantity: string }
  | { ok: false; reason: "below_reported"; minimum: number; aboveReceived: boolean };

// Minska antal: the order row FOR UPDATE (the lock every order-first writer
// takes — Förbruka, Makulera, the date PATCH — and never an operation after
// it), the quantity, then every material row's planned quantity scaled by
// new ÷ old (the explosion is linear, so it is the material the smaller
// order needs; a row may end below what was drawn, as Ändra material
// allows). The planned days stay until the next Planera — the remaining time
// is spread over them from the back, so Beläggning shows the smaller load at
// once. The lego operations bought for more than the new quantity come back
// as warnings: the IO rows are the supplier's, never changed here.
export async function reduceQuantityInTx(tx: Tx, moId: string, quantity: number, expectedQuantity: number): Promise<ReduceQuantityResult> {
  const [order] = await tx.select().from(manufacturingOrders).where(eq(manufacturingOrders.id, moId)).for("update");
  if (!order) return { ok: false, reason: "order_not_found" };
  if (!FOLLOW_UP_OPEN_STATUSES.has(order.status)) return { ok: false, reason: "invalid_status" };
  const current = Number(order.quantity);
  if (round4(current) !== round4(expectedQuantity)) return { ok: false, reason: "quantity_changed", currentQuantity: order.quantity };
  if (round4(quantity) >= round4(current)) return { ok: false, reason: "not_reduced" };
  const min = reduceMinimum((await maxOperationOk(tx, [moId])).get(moId) ?? 0, Number(order.quantityReceived));
  if (!quantityAllowed(quantity, min)) return { ok: false, reason: "below_reported", ...min };

  const next = String(round4(quantity));
  const [updated] = await tx
    .update(manufacturingOrders)
    .set({ quantity: next, updatedAt: new Date() })
    .where(eq(manufacturingOrders.id, moId))
    .returning();
  await tx
    .update(moMaterialConsumptions)
    .set({ quantityPlanned: sql`round(${moMaterialConsumptions.quantityPlanned} * ${next}::numeric / ${order.quantity}::numeric, 4)` })
    .where(eq(moMaterialConsumptions.manufacturingOrderId, moId));

  const lego = await tx
    .select({
      sequenceNo: moOperations.sequenceNo,
      ordered: legoOrderedQuantitySql(),
      numbers: sql<string[] | null>`(select array_agg(distinct po.order_number order by po.order_number) from ${purchaseOrderRows} por join ${purchaseOrders} po on po.id = por.purchase_order_id where por.mo_operation_id = ${moOperations}.id and po.status <> 'cancelled')`,
    })
    .from(moOperations)
    .where(eq(moOperations.manufacturingOrderId, moId))
    .orderBy(asc(moOperations.sequenceNo));
  const legoOverOrdered = lego
    .filter((l) => round4(Number(l.ordered)) > round4(quantity))
    .map((l) => ({ sequenceNo: l.sequenceNo, orderedQuantity: Number(l.ordered), purchaseOrderNumbers: l.numbers ?? [] }));
  return { ok: true, order: updated!, before: order.quantity, legoOverOrdered };
}
