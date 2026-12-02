import { describe, expect, it } from "vitest";
import {
  followUpChoiceProblem,
  followUpExpected,
  followUpReductions,
  followUpReplans,
  purchaseRowOwners,
  sameFollowUpExpected,
  type FollowUpOrder,
  type FollowUpPurchaseRow,
  type FollowUpRow,
  type LinkedOrderFacts,
} from "../src/modules/planning/service/sales-follow-up.js";
import { quantityAllowed, reduceMinimum } from "../src/modules/manufacturing/repository/order-follow-up.js";

// Kundorderns ändringar följer med (KO → TO → inköp etapp 5) — the pure
// rules: what Antal ner suggests, when a new date suggests Planera om
// strukturen, what an IO row is bought for, and which choices may be
// carried out. sales-follow-up.integration.test.ts runs them on the app.

function row(partial: Partial<FollowUpRow> = {}): FollowUpRow {
  return {
    rowId: "r1",
    articleId: "a",
    articleNumber: "1001",
    articleName: "Diskbänk",
    quantityOrdered: 10,
    quantityDelivered: 0,
    promisedDate: "2026-12-11",
    shipDate: "2026-12-10",
    linkedQuantity: 10,
    ...partial,
  };
}

function linked(partial: Partial<LinkedOrderFacts> = {}): LinkedOrderFacts {
  return {
    manufacturingOrderId: "mo1",
    orderNumber: "PO-1041",
    articleNumber: "1001",
    status: "released",
    quantity: 10,
    received: 0,
    dueDate: "2026-12-04",
    salesOrderRowId: "r1",
    minimum: 0,
    aboveReceived: false,
    cancellable: true,
    ...partial,
  };
}

describe("Minska antal — the floor", () => {
  it("is what an operation reported OK, or above what is received", () => {
    expect(reduceMinimum(4, 0)).toEqual({ minimum: 4, aboveReceived: false });
    expect(reduceMinimum(4, 6)).toEqual({ minimum: 6, aboveReceived: true });
    expect(reduceMinimum(6, 6)).toEqual({ minimum: 6, aboveReceived: true });
    expect(reduceMinimum(0, 0)).toEqual({ minimum: 0, aboveReceived: false });
    expect(quantityAllowed(4, reduceMinimum(4, 0))).toBe(true);
    expect(quantityAllowed(3.9999, reduceMinimum(4, 0))).toBe(false);
    expect(quantityAllowed(6, reduceMinimum(0, 6))).toBe(false);
    expect(quantityAllowed(6.5, reduceMinimum(0, 6))).toBe(true);
  });
});

