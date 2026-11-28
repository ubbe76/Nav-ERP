"use client";

import Link from "next/link";
import { Table } from "../ui/Table";
import { ListExportLink, ListFilterSelect, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { StatusPill } from "../ui/StatusPill";
import { formatStockholmDateTime } from "../../lib/date";
import { STOCK_COUNT_STATUS_LABELS, type Paged, type StockCountSession } from "../../lib/types";
import { usePlaceLabels } from "./WarehouseMode";

const PILL_STATUS = { open: "running", posted: "done", cancelled: "stopped" } as const;

const COLUMNS = [
  { key: "countNumber", label: "Nummer", width: "120px", sortKey: "countNumber" },
  { key: "location", label: "Lagerplats", width: "1fr", sortKey: "locationName" },
  { key: "status", label: "Status", width: "130px", sortKey: "status" },
  { key: "blocksTransactions", label: "Spärr", width: "90px", sortKey: "blocksTransactions" },
  { key: "counted", label: "Räknade", width: "110px", align: "right" as const },
  { key: "createdAt", label: "Skapad", width: "160px", sortKey: "createdAt" },
];

// Lager → Inventering: the toolbar and the table — a client part of the
// server page so the list has Kolumner (choice, widths, order).
export function StockCountsList({ sessions, source, pageSize }: { sessions: Paged<StockCountSession>; source: string; pageSize: number }) {
  const list = useListRows(sessions, source);
  const sort = useListSort();
  const placeLabels = usePlaceLabels();
  const view = useListColumns(COLUMNS);
  return (
    <>
      <ListToolbar placeholder="Sök INV-nummer eller lagerplats…">
        <ListFilterSelect
          param="status"
          allLabel="Alla statusar"
          ariaLabel="Filtrera på status"
          options={Object.entries(STOCK_COUNT_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <ListExportLink endpoint="/api/v1/stock-counts/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<StockCountSession>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText="Inga inventeringar ännu"
        renderCell={(row, key) => {
          switch (key) {
            case "countNumber":
              return <Link href={`/lager/inventering/${row.id}`}>{row.countNumber}</Link>;
            case "location":
              return placeLabels.place(row.warehouseName, row.locationName);
            case "status":
              return <StatusPill status={PILL_STATUS[row.status]} label={STOCK_COUNT_STATUS_LABELS[row.status]} compact />;
            case "blocksTransactions":
              return row.blocksTransactions ? "Ja" : "Nej";
            case "counted":
              return `${row.countedCount} / ${row.rowCount}`;
            case "createdAt":
              return formatStockholmDateTime(row.createdAt);
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
