import { describe, expect, it } from "vitest";
import { articleStockFigures } from "../../web/lib/articleStockFigures";
import type { ArticleOverview, ArticleOverviewRow, StockBalance } from "../../web/lib/types";

// I lager, Disponibelt and Inkommande as the article register's summary
// counts them — the mobile part's Artikel och saldo reads the same figures.

function overviewRow(over: Partial<ArticleOverviewRow>): ArticleOverviewRow {
  return {
    id: crypto.randomUUID(),
    kind: "sales_order",
    direction: "demand",
    date: "2026-12-10",
    documentType: "sales_order",
    documentId: crypto.randomUUID(),
    documentNumber: "KO-1001",
    status: "confirmed",
    partner: "Exempelkunden AB",
    quantity: -3,
    balance: 0,
    isDraft: false,
    ...over,
  };
}

function overview(over: Partial<ArticleOverview>): ArticleOverview {
  return {
    article: {
      articleId: crypto.randomUUID(),
      articleNumber: "1001",
      name: "Bänkskiva",
      type: "purchased",
      isPhantom: false,
      active: true,
      unitCode: "st",
      reorderPoint: null,
      orderQuantity: null,
      rounding: null,
    },
    primarySupplier: null,
    onHand: 10,
    blockedOnHand: 0,
    rows: [],
    closingBalance: 10,
    ...over,
  };
}

function balance(quantity: string): StockBalance {
  return {
    articleId: "a",
    articleNumber: "1001",
    articleName: "Bänkskiva",
    locationId: crypto.randomUUID(),
    quantityOnHand: quantity,
    locationName: "A1",
    warehouseName: "Huvudlager",
    locationBlocked: false,
    unitCode: "st",
  };
}

describe("Artikel och saldo — the stock figures", () => {
  it("counts I lager without spärrade platser, Disponibelt less the open demand and Inkommande", () => {
    const figures = articleStockFigures(
      overview({
        onHand: 10,
        blockedOnHand: 2,
        rows: [
          overviewRow({ quantity: -3 }),
          overviewRow({ kind: "purchase_order", direction: "supply", documentType: "purchase_order", quantity: 5, date: "2026-12-12" }),
          overviewRow({ kind: "mo_material", quantity: -4.5 }),
          overviewRow({
            kind: "manufacturing_order",
            direction: "supply",
            documentType: "manufacturing_order",
            quantity: 1,
            date: "2026-12-20",
          }),
        ],
      }),
      [balance("8"), balance("4")],
    );
    expect(figures).toEqual({ onHand: 10, blocked: 2, demand: 7.5, available: 2.5, supply: 6, firstSupplyDate: "2026-12-12" });
  });

  it("falls back to the physical balance without an overview, and knows nothing else then", () => {
    expect(articleStockFigures(null, [balance("8"), balance("-1")])).toEqual({
      onHand: 7,
      blocked: 0,
      demand: null,
      available: null,
      supply: null,
      firstSupplyDate: null,
    });
    expect(articleStockFigures(null, null).onHand).toBeNull();
  });

  it("can go below zero when the demand is larger than the stock", () => {
    const figures = articleStockFigures(overview({ onHand: 2, rows: [overviewRow({ quantity: -5 })] }), []);
    expect(figures.available).toBe(-3);
    expect(figures.supply).toBe(0);
    expect(figures.firstSupplyDate).toBeNull();
  });
});
