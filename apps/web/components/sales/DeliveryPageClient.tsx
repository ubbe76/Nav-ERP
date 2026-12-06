"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { Button } from "../ui/Button";
import buttonStyles from "../ui/Button.module.css";
import { StatusPill } from "../ui/StatusPill";
import { SectionHeading } from "../ui/SectionHeading";
import { Field, Input, Select } from "../ui/Field";
import { SearchPicker } from "../ui/SearchPicker";
import { ScanPanel } from "../ui/ScanInput";
import { apiFetch } from "../../lib/api";
import { BatchSelect } from "../stock/BatchSelect";
import { BATCH_AUTO } from "../../lib/batch";
import { serialCountOf } from "../../lib/serialInput";
import { DeliverySerialsField, SerialCellPicker } from "../stock/SerialNumbers";
import { outflowLocationChoices } from "../../lib/stockLocations";
import { notify } from "../../lib/notice";
import { configuredDeliveryWarning } from "../../lib/configuredDelivery";
import { deliveryShortageText, usableOnHand } from "../../lib/deliveryStock";
import { toUnitQuantity } from "../../lib/units";
import {
  MANUFACTURING_ORDER_STATUS_PILL,
  SALES_ORDER_STATUS_PILL,
  type ManufacturingOrderStatus,
  type SalesOrder,
  type SalesOrderRow,
  type StockLocation,
} from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import { HelpLink } from "../ui/HelpLink";
import { GatedLink } from "../ui/GatedLink";
import { FormError, FormHint, FormNotice } from "../ui/Form";
import { BookTransportButton } from "../shipping/BookTransportButton";
import { PalletCardDialog } from "../documents/PalletCardDialog";
import { UndoDeliveryDialog } from "./UndoDeliveryDialog";
import { useDeliveryRoutine } from "./useDeliveryRoutine";
import styles from "./DeliveryPageClient.module.css";
import { formatStockholmDate } from "../../lib/date";
import { usePlaceLabels } from "../stock/WarehouseMode";

