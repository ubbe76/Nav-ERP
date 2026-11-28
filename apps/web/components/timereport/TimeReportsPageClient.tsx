"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { ListExportLink, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import buttonStyles from "../ui/Button.module.css";
import { NewTimeReportForm } from "./NewTimeReportForm";
import { TIME_KIND_LABELS, type EmployeeDirectoryEntry, type Paged, type TimeReport } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import styles from "../../app/tillverkning/tidrapporter/page.module.css";
import { HelpLink } from "../ui/HelpLink";
import { useCanOpenPersonal } from "../PermissionsProvider";
import { formatQuantity } from "../../lib/format";
import { useNewFromQuery } from "../../lib/useNewFromQuery";

export function TimeReportsPageClient({
  reports,
  source,
  employees,
  pageSize,
  timeKindSplit,
}: {
  reports: Paged<TimeReport>;
  source: string;
  employees: EmployeeDirectoryEntry[];
  pageSize: number;
  timeKindSplit: boolean;
}) {
  const router = useRouter();
  const list = useListRows(reports, source);
  const sort = useListSort();
  const canOpenPersonal = useCanOpenPersonal();
  const [modalOpen, setModalOpen] = useState(false);
  // + Ny … from a favourite or a hub link (?ny=1).
  useNewFromQuery(() => setModalOpen(true));

  const view = useListColumns([
    { key: "employeeName", label: "Anställd", width: "1fr", sortKey: "employeeName" },
    { key: "manufacturingOrderNumber", label: "Tillverkningsorder", width: "160px", sortKey: "manufacturingOrderNumber" },
    { key: "operationSequenceNo", label: "Operation", width: "160px", sortKey: "operationSequenceNo" },
    { key: "date", label: "Datum", width: "120px", sortKey: "date" },
    { key: "hours", label: "Timmar", width: "100px", align: "right" as const, sortKey: "hours" },
    { key: "kind", label: "Typ", width: "110px", sortKey: "kind" },
    { key: "source", label: "Källa", width: "110px", sortKey: "source" },
    { key: "note", label: "Anteckning", width: "1fr", sortKey: "note" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Tidrapporter</div>
          <div className={shellStyles.meta}>{reports.total.toLocaleString("sv-SE")} rapporter</div>
        </div>
        <div className={shellStyles.topbarActions}>
          {canOpenPersonal && (
            <Link href="/personal/anstallda" className={`${buttonStyles.button} ${buttonStyles.ghost}`}>
              Anställda
            </Link>
          )}
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Ny tidrapport
          </Button>
          <HelpLink chapter="tillverkning" anchor="tidrapporter" label="Hjälp om tidrapporter" />
        </div>
      </div>

      <ListToolbar placeholder="Sök anställd eller ordernummer…">
        <ListExportLink endpoint="/api/v1/time-reports/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<TimeReport>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        sums={{ hours: (r) => ({ value: Number(r.hours), kind: "quantity", unit: "h" }) }}
        emptyText="Inga tidrapporter matchar sökningen"
        renderCell={(row, key) => {
          switch (key) {
            case "manufacturingOrderNumber":
              return (
                <Link href={`/tillverkning/ordrar/${row.manufacturingOrderId}`} className={styles.rowLink}>
                  {row.manufacturingOrderNumber}
                </Link>
              );
            case "operationSequenceNo":
              return `${row.operationSequenceNo} — ${row.workCenterName}`;
            case "hours":
              return formatQuantity(row.hours);
            case "kind":
              return row.kind ? TIME_KIND_LABELS[row.kind] : "–";
            case "source":
              return row.source === "terminal" ? "Stämpling" : "Manuell";
            case "note":
              return row.note ?? "–";
            default:
              return row[key as keyof TimeReport];
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Ny tidrapport">
        <NewTimeReportForm
          employees={employees}
          timeKindSplit={timeKindSplit}
          onSuccess={() => {
            setModalOpen(false);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}
