"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "../../../lib/api";
import { confirmDialog } from "../../../lib/confirm";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { rowsFollowQuestion, rowsKeepingOwnConfirmedDate } from "../../../lib/purchaseRowConfirmation";
import { askBumpRevision } from "../../../lib/revision";
import { useUnsavedGuard } from "../../../lib/unsavedGuard";
import { useSupplierDeliveryDateSuggestion } from "../../../lib/useDeliveryDateSuggestion";
import type { PurchaseOrder, PurchaseOrderRow } from "../../../lib/types";
import { DateInput } from "../../ui/DateInput";
import { DeliveryDateHint } from "../../ui/DeliveryDateHint";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import frame from "../Mobile.module.css";
import { mobilePurchaseOrderHref } from "./labels";
import styles from "./MobilePurchase.module.css";

// Ändra on the mobile inköpsorder card: the header fields a phone is used
// for — the dates, the supplier's order number, the references and the note.
// The same PATCH as the desktop card's Orderhuvud, with only these fields
// (the header PATCH leaves what is left out alone: villkor, växelkurs,
// projekt, frakt and leveransadress stay the desktop card's). The two
// questions are the desktop card's too: whether rows with their own
// Bekräftat leveransdatum follow a new one in the header, and the revision —
// not asked when only Leverantörens ordernummer changed (the supplier's
// answer, purchase.md).
export function MobilePurchaseHeaderForm({ order, rows }: { order: PurchaseOrder; rows: PurchaseOrderRow[] }) {
  const router = useRouter();
  const card = mobilePurchaseOrderHref(order.id);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(order.expectedDeliveryDate ?? "");
  const [confirmedDeliveryDate, setConfirmedDeliveryDate] = useState(order.confirmedDeliveryDate ?? "");
  const [supplierOrderNumber, setSupplierOrderNumber] = useState(order.supplierOrderNumber ?? "");
  const [yourReference, setYourReference] = useState(order.yourReference ?? "");
  const [ourReference, setOurReference] = useState(order.ourReference ?? "");
  const [note, setNote] = useState(order.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const dateHint = useSupplierDeliveryDateSuggestion({ supplierId: order.supplierId, date: expectedDeliveryDate, suggest: true });

  const ownSnapshot = JSON.stringify({ expectedDeliveryDate, confirmedDeliveryDate, yourReference, ourReference, note });
  const [ownBaseline] = useState(ownSnapshot);
  const numberChanged = supplierOrderNumber.trim() !== (order.supplierOrderNumber ?? "");
  const ownChanged = ownSnapshot !== ownBaseline;
  const dirty = ownChanged || numberChanged;
  useUnsavedGuard(dirty && !saved);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!dirty) {
      router.push(card);
      return;
    }
    const newConfirmed = confirmedDeliveryDate || null;
    const keeping = rowsKeepingOwnConfirmedDate(rows, order.confirmedDeliveryDate, newConfirmed);
    const rowsFollowConfirmed =
      keeping.length > 0 && (await confirmDialog(rowsFollowQuestion(keeping, newConfirmed!), { confirmLabel: "Uppdatera raderna" }));
    const bumpRevision = ownChanged ? await askBumpRevision(order.revision) : false;
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/purchase-orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          expectedDeliveryDate: expectedDeliveryDate || null,
          confirmedDeliveryDate: newConfirmed,
          ...(rowsFollowConfirmed ? { rowsFollowConfirmed: true } : {}),
          yourReference: yourReference.trim() || null,
          ourReference: ourReference.trim() || null,
          supplierOrderNumber: supplierOrderNumber.trim() || null,
          note: note.trim() || null,
          bumpRevision,
        }),
      });
      setSaved(true);
      router.push(card);
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara"));
      setPending(false);
    }
  }

  return (
    <MobileScreen
      title="Ändra inköpsorder"
      subtitle={`${order.orderNumber} · ${order.supplierName}`}
      back={card}
      bottom={
        <button type="submit" form="mobilePurchaseHeader" className={frame.primary} disabled={pending || !dirty}>
          {pending ? "Sparar…" : "Spara"}
        </button>
      }
    >
      <form id="mobilePurchaseHeader" className={`${styles.form} ${styles.touch}`} onSubmit={save}>
        {error && <MobileNotice tone="error">{error}</MobileNotice>}

        <div className={frame.field}>
          <label className={frame.label} htmlFor="headerExpectedDeliveryDate">
            Önskat leveransdatum
          </label>
          <DateInput id="headerExpectedDeliveryDate" value={expectedDeliveryDate} onValueChange={setExpectedDeliveryDate} />
          <DeliveryDateHint summary={dateHint.summary} warning={dateHint.warning} />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="headerConfirmedDeliveryDate">
            Bekräftat leveransdatum
          </label>
          <DateInput id="headerConfirmedDeliveryDate" value={confirmedDeliveryDate} onValueChange={setConfirmedDeliveryDate} />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="headerSupplierOrderNumber">
            Leverantörens ordernummer
          </label>
          <input
            id="headerSupplierOrderNumber"
            className={frame.input}
            maxLength={50}
            autoComplete="off"
            value={supplierOrderNumber}
            onChange={(e) => setSupplierOrderNumber(e.target.value)}
          />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="headerYourReference">
            Er referens
          </label>
          <input
            id="headerYourReference"
            className={frame.input}
            maxLength={100}
            value={yourReference}
            onChange={(e) => setYourReference(e.target.value)}
          />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="headerOurReference">
            Vår referens
          </label>
          <input
            id="headerOurReference"
            className={frame.input}
            maxLength={100}
            value={ourReference}
            onChange={(e) => setOurReference(e.target.value)}
          />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="headerNote">
            Anteckning
          </label>
          <textarea id="headerNote" className={frame.textarea} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <p className={styles.hint}>Villkor, växelkurs, projekt, frakt och leveransadress ändras på inköpsorderkortet i hela Nav.</p>
      </form>
    </MobileScreen>
  );
}
