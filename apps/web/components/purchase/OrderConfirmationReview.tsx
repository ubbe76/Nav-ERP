"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { StatusPill } from "../ui/StatusPill";
import { DateInput } from "../ui/DateInput";
import { Checkbox, Field, Input, Select } from "../ui/Field";
import { GatedLink } from "../ui/GatedLink";
import { Form, FormActions, FormError, FormHint, FormNotice } from "../ui/Form";
import { PurchaseNeedWarnings } from "./PurchaseCoverage";
import { useCan } from "../PermissionsProvider";
import { API_URL, apiFetch } from "../../lib/api";
import { confirmDelete } from "../../lib/confirm";
import { formatStockholmDate, formatStockholmDateTime } from "../../lib/date";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatQuantity, formatUnitPrice } from "../../lib/format";
import { fieldIsLow, SCAN_SOURCE_LABELS, type ScanField } from "../../lib/invoiceScan";
import { confirmedRowPrice, standardCostOffer, supplierPriceNote, supplierPriceOffer } from "../../lib/orderConfirmationPrices";
import {
  isPendingConfirmation,
  ORDER_CONFIRMATION_SOURCE_LABELS,
  ORDER_CONFIRMATION_STATUS,
  type OrderConfirmationDetail,
  type OrderConfirmationOrderRow,
  type OrderConfirmationRow,
} from "../../lib/orderConfirmation";
import { PURCHASE_ORDER_STATUS_PILL, type PurchaseOrderStatus } from "../../lib/types";
import styles from "./InvoiceScanReview.module.css";
import rowStyles from "./OrderConfirmationReview.module.css";

// Granskningen av ett ordererkännande: the interpretation's proposal beside
// the original. "Manuellt vinner": a field the user has typed in is never
// overwritten when the detail is refetched for another order.

const statusLabel = (status: string): string => PURCHASE_ORDER_STATUS_PILL[status as PurchaseOrderStatus]?.label ?? status;

function FieldNote({ field, touched }: { field: ScanField<unknown> | undefined; touched: boolean }) {
  if (!field || touched || field.value === null) return null;
  const source = SCAN_SOURCE_LABELS[field.source];
  const low = fieldIsLow(field);
  if (!source && !low) return null;
  return (
    <div className={styles.fieldNote}>
      {source && <span className={styles.chip}>{source}</span>}
      {low && <span className={styles.lowChip}>Osäker — kontrollera mot originalet</span>}
    </div>
  );
}

function OriginalPanel({ detail }: { detail: OrderConfirmationDetail }) {
  const url = `${API_URL}/api/v1/order-confirmations/${detail.id}/file`;
  const isImage = detail.contentType.startsWith("image/");
  return (
    <section className={styles.original} aria-label="Originalet">
      <div className={styles.originalHead}>
        <div className={styles.originalTitle}>Originalet</div>
        <div className={styles.originalTools}>
          <a href={url} target="_blank" rel="noreferrer">
            Öppna i ny flik
          </a>
        </div>
      </div>
      <div className={styles.viewer}>
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.image} style={{ width: "100%" }} src={url} alt={`Ordererkännande ${detail.filename}`} />
        ) : (
          <iframe className={styles.frame} src={url} title={`Ordererkännande ${detail.filename}`} />
        )}
      </div>
    </section>
  );
}

function StatusLine({ detail }: { detail: OrderConfirmationDetail }) {
  const pill = ORDER_CONFIRMATION_STATUS[detail.status];
  return (
    <div className={styles.statusLine}>
      <StatusPill status={pill.status} label={pill.label} />
      <span>{ORDER_CONFIRMATION_SOURCE_LABELS[detail.source]}</span>
      {detail.source === "email" && detail.emailFrom && <span>från {detail.emailFrom}</span>}
      {detail.source === "email" && detail.emailSubject && <span>”{detail.emailSubject}”</span>}
      <span>Inkommen {formatStockholmDateTime(detail.emailReceivedAt ?? detail.createdAt)}</span>
      {detail.interpretedBy && <span>Tolkad av {detail.interpretedBy === "ai" ? "AI" : "reglerna"}</span>}
      {detail.pageCount !== null && (
        <span>
          {detail.pageCount} {detail.pageCount === 1 ? "sida" : "sidor"}
        </span>
      )}
    </div>
  );
}

