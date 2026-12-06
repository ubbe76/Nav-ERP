"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCountState, useScanFeedback, useScanQueue, useScanState } from "../ui/useOrderScan";
import { apiFetch } from "../../lib/api";
import { usePlaceLabels } from "../stock/WarehouseMode";
import { confirmDialog } from "../../lib/confirm";
import { notify } from "../../lib/notice";
import { apiErrorMessage } from "../../lib/errorMessages";
import { useUnsavedGuard } from "../../lib/unsavedGuard";
import { runWithShortageConfirm } from "../../lib/materialShortage";
import { enteredRestQuantity, toUnitQuantity } from "../../lib/units";
import { SERIAL_NUMBERS_MAX, serialCountOf } from "../../lib/serialInput";
import { isStockSerial, useSerialModes } from "../stock/SerialNumbers";
import {
  countScan,
  enteredQuantity,
  hasCounted,
  isScannableRow,
  placeBatchScan,
  purchaseScanDate,
  receiptScanFields,
  resolveOrderScan,
  serialScanDuplicate,
  serialScanRow,
  type OrderCountState,
  type OrderScanRow,
} from "../../lib/orderScan";
import {
  PURCHASE_ORDER_STATUS_PILL,
  type Paged,
  type PurchaseOrder,
  type PurchaseOrderRow,
  type PurchaseOrderStatus,
  type ScanGs1,
  type ScanMatch,
  type StockLocation,
} from "../../lib/types";
import { stockholmToday } from "../../lib/date";
import type { ReceiptPrintEntry } from "../../lib/receiptPrint";

// Inleverans — the routine's state and rules, shared by the desktop routine
// (Inköp → Inleverans, GoodsReceiptPageClient) and the mobile part's
// (/mobil/inleverans, components/mobile/receipt). The two only differ in
// what they draw and in how an order is opened (`openOrder`).

// Mirrors PURCHASE_ORDER_RECEIVABLE_STATUSES (shared purchase.ts): a Skickad
// order can be received, an Utkast is confirmed first.
export const RECEIVABLE: PurchaseOrderStatus[] = ["sent", "confirmed", "partially_received"];
const NO_COUNT: OrderCountState = { counting: false, quantities: {} };

export type ReceiptArticleMatch = Extract<ScanMatch, { kind: "article" }>;
export type ReceiptLocationOption = Pick<StockLocation, "id" | "name" | "warehouseName"> & { blocked?: boolean };

// Batch (#8): one batch number per batch-tracked row (empty = the order's
// number) plus extra parts when the row is split over several batches.
export interface BatchPart {
  key: number;
  quantity: string;
  batchNumber: string;
  expiresOn: string;
}
export interface RowBatches {
  batchNumber: string;
  expiresOn: string;
  parts: BatchPart[];
}
export const NO_BATCHES: RowBatches = { batchNumber: "", expiresOn: "", parts: [] };

// What one Rapportera booked: the receipts (Ångra takes them back, last
// first), what to print (a service row receives no goods) and every booked
// part as a line. `complete` = no row failed.
export interface ReceiptRunLine {
  key: string;
  receiptIds: string[];
  articleNumber: string;
  articleName: string;
  quantity: number;
  unit: string;
  detail: string | null;
}
export interface ReceiptRun {
  orderId: string;
  orderNumber: string;
  booked: number;
  reportedOperations: number;
  receiptIds: string[];
  entries: ReceiptPrintEntry[];
  lines: ReceiptRunLine[];
  complete: boolean;
}

export const articleLabel = (a: { articleNumber: string; name: string }) => `${a.articleNumber} · ${a.name}`;

// An entered quantity in the row's unit → base unit; the rest as shown is
// exactly the rest (enteredRestQuantity), so a factor that is not exact never
// leaves a row 0,0002 short of received (IO-1024).
export const receiptBase = (row: PurchaseOrderRow, quantity: number) =>
  enteredRestQuantity(quantity, row.unitFactor, Number(row.quantityOrdered), Number(row.quantityReceived));

