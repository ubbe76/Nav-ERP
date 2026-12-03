import { describe, expect, it } from "vitest";
import {
  formatKg,
  kgPriceFromUnitPrice,
  kgPriceInput,
  orderTradeWeight,
  rowTradeTotals,
  tradeWeightSource,
  unitPriceFromKgPrice,
} from "../../web/lib/purchaseRowWeight.js";

// Inköpsraden i kg (material etapp 3): the IO card's weight line, Pris per kg
// and the order's total (apps/web/lib/purchaseRowWeight.ts) — the row stores
// quantity and price in the base unit, the API gives kg per base unit.

const sheet = { kgPerBaseUnit: 24, density: 8, origin: "material" as const };

describe("Inköpsraden i kg (web)", () => {
  it("weighs the row and gives its price per kg, the same whichever unit it is shown in", () => {
    expect(rowTradeTotals({ quantityOrdered: "10.0000", unitPrice: "1080.0000", tradeWeight: sheet })).toEqual({ totalKg: 240, pricePerKg: 45 });
    expect(rowTradeTotals({ quantityOrdered: "10", unitPrice: "1080", tradeWeight: null })).toBeNull();
    expect(rowTradeTotals({ quantityOrdered: "10", unitPrice: "1080", tradeWeight: { ...sheet, kgPerBaseUnit: 0 } })).toBeNull();
  });

  it("turns a price per kg into the à-pris in the row's unit and back (factor = row units per base unit)", () => {
    // Base unit st (24 kg); the row in st: 45 kr/kg ⇒ 1 080 kr/st.
    expect(unitPriceFromKgPrice(45, 24, null)).toBe(1080);
    // A row in pall à 10 st (factor 0,1 pall per st): 10 800 kr/pall.
    expect(unitPriceFromKgPrice(45, 24, 0.1)).toBe(10800);
    expect(kgPriceFromUnitPrice(10800, 24, 0.1)).toBeCloseTo(45, 9);
    // Four decimals, the column's scale.
    expect(unitPriceFromKgPrice(41.37, 4.4775, null)).toBe(185.2342);
    expect(unitPriceFromKgPrice(-1, 24, null)).toBeNull();
    expect(unitPriceFromKgPrice(45, 0, null)).toBeNull();
    expect(kgPriceFromUnitPrice(Number.NaN, 24, null)).toBeNull();
    expect(kgPriceInput(45)).toBe("45");
    expect(kgPriceInput(185.2342 / 4.4775)).toBe("41.37");
    expect(kgPriceInput(null)).toBe("");
  });

  it("says which density the weight was counted with, and sums the order", () => {
    expect(tradeWeightSource({ kgPerBaseUnit: 1, density: 7.93, origin: "supplier" })).toBe("leverantörens handelsdensitet 7,93");
    expect(tradeWeightSource(sheet)).toBe("materialets handelsdensitet 8,00");
    expect(tradeWeightSource({ kgPerBaseUnit: 1, density: 7.8, origin: "physical" })).toMatch(/^fysisk densitet 7,80/);
    expect(tradeWeightSource({ kgPerBaseUnit: 253.8, density: null, origin: null })).toBe("artikelns Vikt per meter");
    expect(
      orderTradeWeight([
        { quantityOrdered: "10", unitPrice: "1080", tradeWeight: sheet },
        { quantityOrdered: "2", unitPrice: "2200", tradeWeight: { kgPerBaseUnit: 253.8, density: null, origin: null } },
        { quantityOrdered: "100", unitPrice: "3", tradeWeight: null },
      ])
    ).toEqual({ totalKg: 747.6, weighed: 2 });
    expect(formatKg(747.6)).toBe("747,6");
    expect(formatKg(26.86497, 3)).toBe("26,865");
  });
});
