import { describe, expect, it } from "vitest";
import { confirmedRowPrice, standardCostOffer, supplierPriceNote, supplierPriceOffer } from "../../web/lib/orderConfirmationPrices";
import type { OrderConfirmationOrderRow } from "../../web/lib/orderConfirmation";

// The review's Uppdatera leverantörens pris / Uppdatera standardpris per row
// (the user 2026-12-09): offered only for the price the row gets from the
// confirmation, and only where it differs and can follow. The server's rule
// is purchase/service/order-confirmation/price-updates.ts
// (order-confirmation-prices.test.ts).

type Row = Pick<OrderConfirmationOrderRow, "supplierPrice" | "standardCost" | "unitFactor">;
const row = (over: Partial<Row> = {}): Row => ({
  unitFactor: null,
  supplierPrice: { current: 240, fromQuantity: null, currency: "SEK", blocker: null },
  standardCost: { current: 200, blocker: null },
  ...over,
});

describe("the price the row gets from the confirmation", () => {
  it("is the confirmed price when Ändra pris is ticked, the row's own when they are the same, else none", () => {
    expect(confirmedRowPrice(240, 250, true)).toBe(250);
    expect(confirmedRowPrice(240, 250, false)).toBeNull();
    expect(confirmedRowPrice(240, 240, false)).toBe(240);
    expect(confirmedRowPrice(240, null, true)).toBeNull();
  });
});

describe("Uppdatera leverantörens pris", () => {
  it("is offered when the catalog's price differs and can follow", () => {
    expect(supplierPriceOffer(row(), 250)).toEqual({ current: 240, next: 250 });
    expect(supplierPriceOffer(row({ supplierPrice: { current: null, fromQuantity: null, currency: "SEK", blocker: null } }), 250)).toEqual({
      current: null,
      next: 250,
    });
    expect(supplierPriceOffer(row(), 240)).toBeNull();
    expect(supplierPriceOffer(row(), null)).toBeNull();
    for (const blocker of ["lego", "no_catalog", "currency"] as const) {
      expect(supplierPriceOffer(row({ supplierPrice: { current: 20, fromQuantity: null, currency: "EUR", blocker } }), 250)).toBeNull();
    }
  });

  it("says why not for another currency or no catalog row, nothing for lego", () => {
    expect(supplierPriceNote(row({ supplierPrice: { current: 20, fromQuantity: null, currency: "EUR", blocker: "currency" } }), 250)).toMatch(/EUR/);
    expect(supplierPriceNote(row({ supplierPrice: { current: null, fromQuantity: null, currency: null, blocker: "no_catalog" } }), 250)).toMatch(
      /leverantörskatalog/
    );
    expect(supplierPriceNote(row({ supplierPrice: { current: null, fromQuantity: null, currency: null, blocker: "lego" } }), 250)).toBeNull();
    expect(supplierPriceNote(row(), null)).toBeNull();
  });
});

describe("Uppdatera standardpris", () => {
  it("is the row's price per base unit in SEK at the order's rate, offered when it differs", () => {
    expect(standardCostOffer(row(), 250, 1)).toEqual({ current: 200, next: 250 });
    expect(standardCostOffer(row(), 21, 11.5)).toEqual({ current: 200, next: 241.5 });
    // A row in another unit: 12,5 kr/kg with 2 kg per st is 25 kr/st.
    expect(standardCostOffer(row({ unitFactor: 2 }), 12.5, 1)).toEqual({ current: 200, next: 25 });
    expect(standardCostOffer(row({ standardCost: { current: 250, blocker: null } }), 250, 1)).toBeNull();
    expect(standardCostOffer(row({ standardCost: { current: 200, blocker: "manufactured" } }), 250, 1)).toBeNull();
    expect(standardCostOffer(row(), null, 1)).toBeNull();
  });
});
