// Kundorderns ändringar följer med (KO → TO → inköp etapp 5) — the pure
// rules behind GET/POST /sales-orders/:id/follow-up. Nothing here reads the
// database: the service hands in what was made for the rows (the linked TOs
// by their stored link, the halvfabrikat and the IO rows under them by the
// pegging) and gets back the suggestions and the check of the user's choice.
// Nav suggests, the user confirms — the pattern of Flytta halvfabrikaten.
import { round4 } from "@navet/shared";

// The statuses a TO can be cancelled or reduced in (planned only on old
// orders) — manufacturing's own set (order-follow-up.ts).
export const FOLLOW_UP_OPEN_STATUSES: ReadonlySet<string> = new Set(["planned", "released", "in_progress"]);
// Planera om strukturen takes a released/in-progress top.
const REPLAN_STATUSES: ReadonlySet<string> = new Set(["released", "in_progress"]);

export interface FollowUpRow {
  rowId: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  quantityOrdered: number;
  quantityDelivered: number;
  // The row's effective Leveransdatum and the day it must leave us (what a
  // TO for it is planned by — shiftToShipDates).
  promisedDate: string | null;
  shipDate: string | null;
  // Σ the quantity of the row's linked TOs that are not cancelled — the
  // card's "I tillverkning".
  linkedQuantity: number;
}

export type FollowUpCancelBlock = "status" | "has_reports" | "open_stamps";

export interface FollowUpOrder {
  manufacturingOrderId: string;
  orderNumber: string;
  articleNumber: string;
  articleName: string;
  status: string;
  quantity: number;
  received: number;
  dueDate: string | null;
  // 0 = linked to the kundorder row; 1+ = a halvfabrikat under it.
  level: number;
  parentOrderId: string | null;
  salesOrderRowId: string | null;
  // A halvfabrikat whose whole allocated quantity goes to its parent (the
  // Strukturvy's link) — only then can it go with the parent.
  exclusive: boolean;
  cancellable: boolean;
  cancelBlock: FollowUpCancelBlock | null;
}

export interface FollowUpPurchaseRow {
  purchaseOrderId: string;
  orderNumber: string;
  status: string;
  rowId: string;
  articleNumber: string;
  articleName: string;
  quantity: number;
  received: number;
  arrivalDate: string | null;
  lego: boolean;
  // What the row is bought for: TOs of the tree (their material or a lego
  // operation) and kundorder rows directly (a handelsvara).
  forOrderIds: string[];
  forRowIds: string[];
  // It also covers something else (another order's need, negative stock).
  shared: boolean;
  // Utkast, nothing received or sent off, not shared — only then can it go.
  removable: boolean;
}

export interface FollowUpReduction {
  rowId: string;
  manufacturingOrderId: string;
  orderNumber: string;
  quantity: number;
  // The lowest the order may go to (reported OK, or above received).
  minimum: number;
  aboveReceived: boolean;
  // reduce: to suggestedQuantity; cancel: the whole order is too much and
  // nothing is booked on it.
  action: "reduce" | "cancel";
  suggestedQuantity: number;
}

export interface FollowUpReplan {
  rowId: string;
  manufacturingOrderId: string;
  orderNumber: string;
  articleNumber: string;
  dueDate: string | null;
  shipDate: string;
}

export interface SalesFollowUpExpected {
  orderIds: string[];
  purchaseRowIds: string[];
}

export interface SalesFollowUp {
  salesOrderId: string;
  orderNumber: string;
  orderStatus: string;
  rowId: string | null;
  rows: FollowUpRow[];
  reductions: FollowUpReduction[];
  replans: FollowUpReplan[];
  orders: FollowUpOrder[];
  purchaseRows: FollowUpPurchaseRow[];
  expected: SalesFollowUpExpected;
}

// A linked TO as the rules read it.
export interface LinkedOrderFacts {
  manufacturingOrderId: string;
  orderNumber: string;
  articleNumber: string;
  status: string;
  quantity: number;
  received: number;
  dueDate: string | null;
  salesOrderRowId: string;
  minimum: number;
  aboveReceived: boolean;
  cancellable: boolean;
}

const newestFirst = (a: { orderNumber: string }, b: { orderNumber: string }) =>
  b.orderNumber.localeCompare(a.orderNumber, "sv", { numeric: true });

// Antal ner: the row's linked TOs make more than the row now asks for. The
// excess comes off the newest open TO first, never below what is reported
// on it; a TO the whole excess swallows is suggested cancelled when nothing
// is booked on it. Done/closed TOs are made — they count, but are never
// touched. Nothing is suggested when nothing can be taken off.
export function followUpReductions(rows: readonly FollowUpRow[], linked: readonly LinkedOrderFacts[]): FollowUpReduction[] {
  const out: FollowUpReduction[] = [];
  for (const row of rows) {
    let excess = round4(row.linkedQuantity - row.quantityOrdered);
    if (excess <= 0) continue;
    const candidates = linked
      .filter((o) => o.salesOrderRowId === row.rowId && FOLLOW_UP_OPEN_STATUSES.has(o.status))
      .sort(newestFirst);
    for (const o of candidates) {
      if (excess <= 0) break;
      const target = round4(o.quantity - excess);
      if (target <= 0 && o.cancellable) {
        out.push({ ...reductionOf(row.rowId, o), action: "cancel", suggestedQuantity: 0 });
        excess = round4(excess - o.quantity);
        continue;
      }
      // The floor: reported OK (that quantity may stay), or above received.
      const floor = o.aboveReceived ? null : o.minimum;
      const next = floor !== null ? Math.max(target, floor) : target > o.minimum ? target : null;
      if (next === null || next <= 0 || next >= o.quantity) continue;
      out.push({ ...reductionOf(row.rowId, o), action: "reduce", suggestedQuantity: next });
      excess = round4(excess - (o.quantity - next));
    }
  }
  return out;
}

