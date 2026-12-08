"use client";

import { useEffect, useState } from "react";
import { Modal } from "../ui/Modal";
import { FormError } from "../ui/Form";
import { TableSkeleton } from "../ui/Table";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { notify } from "../../lib/notice";
import type { AccountOption, SupplierPaymentDetail, SystemSettings } from "../../lib/types";
import { registeredPaymentText, SupplierPaymentRegistrationForm } from "./SupplierPaymentRegistrationForm";

// Registrera betalning in a dialog (Betalningsläge, 2026-12-08): for an
// invoice paid in the internet bank, from its card or from the ticked rows
// under Att betala / Öppna poster — the Betalningar page's form, with the
// supplier given and the invoices ticked. The accounts and the tolerance are
// read when the dialog opens (the pages behind it do not need them).
export function SupplierPaymentDialog({
  open,
  supplier,
  invoiceIds,
  onClose,
  onDone,
}: {
  open: boolean;
  supplier: { id: string; name: string };
  invoiceIds: string[];
  onClose: () => void;
  onDone: (payment: SupplierPaymentDetail) => void;
}) {
  const [setup, setSetup] = useState<{ accounts: AccountOption[]; bankAccount: string; tolerance: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || setup) return;
    let cancelled = false;
    Promise.all([apiFetch<AccountOption[]>("/api/v1/account-options"), apiFetch<SystemSettings>("/api/v1/settings")])
      .then(([accounts, settings]) => {
        if (!cancelled) setSetup({ accounts, bankAccount: settings.postingBank, tolerance: settings.paymentTolerance });
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, "Kunde inte hämta betalkontona."));
      });
    return () => {
      cancelled = true;
    };
  }, [open, setup]);

  return (
    <Modal open={open} onClose={onClose} title="Registrera betalning" wide>
      {open && (
        <>
          <p style={{ marginTop: 0 }}>
            För en betalning som redan är gjord i internetbanken. Fakturan blir Betald när betalningen stänger det öppna
            beloppet, och betalningen bokförs i serie U.
          </p>
          <FormError>{error}</FormError>
          {setup ? (
            <SupplierPaymentRegistrationForm
              key={invoiceIds.join(",")}
              supplier={supplier}
              initialInvoiceIds={invoiceIds}
              accounts={setup.accounts}
              defaultBankAccount={setup.bankAccount}
              tolerance={setup.tolerance}
              framed={false}
              onCancel={onClose}
              onDone={(payment) => {
                notify({ message: registeredPaymentText(payment), tone: "success" });
                onDone(payment);
              }}
            />
          ) : (
            !error && <TableSkeleton label="Hämtar betalkonton…" rows={2} />
          )}
        </>
      )}
    </Modal>
  );
}
