"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { documentLanguageOf } from "../../lib/documentLanguage";
import type { PurchaseOrder } from "../../lib/types";
import { SendEmailModal } from "../mail/MailSection";

// Maila on a purchase order outside its card — Skapa det som saknas'
// result and Försörjning's Att göra (KO → TO → inköp etapp 1 and 6). The
// order is read first: its supplier (Kopia), the recipient (purchaseOrderRecipient)
// and the supplier's language, as the IO card's own mail.
export interface PurchaseOrderMailTarget {
  id: string;
  orderNumber: string;
}

export function PurchaseOrderMailModal({
  target,
  onClose,
  onSent,
}: {
  target: PurchaseOrderMailTarget | null;
  onClose: () => void;
  onSent: (purchaseOrderId: string) => void;
}) {
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  useEffect(() => {
    setOrder(null);
    if (!target) return;
    let cancelled = false;
    apiFetch<PurchaseOrder>(`/api/v1/purchase-orders/${target.id}`)
      .then((o) => {
        if (!cancelled) setOrder(o);
      })
      .catch(() => {
        if (!cancelled) onClose();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id]);

  if (!target || !order || order.id !== target.id) return null;
  return (
    <SendEmailModal
      open
      onClose={onClose}
      config={{
        label: "Maila",
        modalTitle: `Skicka ${order.orderNumber} via e-post`,
        endpoint: `/api/v1/purchase-orders/${order.id}/send-email`,
        ccSupplierId: order.supplierId,
        mail: { kind: "purchaseOrder", language: documentLanguageOf(order.supplierLanguage), values: { number: order.orderNumber, supplier: order.supplierName } },
      }}
      defaultTo={order.defaultRecipient ?? ""}
      drawingCount={0}
      onSuccess={() => onSent(order.id)}
    />
  );
}