// Utleverans routine — report a whole delivery in one go. The routine itself
// (the open rows, Lagerplats / Batch / Serienummer per row, the scan rules,
// Saldot mot Leverera nu and the booking in ONE POST
// /sales-orders/:id/deliver) is useDeliveryRoutine, shared with the mobile
// part (/mobil/utleverans); this is its desktop presentation.
export function DeliveryPageClient({
  locations,
  selected,
  rows,
  openOrders,
  suggestRest,
}: {
  locations: StockLocation[];
  selected: SalesOrder | null;
  rows: SalesOrderRow[];
  // Every deliverable order (Bekräftad or Under tillverkning) — browsable list shown
  // below the picker while no order is selected, so the routine works
  // without knowing the order number (mirrors inleverans' "Mottagbara
  // ordrar").
  openOrders: SalesOrder[];
  // System setting Rest som förslag i antalsfältet → Utleverans: the Leverera
  // nu fields start with the remaining amount (true) or empty (false).
  suggestRest: boolean;
}) {
  const placeLabels = usePlaceLabels();
  const router = useRouter();
  const order = selected;
  const [palletCardDeliveryId, setPalletCardDeliveryId] = useState<string | null>(null);
  // Ångra… from the result block or the notice: the order card's own dialog,
  // row by row (Ångra utleverans is per delivery row).
  const [undoDelivery, setUndoDelivery] = useState<{ orderId: string; deliveryId: string } | null>(null);
  const scanField = useRef<HTMLInputElement>(null);

  const {
    remainingRows,
    blockedText,
    openRows,
    locationId,
    setLocationId,
    locationOptions,
    rowLocations,
    setRowLocation,
    balances,
    placeName,
    trackedArticleIds,
    hasSerialRows,
    batchRows,
    rowBatches,
    setRowBatch,
    stockSerial,
    deliverySerial,
    rowSerialIds,
    pickSerials,
    rowGivenSerials,
    setGivenSerials,
    count,
    quantityOf,
    baseQuantityOf,
    setQuantity,
    leftOf,
    rowsLeft,
    resetToRemaining,
    shortages,
    shortageSummary,
    onScan,
    feedback,
    clearFeedback,
    lastRowId,
    switchOrder,
    report,
    pending,
    rowErrors,
    formError,
    done,
  } = useDeliveryRoutine({
    order,
    rows,
    locations,
    suggestRest,
    openOrder: (id) => router.replace(`/forsaljning/utleverans?order=${id}`),
    onDelivered: (delivered) => {
      notify({
        message: `Utlevererat ${delivered.rowCount} rad${delivered.rowCount === 1 ? "" : "er"} på ${delivered.orderNumber} — följesedel ${delivered.deliveryNumber}.${delivered.assignedText ? ` Serienummer: ${delivered.assignedText}.` : ""}`,
        action: {
          label: "Ångra…",
          run: async () => {
            setUndoDelivery({ orderId: delivered.orderId, deliveryId: delivered.deliveryId });
            return null;
          },
        },
      });
      // Pallkort: auto-open the cards for the delivery (one page per row) —
      // best effort (a popup blocker may stop it); the Pallkort (PDF) link
      // in the result block is the always-there fallback.
      window.open(`/api/v1/deliveries/${delivered.deliveryId}/pallet-card`, "_blank", "noopener");
    },
  });

  // Frakt: "Boka transport" on the result block only when freight is
  // enabled under System → Frakt — fetched once; an error hides the button.
  const [freightEnabled, setFreightEnabled] = useState(false);
  useEffect(() => {
    apiFetch<{ enabled: boolean }>("/api/v1/freight-settings/status")
      .then((r) => setFreightEnabled(r.enabled))
      .catch(() => setFreightEnabled(false));
  }, []);

  // The SearchPicker also fires onChange(null) while the user is typing (it
  // invalidates the previous pick) — only a definite pick should navigate.
  function selectOrder(next: SalesOrder | null) {
    if (!next) return;
    clearFeedback();
    switchOrder(next.id);
  }

  // Serienummer under "Leverera nu": picked in stock, or given at the delivery.
  function serialControl(row: SalesOrderRow) {
    if (stockSerial(row)) {
      return (
        <SerialCellPicker
          ariaLabel={`Serienummer — ${row.articleNumber}`}
          rows={batchRows}
          articleId={row.articleId}
          locationId={rowLocations[row.id] || locationId || null}
          value={rowSerialIds[row.id] ?? []}
          onChange={(next) => pickSerials(row, next)}
        />
      );
    }
    if (deliverySerial(row)) {
      return (
        <DeliverySerialsField
          ariaLabel={`Serienummer — ${row.articleNumber}`}
          articleId={row.articleId}
          count={serialCountOf(baseQuantityOf(row))}
          value={rowGivenSerials[row.id] ?? []}
          onChange={(next) => setGivenSerials(row.id, next)}
        />
      );
    }
    return null;
  }

  const pill = order ? SALES_ORDER_STATUS_PILL[order.status] : null;

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Utleverans</div>
          <div className={shellStyles.meta}>Rapportera leverans mot kundorder</div>
        </div>
        <HelpLink chapter="forsaljning" anchor="utleverans" label="Hjälp om utleverans" />
      </div>

      <ScanPanel
        inputRef={scanField}
        placeholder="Skanna kundorder, artikel eller lagerplats…"
        onScan={onScan}
        feedback={feedback}
      />

      <div className={styles.controls}>
        <Field label="Kundorder" htmlFor="deliveryOrder">
          <SearchPicker
            id="deliveryOrder"
            endpoint="/api/v1/sales-orders?status=confirmed,in_production&withOpenRows=true"
            value={order}
            onChange={selectOrder}
            formatLabel={(o) => `${o.orderNumber} — ${o.customerName}`}
            placeholder="Sök ordernummer, kund, artikelnummer eller benämning…"
            emptyText="Inga kundordrar under tillverkning matchar sökningen"
            renderOption={(o) => (
              <span className={styles.optionRows}>
                <span className={styles.optionTitle}>
                  {o.orderNumber} — {o.customerName}
                </span>
                <span className={styles.optionMeta}>
                  {formatStockholmDate(o.createdAt)} · {SALES_ORDER_STATUS_PILL[o.status].label}
                  {o.openRowCount != null ? ` · ${o.openRowCount} restrad${o.openRowCount === 1 ? "" : "er"}` : ""}
                </span>
              </span>
            )}
          />
        </Field>
        {locationOptions.length > 0 && (
          <Field label="Lagerplats" htmlFor="deliveryLocation">
            <Select id="deliveryLocation" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">Automatiskt</option>
              {outflowLocationChoices(locationOptions).map((l) => (
                <option key={l.id} value={l.id}>
                  {placeLabels.place(l.warehouseName, l.name)}
                </option>
              ))}
            </Select>
            <FormHint>Tas från artikelns lagerplats och sedan från andra platser med saldo.</FormHint>
          </Field>
        )}
        {order && pill && (
          <div className={styles.orderStatus}>
            <StatusPill status={pill.status} label={pill.label} />
            <Link href={`/forsaljning/ordrar/${order.id}`} style={{ fontWeight: 600, color: "inherit" }}>
              Öppna {order.orderNumber}
            </Link>
            <a
              href={`/api/v1/sales-orders/${order.id}/pick-list`}
              className={`${buttonStyles.button} ${buttonStyles.ghost}`}
              download
            >
              Plocklista (PDF)
            </a>
          </div>
        )}
      </div>

      {done && (
        <div className={styles.done}>
          <p style={{ fontWeight: 600, margin: 0 }}>{done.message}</p>
          <a
            href={`/api/v1/deliveries/${done.deliveryId}/pdf`}
            className={`${buttonStyles.button} ${buttonStyles.ghost}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Följesedel {done.deliveryNumber} (PDF)
          </a>
          <button
            type="button"
            className={`${buttonStyles.button} ${buttonStyles.ghost}`}
            onClick={() => setPalletCardDeliveryId(done.deliveryId)}
          >
            Pallkort (PDF)
          </button>
          <PalletCardDialog
            target={palletCardDeliveryId ? { kind: "delivery", deliveryId: palletCardDeliveryId } : null}
            onClose={() => setPalletCardDeliveryId(null)}
          />
          <BookTransportButton
            deliveryId={done.deliveryId}
            shipment={null}
            enabled={freightEnabled}
            defaultCarrierId={order?.carrierId ?? null}
          />
          <button
            type="button"
            className={`${buttonStyles.button} ${buttonStyles.ghost}`}
            onClick={() => setUndoDelivery({ orderId: done.orderId, deliveryId: done.deliveryId })}
          >
            Ångra…
          </button>
        </div>
      )}
      {undoDelivery && (
        <UndoDeliveryDialog
          orderId={undoDelivery.orderId}
          deliveryId={undoDelivery.deliveryId}
          open
          onClose={() => setUndoDelivery(null)}
        />
      )}

      {blockedText && <FormNotice role="status">{blockedText}</FormNotice>}

      {(!order || blockedText) && (
        <div className={styles.openOrders}>
          <SectionHeading>Levererbara ordrar</SectionHeading>
          <Table<SalesOrder>
            columns={[
              { key: "orderNumber", label: "Ordernummer", width: "140px" },
              { key: "customerName", label: "Kund", width: "1fr" },
              { key: "createdAt", label: "Orderdatum", width: "130px" },
              { key: "status", label: "Status", width: "160px" },
              { key: "openRowCount", label: "Restrader", width: "110px", align: "right" },
            ]}
            rows={openOrders}
            emptyText="Inga ordrar väntar på utleverans."
            renderCell={(o, key) => {
              switch (key) {
                case "orderNumber":
                  return (
                    <button type="button" className={styles.rowLink} onClick={() => selectOrder(o)}>
                      {o.orderNumber}
                    </button>
                  );
                case "customerName":
                  return o.customerName;
                case "createdAt":
                  return formatStockholmDate(o.createdAt);
                case "status": {
                  const p = SALES_ORDER_STATUS_PILL[o.status];
                  return <StatusPill status={p.status} label={p.label} compact />;
                }
                case "openRowCount":
                  return o.openRowCount ?? "–";
                default:
                  return null;
              }
            }}
          />
        </div>
      )}

      {order && remainingRows.length === 0 && <p>Alla rader på ordern är redan levererade.</p>}

      {order && openRows.length > 0 && (
        <>
          {count.counting && (
            <div className={styles.countingNote}>
              <span>
                Räknar plockade artiklar — rader med 0 levereras inte.{" "}
                <strong>
                  {rowsLeft === 0 ? "Allt är plockat." : `Kvar att plocka på ${rowsLeft} rad${rowsLeft === 1 ? "" : "er"}.`}
                </strong>
              </span>
              <Button type="button" variant="secondary" size="small" onClick={() => void resetToRemaining()}>
                Fyll i restantal
              </Button>
            </div>
          )}
          {shortageSummary && (
            <FormNotice role="status" className={styles.shortageNotice}>
              {shortageSummary}
            </FormNotice>
          )}
          <Table<SalesOrderRow>
            columns={[
              // Narrower than Inleverans' columns: counting adds Kvar att
              // plocka and the row must still fit beside the menu.
              { key: "articleNumber", label: "Artikelnummer", width: "130px" },
              { key: "articleName", label: "Benämning", width: "1fr" },
              { key: "quantityOrdered", label: "Beställt", width: "80px", align: "right" },
              { key: "unitCode", label: "Enhet", width: "60px" },
              { key: "quantityDelivered", label: "Levererat", width: "80px", align: "right" },
              { key: "remaining", label: "Rest", width: "70px", align: "right" },
              // Usable saldo of the article (spärrade lagerplatser left out), in the row's unit.
              { key: "onHand", label: "I lager", width: "80px", align: "right" },
              ...(count.counting
                ? [{ key: "left", label: "Kvar att plocka", width: "110px", align: "right" as const }]
                : []),
              { key: "location", label: "Lagerplats", width: "190px" },
              ...(trackedArticleIds.length > 0 ? [{ key: "batch", label: "Batch", width: "170px" }] : []),
              // Serienummer sit under the amount (no column of their own: the
              // table would overflow beside the menu).
              { key: "id", label: "Leverera nu", width: hasSerialRows ? "240px" : "180px", align: "right" },
            ]}
            rows={openRows}
            highlightedRowId={lastRowId}
            renderCell={(row, key) => {
              switch (key) {
                case "articleName":
                  return row.manufacturingOrders.length === 0 ? (
                    row.articleName
                  ) : (
                    <span className={styles.nameCell}>
                      <span>{row.articleName}</span>
                      {/* The row's TOs (not Makulerad): done or not, and how much has come in. */}
                      {row.manufacturingOrders.map((mo) => {
                        const moPill = MANUFACTURING_ORDER_STATUS_PILL[mo.status as ManufacturingOrderStatus];
                        return (
                          <span key={mo.id} className={styles.moLine}>
                            <GatedLink href={`/tillverkning/ordrar/${mo.id}`}>{mo.orderNumber}</GatedLink>
                            {moPill && <StatusPill status={moPill.status} label={moPill.label} compact />}
                            <span>
                              {toUnitQuantity(Number(mo.quantityReceived), row.unitFactor).toLocaleString("sv-SE")} av{" "}
                              {toUnitQuantity(Number(mo.quantity), row.unitFactor).toLocaleString("sv-SE")} {row.unitCode} inlevererade
                            </span>
                          </span>
                        );
                      })}
                    </span>
                  );
                case "onHand": {
                  if (row.articleType === "service" || !balances) return "–";
                  const onHand = toUnitQuantity(usableOnHand(balances[row.articleId] ?? []), row.unitFactor);
                  return (
                    <span className={shortages[row.id] ? styles.short : undefined}>{onHand.toLocaleString("sv-SE")}</span>
                  );
                }
                case "quantityOrdered":
                case "quantityDelivered":
                  return toUnitQuantity(Number(row[key]), row.unitFactor);
                case "remaining":
                  return (
                    <strong>
                      {toUnitQuantity(Number(row.quantityOrdered) - Number(row.quantityDelivered), row.unitFactor)}
                    </strong>
                  );
                case "left": {
                  const left = leftOf(row);
                  return left === null ? "–" : left;
                }
                case "location": {
                  const onHand = (balances?.[row.articleId] ?? []).filter((b) => Number(b.quantityOnHand) > 0 && !b.locationBlocked);
                  return (
                    <Select
                      aria-label={`Lagerplats — ${row.articleNumber}`}
                      value={rowLocations[row.id] ?? ""}
                      onChange={(e) => setRowLocation(row.id, e.target.value)}
                      style={{ maxWidth: "100%" }}
                    >
                      <option value="">Som ovan</option>
                      {onHand.map((b) => (
                        <option key={b.locationId} value={b.locationId}>
                          {placeLabels.place(b.warehouseName, b.locationName)} ({Number(b.quantityOnHand).toLocaleString("sv-SE")}{" "}
                          {b.unitCode})
                        </option>
                      ))}
                    </Select>
                  );
                }
                case "batch":
                  return row.articleBatchTracked ? (
                    <BatchSelect
                      aria-label={`Batch — ${row.articleNumber}`}
                      rows={batchRows}
                      articleId={row.articleId}
                      locationId={rowLocations[row.id] || locationId || null}
                      value={rowBatches[row.id] ?? BATCH_AUTO}
                      onChange={(v) => setRowBatch(row.id, v)}
                    />
                  ) : null;
                case "id":
                  return (
                    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        size="sm"
                        aria-label={`Leverera nu — ${row.articleNumber}`}
                        value={quantityOf(row)}
                        onChange={(e) => setQuantity(row, e.target.value)}
                        // Enter hands the next scan back to the scan field.
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          scanField.current?.focus();
                        }}
                      />
                      {serialControl(row)}
                      {(() => {
                        const shortage = shortages[row.id];
                        return shortage ? (
                          <FormNotice className={styles.rowNotice}>
                            {deliveryShortageText(shortage, row, placeName(shortage.locationId))}
                          </FormNotice>
                        ) : null;
                      })()}
                      {(() => {
                        const warning = configuredDeliveryWarning(row, baseQuantityOf(row));
                        return warning ? <FormNotice>{warning}</FormNotice> : null;
                      })()}
                      {rowErrors[row.id] && (
                        <FormError inline>{rowErrors[row.id]}</FormError>
                      )}
                    </span>
                  );
                default:
                  // E3 added non-primitive row fields (manufacturingOrders) to
                  // SalesOrderRow; the default fallback is only ever reached
                  // for plain string columns (articleNumber/articleName/
                  // unitCode) here, so String() keeps those unchanged while
                  // widening the switch's return type to something
                  // ReactNode-compatible.
                  return String(row[key as keyof SalesOrderRow] ?? "");
              }
            }}
          />

          <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center" }}>
            <Button type="button" variant="primary" disabled={pending} onClick={report}>
              {pending ? "Rapporterar…" : "Rapportera utleverans"}
            </Button>
          </div>
          <FormError margin="above">{formError}</FormError>
        </>
      )}
    </>
  );
}
