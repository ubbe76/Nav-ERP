"use client";

import { useState } from "react";
import { VerificationRef } from "../economy/VerificationRef";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { Button } from "../ui/Button";
import { StatusPill } from "../ui/StatusPill";
import { ListExportLink, ListFilterSelect, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { FormNotice } from "../ui/Form";
import { PaymentRegistrationForm } from "./PaymentRegistrationForm";
import { currencyLabel, exchangeDifferenceText, SEK } from "../../lib/currency";
import { formatMoney } from "../../lib/format";
import type { AccountOption, Customer, Paged, PaymentDetail, PaymentHeader } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import listStyles from "../../app/forsaljning/ordrar/page.module.css";

// A cancelled (makulerad) payment reads as struck through, like an undone
// receipt or report elsewhere — the Makulerad pill alone is just another colour.
const CANCELLED_TEXT = { color: "var(--color-text-muted)", textDecoration: "line-through" } as const;

export function PaymentsPageClient({
  payments,
  source,
  customers,
  accounts,
  defaultBankAccount,
  tolerance,
  initialInvoiceId,
  canOpenVerifications,
  pageSize,
}: {
  payments: Paged<PaymentHeader>;
  source: string;
  customers: Customer[];
  accounts: AccountOption[];
  defaultBankAccount: string;
  tolerance: number;
  initialInvoiceId?: string;
  canOpenVerifications: boolean;
  pageSize: number;
}) {
  const router = useRouter();
  // Valuta: the SEK column only when the page has a payment in another currency.
  const list = useListRows(payments, source);
  const sort = useListSort();
  const anyForeign = list.rows.some((p) => p.currency !== SEK);
  // Opens straight into the registration panel when linked with ?invoice=
  // (an invoice's "Registrera betalning" action, Task 8).
  const [panelOpen, setPanelOpen] = useState(Boolean(initialInvoiceId));
  // What the last registration did — for a payment in another currency, its
  // kursdifferens (positive = kursvinst).
  const [registered, setRegistered] = useState<string | null>(null);

  function onRegistered(payment: PaymentDetail) {
    setPanelOpen(false);
    setRegistered(
      payment.currency === SEK
        ? `Betalning ${payment.paymentNumber} registrerades.`
        : `Betalning ${payment.paymentNumber} registrerades — ${exchangeDifferenceText(payment.exchangeRateDifferenceSek, formatMoney)}${
            Number(payment.bankFeeSek) > 0 ? `, bankavgift ${formatMoney(payment.bankFeeSek)} kr` : ""
          }.`
    );
    router.refresh();
  }

  const view = useListColumns([
    { key: "paymentNumber", label: "BET-nr", width: "110px", sortKey: "paymentNumber" },
    { key: "paymentDate", label: "Datum", width: "120px", sortKey: "paymentDate" },
    { key: "customerName", label: "Kund", width: "1.4fr", sortKey: "customerName" },
    { key: "amount", label: "Belopp", width: "130px", align: "right" as const, sortKey: "amount" },
    ...(anyForeign ? [{ key: "amountSek", label: "Insatt i SEK", width: "130px", align: "right" as const, sortKey: "amountSek" }] : []),
    { key: "bankAccountNumber", label: "Konto", width: "110px", sortKey: "bankAccountNumber" },
    { key: "verificationDisplayNumber", label: "Verifikat", width: "120px", sortKey: "verificationDisplayNumber" },
    { key: "status", label: "Status", width: "130px", sortKey: "status" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Betalningar</div>
          <div className={shellStyles.meta}>{payments.total.toLocaleString("sv-SE")} betalningar</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <Button type="button" variant="primary" onClick={() => setPanelOpen((v) => !v)}>
            {panelOpen ? "Avbryt registrering" : "+ Registrera betalning"}
          </Button>
          <HelpLink chapter="forsaljning" anchor="registrera-betalning" label="Hjälp om betalningar" />
        </div>
      </div>

      {registered && !panelOpen && <FormNotice style={{ marginBottom: 14 }}>{registered}</FormNotice>}

      {panelOpen && (
        <PaymentRegistrationForm
          customers={customers}
          accounts={accounts}
          defaultBankAccount={defaultBankAccount}
          tolerance={tolerance}
          initialInvoiceId={initialInvoiceId}
          onDone={onRegistered}
        />
      )}

      <ListToolbar placeholder="Sök BET-nr eller kund…">
        <ListFilterSelect
          param="customerId"
          allLabel="Alla kunder"
          ariaLabel="Filtrera på kund"
          options={customers.map((c) => ({ value: c.id, label: c.name }))}
        />
        <ListExportLink endpoint="/api/v1/payments/csv" />
        {view.chooser}
      </ListToolbar>

      <Table<PaymentHeader>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        // A cancelled payment moved no money, so it adds up to nothing.
        sums={{
          amount: (p) => (p.cancelledAt !== null ? null : { value: Number(p.amount), kind: "money", unit: p.currency }),
          amountSek: (p) => (p.cancelledAt !== null || p.currency === SEK ? null : { value: Number(p.amountSek), kind: "money", unit: SEK }),
        }}
        emptyText="Inga betalningar matchar sökningen"
        renderCell={(payment, key) => {
          switch (key) {
            case "paymentNumber":
              return (
                <Link style={payment.cancelledAt !== null ? CANCELLED_TEXT : undefined} href={`/forsaljning/betalningar/${payment.id}`} className={listStyles.rowLink}>
                  {payment.paymentNumber}
                </Link>
              );
            case "paymentDate":
              return payment.paymentDate;
            case "customerName":
              return payment.customerName;
            case "amount":
              return <span style={payment.cancelledAt !== null ? CANCELLED_TEXT : undefined}>{`${formatMoney(payment.amount)} ${currencyLabel(payment.currency)}`}</span>;
            case "amountSek":
              // Only a payment in another currency has a SEK figure of its own.
              return payment.currency === SEK ? "–" : `${formatMoney(payment.amountSek)} kr`;
            case "bankAccountNumber":
              return payment.bankAccountNumber;
            case "verificationDisplayNumber":
              // A pure kvittning never booked a verification — that absence
              // is meaningful, so it's shown as such. A real verifikat's
              // number is shown to everyone, linked only for those who may
              // open Ekonomi → Verifikat (VerificationRef).
              if (payment.verificationId === null) {
                return <span title="Kvittning (inget verifikat)">—</span>;
              }
              return (
                <VerificationRef id={payment.verificationId} displayNumber={payment.verificationDisplayNumber} canOpen={canOpenVerifications} />
              );
            case "status":
              return payment.cancelledAt === null ? (
                <StatusPill status="done" label="Registrerad" compact />
              ) : (
                <StatusPill status="stopped" label="Makulerad" compact />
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
