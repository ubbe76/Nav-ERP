"use client";

import { useState } from "react";
import { Modal } from "../ui/Modal";
import { FormNotice } from "../ui/Form";
import { SegmentedToggle } from "../ui/SegmentedToggle";
import { SendEmailForm, type SendButtonConfig } from "../mail/MailSection";
import { documentLanguageOf } from "../../lib/documentLanguage";
import { notify } from "../../lib/notice";
import {
  defaultPurchaseReminderKind,
  PURCHASE_REMINDER_BLOCKER_TEXTS,
  PURCHASE_REMINDER_KIND_LABELS,
  purchaseReminderBlocker,
  type PurchaseReminderKindValue,
} from "../../lib/purchaseReminder";
import type { PurchaseOrder } from "../../lib/types";

// Påminn leverantör… on the purchase order card (2026-12-08): Ordererkännande
// or Leverans (purchaseReminderBlocker — the API's rule, copied), then the
// send form with the sender's template for the kind (Mina inställningar),
// Kopia among the supplier's contacts and the order as PDF. {rader} stays in
// the text and the server writes the rows left in its place.
export function PurchaseReminderDialog({
  open,
  onClose,
  order,
  rowsLeft,
  defaultTo,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  order: PurchaseOrder;
  // The rows with something left to receive.
  rowsLeft: number;
  defaultTo: string;
  onSent: () => void;
}) {
  const [kind, setKind] = useState<PurchaseReminderKindValue>(defaultPurchaseReminderKind(order.status));
  const blockerOf = (k: PurchaseReminderKindValue) => purchaseReminderBlocker(k, order.status, rowsLeft);
  const blocker = blockerOf(kind);
  const config: SendButtonConfig = {
    label: "Skicka påminnelse",
    modalTitle: "Påminn leverantör",
    endpoint: `/api/v1/purchase-orders/${order.id}/reminders`,
    extraBody: { kind },
    ccSupplierId: order.supplierId,
    mail: {
      kind: kind === "confirmation" ? "purchaseOrderConfirmationReminder" : "purchaseOrderDeliveryReminder",
      language: documentLanguageOf(order.supplierLanguage),
      values: {
        number: order.orderNumber,
        supplier: order.supplierName,
        contact: order.yourReference,
        deliveryDate: order.confirmedDeliveryDate ?? order.expectedDeliveryDate,
      },
    },
  };

  return (
    <Modal open={open} onClose={onClose} title={`Påminn ${order.supplierName}`}>
      {open && (
        <>
          <div style={{ marginBottom: 14 }}>
            <SegmentedToggle<PurchaseReminderKindValue>
              ariaLabel="Påminnelse om"
              value={kind}
              onChange={setKind}
              options={(["confirmation", "delivery"] as const).map((k) => ({
                value: k,
                label: `Om ${PURCHASE_REMINDER_KIND_LABELS[k].toLowerCase()}`,
                disabled: blockerOf(k) !== null,
                title: blockerOf(k) ? PURCHASE_REMINDER_BLOCKER_TEXTS[blockerOf(k)!] : undefined,
              }))}
            />
          </div>
          {blocker ? (
            <FormNotice>{PURCHASE_REMINDER_BLOCKER_TEXTS[blocker]}.</FormNotice>
          ) : (
            <SendEmailForm
              key={kind}
              config={config}
              defaultTo={defaultTo}
              drawingCount={0}
              attachmentNote={
                kind === "delivery"
                  ? "Inköpsordern bifogas som PDF. {rader} ersätts med raderna som återstår och deras datum när mejlet skickas."
                  : "Inköpsordern bifogas som PDF."
              }
              onCancel={onClose}
              onSuccess={() => {
                notify({ message: `Påminnelsen om ${PURCHASE_REMINDER_KIND_LABELS[kind].toLowerCase()} skickades till ${order.supplierName}.`, tone: "success" });
                onSent();
              }}
            />
          )}
        </>
      )}
    </Modal>
  );
}
