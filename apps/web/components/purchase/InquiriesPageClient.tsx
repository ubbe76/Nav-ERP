"use client";

import { useState } from "react";
import Link from "next/link";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { ListExportLink, ListToolbar, ListMultiFilter } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { INQUIRY_FILTER } from "../../lib/statusFilters";
import { useListColumns } from "../ui/ListColumns";
import { NewInquiryForm } from "./NewInquiryForm";
import { INQUIRY_STATUS_PILL, type Inquiry, type Paged } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import styles from "../../app/inkop/ordrar/page.module.css";
import { HelpLink } from "../ui/HelpLink";
import { useNewFromQuery } from "../../lib/useNewFromQuery";
import { TopbarLink } from "../ui/TopbarLink";

export function InquiriesPageClient({ inquiries, source, pageSize }: { inquiries: Paged<Inquiry>; source: string; pageSize: number }) {
  const list = useListRows(inquiries, source);
  const sort = useListSort();
  const [modalOpen, setModalOpen] = useState(false);
  // + Ny … from a favourite or a hub link (?ny=1).
  useNewFromQuery(() => setModalOpen(true));

  const view = useListColumns([
    { key: "inquiryNumber", label: "Nummer", width: "140px", sortKey: "inquiryNumber" },
    { key: "supplierName", label: "Leverantör", width: "1fr", sortKey: "supplierName" },
    { key: "status", label: "Status", width: "160px", sortKey: "status" },
    { key: "expectedDeliveryDate", label: "Önskat leveransdatum", width: "180px", sortKey: "expectedDeliveryDate" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Förfrågningar</div>
          <div className={shellStyles.meta}>{inquiries.total.toLocaleString("sv-SE")} förfrågningar</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <TopbarLink href="/inkop/ordrar">Inköpsorder</TopbarLink>
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Ny förfrågan
          </Button>
          <HelpLink chapter="inkop" anchor="forfragningar-prisforfragan" label="Hjälp om förfrågningar" />
        </div>
      </div>

      <ListToolbar placeholder="Sök förfrågansnummer eller leverantör…">
        <ListMultiFilter filter={INQUIRY_FILTER} allLabel="Alla statusar" ariaLabel="Filtrera på status" />
        <ListExportLink endpoint="/api/v1/inquiries/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<Inquiry>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText="Inga förfrågningar matchar sökningen"
        renderCell={(inquiry, key) => {
          switch (key) {
            case "inquiryNumber":
              return (
                <Link href={`/inkop/forfragningar/${inquiry.id}`} className={styles.rowLink}>
                  {inquiry.inquiryNumber}
                </Link>
              );
            case "supplierName":
              return inquiry.supplierName;
            case "status": {
              const pill = INQUIRY_STATUS_PILL[inquiry.status];
              return <StatusPill status={pill.status} label={pill.label} compact />;
            }
            case "expectedDeliveryDate":
              return inquiry.expectedDeliveryDate ?? "–";
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Ny förfrågan">
        <NewInquiryForm />
      </Modal>
    </>
  );
}
