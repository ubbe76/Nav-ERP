// Skapa det som saknas (KO → TO → inköp, etapp 1; spec
// docs/superpowers/specs/2026-12-01-ko-to-inkop-flode-forslag.md, avsnitt A):
// what a kundorder is still missing, made and bought in ONE action. Pure,
// like delivery-time-check.ts: the planning service loads the check's answer
// (reserve mode), its context, the suppliers' drafts and the refill
// proposals; this file owns the grouping, the IO rows' dates and the
// multisets the dialog's `expected` is compared with under the lock.
//
// Nothing here is a new rule: the TOs are the reservation's batches, the
// bought lines the check's purchases (orderstyrda only — Styrning), the IO
// row's Önskat leveransdatum is Skapa ordrar's (suggestPurchaseDeliveryDate
// from the need), a lego row is dated with the day the check has it back,
// and the draft a supplier's rows go on is supply-drafts.ts' (the oldest
// open one, purchase and lego apart).
//
// Etapp 2 (the TO card): buildManufacturingSupplyPreview groups what one TO
// lacks the same way — the semi-finished TOs and the bought lines are
// missing-components.ts' walk in buy mode, the lego lines are the new TOs'
// routing operations and the TO's own pending lego operations not yet
// bought, dated with Skapa ordrar's lego rule (legoOperationDates →
// legoReturnDate). The groups, the drafts, `expected` and the counts are
// this file's shared helpers — one implementation for both.
import { round4, type SupplyExpected } from "@navet/shared";
import type { DeliveryTimeAnswer, DtcPromise } from "./delivery-time-check.js";
import type { MissingComponentsPreview, MissingOrderRow } from "./missing-components.js";
import {
  legoOperationDates,
  legoReturnDate,
  routingOperationMinutes,
  type LeadTimeResource,
} from "./manufacturing-lead-time.js";
import {
  effectiveDeliverySettings,
  suggestPurchaseDeliveryDate,
  type DeliveryDefaults,
  type PartnerDeliveryFields,
} from "../../system/service/delivery-days.js";

export type SupplyKind = "purchase" | "subcontract";

export interface SupplyDraft {
  purchaseOrderId: string;
  orderNumber: string;
  currency: string;
  exchangeRate: number;
  expectedDeliveryDate: string | null;
}

// One IO row the action would write.
export interface SupplyLine {
  key: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  quantity: number;
  // Bought: when it is needed (the batch's start, a row's article the ship
  // date); lego: null (the row buys an operation of the new TO).
  needDate: string | null;
  // The IO row's Önskat leveransdatum.
  deliveryDate: string | null;
  // The supplier cannot deliver before the need (bought only).
  late: boolean;
  // Lego: the operation of the new TO the row buys.
  sequenceNo: number | null;
  // The batch it is for: bought = the batch it is material for (null = a
  // row's own article), lego = the batch whose TO it buys an operation of.
  batchKey: string | null;
}

export interface SupplyGroup {
  key: string; // `${kind}:${supplierId}`
  kind: SupplyKind;
  supplierId: string;
  supplierName: string;
  // The draft the rows go on (null = a new draft IO).
  target: SupplyDraft | null;
  // A new draft's Önskat leveransdatum: the earliest row date.
  orderDate: string | null;
  lines: SupplyLine[];
}

// A behovsberäkning proposal for a lagerstyrd article (the user's choice
// 2026-12-01: shown, off by default, made through Skapa ordrar).
export interface SupplyRefill {
  key: string;
  kind: "purchase" | "manufacture";
  quantity: number;
  needDate: string | null;
  latestDate: string | null;
  late: boolean;
  reason: "demand" | "reorder_point" | "safety_stock" | "forecast" | "undated";
}

