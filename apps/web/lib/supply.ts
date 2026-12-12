// Skapa det som saknas (KO → TO → inköp, etapp 1): the kundorder's preview
// (GET /sales-orders/:id/supply) and what the dialog sends back. The server
// decides everything — what is made, bought, where the rows go, the dates —
// and this file only words it and builds the payload from what was SHOWN
// (`expected` is the preview's own, never rebuilt here). Mirrors the API's
// planning/service/supply.ts.
import type { DtcPromise } from "./types";

export type SupplyKind = "purchase" | "subcontract";

export interface SupplyLine {
  key: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  quantity: number;
  needDate: string | null;
  deliveryDate: string | null;
  late: boolean;
  sequenceNo: number | null;
  batchKey: string | null;
}

export interface SupplyGroup {
  key: string;
  kind: SupplyKind;
  supplierId: string;
  supplierName: string;
  target: { purchaseOrderId: string; orderNumber: string; currency: string; exchangeRate: number; expectedDeliveryDate: string | null } | null;
  orderDate: string | null;
  lines: SupplyLine[];
}

export type SupplyRefillReason = "demand" | "reorder_point" | "safety_stock" | "forecast" | "undated";

export interface SupplyRefill {
  key: string;
  kind: "purchase" | "manufacture";
  quantity: number;
  needDate: string | null;
  latestDate: string | null;
  late: boolean;
  reason: SupplyRefillReason;
}

export interface SupplyExpected {
  deliveryDate: string | null;
  orders: { articleId: string; quantity: number; level: number }[];
  purchases: { articleId: string; supplierId: string; quantity: number }[];
  lego: { articleId: string; sequenceNo: number; supplierId: string; quantity: number }[];
  targets: { supplierId: string; kind: SupplyKind; purchaseOrderId: string | null }[];
}

export type SupplyRowState = "make" | "buy" | "stock" | "covered" | "none";

export interface SupplyPreview {
  salesOrderId: string;
  orderNumber: string;
  orderStatus: string;
  promisedDeliveryDate: string | null;
  deliveryDate: string | null;
  shipDate: string | null;
  usesAlternatives: boolean;
  // Håller / Håller inte on the rows' dates, null without one.
  promise: DtcPromise | null;
  // Kundens önskade datum — null when the order has no wish or it equals
  // Leveransdatum (planning/service/supply.ts).
  wish: DtcPromise | null;
  rows: { rowKey: string; articleId: string; articleNumber: string; articleName: string; quantity: number; readyDate: string | null; supply: SupplyRowState }[];
  manufacture: { key: string; rowKey: string; level: number; articleId: string; articleNumber: string; articleName: string; quantity: number; readyDate: string }[];
  groups: SupplyGroup[];
  withoutSupplier: { articleId: string; articleNumber: string; articleName: string; quantity: number; kind: SupplyKind; sequenceNo: number | null }[];
  stock: {
    articleId: string;
    articleNumber: string;
    articleName: string;
    type: "purchased" | "manufactured";
    shortQuantity: number;
    refills: SupplyRefill[] | null;
  }[];
  notes: string[];
  expected: SupplyExpected;
  counts: { manufacturingOrders: number; purchaseOrders: number; lines: number };
}

export interface CreateSupplyResult {
  salesOrderId: string;
  orderNumber: string;
  deliveryDate: string | null;
  manufacturingOrders: { id: string; orderNumber: string; articleNumber: string; quantity: number; level: number; salesOrderRowId: string | null }[];
  purchaseOrders: { id: string; orderNumber: string; supplierId: string; supplierName: string; kind: SupplyKind; created: boolean; rowCount: number }[];
  warnings: string[];
  refill: {
    purchaseOrders: { id: string; orderNumber: string; supplierId: string; supplierName: string; rowCount: number }[];
    manufacturingOrders: { id: string; orderNumber: string; articleNumber: string; releaseWarnings: string[] }[];
    errors: { articleId: string; articleNumber: string; message: string }[];
  } | null;
}

// The kundorder statuses the action is for (the reservation's).
export const SUPPLY_ORDER_STATUSES = ["confirmed", "in_production"] as const;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// The card's line: what the action would create — null when nothing is missing.
export function supplyHintText(counts: SupplyPreview["counts"]): string | null {
  const parts: string[] = [];
  if (counts.manufacturingOrders > 0) parts.push(plural(counts.manufacturingOrders, "tillverkningsorder", "tillverkningsordrar"));
  if (counts.lines > 0) parts.push(`${plural(counts.lines, "inköpsrad", "inköpsrader")} hos ${plural(counts.purchaseOrders, "leverantör", "leverantörer")}`);
  if (parts.length === 0) return null;
  return `Saknar order: ${parts.join(" och ")}`;
}

// The create button: "Skapa 2 TO och 3 IO" (an IO = a supplier's order, a
// draft the rows go on included).
export function supplyButtonLabel(preview: Pick<SupplyPreview, "counts">): string {
  const parts: string[] = [];
  if (preview.counts.manufacturingOrders > 0) parts.push(`${preview.counts.manufacturingOrders} TO`);
  if (preview.counts.purchaseOrders > 0) parts.push(`${preview.counts.purchaseOrders} IO`);
  return parts.length === 0 ? "Skapa" : `Skapa ${parts.join(" och ")}`;
}