describe("Antal ner — the reductions", () => {
  it("takes the excess off the linked TO", () => {
    const reductions = followUpReductions([row({ quantityOrdered: 6 })], [linked()]);
    expect(reductions).toEqual([
      { rowId: "r1", manufacturingOrderId: "mo1", orderNumber: "PO-1041", quantity: 10, minimum: 0, aboveReceived: false, action: "reduce", suggestedQuantity: 6 },
    ]);
  });

  it("takes the newest TO first and cancels a TO the excess swallows", () => {
    const reductions = followUpReductions(
      [row({ quantityOrdered: 3, linkedQuantity: 10 })],
      [linked({ manufacturingOrderId: "old", orderNumber: "PO-998", quantity: 5 }), linked({ manufacturingOrderId: "new", orderNumber: "PO-1002", quantity: 5 })]
    );
    expect(reductions.map((r) => [r.orderNumber, r.action, r.suggestedQuantity])).toEqual([
      ["PO-1002", "cancel", 0],
      ["PO-998", "reduce", 3],
    ]);
  });

  it("never goes below what is reported, and never to what is received", () => {
    // Reported OK 8 on the TO: only 2 of the 4 come off.
    expect(followUpReductions([row({ quantityOrdered: 6 })], [linked({ ...reduceMinimum(8, 0) })]).map((r) => r.suggestedQuantity)).toEqual([8]);
    // Reported 10 — nothing can come off, nothing is suggested.
    expect(followUpReductions([row({ quantityOrdered: 6 })], [linked({ ...reduceMinimum(10, 0) })])).toEqual([]);
    // 7 received: 6 would be below it — nothing (Slutför order is the way).
    expect(followUpReductions([row({ quantityOrdered: 6 })], [linked({ received: 7, ...reduceMinimum(0, 7) })])).toEqual([]);
    // 4 received: down to 6 is above it.
    expect(followUpReductions([row({ quantityOrdered: 6 })], [linked({ received: 4, ...reduceMinimum(0, 4) })]).map((r) => r.suggestedQuantity)).toEqual([6]);
    // A TO the excess swallows that cannot be cancelled is not reduced to 0.
    expect(followUpReductions([row({ quantityOrdered: 0.5, linkedQuantity: 10 })], [linked({ cancellable: false, ...reduceMinimum(2, 0) })]).map((r) => [r.action, r.suggestedQuantity])).toEqual([["reduce", 2]]);
  });

  it("counts a done TO but never touches it; nothing when the TOs make no more than the row", () => {
    const reductions = followUpReductions(
      [row({ quantityOrdered: 6, linkedQuantity: 10 })],
      [linked({ manufacturingOrderId: "done", orderNumber: "PO-1100", status: "done", quantity: 5 }), linked({ quantity: 5 })]
    );
    expect(reductions.map((r) => [r.orderNumber, r.suggestedQuantity])).toEqual([["PO-1041", 1]]);
    expect(followUpReductions([row({ quantityOrdered: 10 })], [linked()])).toEqual([]);
    expect(followUpReductions([row({ quantityOrdered: 12 })], [linked()])).toEqual([]);
  });
});

describe("Nytt leveransdatum — the replans", () => {
  it("suggests Planera om strukturen for a released/in-progress TO not due on the row's ship date", () => {
    expect(followUpReplans([row()], [linked()])).toEqual([
      { rowId: "r1", manufacturingOrderId: "mo1", orderNumber: "PO-1041", articleNumber: "1001", dueDate: "2026-12-04", shipDate: "2026-12-10" },
    ]);
    expect(followUpReplans([row()], [linked({ dueDate: null })]).map((r) => r.dueDate)).toEqual([null]);
    expect(followUpReplans([row()], [linked({ dueDate: "2026-12-10" })])).toEqual([]);
    expect(followUpReplans([row()], [linked({ status: "done" }), linked({ status: "planned" }), linked({ status: "cancelled" })])).toEqual([]);
    expect(followUpReplans([row({ shipDate: null })], [linked()])).toEqual([]);
  });
});

describe("What an IO row is bought for", () => {
  it("splits the owners into the tree's TOs, the rows in scope and anything else", () => {
    const tree = new Set(["mo1", "mo2"]);
    const rows = new Set(["r1"]);
    expect(
      purchaseRowOwners(
        [
          { kind: "order", id: "mo2" },
          { kind: "order", id: "mo1" },
          { kind: "row", id: "r1" },
          { kind: "order", id: "mo1" },
        ],
        tree,
        rows
      )
    ).toEqual({ forOrderIds: ["mo1", "mo2"], forRowIds: ["r1"], shared: false });
    expect(purchaseRowOwners([{ kind: "order", id: "elsewhere" }], tree, rows).shared).toBe(true);
    expect(purchaseRowOwners([{ kind: "row", id: "r2" }], tree, rows).shared).toBe(true);
    expect(purchaseRowOwners([{ kind: "other", id: null }], tree, rows).shared).toBe(true);
  });
});

