// Styrning (articles.stock_controlled) — the user's definition 2026-12-01:
// "På en köpt artikel betyder det om den ska köpas mot skarpa behov
// (orderstyrd), eller mot lagerbehov mot säkerhetslager (lagerstyrd). Samma
// gäller tillverkade artiklar fast för tillverkningsorder i stället för
// inköpsorder."
//
// Orderstyrd (false, the default): bought/made against firm demands only —
// the säkerhetslager and the beställningspunkt are not used, whatever the
// fields say. Lagerstyrd (true): replenished against the säkerhetslager and
// the beställningspunkt, never per order — the order-driven routines
// (the reservation, Skapa saknade halvfabrikat) make no TO of it; its
// shortage is the behovsberäkning's refill.
//
// ONE rule, pure: every reader (requirements-calc.ts, missing-components.ts,
// delivery-time-check.ts) calls these — never its own reading of the flag.

export interface StockControlFields {
  stockControlled: boolean;
  reorderPoint: number | null;
  safetyStock?: number | null;
}

// The replenishment levels the behovsberäkning plans with: the article's own
// for a lagerstyrd article, none for an orderstyrd one.
export function replenishmentLevels(article: StockControlFields): { reorderPoint: number | null; safetyStock: number | null } {
  if (!article.stockControlled) return { reorderPoint: null, safetyStock: null };
  return { reorderPoint: article.reorderPoint, safetyStock: article.safetyStock ?? null };
}

// Whether an order-driven routine makes an order of this article's shortage
// for the order (and, for a made article, of what lies below it). A
// lagerstyrd article is taken from stock and refilled by the behovsberäkning.
export function suppliedPerOrder(article: { stockControlled: boolean }): boolean {
  return !article.stockControlled;
}