export function OrderConfirmationReview({ initial }: { initial: OrderConfirmationDetail }) {
  const router = useRouter();
  const can = useCan();
  const canWrite = can(["inkop"]);
  const [detail, setDetail] = useState(initial);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <div className={styles.layout} data-original="open">
        <OriginalPanel detail={detail} />
        <section className={styles.panel} aria-label="Förslag">
          <StatusLine detail={detail} />
          <FormError>{actionError}</FormError>
          {isPendingConfirmation(detail) ? (
            <ReviewForm
              detail={detail}
              canWrite={canWrite}
              setDetail={setDetail}
              setActionError={setActionError}
              onReject={() => setRejectOpen(true)}
            />
          ) : detail.status === "applied" ? (
            <AppliedView detail={detail} />
          ) : (
            <RejectedView
              detail={detail}
              canWrite={canWrite}
              busy={busy}
              onRestore={async () => {
                setActionError(null);
                setBusy(true);
                try {
                  setDetail(await apiFetch<OrderConfirmationDetail>(`/api/v1/order-confirmations/${detail.id}/restore`, { method: "POST" }));
                  router.refresh();
                } catch (err) {
                  setActionError(apiErrorMessage(err, "Kunde inte återställa ordererkännandet"));
                } finally {
                  setBusy(false);
                }
              }}
              onDelete={async () => {
                if (!(await confirmDelete(`Ta bort ${detail.confirmationNumber} (${detail.filename}) för alltid? Filen tas bort.`))) return;
                setActionError(null);
                setBusy(true);
                try {
                  await apiFetch(`/api/v1/order-confirmations/${detail.id}`, { method: "DELETE" });
                  router.push("/inkop/ordererkannanden?status=rejected");
                } catch (err) {
                  setActionError(apiErrorMessage(err, "Kunde inte ta bort ordererkännandet"));
                  setBusy(false);
                }
              }}
            />
          )}
        </section>
      </div>

      <Modal open={rejectOpen} onClose={() => setRejectOpen(false)} title="Avvisa ordererkännande" compact>
        <RejectForm
          detail={detail}
          onDone={(updated) => {
            setRejectOpen(false);
            setDetail(updated);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}

function AppliedView({ detail }: { detail: OrderConfirmationDetail }) {
  const order = detail.purchaseOrder;
  return (
    <>
      <FormNotice>
        Inläst{detail.appliedAt ? ` ${formatStockholmDateTime(detail.appliedAt)}` : ""}
        {detail.appliedByName ? ` av ${detail.appliedByName}` : ""}
        {order && (
          <>
            {" "}
            på inköpsorder <GatedLink href={`/inkop/ordrar/${order.id}`}>{order.orderNumber}</GatedLink>
          </>
        )}
        . Filen ligger på inköpsorderns flik Dokument.
      </FormNotice>
      {/* Till (KO → TO → inköp, etapp 3): the order's rows that now come
          after what they cover needs them — as they stand, never blocks. */}
      {order && <PurchaseNeedWarnings orderId={order.id} rows={detail.purchaseOrderRows} />}
      {order && (
        <dl className={styles.readonlyList} style={{ marginTop: 16 }}>
          <dt>Filnamn</dt>
          <dd>{detail.filename}</dd>
          <dt>Leverantör</dt>
          <dd>{order.supplierName}</dd>
          <dt>Leverantörens ordernummer</dt>
          <dd>{order.supplierOrderNumber ?? "–"}</dd>
          <dt>Bekräftat leveransdatum</dt>
          <dd>{order.confirmedDeliveryDate ?? "–"}</dd>
          <dt>Orderstatus</dt>
          <dd>{statusLabel(order.status)}</dd>
        </dl>
      )}
    </>
  );
}

function RejectedView({
  detail,
  canWrite,
  busy,
  onRestore,
  onDelete,
}: {
  detail: OrderConfirmationDetail;
  canWrite: boolean;
  busy: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <FormNotice>
        Avvisat{detail.rejectedAt ? ` ${formatStockholmDate(detail.rejectedAt)}` : ""}
        {detail.rejectedByName ? ` av ${detail.rejectedByName}` : ""}
        {detail.rejectedReason ? `: ${detail.rejectedReason}` : "."}
      </FormNotice>
      <FormHint>
        <strong>Återställ</strong> lägger tillbaka ordererkännandet bland de som ska granskas, <strong>Ta bort</strong>{" "}
        tar bort posten och filen för alltid.
      </FormHint>
      {canWrite && (
        <FormActions>
          <Button type="button" variant="primary" disabled={busy} onClick={onRestore}>
            Återställ
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={onDelete}>
            Ta bort
          </Button>
        </FormActions>
      )}
    </>
  );
}

function RejectForm({ detail, onDone }: { detail: OrderConfirmationDetail; onDone: (detail: OrderConfirmationDetail) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      setError("Ange en orsak");
      return;
    }
    setError(null);
    setPending(true);
    try {
      onDone(
        await apiFetch<OrderConfirmationDetail>(`/api/v1/order-confirmations/${detail.id}/reject`, {
          method: "POST",
          body: JSON.stringify({ reason: reason.trim() }),
        })
      );
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte avvisa ordererkännandet"));
      setPending(false);
    }
  }

  return (
    <Form onSubmit={submit}>
      <FormError>{error}</FormError>
      <FormHint>
        {detail.confirmationNumber} flyttas till <strong>Avvisade</strong>. Det kan återställas eller tas bort därifrån.
      </FormHint>
      <Field label="Orsak" htmlFor="ocRejectReason">
        <Input id="ocRejectReason" required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="T.ex. Fel mottagare, Dubblett" />
      </Field>
      <FormActions>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? "Avvisar…" : "Avvisa"}
        </Button>
      </FormActions>
    </Form>
  );
}