export interface SupplyPreview {
  salesOrderId: string;
  orderNumber: string;
  orderStatus: string;
  // What the order promises now (Leveransdatum, null = none).
  promisedDeliveryDate: string | null;
  deliveryDate: string | null;
  shipDate: string | null;
  usesAlternatives: boolean;
  // Håller / Håller inte (leveranstid mot datum): the check's verdict on the
  // rows' dates, null when the order has none. The dialog shows it at the
  // top and defaults Sätt orderns leveransdatum and Lås dagarna from it.
  promise: DtcPromise | null;
  // Kundens önskade datum (etapp 3) — the check's `wish`, null when the
  // order has no wish or it equals Leveransdatum.
  wish: DtcPromise | null;
  rows: {
    rowKey: string;
    articleId: string;
    articleNumber: string;
    articleName: string;
    quantity: number;
    readyDate: string | null;
    // make = a TO for the row, buy = bought for the row, stock = a
    // lagerstyrd article short for the row, covered = stock or open orders,
    // none = no date (the horizon, an invalid configuration).
    supply: "make" | "buy" | "stock" | "covered" | "none";
  }[];
  manufacture: {
    key: string;
    rowKey: string;
    level: number;
    articleId: string;
    articleNumber: string;
    articleName: string;
    quantity: number;
    readyDate: string;
  }[];
  groups: SupplyGroup[];
  // Lines that would need an IO but have no supplier (no primary supplier,
  // a lego operation without one) — never written.
  withoutSupplier: { articleId: string; articleNumber: string; articleName: string; quantity: number; kind: SupplyKind; sequenceNo: number | null }[];
  // Lagerstyrda articles the order is short of, with the behovsberäkning's
  // proposals (null = not asked for — the card's hint).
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
  // The card's hint: what the action would create.
  counts: { manufacturingOrders: number; purchaseOrders: number; lines: number };
}

export interface SupplyPreviewInput {
  order: { id: string; orderNumber: string; status: string; expectedDeliveryDate: string | null };
  answer: DeliveryTimeAnswer;
  today: string;
  articles: ReadonlyMap<string, { articleNumber: string; name: string }>;
  // The primary supplier per bought article (the check's own load).
  suppliers: ReadonlyMap<string, { supplierId: string; supplierName: string; leadTimeDays: number | null; supplierDelivery?: PartnerDeliveryFields | null }>;
  delivery: { defaults: DeliveryDefaults; offDays: ReadonlySet<string> };
  // The routing's lego supplier per `${articleId}:${sequenceNo}` — what a
  // new TO snapshots.
  routingLego: ReadonlyMap<string, string | null>;
  supplierNames: ReadonlyMap<string, string>;
  // Configured rows: their TO's operations are derived, never the routing's
  // — their lego is bought from the TO card.
  configuredRowKeys: ReadonlySet<string>;
  drafts: ReadonlyMap<string, { purchase: SupplyDraft | null; subcontract: SupplyDraft | null }>;
  refills: ReadonlyMap<string, SupplyRefill[]> | null;
}

const NO_PARTNER: PartnerDeliveryFields = { deliveryWeekdays: [], deliveryDayMode: null, transitDays: null };

const byDate = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);

type SupplierOf = SupplyPreviewInput["suppliers"] extends ReadonlyMap<string, infer S> ? S : never;
type DraftsOf = SupplyPreviewInput["drafts"];

// The groups the lines go into: one per (kind, supplier), on the supplier's
// oldest open draft of that kind or a new one. `list` sorts the rows by
// date (undated last) and the groups by kind, then supplier name; a new
// draft's date is the earliest row date.
function supplyGroups(drafts: DraftsOf) {
  const groups = new Map<string, SupplyGroup>();
  return {
    of(kind: SupplyKind, supplierId: string, supplierName: string): SupplyGroup {
      const key = `${kind}:${supplierId}`;
      let group = groups.get(key);
      if (!group) {
        group = { key, kind, supplierId, supplierName, target: drafts.get(supplierId)?.[kind] ?? null, orderDate: null, lines: [] };
        groups.set(key, group);
      }
      return group;
    },
    list(): SupplyGroup[] {
      return [...groups.values()]
        .map((g) => {
          const lines = [...g.lines].sort((a, b) => byDate(a.deliveryDate, b.deliveryDate));
          return { ...g, lines, orderDate: lines.map((l) => l.deliveryDate).filter((d): d is string => d !== null).sort()[0] ?? null };
        })
        .sort((a, b) =>
          a.kind === b.kind ? a.supplierName.localeCompare(b.supplierName, "sv") || a.supplierId.localeCompare(b.supplierId) : a.kind === "purchase" ? -1 : 1
        );
    },
  };
}

