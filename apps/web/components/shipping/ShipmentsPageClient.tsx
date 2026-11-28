"use client";

import Link from "next/link";
import { HelpLink } from "../ui/HelpLink";
import { ListFilterSelect, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { StatusPill } from "../ui/StatusPill";
import { Table } from "../ui/Table";
import shellStyles from "../AppShell.module.css";
import listStyles from "../../app/forsaljning/ordrar/page.module.css";
import { SHIPMENT_STATUS_LABELS, SHIPMENT_STATUS_PILL, shipmentStatusLabel } from "../../lib/shipping";
import type { Customer, Paged, ShipmentListRow } from "../../lib/types";

export function ShipmentsPageClient({
  shipments,
  source,
  customers,
  pageSize,
}: {
  shipments: Paged<ShipmentListRow>;
  source: string;
  customers: Customer[];
  pageSize: number;
}) {
  const list = useListRows(shipments, source);
  const sort = useListSort();
  const view = useListColumns([
    { key: "shipmentNumber", label: "Försändelse", width: "120px", sortKey: "shipmentNumber" },
    { key: "customerName", label: "Kund", width: "1.4fr", sortKey: "customerName" },
    { key: "deliveryNumbers", label: "Följesedlar", width: "1fr", sortKey: "deliveryNumbers" },
    { key: "carrier", label: "Transportör", width: "1.2fr", sortKey: "carrier" },
    { key: "trackingNumber", label: "Fraktsedelsnr", width: "1fr", sortKey: "trackingNumber" },
    { key: "pickupDate", label: "Upphämtning", width: "120px", sortKey: "pickupDate" },
    { key: "status", label: "Status", width: "120px", sortKey: "status" },
    { key: "tracking", label: "Spårning", width: "1.2fr", sortKey: "tracking" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Försändelser</div>
          <div className={shellStyles.meta}>Transporter från följesedlar, bokade via en förmedlare eller med eget fraktsätt</div>
        </div>
        <HelpLink chapter="forsaljning" anchor="frakt" label="Hjälp om frakt" />
      </div>

      <ListToolbar placeholder="Sök försändelse, kund, följesedel eller fraktsedelsnr…">
        <ListFilterSelect
          param="status"
          allLabel="Alla statusar"
          ariaLabel="Filtrera på status"
          options={Object.entries(SHIPMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <ListFilterSelect
          param="customerId"
          allLabel="Alla kunder"
          ariaLabel="Filtrera på kund"
          options={customers.map((c) => ({ value: c.id, label: `${c.customerNumber} ${c.name}` }))}
        />
        {view.chooser}
      </ListToolbar>

      <Table<ShipmentListRow>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText="Inga försändelser matchar sökningen"
        renderCell={(s, key) => {
          switch (key) {
            case "shipmentNumber":
              return (
                <Link href={`/forsaljning/forsandelser/${s.id}`} className={listStyles.rowLink}>
                  {s.shipmentNumber}
                </Link>
              );
            case "customerName":
              return s.customerName;
            case "deliveryNumbers":
              return s.deliveryNumbers ?? "–";
            case "carrier":
              // A manual shipment has only its Speditör, no product.
              return s.carrierName ? [s.carrierName, s.productName].filter(Boolean).join(" · ") : "–";
            case "trackingNumber":
              return s.trackingNumber ?? "–";
            case "pickupDate":
              return s.pickupDate;
            case "status":
              return <StatusPill status={SHIPMENT_STATUS_PILL[s.status]} label={shipmentStatusLabel(s.status, s.provider)} compact />;
            case "tracking":
              return s.trackingException ? (
                <span style={{ color: "var(--status-stopped-text)" }}>{s.trackingText ?? "–"}</span>
              ) : (
                s.trackingText ?? "–"
              );
            default:
              return null;
          }
        }}
      />
      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
