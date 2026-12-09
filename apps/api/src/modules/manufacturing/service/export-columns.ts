// F2: CSV columns for GET /manufacturing-orders/csv — mirrors
// ManufacturingOrdersPageClient.tsx's Table column order/labels
// (apps/web/components/manufacturing/ManufacturingOrdersPageClient.tsx).
import type { ManufacturingOrderStatus, MoReportType } from "@navet/shared";
import { formatCsvDecimal, type CsvColumn } from "@navet/shared";
import type { ReportLogRow } from "../repository/report-log.js";
import type { WorkCenterOperationRow } from "../repository/work-center-operations.js";

// Server-side mirror of the web's MANUFACTURING_ORDER_STATUS_PILL labels
// (apps/web/lib/types.ts) — duplicated rather than shared across the app
// boundary. Also the TO printout's Status line (manufacturing.service.ts).
export const MANUFACTURING_ORDER_STATUS_LABELS: Record<ManufacturingOrderStatus, string> = {
  planned: "Planerad",
  released: "Frisläppt",
  in_progress: "Pågår",
  done: "Klar",
  closed: "Stängd",
  cancelled: "Makulerad",
};

export interface ManufacturingOrderExportRow {
  orderNumber: string;
  articleNumber: string;
  articleName: string;
  quantity: string | number;
  dueDate: string | null;
  status: ManufacturingOrderStatus;
}

export const manufacturingOrderExportColumns: CsvColumn<ManufacturingOrderExportRow>[] = [
  { label: "Ordernummer", value: (r) => r.orderNumber },
  { label: "Artikel", value: (r) => `${r.articleNumber} — ${r.articleName}` },
  { label: "Antal", value: (r) => r.quantity, format: "number" },
  { label: "Färdigt", value: (r) => r.dueDate, format: "date" },
  { label: "Status", value: (r) => MANUFACTURING_ORDER_STATUS_LABELS[r.status] },
];

// Rapporteringslogg: the report's label, as the TO card and the list say it
// (the web's moReportLabel in apps/web/lib/moReportLog.ts —
// web-mo-report-log.test.ts keeps them equal).
export function moReportLabel(row: { type: MoReportType; kind: string; purchaseOrderNumber: string | null }): string {
  switch (row.type) {
    case "migration":
      if (row.kind === "completion") return "Slutför order (före loggen)";
      if (row.kind === "material") return "Materialuttag (före loggen)";
      return "Rapporterat före loggen";
    case "completion":
      return "Slutför order";
    case "material":
      return "Materialuttag";
    case "auto_close":
      return "Automatisk utstämpling";
    case "stamp_correction":
      return "Rättad stämpling";
    case "manual_report":
      return "Manuell rapport";
    case "stamp":
      return "Utstämpling";
    case "purchase_receipt":
      return `Inleverans ${row.purchaseOrderNumber ?? "IO"}`;
    case "operation":
      return "Slutför operation";
  }
}

function iso(value: Date | string | null): string | null {
  return value instanceof Date ? value.toISOString() : value;
}

// GET /manufacturing-reports/csv (and /xlsx) — the Rapporteringslogg's
// columns (MoReportLogPageClient), the material as one text per report.
export const manufacturingReportExportColumns: CsvColumn<ReportLogRow>[] = [
  { label: "Tid", value: (r) => iso(r.createdAt), format: "datetime" },
  { label: "Rapportering", value: (r) => moReportLabel(r) },
  { label: "Tillverkningsorder", value: (r) => r.orderNumber },
  { label: "Artikelnummer", value: (r) => r.articleNumber },
  { label: "Benämning", value: (r) => r.articleName },
  { label: "Operation", value: (r) => r.sequenceNo },
  { label: "Resurs", value: (r) => (r.workCenterCode ? `${r.workCenterCode} ${r.workCenterName}` : "") },
  { label: "OK", value: (r) => r.quantityOk, format: "number" },
  { label: "Kasserat", value: (r) => r.quantityScrapped, format: "number" },
  { label: "Inlevererat", value: (r) => r.quantityReceived, format: "number" },
  { label: "Enhet", value: (r) => r.unitCode ?? "" },
  { label: "Timmar", value: (r) => r.hours, format: "number" },
  {
    label: "Material",
    value: (r) =>
      r.materials
        .map((m) => `${m.articleNumber} ${formatCsvDecimal(m.quantity)}${m.unitCode ? ` ${m.unitCode}` : ""}${m.locationName ? ` (${m.locationName})` : ""}`)
        .join(", "),
  },
  { label: "Av", value: (r) => r.employeeName ?? r.userName ?? "" },
  { label: "Ångrad", value: (r) => iso(r.undoneAt), format: "datetime" },
  { label: "Ångrad av", value: (r) => r.undoneByName ?? "" },
];

// GET /work-centers/:id/routing-operations/csv (and /xlsx) — Resursens
// operationer i beredningen (WorkCenterOperationsPageClient). Times in
// minutes as stored (the beredning's own unit is a display preference);
// the lego prices are empty on an own resource's operations.
export const workCenterOperationExportColumns: CsvColumn<WorkCenterOperationRow>[] = [
  { label: "Artikelnummer", value: (r) => r.articleNumber },
  { label: "Benämning", value: (r) => r.articleName },
  { label: "Artikelstatus", value: (r) => (r.articleActive ? "Aktiv" : "Inaktiv") },
  { label: "Operation", value: (r) => r.sequenceNo },
  { label: "Beskrivning", value: (r) => r.description ?? "" },
  { label: "Roll", value: (r) => (r.role === "ordinary" ? "Ordinarie" : `Alternativ ${r.rank}`) },
  { label: "Ordinarie resurs", value: (r) => (r.role === "alternative" ? `${r.ordinaryWorkCenterCode} ${r.ordinaryWorkCenterName}` : "") },
  { label: "Ställtid (min)", value: (r) => r.setupTime, format: "decimal" },
  { label: "Tid/enhet (min/st)", value: (r) => r.runTimePerUnit, format: "decimal" },
  { label: "Cykeltid (min/st)", value: (r) => r.cycleTimePerUnit, format: "decimal" },
  { label: "Kalkyl", value: (r) => (r.costingOnly ? "Ja" : "Nej") },
  // Operations from it on open TOs, still waiting on the resource.
  { label: "Öppna TO", value: (r) => r.openOrderOperations },
  { label: "Leverantör", value: (r) => r.subcontractSupplierName ?? "" },
  { label: "Ställpris", value: (r) => r.setupPrice, format: "money" },
  { label: "Transportkostnad", value: (r) => r.transportPrice, format: "money" },
  { label: "Styckpris", value: (r) => r.unitPrice, format: "decimal" },
];
