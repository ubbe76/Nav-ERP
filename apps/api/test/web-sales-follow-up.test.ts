import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// The web's own file (the web cannot import @navet/shared).
import * as web from "../../web/lib/salesFollowUp.js";
import type { FollowUpOrder, FollowUpPurchaseRow, SalesFollowUp } from "../../web/lib/salesFollowUp.js";
import type { SalesFollowUp as ApiFollowUp } from "../src/modules/planning/service/sales-follow-up.js";
import type { ApplySalesFollowUpResult as ApiApplyResult } from "../src/modules/planning/service/planning.service.js";

// Kundorderns ändringar följer med (KO → TO → inköp etapp 5): the web words
// the API's follow-up and keeps the user's choice consistent with the API's
// own check (sales-follow-up.test.ts has the rules, the integration test the
// app) — plus where the card asks.

const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../web/${path}`, import.meta.url)), "utf8");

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

const followUp: SalesFollowUp = {
  salesOrderId: "ko",
  orderNumber: "KO-1234",
  orderStatus: "in_production",
  rowId: "r1",
  rows: [],
  reductions: [],
  replans: [],
  orders: [
    order({}),
    order({ manufacturingOrderId: "mo2", orderNumber: "PO-1050", articleNumber: "2210", articleName: "Underrede", level: 1, parentOrderId: "mo1", salesOrderRowId: null }),
    order({ manufacturingOrderId: "mo3", orderNumber: "PO-1051", level: 1, parentOrderId: "mo1", salesOrderRowId: null, exclusive: false }),
  ],
  purchaseRows: [purchase({}), purchase({ rowId: "pr2", forOrderIds: ["mo1"], lego: true, articleNumber: "1001", articleName: "Diskbänk" }), purchase({ rowId: "pr3", status: "sent", removable: false })],
  expected: { orderIds: ["mo1", "mo2", "mo3"], purchaseRowIds: ["pr1", "pr2", "pr3"] },
};
const remove = { action: "remove_row" as const, rowId: "r1" };
const all = { cancelOrders: true, removePurchaseRows: true };

describe("the follow-up — the words", () => {
  it("the web's types are the API's answers", () => {
    const fromApi = (f: ApiFollowUp): SalesFollowUp => f;
    const resultFromApi = (r: ApiApplyResult): web.ApplySalesFollowUpResult => r;
    expect([fromApi, resultFromApi].every((f) => typeof f === "function")).toBe(true);
  });

  it("names a TO, an IO row and why something stays", () => {
    expect(web.orderLine(followUp.orders[1]!)).toBe("PO-1050 · 2210 Underrede · 10 st · Frisläppt");
    expect(web.purchaseLine(followUp.purchaseRows[1]!)).toBe("IO-88 · Lego för 1001 Diskbänk · 8 st · Utkast");
    expect(web.orderNote(order({ cancellable: false, cancelBlock: "has_reports" }), "remove_row")).toContain("har rapporteringar");
    expect(web.orderNote(order({ status: "cancelled", cancellable: false, cancelBlock: "status" }), "remove_row")).toBe("kopplingen till raden tas bort");
    expect(web.orderNote(order({ status: "done", cancellable: false, cancelBlock: "status" }), "cancel_order")).toBe("klar — står kvar");
    expect(web.purchaseNote(followUp.purchaseRows[2]!)).toBe("redan skickad till leverantören — kontakta leverantören");
    expect(web.purchaseNote(purchase({ removable: false, shared: true }))).toBe("köps också till annat behov — står kvar");
    expect(web.quantityText(2.5)).toBe("2,5 st");
  });

  it("the reductions and replans", () => {
    const r = { rowId: "r1", manufacturingOrderId: "mo1", orderNumber: "PO-1041", quantity: 10, minimum: 0, aboveReceived: false, action: "reduce" as const, suggestedQuantity: 6 };
    expect(web.reductionLine(r)).toBe("PO-1041 · 10 st → 6 st");
    expect(web.reductionLine({ ...r, action: "cancel", suggestedQuantity: 0 })).toBe("PO-1041 · 10 st — makuleras (behövs inte längre)");
    expect(web.reductionMinimumText(r)).toBeNull();
    expect(web.reductionMinimumText({ ...r, minimum: 4 })).toBe("Minst 4 st (redan rapporterat)");
    expect(web.reductionMinimumText({ ...r, minimum: 4, aboveReceived: true })).toBe("Mer än 4 st (redan inlevererat)");
    expect(web.replanLine({ rowId: "r1", manufacturingOrderId: "mo1", orderNumber: "PO-1041", articleNumber: "1001", dueDate: "2026-12-04", shipDate: "2026-12-10" })).toBe(
      "PO-1041 (1001) har färdigdatum 2026-12-04 — raden ska lämna oss 2026-12-10"
    );
  });
});

describe("the follow-up — the choice", () => {
  it("opens with everything that can go: the TO, its exclusive halvfabrikat and the IO rows bought for them", () => {
    const choice = web.initialChoice(followUp, remove, all);
    expect([...choice.cancel].sort()).toEqual(["mo1", "mo2"]);
    expect([...choice.remove].sort()).toEqual(["pr1", "pr2"]);
    expect(web.choiceSummary(followUp, remove, choice)).toBe("Raden tas bort, 2 tillverkningsordrar makuleras och 2 inköpsrader tas bort.");
  });

  it("only what the user may change", () => {
    const seller = web.initialChoice(followUp, remove, { cancelOrders: false, removePurchaseRows: false });
    expect([seller.cancel.size, seller.remove.size]).toEqual([0, 0]);
    expect(web.choiceSummary(followUp, remove, seller)).toBe("Raden tas bort. Tillverkningsordern som står kvar tillverkas till lager.");
    // Inköp without Tillverkning: the rows for the TOs are still needed.
    expect(web.initialChoice(followUp, remove, { cancelOrders: false, removePurchaseRows: true }).remove.size).toBe(0);
  });

  it("unticking a TO lets go of its halvfabrikat and the rows bought for them", () => {
    const choice = web.toggleCancel(followUp, remove, web.initialChoice(followUp, remove, all), "mo1", false);
    expect([choice.cancel.size, choice.remove.size]).toEqual([0, 0]);
    const keepHalf = web.toggleCancel(followUp, remove, web.initialChoice(followUp, remove, all), "mo2", false);
    expect([...keepHalf.cancel]).toEqual(["mo1"]);
    expect([...keepHalf.remove]).toEqual(["pr2"]);
    expect(web.canCancel(followUp.orders[2]!, new Set(["mo1"]))).toBe(false);
    expect(web.canRemove(followUp.purchaseRows[0]!, new Set(["mo1"]), ["r1"])).toBe(false);
  });

  it("the body sends the shown follow-up's expected unchanged", () => {
    const choice = web.initialChoice(followUp, remove, all);
    expect(web.followUpPayload(followUp, remove, choice, false)).toEqual({
      action: "remove_row",
      rowId: "r1",
      bumpRevision: false,
      cancelOrderIds: ["mo1", "mo2"],
      removePurchaseRowIds: ["pr1", "pr2"],
      expected: followUp.expected,
    });
    expect(web.followUpPayload(followUp, { action: "cancel_order" }, { cancel: new Set(), remove: new Set() }, true)).toEqual({
      action: "cancel_order",
      cancelOrderIds: [],
      removePurchaseRowIds: [],
      expected: followUp.expected,
    });
    expect(web.hasMadeForIt({ ...followUp, orders: [], purchaseRows: [] })).toBe(false);
  });
});

describe("the follow-up — where the card asks", () => {
  const card = source("components/sales/SalesOrderDetail.tsx");

  it("Ta bort and Avbryt order read the follow-up first; the dialog is then the confirmation", () => {
    expect(card).toMatch(/async function removeRow\(row: SalesOrderRow\) \{[\s\S]*?fetchFollowUp\(row\.id\)[\s\S]*?hasMadeForIt\(followUp\)[\s\S]*?setFollowUpTarget\(\{ action: \{ action: "remove_row", rowId: row\.id \}/);
    expect(card).toMatch(/if \(action === "cancel" && followUpOpen\) \{\s*const followUp = await fetchFollowUp\(\)/);
  });

  it("Antal ner and a new date ask only the planner, after the save", () => {
    expect(card).toContain("if (!canCreateMo || !followUpOpen || (!asks.quantityDown && !asks.dateChanged)) return;");
    expect(card).toContain("if (hasOrders) void askRowChange(row.id, { quantityDown, dateChanged });");
    expect(card).toContain('void askRowChange(undefined, { quantityDown: false, dateChanged: true });');
    expect(card).toMatch(/\{canCreateMo && \(\s*<>\s*<RowChangeFollowUpDialog/);
  });

  it("Planera om strukturen opens on the row's ship date", () => {
    expect(source("components/sales/RowChangeFollowUpDialog.tsx")).toContain("initialDueDate: r.shipDate");
    const dialog = source("components/planning/ReplanStructureDialog.tsx");
    expect(dialog).toContain('dueDate: target.initialDueDate ?? ""');
    expect(dialog).toContain("const dueTouched = useRef(target.initialDueDate !== undefined);");
  });

  it("the dialog posts the payload helper's body and takes a 409's fresh follow-up", () => {
    const dialog = source("components/sales/SalesFollowUpDialog.tsx");
    expect(dialog).toContain("body: JSON.stringify(followUpPayload(followUp, action, choice, target.bumpRevision)),");
    expect(dialog).toContain('err.code === "sales-follow-up-changed"');
    expect(dialog).toContain('const may = { cancelOrders: can(["tillverkning"]), removePurchaseRows: can(["inkop", "tillverkning"]) };');
  });
});
