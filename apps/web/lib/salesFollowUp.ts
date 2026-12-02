// Kundorderns ändringar följer med (KO → TO → inköp etapp 5): what was made
// for a kundorder row — GET /api/v1/sales-orders/:id/follow-up, derived by
// the API (sales-follow-up.ts): the linked TOs, the halvfabrikat and IO rows
// under them, the reductions after Antal ner and the replans after a new
// date. The web words it and keeps the user's choice; the API checks the
// choice again (web-sales-follow-up.test.ts).

export type FollowUpCancelBlock = "status" | "has_reports" | "open_stamps";

export interface FollowUpRow {
  rowId: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  quantityOrdered: number;
  quantityDelivered: number;
  promisedDate: string | null;
  shipDate: string | null;
  linkedQuantity: number;
}

export interface FollowUpOrder {
  manufacturingOrderId: string;
  orderNumber: string;
  articleNumber: string;
  articleName: string;
  status: string;
  quantity: number;
  received: number;
  dueDate: string | null;
  level: number;
  parentOrderId: string | null;
  salesOrderRowId: string | null;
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
  forOrderIds: string[];
  forRowIds: string[];
  shared: boolean;
  removable: boolean;
}

export interface FollowUpReduction {
  rowId: string;
  manufacturingOrderId: string;
  orderNumber: string;
  quantity: number;
  minimum: number;
  aboveReceived: boolean;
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

export interface ApplySalesFollowUpResult {
  salesOrderId: string;
  orderNumber: string;
  action: "remove_row" | "cancel_order";
  cancelledOrders: string[];
  keptOrders: string[];
  removedPurchaseRows: { orderNumber: string; articleNumber: string }[];
}

export type FollowUpAction = { action: "remove_row"; rowId: string } | { action: "cancel_order" };

// The kundorder statuses something can have been made for (Skapa det som
// saknas and the TOs live there); a quote never has.
export const FOLLOW_UP_ORDER_STATUSES: ReadonlySet<string> = new Set(["confirmed", "in_production"]);
const OPEN_ORDER_STATUSES: ReadonlySet<string> = new Set(["planned", "released", "in_progress"]);

// Anything to choose or to know before the row goes / the order is cancelled.
export function hasMadeForIt(followUp: SalesFollowUp): boolean {
  return followUp.orders.length > 0 || followUp.purchaseRows.length > 0;
}

const MO_STATUS: Record<string, string> = {
  planned: "Planerad",
  released: "Frisläppt",
  in_progress: "Pågår",
  done: "Klar",
  closed: "Stängd",
  cancelled: "Makulerad",
};
const PO_STATUS: Record<string, string> = {
  draft: "Utkast",
  sent: "Skickad",
  confirmed: "Bekräftad",
  partially_received: "Delvis mottagen",
};

export function quantityText(q: number): string {
  return `${q.toLocaleString("sv-SE", { maximumFractionDigits: 4 })} st`;
}

// "PO-1041 · 1001 Diskbänk · 10 st · Frisläppt"
export function orderLine(o: FollowUpOrder): string {
  return `${o.orderNumber} · ${o.articleNumber} ${o.articleName} · ${quantityText(o.quantity)} · ${MO_STATUS[o.status] ?? o.status}`;
}

// "IO-88 · 50-2003 Plåt · 8 st · Utkast" (a lego row: "Lego för …")
export function purchaseLine(r: FollowUpPurchaseRow): string {
  return `${r.orderNumber} · ${r.lego ? "Lego för " : ""}${r.articleNumber} ${r.articleName} · ${quantityText(r.quantity)} · ${PO_STATUS[r.status] ?? r.status}`;
}

// Why a TO stays, when it cannot be chosen.
export function orderNote(o: FollowUpOrder, action: FollowUpAction["action"]): string | null {
  if (o.cancelBlock === "status") {
    if (o.status === "cancelled") return action === "remove_row" ? "kopplingen till raden tas bort" : null;
    return "klar — står kvar";
  }
  if (o.cancelBlock === "has_reports") return "har rapporteringar — behålls till lager (ångra dem på ordern för att kunna makulera)";
  if (o.cancelBlock === "open_stamps") return "någon är instämplad — behålls till lager";
  if (o.level > 0 && !o.exclusive) return "görs också till annat behov — står kvar";
  return null;
}

// Why an IO row stays, when it cannot be chosen.
export function purchaseNote(r: FollowUpPurchaseRow): string | null {
  if (r.removable) return null;
  if (r.status !== "draft") return "redan skickad till leverantören — kontakta leverantören";
  if (r.shared) return "köps också till annat behov — står kvar";
  if (r.received > 0) return "har inleverans — står kvar";
  return "står kvar";
}

export interface FollowUpChoice {
  cancel: ReadonlySet<string>;
  remove: ReadonlySet<string>;
}

// The kundorder rows that go with the action.
export function removedRowIds(followUp: SalesFollowUp, action: FollowUpAction): string[] {
  return action.action === "remove_row" ? [action.rowId] : followUp.rows.map((r) => r.rowId);
}

// A TO may be ticked when it can be cancelled — a halvfabrikat only when
// exclusive and its parent is ticked (the API's followUpChoiceProblem).
export function canCancel(o: FollowUpOrder, cancel: ReadonlySet<string>): boolean {
  if (!o.cancellable) return false;
  return o.level === 0 || (o.exclusive && o.parentOrderId !== null && cancel.has(o.parentOrderId));
}

// An IO row may be ticked when it can go and everything it is bought for
// goes too.
export function canRemove(r: FollowUpPurchaseRow, cancel: ReadonlySet<string>, removedRows: readonly string[]): boolean {
  return r.removable && r.forOrderIds.every((id) => cancel.has(id)) && r.forRowIds.every((id) => removedRows.includes(id));
}

// The choice made consistent: a TO whose parent is no longer ticked drops
// out (to the bottom of the tree), then the IO rows still needed.
export function settleChoice(followUp: SalesFollowUp, action: FollowUpAction, choice: FollowUpChoice): FollowUpChoice {
  const cancel = new Set(choice.cancel);
  for (let changed = true; changed; ) {
    changed = false;
    for (const o of followUp.orders) {
      if (cancel.has(o.manufacturingOrderId) && !canCancel(o, cancel)) {
        cancel.delete(o.manufacturingOrderId);
        changed = true;
      }
    }
  }
  const rows = removedRowIds(followUp, action);
  const remove = new Set([...choice.remove].filter((id) => {
    const r = followUp.purchaseRows.find((p) => p.rowId === id);
    return r !== undefined && canRemove(r, cancel, rows);
  }));
  return { cancel, remove };
}

// The suggestion the dialog opens with: everything that can go, goes — for
// what the user may change (a TO needs Tillverkning, an IO row Inköp or
// Tillverkning). Unticking is one click; nothing happens before the button.
export function initialChoice(
  followUp: SalesFollowUp,
  action: FollowUpAction,
  may: { cancelOrders: boolean; removePurchaseRows: boolean }
): FollowUpChoice {
  const cancel = new Set<string>();
  if (may.cancelOrders) {
    // Parents before their halvfabrikat (the list is depth first per level).
    for (const o of [...followUp.orders].sort((a, b) => a.level - b.level)) if (canCancel(o, cancel)) cancel.add(o.manufacturingOrderId);
  }
  const rows = removedRowIds(followUp, action);
  const remove = new Set(
    may.removePurchaseRows ? followUp.purchaseRows.filter((r) => canRemove(r, cancel, rows)).map((r) => r.rowId) : []
  );
  return { cancel, remove };
}

export function toggleCancel(followUp: SalesFollowUp, action: FollowUpAction, choice: FollowUpChoice, id: string, on: boolean): FollowUpChoice {
  const cancel = new Set(choice.cancel);
  if (on) cancel.add(id);
  else cancel.delete(id);
  return settleChoice(followUp, action, { cancel, remove: choice.remove });
}

export function toggleRemove(followUp: SalesFollowUp, action: FollowUpAction, choice: FollowUpChoice, id: string, on: boolean): FollowUpChoice {
  const remove = new Set(choice.remove);
  if (on) remove.add(id);
  else remove.delete(id);
  return settleChoice(followUp, action, { cancel: choice.cancel, remove });
}

// The POST body — the shown follow-up's `expected`, unchanged.
export function followUpPayload(followUp: SalesFollowUp, action: FollowUpAction, choice: FollowUpChoice, bumpRevision: boolean) {
  return {
    ...(action.action === "remove_row" ? { action: "remove_row", rowId: action.rowId, bumpRevision } : { action: "cancel_order" }),
    cancelOrderIds: followUp.orders.filter((o) => choice.cancel.has(o.manufacturingOrderId)).map((o) => o.manufacturingOrderId),
    removePurchaseRowIds: followUp.purchaseRows.filter((r) => choice.remove.has(r.rowId)).map((r) => r.rowId),
    expected: followUp.expected,
  };
}

// What the button will do, in one sentence.
export function choiceSummary(followUp: SalesFollowUp, action: FollowUpAction, choice: FollowUpChoice): string {
  const parts: string[] = [action.action === "remove_row" ? "Raden tas bort" : "Ordern avbryts"];
  const n = choice.cancel.size;
  if (n > 0) parts.push(`${n} ${n === 1 ? "tillverkningsorder makuleras" : "tillverkningsordrar makuleras"}`);
  const m = choice.remove.size;
  if (m > 0) parts.push(`${m} ${m === 1 ? "inköpsrad tas bort" : "inköpsrader tas bort"}`);
  const kept = followUp.orders.filter((o) => o.level === 0 && OPEN_ORDER_STATUSES.has(o.status) && !choice.cancel.has(o.manufacturingOrderId)).length;
  const sentence = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} och ${parts[parts.length - 1]}`;
  return `${sentence}.${kept > 0 ? ` ${kept === 1 ? "Tillverkningsordern som står kvar tillverkas" : "Tillverkningsordrarna som står kvar tillverkas"} till lager.` : ""}`;
}

// "PO-1041 · 10 st → 6 st" / "PO-1002 · 5 st — makuleras (behövs inte)"
export function reductionLine(r: FollowUpReduction): string {
  return r.action === "cancel"
    ? `${r.orderNumber} · ${quantityText(r.quantity)} — makuleras (behövs inte längre)`
    : `${r.orderNumber} · ${quantityText(r.quantity)} → ${quantityText(r.suggestedQuantity)}`;
}

// The lowest the dialog's field may take: what is reported, or above what
// is received.
export function reductionMinimumText(r: FollowUpReduction): string | null {
  if (r.aboveReceived) return `Mer än ${quantityText(r.minimum)} (redan inlevererat)`;
  if (r.minimum > 0) return `Minst ${quantityText(r.minimum)} (redan rapporterat)`;
  return null;
}

// "PO-1041 (1001) har färdigdatum 2026-12-04 — raden ska lämna oss 2026-12-10"
export function replanLine(r: FollowUpReplan): string {
  return `${r.orderNumber} (${r.articleNumber}) har färdigdatum ${r.dueDate ?? "—"} — raden ska lämna oss ${r.shipDate}`;
}

// The rows whose quantity went down below what their TOs make, and the
// rows whose date moved, after a row's Ändra: only those ask the API.
export function rowChangeAsks(before: { quantity: number; date: string }, after: { quantity: number | null; date: string | null }) {
  return {
    quantityDown: after.quantity !== null && after.quantity < before.quantity,
    dateChanged: after.date !== null && after.date !== before.date,
  };
}
