import { describe, expect, it } from "vitest";
import { buildArticleOverview, type ArticleOverviewInput } from "../src/modules/planning/service/article-overview.js";
import { pegOverview } from "../src/modules/planning/service/pegging.js";
import { endsStep, legoRowCoverage, purchaseRowCoverage, uniqueEnds } from "../src/modules/planning/service/purchase-coverage.js";

// Pure tests — no database. Till på inköpsordern (KO → TO → inköp, etapp 3):
// what an IO row covers is its supply's allocations in the pegging, a lego
// row its own operation, and the walk up from a TO ends in kundordrar or stock.

const TODAY = "2030-03-04"; // Monday
const NO_HOLIDAYS = new Set<string>();

function overview(articleId: string, partial: Partial<ArticleOverviewInput>) {
  return buildArticleOverview({
    article: {
      articleId,
      articleNumber: articleId.toUpperCase(),
      name: `Artikel ${articleId}`,
      type: "purchased",
      isPhantom: false,
      active: true,
      unitCode: "st",
      reorderPoint: null,
      orderQuantity: null,
      rounding: null,
    },
    onHand: 0,
    salesRows: [],
    purchaseRows: [],
    manufacturingOrders: [],
    materialRows: [],
    plannedMos: [],
    bomEdges: [],
    phantomIds: [],
    primarySupplier: null,
    ...partial,
  });
}

const po = (rowId: string, date: string | null, quantity: number) => ({
  rowId,
  purchaseOrderId: `po-${rowId}`,
  orderNumber: `IO-${rowId}`,
  orderStatus: "confirmed" as const,
  supplierName: "Lev",
  expectedDeliveryDate: date,
  quantityOrdered: quantity,
  quantityReceived: 0,
});
const material = (rowId: string, moId: string, needDate: string | null, quantity: number, parentArticleId = `art-${moId}`) => ({
  rowId,
  moId,
  orderNumber: `TO-${moId}`,
  orderStatus: "released" as const,
  dueDate: needDate,
  needDate,
  parentArticleId,
  parentArticleNumber: "2210",
  parentArticleName: "Underrede",
  quantityPlanned: quantity,
  quantityConsumed: 0,
});
const sales = (rowId: string, date: string | null, quantity: number) => ({
  rowId,
  salesOrderId: `so-${rowId}`,
  orderNumber: `KO-${rowId}`,
  orderStatus: "confirmed" as const,
  customerName: "Kund AB",
  expectedDeliveryDate: date,
  quantityOrdered: quantity,
  quantityDelivered: 0,
});
const mo = (moId: string, dueDate: string | null, quantity: number) => ({ moId, orderNumber: `TO-${moId}`, status: "released" as const, dueDate, quantity });
const peg = (o: ReturnType<typeof overview>) => pegOverview(o, { today: TODAY, readyDates: new Map(), offDays: NO_HOLIDAYS });

describe("purchaseRowCoverage", () => {
  it("the row's allocations become its targets — a TO's material and a kundorder directly — and the rest stock", () => {
    const p = peg(
      overview("plat", {
        purchaseRows: [po("r1", "2030-03-06", 30)],
        materialRows: [material("m1", "to1", "2030-03-05", 10)],
        salesRows: [sales("s1", "2030-03-12", 15)],
      })
    );
    const row = purchaseRowCoverage(p, { rowId: "r1", arrivalDate: "2030-03-06", quantity: 30 });
    expect(row.targets.map((t) => [t.kind, t.documentNumber, t.quantity, t.needDate, t.late, t.daysLate])).toEqual([
      ["manufacturing_order", "TO-to1", 10, "2030-03-05", true, 1],
      ["sales_order", "KO-s1", 15, "2030-03-12", false, 0],
    ]);
    expect(row.targets[0]!.articleId).toBe("art-to1");
    expect(row.targets[0]!.partner).toBe("2210 — Underrede");
    expect(row.targets[1]!.salesOrderRowId).toBe("s1");
    expect(row.surplus).toBe(5);
    expect([row.late, row.daysLate]).toEqual([true, 1]);
  });

  it("an earlier supply covers the earlier demand first (the same FIFO as Täcks av)", () => {
    const p = peg(
      overview("plat", {
        onHand: 4,
        purchaseRows: [po("r1", "2030-03-10", 10)],
        materialRows: [material("m1", "to1", "2030-03-05", 4), material("m2", "to2", "2030-03-11", 6)],
      })
    );
    const row = purchaseRowCoverage(p, { rowId: "r1", arrivalDate: "2030-03-10", quantity: 10 });
    expect(row.targets.map((t) => [t.documentNumber, t.quantity, t.late])).toEqual([["TO-to2", 6, false]]);
    expect(row.surplus).toBe(4);
    expect(row.late).toBe(false);
  });

  it("a row the pegging does not carry covers nothing; an undated row against a dated need is undated, not late", () => {
    expect(purchaseRowCoverage(undefined, { rowId: "x", arrivalDate: null, quantity: 3 })).toMatchObject({ targets: [], surplus: 0, late: false });
    const p = peg(overview("plat", { purchaseRows: [po("r1", null, 5)], materialRows: [material("m1", "to1", "2030-03-05", 5)] }));
    const row = purchaseRowCoverage(p, { rowId: "r1", arrivalDate: null, quantity: 5 });
    expect(row.targets.map((t) => [t.undated, t.late])).toEqual([[true, false]]);
  });

  it("a negative balance is a stock target today", () => {
    const p = peg(overview("plat", { onHand: -2, purchaseRows: [po("r1", "2030-03-06", 5)] }));
    const row = purchaseRowCoverage(p, { rowId: "r1", arrivalDate: "2030-03-06", quantity: 5 });
    expect(row.targets.map((t) => [t.kind, t.quantity, t.needDate, t.late])).toEqual([["stock", 2, TODAY, true]]);
    expect(row.surplus).toBe(3);
  });
});

