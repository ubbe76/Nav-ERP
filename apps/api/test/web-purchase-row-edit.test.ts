import { describe, expect, it } from "vitest";
// The web helper only imports the web's units helpers, so vitest loads it directly.
import {
  purchaseRowAmount,
  purchaseRowEditStart,
  purchaseRowPatch,
  purchaseRowRemovable,
} from "../../web/lib/purchaseRowEdit.js";

// Ändra on an inköpsorder row — the rules the desktop card and the mobile
// part's Ändra rad share.

const row = {
  quantityOrdered: "20",
  unitPrice: "50",
  unitId: "11111111-1111-4111-8111-111111111111",
  unitFactor: "5", // 1 st = 5 kg: the row was entered as 100 kg
  setupPrice: null,
  expectedDeliveryDate: null,
  confirmedDeliveryDate: "2026-12-18",
};

describe("purchaseRowEditStart", () => {
  it("shows quantity and price in the row's unit, empty for what the row does not have", () => {
    expect(purchaseRowEditStart(row)).toEqual({
      quantity: "100",
      unitId: "11111111-1111-4111-8111-111111111111",
      price: "10",
      setup: "",
      date: "",
      confirmed: "2026-12-18",
    });
  });

  it("starts a base-unit row with an empty unit and its ställpris", () => {
    const start = purchaseRowEditStart({ ...row, unitId: null, unitFactor: null, setupPrice: "250.00" });
    expect(start).toMatchObject({ quantity: "20", unitId: "", price: "50", setup: "250" });
  });
});

describe("purchaseRowPatch", () => {
  const start = purchaseRowEditStart(row);

  it("sends nothing for an untouched row", () => {
    expect(purchaseRowPatch(start, { ...start }, false)).toEqual({});
  });

  it("sends only the changed quantity — never the unit or the price with it", () => {
    expect(purchaseRowPatch(start, { ...start, quantity: "120" }, false)).toEqual({ quantity: 120 });
  });

  it("sends a typed price even when it reads the same, and a re-quoted one because it differs", () => {
    expect(purchaseRowPatch(start, { ...start }, true)).toEqual({ unitPrice: 10 });
    expect(purchaseRowPatch(start, { ...start, quantity: "500", price: "8.5" }, false)).toEqual({ quantity: 500, unitPrice: 8.5 });
  });

  it("re-sends quantity and price with a switched unit ('' = the base unit)", () => {
    expect(purchaseRowPatch(start, { ...start, unitId: "", quantity: "20", price: "50" }, false)).toEqual({
      quantity: 20,
      unitId: null,
      unitPrice: 50,
    });
  });

  it("clears a date or a ställpris with null and sets them with the value", () => {
    expect(purchaseRowPatch(start, { ...start, confirmed: "", date: "2026-12-20", setup: "100" }, false)).toEqual({
      confirmedDeliveryDate: null,
      expectedDeliveryDate: "2026-12-20",
      setupPrice: 100,
    });
    const withSetup = { ...start, setup: "100" };
    expect(purchaseRowPatch(withSetup, { ...withSetup, setup: " " }, false)).toEqual({ setupPrice: null });
  });
});

describe("purchaseRowAmount and purchaseRowRemovable", () => {
  it("is base quantity × base price, plus the ställpris once", () => {
    expect(purchaseRowAmount(row)).toBe(1000);
    expect(purchaseRowAmount({ ...row, setupPrice: "250.00" })).toBe(1250);
  });

  it("lets a row go only while nothing is received on it", () => {
    expect(purchaseRowRemovable({ quantityReceived: "0.0000" })).toBe(true);
    expect(purchaseRowRemovable({ quantityReceived: "1.0000" })).toBe(false);
  });
});
