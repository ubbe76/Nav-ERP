// Till på inköpsordern (KO → TO → inköp, etapp 3): what an IO row's
// quantity is for — the demands it covers and, through the TOs among them,
// the kundordrar at the end of the chain. Derived when read, never stored:
// the same pegging as the TO card's Täcks av (pegging.ts, the IO row is the
// supply "po:<rowId>" in its article's pegging), so the two cards always
// tell the same story and the koppling can change when an earlier demand
// comes in. Pure like pegging.ts: the planning service loads the peggings,
// the lego operations' need dates and the kundorder rows' dates; this module
// owns how they become an answer.
//
// Late is pegging's rule (pegLateness) — the row's arrival date (Bekräftat
// before Önskat, purchaseRowArrivalDate) floored at today, after the
// demand's date. A lego row covers its own TO operation: its demand is the
// date the operation must be back (the lego dating Skapa ordrar uses,
// legoReturnDates' finishDate), late by the same rule.
import { pegLateness, pegReadyDate, type PegAllocation, type Pegging } from "./pegging.js";

export interface PurchaseCoverageEnd {
  // A kundorder the chain ends in, or stock (the TO's surplus, a negative
  // balance it fills).
  kind: "sales_order" | "stock";
  salesOrderId: string | null;
  orderNumber: string | null;
  customer: string | null;
  salesOrderRowId: string | null;
  // The kundorder row's own Leveransdatum (else the order's) — what was
  // promised; the pegging dates the demand on its ship date. Filled by the
  // service.
  promisedDate: string | null;
}

export interface PurchaseCoverageTarget {
  // manufacturing_order: the TO whose material (or, for a lego row, whose
  // operation) the row covers; sales_order: a kundorder row directly (a
  // handelsvara); stock: a negative balance today.
  kind: "manufacturing_order" | "sales_order" | "stock";
  documentId: string | null;
  documentNumber: string | null;
  // The kundorder's customer; for a TO its article "nummer — benämning".
  partner: string | null;
  // The TO's article — where the walk up to the kundordrar continues.
  articleId: string | null;
  salesOrderRowId: string | null;
  promisedDate: string | null;
  // Lego: the operation the row buys.
  operationSequenceNo: number | null;
  needDate: string | null;
  quantity: number; // base unit
  late: boolean;
  undated: boolean;
  daysLate: number;
  // A TO target: the kundordrar (or stock) its output ends in — every level
  // of halvfabrikat walked up.
  ends: PurchaseCoverageEnd[];
}

export interface PurchaseCoverageRow {
  rowId: string;
  arrivalDate: string | null;
  quantity: number; // the rest still to come, base unit
  targets: PurchaseCoverageTarget[];
  surplus: number; // what no demand takes — "till lager"
  late: boolean;
  daysLate: number; // the latest of the late targets
}

const MO_DEMAND_KINDS = new Set(["mo_material", "mo_planned_material"]);

function lateness(targets: readonly PurchaseCoverageTarget[]): { late: boolean; daysLate: number } {
  const late = targets.filter((t) => t.late);
  return { late: late.length > 0, daysLate: late.reduce((max, t) => Math.max(max, t.daysLate), 0) };
}

function targetOf(pegging: Pegging, allocation: PegAllocation): PurchaseCoverageTarget {
  const demand = pegging.demands.find((d) => d.id === allocation.demandId)!;
  const row = demand.row;
  const base = {
    needDate: demand.date,
    quantity: allocation.quantity,
    late: allocation.late,
    undated: allocation.undated,
    daysLate: allocation.daysLate,
    promisedDate: null,
    operationSequenceNo: null,
    ends: [],
  };
  if (row?.kind === "sales_order") {
    return {
      ...base,
      kind: "sales_order",
      documentId: row.documentId,
      documentNumber: row.documentNumber,
      partner: row.partner,
      articleId: null,
      salesOrderRowId: row.id.slice("so:".length),
    };
  }
  if (row && MO_DEMAND_KINDS.has(row.kind)) {
    return {
      ...base,
      kind: "manufacturing_order",
      documentId: row.documentId,
      documentNumber: row.documentNumber,
      partner: row.partner,
      articleId: row.parentArticleId ?? null,
      salesOrderRowId: null,
    };
  }
  // The negative balance (no row) — the only other firm demand a supply
  // takes in the firm overview.
  return { ...base, kind: "stock", documentId: null, documentNumber: null, partner: null, articleId: null, salesOrderRowId: null };
}

