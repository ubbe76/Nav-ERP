"use client";

import Link from "next/link";
import { Table } from "../ui/Table";
import { ListFilterSelect, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { GatedLink } from "../ui/GatedLink";
import { formatQuantity } from "../../lib/format";
import { formatStockholmDate } from "../../lib/date";
import { STOCK_BATCH_ORIGIN_LABELS, type Paged, type StockBatchListRow } from "../../lib/types";

const COLUMNS = [
  { key: "batchNumber", label: "Batch", width: "180px", sortKey: "batchNumber" },
  { key: "article", label: "Artikel", width: "1fr", sortKey: "articleNumber" },
  { key: "kind", label: "Sort", width: "120px", sortKey: "kind" },
  { key: "origin", label: "Ursprung", width: "130px", sortKey: "origin" },
  { key: "expiresOn", label: "Utgångsdatum", width: "150px", sortKey: "expiresOn" },
  { key: "createdAt", label: "Skapad", width: "110px", sortKey: "createdAt" },
  { key: "quantity", label: "Saldo", width: "120px", align: "right" as const, sortKey: "quantity" },
];

// Lager → Spårbarhet without ?batch=: find a batch; the row opens its trace.
export function BatchesList({ batches, source, pageSize }: { batches: Paged<StockBatchListRow>; source: string; pageSize: number }) {
  const list = useListRows(batches, source);
  const sort = useListSort();
  const view = useListColumns(COLUMNS);
  return (
    <>
      <ListToolbar placeholder="Sök batch- eller serienummer, artikelnummer eller benämning…">
        <ListFilterSelect
          param="kind"
          allLabel="Alla"
          ariaLabel="Filtrera på sort"
          options={[
            { value: "batch", label: "Batch" },
            { value: "serial", label: "Serienummer" },
          ]}
        />
        <ListFilterSelect
          param="expiry"
          allLabel="Alla utgångsdatum"
          ariaLabel="Filtrera på utgångsdatum"
          options={[
            { value: "due", label: "Utgår" },
            { value: "expired", label: "Utgångna" },
          ]}
        />
        {view.chooser}
      </ListToolbar>
      <Table<StockBatchListRow>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        sums={{ quantity: (row) => ({ value: Number(row.quantity), kind: "quantity", unit: row.unitCode }) }}
        emptyText="Inga batcher matchar sökningen"
        renderCell={(row, key) => {
          switch (key) {
            case "batchNumber":
              return (
                <>
                  <Link href={`/lager/sparbarhet?batch=${row.id}`} style={{ color: "var(--accent-fg)" }}>
                    {row.batchNumber}
                  </Link>
                  {row.burnt ? <span style={{ color: "var(--status-stopped-text)" }}> — bränt</span> : null}
                </>
              );
            case "kind":
              return row.kind === "serial" ? "Serienummer" : "Batch";
            case "article":
              return (
                <>
                  <GatedLink href={`/artiklar/${row.articleId}`} style={{ color: "var(--accent-fg)" }}>
                    {row.articleNumber}
                  </GatedLink>{" "}
                  {row.articleName}
                </>
              );
            case "origin":
              return STOCK_BATCH_ORIGIN_LABELS[row.origin] ?? row.origin;
            case "expiresOn":
              if (!row.expiresOn) return "—";
              return row.expired ? (
                <span style={{ color: "var(--status-stopped-text)", fontWeight: 600 }}>{row.expiresOn} — utgången</span>
              ) : (
                row.expiresOn
              );
            case "createdAt":
              return formatStockholmDate(row.createdAt);
            case "quantity":
              return `${formatQuantity(row.quantity)} ${row.unitCode}`;
            default:
              return "";
          }
        }}
      />
      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