// A bought line's Önskat leveransdatum: Skapa ordrar's — the latest arrival
// before the need the supplier's days allow, never before the earliest
// possible (`late` = that floor comes after the working day before the need).
function purchaseDate(needDate: string | null, supplier: SupplierOf, today: string, delivery: SupplyPreviewInput["delivery"]) {
  return suggestPurchaseDeliveryDate({
    demandDate: needDate,
    today,
    leadTimeDays: supplier.leadTimeDays,
    settings: effectiveDeliverySettings(supplier.supplierDelivery ?? NO_PARTNER, "supplier", delivery.defaults),
    offDays: delivery.offDays,
  });
}

// What the dialog showed, as the multisets the write compares under the lock.
function expectedOf(deliveryDate: string | null, orders: readonly { articleId: string; quantity: number; level: number }[], groups: readonly SupplyGroup[]): SupplyExpected {
  return {
    deliveryDate,
    orders: orders.map((o) => ({ articleId: o.articleId, quantity: o.quantity, level: o.level })),
    purchases: groups
      .filter((g) => g.kind === "purchase")
      .flatMap((g) => g.lines.map((l) => ({ articleId: l.articleId, supplierId: g.supplierId, quantity: l.quantity }))),
    lego: groups
      .filter((g) => g.kind === "subcontract")
      .flatMap((g) => g.lines.map((l) => ({ articleId: l.articleId, sequenceNo: l.sequenceNo!, supplierId: g.supplierId, quantity: l.quantity }))),
    targets: groups.map((g) => ({ supplierId: g.supplierId, kind: g.kind, purchaseOrderId: g.target?.purchaseOrderId ?? null })),
  };
}

function countsOf(manufacturingOrders: number, groups: readonly SupplyGroup[]): SupplyPreview["counts"] {
  return { manufacturingOrders, purchaseOrders: groups.length, lines: groups.reduce((n, g) => n + g.lines.length, 0) };
}

// Lagerstyrda, summed per article, with the behovsberäkning's refills.
function stockOf(
  shortages: readonly { articleId: string; articleNumber: string; type: "purchased" | "manufactured"; quantity: number }[],
  nameOf: (id: string) => string,
  refills: SupplyPreviewInput["refills"]
): SupplyPreview["stock"] {
  const stockByArticle = new Map<string, SupplyPreview["stock"][number]>();
  for (const s of shortages) {
    const entry = stockByArticle.get(s.articleId);
    if (entry) entry.shortQuantity = round4(entry.shortQuantity + s.quantity);
    else
      stockByArticle.set(s.articleId, {
        articleId: s.articleId,
        articleNumber: s.articleNumber,
        articleName: nameOf(s.articleId),
        type: s.type,
        shortQuantity: s.quantity,
        refills: refills ? (refills.get(s.articleId) ?? []) : null,
      });
  }
  return [...stockByArticle.values()];
}

