"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormActions, FormError, FormHint, FormNotice } from "../ui/Form";
import { Modal } from "../ui/Modal";
import { useCan } from "../PermissionsProvider";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { notify } from "../../lib/notice";
import {
  PURCHASE_REMINDER_BLOCKER_TEXTS,
  PURCHASE_REMINDER_KIND_LABELS,
  purchaseReminderBlocker,
  type PurchaseReminderKindValue,
} from "../../lib/purchaseReminder";
import type { PurchaseOrder, SystemSettings } from "../../lib/types";

// Påminn om … in the purchase order list (2026-12-08, the user: "Tillåt att
// man skickar flera samtidigt. Visa en varning om det är fler än en satt
// gräns i systeminställningarna som skickas samtidigt"): the ticked orders,
// one reminder each with the sender's own template (the server fills it in
// on the supplier's language), sent one at a time. Orders the kind does not
// apply to are left out and named; above the limit (System → Inställningar,
// Varna vid fler påminnelser än) the dialog warns and the button says so.

export function usePurchaseOrderSelection() {
  const [selected, setSelected] = useState<Map<string, PurchaseOrder>>(new Map());
  return {
    selected,
    rows: [...selected.values()],
    toggle(order: PurchaseOrder) {
      setSelected((current) => {
        const next = new Map(current);
        if (next.has(order.id)) next.delete(order.id);
        else next.set(order.id, order);
        return next;
      });
    },
    clear: () => setSelected(new Map()),
  };
}
export type PurchaseOrderSelection = ReturnType<typeof usePurchaseOrderSelection>;

export function PurchaseOrderCheckbox({ order, selection }: { order: PurchaseOrder; selection: PurchaseOrderSelection }) {
  return (
    <Checkbox aria-label={`Välj ${order.orderNumber}`} checked={selection.selected.has(order.id)} onChange={() => selection.toggle(order)} />
  );
}

export function PurchaseReminderBar({ selection, visibleIds }: { selection: PurchaseOrderSelection; visibleIds: Set<string> }) {
  const can = useCan();
  const [kind, setKind] = useState<PurchaseReminderKindValue | null>(null);
  const rows = selection.rows;
  if (rows.length === 0 || !can(["inkop"])) return null;
  const offPage = rows.filter((r) => !visibleIds.has(r.id)).length;
  return (
    <>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <span>
          {rows.length} valda{offPage > 0 && ` (${offPage} på andra sidor)`}
        </span>
        <Button variant="ghost" size="small" onClick={selection.clear}>
          Rensa val
        </Button>
        <Button variant="secondary" onClick={() => setKind("confirmation")}>
          Påminn om ordererkännande…
        </Button>
        <Button variant="secondary" onClick={() => setKind("delivery")}>
          Påminn om leverans…
        </Button>
      </div>
      {kind && (
        <PurchaseReminderBulkDialog
          kind={kind}
          orders={rows}
          onClose={() => setKind(null)}
          onDone={() => {
            setKind(null);
            selection.clear();
          }}
        />
      )}
    </>
  );
}

interface Outcome {
  order: PurchaseOrder;
  error: string | null;
}

function PurchaseReminderBulkDialog({
  kind,
  orders,
  onClose,
  onDone,
}: {
  kind: PurchaseReminderKindValue;
  orders: PurchaseOrder[];
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [limit, setLimit] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiFetch<SystemSettings>("/api/v1/settings")
      .then((settings) => !cancelled && setLimit(settings.purchaseReminderWarnLimit))
      .catch(() => !cancelled && setLimit(null));
    return () => {
      cancelled = true;
    };
  }, []);

  const label = PURCHASE_REMINDER_KIND_LABELS[kind].toLowerCase();
  // The list does not know the rows left: the status decides here, the
  // server has the last word per order.
  const applicable = orders.filter((o) => purchaseReminderBlocker(kind, o.status, 1) === null);
  const skipped = orders.filter((o) => purchaseReminderBlocker(kind, o.status, 1) !== null);
  const overLimit = limit !== null && applicable.length > limit;
  const sending = progress !== null && outcomes === null;

  async function send() {
    setError(null);
    const done: Outcome[] = [];
    for (const [index, order] of applicable.entries()) {
      setProgress(index + 1);
      try {
        await apiFetch(`/api/v1/purchase-orders/${order.id}/reminders`, { method: "POST", body: JSON.stringify({ kind }) });
        done.push({ order, error: null });
      } catch (err) {
        done.push({ order, error: apiErrorMessage(err, "Påminnelsen kunde inte skickas.") });
      }
    }
    setOutcomes(done);
    const sentCount = done.filter((o) => o.error === null).length;
    if (sentCount > 0) {
      notify({ message: sentCount === 1 ? `1 påminnelse om ${label} skickades.` : `${sentCount} påminnelser om ${label} skickades.`, tone: "success" });
    }
    router.refresh();
    if (done.every((o) => o.error === null)) onDone();
  }

  return (
    <Modal open onClose={sending ? () => {} : outcomes ? onDone : onClose} title={`Påminn om ${label}`}>
      <FormError>{error}</FormError>
      {outcomes ? (
        <>
          <FormNotice>
            {outcomes.filter((o) => o.error === null).length} av {outcomes.length} påminnelser skickades. De som inte gick iväg:
          </FormNotice>
          <ul>
            {outcomes
              .filter((o) => o.error !== null)
              .map((o) => (
                <li key={o.order.id}>
                  <strong>{o.order.orderNumber}</strong> ({o.order.supplierName}): {o.error}
                </li>
              ))}
          </ul>
          <FormActions>
            <Button variant="primary" onClick={onDone}>
              Stäng
            </Button>
          </FormActions>
        </>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            {applicable.length === 1 ? "1 påminnelse" : `${applicable.length} påminnelser`} om {label} — ett mejl per inköpsorder till
            orderns mottagare, med din e-postmall <strong>Påminnelse om {label}</strong> (Mina inställningar) på
            leverantörens språk och inköpsordern som PDF{kind === "delivery" ? ", och raderna som återstår med sina datum" : ""}.
          </p>
          {applicable.length > 0 && (
            <ul style={{ maxHeight: 220, overflowY: "auto", margin: "0 0 12px", paddingLeft: 20 }}>
              {applicable.map((o) => (
                <li key={o.id}>
                  <strong>{o.orderNumber}</strong> · {o.supplierName}
                </li>
              ))}
            </ul>
          )}
          {skipped.length > 0 && (
            <FormHint>
              Hoppas över ({skipped.length}): {skipped.map((o) => o.orderNumber).join(", ")} —{" "}
              {PURCHASE_REMINDER_BLOCKER_TEXTS[purchaseReminderBlocker(kind, skipped[0]!.status, 1)!].toLowerCase()}.
            </FormHint>
          )}
          {overLimit && (
            <FormNotice>
              Du är på väg att skicka {applicable.length} påminnelser samtidigt — fler än gränsen {limit} under System →
              Inställningar. Kontrollera urvalet innan du skickar.
            </FormNotice>
          )}
          <FormActions>
            <Button variant="primary" disabled={applicable.length === 0 || sending} onClick={() => void send()}>
              {sending
                ? `Skickar ${progress} av ${applicable.length}…`
                : overLimit
                  ? `Skicka ${applicable.length} påminnelser ändå`
                  : applicable.length === 1
                    ? "Skicka påminnelsen"
                    : `Skicka ${applicable.length} påminnelser`}
            </Button>
            <Button variant="ghost" disabled={sending} onClick={onClose}>
              Avbryt
            </Button>
          </FormActions>
        </>
      )}
    </Modal>
  );
}
