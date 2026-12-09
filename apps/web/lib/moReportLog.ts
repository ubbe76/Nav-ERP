import { round4 } from "./format";

// Rapporteringslogg (Tillverkning → Rapporteringslogg, the user 2026-12-09)
// and the TO card's Rapporteringar: what a report is called. Pure — the API
// suite loads it (web-mo-report-log.test.ts).
//
// The type is the API's moReportTypeSql (manufacturing/repository/
// report-log.ts), in the same order: a row from before the log first, then
// Slutför order and Materialuttag (their kind), then the operation reports by
// source. The export's labels are the API's moReportLabel
// (manufacturing/service/export-columns.ts) — the test keeps all three equal.

export type MoReportKind = "operation" | "completion" | "material";
export type MoReportSource =
  | "terminal"
  | "card"
  | "purchase_receipt"
  | "migration"
  | "auto_close"
  | "stamp_correction"
  | "manual_report";
export type MoReportType =
  | "stamp"
  | "operation"
  | "purchase_receipt"
  | "material"
  | "completion"
  | "auto_close"
  | "stamp_correction"
  | "manual_report"
  | "migration";

export function moReportType(kind: MoReportKind, source: MoReportSource): MoReportType {
  if (source === "migration") return "migration";
  if (kind === "completion") return "completion";
  if (kind === "material") return "material";
  if (source === "auto_close") return "auto_close";
  if (source === "stamp_correction") return "stamp_correction";
  if (source === "manual_report") return "manual_report";
  if (source === "terminal") return "stamp";
  if (source === "purchase_receipt") return "purchase_receipt";
  return "operation";
}

// The Rapportering filter's choices, in the list's order.
export const MO_REPORT_TYPE_LABELS: Record<MoReportType, string> = {
  stamp: "Utstämpling",
  operation: "Slutför operation",
  manual_report: "Manuell rapport",
  stamp_correction: "Rättad stämpling",
  auto_close: "Automatisk utstämpling",
  purchase_receipt: "Inleverans (lego)",
  material: "Materialuttag",
  completion: "Slutför order",
  migration: "Rapporterat före loggen",
};

// One report's label, as the card and the log show it.
export function moReportLabel(row: { kind: MoReportKind; source: MoReportSource; purchaseOrderNumber: string | null }): string {
  const type = moReportType(row.kind, row.source);
  switch (type) {
    case "migration":
      if (row.kind === "completion") return "Slutför order (före loggen)";
      if (row.kind === "material") return "Materialuttag (före loggen)";
      return "Rapporterat före loggen";
    case "purchase_receipt":
      return `Inleverans ${row.purchaseOrderNumber ?? "IO"}`;
    default:
      return MO_REPORT_TYPE_LABELS[type];
  }
}

export interface MoReportLogMaterial {
  articleNumber: string;
  quantity: string;
  unitCode: string | null;
  locationName: string | null;
  batchNumber: string | null;
  batchKind: "batch" | "serial" | null;
}

// GET /manufacturing-reports — one row per report.
export interface MoReportLogRow {
  id: string;
  type: MoReportType;
  kind: MoReportKind;
  source: MoReportSource;
  manufacturingOrderId: string;
  orderNumber: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  unitCode: string | null;
  moOperationId: string | null;
  sequenceNo: number | null;
  operationDescription: string | null;
  workCenterId: string | null;
  workCenterCode: string | null;
  workCenterName: string | null;
  quantityOk: string;
  quantityScrapped: string;
  quantityReceived: string;
  receiptLocationName: string | null;
  receiptBatchNumber: string | null;
  hours: string | null;
  employeeName: string | null;
  userName: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  createdAt: string;
  undoneAt: string | null;
  undoneByName: string | null;
  materials: MoReportLogMaterial[];
}

// The material line under a report in the log: "1002 2 st, 1003 0,5 kg" —
// one figure per component (a draw split over places or batches added up),
// so the row stays low. Where each part came from is on the TO card and in
// the export.
export function materialLine(materials: MoReportLogMaterial[]): string {
  const byArticle = new Map<string, { quantity: number; unitCode: string | null }>();
  for (const m of materials) {
    const seen = byArticle.get(m.articleNumber);
    byArticle.set(m.articleNumber, { quantity: round4((seen?.quantity ?? 0) + Number(m.quantity)), unitCode: m.unitCode });
  }
  return [...byArticle]
    .map(([articleNumber, m]) => `${articleNumber} ${m.quantity.toLocaleString("sv-SE", { maximumFractionDigits: 4 })}${m.unitCode ? ` ${m.unitCode}` : ""}`)
    .join(", ");
}
