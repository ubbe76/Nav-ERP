import { round4 } from "./format";
import { toBasePrice } from "./units";
import type { OrderConfirmationOrderRow } from "./orderConfirmation";

// Ordererkännandet: Uppdatera leverantörens pris and Uppdatera standardpris
// per order row (the user 2026-12-09: "lägg till valet att ändra
// inköpspriset för leverantören och standardpriset i artikelregistret om
// det skiljer … Det ska gå att bestämma per orderrad"). What the review
// offers — the server writes with the same rule
// (purchase/service/order-confirmation/price-updates.ts): the row's price
// after the confirmation, into the catalog price its quantity uses and the
// standard price in SEK at the order's rate. Pure.

// The price the row gets from the confirmation (the row's unit, the order's
// currency), or null when the confirmation gives none or the reviewer keeps
// the row's own (Ändra pris not ticked on a different price).
export function confirmedRowPrice(rowPrice: number, confirmedPrice: number | null, changePrice: boolean): number | null {
  if (confirmedPrice === null) return null;
  if (round4(rowPrice) === round4(confirmedPrice)) return rowPrice;
  return changePrice ? confirmedPrice : null;
}

export interface PriceOffer {
  current: number | null;
  next: number;
}

// Leverantörens pris → the row's price, in the row's unit; null when it is
// the same, or the row's price cannot follow (lego, no catalog row for the
// supplier, a catalog in another currency).
export function supplierPriceOffer(row: Pick<OrderConfirmationOrderRow, "supplierPrice">, next: number | null): PriceOffer | null {
  if (next === null || row.supplierPrice.blocker !== null) return null;
  const current = row.supplierPrice.current;
  if (current !== null && round4(current) === round4(next)) return null;
  return { current, next };
}

// Standardpris → the row's price per base unit in SEK at the order's rate;
// null when it is the same, for a lego row or a manufactured article.
export function standardCostOffer(
  row: Pick<OrderConfirmationOrderRow, "standardCost" | "unitFactor">,
  next: number | null,
  exchangeRate: number
): PriceOffer | null {
  if (next === null || row.standardCost.blocker !== null) return null;
  const cost = round4(toBasePrice(next, row.unitFactor) * exchangeRate);
  const current = row.standardCost.current;
  if (current !== null && round4(current) === cost) return null;
  return { current, next: cost };
}

// Why the supplier's price is not offered although the row has a new
// price (a lego row's price is the operation's — nothing to say).
export function supplierPriceNote(row: Pick<OrderConfirmationOrderRow, "supplierPrice">, next: number | null): string | null {
  if (next === null) return null;
  const { blocker, currency } = row.supplierPrice;
  if (blocker === "currency") return `Leverantörens pris står i ${currency} i leverantörskatalogen — ändra det på artikelkortet.`;
  if (blocker === "no_catalog") return "Leverantören finns inte i artikelns leverantörskatalog.";
  return null;
}
