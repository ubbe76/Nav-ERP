"use client";

import Link from "next/link";
import { Table, shareTrack } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { ListExportLink, ListFilterSelect, ListToggleFilter, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { TopbarLink } from "../ui/TopbarLink";
import shellStyles from "../../components/AppShell.module.css";
import { formatUnitPrice } from "../../lib/format";
import { formatRunTime } from "../../lib/runTime";
import type { Paged, WorkCenter, WorkCenterOperation } from "../../lib/types";

// Tillverkning → Resurser → Operationer i beredningen (the user 2026-12-09:
// "lista upp alla operationer som är kopplade till en resurs i
// beredningen"): every routing operation the resource is the ordinarie or
// an alternativ resurs of, with the times it runs it with. Read only — the
// article opens on its Beredning tab, where the operation is changed.

const muted = { color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 } as const;

function minutes(value: string): string {
  return `${Number(value).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} min`;
}

function kronor(value: string | null): string {
  return value !== null ? `${Number(value).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr` : "—";
}

export function WorkCenterOperationsPageClient({
  workCenter,
  operations,
  source,
  pageSize,
}: {
  workCenter: WorkCenter;
  operations: Paged<WorkCenterOperation>;
  source: string;
  pageSize: number;
}) {
  const list = useListRows(operations, source);
  const sort = useListSort();
  const lego = workCenter.type === "subcontract";
  const view = useListColumns(
    lego
      ? [
          { key: "articleNumber", label: "Artikel", width: shareTrack(160, 2), sortKey: "articleNumber" },
          { key: "sequenceNo", label: "Op", width: "56px", align: "right" as const, sortKey: "sequenceNo" },
          { key: "description", label: "Beskrivning", width: shareTrack(120, 2), sortKey: "description" },
          { key: "supplier", label: "Leverantör", width: shareTrack(120, 2) },
          { key: "setupPrice", label: "Ställpris", width: "120px", align: "right" as const },
          { key: "unitPrice", label: "Styckpris", width: "100px", align: "right" as const },
        ]
      : [
          { key: "articleNumber", label: "Artikel", width: shareTrack(160, 2), sortKey: "articleNumber" },
          { key: "sequenceNo", label: "Op", width: "56px", align: "right" as const, sortKey: "sequenceNo" },
          { key: "description", label: "Beskrivning", width: shareTrack(120, 2), sortKey: "description" },
          { key: "role", label: "Roll", width: shareTrack(120), sortKey: "role" },
          { key: "setupTime", label: "Ställtid", width: "96px", align: "right" as const, sortKey: "setupTime" },
          { key: "runTimePerUnit", label: "Tid/enhet", width: "120px", align: "right" as const, sortKey: "runTimePerUnit" },
        ]
  );

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>
            {workCenter.code} {workCenter.name}
          </div>
          <div className={shellStyles.meta}>
            {operations.total.toLocaleString("sv-SE")} {operations.total === 1 ? "operation" : "operationer"} i beredningen
          </div>
        </div>
        <div className={shellStyles.topbarActions}>
          {lego ? (
            <TopbarLink href="/tillverkning/legoresurser">Legoresurser</TopbarLink>
          ) : (
            <TopbarLink href="/tillverkning/resurser">Resurser</TopbarLink>
          )}
          <HelpLink chapter="tillverkning" anchor="operationer-i-beredningen" label="Hjälp om resursens operationer" />
        </div>
      </div>

      <ListToolbar placeholder="Sök artikel eller operation…">
        {/* A legoresurs is never an alternative (#15) — nothing to choose. */}
        {!lego && (
          <ListFilterSelect
            param="role"
            allLabel="Ordinarie och alternativ"
            ariaLabel="Filtrera på roll"
            options={[
              { value: "ordinary", label: "Ordinarie" },
              { value: "alternative", label: "Alternativ" },
            ]}
          />
        )}
        <ListToggleFilter param="activeOnly" label="Bara aktiva artiklar" />
        <ListExportLink endpoint={`/api/v1/work-centers/${workCenter.id}/routing-operations/csv`} />
        {view.chooser}
      </ListToolbar>

      <Table<WorkCenterOperation>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText={/[?&](search|role|activeOnly)=/.test(source) ? "Inga operationer matchar sökningen" : "Resursen används inte i någon beredning"}
        renderCell={(row, key) => {
          switch (key) {
            case "articleNumber":
              return (
                <span>
                  <Link href={`/artiklar/${row.articleId}?flik=beredning`}>{row.articleNumber}</Link>
                  {!row.articleActive && (
                    <>
                      {" "}
                      <StatusPill status="draft" label="Inaktiv" compact />
                    </>
                  )}
                  <div style={muted}>{row.articleName}</div>
                </span>
              );
            case "sequenceNo":
              return row.sequenceNo;
            case "description":
              return (
                <span>
                  {row.description ?? "–"}
                  {row.costingOnly && <div style={muted}>Kalkyl — bara i förkalkylen</div>}
                </span>
              );
            case "role":
              return row.role === "ordinary" ? (
                "Ordinarie"
              ) : (
                <span>
                  Alternativ {row.rank}
                  <div style={muted}>
                    Ordinarie: {row.ordinaryWorkCenterCode} {row.ordinaryWorkCenterName}
                  </div>
                </span>
              );
            case "setupTime":
              return (
                <span>
                  {minutes(row.setupTime)}
                  {row.role === "alternative" && row.setupFromOrdinary && <div style={muted}>som ordinarie</div>}
                </span>
              );
            case "runTimePerUnit":
              return (
                <span>
                  {formatRunTime(row.runTimePerUnit, row.timeUnit)}
                  {row.cycleTimePerUnit !== null && <div style={muted}>Cykeltid {formatRunTime(row.cycleTimePerUnit, row.timeUnit)}</div>}
                  {row.role === "alternative" && row.runFromOrdinary && <div style={muted}>som ordinarie</div>}
                </span>
              );
            case "supplier":
              return row.subcontractSupplierName ?? "–";
            case "setupPrice":
              return (
                <span>
                  {kronor(row.setupPrice)}
                  {row.transportPrice !== null && <div style={muted}>Transport {kronor(row.transportPrice)}</div>}
                </span>
              );
            case "unitPrice":
              return row.unitPrice !== null ? `${formatUnitPrice(row.unitPrice)} kr` : "—";
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