// A purchase row: its supply in its article's pegging. A row the pegging
// does not carry (its order no longer a supply) covers nothing.
export function purchaseRowCoverage(
  pegging: Pegging | undefined,
  row: { rowId: string; arrivalDate: string | null; quantity: number }
): PurchaseCoverageRow {
  const supply = pegging?.supplies.find((s) => s.id === `po:${row.rowId}`);
  const targets = supply ? supply.allocations.map((a) => targetOf(pegging!, a)) : [];
  return { rowId: row.rowId, arrivalDate: row.arrivalDate, quantity: row.quantity, targets, surplus: supply?.surplus ?? 0, ...lateness(targets) };
}

// A lego row: its own TO operation, needed back on `needDate` (null =
// undated: the operation is no longer pending, the TO not open, or no date
// could be computed).
export function legoRowCoverage(
  row: {
    rowId: string;
    arrivalDate: string | null;
    quantity: number;
    manufacturingOrderId: string;
    orderNumber: string;
    articleId: string;
    articleLabel: string;
    sequenceNo: number;
  },
  needDate: string | null,
  today: string,
  offDays: ReadonlySet<string>
): PurchaseCoverageRow {
  const target: PurchaseCoverageTarget = {
    kind: "manufacturing_order",
    documentId: row.manufacturingOrderId,
    documentNumber: row.orderNumber,
    partner: row.articleLabel,
    articleId: row.articleId,
    salesOrderRowId: null,
    promisedDate: null,
    operationSequenceNo: row.sequenceNo,
    needDate,
    quantity: row.quantity,
    ...pegLateness({ kind: "purchase_order", readyDate: pegReadyDate(row.arrivalDate, today) }, needDate, offDays),
    ends: [],
  };
  return { rowId: row.rowId, arrivalDate: row.arrivalDate, quantity: row.quantity, targets: [target], surplus: 0, ...lateness([target]) };
}

// One level of the walk up from TOs to the kundordrar: each TO's own supply
// ("mo:<id>") in its article's pegging — a kundorder demand or a negative
// balance ends the chain, a parent TO's material is the next level, a
// surplus ends in stock. A TO its pegging does not carry (no longer open)
// ends nowhere.
export interface EndsWalkNode {
  manufacturingOrderId: string;
  articleId: string;
}
export function endsStep(
  nodes: readonly EndsWalkNode[],
  peggings: ReadonlyMap<string, Pegging>
): Map<string, { ends: PurchaseCoverageEnd[]; parents: EndsWalkNode[] }> {
  const out = new Map<string, { ends: PurchaseCoverageEnd[]; parents: EndsWalkNode[] }>();
  for (const node of nodes) {
    const pegging = peggings.get(node.articleId);
    const supply = pegging?.supplies.find((s) => s.id === `mo:${node.manufacturingOrderId}`);
    const ends: PurchaseCoverageEnd[] = [];
    const parents: EndsWalkNode[] = [];
    for (const allocation of supply?.allocations ?? []) {
      const target = targetOf(pegging!, allocation);
      if (target.kind === "manufacturing_order" && target.documentId && target.articleId) {
        parents.push({ manufacturingOrderId: target.documentId, articleId: target.articleId });
      } else if (target.kind === "sales_order") {
        ends.push(salesEnd(target));
      } else {
        ends.push(STOCK_END);
      }
    }
    if (supply && supply.surplus > 0) ends.push(STOCK_END);
    out.set(node.manufacturingOrderId, { ends, parents });
  }
  return out;
}

const STOCK_END: PurchaseCoverageEnd = { kind: "stock", salesOrderId: null, orderNumber: null, customer: null, salesOrderRowId: null, promisedDate: null };
function salesEnd(target: PurchaseCoverageTarget): PurchaseCoverageEnd {
  return {
    kind: "sales_order",
    salesOrderId: target.documentId,
    orderNumber: target.documentNumber,
    customer: target.partner,
    salesOrderRowId: target.salesOrderRowId,
    promisedDate: null,
  };
}

// The ends of one TO collected over the walk: one per kundorder row, stock
// once, kundordrar first in order-number order.
export function uniqueEnds(ends: readonly PurchaseCoverageEnd[]): PurchaseCoverageEnd[] {
  const byKey = new Map<string, PurchaseCoverageEnd>();
  for (const end of ends) byKey.set(end.kind === "stock" ? "stock" : `so:${end.salesOrderRowId}`, end);
  return [...byKey.values()].sort((a, b) =>
    a.kind !== b.kind ? (a.kind === "stock" ? 1 : -1) : (a.orderNumber ?? "").localeCompare(b.orderNumber ?? "", "sv", { numeric: true })
  );
}
