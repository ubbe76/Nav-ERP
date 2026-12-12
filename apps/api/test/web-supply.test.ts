import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createManufacturingSupplySchema, createSupplySchema } from "@navet/shared";
// The web's own file (the web cannot import @navet/shared).
import * as web from "../../web/lib/supply.js";

// Skapa det som saknas on the kundorder card (KO → TO → inköp, etapp 1): the
// web words the server's preview and sends back what it SHOWED. The rules are
// the API's (supply.integration.test.ts).

const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../web/${path}`, import.meta.url)), "utf8");

const preview = (over: Partial<web.SupplyPreview> = {}): web.SupplyPreview => ({
  salesOrderId: "00000000-0000-4000-8000-000000000001",
  orderNumber: "KO-1",
  orderStatus: "confirmed",
  promisedDeliveryDate: null,
  deliveryDate: "2030-03-07",
  shipDate: "2030-03-07",
  usesAlternatives: false,
  promise: null,
  wish: null,
  rows: [],
  manufacture: [],
  groups: [],
  withoutSupplier: [],
  stock: [],
  notes: [],
  expected: { deliveryDate: "2030-03-07", orders: [], purchases: [], lego: [], targets: [] },
  counts: { manufacturingOrders: 0, purchaseOrders: 0, lines: 0 },
  ...over,
});

describe("the card's line and the button", () => {
  it("says what lacks an order, nothing when nothing does", () => {
    expect(web.supplyHintText({ manufacturingOrders: 0, purchaseOrders: 0, lines: 0 })).toBeNull();
    expect(web.supplyHintText({ manufacturingOrders: 2, purchaseOrders: 1, lines: 3 })).toBe(
      "Saknar order: 2 tillverkningsordrar och 3 inköpsrader hos 1 leverantör"
    );
    expect(web.supplyHintText({ manufacturingOrders: 1, purchaseOrders: 0, lines: 0 })).toBe("Saknar order: 1 tillverkningsorder");
    expect(web.supplyButtonLabel(preview({ counts: { manufacturingOrders: 2, purchaseOrders: 3, lines: 5 } }))).toBe("Skapa 2 TO och 3 IO");
    expect(web.supplyButtonLabel(preview({ counts: { manufacturingOrders: 0, purchaseOrders: 1, lines: 1 } }))).toBe("Skapa 1 IO");
  });

  it("sets the order's date by default only when it has none or the promise no longer holds", () => {
    expect(web.defaultSetDeliveryDate({ deliveryDate: "2030-03-07", promisedDeliveryDate: null })).toBe(true);
    expect(web.defaultSetDeliveryDate({ deliveryDate: "2030-03-07", promisedDeliveryDate: "2030-03-05" })).toBe(true);
    expect(web.defaultSetDeliveryDate({ deliveryDate: "2030-03-07", promisedDeliveryDate: "2030-03-20" })).toBe(false);
    expect(web.defaultSetDeliveryDate({ deliveryDate: null, promisedDeliveryDate: null })).toBe(false);
  });

  it("names what the user may not create — the server's rule", () => {
    const withBoth = preview({
      manufacture: [{ key: "b", rowKey: "r", level: 1, articleId: "a", articleNumber: "P", articleName: "P", quantity: 1, readyDate: "2030-03-06" }],
      groups: [{ key: "purchase:s", kind: "purchase", supplierId: "s", supplierName: "S", target: null, orderDate: null, lines: [] }],
    });
    expect(web.supplyPermissionProblem(withBoth, { makeOrders: true, buy: true })).toBeNull();
    expect(web.supplyPermissionProblem(withBoth, { makeOrders: true, buy: false })).toMatch(/Inköp eller Tillverkning/);
    expect(web.supplyPermissionProblem(withBoth, { makeOrders: false, buy: true })).toMatch(/Försäljning eller Tillverkning/);
    // The TO card: a TO needs Tillverkning.
    expect(web.supplyPermissionProblem(withBoth, { makeOrders: false, buy: true }, "Tillverkning")).toBe("Tillverkningsordrarna kräver behörighet Tillverkning.");
  });
});

describe("the payload", () => {
  it("is the shown preview's own `expected` and only the ticked refills, valid for the API's schema", () => {
    const shown = preview({
      expected: {
        deliveryDate: "2030-03-07",
        orders: [{ articleId: "00000000-0000-4000-8000-0000000000a1", quantity: 5, level: 1 }],
        purchases: [],
        lego: [],
        targets: [],
      },
      stock: [
        {
          articleId: "00000000-0000-4000-8000-0000000000b1",
          articleNumber: "LS",
          articleName: "Skruv",
          type: "purchased",
          shortQuantity: 20,
          refills: [
            { key: "purchase:x:2030-03-04", kind: "purchase", quantity: 30, needDate: "2030-03-04", latestDate: "2030-03-04", late: false, reason: "safety_stock" },
            { key: "purchase:x:2030-03-11", kind: "purchase", quantity: 10, needDate: null, latestDate: null, late: false, reason: "undated" },
          ],
        },
      ],
    });
    const body = web.supplyPayload(shown, { lockPlans: false, setDeliveryDate: true, refillKeys: new Set(["purchase:x:2030-03-04"]) });
    expect(body.expected).toBe(shown.expected);
    expect(body.refills).toEqual([
      { articleId: "00000000-0000-4000-8000-0000000000b1", kind: "purchase", quantity: 30, key: "purchase:x:2030-03-04", reason: "safety_stock", needDate: "2030-03-04" },
    ]);
    expect(createSupplySchema.safeParse(body).success).toBe(true);
  });
});

describe("the dialog and the card (källkodsvakter)", () => {
  const dialog = source("components/sales/SupplyDialog.tsx");
  const card = source("components/sales/SalesOrderDetail.tsx");

  it("sends what it showed and adopts a 409's fresh preview", () => {
    expect(dialog).toMatch(/supplyPayload\(preview,/);
    expect(dialog).toMatch(/body\?\.code === "supply-changed" && body\.result/);
    expect(dialog).toMatch(/adopt\(body\.result\)/);
  });

  it("asks the user's rights before offering the write, and the card shows the line and the button on Bekräftad/Under tillverkning", () => {
    expect(dialog).toMatch(/can\(\["forsaljning", "tillverkning"\]\)/);
    expect(dialog).toMatch(/can\(\["inkop", "tillverkning"\]\)/);
    expect(dialog).toMatch(/disabled=\{pending \|\| permission !== null\}/);
    expect(card).toMatch(/useCan\(\)\(\["forsaljning", "tillverkning", "inkop"\]\) && \(SUPPLY_ORDER_STATUSES/);
    expect([...web.SUPPLY_ORDER_STATUSES]).toEqual(["confirmed", "in_production"]);
    expect(card).toMatch(/<SupplyHint salesOrderId=\{order\.id\}/);
  });
});

describe("the TO card (etapp 2)", () => {
  const dialog = source("components/manufacturing/ManufacturingSupplyDialog.tsx");
  const card = source("components/manufacturing/ManufacturingOrderDetail.tsx");
  const structure = source("components/planning/StructurePageClient.tsx");

  it("sends the shown preview's `expected` and only the ticked refills, valid for the API's schema", () => {
    const expected = { deliveryDate: null, orders: [{ articleId: "00000000-0000-4000-8000-0000000000a1", quantity: 5, level: 1 }], purchases: [], lego: [], targets: [] };
    const body = web.manufacturingSupplyPayload(
      {
        expected,
        stock: [
          {
            articleId: "00000000-0000-4000-8000-0000000000b1",
            articleNumber: "LS",
            articleName: "Skruv",
            type: "purchased",
            shortQuantity: 3,
            refills: [{ key: "purchase:x:2030-03-04", kind: "purchase", quantity: 20, needDate: null, latestDate: null, late: false, reason: "safety_stock" }],
          },
        ],
      },
      new Set(["purchase:x:2030-03-04"])
    );
    expect(body.expected).toBe(expected);
    expect(body.refills).toEqual([{ articleId: "00000000-0000-4000-8000-0000000000b1", kind: "purchase", quantity: 20, key: "purchase:x:2030-03-04", reason: "safety_stock" }]);
    expect(createManufacturingSupplySchema.safeParse(body).success).toBe(true);
  });

  it("the dialog writes what it showed, adopts a 409's preview and asks Tillverkning for the TOs", () => {
    expect(dialog).toMatch(/manufacturingSupplyPayload\(preview, refillKeys\)/);
    expect(dialog).toMatch(/body\?\.code === "supply-changed" && body\.result/);
    expect(dialog).toMatch(/const canMakeOrders = can\(\["tillverkning"\]\);/);
    expect(dialog).toMatch(/disabled=\{pending \|\| permission !== null\}/);
  });

  it("the card offers it on an open TO to the planner and the purchaser, with the line under Material; the structure's menu opens the same dialog", () => {
    expect(card).toMatch(/const canSupply = !readOnly && \(order\.status === "released" \|\| order\.status === "in_progress"\) && can\(\["tillverkning", "inkop"\]\);/);
    expect(card).toMatch(/<ManufacturingSupplyHint orderId=\{order\.id\}/);
    expect(card).toMatch(/<ManufacturingSupplyDialog/);
    expect(card).not.toMatch(/MissingComponentsDialog/);
    expect(structure).toMatch(/label: "Skapa det som saknas…"/);
    expect([...web.MANUFACTURING_SUPPLY_STATUSES]).toEqual(["released", "in_progress"]);
  });
});
