import { formatDensity, roundToDecimals } from "./format";
import { toBasePrice, toUnitPrice, type UnitFactor } from "./units";
import { roundWeight } from "./weight";
import type { ArticleTradeWeight } from "./types";

// Inköpsraden i kg (material etapp 3): a purchase row's theoretical weight and
// its price per kg, from the API's tradeWeight — kg per base unit with the
// supplier's handelsdensitet (articleTradeWeight in @navet/shared), derived
// when read, never stored. The row stores quantity and price in the base
// unit, so its price per kg is the same whichever unit it is shown in; a
// typed price per kg becomes the à-pris in the row's unit.

export interface RowTradeTotals {
  totalKg: number;
  pricePerKg: number;
}

export function rowTradeTotals(row: { quantityOrdered: string; unitPrice: string; tradeWeight: ArticleTradeWeight | null }): RowTradeTotals | null {
  const weight = row.tradeWeight;
  if (!weight || !(weight.kgPerBaseUnit > 0)) return null;
  const quantity = Number(row.quantityOrdered);
  const price = Number(row.unitPrice);
  if (!Number.isFinite(quantity) || !Number.isFinite(price)) return null;
  return { totalKg: quantity * weight.kgPerBaseUnit, pricePerKg: price / weight.kgPerBaseUnit };
}

// The price per kg an à-pris in the row's unit gives.
export function kgPriceFromUnitPrice(unitPrice: number, kgPerBaseUnit: number, factor: UnitFactor): number | null {
  if (!Number.isFinite(unitPrice) || !(kgPerBaseUnit > 0)) return null;
  return toBasePrice(unitPrice, factor) / kgPerBaseUnit;
}

// The à-pris in the row's unit for a price per kg (four decimals, the
// column's scale).
export function unitPriceFromKgPrice(kgPrice: number, kgPerBaseUnit: number, factor: UnitFactor): number | null {
  if (!Number.isFinite(kgPrice) || kgPrice < 0 || !(kgPerBaseUnit > 0)) return null;
  return toUnitPrice(kgPrice * kgPerBaseUnit, factor);
}

// The price per kg as the field shows it: at most four decimals, no
// trailing zeros (what the user would type).
export function kgPriceInput(kgPrice: number | null): string {
  if (kgPrice === null || !Number.isFinite(kgPrice)) return "";
  return String(roundToDecimals(kgPrice, 4));
}

// Which figure the weight was counted with — the lookup's order.
export function tradeWeightSource(weight: ArticleTradeWeight): string {
  if (weight.density === null) return "artikelns Vikt per meter";
  const density = formatDensity(weight.density);
  if (weight.origin === "supplier") return `leverantörens handelsdensitet ${density}`;
  if (weight.origin === "material") return `materialets handelsdensitet ${density}`;
  return `fysisk densitet ${density} — materialet saknar handelsdensitet`;
}

export const formatKg = (kg: number, decimals = 1) => roundWeight(kg).toLocaleString("sv-SE", { maximumFractionDigits: decimals });

// The order's theoretical weight: the rows that have one, and how many.
export function orderTradeWeight(rows: { quantityOrdered: string; unitPrice: string; tradeWeight: ArticleTradeWeight | null }[]): {
  totalKg: number;
  weighed: number;
} {
  let totalKg = 0;
  let weighed = 0;
  for (const row of rows) {
    const totals = rowTradeTotals(row);
    if (!totals) continue;
    totalKg += totals.totalKg;
    weighed += 1;
  }
  return { totalKg, weighed };
}
