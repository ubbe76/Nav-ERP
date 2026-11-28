"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import buttonStyles from "../ui/Button.module.css";
import { NewCustomerForm } from "./NewCustomerForm";
import { ListExportLink, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import type { Customer, Paged } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import { HelpLink } from "../ui/HelpLink";
import { useCan } from "../PermissionsProvider";
import { useNewFromQuery } from "../../lib/useNewFromQuery";
import { TopbarLink } from "../ui/TopbarLink";

export function CustomersPageClient({ customers, source, pageSize }: { customers: Paged<Customer>; source: string; pageSize: number }) {
  const router = useRouter();
  const canImport = useCan()(["admin"]);
  const [modalOpen, setModalOpen] = useState(false);
  // + Ny … from a favourite or a hub link (?ny=1).
  useNewFromQuery(() => setModalOpen(true));

  const list = useListRows(customers, source);
  const sort = useListSort();
  const view = useListColumns([
    { key: "customerNumber", label: "Kundnr", width: "110px", sortKey: "customerNumber" },
    { key: "name", label: "Namn", width: "1fr", sortKey: "name" },
    { key: "city", label: "Postort", width: "180px", sortKey: "city" },
    { key: "currency", label: "Valuta", width: "90px", sortKey: "currency" },
    { key: "active", label: "Status", width: "120px", sortKey: "active" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Kunder</div>
          <div className={shellStyles.meta}>{customers.total.toLocaleString("sv-SE")} kunder</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <TopbarLink href="/forsaljning/ordrar">Kundordrar</TopbarLink>
          {canImport && (
            <Link href="/kunder/import" className={`${buttonStyles.button} ${buttonStyles.ghost}`}>
              Importera
            </Link>
          )}
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Ny kund
          </Button>
          <HelpLink chapter="forsaljning" anchor="kunder" label="Hjälp om kunder" />
        </div>
      </div>

      <ListToolbar placeholder="Sök kundnummer eller namn…">
        <ListExportLink endpoint="/api/v1/customers/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<Customer>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText="Inga kunder matchar sökningen"
        renderCell={(customer, key) => {
          switch (key) {
            case "customerNumber":
              return customer.customerNumber;
            case "name":
              return (
                <Link href={`/kunder/${customer.id}`} style={{ color: "inherit" }}>
                  <strong>{customer.name}</strong>
                </Link>
              );
            case "city":
              return customer.city ?? "–";
            case "currency":
              return customer.currency;
            case "active":
              return customer.active ? (
                <StatusPill status="running" label="Aktiv" compact />
              ) : (
                <StatusPill status="draft" label="Inaktiv" compact />
              );
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Ny kund">
        <NewCustomerForm
          onSuccess={() => {
            setModalOpen(false);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}
