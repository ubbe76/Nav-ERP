import { describe, expect, it } from "vitest";
import { transferDefaultQuantity, transferDoneText, transferRowBody, transferTracking } from "../../web/lib/stockTransfer";
import type { BatchBalanceRow } from "../../web/lib/types";

// Lagerflytt (Lager → Lagerflytt and the mobile part's Flytta): the rules
// both screens share — which articles move by batch or serienummer, the
// default quantity, the POST row and the line after the move.

const PLAIN = "11111111-1111-4111-8111-111111111111";
const BATCHED = "22222222-2222-4222-8222-222222222222";
const SERIAL = "33333333-3333-4333-8333-333333333333";
const FROM = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const BATCH_A = "66666666-6666-4666-8666-666666666666";

function cell(over: Partial<BatchBalanceRow>): BatchBalanceRow {
  return {
    articleId: BATCHED,
    locationId: FROM,
    warehouseName: "Huvudlager",
    locationName: "A1",
    blocked: false,
    preference: null,
    batchId: BATCH_A,
    batchNumber: "L-1",
    batchKind: "batch",
    expiresOn: null,
    expired: false,
    quantity: "4",
    ...over,
  };
}

const batchRows: BatchBalanceRow[] = [
  cell({}),
  cell({ locationId: OTHER, quantity: "10" }),
  cell({ articleId: SERIAL, batchId: "77777777-7777-4777-8777-777777777777", batchNumber: "S-1", batchKind: "serial", quantity: "1" }),
];

describe("Lagerflytt — the shared rules", () => {
  it("tells batch-tracked articles from serial ones", () => {
    const t = transferTracking(batchRows);
    expect([...t.serialIds]).toEqual([SERIAL]);
    expect([...t.batchTrackedIds]).toEqual([BATCHED]);
    expect(t.batchTrackedIds.has(PLAIN)).toBe(false);
  });

  it("moves the whole balance unless a batch or serial numbers say less", () => {
    const tracking = transferTracking(batchRows);
    const context = { batchRows, tracking, fromLocationId: FROM };
    const none = { batchChoice: "", serialChoice: [] };
    expect(transferDefaultQuantity({ articleId: PLAIN, quantityOnHand: "12.5000", ...none }, context)).toBe("12.5");
    // A chosen batch: at most its balance on the source (4 here, not the 14 everywhere).
    expect(transferDefaultQuantity({ articleId: BATCHED, quantityOnHand: "9", batchChoice: BATCH_A, serialChoice: [] }, context)).toBe("4");
    expect(transferDefaultQuantity({ articleId: BATCHED, quantityOnHand: "3", batchChoice: BATCH_A, serialChoice: [] }, context)).toBe("3");
    // Automatiskt: the whole balance.
    expect(transferDefaultQuantity({ articleId: BATCHED, quantityOnHand: "9", ...none }, context)).toBe("9");
    // Picked serial numbers: one styck each.
    expect(transferDefaultQuantity({ articleId: SERIAL, quantityOnHand: "5", batchChoice: "", serialChoice: ["a", "b"] }, context)).toBe(
      "2",
    );
    expect(transferDefaultQuantity({ articleId: SERIAL, quantityOnHand: "5", ...none }, context)).toBe("5");
  });

  it("sends the batch only for a batch-tracked article and serial numbers only when picked", () => {
    const tracking = transferTracking(batchRows);
    expect(transferRowBody({ articleId: PLAIN, quantity: "2", batchChoice: BATCH_A, serialChoice: [] }, tracking)).toEqual({
      articleId: PLAIN,
      quantity: 2,
    });
    expect(transferRowBody({ articleId: BATCHED, quantity: "2", batchChoice: "", serialChoice: [] }, tracking)).toEqual({
      articleId: BATCHED,
      quantity: 2,
    });
    expect(transferRowBody({ articleId: BATCHED, quantity: "2", batchChoice: "unknown", serialChoice: [] }, tracking)).toEqual({
      articleId: BATCHED,
      quantity: 2,
      batchId: null,
    });
    expect(transferRowBody({ articleId: BATCHED, quantity: "1.5", batchChoice: BATCH_A, serialChoice: [] }, tracking)).toEqual({
      articleId: BATCHED,
      quantity: 1.5,
      batchId: BATCH_A,
    });
    expect(transferRowBody({ articleId: SERIAL, quantity: "1", batchChoice: "", serialChoice: ["s1"] }, tracking)).toEqual({
      articleId: SERIAL,
      quantity: 1,
      serialIds: ["s1"],
    });
    expect(transferRowBody({ articleId: SERIAL, quantity: "", batchChoice: "", serialChoice: [] }, tracking).quantity).toBe(0);
  });

  it("says what was moved and that an emptied place was deactivated", () => {
    const result = { transferId: "t", movedRows: 1, fromLocationName: "B2", toLocationName: "A1", deactivatedSourceLocation: false };
    expect(transferDoneText(result)).toBe("1 artikel flyttad till A1");
    expect(transferDoneText({ ...result, movedRows: 3 })).toBe("3 artiklar flyttade till A1");
    expect(transferDoneText({ ...result, deactivatedSourceLocation: true })).toBe(
      "1 artikel flyttad till A1. Lagerplatsen B2 är nu tom och har inaktiverats.",
    );
    // The mobile part's Flytta names what moved.
    const single = { quantityText: "2,5", unit: "kg", articleNumber: "1001" };
    expect(transferDoneText(result, single)).toBe("2,5 kg 1001 flyttat till A1");
    expect(transferDoneText({ ...result, deactivatedSourceLocation: true }, single)).toBe(
      "2,5 kg 1001 flyttat till A1. Lagerplatsen B2 är nu tom och har inaktiverats.",
    );
  });
});
