"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCountState, useScanFeedback, useScanQueue, useScanState } from "../ui/useOrderScan";
import { ApiError, apiFetch } from "../../lib/api";
import { useBatchBalances } from "../stock/BatchSelect";
import { BATCH_AUTO, batchIdField, expiredBatchLocationId } from "../../lib/batch";
import { compressSerialNumbers } from "../../lib/serials";
import { isDeliverySerial, isStockSerial, useSerialModes } from "../stock/SerialNumbers";
import { confirmDialog } from "../../lib/confirm";
import { apiErrorMessage } from "../../lib/errorMessages";
import { deliveryBlockedText } from "../../lib/deliveryBlocked";
import {
  deliveryShortageSummary,
  deliveryStockShortages,
  unfinishedManufacturingOrders,
} from "../../lib/deliveryStock";
import { enteredRestQuantity, toUnitQuantity } from "../../lib/units";
import {
  countScan,
  enteredQuantity,
  hasCounted,
  isScannableRow,
  leftToCount,
  matchBatchScan,
  matchSerialScan,
  resolveOrderScan,
  salesScanDate,
  type OrderCountState,
  type OrderScanRow,
} from "../../lib/orderScan";
import {
  SALES_ORDER_STATUS_PILL,
  type SalesOrder,
  type SalesOrderRow,
  type SalesOrderStatus,
  type ArticleLocationBalance,
  type ScanGs1,
  type ScanMatch,
  type StockLocation,
} from "../../lib/types";
import { usePlaceLabels } from "../stock/WarehouseMode";

const NO_COUNT: OrderCountState = { counting: false, quantities: {} };

type ArticleMatch = Extract<ScanMatch, { kind: "article" }>;
export type DeliveryLocationOption = Pick<StockLocation, "id" | "name" | "warehouseName"> & { blocked?: boolean };

const articleLabel = (a: { articleNumber: string; name: string }) => `${a.articleNumber} · ${a.name}`;

// An entered quantity in the row's unit → base unit; the rest as shown is
// exactly the rest (enteredRestQuantity), so a factor that is not exact never
// leaves a row 0,0002 short of delivered.
export const deliveryBase = (row: SalesOrderRow, quantity: number) =>
  enteredRestQuantity(quantity, row.unitFactor, Number(row.quantityOrdered), Number(row.quantityDelivered));

// What a booked delivery left behind, for the result block and the notice.
export interface DeliveryDone {
  message: string;
  orderId: string;
  orderNumber: string;
  deliveryId: string;
  deliveryNumber: string;
  // Rows booked, and the serienummer given at the delivery ("" = none).
  rowCount: number;
  assignedText: string;
}