const differs = (a: number, b: number | null): boolean => b !== null && Math.abs(a - b) > 1e-9;

function ReviewForm({
  detail,
  canWrite,
  setDetail,
  setActionError,
  onReject,
}: {
  detail: OrderConfirmationDetail;
  canWrite: boolean;
  setDetail: (d: OrderConfirmationDetail) => void;
  setActionError: (message: string | null) => void;
  onReject: () => void;
}) {
  const router = useRouter();
  const result = detail.result;
  const order = detail.purchaseOrder;

  const [orderId, setOrderId] = useState(order?.id ?? "");
  const [supplierOrderNumber, setSupplierOrderNumber] = useState("");
  const [headerDate, setHeaderDate] = useState("");
  const [rowDates, setRowDates] = useState<Record<string, string>>({});
  const [changeQty, setChangeQty] = useState<Record<string, boolean>>({});
  const [changePrice, setChangePrice] = useState<Record<string, boolean>>({});
  // Uppdatera leverantörens pris / standardpris, per row (lib/orderConfirmationPrices.ts).
  const [updateSupplier, setUpdateSupplier] = useState<Record<string, boolean>>({});
  const [updateStandard, setUpdateStandard] = useState<Record<string, boolean>>({});
  // The standard price is the article card's — Artiklar, as its own field.
  const mayStandard = useCan()(["artiklar"]);
  const [confirmOrder, setConfirmOrder] = useState(true);
  const [busy, setBusy] = useState(false);
  const [interpreting, setInterpreting] = useState<"rules" | "ai" | null>(null);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const touched = useRef(new Set<string>());

  // Prefill the untouched fields from the proposal, else from the order.
  // Runs when the detail (a new interpretation or another order) arrives.
  useEffect(() => {
    if (!touched.current.has("supplierOrderNumber")) {
      setSupplierOrderNumber(result?.supplierOrderNumber.value ?? order?.supplierOrderNumber ?? "");
    }
    if (!touched.current.has("headerDate")) {
      setHeaderDate(result?.deliveryDate.value ?? order?.confirmedDeliveryDate ?? "");
    }
  }, [result, order]);

  // Row choices belong to one order's rows.
  useEffect(() => {
    setRowDates({});
    setChangeQty({});
    setChangePrice({});
    setUpdateSupplier({});
    setUpdateStandard({});
  }, [order?.id]);

  const candidates = detail.candidates;
  const rows = detail.purchaseOrderRows;
  const confirmedRows = (rowId: string): OrderConfirmationRow | undefined =>
    result?.rows.find((r) => r.purchaseOrderRowId === rowId);
  const showsConfirmation = rows.some((r) => confirmedRows(r.id));
  const alreadyConfirmed = order !== null && order.status !== "draft" && order.status !== "sent";

  async function chooseOrder(id: string) {
    setOrderId(id);
    setActionError(null);
    if (id === "") return;
    setSwitching(true);
    try {
      setDetail(await apiFetch<OrderConfirmationDetail>(`/api/v1/order-confirmations/${detail.id}?purchaseOrderId=${id}`));
    } catch (err) {
      setActionError(apiErrorMessage(err, "Kunde inte hämta inköpsordern"));
    } finally {
      setSwitching(false);
    }
  }

  // Tolka igen (the rules) or Tolka med AI (10–60 s; a failure comes back
  // as the detail's aiError, not as an error).
  async function interpret(engine: "rules" | "ai") {
    setActionError(null);
    setInterpreting(engine);
    try {
      setDetail(
        await apiFetch<OrderConfirmationDetail>(`/api/v1/order-confirmations/${detail.id}/interpret`, {
          method: "POST",
          body: JSON.stringify({ engine }),
        })
      );
    } catch (err) {
      setActionError(apiErrorMessage(err, "Tolkningen misslyckades"));
    } finally {
      setInterpreting(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!order) {
      setError("Välj inköpsorder");
      return;
    }
    setError(null);
    setBusy(true);
    type PayloadRow = {
      rowId: string;
      confirmedDeliveryDate?: string;
      quantity?: number;
      unitPrice?: number;
      updateSupplierPrice?: boolean;
      updateStandardCost?: boolean;
    };
    const payloadRows: PayloadRow[] = [];
    const rate = Number(order.exchangeRate);
    for (const row of rows) {
      const entry: PayloadRow = { rowId: row.id };
      const conf = confirmedRows(row.id);
      if (rowDates[row.id]) entry.confirmedDeliveryDate = rowDates[row.id];
      if (changeQty[row.id] && conf?.quantity != null) entry.quantity = conf.quantity;
      if (changePrice[row.id] && conf?.unitPrice != null) entry.unitPrice = conf.unitPrice;
      // Only what is still offered: unticking Ändra pris takes the offers away.
      const next = confirmedRowPrice(row.unitPrice, conf?.unitPrice ?? null, changePrice[row.id] === true);
      if (updateSupplier[row.id] && supplierPriceOffer(row, next)) entry.updateSupplierPrice = true;
      if (mayStandard && updateStandard[row.id] && standardCostOffer(row, next, rate)) entry.updateStandardCost = true;
      if (Object.keys(entry).length > 1) payloadRows.push(entry);
    }
    try {
      const updated = await apiFetch<OrderConfirmationDetail>(`/api/v1/order-confirmations/${detail.id}/apply`, {
        method: "POST",
        body: JSON.stringify({
          purchaseOrderId: order.id,
          ...(supplierOrderNumber.trim() !== "" ? { supplierOrderNumber: supplierOrderNumber.trim() } : {}),
          ...(headerDate !== "" ? { confirmedDeliveryDate: headerDate } : {}),
          ...(payloadRows.length > 0 ? { rows: payloadRows } : {}),
          confirm: confirmOrder,
        }),
      });
      setDetail(updated);
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte bekräfta ordern"));
      setBusy(false);
    }
  }

  const checks = result?.checks ?? [];
  const noCandidates = candidates.length === 0 && !order;

  return (
    <Form onSubmit={submit}>
      <div className={styles.notices}>
        {detail.resultOutdated && <FormNotice>Förslaget är sparat i ett äldre format och kan inte visas — tryck Tolka igen.</FormNotice>}
        {detail.aiError && <FormNotice>AI-tolkningen misslyckades: {detail.aiError}</FormNotice>}
        {checks.length > 0 && (
          <FormNotice>
            <ul className={styles.noticeList}>
              {checks.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
          </FormNotice>
        )}
        {detail.hasTextLayer !== true && detail.interpretedBy !== "ai" && (
          <FormNotice>
            Filen är ett foto eller en inskannad bild och läses inte av reglerna —{" "}
            {detail.aiAvailable ? "tryck Tolka med AI eller fyll i fälten för hand." : "fyll i fälten för hand."}
          </FormNotice>
        )}
      </div>

      {canWrite && (
        <div className={styles.toolbar}>
          <Button type="button" variant="secondary" disabled={busy || interpreting !== null} onClick={() => void interpret("rules")}>
            {interpreting === "rules" ? "Tolkar…" : "Tolka igen"}
          </Button>
          {detail.aiAvailable && (
            <Button type="button" variant="secondary" disabled={busy || interpreting !== null} onClick={() => void interpret("ai")}>
              {interpreting === "ai" ? "AI tolkar…" : "Tolka med AI"}
            </Button>
          )}
        </div>
      )}

      <Field label="Leverantör" htmlFor="ocSupplier">
        <div id="ocSupplier">{order?.supplierName ?? result?.supplier.name.value ?? "–"}</div>
      </Field>

      <Field label="Inköpsorder" htmlFor="ocOrder">
        <Select id="ocOrder" value={orderId} disabled={!canWrite || busy || switching || candidates.length === 0} onChange={(e) => void chooseOrder(e.target.value)}>
          {orderId === "" && <option value="">Välj inköpsorder…</option>}
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.orderNumber} · {statusLabel(c.status)}
              {c.supplierOrderNumber ? ` · ${c.supplierOrderNumber}` : ""}
            </option>
          ))}
        </Select>
        {result && !touched.current.has("order") && result.purchaseOrderId.value !== null && <FieldNote field={result.purchaseOrderId} touched={false} />}
      </Field>
      {noCandidates && (
        <FormHint>
          Leverantören hittades inte — läs in ordererkännandet från inköpsorderkortet i stället (knappen Läs in ordererkännande…).
        </FormHint>
      )}

      <Field label="Leverantörens ordernummer" htmlFor="ocSupplierOrderNumber">
        <Input
          id="ocSupplierOrderNumber"
          maxLength={50}
          value={supplierOrderNumber}
          disabled={!canWrite}
          onChange={(e) => {
            touched.current.add("supplierOrderNumber");
            setSupplierOrderNumber(e.target.value);
          }}
        />
        <FieldNote field={result?.supplierOrderNumber} touched={touched.current.has("supplierOrderNumber")} />
      </Field>

      <Field label="Bekräftat leveransdatum" htmlFor="ocDate">
        <DateInput
          id="ocDate"
          value={headerDate}
          disabled={!canWrite}
          onValueChange={(value) => {
            touched.current.add("headerDate");
            setHeaderDate(value);
          }}
        />
        <FieldNote field={result?.deliveryDate} touched={touched.current.has("headerDate")} />
      </Field>

      {order && rows.length > 0 && (
        <>
          <FormHint>
            Rader utan eget datum får samma bekräftelse som vid <strong>Bekräfta</strong>. Skriv ett datum på en rad för att sätta det
            särskilt.
          </FormHint>
          <div className={rowStyles.rowsWrap}>
            <table className={rowStyles.rows}>
              <thead>
                <tr>
                  <th>Artikel</th>
                  <th className={rowStyles.num}>Beställt</th>
                  <th className={rowStyles.num}>Mottaget</th>
                  <th className={rowStyles.num}>À-pris</th>
                  <th>Önskat</th>
                  <th>Bekräftat</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <ConfirmationRowView
                    key={row.id}
                    row={row}
                    currency={order.currency}
                    conf={confirmedRows(row.id)}
                    showsConfirmation={showsConfirmation}
                    canWrite={canWrite}
                    date={rowDates[row.id] ?? ""}
                    onDate={(value) => setRowDates((prev) => ({ ...prev, [row.id]: value }))}
                    qty={changeQty[row.id] === true}
                    onQty={(v) => setChangeQty((prev) => ({ ...prev, [row.id]: v }))}
                    price={changePrice[row.id] === true}
                    onPrice={(v) => setChangePrice((prev) => ({ ...prev, [row.id]: v }))}
                    exchangeRate={Number(order.exchangeRate)}
                    mayStandard={mayStandard}
                    supplierUpdate={updateSupplier[row.id] === true}
                    onSupplierUpdate={(v) => setUpdateSupplier((prev) => ({ ...prev, [row.id]: v }))}
                    standardUpdate={updateStandard[row.id] === true}
                    onStandardUpdate={(v) => setUpdateStandard((prev) => ({ ...prev, [row.id]: v }))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canWrite && order && (
        <>
          {!alreadyConfirmed ? (
            <label className={rowStyles.checkLine}>
              <Checkbox checked={confirmOrder} onChange={(e) => setConfirmOrder(e.target.checked)} />
              Bekräfta ordern (status Bekräftad)
            </label>
          ) : (
            <FormHint>Ordern är redan {statusLabel(order.status).toLowerCase()} och behåller sin status — datum och nummer uppdateras.</FormHint>
          )}
        </>
      )}

      <FormError>{error}</FormError>
      {canWrite && (
        <FormActions>
          <Button type="submit" variant="primary" disabled={busy || !order}>
            {busy ? "Bekräftar…" : "Bekräfta ordern"}
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={onReject}>
            Avvisa…
          </Button>
        </FormActions>
      )}
      <FormHint>
        Bekräfta ordern skriver leverantörens ordernummer och leveransdatum på inköpsordern. Antal och pris ändras bara på de
        rader du kryssar för, och leverantörens pris och standardpriset bara där du kryssar för Uppdatera.
      </FormHint>
    </Form>
  );
}