describe("legoRowCoverage", () => {
  const lego = {
    rowId: "l1",
    quantity: 5,
    manufacturingOrderId: "to1",
    orderNumber: "TO-1050",
    articleId: "h",
    articleLabel: "H — Underrede",
    sequenceNo: 20,
  };
  it("its own TO operation, late in working days when it comes back after the need", () => {
    const row = legoRowCoverage({ ...lego, arrivalDate: "2030-03-11" }, "2030-03-07", TODAY, NO_HOLIDAYS);
    expect(row.targets).toHaveLength(1);
    expect(row.targets[0]).toMatchObject({
      kind: "manufacturing_order",
      documentId: "to1",
      documentNumber: "TO-1050",
      operationSequenceNo: 20,
      needDate: "2030-03-07",
      late: true,
      daysLate: 2, // Thu → Fri, Mon
    });
    expect([row.late, row.daysLate, row.surplus]).toEqual([true, 2, 0]);
  });
  it("a passed arrival is today at the earliest; no need date is never late", () => {
    expect(legoRowCoverage({ ...lego, arrivalDate: "2030-03-01" }, "2030-03-04", TODAY, NO_HOLIDAYS).late).toBe(false);
    expect(legoRowCoverage({ ...lego, arrivalDate: "2030-03-01" }, "2030-03-03", TODAY, NO_HOLIDAYS).late).toBe(true);
    expect(legoRowCoverage({ ...lego, arrivalDate: "2030-03-20" }, null, TODAY, NO_HOLIDAYS).late).toBe(false);
  });
});

describe("endsStep / uniqueEnds", () => {
  it("a TO's own supply: kundorder ends, a parent TO is the next level, a surplus ends in stock", () => {
    const h = peg(
      overview("h", {
        manufacturingOrders: [mo("to1", "2030-03-08", 12)],
        materialRows: [material("m1", "top", "2030-03-09", 5, "p")],
        salesRows: [sales("s1", "2030-03-12", 4)],
      })
    );
    const step = endsStep([{ manufacturingOrderId: "to1", articleId: "h" }], new Map([["h", h]]));
    const out = step.get("to1")!;
    expect(out.parents).toEqual([{ manufacturingOrderId: "top", articleId: "p" }]);
    expect(out.ends.map((e) => [e.kind, e.orderNumber, e.salesOrderRowId])).toEqual([
      ["sales_order", "KO-s1", "s1"],
      ["stock", null, null],
    ]);
  });
  it("a TO its pegging does not carry ends nowhere", () => {
    expect(endsStep([{ manufacturingOrderId: "gone", articleId: "h" }], new Map()).get("gone")).toEqual({ ends: [], parents: [] });
  });
  it("one end per kundorder row and stock once, kundordrar first in number order", () => {
    const so = (n: string, row: string) => ({ kind: "sales_order" as const, salesOrderId: n, orderNumber: n, customer: "K", salesOrderRowId: row, promisedDate: null });
    const stock = { kind: "stock" as const, salesOrderId: null, orderNumber: null, customer: null, salesOrderRowId: null, promisedDate: null };
    expect(uniqueEnds([stock, so("KO-10", "b"), so("KO-9", "a"), stock, so("KO-9", "a")]).map((e) => e.orderNumber)).toEqual(["KO-9", "KO-10", null]);
  });
});

describe("the alert Inköp som kommer för sent för behovet — its row text", () => {
  it("rows, working days late and the earliest need; 'upp till' and 'från' only with several rows", async () => {
    const { needLateText } = await import("../src/modules/alerts/service/alerts.service.js");
    expect(needLateText({ lateRows: 1, daysLate: 3, earliestNeed: "2030-03-05" })).toBe("1 rad · 3 arbetsdagar för sent · behövs 2030-03-05");
    expect(needLateText({ lateRows: 2, daysLate: 1, earliestNeed: "2030-03-05" })).toBe("2 rader · upp till 1 arbetsdag för sent · behövs från 2030-03-05");
    expect(needLateText({ lateRows: 1, daysLate: 0, earliestNeed: null })).toBe("1 rad · för sent");
  });
});