export function buildSupplyPreview(input: SupplyPreviewInput): SupplyPreview {
  const { answer, today } = input;
  const nameOf = (id: string) => input.articles.get(id)?.name ?? "";
  const numberOf = (id: string, fallback = "") => input.articles.get(id)?.articleNumber ?? fallback;

  const groups = supplyGroups(input.drafts);
  const withoutSupplier: SupplyPreview["withoutSupplier"] = [];

  for (const p of answer.purchases) {
    const supplier = input.suppliers.get(p.articleId);
    if (!supplier || p.supplierId === null) {
      withoutSupplier.push({ articleId: p.articleId, articleNumber: p.articleNumber, articleName: nameOf(p.articleId), quantity: p.quantity, kind: "purchase", sequenceNo: null });
      continue;
    }
    const dated = purchaseDate(p.needDate, supplier, today, input.delivery);
    groups.of("purchase", supplier.supplierId, supplier.supplierName).lines.push({
      key: p.key,
      articleId: p.articleId,
      articleNumber: p.articleNumber,
      articleName: nameOf(p.articleId),
      quantity: p.quantity,
      needDate: p.needDate,
      deliveryDate: dated.date,
      // Late only when it arrives after the need: the check starts a batch
      // the day its material arrives (materialReady), so a critical line's
      // need IS its arrival — Skapa ordrar's "the working day before" would
      // call every one of them late.
      late: p.needDate !== null && dated.date !== null && dated.date > p.needDate,
      sequenceNo: null,
      batchKey: p.parentBatchKey,
    });
  }

  // Lego: every lego operation of a new TO (not a configured row's), dated
  // with the day the check has it back.
  const notes = new Set<string>(answer.notes);
  for (const r of answer.rows) for (const n of r.notes) notes.add(n);
  for (const batch of answer.batches) {
    const legoOps = batch.operations.filter((o) => o.returnDate !== undefined);
    if (legoOps.length === 0) continue;
    if (batch.level === 1 && input.configuredRowKeys.has(batch.rowKey)) {
      notes.add(`Lego för ${batch.articleNumber} (konfigurerad rad) beställs från tillverkningsorderns kort`);
      continue;
    }
    for (const o of legoOps) {
      const supplierId = input.routingLego.get(`${batch.articleId}:${o.sequenceNo}`) ?? null;
      if (supplierId === null) {
        withoutSupplier.push({
          articleId: batch.articleId,
          articleNumber: batch.articleNumber,
          articleName: nameOf(batch.articleId),
          quantity: batch.quantity,
          kind: "subcontract",
          sequenceNo: o.sequenceNo,
        });
        continue;
      }
      groups.of("subcontract", supplierId, input.supplierNames.get(supplierId) ?? "").lines.push({
        key: `${batch.key}:op${o.sequenceNo}`,
        articleId: batch.articleId,
        articleNumber: batch.articleNumber,
        articleName: nameOf(batch.articleId),
        quantity: batch.quantity,
        needDate: null,
        deliveryDate: o.returnDate ?? null,
        late: false,
        sequenceNo: o.sequenceNo,
        batchKey: batch.key,
      });
    }
  }

  const groupList = groups.list();

  const rows: SupplyPreview["rows"] = answer.rows.map((r) => {
    const supply: SupplyPreview["rows"][number]["supply"] = answer.batches.some((b) => b.level === 1 && b.rowKey === r.key)
      ? "make"
      : answer.purchases.some((p) => p.level === 1 && p.rowKey === r.key)
        ? "buy"
        : answer.stockShortages.some((s) => s.rowKey === r.key && s.articleId === r.articleId)
          ? "stock"
          : r.readyDate === null
            ? "none"
            : "covered";
    return {
      rowKey: r.key,
      articleId: r.articleId,
      articleNumber: r.articleNumber,
      articleName: nameOf(r.articleId),
      quantity: r.quantity,
      readyDate: r.readyDate,
      supply,
    };
  });

  const manufacture = answer.batches.map((b) => ({
    key: b.key,
    rowKey: b.rowKey,
    level: b.level,
    articleId: b.articleId,
    articleNumber: b.articleNumber || numberOf(b.articleId),
    articleName: nameOf(b.articleId),
    quantity: b.quantity,
    readyDate: b.readyDate,
  }));

  const expected = expectedOf(answer.deliveryDate, answer.batches, groupList);

  return {
    salesOrderId: input.order.id,
    orderNumber: input.order.orderNumber,
    orderStatus: input.order.status,
    promisedDeliveryDate: input.order.expectedDeliveryDate,
    deliveryDate: answer.deliveryDate,
    shipDate: answer.shipDate,
    usesAlternatives: answer.usesAlternatives,
    promise: answer.promise ?? null,
    wish: answer.wish ?? null,
    rows,
    manufacture,
    groups: groupList,
    withoutSupplier,
    stock: stockOf(answer.stockShortages, nameOf, input.refills),
    notes: [...notes],
    expected,
    counts: countsOf(manufacture.length, groupList),
  };
}

// --- The TO card (etapp 2) ----------------------------------------------------

// A routing operation of a new TO's article (routingsForArticles: what the
// TO snapshots, Kalkyl rows left out).
export interface SupplyRoutingOperation {
  articleId: string;
  sequenceNo: number;
  workCenterId: string;
  setupTime: number;
  runTimePerUnit: number;
  subcontractSupplierId: string | null;
}

