import { describe, expect, it } from "vitest";
import type { SupplyExpected } from "@navet/shared";
import { buildSupplyPreview, sameSupplyExpected } from "../src/modules/planning/service/supply.js";
import type { DeliveryTimeAnswer } from "../src/modules/planning/service/delivery-time-check.js";

// Skapa det som saknas — the pure preview rules (supply.ts): the compare of
// the dialog's `expected`, and when a bought line is late. The whole flow is
// supply.integration.test.ts.

const expected = (over: Partial<SupplyExpected> = {}): SupplyExpected => ({
  deliveryDate: "2030-03-07",
  orders: [{ articleId: "a", quantity: 5, level: 1 }],
  purchases: [{ articleId: "p", supplierId: "s", quantity: 10 }],
  lego: [{ articleId: "a", sequenceNo: 20, supplierId: "l", quantity: 5 }],
  targets: [{ supplierId: "s", kind: "purchase", purchaseOrderId: null }],
  ...over,
});

describe("sameSupplyExpected", () => {
  it("compares as multisets at four decimals, the date and every target", () => {
    expect(sameSupplyExpected(expected(), expected())).toBe(true);
    expect(sameSupplyExpected(expected({ purchases: [{ articleId: "p", supplierId: "s", quantity: 10.00001 }] }), expected())).toBe(true);
    expect(sameSupplyExpected(expected({ deliveryDate: "2030-03-08" }), expected())).toBe(false);
    expect(sameSupplyExpected(expected({ orders: [] }), expected())).toBe(false);
    expect(sameSupplyExpected(expected({ targets: [{ supplierId: "s", kind: "purchase", purchaseOrderId: "io" }] }), expected())).toBe(false);
    expect(sameSupplyExpected(expected({ lego: [{ articleId: "a", sequenceNo: 30, supplierId: "l", quantity: 5 }] }), expected())).toBe(false);
  });
});

describe("buildSupplyPreview — a bought line's date", () => {
  const answer = (needDate: string | null): DeliveryTimeAnswer =>
    ({
      shipDate: "2030-03-12",
      deliveryDate: "2030-03-12",
      rows: [],
      notes: [],
      batches: [],
      purchases: [
        { key: "r:p:0", rowKey: "r", level: 2, articleId: "p", articleNumber: "P", quantity: 10, arrivalDate: "2030-03-07", needDate, supplierId: "s", parentBatchKey: "b" },
      ],
      stockShortages: [],
      usesAlternatives: false,
      ordinaryShipDate: null,
      ordinaryDeliveryDate: null,
    }) as DeliveryTimeAnswer;
  const build = (needDate: string | null) =>
    buildSupplyPreview({
      order: { id: "o", orderNumber: "KO-1", status: "confirmed", expectedDeliveryDate: null },
      answer: answer(needDate),
      today: "2030-03-04",
      articles: new Map([["p", { articleNumber: "P", name: "Plåt" }]]),
      suppliers: new Map([["p", { supplierId: "s", supplierName: "Stål AB", leadTimeDays: 3 }]]),
      delivery: { defaults: { supplier: { mode: "arrival", transitDays: 0 }, customer: { mode: "dispatch", transitDays: 0 } }, offDays: new Set() },
      routingLego: new Map(),
      supplierNames: new Map(),
      configuredRowKeys: new Set(),
      drafts: new Map(),
      refills: null,
    }).groups[0]!.lines[0]!;

  it("a need on the arrival day (the check started the batch then) is not late", () => {
    const line = build("2030-03-07");
    expect([line.deliveryDate, line.late]).toEqual(["2030-03-07", false]);
  });

  it("a later need asks for the working day before it", () => {
    expect(build("2030-03-14")).toMatchObject({ deliveryDate: "2030-03-13", late: false });
  });
});
