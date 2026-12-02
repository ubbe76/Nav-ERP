import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PURCHASE_ORDER_OPEN_STATUSES } from "@navet/shared";
// The web's own file (the web cannot import @navet/shared).
import * as web from "../../web/lib/purchaseCoverage.js";
import type { PurchaseCoverageTarget, PurchaseOrderCoverage } from "../../web/lib/purchaseCoverage.js";
import type { PurchaseOrderCoverage as ApiCoverage } from "../src/modules/planning/service/planning.service.js";

// Till på inköpsordern (KO → TO → inköp, etapp 3): the web words the API's
// coverage (purchase-coverage.integration.test.ts has the rules) — the line
// under the row and the warning after Bekräfta, Bekräfta rader and an
// ordererkännande.

const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../web/${path}`, import.meta.url)), "utf8");

function target(partial: Partial<PurchaseCoverageTarget>): PurchaseCoverageTarget {
  return {
    kind: "manufacturing_order",
    documentId: "to1",
    documentNumber: "TO-1050",
    partner: "2210 — Underrede",
    articleId: "h",
    salesOrderRowId: null,
    promisedDate: null,
    operationSequenceNo: null,
    needDate: "2026-11-24",
    quantity: 5,
    late: false,
    undated: false,
    daysLate: 0,
    ends: [],
    ...partial,
  };
}
const ko = (orderNumber: string, promisedDate: string | null) => ({
  kind: "sales_order" as const,
  salesOrderId: orderNumber,
  orderNumber,
  customer: "Kund AB",
  salesOrderRowId: `${orderNumber}-r`,
  promisedDate,
});

describe("Till — the words", () => {
  it("the web's types are the API's answer", () => {
    // Compile-time: the API's answer is assignable to the web's type.
    const fromApi = (c: ApiCoverage): PurchaseOrderCoverage => c;
    expect(fromApi).toBeTypeOf("function");
  });

  it("asks only for an open order — the API's open statuses", () => {
    expect([...web.COVERAGE_STATUSES].sort()).toEqual([...PURCHASE_ORDER_OPEN_STATUSES].sort());
  });

  it("names the need: behövs, a lego row's operation behövs tillbaka; late in days", () => {
    expect(web.needText(target({}))).toBe("behövs 2026-11-24");
    expect(web.needText(target({ operationSequenceNo: 20 }))).toBe("behövs tillbaka 2026-11-24");
    expect(web.needText(target({ needDate: null }))).toBeNull();
    expect(web.lateText(1)).toBe("1 dag för sent");
    expect(web.lateText(3)).toBe("3 dagar för sent");
    expect(web.lateText(0)).toBe("för sent");
  });

  it("the warning's target: the TO with its kundordrar, the operation, a kundorder directly, negative stock", () => {
    expect(web.targetWarningLabel(target({ ends: [ko("KO-1234", "2026-12-04")] }))).toBe("TO-1050 (KO-1234, lovat 2026-12-04)");
    expect(web.targetWarningLabel(target({ operationSequenceNo: 20, ends: [ko("KO-1234", null), { ...ko("x", null), kind: "stock" }] }))).toBe(
      "Op 20 på TO-1050 (KO-1234; lager)"
    );
    expect(web.targetWarningLabel(target({}))).toBe("TO-1050");
    expect(
      web.targetWarningLabel(target({ kind: "sales_order", documentNumber: "KO-1300", partner: "Kund CD", promisedDate: "2026-12-04" }))
    ).toBe("KO-1300 Kund CD (lovat 2026-12-04)");
    expect(web.targetWarningLabel(target({ kind: "stock", documentNumber: null }))).toBe("negativt lagersaldo");
  });

  it("one warning line per late row, numbered in the card's order, only the late needs", () => {
    const coverage: PurchaseOrderCoverage = {
      purchaseOrderId: "io",
      orderNumber: "IO-88",
      status: "confirmed",
      rows: [
        { rowId: "r1", arrivalDate: "2026-11-20", quantity: 5, targets: [target({})], surplus: 0, late: false, daysLate: 0 },
        {
          rowId: "r2",
          arrivalDate: "2026-12-05",
          quantity: 9,
          targets: [
            target({ late: true, daysLate: 8, ends: [ko("KO-1234", "2026-12-04")] }),
            target({ kind: "sales_order", documentNumber: "KO-1300", partner: "Kund CD", needDate: "2026-12-10", late: false }),
          ],
          surplus: 0,
          late: true,
          daysLate: 8,
        },
      ],
    };
    const rows = [
      { id: "r1", articleNumber: "50-2001" },
      { id: "r2", articleNumber: "50-2003" },
    ];
    expect(web.needWarningLines(coverage, rows)).toEqual(["Rad 2 (50-2003) kommer 2026-12-05 — behövs 2026-11-24 för TO-1050 (KO-1234, lovat 2026-12-04)."]);
    expect(web.needWarningLines(null, rows)).toEqual([]);
  });
});

describe("Till — the card, the list and the ordererkännande", () => {
  it("the IO card reads the coverage, shows Till under Benämning and warns after Bekräfta and Bekräfta rader", () => {
    const card = source("components/purchase/PurchaseOrderDetail.tsx");
    expect(card).toContain("usePurchaseCoverage(order.id, order.status, rows)");
    expect(card).toContain("<PurchaseRowTill covered={coverageOfRow(coverage, row.id)}");
    expect(card).toMatch(/if \(action === "confirm"\) await afterDatesConfirmed\(\);/);
    expect(card).toMatch(/onDone=\{\(\) => \{\s*void afterDatesConfirmed\(\);/);
    expect(card).toContain("<NeedWarnings lines={needWarnings} />");
  });

  it("the ordererkännande, once applied, lists the rows now late for their need", () => {
    expect(source("components/purchase/OrderConfirmationReview.tsx")).toContain(
      "<PurchaseNeedWarnings orderId={order.id} rows={detail.purchaseOrderRows} />"
    );
  });
});
