import type { ArticleOverview, StockBalance } from "./types";

// An article's stock at a glance — I lager, Disponibelt, Inkommande — as the
// article register's summary (components/articles/ArticleSummary.tsx) shows
// them, for the mobile part's Artikel och saldo. No React or DB imports, so
// the API test suite loads it directly (test/web-article-stock-figures.test.ts).
//
//   I lager      = the overview's usable onHand (without spärrade platser);
//                  the physical sum of the balances when the overview is
//                  missing. `blocked` is what stands on spärrade platser.
//   Disponibelt  = usable onHand minus the open demand (Σ the demand rows).
//   Inkommande   = Σ the supply rows; `firstSupplyDate` the earliest.
// null = not known (the read failed).
export interface ArticleStockFigures {
  onHand: number | null;
  blocked: number;
  demand: number | null;
  available: number | null;
  supply: number | null;
  firstSupplyDate: string | null;
}

export function articleStockFigures(overview: ArticleOverview | null, balances: StockBalance[] | null): ArticleStockFigures {
  const usable = overview?.onHand ?? null;
  const physical = balances ? balances.reduce((sum, b) => sum + Number(b.quantityOnHand), 0) : null;
  const demand = overview ? overview.rows.filter((r) => r.direction === "demand").reduce((s, r) => s - r.quantity, 0) : null;
  const supplyRows = overview ? overview.rows.filter((r) => r.direction === "supply") : [];
  const supply = overview ? supplyRows.reduce((s, r) => s + r.quantity, 0) : null;
  return {
    onHand: usable ?? physical,
    blocked: overview?.blockedOnHand ?? 0,
    demand,
    available: usable !== null && demand !== null ? usable - demand : null,
    supply,
    firstSupplyDate: supplyRows[0]?.date ?? null,
  };
}
