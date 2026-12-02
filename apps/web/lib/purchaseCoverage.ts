// Till på inköpsordern (KO → TO → inköp, etapp 3): what each open IO row
// covers — GET /api/v1/purchase-orders/:id/coverage, derived by the API from
// the same pegging as the TO card's Täcks av (purchase-coverage.ts). The
// web only words it: the line under the row's Benämning and the warning
// after Bekräfta, Bekräfta rader and an ordererkännande
// (web-purchase-coverage.test.ts).

export interface PurchaseCoverageEnd {
  kind: "sales_order" | "stock";
  salesOrderId: string | null;
  orderNumber: string | null;
  customer: string | null;
  salesOrderRowId: string | null;
  promisedDate: string | null;
}

export interface PurchaseCoverageTarget {
  kind: "manufacturing_order" | "sales_order" | "stock";
  documentId: string | null;
  documentNumber: string | null;
  partner: string | null;
  articleId: string | null;
  salesOrderRowId: string | null;
  promisedDate: string | null;
  operationSequenceNo: number | null;
  needDate: string | null;
  quantity: number;
  late: boolean;
  undated: boolean;
  daysLate: number;
  ends: PurchaseCoverageEnd[];
}

export interface PurchaseCoverageRow {
  rowId: string;
  arrivalDate: string | null;
  quantity: number;
  targets: PurchaseCoverageTarget[];
  surplus: number;
  late: boolean;
  daysLate: number;
}

export interface PurchaseOrderCoverage {
  purchaseOrderId: string;
  orderNumber: string;
  status: string;
  rows: PurchaseCoverageRow[];
}

// The open statuses — the only ones with rows to cover (the API answers an
// empty list for the others, the card does not ask).
export const COVERAGE_STATUSES: ReadonlySet<string> = new Set(["draft", "sent", "confirmed", "partially_received"]);

export function coverageOfRow(coverage: PurchaseOrderCoverage | null, rowId: string): PurchaseCoverageRow | null {
  return coverage?.rows.find((r) => r.rowId === rowId) ?? null;
}

export function lateText(days: number): string {
  return days > 0 ? `${days} ${days === 1 ? "dag" : "dagar"} för sent` : "för sent";
}

// "behövs 2026-11-24" — a lego row's operation is needed back.
export function needText(target: PurchaseCoverageTarget): string | null {
  if (!target.needDate) return null;
  return `${target.operationSequenceNo !== null ? "behövs tillbaka" : "behövs"} ${target.needDate}`;
}

// What a TO's output ends in, as the warning words it: "KO-1234, lovat
// 2026-12-04" — several joined, stock as "lager".
function endsShort(ends: readonly PurchaseCoverageEnd[]): string {
  return ends
    .map((e) => (e.kind === "stock" ? "lager" : `${e.orderNumber}${e.promisedDate ? `, lovat ${e.promisedDate}` : ""}`))
    .join("; ");
}

// The target in the warning: "TO-1050 (KO-1234, lovat 2026-12-04)",
// "Op 20 på TO-1050 (…)", "KO-1300 Kund CD (lovat 2026-12-04)",
// "negativt lagersaldo".
export function targetWarningLabel(target: PurchaseCoverageTarget): string {
  if (target.kind === "stock") return "negativt lagersaldo";
  if (target.kind === "sales_order") {
    return `${target.documentNumber}${target.partner ? ` ${target.partner}` : ""}${target.promisedDate ? ` (lovat ${target.promisedDate})` : ""}`;
  }
  const order = `${target.operationSequenceNo !== null ? `Op ${target.operationSequenceNo} på ` : ""}${target.documentNumber}`;
  const ends = endsShort(target.ends);
  return ends ? `${order} (${ends})` : order;
}

// One line per row that comes after what it covers needs it, in the card's
// row order: "Rad 2 (50-2003) kommer 2026-12-05 — behövs 2026-11-24 för
// TO-1050 (KO-1234, lovat 2026-12-04)". Never blocks — the card shows it.
export function needWarningLines(coverage: PurchaseOrderCoverage | null, rows: readonly { id: string; articleNumber: string }[]): string[] {
  if (!coverage) return [];
  const lines: string[] = [];
  rows.forEach((row, index) => {
    const covered = coverageOfRow(coverage, row.id);
    if (!covered?.late || !covered.arrivalDate) return;
    const needs = covered.targets.filter((t) => t.late).map((t) => `${needText(t)} för ${targetWarningLabel(t)}`);
    lines.push(`Rad ${index + 1} (${row.articleNumber}) kommer ${covered.arrivalDate} — ${needs.join("; ")}.`);
  });
  return lines;
}