function ConfirmationRowView({
  row,
  currency,
  conf,
  showsConfirmation,
  canWrite,
  date,
  onDate,
  qty,
  onQty,
  price,
  onPrice,
  exchangeRate,
  mayStandard,
  supplierUpdate,
  onSupplierUpdate,
  standardUpdate,
  onStandardUpdate,
}: {
  row: OrderConfirmationOrderRow;
  currency: string;
  conf: OrderConfirmationRow | undefined;
  showsConfirmation: boolean;
  canWrite: boolean;
  date: string;
  onDate: (value: string) => void;
  qty: boolean;
  onQty: (v: boolean) => void;
  price: boolean;
  onPrice: (v: boolean) => void;
  exchangeRate: number;
  mayStandard: boolean;
  supplierUpdate: boolean;
  onSupplierUpdate: (v: boolean) => void;
  standardUpdate: boolean;
  onStandardUpdate: (v: boolean) => void;
}) {
  const qtyDiffers = conf ? differs(row.quantity, conf.quantity) : false;
  const priceDiffers = conf ? differs(row.unitPrice, conf.unitPrice) : false;
  // The row's price after the confirmation, and what can follow it (per row).
  const next = confirmedRowPrice(row.unitPrice, conf?.unitPrice ?? null, price);
  const supplierOffer = canWrite ? supplierPriceOffer(row, next) : null;
  const standardOffer = canWrite && mayStandard ? standardCostOffer(row, next, exchangeRate) : null;
  const note = canWrite && priceDiffers && price ? supplierPriceNote(row, next) : null;
  const pricesRow = supplierOffer !== null || standardOffer !== null || note !== null;
  const shown = (value: number | null) => (value === null ? "saknas" : formatUnitPrice(value));
  return (
    <>
      <tr className={pricesRow ? rowStyles.withPrices : undefined}>
        <td>
          {row.articleNumber} {row.articleName}
          {row.supplierArticleNumber && <div className={rowStyles.sub}>{row.supplierArticleNumber}</div>}
        </td>
        <td className={rowStyles.num}>
          {formatQuantity(row.quantity)} {row.unitCode}
          {showsConfirmation && conf && conf.quantity !== null && (
            <div className={`${rowStyles.confirmed} ${qtyDiffers ? rowStyles.differs : ""}`}>
              Erk.: {formatQuantity(conf.quantity)}
              {qtyDiffers ? " ≠" : ""}
            </div>
          )}
          {qtyDiffers && canWrite && (
            <label className={rowStyles.tick}>
              <Checkbox checked={qty} onChange={(e) => onQty(e.target.checked)} /> Ändra antal
            </label>
          )}
        </td>
        <td className={rowStyles.num}>{formatQuantity(row.quantityReceived)}</td>
        <td className={rowStyles.num}>
          {formatUnitPrice(row.unitPrice)}
          {showsConfirmation && conf && conf.unitPrice !== null && (
            <div className={`${rowStyles.confirmed} ${priceDiffers ? rowStyles.differs : ""}`}>
              Erk.: {formatUnitPrice(conf.unitPrice)}
              {priceDiffers ? " ≠" : ""}
            </div>
          )}
          {priceDiffers && canWrite && (
            <label className={rowStyles.tick}>
              <Checkbox checked={price} onChange={(e) => onPrice(e.target.checked)} /> Ändra pris
            </label>
          )}
        </td>
        <td>
          {row.expectedDeliveryDate ?? "–"}
          {showsConfirmation && conf?.deliveryDate && <div className={rowStyles.confirmed}>Erk.: {conf.deliveryDate}</div>}
        </td>
        <td className={rowStyles.dateCell}>
          <DateInput value={date} disabled={!canWrite} onValueChange={onDate} aria-label={`Bekräftat datum för ${row.articleNumber}`} />
          {row.confirmedDeliveryDate && <div className={rowStyles.confirmed}>Nu: {row.confirmedDeliveryDate}</div>}
        </td>
      </tr>
      {pricesRow && (
        <tr className={rowStyles.pricesRow}>
          <td colSpan={6}>
            <div className={rowStyles.priceChoices}>
              {supplierOffer && (
                <label className={rowStyles.tick}>
                  <Checkbox checked={supplierUpdate} onChange={(e) => onSupplierUpdate(e.target.checked)} /> Uppdatera leverantörens pris
                  <span className={rowStyles.sub}>
                    {shown(supplierOffer.current)} → {formatUnitPrice(supplierOffer.next)} {currency}/{row.unitCode}
                    {row.supplierPrice.fromQuantity !== null && ` (staffel från ${formatQuantity(row.supplierPrice.fromQuantity)} ${row.baseUnitCode})`}
                  </span>
                </label>
              )}
              {standardOffer && (
                <label className={rowStyles.tick}>
                  <Checkbox checked={standardUpdate} onChange={(e) => onStandardUpdate(e.target.checked)} /> Uppdatera standardpris
                  <span className={rowStyles.sub}>
                    {shown(standardOffer.current)} → {formatUnitPrice(standardOffer.next)} kr/{row.baseUnitCode}
                  </span>
                </label>
              )}
              {note && <span className={rowStyles.sub}>{note}</span>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
