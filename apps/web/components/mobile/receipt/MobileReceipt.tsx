"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScanInput } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { DateInput } from "../../ui/DateInput";
import { SerialNumbersInput } from "../../stock/SerialNumbers";
import { usePlaceLabels } from "../../stock/WarehouseMode";
import { useReceiptPrint } from "../../purchase/useReceiptPrint";
import { NO_BATCHES, RECEIVABLE, useGoodsReceipt, type BatchPart, type ReceiptRun, type RowBatches } from "../../purchase/useGoodsReceipt";
import { confirmDialog } from "../../../lib/confirm";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { formatQuantity } from "../../../lib/format";
import { toUnitQuantity } from "../../../lib/units";
import { PURCHASE_ORDER_STATUS_PILL, type PurchaseOrder, type PurchaseOrderRow, type StockLocation } from "../../../lib/types";
import { MobileFact, MobileNotice, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import styles from "../Mobile.module.css";
import own from "./MobileReceipt.module.css";

const LIST = "/mobil/inleverans";

// Mobildelens Inleverans for one inköpsorder. Everything the routine does —
// the prefilled restantal, the scanning (räkna från noll, GS1 batch and
// serienummer), Bokför per, Rapportera row by row and Ångra — is the desktop
// routine's useGoodsReceipt; this is only the phone's drawing of it: one
// card per row, the main button in the bottom bar, and after Rapportera a
// receipt (what was received, Etiketter, Pallkort, Ångra) on the same screen.
export function MobileReceipt({
  order,
  rows,
  locations,
  suggestRest,
  initialScan,
}: {
  order: PurchaseOrder;
  rows: PurchaseOrderRow[];
  locations: StockLocation[];
  suggestRest: boolean;
  // The scan that opened the order from the list (an article): counted once.
  initialScan: string | null;
}) {
  const router = useRouter();
  const placeLabels = usePlaceLabels();
  const receipt = useGoodsReceipt({
    locations,
    order,
    rows,
    suggestRest,
    // Another inköpsorder scanned here: its own screen (a new receipt).
    openOrder: (id) => router.replace(`${LIST}/${id}`),
  });
  const { openRows, run, feedback, rowErrors, pending, lastRowId, count } = receipt;
  const receiptPrint = useReceiptPrint(run?.orderId ?? order.id);

  // Ångra's answer (the run it belonged to is gone once it succeeded).
  const [undo, setUndo] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [undoing, setUndoing] = useState(false);

  const replayed = useRef(false);
  const { onScan } = receipt;
  useEffect(() => {
    if (replayed.current || !initialScan) return;
    replayed.current = true;
    onScan(initialScan);
    // The scan is counted once: a reload must not count it again.
    window.history.replaceState(null, "", `${LIST}/${order.id}`);
  }, [initialScan, onScan, order.id]);

  // The row the last scan counted on is brought into view.
  useEffect(() => {
    if (!lastRowId) return;
    document.getElementById(`receipt-row-${lastRowId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lastRowId, count]);

  async function undoRun(booking: ReceiptRun) {
    const many = booking.receiptIds.length > 1;
    const sure = await confirmDialog(
      many
        ? `Ångra de ${booking.receiptIds.length} inleveranserna på ${booking.orderNumber}? Godset tas ur lagret igen.`
        : `Ångra inleveransen på ${booking.orderNumber}? Godset tas ur lagret igen.`,
      { confirmLabel: "Ångra", danger: true },
    );
    if (!sure) return;
    setUndoing(true);
    setUndo(null);
    try {
      setUndo({ tone: "ok", text: await receipt.undoRun(booking) });
    } catch (err) {
      setUndo({ tone: "error", text: apiErrorMessage(err, "Kunde inte ångra inleveransen") });
    } finally {
      setUndoing(false);
    }
  }

  const pill = PURCHASE_ORDER_STATUS_PILL[order.status];
  const receivable = RECEIVABLE.includes(order.status);
  // The receipt view: the last Rapportera booked every row it sent.
  const showReceipt = run !== null && run.complete;
  const showForm = !showReceipt && receivable && openRows.length > 0;

  const nextLink = (
    <Link href={LIST} className={showReceipt || !showForm ? styles.primary : styles.secondary}>
      Nästa inleverans
    </Link>
  );

  const bottom = showForm ? (
    <button type="button" className={styles.primary} disabled={pending} onClick={() => void receipt.report()}>
      {pending
        ? "Rapporterar…"
        : `Rapportera inleverans${receipt.receivingCount > 0 ? ` (${receipt.receivingCount} rad${receipt.receivingCount === 1 ? "" : "er"})` : ""}`}
    </button>
  ) : showReceipt && receivable && openRows.length > 0 ? (
    <div className={styles.bottomRow}>
      <button type="button" className={styles.secondary} onClick={receipt.dismissRun}>
        Ta emot mer
      </button>
      {nextLink}
    </div>
  ) : (
    nextLink
  );

  return (
    <MobileScreen
      title={order.orderNumber}
      subtitle={order.supplierName}
      back={LIST}
      action={<StatusPill status={pill.status} label={pill.label} compact />}
      bottom={bottom}
    >
      {showForm && <ScanInput onScan={receipt.onScan} placeholder="Skanna artikel eller lagerplats…" />}
      {feedback && <MobileNotice tone={feedback.tone}>{feedback.text}</MobileNotice>}
      {undo && <MobileNotice tone={undo.tone}>{undo.text}</MobileNotice>}

      {run && (
        <section className={styles.card} aria-label="Inlevererat">
          <div className={styles.cardTitleRow}>
            <h2 className={styles.cardTitle}>Inlevererat</h2>
            <span className={styles.muted}>
              {run.booked} rad{run.booked === 1 ? "" : "er"}
            </span>
          </div>
          {run.reportedOperations > 0 && (
            <p className={styles.muted}>
              {run.reportedOperations} legooperation{run.reportedOperations === 1 ? "" : "er"} avrapporterade
            </p>
          )}
          <ul className={own.lines}>
            {run.lines.map((line) => (
              <li key={line.key} className={own.line}>
                <span className={own.lineMain}>
                  <span className={own.articleNumber}>{line.articleNumber}</span>
                  <span className={own.articleName}>{line.articleName}</span>
                  {line.detail && <span className={styles.muted}>{line.detail}</span>}
                </span>
                <span className={own.lineQuantity}>
                  {formatQuantity(line.quantity)} {line.unit}
                </span>
              </li>
            ))}
          </ul>
          {run.entries.length > 0 && (
            <div className={styles.bottomRow}>
              <button type="button" className={`${styles.secondary} ${styles.small}`} onClick={() => receiptPrint.openLabels(run.entries)}>
                Etiketter
              </button>
              <button
                type="button"
                className={`${styles.secondary} ${styles.small}`}
                onClick={() => receiptPrint.openPalletCard(run.entries)}
              >
                Pallkort
              </button>
            </div>
          )}
          {run.receiptIds.length > 0 && (
            <button type="button" className={`${styles.danger} ${styles.small}`} disabled={undoing} onClick={() => void undoRun(run)}>
              {undoing ? "Ångrar…" : "Ångra"}
            </button>
          )}
        </section>
      )}
      {receiptPrint.dialogs}

      {!receivable && !run && (
        <MobileNotice tone="warn">
          {order.orderNumber} kan inte tas emot — {pill.label}
        </MobileNotice>
      )}
      {receivable && openRows.length === 0 && !run && <p className={styles.empty}>Alla rader på ordern är redan mottagna.</p>}

      {showForm && (
        <>
          <section className={styles.card}>
            {receipt.locationOptions.length > 0 && (
              <div className={styles.field}>
                <label className={styles.label} htmlFor="receiptLocation">
                  Lagerplats
                </label>
                <select
                  id="receiptLocation"
                  className={styles.select}
                  value={receipt.locationId}
                  onChange={(e) => receipt.setLocationId(e.target.value)}
                >
                  <option value="">Artikelns lagerplats</option>
                  {receipt.locationOptions.map((l) => (
                    <option key={l.id} value={l.id}>
                      {placeLabels.option(l)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={styles.field}>
              <label className={styles.label} htmlFor="receiptDate">
                Bokför per
              </label>
              <DateInput
                id="receiptDate"
                className={own.tall}
                required
                max={receipt.today}
                value={receipt.hasLegoRows ? receipt.today : receipt.receivedOn}
                disabled={receipt.hasLegoRows}
                onValueChange={receipt.setReceivedOn}
              />
            </div>
            {receipt.hasLegoRows && <p className={styles.muted}>Ordern har legorader — de inlevereras alltid per i dag.</p>}
            {receipt.backdated && (
              <p className={styles.muted}>
                Inleveransen bokförs per {receipt.receivedOn}: godset räknas in i lagervärderingen och leveransprecisionen den dagen.
              </p>
            )}
          </section>

          {(count.counting || !suggestRest) && (
            <div className={own.countingNote}>
              <span>{count.counting ? "Räknar skannade artiklar — rader med 0 tas inte emot." : "Rader utan antal tas inte emot."}</span>
              <button type="button" className={styles.textButton} onClick={() => void receipt.resetToRemaining()}>
                Fyll i restantal
              </button>
            </div>
          )}

          {openRows.map((row) => {
            const ordered = toUnitQuantity(Number(row.quantityOrdered), row.unitFactor);
            const received = toUnitQuantity(Number(row.quantityReceived), row.unitFactor);
            const rest = toUnitQuantity(Number(row.quantityOrdered) - Number(row.quantityReceived), row.unitFactor);
            const fieldId = `receive-${row.id}`;
            return (
              <section
                key={row.id}
                id={`receipt-row-${row.id}`}
                className={`${styles.card} ${row.id === lastRowId ? styles.cardSelected : ""}`}
                aria-label={row.articleNumber}
              >
                <div>
                  <div className={own.articleNumber}>{row.articleNumber}</div>
                  <div className={own.articleName}>{row.articleName}</div>
                  {row.moOrderNumber && <div className={styles.muted}>Lego för {row.moOrderNumber}</div>}
                </div>
                <div className={own.quantities}>
                  <MobileFact label="Beställt">
                    {formatQuantity(ordered)} {row.unitCode}
                  </MobileFact>
                  <MobileFact label="Mottaget">
                    {formatQuantity(received)} {row.unitCode}
                  </MobileFact>
                  <MobileFact label="Rest">
                    <strong>
                      {formatQuantity(rest)} {row.unitCode}
                    </strong>
                  </MobileFact>
                </div>
                <div className={own.receiveRow}>
                  <label className={styles.label} htmlFor={fieldId}>
                    Ta emot nu
                  </label>
                  <MobileStepper
                    id={fieldId}
                    value={receipt.quantityOf(row)}
                    onChange={(value) => receipt.setQuantity(row.id, value)}
                    unit={row.unitCode}
                    disabled={pending}
                  />
                </div>
                {receipt.isSerialRow(row) && (
                  <div className={styles.field}>
                    <span className={styles.label}>Serienummer</span>
                    <div className={`${own.serials} ${own.tall}`}>
                      <SerialNumbersInput
                        ariaLabel={`Serienummer — ${row.articleNumber}`}
                        value={receipt.serials[row.id] ?? []}
                        count={receipt.serialCount(row)}
                        onChange={(next) => receipt.setRowSerials(row, next)}
                      />
                    </div>
                  </div>
                )}
                {row.articleBatchTracked && (
                  <BatchFields
                    row={row}
                    orderNumber={order.orderNumber}
                    value={receipt.batches[row.id] ?? NO_BATCHES}
                    onChange={(value) => receipt.setRowBatches(row.id, value)}
                    newKey={receipt.newPartKey}
                  />
                )}
                {rowErrors[row.id] && (
                  <p className={own.rowError} role="alert">
                    {rowErrors[row.id]}
                  </p>
                )}
              </section>
            );
          })}
        </>
      )}
    </MobileScreen>
  );
}

// Batch and Utgångsdatum of a batchstyrd rad, and — Dela på flera batcher —
// extra parts with their own amount (the desktop routine's RowBatchFields).
function BatchFields({
  row,
  orderNumber,
  value,
  onChange,
  newKey,
}: {
  row: PurchaseOrderRow;
  orderNumber: string;
  value: RowBatches;
  onChange: (value: RowBatches) => void;
  newKey: () => number;
}) {
  const setPart = (key: number, patch: Partial<BatchPart>) =>
    onChange({ ...value, parts: value.parts.map((p) => (p.key === key ? { ...p, ...patch } : p)) });
  const id = (name: string, key?: number) => `${name}-${row.id}${key === undefined ? "" : `-${key}`}`;
  return (
    <>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={id("batch")}>
          Batch
        </label>
        <input
          id={id("batch")}
          className={styles.input}
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          placeholder={orderNumber}
          value={value.batchNumber}
          onChange={(e) => onChange({ ...value, batchNumber: e.target.value })}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={id("expires")}>
          Utgångsdatum (valfritt)
        </label>
        <DateInput
          id={id("expires")}
          className={own.tall}
          value={value.expiresOn}
          onValueChange={(next) => onChange({ ...value, expiresOn: next })}
        />
      </div>
      {value.parts.map((p, index) => (
        <div key={p.key} className={own.batchPart}>
          <div className={own.partHead}>
            <span className={styles.label}>Batchdel {index + 2}</span>
            <button
              type="button"
              className={styles.textButton}
              aria-label="Ta bort batchdelen"
              onClick={() => onChange({ ...value, parts: value.parts.filter((x) => x.key !== p.key) })}
            >
              Ta bort
            </button>
          </div>
          <div className={own.receiveRow}>
            <label className={styles.label} htmlFor={id("partQuantity", p.key)}>
              Antal
            </label>
            <MobileStepper
              id={id("partQuantity", p.key)}
              value={p.quantity}
              onChange={(quantity) => setPart(p.key, { quantity })}
              unit={row.unitCode}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={id("partBatch", p.key)}>
              Batch
            </label>
            <input
              id={id("partBatch", p.key)}
              className={styles.input}
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              placeholder={orderNumber}
              value={p.batchNumber}
              onChange={(e) => setPart(p.key, { batchNumber: e.target.value })}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={id("partExpires", p.key)}>
              Utgångsdatum (valfritt)
            </label>
            <DateInput
              id={id("partExpires", p.key)}
              className={own.tall}
              value={p.expiresOn}
              onValueChange={(expiresOn) => setPart(p.key, { expiresOn })}
            />
          </div>
        </div>
      ))}
      <button
        type="button"
        className={styles.textButton}
        onClick={() => onChange({ ...value, parts: [...value.parts, { key: newKey(), quantity: "", batchNumber: "", expiresOn: "" }] })}
      >
        Dela på flera batcher
      </button>
    </>
  );
}
