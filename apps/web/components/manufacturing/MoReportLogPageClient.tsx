"use client";

import Link from "next/link";
import { Table, shareTrack } from "../ui/Table";
import { ListExportLink, ListFilterSelect, ListToggleFilter, ListToolbar } from "../ui/ListControls";
import { ListDateRange } from "../ui/ListDateRange";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { TopbarLink } from "../ui/TopbarLink";
import { useCan } from "../PermissionsProvider";
import shellStyles from "../../components/AppShell.module.css";
import { formatStockholmDateTime } from "../../lib/date";
import { formatQuantity } from "../../lib/format";
import { MO_REPORT_TYPE_LABELS, materialLine, moReportLabel, type MoReportLogRow, type MoReportType } from "../../lib/moReportLog";
import type { EmployeeDirectoryEntry, Paged, WorkCenter } from "../../lib/types";

// Tillverkning → Rapporteringslogg (the user 2026-12-09: "en egen rutin för
// att visa det samlat … filtrera på datum etc."): the TO card's
// Rapporteringar for every order. Read only — Ångra is on the TO card, which
// the order number opens (the whole row, like every list).

function quantity(value: string): string {
  return Number(value) !== 0 ? formatQuantity(value) : "–";
}

const muted = { color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 } as const;

export function MoReportLogPageClient({
  log,
  source,
  pageSize,
  workCenters,
  employees,
}: {
  log: Paged<MoReportLogRow>;
  source: string;
  pageSize: number;
  workCenters: WorkCenter[];
  employees: EmployeeDirectoryEntry[];
}) {
  const list = useListRows(log, source);
  const sort = useListSort();
  // The export is the module's read (office), like the TO list's.
  const canExport = useCan()(["office"]);
  const view = useListColumns([
    // As tight as the contents allow, so the whole row fits beside the
    // module panel at 1440 px: the resource stands under the operation (the
    // TO card's "10 — Svets"), the material under the report.
    { key: "createdAt", label: "Tid", width: "116px", sortKey: "createdAt" },
    { key: "orderNumber", label: "Tillverkningsorder", width: "112px", sortKey: "orderNumber" },
    { key: "type", label: "Rapportering", width: shareTrack(140, 3), sortKey: "type" },
    { key: "articleNumber", label: "Artikel", width: shareTrack(110, 2), sortKey: "articleNumber" },
    { key: "sequenceNo", label: "Operation", width: shareTrack(100, 2), sortKey: "sequenceNo" },
    { key: "quantityOk", label: "OK", width: "48px", align: "right" as const, sortKey: "quantityOk" },
    { key: "quantityScrapped", label: "Kasserat", width: "66px", align: "right" as const, sortKey: "quantityScrapped" },
    { key: "quantityReceived", label: "Inlevererat", width: "78px", align: "right" as const, sortKey: "quantityReceived" },
    { key: "hours", label: "Timmar", width: "58px", align: "right" as const, sortKey: "hours" },
    { key: "reportedBy", label: "Av", width: shareTrack(80), sortKey: "reportedBy" },
  ]);

  // Inactive resources and employees still have reports — all are offered.
  const typeOptions = (Object.entries(MO_REPORT_TYPE_LABELS) as [MoReportType, string][]).map(([value, label]) => ({ value, label }));
  const resourceOptions = [...workCenters]
    .sort((a, b) => a.code.localeCompare(b.code, "sv", { numeric: true }))
    .map((wc) => ({ value: wc.id, label: `${wc.code} · ${wc.name}` }));
  const employeeOptions = [...employees]
    .sort((a, b) => a.name.localeCompare(b.name, "sv"))
    .map((e) => ({ value: e.id, label: e.active ? e.name : `${e.name} (slutat)` }));

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Rapporteringslogg</div>
          <div className={shellStyles.meta}>{log.total.toLocaleString("sv-SE")} rapporteringar</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <TopbarLink href="/tillverkning/ordrar">Tillverkningsordrar</TopbarLink>
          <HelpLink chapter="tillverkning" anchor="rapporteringslogg" label="Hjälp om rapporteringsloggen" />
        </div>
      </div>

      <ListToolbar placeholder="Sök order, artikel, anställd eller IO…">
        <ListFilterSelect param="type" allLabel="Alla rapporteringar" ariaLabel="Filtrera på rapportering" options={typeOptions} />
        {resourceOptions.length > 0 && (
          <ListFilterSelect param="workCenterId" allLabel="Alla resurser" ariaLabel="Filtrera på resurs" options={resourceOptions} />
        )}
        {employeeOptions.length > 0 && (
          <ListFilterSelect param="employeeId" allLabel="Alla anställda" ariaLabel="Filtrera på anställd" options={employeeOptions} />
        )}
        <ListDateRange idPrefix="reportLog" />
        <ListToggleFilter param="hideUndone" label="Dölj ångrade" />
        {canExport && <ListExportLink endpoint="/api/v1/manufacturing-reports/csv" />}
        {view.chooser}
      </ListToolbar>

      <Table<MoReportLogRow>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        sums={{
          quantityOk: (r) => ({ value: Number(r.quantityOk), kind: "quantity", unit: r.unitCode ?? undefined }),
          quantityScrapped: (r) => ({ value: Number(r.quantityScrapped), kind: "quantity", unit: r.unitCode ?? undefined }),
          quantityReceived: (r) => ({ value: Number(r.quantityReceived), kind: "quantity", unit: r.unitCode ?? undefined }),
          hours: (r) => (r.hours !== null ? { value: Number(r.hours), kind: "quantity", unit: "h" } : null),
        }}
        emptyText="Inga rapporteringar matchar sökningen"
        renderCell={(row, key) => {
          // An undone report stays as history, struck through (the card's way).
          const undone = row.undoneAt !== null;
          const style = undone ? { color: "var(--color-text-muted)", textDecoration: "line-through" } : undefined;
          switch (key) {
            case "createdAt":
              return <span style={style}>{formatStockholmDateTime(row.createdAt)}</span>;
            case "orderNumber":
              return <Link href={`/tillverkning/ordrar/${row.manufacturingOrderId}`}>{row.orderNumber}</Link>;
            case "type":
              return (
                <span>
                  <span style={style}>{moReportLabel(row)}</span>
                  {undone && (
                    <div style={muted}>
                      Ångrad {formatStockholmDateTime(row.undoneAt)}
                      {row.undoneByName ? ` av ${row.undoneByName}` : ""}
                    </div>
                  )}
                  {Number(row.quantityReceived) > 0 && (row.receiptLocationName || row.receiptBatchNumber) && (
                    <div style={muted}>
                      Inlevererat till {row.receiptLocationName ?? "–"}
                      {row.receiptBatchNumber ? ` · batch ${row.receiptBatchNumber}` : ""}
                    </div>
                  )}
                  {row.materials.length > 0 && <div style={muted}>Material: {materialLine(row.materials)}</div>}
                </span>
              );
            case "articleNumber":
              return (
                <span style={style}>
                  {row.articleNumber}
                  <div style={muted}>{row.articleName}</div>
                </span>
              );
            case "sequenceNo":
              return (
                <span style={style}>
                  {row.sequenceNo !== null ? (
                    <>
                      {row.sequenceNo}
                      {row.operationDescription ? ` ${row.operationDescription}` : ""}
                    </>
                  ) : (
                    "–"
                  )}
                  {row.workCenterCode && (
                    <div style={muted}>
                      {row.workCenterCode} {row.workCenterName}
                    </div>
                  )}
                </span>
              );
            case "quantityOk":
            case "quantityScrapped":
            case "quantityReceived":
              return <span style={style}>{quantity(row[key])}</span>;
            case "hours":
              return <span style={style}>{row.hours !== null ? quantity(row.hours) : "–"}</span>;
            case "reportedBy":
              return <span style={style}>{row.employeeName ?? row.userName ?? "–"}</span>;
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