// The Utleverans routine without its presentation — ONE implementation for
// Försäljning → Utleverans (DeliveryPageClient) and the mobile part
// (/mobil/utleverans/[id]): the open rows and why an order cannot be
// delivered, Lagerplats / Batch / Serienummer per row, the counted
// quantities, the scan rules, Saldot mot Leverera nu and the booking itself.
//
// Quantities are prefilled with each row's remaining amount; rows set to 0
// are skipped. All filled-in rows are booked in ONE POST
// /sales-orders/:id/deliver call — C2's batch endpoint — so the whole
// occasion becomes a single delivery (följesedel), atomic across every row.
//
// Skanning (#4, etapp 3): the scan field takes a KO number (picks the
// order), a lagerplats label (picks where the goods are taken from) or an
// article/EAN, which counts one picked per scan on the article's row — the
// first article scan clears the prefilled amounts, so only what was picked is
// delivered, and a scan beyond the customer's Tillåten överleverans (#24; by
// default none) is refused, as the server refuses it. Tjänster and ställkostnadsrader keep
// their remaining amount. The rules are lib/orderScan.ts, shared with
// Inleverans.
//
// GS1 (#8 etapp 2 steg 6): a scanned serienummer (a GS1 code's AI 21, or
// the number itself) picks that number on its article's row — the article
// need not be scanned first — and a scanned batch (AI 10, or the batch
// number) chooses the batch on the row: one chosen batch per row. Both land
// in the row's own fields (Serienummer, Batch), to be seen before Rapportera.
export function useDeliveryRoutine({
  order,
  rows,
  locations,
  suggestRest,
  openOrder,
  onDelivered,
}: {
  order: SalesOrder | null;
  rows: SalesOrderRow[];
  locations: StockLocation[];
  // System setting Rest som förslag i antalsfältet → Utleverans: the Leverera
  // nu fields start with the remaining amount (true) or empty (false).
  suggestRest: boolean;
  // Navigate to another order (a scanned KO number, a pick in the list).
  openOrder: (id: string) => void;
  // After a booked delivery (the notice, the automatic pallet cards).
  onDelivered?: (done: DeliveryDone) => void;
}) {
  const placeLabels = usePlaceLabels();
  const router = useRouter();
  const selectedId = order?.id ?? null;
  const remainingRows = useMemo(
    () => rows.filter((r) => Number(r.quantityDelivered) < Number(r.quantityOrdered)),
    [rows]
  );
  // The address may name an order that cannot be delivered (a quote, an
  // avbruten one): say so at once and offer no rows to deliver, instead of a
  // 409 at Rapportera. A fully delivered order keeps "Alla rader … redan
  // levererade" (the routine's own result).
  const blockedText = order && remainingRows.length > 0 ? deliveryBlockedText(order) : null;
  const openRows = useMemo(() => (blockedText ? [] : remainingRows), [blockedText, remainingRows]);
  // Tillåten överleverans for the order's customer (#24): null = no limit.
  const overDeliveryPercent = order?.overDeliveryPercent === undefined ? 0 : order.overDeliveryPercent;
  // The open rows as the scan rules see them: remaining in the row's unit,
  // and the most this delivery may take — the remaining amount plus the
  // allowed överleverans (the server refuses beyond it).
  const scanRows = useMemo<OrderScanRow[]>(
    () =>
      openRows.map((r) => ({
        id: r.id,
        articleId: r.articleId,
        remaining: toUnitQuantity(Number(r.quantityOrdered) - Number(r.quantityDelivered), r.unitFactor),
        scannable: isScannableRow(r),
        max:
          overDeliveryPercent === null
            ? null
            : toUnitQuantity(
                Number(r.quantityOrdered) * (1 + overDeliveryPercent / 100) - Number(r.quantityDelivered),
                r.unitFactor
              ),
        date: salesScanDate(r, order),
      })),
    [openRows, overDeliveryPercent, order]
  );
  const scanRowOf = (row: SalesOrderRow) => scanRows.find((r) => r.id === row.id)!;

  const [locationId, setLocationId] = useState(""); // "" = Automatiskt
  // Lagerplats per rad: "" = Som ovan (follows the field above). Balances of
  // the open rows' articles per location, fetched once per order (and again
  // after a delivery changed them); null = not known (loading or the read
  // failed), so I lager shows "–" and no row is warned about.
  const [rowLocations, rowLocationsRef, setRowLocations] = useScanState<Record<string, string>>({});
  const [balances, setBalances] = useState<Record<string, ArticleLocationBalance[]> | null>(null);
  // Batch (#8) per row: "" = Automatiskt. Only batch-tracked rows have a choice.
  const [rowBatches, rowBatchesRef, setRowBatches] = useScanState<Record<string, string>>({});
  // Serienummer (#8 etapp 2): numbers picked in stock (serialIds, stock per
  // number) or given at the delivery (serialNumbers, Vid utleverans).
  const serialModes = useSerialModes(openRows.map((r) => ({ articleId: r.articleId, tracking: r.articleTracking })));
  const [rowSerialIds, rowSerialIdsRef, setRowSerialIds] = useScanState<Record<string, string[]>>({});
  const [rowGivenSerials, setRowGivenSerials] = useState<Record<string, string[]>>({});
  const stockSerial = (r: SalesOrderRow) => isStockSerial(r.articleTracking, serialModes, r.articleId);
  const deliverySerial = (r: SalesOrderRow) => isDeliverySerial(r.articleTracking, serialModes, r.articleId);
  const trackedArticleIds = useMemo(
    () => openRows.filter((r) => r.articleBatchTracked).map((r) => r.articleId),
    [openRows]
  );
  const serialStockArticleIds = useMemo(
    () => openRows.filter((r) => isStockSerial(r.articleTracking, serialModes, r.articleId)).map((r) => r.articleId),
    [openRows, serialModes]
  );
  const hasSerialRows = serialStockArticleIds.length > 0 || openRows.some((r) => isDeliverySerial(r.articleTracking, serialModes, r.articleId));
  const { rows: batchRows, reload: reloadBatches } = useBatchBalances([...trackedArticleIds, ...serialStockArticleIds]);
  // A scanned lagerplats that GET /stock/locations leaves out (inactive: it
  // holds nothing), added to the select so the choice can be shown.
  const [scannedLocation, setScannedLocation] = useState<DeliveryLocationOption | null>(null);
  const { count, countRef, setCount } = useCountState(NO_COUNT);
  const { feedback, ok, warn, clear: clearFeedback } = useScanFeedback();
  const [lastRowId, setLastRowId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<DeliveryDone | null>(null);
  // The props the queued scan handlers read — a handler may run after a
  // navigation it did not see.
  const latest = useRef({ order, openRows, scanRows, rows, overDeliveryPercent, batchRows, serialModes, locationId, blockedText });
  const callbacks = useRef({ openOrder, onDelivered });
  useEffect(() => {
    latest.current = { order, openRows, scanRows, rows, overDeliveryPercent, batchRows, serialModes, locationId, blockedText };
    callbacks.current = { openOrder, onDelivered };
  });

  const openArticleKey = useMemo(
    () => Array.from(new Set(openRows.map((r) => r.articleId))).sort().join(","),
    [openRows]
  );
  useEffect(() => {
    setRowLocations({});
    setRowBatches({});
    setRowSerialIds({});
    setRowGivenSerials({});
  }, [selectedId, setRowLocations, setRowBatches, setRowSerialIds]);
  useEffect(() => {
    if (!openArticleKey) {
      setBalances(null);
      return;
    }
    let cancelled = false;
    const ids = openArticleKey.split(",");
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
    Promise.all(
      chunks.map((chunk) =>
        apiFetch<{ rows: ArticleLocationBalance[] }>(`/api/v1/stock/balances?articleIds=${chunk.join(",")}&limit=1000`)
      )
    )
      .then((pages) => {
        if (cancelled) return;
        const byArticle: Record<string, ArticleLocationBalance[]> = {};
        for (const b of pages.flatMap((p) => p.rows)) (byArticle[b.articleId] ??= []).push(b);
        setBalances(byArticle);
      })
      .catch(() => {
        // The per-row choice just offers no balances; Som ovan still works.
        if (!cancelled) setBalances(null);
      });
    return () => {
      cancelled = true;
    };
  }, [openArticleKey, rows]);

  const locationOptions: DeliveryLocationOption[] =
    scannedLocation && !locations.some((l) => l.id === scannedLocation.id) ? [...locations, scannedLocation] : locations;

  // Leverera nu as the field shows it (the row's unit), and in the base unit.
  const quantityOf = (row: SalesOrderRow) => enteredQuantity(scanRowOf(row), count, suggestRest);
  const baseQuantityOf = (row: SalesOrderRow) => deliveryBase(row, Number(quantityOf(row)));

  // Saldot mot Leverera nu: the rows the stock does not cover (a warning, the
  // server books the shortage as a minus), from the place each row takes from.
  const rowSource = (row: SalesOrderRow) => rowLocations[row.id] || locationId || null;
  const shortages = deliveryStockShortages(
    openRows.map((row) => ({
      id: row.id,
      articleId: row.articleId,
      articleType: row.articleType,
      quantity: deliveryBase(row, Number(quantityOf(row)) || 0),
      locationId: rowSource(row),
    })),
    balances
  );
  const shortRows = openRows.filter((row) => shortages[row.id]);
  const shortageSummary = deliveryShortageSummary(
    shortRows.map((row) => ({
      articleNumber: row.articleNumber,
      unfinishedMo: unfinishedManufacturingOrders(row.manufacturingOrders).length > 0,
    }))
  );
  const placeName = (id: string | null): string | null => {
    if (!id) return null;
    const option = locationOptions.find((l) => l.id === id);
    if (option) return placeLabels.place(option.warehouseName, option.name);
    const balance = Object.values(balances ?? {}).flat().find((b) => b.locationId === id);
    return balance ? placeLabels.place(balance.warehouseName, balance.locationName) : "den valda lagerplatsen";
  };

  // Another order: what was counted here is dropped.
  function switchOrder(id: string) {
    setCount(NO_COUNT);
    setLastRowId(null);
    setRowErrors({});
    setFormError(null);
    setDone(null);
    callbacks.current.openOrder(id);
  }

  const numberText = (cell: { batchNumber: string | null }, rowId?: string) => {
    const row = latest.current.openRows.find((r) => r.id === rowId) ?? null;
    return `${cell.batchNumber ?? ""}${row ? ` — ${articleLabel({ articleNumber: row.articleNumber, name: row.articleName })}` : ""}`;
  };
  const placeText = (cell: { warehouseName: string | null; locationName: string | null }) =>
    cell.locationName ? placeLabels.place(cell.warehouseName, cell.locationName) : "en annan lagerplats";

  // A scanned serienummer: picks the number on its row (Serienummer), and
  // Leverera nu follows the picked numbers. true = the scan was a
  // serienummer of this order (handled, whatever came of it).
  function applySerialScan(serialNumber: string, articleIds: string[] | null): boolean {
    const { openRows: currentOpen, batchRows: cells, serialModes: modes, locationId: place, overDeliveryPercent: allowed } = latest.current;
    const serialRows = currentOpen
      .filter((r) => isStockSerial(r.articleTracking, modes, r.articleId))
      .map((r) => {
        const left = Number(r.quantityOrdered) - Number(r.quantityDelivered);
        return {
          id: r.id,
          articleId: r.articleId,
          remainingStyck: left,
          // One styck per number: the allowed överleverans in whole styck.
          maxStyck: allowed === null ? null : Math.floor(Number(r.quantityOrdered) * (1 + allowed / 100) - Number(r.quantityDelivered) + 1e-9),
          date: salesScanDate(r, latest.current.order),
          locationId: rowLocationsRef.current[r.id] || place || null,
        };
      });
    const outcome = matchSerialScan(serialNumber, cells, serialRows, rowSerialIdsRef.current, articleIds);
    if (!outcome) return false;
    switch (outcome.kind) {
      case "picked": {
        const row = currentOpen.find((r) => r.id === outcome.rowId)!;
        setRowSerialIds((prev) => ({ ...prev, [row.id]: [...(prev[row.id] ?? []), outcome.serialId] }));
        setCount({
          counting: true,
          quantities: { ...countRef.current.quantities, [row.id]: String(toUnitQuantity(outcome.count, row.unitFactor)) },
        });
        setLastRowId(row.id);
        setDone(null);
        const text = `Serienummer ${numberText(outcome.cell, row.id)}: ${outcome.count} av ${serialRows.find((r) => r.id === row.id)!.remainingStyck}`;
        if (outcome.over) warn(`${text} — överleverans`);
        else ok(text);
        return true;
      }
      case "already":
        setLastRowId(outcome.rowId);
        warn(`Serienummer ${numberText(outcome.cell, outcome.rowId)} är redan plockat`);
        return true;
      case "blocked":
        warn(`Serienummer ${outcome.cell.batchNumber} står på en spärrad lagerplats (${placeText(outcome.cell)}) — uttag görs inte därifrån`);
        return true;
      case "otherLocation":
        setLastRowId(outcome.rowId);
        warn(`Serienummer ${numberText(outcome.cell, outcome.rowId)} står på ${placeText(outcome.cell)}, inte på radens valda lagerplats`);
        return true;
      case "full":
        warn(`Överplock — serienummer ${outcome.cell.batchNumber}: raden är redan plockad`);
        return true;
    }
  }

  // A scanned batch: chooses the batch on its row (Batch). Returns the row
  // the batch is chosen on (null = not chosen, already explained), or
  // undefined when the scan was no batch of this order.
  function applyBatchScan(batchNumber: string, articleIds: string[] | null): string | null | undefined {
    const { openRows: currentOpen, batchRows: cells, locationId: place } = latest.current;
    const batchScanRows = currentOpen
      .filter((r) => r.articleBatchTracked)
      .map((r) => ({
        id: r.id,
        articleId: r.articleId,
        chosen: rowBatchesRef.current[r.id] ?? BATCH_AUTO,
        date: salesScanDate(r, latest.current.order),
        locationId: rowLocationsRef.current[r.id] || place || null,
      }));
    const outcome = matchBatchScan(batchNumber, cells, batchScanRows, articleIds);
    if (!outcome) return undefined;
    switch (outcome.kind) {
      case "chosen":
        setRowBatches((prev) => ({ ...prev, [outcome.rowId]: outcome.batchId }));
        setLastRowId(outcome.rowId);
        ok(`Batch ${numberText(outcome.cell, outcome.rowId)} vald`);
        return outcome.rowId;
      case "otherBatch":
        setLastRowId(outcome.rowId);
        warn(`Batch ${numberText(outcome.cell, outcome.rowId)}: raden har redan en annan batch vald — en batch per rad, dela leveransen eller byt batch på raden`);
        return null;
      case "blocked":
        warn(`Batch ${outcome.cell.batchNumber} står på en spärrad lagerplats (${placeText(outcome.cell)}) — uttag görs inte därifrån`);
        return null;
      case "otherLocation":
        setLastRowId(outcome.rowId);
        warn(`Batch ${numberText(outcome.cell, outcome.rowId)} finns inte på radens valda lagerplats — den står på ${placeText(outcome.cell)}`);
        return null;
    }
  }

  function applyCount(article: ArticleMatch, onlyRowId?: string, note?: string) {
    const outcome = countScan(latest.current.scanRows, countRef.current, article.id, onlyRowId);
    if (!outcome.counted && !outcome.full) return;
    setLastRowId(outcome.rowId);
    const row = latest.current.openRows.find((r) => r.id === outcome.rowId);
    const amount = `${outcome.quantity} av ${outcome.remaining} ${row?.unitCode ?? ""}`.trim() + (note ? ` — ${note}` : "");
    const allowed = latest.current.overDeliveryPercent;
    const allowance = allowed ? `tillåten överleverans ${allowed.toLocaleString("sv-SE")} %` : null;
    if (!outcome.counted) {
      warn(`Överplock — ${articleLabel(article)} är redan plockad (${amount}${allowance ? `, ${allowance}` : ""})`);
      return;
    }
    setCount(outcome.state);
    setDone(null);
    if (outcome.over) {
      warn(`${articleLabel(article)}: ${amount} — överleverans${allowance ? ` (${allowance})` : ""}`);
    } else {
      ok(`${articleLabel(article)}: ${amount}`);
    }
  }

  const onScan = useScanQueue(handleScan, warn);

  async function handleScan(code: string, matches: ScanMatch[], gs1: ScanGs1 | null) {
    const { order: current, scanRows: currentRows, rows: allRows } = latest.current;
    const intent = resolveOrderScan(
      matches,
      "salesOrder",
      current ? { openRows: currentRows, articleIds: allRows.map((r) => r.articleId) } : null
    );
    // An order that cannot be delivered has no rows to count on: an article
    // scan gets the reason, not "redan levererad" / "finns inte på".
    const blocked = latest.current.blockedText;
    if (blocked && ["count", "articleManual", "articleDone", "articleNotOnOrder"].includes(intent.kind)) {
      warn(blocked);
      return;
    }
    switch (intent.kind) {
      case "location": {
        const m = intent.match;
        const text = `Lagerplats: ${placeLabels.place(m.warehouseName, m.name)}`;
        // A spärrad lagerplats is never drawn from (409 stock-location-blocked): not selected.
        if (m.blocked) {
          warn(`${text} — spärrad, uttag görs inte därifrån`);
          return;
        }
        if (!locations.some((l) => l.id === m.id)) {
          setScannedLocation({ id: m.id, name: m.name, warehouseName: m.warehouseName });
        }
        setLocationId(m.id);
        if (m.active) ok(text);
        else warn(`${text} — inaktiv, det finns inget saldo på den`);
        return;
      }
      case "count": {
        const article = intent.match;
        // A GS1 code named the article and, next to it, a serienummer or a
        // batch: the number is picked / the batch chosen on the row.
        const row = latest.current.openRows.find((r) => r.articleId === article.id && isScannableRow(r));
        if (gs1?.serial && row && isStockSerial(row.articleTracking, latest.current.serialModes, row.articleId)) {
          if (!applySerialScan(gs1.serial, [article.id])) {
            warn(`Serienummer ${gs1.serial} finns inte i lager — ${articleLabel(article)}`);
          }
          return;
        }
        if (gs1?.batch && row?.articleBatchTracked) {
          const rowId = applyBatchScan(gs1.batch, [article.id]);
          if (rowId === undefined) warn(`Batch ${gs1.batch} finns inte i lager — ${articleLabel(article)}`);
          else if (rowId !== null) applyCount(article, rowId, `batch ${gs1.batch}`);
          return;
        }
        applyCount(article);
        return;
      }
      case "order": {
        const m = intent.match;
        if (m.id === current?.id) {
          ok(`${m.orderNumber} är redan vald`);
          return;
        }
        if (m.status !== "confirmed" && m.status !== "in_production") {
          warn(`${m.orderNumber} kan inte levereras — ${SALES_ORDER_STATUS_PILL[m.status as SalesOrderStatus]?.label ?? m.status}`);
          return;
        }
        if (hasCounted(countRef.current, suggestRest) && !(await confirmDialog(`Byta till ${m.orderNumber}? Det du har plockat på ${current?.orderNumber} levereras inte.`, { confirmLabel: "Byt order" }))) {
          return;
        }
        ok(`${m.orderNumber} — ${m.partyName}`);
        switchOrder(m.id);
        return;
      }
      case "articleManual":
        warn(`${articleLabel(intent.match)} räknas inte vid plock — skriv antalet för hand`);
        return;
      case "articleDone":
        warn(`${articleLabel(intent.match)} är redan levererad på ${current?.orderNumber}`);
        return;
      case "articleNotOnOrder":
        warn(`${articleLabel(intent.match)} finns inte på ${current?.orderNumber}`);
        return;
      case "articleWithoutOrder":
        warn(`Skanna eller välj kundordern först — ${articleLabel(intent.match)}`);
        return;
      case "wrongKind":
        warn(
          `${code} är en ${intent.match.kind === "purchaseOrder" ? "inköpsorder" : "tillverkningsorder"} — skanna en kundorder, en artikel eller en lagerplats`
        );
        return;
      case "unknown": {
        // No article, order or place: the number itself — a serienummer
        // that stands in stock for a row here, or a batch (which is chosen,
        // not counted: the code named no article to count).
        const serialNumber = gs1 ? gs1.serial : code;
        const batchNumber = gs1 ? gs1.batch : code;
        if (current && serialNumber && applySerialScan(serialNumber, null)) return;
        if (current && batchNumber && applyBatchScan(batchNumber, null) !== undefined) return;
        warn(`Ingen träff för ${code}`);
        return;
      }
    }
  }

  async function resetToRemaining() {
    if (hasCounted(count, suggestRest) && !(await confirmDialog("Det du har plockat ersätts med restantalen.", { confirmLabel: "Fyll i restantal" }))) {
      return;
    }
    // With the rest suggested, no typed values is the rest; without, the rest
    // has to be written into the fields.
    setCount(
      suggestRest
        ? NO_COUNT
        : { counting: false, quantities: Object.fromEntries(scanRows.map((r) => [r.id, String(r.remaining)])) }
    );
    setLastRowId(null);
    clearFeedback();
  }

  async function report() {
    setRowErrors({});
    setFormError(null);
    setDone(null);

    const toDeliver = openRows
      .map((row) => ({ row, quantity: Number(quantityOf(row)) }))
      .filter(({ quantity }) => quantity > 0);
    if (!selectedId) return;
    if (toDeliver.length === 0) {
      setFormError("Ingen rad har något antal att leverera. Fyll i Leverera nu.");
      return;
    }
    const deliveredOrderId = selectedId;

    // Vid utleverans: the numbers shown must be one per styck.
    const serialErrors: Record<string, string> = {};
    for (const { row, quantity } of toDeliver) {
      if (!deliverySerial(row)) continue;
      const given = rowGivenSerials[row.id] ?? [];
      const styck = deliveryBase(row, quantity);
      if (given.length > 0 && given.length !== styck) {
        serialErrors[row.id] = `Ange ett serienummer per styck — ${given.length} av ${styck} angivna.`;
      }
    }
    if (Object.keys(serialErrors).length > 0) {
      setRowErrors(serialErrors);
      return;
    }

    // Saldot räcker inte: asked once before anything is booked (the server
    // would take the rest as a minus without a word).
    if (shortageSummary && !(await confirmDialog(shortageSummary, { confirmLabel: "Leverera ändå" }))) {
      return;
    }

    setPending(true);
    try {
      const result = await apiFetch<{ deliveryId: string; deliveryNumber: string; orderStatus: string; assignedSerials?: { rowId: string; serialNumbers: string[] }[] }>(
        `/api/v1/sales-orders/${selectedId}/deliver`,
        {
          method: "POST",
          body: JSON.stringify({
            locationId: locationId || undefined,
            rows: toDeliver.map(({ row, quantity }) => ({
              rowId: row.id,
              quantity: deliveryBase(row, quantity),
              // Only a row that overrides the field above carries its own plats.
              locationId:
                rowLocations[row.id] ||
                (row.articleBatchTracked
                  ? expiredBatchLocationId(batchRows, row.articleId, rowBatches[row.id] ?? BATCH_AUTO, locationId)
                  : undefined) ||
                undefined,
              ...(row.articleBatchTracked ? batchIdField(rowBatches[row.id] ?? BATCH_AUTO) : {}),
              ...(stockSerial(row) && (rowSerialIds[row.id] ?? []).length > 0 ? { serialIds: rowSerialIds[row.id] } : {}),
              ...(deliverySerial(row) && (rowGivenSerials[row.id] ?? []).length > 0 ? { serialNumbers: rowGivenSerials[row.id] } : {}),
            })),
          }),
        }
      );
      // Serienummer given at the delivery, per row.
      const assignedText = (result.assignedSerials ?? [])
        .map((a) => `${openRows.find((r) => r.id === a.rowId)?.articleNumber ?? ""} ${compressSerialNumbers(a.serialNumbers)}`.trim())
        .join("; ");
      const delivered: DeliveryDone = {
        message: `${toDeliver.length} ${toDeliver.length === 1 ? "rad utlevererad" : "rader utlevererade"}${assignedText ? ` — serienummer: ${assignedText}` : ""}`,
        orderId: deliveredOrderId,
        orderNumber: order?.orderNumber ?? "",
        deliveryId: result.deliveryId,
        deliveryNumber: result.deliveryNumber,
        rowCount: toDeliver.length,
        assignedText,
      };
      setDone(delivered);
      setCount(NO_COUNT);
      setLastRowId(null);
      setRowLocations({});
      setRowBatches({});
      setRowSerialIds({});
      setRowGivenSerials({});
      reloadBatches();
      clearFeedback();
      callbacks.current.onDelivered?.(delivered);
    } catch (err) {
      const message = apiErrorMessage(err, "Kunde inte leverera");
      // The API names the row only for sales-order-row-not-found (its English
      // text carries the row id); over-delivery names none, but its rows are
      // the ones whose entered amount exceeds what the row may take, so they
      // are found the same way the scan rules find them. Anything else (a
      // blocked location, a wrong status) stays at the button.
      const apiCode = err instanceof ApiError ? err.code : undefined;
      const apiText = err instanceof ApiError ? err.message : "";
      let attributed: string[] = [];
      if (apiCode === "sales-order-row-not-found") {
        attributed = toDeliver.filter(({ row }) => apiText.includes(row.id)).map(({ row }) => row.id);
      } else if (apiCode === "over-delivery") {
        attributed = toDeliver
          .filter(({ row, quantity }) => {
            const max = scanRowOf(row).max;
            return max !== null && quantity > max;
          })
          .map(({ row }) => row.id);
      }
      if (attributed.length > 0) {
        setRowErrors(Object.fromEntries(attributed.map((id) => [id, message])));
      } else {
        setFormError(message);
      }
    }
    setPending(false);
    router.refresh();
  }

  // Leverera nu typed (or stepped) by hand.
  function setQuantity(row: SalesOrderRow, value: string) {
    setCount({ ...countRef.current, quantities: { ...countRef.current.quantities, [row.id]: value } });
  }

  // Serienummer picked in stock on a row — one styck per number: Leverera nu
  // follows the picked numbers.
  function pickSerials(row: SalesOrderRow, next: string[]) {
    setRowSerialIds((prev) => ({ ...prev, [row.id]: next }));
    const quantities = { ...countRef.current.quantities };
    if (next.length > 0) quantities[row.id] = String(toUnitQuantity(next.length, row.unitFactor));
    else delete quantities[row.id];
    setCount({ ...countRef.current, quantities });
  }

  // Kvar att plocka, shown once counting has started.
  const rowsLeft = count.counting ? scanRows.filter((r) => (leftToCount(r, count, suggestRest) ?? 0) > 0).length : 0;

  return {
    remainingRows,
    blockedText,
    openRows,
    scanRowOf,
    // Lagerplats: the delivery's (""= Automatiskt) and per row ("" = Som ovan).
    locationId,
    setLocationId,
    locationOptions,
    rowLocations,
    setRowLocation: (rowId: string, value: string) => setRowLocations((prev) => ({ ...prev, [rowId]: value })),
    balances,
    placeName,
    // Batch and serienummer.
    trackedArticleIds,
    hasSerialRows,
    batchRows,
    rowBatches,
    setRowBatch: (rowId: string, value: string) => setRowBatches((prev) => ({ ...prev, [rowId]: value })),
    stockSerial,
    deliverySerial,
    rowSerialIds,
    pickSerials,
    rowGivenSerials,
    setGivenSerials: (rowId: string, next: string[]) => setRowGivenSerials((prev) => ({ ...prev, [rowId]: next })),
    // Leverera nu.
    count,
    quantityOf,
    baseQuantityOf,
    setQuantity,
    leftOf: (row: SalesOrderRow) => leftToCount(scanRowOf(row), count, suggestRest),
    rowsLeft,
    resetToRemaining,
    // Something to lose on leaving (counted, or typed with no suggested rest).
    dirty: hasCounted(count, suggestRest),
    shortages,
    shortageSummary,
    // Scanning.
    onScan,
    feedback,
    clearFeedback,
    lastRowId,
    switchOrder,
    // Booking.
    report,
    pending,
    rowErrors,
    formError,
    done,
    clearDone: () => setDone(null),
  };
}

export type DeliveryRoutine = ReturnType<typeof useDeliveryRoutine>;
