"use client";

import { useState } from "react";
import Link from "next/link";
import { OverviewButton } from "../overview/OverviewButton";
import { useSearchParams } from "next/navigation";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { NewPurchaseOrderForm } from "./NewPurchaseOrderForm";
import { FINISHED_HIDDEN_HINT, ListExportLink, ListFilterSelect, ListToolbar, ListMultiFilter, useFinishedHidden } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { PURCHASE_ORDER_FILTER } from "../../lib/statusFilters";
import { useListColumns } from "../ui/ListColumns";
import { PURCHASE_ORDER_STATUS_PILL, type Paged, type PurchaseOrder, type SupplierConfirmation } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import styles from "../../app/inkop/ordrar/page.module.css";
import { HelpLink } from "../ui/HelpLink";
import { TopbarLink } from "../ui/TopbarLink";
import { useCan } from "../PermissionsProvider";
import { formatStockholmDate } from "../../lib/date";
import { PURCHASE_REMINDER_KIND_LABELS } from "../../lib/purchaseReminder";
import { PurchaseOrderCheckbox, PurchaseReminderBar, usePurchaseOrderSelection } from "./PurchaseReminderBulk";

// Bekräftad av leverantör: Ja when every row still to come has a Bekräftat
// leveransdatum (its own or the order's), Delvis when some do, Nej when none
// (an Utkast too) — the CSV export's labels (export-columns.ts); – once the
// order is received, closed or cancelled. Nej and Delvis stand out: the
// supplier still owes a confirmation.
const SUPPLIER_CONFIRMATION: Record<SupplierConfirmation, string> = {
  confirmed: "Ja",
  partial: "Delvis",
  none: "Nej",
};

export function PurchaseOrdersPageClient({ orders, source, pageSize }: { orders: Paged<PurchaseOrder>; source: string; pageSize: number }) {
  // ?ny=1 (the "+ Ny inköpsorder" link on the Inköp page) opens the form at once.
  const [modalOpen, setModalOpen] = useState(useSearchParams().get("ny") === "1");

  const finishedHidden = useFinishedHidden(PURCHASE_ORDER_FILTER);
  const list = useListRows(orders, source);
  const sort = useListSort();
  // Påminn om … (2026-12-08): ticked orders, kept across pages.
  const canRemind = useCan()(["inkop"]);
  const selection = usePurchaseOrderSelection();
  const view = useListColumns([
    // As tight as the contents allow, so the table fits beside the module
    // panel at 1280 px; Leverantör takes the rest. The long heading of
    // Bekräftad av leverantör wraps over its Ja/Delvis/Nej.
    ...(canRemind ? [{ key: "select", label: "", width: "32px" }] : []),
    { key: "orderNumber", label: "Ordernummer", width: "100px", sortKey: "orderNumber" },
    { key: "supplierName", label: "Leverantör", width: "minmax(140px, 1fr)", sortKey: "supplierName" },
    { key: "status", label: "Status", width: "130px", sortKey: "status" },
    { key: "currency", label: "Valuta", width: "60px", sortKey: "currency" },
    { key: "expectedDeliveryDate", label: "Leveransdatum", width: "110px", sortKey: "delivery" },
    { key: "supplierConfirmation", label: "Bekräftad av leverantör", width: "130px", sortKey: "supplierConfirmation" },
    // Påmind: the latest reminder sent, date over its kind.
    { key: "lastReminder", label: "Påmind", width: "90px", sortKey: "lastReminder" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Inköpsordrar</div>
          <div className={shellStyles.meta}>{orders.total.toLocaleString("sv-SE")} ordrar</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <TopbarLink href="/leverantorer">Leverantörer</TopbarLink>
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Ny inköpsorder
          </Button>
          <HelpLink chapter="inkop" anchor="inkopsorder" label="Hjälp om inköpsorder" />
        </div>
      </div>

      <ListToolbar placeholder="Sök ordernummer eller leverantör…">
        <ListMultiFilter filter={PURCHASE_ORDER_FILTER} allLabel="Alla statusar" ariaLabel="Filtrera på status" />
        <ListFilterSelect
          param="kind"
          allLabel="Alla ordertyper"
          ariaLabel="Filtrera på ordertyp"
          options={[
            { value: "lego", label: "Legoinköp" },
            { value: "regular", label: "Övriga inköp" },
          ]}
        />
        <ListExportLink endpoint="/api/v1/purchase-orders/csv" filter={PURCHASE_ORDER_FILTER} />
        {view.chooser}
      </ListToolbar>

      <PurchaseReminderBar selection={selection} visibleIds={new Set(list.rows.map((r) => r.id))} />

      <Table<PurchaseOrder>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText={`Inga ordrar matchar sökningen${finishedHidden ? `. ${FINISHED_HIDDEN_HINT}` : ""}`}
        renderCell={(order, key) => {
          switch (key) {
            case "select":
              return <PurchaseOrderCheckbox order={order} selection={selection} />;
            case "lastReminder":
              return order.lastReminder ? (
                <span style={{ display: "inline-flex", flexDirection: "column", gap: 2 }}>
                  <span>{formatStockholmDate(order.lastReminder.at)}</span>
                  <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                    {PURCHASE_REMINDER_KIND_LABELS[order.lastReminder.kind].toLowerCase()}
                  </span>
                </span>
              ) : (
                "–"
              );
            case "orderNumber":
              return (
                <>
                  <Link href={`/inkop/ordrar/${order.id}`} className={styles.rowLink}>
                    {order.orderNumber}
                  </Link>
                  <OverviewButton target={{ kind: "purchase_order", id: order.id }} label={`Översikt för ${order.orderNumber}`} />
                </>
              );
            case "supplierName":
              return order.supplierName;
            case "status": {
              const pill = PURCHASE_ORDER_STATUS_PILL[order.status];
              return <StatusPill status={pill.status} label={pill.label} compact />;
            }
            case "currency":
              return order.currency;
            case "expectedDeliveryDate":
              return order.nextDeliveryDate ?? order.expectedDeliveryDate ?? "–";
            case "supplierConfirmation": {
              const state = order.supplierConfirmation;
              if (!state) return "–";
              return (
                <span className={state === "confirmed" ? undefined : styles.unconfirmed}>{SUPPLIER_CONFIRMATION[state]}</span>
              );
            }
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Ny inköpsorder">
        <NewPurchaseOrderForm />
      </Modal>
    </>
  );
}
