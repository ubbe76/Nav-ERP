"use client";

import type { FormEvent } from "react";
import { formatRate } from "../../../lib/currency";
import { useUnsavedGuard } from "../../../lib/unsavedGuard";
import type { Supplier } from "../../../lib/types";
import { useNewPurchaseOrder } from "../../purchase/NewPurchaseOrderForm";
import { DateInput } from "../../ui/DateInput";
import { DeliveryDateHint } from "../../ui/DeliveryDateHint";
import { SearchPicker } from "../../ui/SearchPicker";
import { MobileNotice, MobileScreen } from "../MobileScreen";
import frame from "../Mobile.module.css";
import { MOBILE_PURCHASE_ORDERS, mobilePurchaseOrderHref } from "./labels";
import styles from "./MobilePurchase.module.css";

// Ny inköpsorder in the mobile part — the desktop dialog's form on a phone:
// the same state, förval and create call (useNewPurchaseOrder), and the new
// order opens on its mobile card, where the rows are added.
export function MobilePurchaseOrderNew() {
  const form = useNewPurchaseOrder({ cardHref: (order) => mobilePurchaseOrderHref(order.id) });
  const { supplier, foreign, supplierCurrency, rateLookup } = form;
  useUnsavedGuard(form.dirty);

  function submit(e: FormEvent) {
    e.preventDefault();
    void form.submit();
  }

  return (
    <MobileScreen
      title="Ny inköpsorder"
      back={MOBILE_PURCHASE_ORDERS}
      bottom={
        <button type="submit" form="mobilePurchaseOrderNew" className={frame.primary} disabled={form.pending}>
          {form.pending ? "Skapar…" : "Skapa inköpsorder"}
        </button>
      }
    >
      <form id="mobilePurchaseOrderNew" className={`${styles.form} ${styles.touch}`} onSubmit={submit}>
        {form.error && <MobileNotice tone="error">{form.error}</MobileNotice>}

        <div className={frame.field}>
          <label className={frame.label} htmlFor="supplierId">
            Leverantör
          </label>
          <SearchPicker<Supplier>
            id="supplierId"
            endpoint="/api/v1/suppliers"
            value={supplier}
            onChange={form.pickSupplier}
            formatLabel={(s) => `${s.supplierNumber} — ${s.name} (${s.currency})`}
            placeholder="Sök leverantörnummer eller namn…"
            emptyText="Inga leverantörer matchar sökningen"
          />
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="expectedDeliveryDate">
            Önskat leveransdatum (valfritt)
          </label>
          <DateInput id="expectedDeliveryDate" value={form.expectedDeliveryDate} onValueChange={form.typeDeliveryDate} />
          <DeliveryDateHint summary={form.dateSummary} warning={form.dateWarning} />
        </div>

        {foreign && (
          <div className={frame.field}>
            <label className={frame.label} htmlFor="exchangeRate">
              Växelkurs
            </label>
            <input
              id="exchangeRate"
              className={frame.input}
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder={rateLookup.status === "ok" ? formatRate(rateLookup.lookup.rate) : undefined}
              value={form.exchangeRate}
              onChange={(e) => form.setExchangeRate(e.target.value)}
            />
            <p className={styles.hint}>
              {rateLookup.status === "error"
                ? `Leverantören fakturerar i ${supplierCurrency} och dagens kurs saknas — ange växelkursen mot SEK.`
                : `Leverantören fakturerar i ${supplierCurrency} — lämnas fältet tomt används dagens kurs.`}
            </p>
          </div>
        )}

        <div className={frame.field}>
          <label className={frame.label} htmlFor="yourReference">
            Er referens (valfritt)
          </label>
          <input
            id="yourReference"
            className={frame.input}
            maxLength={100}
            value={form.yourReference}
            onChange={(e) => form.typeYourReference(e.target.value)}
          />
          <p className={styles.hint}>Er referens förifylls med leverantörens huvudkontakt.</p>
        </div>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="ourReference">
            Vår referens (valfritt)
          </label>
          <input
            id="ourReference"
            className={frame.input}
            maxLength={100}
            value={form.ourReference}
            onChange={(e) => form.setOurReference(e.target.value)}
          />
        </div>

        <label className={frame.check}>
          <input type="checkbox" checked={form.freightPaidByUs} onChange={(e) => form.typeFreightPaidByUs(e.target.checked)} />
          Frakt på vårt konto
        </label>

        <div className={frame.field}>
          <label className={frame.label} htmlFor="note">
            Anteckning (valfritt)
          </label>
          <input id="note" className={frame.input} value={form.note} onChange={(e) => form.setNote(e.target.value)} />
        </div>
      </form>
    </MobileScreen>
  );
}
