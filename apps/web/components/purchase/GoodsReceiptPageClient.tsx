"use client";

import { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { Button } from "../ui/Button";
import { StatusPill } from "../ui/StatusPill";
import { SectionHeading } from "../ui/SectionHeading";
import { DateInput } from "../ui/DateInput";
import { Field, Input, Select } from "../ui/Field";
import { SearchPicker } from "../ui/SearchPicker";
import { ScanPanel } from "../ui/ScanInput";
import { usePlaceLabels } from "../stock/WarehouseMode";
import { notify } from "../../lib/notice";
import { toUnitQuantity } from "../../lib/units";
import { SerialNumbersInput } from "../stock/SerialNumbers";
import { PURCHASE_ORDER_STATUS_PILL, type PurchaseOrder, type PurchaseOrderRow, type StockLocation } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import { HelpLink } from "../ui/HelpLink";
import { FormError } from "../ui/Form";
import styles from "./GoodsReceiptPageClient.module.css";
import { formatStockholmDate } from "../../lib/date";
import { useReceiptPrint } from "./useReceiptPrint";
import { NO_BATCHES, RECEIVABLE, articleLabel, useGoodsReceipt, type BatchPart, type RowBatches } from "./useGoodsReceipt";

// Inleverans routine — report a whole goods receipt in one go. The state and
// the rules (prefilled restantal, skanning, GS1, batch parts, serienummer,
// Rapportera and Ångra) are useGoodsReceipt, shared with the mobile part's
// Inleverans; this component is the desktop's drawing of them.
export function GoodsReceiptPageClient({
  locations,
  selected,
  rows,
  openOrders,
  suggestRest,
}: {
  locations: StockLocation[];
  selected: PurchaseOrder | null;
  rows: PurchaseOrderRow[];
  // Every receivable order (status confirmed/partially_received) — browsable
  // list shown below the picker while no order is selected, so the routine
  // works without knowing the order number (like Monitor's ankomstlista).
  openOrders: PurchaseOrder[];
  // System setting Rest som förslag i antalsfältet → Inleverans: the Ta emot
  // nu fields start with the remaining amount (true) or empty (false).
  suggestRest: boolean;
}) {
  const placeLabels = usePlaceLabels();
  const router = useRouter();
  const order = selected;
  const scanField = useRef<HTMLInputElement>(null);
  const receipt = useGoodsReceipt({
    locations,
    order,
    rows,
    suggestRest,
    openOrder: (id) => router.replace(`/inkop/inleverans?order=${id}`),
    // Återkoppling (punkt 7): the notice's Ångra takes back every receipt of
    // this run.
    onBooked: (run) =>
      notify({
        message: `Inlevererat ${run.booked} rad${run.booked === 1 ? "" : "er"} på ${run.orderNumber}.`,
        action: run.receiptIds.length > 0 ? { label: "Ångra", run: () => receipt.undoRun(run) } : undefined,
      }),
  });
  const {
    openRows,
    today,
    locationId,
    setLocationId,
    locationOptions,
    receivedOn,
    setReceivedOn,
    hasLegoRows,
    backdated,
    count,
    feedback,
    rowErrors,
    batches,
    serials,
    pending,
    done,
    lastRowId,
    articleOrders,
    onScan,
    selectOrder,
    pickArticleOrder,
    resetToRemaining,
    report,
  } = receipt;
  // Etikett och pallkort vid inleverans: what the last Rapportera received,
  // printable from the buttons under the notice until the next order or run.
  const printRun = receipt.run && receipt.run.entries.length > 0 ? receipt.run : null;
  const receiptPrint = useReceiptPrint(printRun?.orderId ?? "");

  const pill = order ? PURCHASE_ORDER_STATUS_PILL[order.status] : null;
  const listedOrders = articleOrders?.orders ?? openOrders;

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Inleverans</div>
          <div className={shellStyles.meta}>Rapportera mottagning mot inköpsorder</div>
        </div>
        <HelpLink chapter="inkop" anchor="inleverans" label="Hjälp om inleverans" />
      </div>

      <ScanPanel
        inputRef={scanField}
        placeholder="Skanna inköpsorder, artikel eller lagerplats…"
        onScan={onScan}
        feedback={feedback}
      />

      <div className={styles.controls}>
        <Field label="Inköpsorder" htmlFor="receiptOrder">
          <SearchPicker
            id="receiptOrder"
            endpoint={`/api/v1/purchase-orders?status=${RECEIVABLE.join(",")}&withOpenRows=true`}
            value={order}
            onChange={selectOrder}
            formatLabel={(o) => `${o.orderNumber} — ${o.supplierName}`}
            placeholder="Sök ordernummer, leverantör, artikelnummer eller benämning…"
            emptyText="Inga inköpsordrar matchar sökningen"
            renderOption={(o) => (
              <span className={styles.optionRows}>
                <span className={styles.optionTitle}>
                  {o.orderNumber} — {o.supplierName}
                </span>
                <span className={styles.optionMeta}>
                  {formatStockholmDate(o.createdAt)} · {PURCHASE_ORDER_STATUS_PILL[o.status].label}
                  {o.openRowCount != null ? ` · ${o.openRowCount} restrad${o.openRowCount === 1 ? "" : "er"}` : ""}
                </span>
              </span>
            )}
          />
        </Field>
        {locationOptions.length > 0 && (
          <Field label="Lagerplats" htmlFor="receiptLocation">
            <Select id="receiptLocation" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">Artikelns lagerplats</option>
              {locationOptions.map((l) => (
                <option key={l.id} value={l.id}>
                  {placeLabels.option(l)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {order && (
          <Field label="Bokför per" htmlFor="receiptDate">
            <DateInput
              id="receiptDate"
              size="sm"
              required
              max={today}
              value={hasLegoRows ? today : receivedOn}
              disabled={hasLegoRows}
              title={hasLegoRows ? "Ordern har legorader — de inlevereras alltid per i dag." : undefined}
              onValueChange={setReceivedOn}
            />
          </Field>
        )}
        {order && pill && (
          <div className={styles.orderStatus}>
            <StatusPill status={pill.status} label={pill.label} />
            <Link href={`/inkop/ordrar/${order.id}`} style={{ fontWeight: 600, color: "inherit" }}>
              Öppna {order.orderNumber}
            </Link>
          </div>
        )}
      </div>

      {order && backdated && (
        <p style={{ marginTop: 0 }}>
          Inleveransen bokförs per {receivedOn}: godset räknas in i lagervärderingen och leveransprecisionen den dagen.
        </p>
      )}
      {order && hasLegoRows && (
        <p style={{ marginTop: 0 }}>Ordern har legorader — de inlevereras alltid per i dag.</p>
      )}
      {done && <p style={{ fontWeight: 600, marginTop: 0 }}>{done}</p>}
      {printRun && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "0 0 12px" }}>
          <span>Skriv ut för det som togs emot:</span>
          <Button type="button" size="small" variant="secondary" onClick={() => receiptPrint.openLabels(printRun.entries)}>
            Etiketter
          </Button>
          <Button type="button" size="small" variant="secondary" onClick={() => receiptPrint.openPalletCard(printRun.entries)}>
            Pallkort
          </Button>
        </div>
      )}
      {receiptPrint.dialogs}

      {!order && (
        <div className={styles.openOrders}>
          <SectionHeading
            actions={
              articleOrders && (
                <Button type="button" variant="secondary" size="small" onClick={receipt.clearArticleOrders}>
                  Visa alla
                </Button>
              )
            }
          >
            {articleOrders ? `Ordrar som väntar på ${articleLabel(articleOrders.article)}` : "Mottagbara ordrar"}
          </SectionHeading>
          <Table<PurchaseOrder>
            columns={[
              { key: "orderNumber", label: "Ordernummer", width: "140px" },
              { key: "supplierName", label: "Leverantör", width: "1fr" },
              { key: "createdAt", label: "Orderdatum", width: "130px" },
              { key: "status", label: "Status", width: "160px" },
              { key: "openRowCount", label: "Restrader", width: "110px", align: "right" },
            ]}
            rows={listedOrders}
            emptyText="Inga ordrar väntar på inleverans."
            renderCell={(o, key) => {
              switch (key) {
                case "orderNumber":
                  return (
                    <button
                      type="button"
                      className={styles.rowLink}
                      onClick={() => (articleOrders ? pickArticleOrder(o) : selectOrder(o))}
                    >
                      {o.orderNumber}
                    </button>
                  );
                case "supplierName":
                  return o.supplierName;
                case "createdAt":
                  return formatStockholmDate(o.createdAt);
                case "status": {
                  const p = PURCHASE_ORDER_STATUS_PILL[o.status];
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

      {order && openRows.length === 0 && <p>Alla rader på ordern är redan mottagna.</p>}

      {order && openRows.length > 0 && (
        <>
          {count.counting && (
            <div className={styles.countingNote}>
              <span>Räknar skannade artiklar — rader med 0 tas inte emot.</span>
              <Button type="button" variant="secondary" size="small" onClick={() => void resetToRemaining()}>
                Fyll i restantal
              </Button>
            </div>
          )}
          <Table<PurchaseOrderRow>
            columns={[
              { key: "articleNumber", label: "Artikelnummer", width: "150px" },
              { key: "articleName", label: "Benämning", width: "1fr" },
              { key: "quantityOrdered", label: "Beställt", width: "100px", align: "right" },
              { key: "unitCode", label: "Enhet", width: "70px" },
              { key: "quantityReceived", label: "Mottaget", width: "100px", align: "right" },
              { key: "remaining", label: "Rest", width: "100px", align: "right" },
              { key: "id", label: "Ta emot nu", width: "340px", align: "right" },
            ]}
            rows={openRows}
            highlightedRowId={lastRowId}
            renderCell={(row, key) => {
              switch (key) {
                case "quantityOrdered":
                case "quantityReceived":
                  return toUnitQuantity(Number(row[key]), row.unitFactor);
                case "remaining":
                  return (
                    <strong>
                      {toUnitQuantity(Number(row.quantityOrdered) - Number(row.quantityReceived), row.unitFactor)}
                    </strong>
                  );
                case "id":
                  return (
                    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        size="sm"
                        aria-label={`Ta emot nu — ${row.articleNumber}`}
                        value={receipt.quantityOf(row)}
                        onChange={(e) => receipt.setQuantity(row.id, e.target.value)}
                        // Enter hands the next scan back to the scan field.
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          scanField.current?.focus();
                        }}
                      />
                      {receipt.isSerialRow(row) && (
                        <SerialNumbersInput
                          ariaLabel={`Serienummer — ${row.articleNumber}`}
                          value={serials[row.id] ?? []}
                          count={receipt.serialCount(row)}
                          onChange={(next) => receipt.setRowSerials(row, next)}
                        />
                      )}
                      {row.articleBatchTracked && (
                        <RowBatchFields
                          row={row}
                          orderNumber={order.orderNumber}
                          value={batches[row.id] ?? NO_BATCHES}
                          onChange={(v) => receipt.setRowBatches(row.id, v)}
                          newKey={receipt.newPartKey}
                        />
                      )}
                      {rowErrors[row.id] && (
                        <FormError inline>{rowErrors[row.id]}</FormError>
                      )}
                    </span>
                  );
                default:
                  // Plain fields only — tradeWeight (an object) has its own line.
                  return key === "tradeWeight" ? null : (row[key as Exclude<keyof PurchaseOrderRow, "tradeWeight">] ?? null);
              }
            }}
          />

          <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center" }}>
            <Button type="button" variant="primary" disabled={pending} onClick={report}>
              {pending ? "Rapporterar…" : "Rapportera inleverans"}
            </Button>
          </div>
        </>
      )}
    </>
  );
}

// Batch fields under "Ta emot nu" on a batch-tracked row: the main part's
// batch and, via "Dela på flera batcher", extra parts with their own amount.
function RowBatchFields({
  row,
  orderNumber,
  value,
  onChange,
  newKey,
}: {
  row: PurchaseOrderRow;
  orderNumber: string;
  value: RowBatches;
  onChange: (v: RowBatches) => void;
  newKey: () => number;
}) {
  const setPart = (key: number, patch: Partial<BatchPart>) =>
    onChange({ ...value, parts: value.parts.map((p) => (p.key === key ? { ...p, ...patch } : p)) });
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <Input
        type="text"
        size="sm"
        aria-label={`Batch — ${row.articleNumber}`}
        placeholder={orderNumber}
        value={value.batchNumber}
        onChange={(e) => onChange({ ...value, batchNumber: e.target.value })}
      />
      <DateInput
        size="sm"
        aria-label={`Utgångsdatum — ${row.articleNumber}`}
        title="Utgångsdatum (valfritt)"
        value={value.expiresOn}
        onValueChange={(next) => onChange({ ...value, expiresOn: next })}
      />
      {value.parts.map((p) => (
        <span key={p.key} style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          <Input
            type="number"
            min="0"
            step="any"
            size="sm"
            aria-label={`Antal i delbatch — ${row.articleNumber}`}
            style={{ width: 96 }}
            placeholder="Antal"
            value={p.quantity}
            onChange={(e) => setPart(p.key, { quantity: e.target.value })}
          />
          <Input
            type="text"
            size="sm"
            aria-label={`Batch för delen — ${row.articleNumber}`}
            style={{ width: 140 }}
            placeholder={orderNumber}
            value={p.batchNumber}
            onChange={(e) => setPart(p.key, { batchNumber: e.target.value })}
          />
          <DateInput
            size="sm"
            aria-label={`Utgångsdatum för delen — ${row.articleNumber}`}
            title="Utgångsdatum (valfritt)"
            value={p.expiresOn}
            onValueChange={(value) => setPart(p.key, { expiresOn: value })}
          />
          <Button
            type="button"
            variant="secondary"
            size="small"
            aria-label="Ta bort batchdelen"
            onClick={() => onChange({ ...value, parts: value.parts.filter((x) => x.key !== p.key) })}
          >
            Ta bort
          </Button>
        </span>
      ))}
      <Button
        type="button"
        variant="secondary"
        size="small"
        onClick={() => onChange({ ...value, parts: [...value.parts, { key: newKey(), quantity: "", batchNumber: "", expiresOn: "" }] })}
      >
        Dela på flera batcher
      </Button>
    </span>
  );
}
