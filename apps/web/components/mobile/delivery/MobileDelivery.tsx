"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScanInput } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { BatchSelect } from "../../stock/BatchSelect";
import {
  DeliverySerialsField,
  SerialCellPicker,
} from "../../stock/SerialNumbers";
import { usePlaceLabels } from "../../stock/WarehouseMode";
import { PalletCardDialog } from "../../documents/PalletCardDialog";
import { UndoDeliveryDialog } from "../../sales/UndoDeliveryDialog";
import {
  useDeliveryRoutine,
  type DeliveryRoutine,
} from "../../sales/useDeliveryRoutine";
import { useCanOpen } from "../../PermissionsProvider";
import { BATCH_AUTO } from "../../../lib/batch";
import { configuredDeliveryWarning } from "../../../lib/configuredDelivery";
import { deliveryShortageText, usableOnHand } from "../../../lib/deliveryStock";
import { round4 } from "../../../lib/format";
import { serialCountOf } from "../../../lib/serialInput";
import { outflowLocationChoices } from "../../../lib/stockLocations";
import { toUnitQuantity } from "../../../lib/units";
import { useUnsavedGuard } from "../../../lib/unsavedGuard";
import {
  MANUFACTURING_ORDER_STATUS_PILL,
  SALES_ORDER_STATUS_PILL,
  type ManufacturingOrderStatus,
  type SalesOrder,
  type SalesOrderRow,
  type StockLocation,
} from "../../../lib/types";
import { MobileFact, MobileNotice, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import mobile from "../Mobile.module.css";
import styles from "./MobileDelivery.module.css";

const LIST = "/mobil/utleverans";
const fmt = (n: number) =>
  n.toLocaleString("sv-SE", { maximumFractionDigits: 4 });

// Mobildelens Utleverans for one customer order — the mobile presentation of
// Försäljning → Utleverans. Every rule (the open rows, Lagerplats / Batch /
// Serienummer per row, the scan rules, Saldot mot Leverera nu, the booking
// in ONE POST /sales-orders/:id/deliver) is useDeliveryRoutine, shared with
// the desktop routine; here the rows are cards with a stepper, and a booked
// delivery ends in a result view (Följesedel, Pallkort, Ångra…, Nästa
// utleverans). Boka transport is desktop only.
export function MobileDelivery({
  order,
  rows,
  locations,
  suggestRest,
}: {
  order: SalesOrder;
  rows: SalesOrderRow[];
  locations: StockLocation[];
  suggestRest: boolean;
}) {
  const router = useRouter();
  const canOpen = useCanOpen();
  const placeLabels = usePlaceLabels();
  const fieldId = useId();
  const [palletCard, setPalletCard] = useState(false);
  const [undo, setUndo] = useState(false);

  const routine = useDeliveryRoutine({
    order,
    rows,
    locations,
    suggestRest,
    openOrder: (id) => router.replace(`${LIST}/${id}`),
  });
  const {
    done,
    blockedText,
    remainingRows,
    openRows,
    count,
    feedback,
    lastRowId,
    shortageSummary,
    rowsLeft,
    pending,
    formError,
  } = routine;

  // Counted or typed amounts are lost on leaving — ask first.
  useUnsavedGuard(routine.dirty && !done);

  // The row the last scan counted on comes into view.
  useEffect(() => {
    if (lastRowId)
      document
        .getElementById(`${fieldId}-row-${lastRowId}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lastRowId, fieldId]);

  const pill = SALES_ORDER_STATUS_PILL[order.status];
  const orderHref = `/mobil/kundorder/${order.id}`;

  if (done) {
    return (
      <MobileScreen
        title={order.orderNumber}
        subtitle={order.customerName}
        back={LIST}
        bottom={
          <>
            <Link href={LIST} className={mobile.primary}>
              Nästa utleverans
            </Link>
            {remainingRows.length > 0 && !blockedText && (
              <button
                type="button"
                className={mobile.secondary}
                onClick={routine.clearDone}
              >
                Leverera mer på ordern
              </button>
            )}
          </>
        }
      >
        <div className={mobile.card}>
          <h2 className={styles.resultTitle}>
            Följesedel {done.deliveryNumber}
          </h2>
          <MobileNotice tone="ok">{done.message}</MobileNotice>
          <p className={mobile.muted}>
            {remainingRows.length === 0
              ? "Alla rader på ordern är levererade."
              : `${remainingRows.length} rad${remainingRows.length === 1 ? "" : "er"} har rest kvar att leverera.`}
          </p>
          <div className={styles.resultActions}>
            <a
              href={`/api/v1/deliveries/${done.deliveryId}/pdf`}
              className={mobile.secondary}
              target="_blank"
              rel="noopener noreferrer"
            >
              Följesedel {done.deliveryNumber} (PDF)
            </a>
            <button
              type="button"
              className={mobile.secondary}
              onClick={() => setPalletCard(true)}
            >
              Pallkort (PDF)
            </button>
            <button
              type="button"
              className={mobile.textButton}
              onClick={() => setUndo(true)}
            >
              Ångra…
            </button>
          </div>
        </div>
        <PalletCardDialog
          target={
            palletCard
              ? { kind: "delivery", deliveryId: done.deliveryId }
              : null
          }
          onClose={() => setPalletCard(false)}
        />
        {undo && (
          <UndoDeliveryDialog
            orderId={done.orderId}
            deliveryId={done.deliveryId}
            open
            onClose={() => setUndo(false)}
          />
        )}
      </MobileScreen>
    );
  }

  const deliverable = openRows.length > 0;
  const rowsNow = openRows.filter(
    (row) => Number(routine.quantityOf(row)) > 0,
  ).length;

  return (
    <MobileScreen
      title={order.orderNumber}
      subtitle={order.customerName}
      back={LIST}
      bottom={
        deliverable ? (
          <>
            {formError && <MobileNotice tone="error">{formError}</MobileNotice>}
            <span className={styles.bottomSummary}>
              {rowsNow} av {openRows.length} rad
              {openRows.length === 1 ? "" : "er"} levereras nu
              {count.counting
                ? rowsLeft === 0
                  ? " · allt är plockat"
                  : ` · kvar att plocka på ${rowsLeft} rad${rowsLeft === 1 ? "" : "er"}`
                : ""}
            </span>
            <button
              type="button"
              className={mobile.primary}
              disabled={pending}
              onClick={() => void routine.report()}
            >
              {pending ? "Levererar…" : "Leverera"}
            </button>
          </>
        ) : undefined
      }
    >
      <div className={styles.statusRow}>
        <StatusPill status={pill.status} label={pill.label} />
        {canOpen(orderHref) && (
          <Link href={orderHref} className={mobile.textButton}>
            Öppna {order.orderNumber}
          </Link>
        )}
      </div>

      {blockedText && <MobileNotice tone="warn">{blockedText}</MobileNotice>}
      {remainingRows.length === 0 && (
        <p className={mobile.empty}>
          Alla rader på ordern är redan levererade.
        </p>
      )}
      {!deliverable && (
        <Link href={LIST} className={mobile.secondary}>
          Att leverera
        </Link>
      )}

      {deliverable && (
        <>
          <div className={styles.scan}>
            <ScanInput
              placeholder="Skanna artikel eller lagerplats…"
              onScan={routine.onScan}
            />
            {feedback && (
              <MobileNotice tone={feedback.tone}>{feedback.text}</MobileNotice>
            )}
          </div>

          {routine.locationOptions.length > 0 && (
            <div className={mobile.field}>
              <label className={mobile.label} htmlFor={`${fieldId}-location`}>
                Lagerplats
              </label>
              <select
                id={`${fieldId}-location`}
                className={mobile.select}
                value={routine.locationId}
                onChange={(e) => routine.setLocationId(e.target.value)}
              >
                <option value="">Automatiskt</option>
                {outflowLocationChoices(routine.locationOptions).map((l) => (
                  <option key={l.id} value={l.id}>
                    {placeLabels.place(l.warehouseName, l.name)}
                  </option>
                ))}
              </select>
              <p className={mobile.muted}>
                Tas från artikelns lagerplats och sedan från andra platser med
                saldo.
              </p>
            </div>
          )}

          {count.counting && (
            <div className={styles.countingNote}>
              <span>
                Räknar plockade artiklar — rader med 0 levereras inte.
              </span>
              <button
                type="button"
                className={mobile.textButton}
                onClick={() => void routine.resetToRemaining()}
              >
                Fyll i restantal
              </button>
            </div>
          )}
          {shortageSummary && (
            <MobileNotice tone="warn">{shortageSummary}</MobileNotice>
          )}

          {openRows.map((row) => (
            <DeliveryRowCard
              key={row.id}
              id={`${fieldId}-row-${row.id}`}
              row={row}
              routine={routine}
              place={placeLabels.place}
            />
          ))}

          <a
            href={`/api/v1/sales-orders/${order.id}/pick-list`}
            className={mobile.textButton}
            target="_blank"
            rel="noopener noreferrer"
          >
            Plocklista (PDF)
          </a>
        </>
      )}
    </MobileScreen>
  );
}

// One open order row: what is ordered and left, the stock where it is taken
// from, Lagerplats / Batch / Serienummer, and Leverera nu as a stepper.
function DeliveryRowCard({
  id,
  row,
  routine,
  place,
}: {
  id: string;
  row: SalesOrderRow;
  routine: DeliveryRoutine;
  place: (
    warehouseName: string | null | undefined,
    locationName: string,
  ) => string;
}) {
  const { balances, shortages, rowLocations, locationId, batchRows } = routine;
  const unit = row.unitCode;
  const inUnit = (base: number) => toUnitQuantity(base, row.unitFactor);
  const articleBalances = balances?.[row.articleId] ?? [];
  // Where the row is taken from: its own place, else the delivery's, else
  // Automatiskt (the usable stock, spärrade lagerplatser left out).
  const source = rowLocations[row.id] || locationId || null;
  const stock =
    row.articleType === "service" || !balances
      ? null
      : source
        ? round4(
            articleBalances
              .filter((b) => b.locationId === source)
              .reduce((sum, b) => sum + Number(b.quantityOnHand), 0),
          )
        : usableOnHand(articleBalances);
  const pickable = articleBalances.filter(
    (b) => Number(b.quantityOnHand) > 0 && !b.locationBlocked,
  );
  const shortage = shortages[row.id];
  const left = routine.count.counting ? routine.leftOf(row) : null;
  const warning = configuredDeliveryWarning(row, routine.baseQuantityOf(row));
  const rowError = routine.rowErrors[row.id];
  const serialLabel = `Serienummer — ${row.articleNumber}`;

  return (
    <div
      id={id}
      className={`${mobile.card} ${routine.lastRowId === row.id ? mobile.cardSelected : ""}`}
    >
      <div className={styles.rowHead}>
        <span className={styles.articleNumber}>{row.articleNumber}</span>
        <span className={styles.articleName}>{row.articleName}</span>
        {/* The row's TOs (not Makulerad): done or not, and how much has come in. */}
        {row.manufacturingOrders.map((mo) => {
          const moPill =
            MANUFACTURING_ORDER_STATUS_PILL[
              mo.status as ManufacturingOrderStatus
            ];
          return (
            <span key={mo.id} className={styles.moLine}>
              <span>{mo.orderNumber}</span>
              {moPill && (
                <StatusPill
                  status={moPill.status}
                  label={moPill.label}
                  compact
                />
              )}
              <span>
                {fmt(inUnit(Number(mo.quantityReceived)))} av{" "}
                {fmt(inUnit(Number(mo.quantity)))} {unit} inlevererade
              </span>
            </span>
          );
        })}
      </div>

      <div className={styles.rowFacts}>
        <MobileFact label="Beställt">
          {fmt(inUnit(Number(row.quantityOrdered)))}
        </MobileFact>
        <MobileFact label="Levererat">
          {fmt(inUnit(Number(row.quantityDelivered)))}
        </MobileFact>
        <MobileFact label="Rest">
          <strong>
            {fmt(
              inUnit(
                Number(row.quantityOrdered) - Number(row.quantityDelivered),
              ),
            )}
          </strong>
        </MobileFact>
        <MobileFact label="I lager">
          {stock === null ? (
            "–"
          ) : (
            <span className={shortage ? styles.short : undefined}>
              {fmt(inUnit(stock))}
            </span>
          )}
        </MobileFact>
      </div>

      {row.articleType !== "service" && (
        <div className={mobile.field}>
          <label className={mobile.label} htmlFor={`${id}-location`}>
            Lagerplats
          </label>
          <select
            id={`${id}-location`}
            className={mobile.select}
            value={rowLocations[row.id] ?? ""}
            onChange={(e) => routine.setRowLocation(row.id, e.target.value)}
          >
            <option value="">Som ovan</option>
            {pickable.map((b) => (
              <option key={b.locationId} value={b.locationId}>
                {place(b.warehouseName, b.locationName)} (
                {Number(b.quantityOnHand).toLocaleString("sv-SE")} {b.unitCode})
              </option>
            ))}
          </select>
        </div>
      )}

      {row.articleBatchTracked && (
        <div className={styles.control}>
          <label className={mobile.label} htmlFor={`${id}-batch`}>
            Batch
          </label>
          <BatchSelect
            id={`${id}-batch`}
            aria-label={`Batch — ${row.articleNumber}`}
            rows={batchRows}
            articleId={row.articleId}
            locationId={source}
            value={routine.rowBatches[row.id] ?? BATCH_AUTO}
            onChange={(v) => routine.setRowBatch(row.id, v)}
          />
        </div>
      )}

      <div className={styles.quantity}>
        <label className={mobile.label} htmlFor={`${id}-quantity`}>
          Leverera nu{left !== null ? ` · kvar att plocka ${fmt(left)}` : ""}
        </label>
        <MobileStepper
          id={`${id}-quantity`}
          value={routine.quantityOf(row)}
          onChange={(value) => routine.setQuantity(row, value)}
          unit={unit}
        />
      </div>

      {routine.stockSerial(row) && (
        <div className={styles.control}>
          <span className={mobile.label}>Serienummer</span>
          <SerialCellPicker
            ariaLabel={serialLabel}
            rows={batchRows}
            articleId={row.articleId}
            locationId={source}
            value={routine.rowSerialIds[row.id] ?? []}
            onChange={(next) => routine.pickSerials(row, next)}
          />
        </div>
      )}
      {routine.deliverySerial(row) && (
        <div className={styles.control}>
          <span className={mobile.label}>Serienummer</span>
          <DeliverySerialsField
            ariaLabel={serialLabel}
            articleId={row.articleId}
            count={serialCountOf(routine.baseQuantityOf(row))}
            value={routine.rowGivenSerials[row.id] ?? []}
            onChange={(next) => routine.setGivenSerials(row.id, next)}
          />
        </div>
      )}

      {shortage && (
        <MobileNotice tone="warn">
          {deliveryShortageText(
            shortage,
            row,
            routine.placeName(shortage.locationId),
          )}
        </MobileNotice>
      )}
      {warning && <MobileNotice tone="warn">{warning}</MobileNotice>}
      {rowError && <MobileNotice tone="error">{rowError}</MobileNotice>}
    </div>
  );
}
