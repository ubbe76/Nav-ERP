"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormError, FormHint } from "../ui/Form";
import { useCan } from "../PermissionsProvider";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatCurrencyAmounts, sumByCurrency } from "../../lib/currencyTotals";
import {
  payableSelectBlocker,
  paymentFileBlocker,
  paymentRegistrationBlocker,
  type PayableInvoice,
} from "../../lib/supplierInvoiceStage";
import { SupplierPaymentDialog } from "./SupplierPaymentDialog";

// Betala (Betalningsläge, 2026-12-08): the ticked invoices under Att betala
// (Leverantörsfakturor) and Öppna poster, and the two ways to pay them —
// Skapa betalfil (Nav writes the file the bank pays from) or Registrera
// betalning… (already paid in the internet bank). Kept as rows, not ids, so
// the selection survives paging and filtering.
export function usePayableSelection<T extends PayableInvoice>() {
  const [selected, setSelected] = useState<Map<string, T>>(new Map());
  return {
    selected,
    rows: [...selected.values()],
    toggle(row: T) {
      setSelected((current) => {
        const next = new Map(current);
        if (next.has(row.id)) next.delete(row.id);
        else next.set(row.id, row);
        return next;
      });
    },
    clear: () => setSelected(new Map()),
  };
}

export type PayableSelectionState<T extends PayableInvoice> = ReturnType<typeof usePayableSelection<T>>;

// The row's checkbox; an invoice in a live payment file cannot be ticked.
export function PayableCheckbox<T extends PayableInvoice>({ row, selection }: { row: T; selection: PayableSelectionState<T> }) {
  const can = useCan();
  const reason = payableSelectBlocker(row);
  return (
    <span title={reason ?? undefined}>
      <Checkbox
        aria-label={`Välj ${row.registrationNumber}`}
        checked={selection.selected.has(row.id)}
        disabled={reason !== null || !can(["inkop"])}
        onChange={() => selection.toggle(row)}
      />
    </span>
  );
}

export function PayableSelectionBar<T extends PayableInvoice>({
  selection,
  visibleIds,
  bankMissing,
}: {
  selection: PayableSelectionState<T>;
  // The rows on the page — the ones ticked elsewhere are counted apart.
  visibleIds: Set<string>;
  bankMissing: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const rows = selection.rows;
  if (rows.length === 0 && !error) return null;

  const offPage = rows.filter((r) => !visibleIds.has(r.id)).length;
  // Never one sum over several currencies.
  const total = formatCurrencyAmounts(sumByCurrency(rows, (r) => ({ currency: r.currency, amount: r.openAmount })));
  const fileBlocker = paymentFileBlocker(rows, bankMissing);
  const registrationBlocker = paymentRegistrationBlocker(rows);

  async function createBatch() {
    setPending(true);
    setError(null);
    try {
      const batch = await apiFetch<{ id: string }>("/api/v1/payment-batches", {
        method: "POST",
        body: JSON.stringify({ invoiceIds: rows.map((r) => r.id) }),
      });
      router.push(`/inkop/betalfiler/${batch.id}`);
    } catch (err) {
      setError(apiErrorMessage(err, "Betalfilen kunde inte skapas."));
      setPending(false);
    }
  }

  return (
    <>
      {rows.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <span>
              {rows.length} valda
              {offPage > 0 && ` (${offPage} på andra sidor)`} · {total}
            </span>
            <Button variant="ghost" size="small" onClick={selection.clear} disabled={pending}>
              Rensa val
            </Button>
            <Button onClick={createBatch} disabled={pending || fileBlocker !== null} title={fileBlocker ?? undefined}>
              Skapa betalfil
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDialogOpen(true)}
              disabled={pending || registrationBlocker !== null}
              title={registrationBlocker ?? undefined}
            >
              Registrera betalning…
            </Button>
          </div>
          <FormHint>
            <strong>Skapa betalfil</strong> skriver en fil att ladda upp i internetbanken — fakturorna blir betalda när
            banken har bekräftat betalningen. <strong>Registrera betalning…</strong> är för fakturor som redan är betalda
            i internetbanken.
          </FormHint>
          {fileBlocker && <FormHint>Betalfil: {fileBlocker}</FormHint>}
          {registrationBlocker && <FormHint>Registrera betalning: {registrationBlocker}</FormHint>}
        </div>
      )}
      {error && <FormError>{error}</FormError>}
      {rows.length > 0 && registrationBlocker === null && (
        <SupplierPaymentDialog
          open={dialogOpen}
          supplier={{ id: rows[0]!.supplierId, name: rows[0]!.supplierName }}
          invoiceIds={rows.map((r) => r.id)}
          onClose={() => setDialogOpen(false)}
          onDone={() => {
            setDialogOpen(false);
            selection.clear();
            router.refresh();
          }}
        />
      )}
    </>
  );
}
