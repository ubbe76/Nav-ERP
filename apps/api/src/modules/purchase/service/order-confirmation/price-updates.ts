import { round4 } from "@navet/shared";
import { resolveSupplierPrice, type PriceBreak } from "../supplier-price.js";

// Ordererkännandet: the purchase price the order row gets, also into the
// supplier's catalog and the article's standard price — the user
// 2026-12-09: "lägg till valet att ändra inköpspriset för leverantören och
// standardpriset i artikelregistret om det skiljer". ONE rule for what the
// review offers (the detail) and what Bekräfta ordern writes (the
// repository, inside applyOrderConfirmation's transaction). Pure.
//
// The price is the row's price after the confirmation, in the article's
// base unit and the order's currency (the row column).

export interface CatalogBasis {
  currency: string;
  price: number | null;
  priceBreaks: PriceBreak[];
}

// Which price of the catalog row the row's quantity uses: the staffel step
// that applies (resolveSupplierPrice, the IO prefill's rule), else the
// grundpris. That is the one the confirmed price replaces.
export type CatalogTier = { kind: "base" } | { kind: "break"; fromQuantity: number };

export function catalogTierFor(basis: CatalogBasis, baseQuantity: number): { tier: CatalogTier; price: number | null } {
  const resolved = resolveSupplierPrice({ price: basis.price, priceBreaks: basis.priceBreaks }, baseQuantity);
  if (resolved.source === "break") return { tier: { kind: "break", fromQuantity: resolved.fromQuantity! }, price: resolved.price };
  return { tier: { kind: "base" }, price: basis.price };
}

// Why the supplier's price cannot follow: a lego row's price is the
// operation's (beredningen), not the article's; no catalog row for the
// order's supplier; a catalog in another currency than the order.
export type SupplierPriceBlocker = "lego" | "no_catalog" | "currency";

export function supplierPriceBlocker(lego: boolean, catalog: CatalogBasis | null, orderCurrency: string): SupplierPriceBlocker | null {
  if (lego) return "lego";
  if (!catalog) return "no_catalog";
  if (catalog.currency !== orderCurrency) return "currency";
  return null;
}

// The standard price of a bought article: the purchase price per base unit
// in SEK at the order's rate. A manufactured article's comes from its
// calculation (Sätt standardpris), and a lego row's price is an operation's.
export type StandardCostBlocker = "lego" | "manufactured";

export function standardCostBlocker(lego: boolean, articleType: string): StandardCostBlocker | null {
  if (lego) return "lego";
  if (articleType === "manufactured") return "manufactured";
  return null;
}

export function standardCostFromPurchase(basePrice: number, exchangeRate: number): number {
  return round4(basePrice * exchangeRate);
}

// Equal in the columns' four decimals (numeric(14,4)) — nothing to write.
export function samePrice(current: number | null, next: number): boolean {
  return current !== null && round4(current) === round4(next);
}
