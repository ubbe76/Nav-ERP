"use client";

import { useRef, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { currencyLabel } from "../../../lib/currency";
import { formatMoney, formatQuantity } from "../../../lib/format";
import { alreadyOnDocumentText } from "../../../lib/orderRowDuplicates";
import { useUnsavedGuard } from "../../../lib/unsavedGuard";
import type { PurchaseOrder, PurchaseOrderRow } from "../../../lib/types";
import { useAddPurchaseRow } from "../../purchase/usePurchaseRowForm";
import { ArticlePicker } from "../../ui/ArticlePicker";
import { DateInput } from "../../ui/DateInput";
import { DeliveryDateHint } from "../../ui/DeliveryDateHint";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import frame from "../Mobile.module.css";
import { mobilePurchaseOrderHref } from "./labels";
import styles from "./MobilePurchase.module.css";

// + Ny rad on the mobile inköpsorder card — the desktop card's Lägg till rad
// on a phone: the same state and rules (useAddPurchaseRow: the purchase unit,
// the supplier's catalog price with "manuellt vinner", the row's date
// suggestion, the revision question and the POST).
export function MobilePurchaseRowNew({ order, rows }: { order: PurchaseOrder; rows: PurchaseOrderRow[] }) {
  const router = useRouter();
  const card = mobilePurchaseOrderHref(order.id);
  const saved = useRef(false);
  const form = useAddPurchaseRow({
    orderId: order.id,
    supplierId: order.supplierId,
    currency: order.currency,
    revision: order.revision,
    orderDeliveryDate: order.expectedDeliveryDate,
    onDone: () => {
      saved.current = true;
      router.push(card);
      router.refresh();
    },
  });
  const { article, unitCode } = form;
  useUnsavedGuard(article !== null && !saved.current);
  const alreadyOnDocument = alreadyOnDocumentText(rows, article?.id, "ordern");
  const amount = Number(form.quantity) * Number(form.unitPrice);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (form.pending || form.quoting) return;
    void form.submit();
  }

  return (
    <MobileScreen
      title="Ny rad"
      subtitle={`${order.orderNumber} · ${order.supplierName}`}
      back={card}
      bottom={
        <button type="submit" form="mobilePurchaseRowNew" className={frame.primary} disabled={form.pending || form.quoting || !article}>
          {form.pending ? "Lägger till…" : form.quoting ? "Hämtar pris…" : "Lägg till rad"}
        </button>
      }
    >
      <form id="mobilePurchaseRowNew" className={`${styles.form} ${styles.touch}`} onSubmit={submit}>
        {form.error && <MobileNotice tone="error">{form.error}</MobileNotice>}

        <div className={frame.field}>
          <label className={frame.label} htmlFor="rowArticle">
            Artikel
          </label>
          <ArticlePicker orderable id="rowArticle" value={article} onChange={form.pickArticle} />
        </div>
        {alreadyOnDocument && <MobileNotice tone="warn">{alreadyOnDocument}</MobileNotice>}

        {article && (
          <>
            <div className={frame.field}>
              <label className={frame.label} htmlFor="rowQuantity">
                Antal
              </label>
              <MobileStepper
                id="rowQuantity"
                value={form.quantity}
                onChange={form.setQuantity}
                unit={form.unitOptions.length > 1 ? undefined : (unitCode ?? article.unit)}
              />
            </div>

            {form.unitOptions.length > 1 && (
              <div className={frame.field}>
                <label className={frame.label} htmlFor="rowUnit">
                  Enhet
                </label>
                <select
                  id="rowUnit"
                  className={frame.select}
                  value={form.unitId}
                  onChange={(e) => {
                    const option = form.unitOptions.find((o) => o.value === e.target.value);
                    if (option) form.changeUnit(option);
                  }}
                >
                  {form.unitOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.code}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={frame.field}>
              <label className={frame.label} htmlFor="rowUnitPrice">
                {unitCode ? `Á-pris (${currencyLabel(order.currency)}/${unitCode})` : `Á-pris (${currencyLabel(order.currency)})`}
              </label>
              <input
                id="rowUnitPrice"
                className={frame.input}
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                required
                value={form.unitPrice}
                onChange={(e) => form.typePrice(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
              {form.priceTier !== null && !form.priceTouched && (
                <p className={styles.hint}>
                  Staffelpris från {formatQuantity(form.priceTier)} {article.unit}
                </p>
              )}
              {Number.isFinite(amount) && amount > 0 && (
                <p className={styles.hint}>
                  Belopp {formatMoney(amount)} {order.currency}
                </p>
              )}
            </div>

            <div className={frame.field}>
              <label className={frame.label} htmlFor="rowDeliveryDate">
                Önskat leveransdatum (valfritt)
              </label>
              <DateInput id="rowDeliveryDate" value={form.deliveryDate} onValueChange={form.typeDeliveryDate} />
              <p className={styles.hint}>Tomt = samma som ordern{order.expectedDeliveryDate ? ` (${order.expectedDeliveryDate})` : ""}.</p>
              <DeliveryDateHint warning={form.dateWarning} />
            </div>

            <div className={frame.field}>
              <label className={frame.label} htmlFor="rowConfirmedDate">
                Bekräftat leveransdatum (valfritt)
              </label>
              <DateInput id="rowConfirmedDate" value={form.confirmedDate} onValueChange={form.setConfirmedDate} />
              <p className={styles.hint}>Tomt = samma som ordern{order.confirmedDeliveryDate ? ` (${order.confirmedDeliveryDate})` : ""}.</p>
            </div>
          </>
        )}
      </form>
    </MobileScreen>
  );
}
