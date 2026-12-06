"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { convertPriceInput, convertQuantityInput, useUnitOptions, type UnitOption } from "../ui/UnitSelect";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { purchaseRowEditStart, purchaseRowPatch, type PurchaseRowEditFields } from "../../lib/purchaseRowEdit";
import { askBumpRevision } from "../../lib/revision";
import { requoteFor } from "../../lib/rowRequote";
import { toBaseQuantity, toUnitPrice } from "../../lib/units";
import { useSupplierDeliveryDateSuggestion } from "../../lib/useDeliveryDateSuggestion";
import type { Article, PurchaseOrderRow, SupplierPriceQuote } from "../../lib/types";

// Lägg till rad on an inköpsorder — the state and rules behind the desktop
// card's dialog (AddRowForm in PurchaseOrderDetail) and the mobile part's Ny
// rad (/mobil/inkopsorder), so the two never drift apart:
// - picking an article pre-selects its purchase unit; switching unit
//   re-expresses the entered quantity and price (500 kg ⇄ 100 st);
// - the à-pris is prefilled from the order supplier's catalog (staffel) for
//   the entered quantity — "manuellt vinner": a typed price is never
//   overwritten (touched flag read when the answer LANDS + request sequence),
//   and a catalog price in another currency than the order's leaves the field
//   alone;
// - Fasta leveransdagar: the row suggestion prefills the row's own Önskat
//   leveransdatum only when it falls after the order's date (or the order has
//   none) — otherwise the row follows the order. "Manuellt vinner", per article;
// - the save waits for a price suggestion on its way (`quoting`).
export function useAddPurchaseRow({
  initialArticle = null,
  initialQuantity = "1",
  orderId,
  supplierId,
  currency,
  revision,
  orderDeliveryDate,
  onDone,
}: {
  initialArticle?: Article | null;
  initialQuantity?: string;
  orderId: string;
  supplierId: string;
  currency: string;
  revision: number;
  orderDeliveryDate: string | null;
  onDone: () => void;
}) {
  const [article, setArticle] = useState<Article | null>(initialArticle);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [unitPrice, setUnitPrice] = useState("0");
  const [unitId, setUnitId] = useState(initialArticle?.purchaseUnitId ?? ""); // "" = the article's base unit
  const [deliveryDate, setDeliveryDate] = useState(""); // "" = the order's
  const [confirmedDate, setConfirmedDate] = useState(""); // "" = the order's
  const [dateTouched, setDateTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const unitOptions = useUnitOptions(article);
  const currentFactor = unitOptions.find((o) => o.value === unitId)?.factor ?? 1;
  const unitCode = unitOptions.find((o) => o.value === unitId)?.code;
  const { suggestion: dateSuggestion, warning: dateWarning } = useSupplierDeliveryDateSuggestion({
    supplierId,
    articleId: article?.id ?? null,
    date: deliveryDate,
    // No row suggestion is fetched or prefilled until an article is picked
    // (without one the hook would return the header's suggestion); the warning
    // for a typed date still works.
    suggest: article !== null,
  });
  useEffect(() => {
    if (dateTouched) return;
    const suggested = dateSuggestion?.date ?? null;
    setDeliveryDate(suggested && (!orderDeliveryDate || suggested > orderDeliveryDate) ? suggested : "");
  }, [dateSuggestion, dateTouched, orderDeliveryDate]);

  const [priceTouched, setPriceTouched] = useState(false);
  // The staffel step behind the prefilled à-pris (its Från antal, base unit),
  // null when the price is the catalog's grundpris or none was found.
  const [priceTier, setPriceTier] = useState<number | null>(null);
  const requestSeq = useRef(0);
  // The touched flag as it is when a prefill response LANDS — the effect's
  // closure holds it as it was when the request left, so a price typed while
  // the request was in flight would otherwise be overwritten.
  const priceTouchedNow = useRef(priceTouched);
  priceTouchedNow.current = priceTouched;
  const articleId = article?.id ?? null;
  const parsedQuantity = Number(quantity);
  const baseQuantity =
    articleId && Number.isFinite(parsedQuantity) && parsedQuantity > 0 ? toBaseQuantity(parsedQuantity, currentFactor) : null;

  // A catalog suggestion is on its way: the save waits for it, or the row
  // went in with the field's old value (webbgranskningen 2026-11-11).
  const [quoting, setQuoting] = useState(false);
  useEffect(() => {
    if (priceTouched || !articleId || baseQuantity === null) {
      setQuoting(false);
      return;
    }
    const seq = ++requestSeq.current;
    setQuoting(true);
    apiFetch<SupplierPriceQuote>(`/api/v1/supplier-price-quote?supplierId=${supplierId}&articleId=${articleId}&quantity=${baseQuantity}`)
      .then((quote) => {
        if (seq !== requestSeq.current || priceTouchedNow.current) return;
        // No catalog price, or a catalog currency other than the order's:
        // leave the field alone rather than guess.
        if (!quote.price || quote.price.currency !== currency) {
          setPriceTier(null);
          return;
        }
        setUnitPrice(String(toUnitPrice(quote.price.unitPrice, currentFactor)));
        setPriceTier(quote.price.source === "break" ? quote.price.fromQuantity : null);
      })
      .catch(() => {})
      .finally(() => {
        if (seq === requestSeq.current) setQuoting(false);
      });
  }, [articleId, baseQuantity, supplierId, currency, priceTouched, currentFactor]);

  function pickArticle(next: Article | null) {
    setArticle(next);
    setUnitId(next?.purchaseUnitId ?? "");
    // An untouched price starts over: the previous article's catalog price
    // stood in the field and was saved on an article without one.
    if (!priceTouchedNow.current) setUnitPrice("0");
    // "Manuellt vinner" is per article — a new pick gets its own prefill.
    setPriceTouched(false);
    setPriceTier(null);
    setDateTouched(false);
  }

  function changeUnit(option: UnitOption) {
    setQuantity((q) => convertQuantityInput(q, currentFactor, option.factor));
    setUnitPrice((p) => convertPriceInput(p, currentFactor, option.factor));
    setUnitId(option.value);
  }

  // A price typed by the operator (or derived from a typed Pris per kg).
  function typePrice(value: string) {
    setPriceTouched(true);
    setUnitPrice(value);
  }

  function typeDeliveryDate(value: string) {
    setDateTouched(true);
    setDeliveryDate(value);
  }

  async function submit() {
    if (!article) {
      setError("Välj en artikel");
      return;
    }
    const bumpRevision = await askBumpRevision(revision);
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/purchase-orders/${orderId}/rows`, {
        method: "POST",
        body: JSON.stringify({
          articleId: article.id,
          quantity: Number(quantity),
          unitPrice: Number(unitPrice),
          unitId: unitId === "" ? null : unitId,
          expectedDeliveryDate: deliveryDate || null,
          ...(confirmedDate ? { confirmedDeliveryDate: confirmedDate } : {}),
          bumpRevision,
        }),
      });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte lägga till raden"));
    } finally {
      setPending(false);
    }
  }

  return {
    article,
    pickArticle,
    quantity,
    setQuantity,
    unitPrice,
    typePrice,
    priceTouched,
    priceTier,
    quoting,
    unitId,
    unitOptions,
    currentFactor,
    unitCode,
    changeUnit,
    deliveryDate,
    typeDeliveryDate,
    dateWarning,
    confirmedDate,
    setConfirmedDate,
    error,
    pending,
    submit,
  };
}

// Ändra on one inköpsorder row, in the row's own unit (the mobile part's
// Ändra rad; the desktop card edits in its table with the same pure rules —
// lib/purchaseRowEdit.ts and lib/rowRequote.ts — and can switch unit too):
// - a changed quantity asks the supplier's catalog for the price again unless
//   the operator has typed one ("manuellt vinner", touched flag read when the
//   answer lands + request sequence); the base quantity the shown price
//   belongs to is remembered, so 10 → 100 → 10 comes back to the 10-tier;
// - the row counts with the factor SAVED on it, never the article's current;
// - Spara sends only what was changed.
export function usePurchaseRowEdit({
  orderId,
  supplierId,
  currency,
  revision,
  row,
  onDone,
}: {
  orderId: string;
  supplierId: string;
  currency: string;
  revision: number;
  row: PurchaseOrderRow;
  onDone: () => void;
}) {
  const start = useMemo(() => purchaseRowEditStart(row), [row]);
  const [fields, setFields] = useState<PurchaseRowEditFields>(start);
  const [priceTouched, setPriceTouched] = useState(false);
  const [priceTier, setPriceTier] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const priceTouchedNow = useRef(priceTouched);
  priceTouchedNow.current = priceTouched;
  const requestSeq = useRef(0);
  const pricedBaseQuantity = useRef(Number(row.quantityOrdered));
  const unitOptions = useMemo(
    () => [{ value: row.unitId ?? "", factor: row.unitFactor != null ? Number(row.unitFactor) : 1 }],
    [row.unitId, row.unitFactor]
  );

  const set = (patch: Partial<PurchaseRowEditFields>) => setFields((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (priceTouched) return;
    const requote = requoteFor({
      quantity: fields.quantity,
      unitId: fields.unitId,
      unitOptions,
      pricedBaseQuantity: pricedBaseQuantity.current,
    });
    if (!requote) return;
    const { base, factor } = requote;
    // Claimed up front so a null/foreign-currency answer isn't asked again.
    pricedBaseQuantity.current = base;
    const seq = ++requestSeq.current;
    apiFetch<SupplierPriceQuote>(`/api/v1/supplier-price-quote?supplierId=${supplierId}&articleId=${row.articleId}&quantity=${base}`)
      .then((quote) => {
        if (seq !== requestSeq.current || priceTouchedNow.current) return;
        if (!quote.price || quote.price.currency !== currency) {
          setPriceTier(null);
          return;
        }
        const price = String(toUnitPrice(quote.price.unitPrice, factor));
        setFields((f) => ({ ...f, price }));
        setPriceTier(quote.price.source === "break" ? quote.price.fromQuantity : null);
      })
      .catch(() => {});
  }, [fields.quantity, fields.unitId, unitOptions, priceTouched, supplierId, currency, row.articleId]);

  const patch = purchaseRowPatch(start, fields, priceTouched);
  const dirty = Object.keys(patch).length > 0;

  async function save() {
    if (pending) return;
    if (!dirty) {
      onDone();
      return;
    }
    const bumpRevision = await askBumpRevision(revision);
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/purchase-orders/${orderId}/rows/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...patch, bumpRevision }),
      });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara raden"));
      setPending(false);
    }
  }

  return {
    fields,
    setQuantity: (quantity: string) => set({ quantity }),
    typePrice: (price: string) => {
      setPriceTouched(true);
      set({ price });
    },
    setSetup: (setup: string) => set({ setup }),
    setDate: (date: string) => set({ date }),
    setConfirmed: (confirmed: string) => set({ confirmed }),
    priceTier: priceTouched ? null : priceTier,
    dirty,
    error,
    pending,
    save,
  };
}