// One of the TO's own pending lego operations with what is not yet bought
// (orderQuantity − orderedQuantity, the behovsberäkning's lego rule) and its
// return date (Skapa ordrar's legoReturnDates).
export interface SupplyParentLego {
  sequenceNo: number;
  supplierId: string | null;
  quantity: number;
  returnDate: string | null;
  late: boolean;
}

export interface ManufacturingSupplyPreview {
  manufacturingOrderId: string;
  orderNumber: string;
  orderStatus: string;
  articleNumber: string;
  // The semi-finished TOs, children listed under their parent (level).
  manufacture: MissingOrderRow[];
  groups: SupplyGroup[];
  withoutSupplier: SupplyPreview["withoutSupplier"];
  stock: SupplyPreview["stock"];
  notes: string[];
  expected: SupplyExpected;
  counts: SupplyPreview["counts"];
}

export interface ManufacturingSupplyInput {
  order: { id: string; orderNumber: string; status: string; articleId: string; articleNumber: string; articleName: string };
  // missing-components.ts in buy mode.
  plan: MissingComponentsPreview;
  today: string;
  articles: ReadonlyMap<string, { articleNumber: string; name: string }>;
  suppliers: SupplyPreviewInput["suppliers"];
  delivery: SupplyPreviewInput["delivery"];
  // The new TOs' routings, and the lead-time rules their lego is dated with.
  routings: readonly SupplyRoutingOperation[];
  lead: {
    resourceOf: (workCenterId: string) => LeadTimeResource | null;
    orderLeadTimeDaysOf: (workCenterId: string) => number | null;
    queueDays: number;
  };
  parentLego: readonly SupplyParentLego[];
  supplierNames: ReadonlyMap<string, string>;
  drafts: DraftsOf;
  refills: SupplyPreviewInput["refills"];
}

export function buildManufacturingSupplyPreview(input: ManufacturingSupplyInput): ManufacturingSupplyPreview {
  const { plan, today } = input;
  const offDays = input.delivery.offDays;
  const nameOf = (id: string) => input.articles.get(id)?.name ?? "";
  const groups = supplyGroups(input.drafts);
  const withoutSupplier: SupplyPreview["withoutSupplier"] = [];

  // Bought: the walk's purchases, dated as Skapa ordrar dates a proposal —
  // the need is a TO's start, the goods are due the working day before.
  for (const p of plan.purchases) {
    const supplier = input.suppliers.get(p.articleId);
    if (!supplier) {
      withoutSupplier.push({ articleId: p.articleId, articleNumber: p.articleNumber, articleName: p.articleName, quantity: p.quantity, kind: "purchase", sequenceNo: null });
      continue;
    }
    const dated = purchaseDate(p.needDate, supplier, today, input.delivery);
    groups.of("purchase", supplier.supplierId, supplier.supplierName).lines.push({
      key: p.key,
      articleId: p.articleId,
      articleNumber: p.articleNumber,
      articleName: p.articleName,
      quantity: p.quantity,
      needDate: p.needDate,
      deliveryDate: dated.date,
      late: dated.late,
      sequenceNo: null,
      // The new TO it is material for (null = the TO itself).
      batchKey: p.parentKey,
    });
  }

  const lego = (
    line: Omit<SupplyLine, "needDate" | "deliveryDate" | "late"> & { returnDate: string | null; late: boolean },
    supplierId: string | null
  ) => {
    const { returnDate, ...rest } = line;
    if (supplierId === null) {
      withoutSupplier.push({ articleId: line.articleId, articleNumber: line.articleNumber, articleName: line.articleName, quantity: line.quantity, kind: "subcontract", sequenceNo: line.sequenceNo });
      return;
    }
    groups.of("subcontract", supplierId, input.supplierNames.get(supplierId) ?? "").lines.push({ ...rest, needDate: null, deliveryDate: returnDate });
  };

  // Lego on the TO itself: its pending operations not yet bought.
  for (const op of input.parentLego) {
    if (op.quantity <= 0) continue;
    lego(
      {
        key: `${input.order.id}:op${op.sequenceNo}`,
        articleId: input.order.articleId,
        articleNumber: input.order.articleNumber,
        articleName: input.order.articleName,
        quantity: op.quantity,
        sequenceNo: op.sequenceNo,
        batchKey: null,
        returnDate: op.returnDate,
        late: op.late,
      },
      op.supplierId
    );
  }

  // Lego on the new TOs: every lego operation of the routing the TO will
  // snapshot, dated backward from its färdigdatum through the operations
  // after it (legoOperationDates) and floored at the earliest return when
  // ordered today (legoReturnDate) — Skapa ordrar's lego rule.
  const routingOf = new Map<string, SupplyRoutingOperation[]>();
  for (const r of input.routings) {
    const list = routingOf.get(r.articleId);
    if (list) list.push(r);
    else routingOf.set(r.articleId, [r]);
  }
  for (const o of plan.orders) {
    const ops = [...(routingOf.get(o.articleId) ?? [])].sort((a, b) => a.sequenceNo - b.sequenceNo);
    for (const op of ops) {
      const resource = input.lead.resourceOf(op.workCenterId);
      if (resource?.type !== "subcontract") continue;
      const finish = legoOperationDates({
        dueDate: o.dueDate,
        fallbackStart: null,
        lego: resource,
        after: ops
          .filter((a) => a.sequenceNo > op.sequenceNo)
          .map((a) => ({ minutes: routingOperationMinutes(a, o.quantity), resource: input.lead.resourceOf(a.workCenterId) })),
        queueDays: input.lead.queueDays,
        offDays,
      }).finishDate;
      const back = legoReturnDate({ finishDate: finish, today, lego: resource, orderLeadTimeDays: input.lead.orderLeadTimeDaysOf(op.workCenterId), offDays });
      lego(
        {
          key: `${o.key}:op${op.sequenceNo}`,
          articleId: o.articleId,
          articleNumber: o.articleNumber,
          articleName: o.articleName,
          quantity: o.quantity,
          sequenceNo: op.sequenceNo,
          batchKey: o.key,
          returnDate: back.date,
          late: back.late,
        },
        op.subcontractSupplierId
      );
    }
  }

  const groupList = groups.list();
  return {
    manufacturingOrderId: input.order.id,
    orderNumber: input.order.orderNumber,
    orderStatus: input.order.status,
    articleNumber: input.order.articleNumber,
    manufacture: plan.orders,
    groups: groupList,
    withoutSupplier,
    stock: stockOf(plan.stockShortages, nameOf, input.refills),
    notes: plan.notes,
    expected: expectedOf(null, plan.orders, groupList),
    counts: countsOf(plan.orders.length, groupList),
  };
}