export function supplyHasWork(preview: { manufacture: readonly unknown[]; groups: readonly SupplyGroup[] }): boolean {
  return preview.manufacture.length > 0 || preview.groups.length > 0;
}

// Sätt orderns leveransdatum: on when the order has no date or the computed
// one is later than the promise (the promise no longer holds); off when the
// order already promises the date or a later one.
export function defaultSetDeliveryDate(preview: Pick<SupplyPreview, "deliveryDate" | "promisedDeliveryDate">): boolean {
  if (preview.deliveryDate === null) return false;
  return preview.promisedDeliveryDate === null || preview.deliveryDate > preview.promisedDeliveryDate;
}

// Who may: a TO needs Försäljning or Tillverkning on the kundorder (the
// reservation's rule) and Tillverkning on a TO, an IO Inköp or Tillverkning
// (the server's rule, checked there too) — the text says what is missing,
// null = the user may create everything shown.
export function supplyPermissionProblem(
  preview: { manufacture: readonly unknown[]; groups: readonly SupplyGroup[] },
  can: { makeOrders: boolean; buy: boolean },
  makeOrdersNeeds = "Försäljning eller Tillverkning"
): string | null {
  if (preview.manufacture.length > 0 && !can.makeOrders) return `Tillverkningsordrarna kräver behörighet ${makeOrdersNeeds}.`;
  if (preview.groups.length > 0 && !can.buy) return "Inköpsordrarna kräver behörighet Inköp eller Tillverkning.";
  return null;
}

export const SUPPLY_ROW_LABELS: Record<SupplyRowState, string> = {
  make: "Tillverkas",
  buy: "Köps",
  stock: "Lagerstyrd",
  covered: "Täcks redan",
  none: "Inget datum",
};

export const REFILL_REASON_LABELS: Record<SupplyRefillReason, string> = {
  demand: "behov",
  reorder_point: "beställningspunkt",
  safety_stock: "säkerhetslager",
  forecast: "prognos",
  undated: "behov utan datum",
};

// A refill as Skapa ordrar takes it (the behovsberäkning's own proposal,
// with its key so an already covered one is refused).
export function refillProposal(articleId: string, refill: SupplyRefill) {
  return {
    articleId,
    kind: refill.kind,
    quantity: refill.quantity,
    key: refill.key,
    reason: refill.reason,
    ...(refill.needDate ? { needDate: refill.needDate } : {}),
  };
}

// The ticked refills as Skapa ordrar takes them.
function tickedRefills(stock: SupplyPreview["stock"], refillKeys: ReadonlySet<string>) {
  return stock.flatMap((item) => (item.refills ?? []).filter((r) => refillKeys.has(r.key)).map((r) => refillProposal(item.articleId, r)));
}

// POST /sales-orders/:id/supply — the shown preview's `expected`, as it came.
export function supplyPayload(
  preview: Pick<SupplyPreview, "expected" | "stock">,
  options: { lockPlans: boolean; setDeliveryDate: boolean; refillKeys: ReadonlySet<string> }
) {
  return {
    expected: preview.expected,
    lockPlans: options.lockPlans,
    setDeliveryDate: options.setDeliveryDate,
    refills: tickedRefills(preview.stock, options.refillKeys),
  };
}

// --- The TO card (etapp 2): GET/POST /manufacturing-orders/:id/supply --------

// A semi-finished TO the action makes (the API's missing-components.ts row).
export interface ManufacturingSupplyOrder {
  key: string;
  parentKey: string | null;
  level: number;
  articleId: string;
  articleNumber: string;
  articleName: string;
  quantity: number;
  dueDate: string | null;
  late: boolean;
  needDate: string | null;
}

export interface ManufacturingSupplyPreview {
  manufacturingOrderId: string;
  orderNumber: string;
  orderStatus: string;
  articleNumber: string;
  manufacture: ManufacturingSupplyOrder[];
  groups: SupplyGroup[];
  withoutSupplier: SupplyPreview["withoutSupplier"];
  stock: SupplyPreview["stock"];
  notes: string[];
  expected: SupplyExpected;
  counts: SupplyPreview["counts"];
}

export interface CreateManufacturingSupplyResult {
  manufacturingOrderId: string;
  orderNumber: string;
  manufacturingOrders: { id: string; orderNumber: string; articleNumber: string; quantity: number; level: number }[];
  purchaseOrders: CreateSupplyResult["purchaseOrders"];
  warnings: string[];
  refill: CreateSupplyResult["refill"];
}

// The TO statuses the action is for (an open TO — the planned (legacy) and
// the closed ones have nothing).
export const MANUFACTURING_SUPPLY_STATUSES = ["released", "in_progress"] as const;

// POST /manufacturing-orders/:id/supply — the shown preview's `expected`.
export function manufacturingSupplyPayload(preview: Pick<ManufacturingSupplyPreview, "expected" | "stock">, refillKeys: ReadonlySet<string>) {
  return { expected: preview.expected, refills: tickedRefills(preview.stock, refillKeys) };
}
