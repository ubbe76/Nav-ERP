"use client";

import { useState } from "react";
import Link from "next/link";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { ListExportLink, ListFilterSelect, ListToolbar, useListNavigation } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { NewSupplierInvoiceForm } from "./SupplierInvoicesPageClient";
import { formatMoney } from "../../lib/format";
import type { Paged, PurchaseInvoiceBasisEntry, Supplier } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import listStyles from "../../app/inkop/ordrar/page.module.css";
import controlStyles from "../ui/ListControls.module.css";
import { formatStockholmDate } from "../../lib/date";

export function PurchaseInvoiceBasisPageClient({
  basis,
  source,
  suppliers,
  pageSize,
}: {
  basis: Paged<PurchaseInvoiceBasisEntry>;
  source: string;
  suppliers: Supplier[];
  pageSize: number;
}) {
  const list = useListRows(basis, source);
  const sort = useListSort();
  // The order to create an invoice for (opens the create dialog prefilled).
  const [createFor, setCreateFor] = useState<PurchaseInvoiceBasisEntry | null>(null);

  const view = useListColumns([
    { key: "orderNumber", label: "Ordernr", width: "140px", sortKey: "orderNumber" },
    { key: "supplierName", label: "Leverantör", width: "1.4fr", sortKey: "supplierName" },
    { key: "receivedAt", label: "Mottaget", width: "130px", sortKey: "receivedAt" },
    { key: "receivedValue", label: "Mottaget värde", width: "160px", align: "right" as const, sortKey: "receivedValue" },
    { key: "invoiceStatus", label: "Fakturastatus", width: "1fr", sortKey: "invoiceRegistrationNumber" },
    { key: "id", label: "", width: "150px", align: "right" as const },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Fakturaunderlag</div>
          <div className={shellStyles.meta}>{basis.total.toLocaleString("sv-SE")} inlevererade order</div>
        </div>
        <HelpLink chapter="inkop" anchor="fakturaunderlag" label="Hjälp om fakturaunderlag" />
      </div>

      <ListToolbar placeholder="Sök ordernummer eller leverantör…">
        <ListFilterSelect
          param="supplierId"
          allLabel="Alla leverantörer"
          ariaLabel="Filtrera på leverantör"
          options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
        />
        <InvoicedFilter />
        <ListExportLink endpoint="/api/v1/purchase-invoice-basis/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<PurchaseInvoiceBasisEntry>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        sums={{ receivedValue: (row) => ({ value: Number(row.receivedValue), kind: "money", unit: row.currency }) }}
        emptyText="Inga inlevererade order matchar urvalet"
        renderCell={(row, key) => {
          switch (key) {
            case "orderNumber":
              return (
                <Link href={`/inkop/ordrar/${row.id}`} className={listStyles.rowLink}>
                  {row.orderNumber}
                </Link>
              );
            case "supplierName":
              return row.supplierName;
            case "receivedAt":
              return row.receivedAt ? formatStockholmDate(row.receivedAt) : "–";
            case "receivedValue":
              return `${formatMoney(row.receivedValue)} ${row.currency}`;
            case "invoiceStatus":
              return row.invoiceId ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <StatusPill status="done" label="Fakturerad" compact />
                  <Link href={`/inkop/leverantorsfakturor/${row.invoiceId}`} className={listStyles.rowLink}>
                    {row.invoiceRegistrationNumber}
                  </Link>
                </span>
              ) : (
                <span style={{ color: "var(--color-text-muted)" }}>Ej fakturerad</span>
              );
            case "id":
              return row.invoiceId ? null : (
                <Button type="button" size="small" variant="primary" onClick={() => setCreateFor(row)}>
                  Skapa faktura
                </Button>
              );
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />

      <Modal
        open={createFor !== null}
        onClose={() => setCreateFor(null)}
        title={createFor ? `Ny leverantörsfaktura — ${createFor.orderNumber}` : ""}
      >
        {createFor && (
          <NewSupplierInvoiceForm initialSupplierId={createFor.supplierId} initialOrderId={createFor.id} />
        )}
      </Modal>
    </>
  );
}

// Fakturastatus-filter — defaults to the worklist (ej fakturerade) when no
// param is set, so the list and the select agree.
function InvoicedFilter() {
  const { params, setFilter } = useListNavigation();
  const value = params.get("invoiced") ?? "uninvoiced";
  return (
    <div className={controlStyles.filter}>
      <div className={controlStyles.selectWrap}>
        <select
          className={controlStyles.select}
          value={value}
          onChange={(e) => setFilter("invoiced", e.target.value)}
          aria-label="Filtrera på fakturastatus"
        >
          <option value="uninvoiced">Ej fakturerade</option>
          <option value="invoiced">Fakturerade</option>
          <option value="all">Alla</option>
        </select>
        <span className={controlStyles.chevron}>▾</span>
      </div>
    </div>
  );
}