// The dialog's `expected` against the one computed under the lock: the
// delivery date and every multiset equal (quantities at four decimals).
export function sameSupplyExpected(a: SupplyExpected, b: SupplyExpected): boolean {
  if (a.deliveryDate !== b.deliveryDate) return false;
  const q = (n: number) => round4(n).toFixed(4);
  const same = (x: string[], y: string[]) => {
    if (x.length !== y.length) return false;
    const xs = [...x].sort();
    const ys = [...y].sort();
    return xs.every((k, i) => k === ys[i]);
  };
  return (
    same(
      a.orders.map((o) => `${o.level}:${o.articleId}:${q(o.quantity)}`),
      b.orders.map((o) => `${o.level}:${o.articleId}:${q(o.quantity)}`)
    ) &&
    same(
      a.purchases.map((p) => `${p.supplierId}:${p.articleId}:${q(p.quantity)}`),
      b.purchases.map((p) => `${p.supplierId}:${p.articleId}:${q(p.quantity)}`)
    ) &&
    same(
      a.lego.map((l) => `${l.supplierId}:${l.articleId}:${l.sequenceNo}:${q(l.quantity)}`),
      b.lego.map((l) => `${l.supplierId}:${l.articleId}:${l.sequenceNo}:${q(l.quantity)}`)
    ) &&
    same(
      a.targets.map((t) => `${t.kind}:${t.supplierId}:${t.purchaseOrderId ?? "new"}`),
      b.targets.map((t) => `${t.kind}:${t.supplierId}:${t.purchaseOrderId ?? "new"}`)
    )
  );
}

export function nothingToSupply(preview: { manufacture: readonly unknown[]; groups: readonly SupplyGroup[] }): boolean {
  return preview.manufacture.length === 0 && preview.groups.length === 0;
}
