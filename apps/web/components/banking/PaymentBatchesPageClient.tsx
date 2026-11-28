"use client";

import Link from "next/link";
import { GatedLink } from "../ui/GatedLink";
import { HelpLink } from "../ui/HelpLink";
import { ListFilterSelect, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { StatusPill } from "../ui/StatusPill";
import { Table } from "../ui/Table";
import { PAYMENT_BATCH_STATUS } from "../../lib/banking";
import { currencyLabel } from "../../lib/currency";
import { formatStockholmDate } from "../../lib/date";
import { batchTotals } from "../../lib/currencyTotals";
import { formatMoney } from "../../lib/format";
import type { Paged, PaymentBatchListRow } from "../../lib/types";
import shellStyles from "../AppShell.module.css";
import listStyles from "../../app/inkop/ordrar/page.module.css";

export function PaymentBatchesPageClient({ batches, source, pageSize }: { batches: Paged<PaymentBatchListRow>; source: string; pageSize: number }) {
  const list = useListRows(batches, source);
  const sort = useListSort();
  const view = useListColumns([
    { key: "batchNumber", label: "Nummer", width: "110px", sortKey: "batchNumber" },
    { key: "status", label: "Status", width: "140px", sortKey: "status" },
    { key: "itemCount", label: "Poster", width: "80px", align: "right" as const, sortKey: "itemCount" },
    { key: "totalAmount", label: "Belopp", width: "170px", align: "right" as const, sortKey: "totalAmount" },
    { key: "earliestExecutionDate", label: "Betalningsdag", width: "130px", sortKey: "earliestExecutionDate" },
    { key: "exportedAt", label: "Exporterad", width: "130px", sortKey: "exportedAt" },
    { key: "confirmedCount", label: "Bekräftade", width: "1fr", sortKey: "confirmedCount" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Betalfiler</div>
          <div className={shellStyles.meta}>{batches.total.toLocaleString("sv-SE")} betalningsomgångar</div>
        </div>
        <HelpLink chapter="inkop" anchor="betalfiler" label="Hjälp om betalfiler" />
      </div>
      <ListToolbar placeholder="Sök nummer…">
        <ListFilterSelect
          param="status"
          allLabel="Alla statusar"
          ariaLabel="Filtrera på status"
          options={Object.entries(PAYMENT_BATCH_STATUS).map(([value, s]) => ({ value, label: s.label }))}
        />
        <GatedLink href="/inkop/bankfiler">Läs in bankfil</GatedLink>
        {view.chooser}
      </ListToolbar>
      <Table<PaymentBatchListRow>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText="Inga betalfiler än — skapa en från Öppna poster"
        renderCell={(row, key) => {
          switch (key) {
            case "batchNumber":
              return (
                <Link href={`/inkop/betalfiler/${row.id}`} className={listStyles.rowLink}>
                  {row.batchNumber}
                </Link>
              );
            case "status":
              return <StatusPill status={PAYMENT_BATCH_STATUS[row.status]!.pill} label={PAYMENT_BATCH_STATUS[row.status]!.label} />;
            case "itemCount":
              return row.itemCount;
            case "totalAmount":
              // One line per currency — never one sum over several.
              return (
                <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                  {batchTotals(row).map((t) => (
                    <span key={t.currency}>
                      {formatMoney(t.amount)} {currencyLabel(t.currency)}
                    </span>
                  ))}
                </span>
              );
            case "earliestExecutionDate":
              return row.earliestExecutionDate ?? "–";
            case "exportedAt":
              return formatStockholmDate(row.exportedAt);
            case "confirmedCount":
              return row.status === "exported" ? `${row.confirmedCount} av ${row.itemCount}` : row.status === "confirmed" ? "Alla" : "–";
            default:
              return null;
          }
        }}
      />
      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