// The receivable orders with an open row of the article — the answer to an
// article scanned before an order is chosen.
export async function receivableOrdersForArticle(articleId: string): Promise<PurchaseOrder[]> {
  return (
    await apiFetch<Paged<PurchaseOrder>>(
      `/api/v1/purchase-orders?status=${RECEIVABLE.join(",")}&withOpenRows=true&openArticleId=${articleId}&limit=100`
    )
  ).rows;
}

// Report a whole goods receipt in one go. Quantities are prefilled with each
// row's remaining amount; rows set to 0 are skipped. Each row is booked via
// the existing per-row endpoint (atomic per row, order status recomputed per
// call).
//
// Skanning (#4, etapp 2): the scan field takes an IO number (picks the
// order), a lagerplats label (picks the location) or an article/EAN, which
// counts one per scan on the article's row — the first article scan clears
// the prefilled amounts, so only what was counted is received (the rules are
// lib/orderScan.ts, shared with Utleverans).
//
// GS1 (#8 etapp 2 steg 6): a code that carries a batch (AI 10) and an
// utgångsdatum (17) counts in that batch on a batchstyrd rad — the row's
// Batch/Utgångsdatum are filled when empty (a typed value is never
// overwritten), another batch than the row's becomes a batch part. On a
// serienummerrad a code with a serienummer (21) adds the number to the
// row's list; scanned without one, the row waits for its numbers — the next
// codes that are nothing else are taken as them. Everything scanned lands in
// fields shown on the row, to be checked before Rapportera.
export function useGoodsReceipt({
  locations,
  order,
  rows,
  suggestRest,
  openOrder,
  onBooked,
}: {
  locations: StockLocation[];
  order: PurchaseOrder | null;
  rows: PurchaseOrderRow[];
  // System setting Rest som förslag i antalsfältet → Inleverans: the Ta emot
  // nu fields start with the remaining amount (true) or empty (false).
  suggestRest: boolean;
  // Navigates to the routine with this order chosen (the state is reset first).
  openOrder: (orderId: string) => void;
  // After a Rapportera that booked something (the desktop's notice with Ångra).
  onBooked?: (run: ReceiptRun) => void;
}) {
  const placeLabels = usePlaceLabels();
  const router = useRouter();
  const selectedId = order?.id ?? null;
  const openRows = useMemo(
    () => rows.filter((r) => Number(r.quantityReceived) < Number(r.quantityOrdered)),
    [rows]
  );
  // The open rows as the scan rules see them: remaining in the row's unit.
  const scanRows = useMemo<OrderScanRow[]>(
    () =>
      openRows.map((r) => ({
        id: r.id,
        articleId: r.articleId,
        remaining: toUnitQuantity(Number(r.quantityOrdered) - Number(r.quantityReceived), r.unitFactor),
        scannable: isScannableRow(r),
        // The over-receipt tolerance is the server's to apply.
        max: null,
        date: purchaseScanDate(r, order),
      })),
    [openRows, order]
  );

  const [locationId, setLocationId] = useState(""); // "" = artikelns lagerplats
  // Bokför per (#19): the day the goods arrived — an earlier day values them
  // then and counts the order as received then. A lego row reports its TO
  // operation now, so an order with one is received per today. Back to
  // today for every new order: a forgotten earlier date must not follow.
  const [today] = useState(stockholmToday);
  const [receivedOn, setReceivedOn] = useState(today);
  useEffect(() => setReceivedOn(today), [selectedId, today]);
  const hasLegoRows = openRows.some((r) => r.moOperationId !== null);
  const backdated = !hasLegoRows && receivedOn !== "" && receivedOn !== today;
  // A scanned lagerplats that GET /stock/locations leaves out (inactive — a
  // receipt into it reactivates it), added to the select so it can be shown.
  const [scannedLocation, setScannedLocation] = useState<ReceiptLocationOption | null>(null);
  const { count, countRef, setCount } = useCountState(NO_COUNT);
  useUnsavedGuard(hasCounted(count, suggestRest));
  const { feedback, ok, warn, clear: clearFeedback } = useScanFeedback();
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [batches, batchesRef, setBatches] = useScanState<Record<string, RowBatches>>({});
  // Serienummer (#8 etapp 2) per row: one number per styck, for the articles
  // whose numbers are created at the receipt.
  const [serials, serialsRef, setSerials] = useScanState<Record<string, string[]>>({});
  // The serienummerrad that an article scan without a number left waiting
  // for its numbers.
  const awaitingSerialRow = useRef<string | null>(null);
  const serialModes = useSerialModes(openRows.map((r) => ({ articleId: r.articleId, tracking: r.articleTracking })));
  const nextPartKey = useRef(1);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // What the last Rapportera received — printable (Etikett och pallkort vid
  // inleverans) and undoable until the next order, scan or run.
  const [run, setRun] = useState<ReceiptRun | null>(null);
  const [lastRowId, setLastRowId] = useState<string | null>(null);
  // An article scanned before an order was chosen that is open on several
  // orders: the list narrows to them until one is picked.
  const [articleOrders, setArticleOrders] = useState<{ article: ReceiptArticleMatch; orders: PurchaseOrder[]; gs1: ScanGs1 | null } | null>(null);
  // The scan that chose the order: counted once the order's rows have loaded.
  const pendingCount = useRef<{ orderId: string; article: ReceiptArticleMatch; gs1: ScanGs1 | null } | null>(null);
  // A queued scan that switched order waits here until the new order has
  // loaded, so the next scan in the queue counts against it, not the old one.
  const orderWaiter = useRef<{ orderId: string; resolve: () => void } | null>(null);
  function waitForOrder(orderId: string): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        orderWaiter.current = null;
        resolve();
      }, 5000);
      orderWaiter.current = {
        orderId,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
      };
    });
  }
  // The props the queued scan handlers read — a handler may run after a
  // navigation it did not see.
  const latest = useRef({ order, openRows, scanRows, rows, serialModes });
  useEffect(() => {
    latest.current = { order, openRows, scanRows, rows, serialModes };
    const waiter = orderWaiter.current;
    if (waiter && waiter.orderId === selectedId) {
      orderWaiter.current = null;
      waiter.resolve();
    }
  });

  const locationOptions: ReceiptLocationOption[] =
    scannedLocation && !locations.some((l) => l.id === scannedLocation.id) ? [...locations, scannedLocation] : locations;

  function goToOrder(id: string) {
    setCount(NO_COUNT);
    setBatches({});
    setSerials({});
    awaitingSerialRow.current = null;
    setRowErrors({});
    setDone(null);
    setRun(null);
    setLastRowId(null);
    setArticleOrders(null);
    openOrder(id);
  }

  // The SearchPicker also fires onChange(null) while the user is typing (it
  // invalidates the previous pick) — only a definite pick should navigate.
  async function selectOrder(next: PurchaseOrder | null) {
    if (!next) return;
    // The same question as switching by scanning — the counted quantities
    // would go without a word.
    if (
      next.id !== latest.current.order?.id &&
      hasCounted(countRef.current, suggestRest) &&
      !(await confirmDialog(`Byta till ${next.orderNumber}? Det du har räknat på ${latest.current.order?.orderNumber ?? "ordern"} tas inte emot.`, { confirmLabel: "Byt order" }))
    ) {
      return;
    }
    pendingCount.current = null;
    clearFeedback();
    goToOrder(next.id);
  }

  // The serienummerrad whose numbers are created at the receipt.
  const isSerialRow = (row: PurchaseOrderRow) => isStockSerial(row.articleTracking, serialModes, row.articleId);

  // How the row's article is tracked in stock, as the scan rules ask: a
  // serienummerrad only when the numbers are created at the receipt.
  function rowTracking(row: PurchaseOrderRow): "batch" | "serial" | null {
    if (isStockSerial(row.articleTracking, latest.current.serialModes, row.articleId)) return "serial";
    return row.articleBatchTracked ? "batch" : null;
  }

  // The serienummerrader of an article, in styck (one number each).
  function serialRowsOf(articleId: string) {
    return latest.current.openRows
      .filter((r) => r.articleId === articleId && rowTracking(r) === "serial")
      .map((r) => ({
        id: r.id,
        articleId: r.articleId,
        remainingStyck: Number(r.quantityOrdered) - Number(r.quantityReceived),
        maxStyck: null,
        date: purchaseScanDate(r, latest.current.order),
      }));
  }

  // A scanned serienummer into a row's list; Ta emot nu follows the list.
  function addScannedSerial(rowId: string, serialNumber: string) {
    const row = latest.current.openRows.find((r) => r.id === rowId);
    if (!row) return;
    const label = articleLabel({ articleNumber: row.articleNumber, name: row.articleName });
    setLastRowId(rowId);
    if (serialScanDuplicate(serialsRef.current, serialNumber) !== null) {
      warn(`Serienummer ${serialNumber} är redan skannat — ${label}`);
      return;
    }
    const list = [...(serialsRef.current[rowId] ?? []), serialNumber];
    if (list.length > SERIAL_NUMBERS_MAX) {
      warn(`Högst ${SERIAL_NUMBERS_MAX} serienummer åt gången — ${label}`);
      return;
    }
    setSerials((prev) => ({ ...prev, [rowId]: list }));
    setCount({
      counting: true,
      quantities: { ...countRef.current.quantities, [rowId]: String(toUnitQuantity(list.length, row.unitFactor)) },
    });
    setDone(null);
    setRun(null);
    const styck = Number(row.quantityOrdered) - Number(row.quantityReceived);
    const text = `${label}: serienummer ${serialNumber} — ${list.length} av ${styck}`;
    if (list.length > styck) warn(`${text} — mer än restantalet`);
    else ok(text);
  }

  // An article scan, with what a GS1 code said next to the article.
  function applyScan(article: ReceiptArticleMatch, gs1: ScanGs1 | null) {
    const { scanRows: currentRows, openRows: currentOpen } = latest.current;
    const serialRows = serialRowsOf(article.id);
    const serialTarget =
      serialRows.length > 0
        ? serialScanRow(serialRows, article.id, Object.fromEntries(serialRows.map((r) => [r.id, (serialsRef.current[r.id] ?? []).length]))) ?? serialRows[0]!
        : null;
    // The row an ordinary count would take (Inleverans has no cap, so there
    // always is one).
    const counted = countScan(currentRows, countRef.current, article.id);
    const targetId = serialTarget?.id ?? (counted.counted ? counted.rowId : null);
    const row = currentOpen.find((r) => r.id === targetId);
    const fields = receiptScanFields(row ? rowTracking(row) : null, gs1);
    awaitingSerialRow.current = null;
    if (!row || fields.kind === "plain") {
      applyCount(article);
      return;
    }
    if (fields.kind === "serial") {
      addScannedSerial(row.id, fields.serialNumber);
      // More numbers of the same article may follow as bare codes.
      awaitingSerialRow.current = row.id;
      return;
    }
    if (fields.kind === "awaitSerial") {
      awaitingSerialRow.current = row.id;
      setLastRowId(row.id);
      // Counting starts — the prefilled restantal cannot stand without numbers.
      setCount({ counting: true, quantities: { ...countRef.current.quantities, [row.id]: countRef.current.quantities[row.id] ?? "0" } });
      ok(`${articleLabel(article)} har serienummer — skanna serienumren, ett per styck`);
      return;
    }
    // A batch: on the row's own part, an extra part that has it, or a new one.
    const current = batchesRef.current[row.id] ?? NO_BATCHES;
    const placement = placeBatchScan(current, fields);
    if (placement.target === "main") {
      setBatches((prev) => ({ ...prev, [row.id]: { ...current, batchNumber: placement.batchNumber, expiresOn: placement.expiresOn } }));
      applyCount(article, row.id, `batch ${fields.batchNumber}`);
      return;
    }
    const parts =
      placement.target === "part"
        ? current.parts.map((p, i) => (i === placement.index ? { ...p, quantity: placement.quantity, expiresOn: placement.expiresOn } : p))
        : [...current.parts, { key: nextPartKey.current++, quantity: placement.quantity, batchNumber: placement.batchNumber, expiresOn: placement.expiresOn }];
    setBatches((prev) => ({ ...prev, [row.id]: { ...current, parts } }));
    // Counting starts here too: the row's own part is not received unasked.
    setCount({ counting: true, quantities: { ...countRef.current.quantities, [row.id]: countRef.current.quantities[row.id] ?? "0" } });
    setLastRowId(row.id);
    setDone(null);
    setRun(null);
    ok(`${articleLabel(article)}: batch ${fields.batchNumber} — ${placement.quantity} ${row.unitCode ?? ""} i egen batchdel`.replace("  ", " "));
  }

  function applyCount(article: ReceiptArticleMatch, onlyRowId?: string, note?: string) {
    const outcome = countScan(latest.current.scanRows, countRef.current, article.id, onlyRowId);
    if (!outcome.counted) return;
    setCount(outcome.state);
    setLastRowId(outcome.rowId);
    setDone(null);
    setRun(null);
    const row = latest.current.openRows.find((r) => r.id === outcome.rowId);
    const text = `${articleLabel(article)}: ${outcome.quantity} av ${outcome.remaining} ${row?.unitCode ?? ""}`.trim() + (note ? ` — ${note}` : "");
    if (outcome.over) warn(`${text} — mer än restantalet`);
    else ok(text);
  }

  // The order's rows arrive with the navigation the scan started.
  useEffect(() => {
    const waiting = pendingCount.current;
    if (!waiting || waiting.orderId !== selectedId) return;
    pendingCount.current = null;
    applyScan(waiting.article, waiting.gs1);
    // applyScan reads refs only; rerun when the order's rows arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, scanRows]);

  const onScan = useScanQueue(handleScan, warn);

  async function handleScan(code: string, matches: ScanMatch[], gs1: ScanGs1 | null) {
    const { order: current, scanRows: currentRows, rows: allRows } = latest.current;
    const intent = resolveOrderScan(
      matches,
      "purchaseOrder",
      current ? { openRows: currentRows, articleIds: allRows.map((r) => r.articleId) } : null
    );
    switch (intent.kind) {
      case "location": {
        const m = intent.match;
        if (!locations.some((l) => l.id === m.id)) {
          setScannedLocation({ id: m.id, name: m.name, warehouseName: m.warehouseName, blocked: m.blocked });
        }
        setLocationId(m.id);
        ok(`Lagerplats: ${placeLabels.place(m.warehouseName, m.name)}${m.active ? "" : " (inaktiv, aktiveras vid inleveransen)"}`);
        return;
      }
      case "count":
        applyScan(intent.match, gs1);
        return;
      case "order": {
        const m = intent.match;
        if (m.id === current?.id) {
          ok(`${m.orderNumber} är redan vald`);
          return;
        }
        if (!RECEIVABLE.includes(m.status as PurchaseOrderStatus)) {
          warn(`${m.orderNumber} kan inte tas emot — ${PURCHASE_ORDER_STATUS_PILL[m.status as PurchaseOrderStatus]?.label ?? m.status}`);
          return;
        }
        if (hasCounted(countRef.current, suggestRest) && !(await confirmDialog(`Byta till ${m.orderNumber}? Det du har räknat på ${current?.orderNumber} tas inte emot.`, { confirmLabel: "Byt order" }))) {
          return;
        }
        pendingCount.current = null;
        ok(`${m.orderNumber} — ${m.partyName}`);
        goToOrder(m.id);
        await waitForOrder(m.id);
        return;
      }
      case "articleManual":
        warn(`${articleLabel(intent.match)} är en tjänst — skriv antalet för hand`);
        return;
      case "articleDone":
        warn(`${articleLabel(intent.match)} är redan mottagen på ${current?.orderNumber}`);
        return;
      case "articleNotOnOrder":
        warn(`${articleLabel(intent.match)} finns inte på ${current?.orderNumber}`);
        return;
      case "articleWithoutOrder": {
        const article = intent.match;
        let found: PurchaseOrder[];
        try {
          found = await receivableOrdersForArticle(article.id);
        } catch (err) {
          warn(apiErrorMessage(err, "Kunde inte hämta ordrarna"));
          return;
        }
        if (found.length === 0) {
          warn(`Ingen inköpsorder väntar på ${articleLabel(article)}`);
          return;
        }
        if (found.length === 1) {
          pendingCount.current = { orderId: found[0]!.id, article, gs1 };
          goToOrder(found[0]!.id);
          await waitForOrder(found[0]!.id);
          return;
        }
        setArticleOrders({ article, orders: found, gs1 });
        ok(`${articleLabel(article)} väntas på ${found.length} ordrar — välj en`);
        return;
      }
      case "wrongKind":
        warn(
          `${code} är en ${intent.match.kind === "salesOrder" ? "kundorder" : "tillverkningsorder"} — skanna en inköpsorder, en artikel eller en lagerplats`
        );
        return;
      case "unknown": {
        // A serienummerrad is waiting for its numbers: a code that is nothing
        // else is one of them (a GS1 code without an article: its AI 21).
        const waiting = awaitingSerialRow.current;
        const serialNumber = gs1 ? gs1.serial : code;
        if (waiting && serialNumber && latest.current.openRows.some((r) => r.id === waiting)) {
          addScannedSerial(waiting, serialNumber);
          return;
        }
        warn(`Ingen träff för ${code}`);
        return;
      }
    }
  }

  // Picked from the list of orders waiting for a scanned article: that scan
  // counts on the chosen order.
  function pickArticleOrder(o: PurchaseOrder) {
    if (articleOrders) pendingCount.current = { orderId: o.id, article: articleOrders.article, gs1: articleOrders.gs1 };
    clearFeedback();
    goToOrder(o.id);
  }

  async function resetToRemaining() {
    if (hasCounted(count, suggestRest) && !(await confirmDialog("Det du har räknat ersätts med restantalen.", { confirmLabel: "Fyll i restantal" }))) {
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

  // What Ta emot nu shows for the row.
  const quantityOf = (row: PurchaseOrderRow) => enteredQuantity(scanRows.find((r) => r.id === row.id)!, count, suggestRest);

  function setQuantity(rowId: string, value: string) {
    setCount({ ...countRef.current, quantities: { ...countRef.current.quantities, [rowId]: value } });
  }

  // How many numbers the row's quantity asks for (null = not whole styck).
  const serialCount = (row: PurchaseOrderRow) => serialCountOf(receiptBase(row, Number(quantityOf(row))));

  function setRowSerials(row: PurchaseOrderRow, next: string[]) {
    setSerials((prev) => ({ ...prev, [row.id]: next }));
    // The quantity follows the numbers: one styck each.
    if (next.length > 0) setQuantity(row.id, String(toUnitQuantity(next.length, row.unitFactor)));
  }

  const setRowBatches = (rowId: string, value: RowBatches) => setBatches((prev) => ({ ...prev, [rowId]: value }));

  // The rows a Rapportera would send something for.
  const receivingCount = openRows.filter((row) => {
    if (Number(quantityOf(row)) > 0) return true;
    return row.articleBatchTracked === true && (batches[row.id]?.parts ?? []).some((p) => Number(p.quantity) > 0);
  }).length;

  async function report() {
    setRowErrors({});
    setDone(null);
    setRun(null);
    setPending(true);
    const errors: Record<string, string> = {};
    let booked = 0;
    // The rows this run booked — after a partial failure they are set to 0 so
    // a second Rapportera after fixing the failed row never receives them
    // again (webbgranskningen 2026-11-11: the 5 counted on row A stood in Ta
    // emot nu and were received a second time; the API has no such guard —
    // every /receive is a new receipt).
    const bookedRowIds: string[] = [];
    let reportedOperations = 0;
    // The receipts this run booked — Ångra takes them back.
    const receiptIds: string[] = [];
    // … and what the run received, for Etiketter and Pallkort (a service row
    // receives no goods).
    const printEntries: ReceiptPrintEntry[] = [];
    const lines: ReceiptRunLine[] = [];
    const orderId = selectedId;
    const orderNumber = order?.orderNumber ?? "";
    // Extra batch parts a run booked, removed from the form afterwards so a
    // second Rapportera never receives them again.
    const bookedParts: Record<string, number> = {};
    for (const row of openRows) {
      const scanRow = scanRows.find((r) => r.id === row.id)!;
      const quantity = Number(enteredQuantity(scanRow, count, suggestRest));
      const rowBatches = row.articleBatchTracked ? (batches[row.id] ?? NO_BATCHES) : NO_BATCHES;
      const serialRow = isStockSerial(row.articleTracking, serialModes, row.articleId);
      const rowSerials = serialRow ? (serials[row.id] ?? []) : [];
      if (serialRow && quantity > 0) {
        const styck = receiptBase(row, quantity);
        if (rowSerials.length !== styck) {
          errors[row.id] = `Ange ett serienummer per styck — ${rowSerials.length} av ${styck} angivna.`;
          continue;
        }
      }
      // One call per batch part (the main part first); a failed part stops
      // the row so the booked ones are always a prefix.
      const parts: { quantity: number; batchNumber: string; expiresOn: string; extraIndex: number | null }[] = [];
      if (quantity) parts.push({ quantity, batchNumber: rowBatches.batchNumber.trim(), expiresOn: rowBatches.expiresOn, extraIndex: null });
      rowBatches.parts.forEach((p, i) => {
        const q = Number(p.quantity);
        if (q > 0) parts.push({ quantity: q, batchNumber: p.batchNumber.trim(), expiresOn: p.expiresOn, extraIndex: i });
      });
      if (parts.length === 0) continue;
      let rowBooked = false;
      // What this run has sent for the row so far (base unit): a part that
      // is the rest as shown receives exactly the rest (enteredRestQuantity).
      let sentBase = 0;
      for (const part of parts) {
        const partBase = enteredRestQuantity(
          part.quantity,
          row.unitFactor,
          Number(row.quantityOrdered),
          Number(row.quantityReceived) + sentBase
        );
        try {
          const result = await runWithShortageConfirm((allowMaterialShortage) =>
            apiFetch<{
              operationReport?: { ok: boolean; message?: string };
              receiptId?: string;
              receiptIds?: string[];
              batchNumber?: string | null;
            }>(
              `/api/v1/purchase-orders/${selectedId}/rows/${row.id}/receive`,
              {
                method: "POST",
                body: JSON.stringify({
                  locationId: locationId || undefined,
                  quantity: partBase,
                  ...(backdated ? { receivedOn } : {}),
                  ...(serialRow ? { serialNumbers: rowSerials } : {}),
                  ...(row.articleBatchTracked && part.batchNumber ? { batchNumber: part.batchNumber } : {}),
                  // "" = no date (the API keeps the batch's own, or none).
                  ...(row.articleBatchTracked && part.expiresOn ? { expiresOn: part.expiresOn } : {}),
                  allowMaterialShortage,
                }),
              }
            )
          );
          // Declined "Rapportera ändå?": this row is left unreceived — say so on
          // the row, or it would look like it was simply forgotten.
          if (result === null) {
            errors[row.id] = "Inte inlevererad — avbröts på grund av materialbrist.";
            break;
          }
          if (!rowBooked) {
            booked += 1;
            rowBooked = true;
          }
          if (part.extraIndex === null) bookedRowIds.push(row.id);
          else bookedParts[row.id] = (bookedParts[row.id] ?? 0) + 1;
          sentBase += partBase;
          // A serial row books one receipt per styck (receiptIds), the others one.
          const partReceipts =
            result.receiptIds && result.receiptIds.length > 0 ? result.receiptIds : result.receiptId ? [result.receiptId] : [];
          receiptIds.push(...partReceipts);
          const line: ReceiptRunLine = {
            key: partReceipts[0] ?? `${row.id}-${lines.length}`,
            receiptIds: partReceipts,
            articleNumber: row.articleNumber,
            articleName: row.articleName,
            quantity: part.quantity,
            unit: row.unitCode,
            detail: serialRow
              ? `${partReceipts.length} serienummer`
              : result.batchNumber
                ? `Batch ${result.batchNumber}`
                : null,
          };
          lines.push(line);
          if (partReceipts.length > 0 && row.articleType !== "service") printEntries.push(line);
          // Lego row: the receipt auto-reports the linked TO operation. The
          // receipt itself stands even when the report fails (e.g. the TO is
          // already done) — surface that as a row warning, not a failure.
          if (result.operationReport) {
            if (result.operationReport.ok) reportedOperations += 1;
            else {
              errors[row.id] =
                `Inlevererad, men operationen kunde inte avrapporteras: ${result.operationReport.message ?? "okänt fel"}`;
            }
          }
        } catch (err) {
          errors[row.id] = apiErrorMessage(err, "Kunde inte ta emot raden");
          break;
        }
      }
    }
    // The numbers of the rows this run booked are used up.
    if (bookedRowIds.length > 0) {
      setSerials((prev) => {
        const next = { ...prev };
        for (const id of bookedRowIds) delete next[id];
        return next;
      });
    }
    // Drop the booked extra parts (the form keeps the failed ones).
    if (Object.keys(bookedParts).length > 0) {
      setBatches((prev) => {
        const next = { ...prev };
        for (const [rowId, n] of Object.entries(bookedParts)) {
          const cur = next[rowId];
          if (cur) next[rowId] = { ...cur, parts: cur.parts.filter((p) => Number(p.quantity) > 0).slice(n) };
        }
        return next;
      });
    }
    setRowErrors(errors);
    const complete = Object.keys(errors).length === 0;
    const booking: ReceiptRun | null =
      booked > 0 && orderId
        ? { orderId, orderNumber, booked, reportedOperations, receiptIds, entries: printEntries, lines, complete }
        : null;
    setRun(booking);
    if (booked > 0 && complete) {
      setDone(
        `${booked} rad${booked === 1 ? "" : "er"} inlevererade` +
          (reportedOperations > 0
            ? ` — ${reportedOperations} legooperation${reportedOperations === 1 ? "" : "er"} avrapporterade`
            : "")
      );
      setCount(NO_COUNT);
      setBatches({});
      setSerials({});
      setLastRowId(null);
      clearFeedback();
    } else if (bookedRowIds.length > 0) {
      setCount({
        ...countRef.current,
        quantities: { ...countRef.current.quantities, ...Object.fromEntries(bookedRowIds.map((id) => [id, suggestRest ? "0" : ""])) },
      });
    }
    setPending(false);
    // Every field empty or 0 (the rest is not suggested): say so instead of
    // answering with nothing.
    if (booked === 0 && complete) {
      notify({ message: "Ingen rad har något antal att ta emot. Fyll i Ta emot nu.", tone: "info" });
    }
    if (booking) onBooked?.(booking);
    router.refresh();
  }

  // Ångra takes back every receipt of a run, last first — each is its own
  // transaction, so a refusal part-way says how far it got (and the run
  // keeps what is still received). Resolves the text to show.
  async function undoRun(booking: ReceiptRun): Promise<string> {
    const ids = booking.receiptIds;
    const undoneIds = new Set<string>();
    try {
      for (const receiptId of [...ids].reverse()) {
        await apiFetch(`/api/v1/purchase-orders/${booking.orderId}/receipts/${receiptId}/undo`, { method: "POST" });
        undoneIds.add(receiptId);
      }
    } catch (err) {
      router.refresh();
      if (undoneIds.size === 0) throw err;
      const stands = <T extends { receiptIds: string[] }>(items: T[]) => items.filter((i) => !i.receiptIds.some((id) => undoneIds.has(id)));
      setRun((current) =>
        current && current.receiptIds === ids
          ? { ...current, receiptIds: ids.filter((id) => !undoneIds.has(id)), entries: stands(current.entries), lines: stands(current.lines) }
          : current
      );
      throw new Error(`${undoneIds.size} av ${ids.length} inleveranser ångrades: ${apiErrorMessage(err, "resten kunde inte ångras")}`);
    }
    setDone(null);
    setRun(null);
    router.refresh();
    return ids.length === 1 ? "Inleveransen är ångrad." : `${ids.length} inleveranser är ångrade.`;
  }

  return {
    openRows,
    scanRows,
    today,
    locationId,
    setLocationId,
    locationOptions,
    receivedOn,
    setReceivedOn,
    hasLegoRows,
    backdated,
    count,
    quantityOf,
    setQuantity,
    receivingCount,
    feedback,
    clearFeedback,
    rowErrors,
    batches,
    setRowBatches,
    newPartKey: () => nextPartKey.current++,
    serials,
    setRowSerials,
    isSerialRow,
    serialCount,
    pending,
    done,
    run,
    dismissRun: () => {
      setDone(null);
      setRun(null);
    },
    lastRowId,
    articleOrders,
    clearArticleOrders: () => setArticleOrders(null),
    onScan,
    selectOrder,
    pickArticleOrder,
    resetToRemaining,
    report,
    undoRun,
  };
}
