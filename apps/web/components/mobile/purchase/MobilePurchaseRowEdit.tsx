"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "../../../lib/api";
import { confirmDelete } from "../../../lib/confirm";
import { currencyLabel } from "../../../lib/currency";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { formatMoney, formatQuantity } from "../../../lib/format";
import { purchaseRowRemovable } from "../../../lib/purchaseRowEdit";
import { askBumpRevision } from "../../../lib/revision";
import { toUnitQuantity } from "../../../lib/units";
import { useUnsavedGuard } from "../../../lib/unsavedGuard";
import { useSupplierDeliveryDateSuggestion } from "../../../lib/useDeliveryDateSuggestion";
import type { PurchaseOrder, PurchaseOrderRow } from "../../../lib/types";
import { usePurchaseRowEdit } from "../../purchase/usePurchaseRowForm";
import { DateInput } from "../../ui/DateInput";
import { DeliveryDateHint } from "../../ui/DeliveryDateHint";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import frame from "../Mobile.module.css";
import { mobilePurchaseOrderHref } from "./labels";
import styles from "./MobilePurchase.module.css";

// Ändra on one row of the mobile inköpsorder card: quantity and à-pris in the
// row's own unit, the row's dates, and Ställpris on a lego row. The rules
// are usePurchaseRowEdit's (the desktop card's: only what was changed is
// sent, the catalog price follows the quantity until a price is typed). The
// unit is changed on the desktop card.
export function MobilePurchaseRowEdit({ order, row }: { order: PurchaseOrder; row: PurchaseOrderRow }) {
  const router = useRouter();
  const card = mobilePurchaseOrderHref(order.id);
  const [left, setLeft] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  function backToCard() {
    setLeft(true);
    router.push(card);
    router.refresh();
  }
  const edit = usePurchaseRowEdit({
    orderId: order.id,
    supplierId: order.supplierId,
    currency: order.currency,
    revision: order.revision,
    row,
    onDone: backToCard,
  });
  useUnsavedGuard(edit.dirty && !left);
  // Fasta leveransdagar: only the warning for the row's date — an existing
  // row's date is never prefilled.
  const dateHint = useSupplierDeliveryDateSuggestion({
    supplierId: order.supplierId,
    articleId: row.articleId,
    date: edit.fields.date,
    suggest: false,
  });
  const received = toUnitQuantity(Number(row.quantityReceived), row.unitFactor);
  const showSetupPrice = row.moOperationId !== null || row.setupPrice != null;
  const amount = Number(edit.fields.quantity) * Number(edit.fields.price) + (edit.fields.setup.trim() === "" ? 0 : Number(edit.fields.setup));
  const busy = edit.pending || removing;

  function submit(e: FormEvent) {
    e.preventDefault();
    void edit.save();
  }

  async function remove() {
    if (!(await confirmDelete(`Ta bort ${row.articleNumber} ur ordern?`))) return;
    const bumpRevision = await askBumpRevision(order.revision);
    setRemoveError(null);
    setRemoving(true);
    try {
      await apiFetch(`/api/v1/purchase-orders/${order.id}/rows/${row.id}?bumpRevision=${bumpRevision}`, { method: "DELETE" });
      backToCard();
    } catch (err) {
      setRemoveError(apiErrorMessage(err, "Kunde inte ta bort raden"));
      setRemoving(false);
    }
  }

  const error = edit.error ?? removeError;

  return (
    <MobileScreen
      title="Ändra rad"
      subtitle={`${order.orderNumber} · ${row.articleNumber}`}
      back={card}
      bottom={
        <button type="submit" form="mobilePurchaseRowEdit" className={frame.primary} disabled={busy || !edit.dirty}>
          {edit.pending ? "Sparar…" : "Spara"}
        </button>
      }
    >
      <form id="mobilePurchaseRowEdit" className={`${styles.form} ${styles.touch}`} onSubmit={submit}>
        {error && <MobileNotice tone="error">{error}</MobileNotice>}

        <div className={frame.card}>
          <div>
            <div className={styles.rowNumber}>{row.articleNumber}</div>
            <div className={styles.rowName}>{row.articleName}</div>
            {row.moOperationId !== null && row.moOrderNumber !== null && (
              <div className={styles.rowNote}>
                Lego för {row.moOrderNumber} · Op {row.moOperationSequenceNo}
                {row.moOperationDescription ? ` · ${row.moOperationDescription}` : ""}
              </div>
            )}
          </div>
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="editQuantity">
            Antal
          </label>
          <MobileStepper id="editQuantity" value={edit.fields.quantity} onChange={edit.setQuantity} unit={row.unitCode} disabled={busy} />
          {received > 0 && (
            <p className={styles.hint}>
              Mottaget {formatQuantity(received)} {row.unitCode} — antalet kan inte sättas lägre.
            </p>
          )}
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="editUnitPrice">
            Á-pris ({currencyLabel(order.currency)}/{row.unitCode})
          </label>
          <input
            id="editUnitPrice"
            className={frame.input}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            required
            disabled={busy}
            value={edit.fields.price}
            onChange={(e) => edit.typePrice(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
          {edit.priceTier !== null && <p className={styles.hint}>Staffelpris från {formatQuantity(edit.priceTier)} (grundenheten)</p>}
          {Number.isFinite(amount) && (
            <p className={styles.hint}>
              Belopp {formatMoney(amount)} {order.currency}
            </p>
          )}
        </div>

        {showSetupPrice && (
          <div className={frame.field}>
            <label className={frame.label} htmlFor="editSetupPrice">
              Ställpris ({currencyLabel(order.currency)})
            </label>
            <input
              id="editSetupPrice"
              className={frame.input}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              disabled={busy}
              value={edit.fields.setup}
              onChange={(e) => edit.setSetup(e.target.value)}
            />
          </div>
        )}

        <div className={frame.field}>
          <label className={frame.label} htmlFor="editDeliveryDate">
            Önskat leveransdatum
          </label>
          <DateInput id="editDeliveryDate" value={edit.fields.date} onValueChange={edit.setDate} disabled={busy} />
          <p className={styles.hint}>Tomt = som ordern{order.expectedDeliveryDate ? ` (${order.expectedDeliveryDate})` : ""}</p>
          <DeliveryDateHint warning={dateHint.warning} />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="editConfirmedDate">
            Bekräftat leveransdatum
          </label>
          <DateInput id="editConfirmedDate" value={edit.fields.confirmed} onValueChange={edit.setConfirmed} disabled={busy} />
          <p className={styles.hint}>Tomt = som ordern{order.confirmedDeliveryDate ? ` (${order.confirmedDeliveryDate})` : ""}</p>
        </div>

        {purchaseRowRemovable(row) && (
          <button type="button" className={`${frame.danger} ${frame.small}`} disabled={busy} onClick={() => void remove()}>
            {removing ? "Tar bort…" : "Ta bort raden"}
          </button>
        )}
      </form>
    </MobileScreen>
  );
}
