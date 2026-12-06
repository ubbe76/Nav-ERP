import { BATCH_AUTO, batchIdField, batchOptions } from "./batch";
import { serialArticleIds } from "./serialInput";
import type { BatchBalanceRow, StockTransferResult } from "./types";

// Lagerflytt (Lager → Lagerflytt and the mobile part's Flytta): the pure rules
// both screens share — which articles move by batch or by serienummer, how
// much a row moves unless something else is typed, the row the API is sent
// (POST /stock/transfers) and the line that says what was moved. No React or
// DB imports, so the API test suite loads it directly
// (test/web-stock-transfer.test.ts).

export interface TransferTracking {
  // Articles with a serial number in stock: their choice is a serienummerval.
  serialIds: Set<string>;
  // Batch-tracked articles (not serial): their choice is a batch.
  batchTrackedIds: Set<string>;
}

// From GET /stock/batch-balances for the articles on the screen.
export function transferTracking(batchRows: BatchBalanceRow[]): TransferTracking {
  const serialIds = serialArticleIds(batchRows);
  const batchTrackedIds = new Set(batchRows.filter((r) => !serialIds.has(r.articleId)).map((r) => r.articleId));
  return { serialIds, batchTrackedIds };
}

export interface TransferRowChoice {
  articleId: string;
  // The batch choice (lib/batch.ts: "" Automatiskt, "unknown" Okänd, an id).
  batchChoice: string;
  // The serial numbers picked (stock_batches ids); none = the oldest.
  serialChoice: string[];
}

// What a row moves until a quantity is typed: the whole balance on the source
// — or, with serial numbers picked, one styck each; with a batch chosen, at
// most that batch's balance on the source.
export function transferDefaultQuantity(
  row: TransferRowChoice & { quantityOnHand: string | number },
  context: { batchRows: BatchBalanceRow[]; tracking: TransferTracking; fromLocationId: string | null },
): string {
  const { batchRows, tracking, fromLocationId } = context;
  if (tracking.serialIds.has(row.articleId) && row.serialChoice.length > 0) return String(row.serialChoice.length);
  if (row.batchChoice !== BATCH_AUTO && tracking.batchTrackedIds.has(row.articleId)) {
    const o = batchOptions(batchRows, row.articleId, fromLocationId).find((x) => x.value === row.batchChoice);
    if (o) return String(Math.min(Number(row.quantityOnHand), o.quantity));
  }
  return String(Number(row.quantityOnHand));
}

export interface TransferRowBody {
  articleId: string;
  quantity: number;
  batchId?: string | null;
  serialIds?: string[];
}

// One row of the POST: the batch only for a batch-tracked article, the
// serial numbers only when some are picked (none = the source's oldest).
// The caller leaves out rows with nothing to move (quantity ≤ 0).
export function transferRowBody(row: TransferRowChoice & { quantity: string }, tracking: TransferTracking): TransferRowBody {
  return {
    articleId: row.articleId,
    quantity: Number(row.quantity),
    ...(tracking.batchTrackedIds.has(row.articleId) ? batchIdField(row.batchChoice) : {}),
    ...(tracking.serialIds.has(row.articleId) && row.serialChoice.length > 0 ? { serialIds: row.serialChoice } : {}),
  };
}

// The line after a move — and that an emptied temporary place was
// deactivated (stock.md: deactivateEmptyLocation). `single` (the mobile
// part's Flytta, one article at a time) names what moved: "5 st 1001 flyttat
// till A1".
export function transferDoneText(
  result: StockTransferResult,
  single?: { quantityText: string; unit: string; articleNumber: string },
): string {
  const moved = single
    ? `${single.quantityText} ${single.unit} ${single.articleNumber} flyttat till ${result.toLocationName}`
    : result.movedRows === 1
      ? `1 artikel flyttad till ${result.toLocationName}`
      : `${result.movedRows} artiklar flyttade till ${result.toLocationName}`;
  return result.deactivatedSourceLocation ? `${moved}. Lagerplatsen ${result.fromLocationName} är nu tom och har inaktiverats.` : moved;
}