function reductionOf(rowId: string, o: LinkedOrderFacts) {
  return {
    rowId,
    manufacturingOrderId: o.manufacturingOrderId,
    orderNumber: o.orderNumber,
    quantity: o.quantity,
    minimum: o.minimum,
    aboveReceived: o.aboveReceived,
  };
}

// Nytt leveransdatum: a released/in-progress TO linked to a row whose
// färdigdatum is not the day the row must leave us — Planera om strukturen
// against that day is suggested (the TO card's dialog, prefilled).
export function followUpReplans(rows: readonly FollowUpRow[], linked: readonly LinkedOrderFacts[]): FollowUpReplan[] {
  const out: FollowUpReplan[] = [];
  for (const row of rows) {
    if (!row.shipDate) continue;
    for (const o of linked) {
      if (o.salesOrderRowId !== row.rowId || !REPLAN_STATUSES.has(o.status) || o.dueDate === row.shipDate) continue;
      out.push({
        rowId: row.rowId,
        manufacturingOrderId: o.manufacturingOrderId,
        orderNumber: o.orderNumber,
        articleNumber: o.articleNumber,
        dueDate: o.dueDate,
        shipDate: row.shipDate,
      });
    }
  }
  return out;
}

// The IO rows the follow-up lists, read from what each covers: the
// allocations of its supply (`po:<rowId>`) in its article's pegging, plus a
// lego row's own operation. Owners outside the tree make it shared.
export interface PurchaseCoverOwner {
  kind: "order" | "row" | "other";
  id: string | null;
}

export function purchaseRowOwners(owners: readonly PurchaseCoverOwner[], treeOrderIds: ReadonlySet<string>, scopeRowIds: ReadonlySet<string>) {
  const forOrderIds = new Set<string>();
  const forRowIds = new Set<string>();
  let shared = false;
  for (const o of owners) {
    if (o.kind === "order" && o.id !== null && treeOrderIds.has(o.id)) forOrderIds.add(o.id);
    else if (o.kind === "row" && o.id !== null && scopeRowIds.has(o.id)) forRowIds.add(o.id);
    else shared = true;
  }
  return { forOrderIds: [...forOrderIds].sort(), forRowIds: [...forRowIds].sort(), shared };
}

export function followUpExpected(orders: readonly FollowUpOrder[], purchaseRows: readonly FollowUpPurchaseRow[]): SalesFollowUpExpected {
  return {
    orderIds: orders.map((o) => o.manufacturingOrderId).sort(),
    purchaseRowIds: purchaseRows.map((r) => r.rowId).sort(),
  };
}

export function sameFollowUpExpected(a: SalesFollowUpExpected, b: SalesFollowUpExpected): boolean {
  const same = (x: readonly string[], y: readonly string[]) => {
    const xs = [...x].sort();
    const ys = [...y].sort();
    return xs.length === ys.length && xs.every((v, i) => v === ys[i]);
  };
  return same(a.orderIds, b.orderIds) && same(a.purchaseRowIds, b.purchaseRowIds);
}

export interface FollowUpChoice {
  // The kundorder rows that go: the removed row, or every row of a
  // cancelled order.
  removedRowIds: readonly string[];
  cancelOrderIds: readonly string[];
  removePurchaseRowIds: readonly string[];
}

// Why a choice cannot be carried out, or null. A TO may be cancelled when
// it is listed and cancellable — a halvfabrikat only together with its
// parent and when exclusive to it; an IO row may go when listed and
// removable and everything it is bought for goes too.
export function followUpChoiceProblem(followUp: Pick<SalesFollowUp, "orders" | "purchaseRows">, choice: FollowUpChoice): string | null {
  const orders = new Map(followUp.orders.map((o) => [o.manufacturingOrderId, o]));
  const cancelled = new Set(choice.cancelOrderIds);
  const removedRows = new Set(choice.removedRowIds);
  for (const id of choice.cancelOrderIds) {
    const o = orders.get(id);
    if (!o) return `TO ${id} is not among the follow-ups`;
    if (!o.cancellable) return `${o.orderNumber} cannot be cancelled`;
    if (o.level > 0 && (!o.exclusive || o.parentOrderId === null || !cancelled.has(o.parentOrderId))) {
      return `${o.orderNumber} can only be cancelled with the order it is made for`;
    }
  }
  const rows = new Map(followUp.purchaseRows.map((r) => [r.rowId, r]));
  for (const id of choice.removePurchaseRowIds) {
    const r = rows.get(id);
    if (!r) return `IO row ${id} is not among the follow-ups`;
    if (!r.removable) return `The row on ${r.orderNumber} cannot be removed`;
    if (!r.forOrderIds.every((o) => cancelled.has(o)) || !r.forRowIds.every((row) => removedRows.has(row))) {
      return `The row on ${r.orderNumber} is still needed`;
    }
  }
  return null;
}