function order(partial: Partial<FollowUpOrder>): FollowUpOrder {
  return {
    manufacturingOrderId: "mo1",
    orderNumber: "PO-1041",
    articleNumber: "1001",
    articleName: "Diskbänk",
    status: "released",
    quantity: 10,
    received: 0,
    dueDate: null,
    level: 0,
    parentOrderId: null,
    salesOrderRowId: "r1",
    exclusive: true,
    cancellable: true,
    cancelBlock: null,
    ...partial,
  };
}

function purchase(partial: Partial<FollowUpPurchaseRow>): FollowUpPurchaseRow {
  return {
    purchaseOrderId: "io",
    orderNumber: "IO-88",
    status: "draft",
    rowId: "pr1",
    articleNumber: "50-2003",
    articleName: "Plåt",
    quantity: 8,
    received: 0,
    arrivalDate: null,
    lego: false,
    forOrderIds: ["mo2"],
    forRowIds: [],
    shared: false,
    removable: true,
    ...partial,
  };
}

describe("The choice", () => {
  const followUp = {
    orders: [
      order({}),
      order({ manufacturingOrderId: "mo2", orderNumber: "PO-1050", level: 1, parentOrderId: "mo1", salesOrderRowId: null }),
      order({ manufacturingOrderId: "mo3", orderNumber: "PO-1051", level: 1, parentOrderId: "mo1", salesOrderRowId: null, exclusive: false }),
      order({ manufacturingOrderId: "mo4", orderNumber: "PO-1060", cancellable: false, cancelBlock: "has_reports", salesOrderRowId: "r1" }),
    ],
    purchaseRows: [
      purchase({}),
      purchase({ rowId: "pr2", forOrderIds: [], forRowIds: ["r1"] }),
      purchase({ rowId: "pr3", status: "sent", removable: false }),
    ],
  };
  const choice = (cancelOrderIds: string[], removePurchaseRowIds: string[] = []) => ({ removedRowIds: ["r1"], cancelOrderIds, removePurchaseRowIds });

  it("cancels the linked TO and its exclusive halvfabrikat, removes the rows bought for them", () => {
    expect(followUpChoiceProblem(followUp, choice(["mo1", "mo2"], ["pr1", "pr2"]))).toBeNull();
    expect(followUpChoiceProblem(followUp, choice([]))).toBeNull();
  });

  it("refuses a halvfabrikat without its parent, a shared one, a blocked TO and an unknown one", () => {
    expect(followUpChoiceProblem(followUp, choice(["mo2"]))).toContain("PO-1050");
    expect(followUpChoiceProblem(followUp, choice(["mo1", "mo3"]))).toContain("PO-1051");
    expect(followUpChoiceProblem(followUp, choice(["mo4"]))).toContain("PO-1060");
    expect(followUpChoiceProblem(followUp, choice(["nope"]))).not.toBeNull();
  });

  it("refuses an IO row still needed or not removable", () => {
    expect(followUpChoiceProblem(followUp, choice(["mo1"], ["pr1"]))).toContain("still needed");
    expect(followUpChoiceProblem(followUp, { removedRowIds: [], cancelOrderIds: [], removePurchaseRowIds: ["pr2"] })).toContain("still needed");
    expect(followUpChoiceProblem(followUp, choice(["mo1", "mo2"], ["pr3"]))).toContain("cannot be removed");
    expect(followUpChoiceProblem(followUp, choice([], ["nope"]))).not.toBeNull();
  });

  it("expected is the listed ids, compared as sets", () => {
    const expected = followUpExpected(followUp.orders, followUp.purchaseRows);
    expect(expected).toEqual({ orderIds: ["mo1", "mo2", "mo3", "mo4"], purchaseRowIds: ["pr1", "pr2", "pr3"] });
    expect(sameFollowUpExpected(expected, { orderIds: ["mo4", "mo3", "mo2", "mo1"], purchaseRowIds: ["pr3", "pr2", "pr1"] })).toBe(true);
    expect(sameFollowUpExpected(expected, { orderIds: ["mo1"], purchaseRowIds: ["pr3", "pr2", "pr1"] })).toBe(false);
  });
});
