// Ordrarna mot kundens datum (leveranstid mot datum, etapp 2, 2026-12-12 —
// the user's decision B1 b): the färdigdatum of the TOs the reservation and
// Skapa det som saknas make (createBatchOrdersInTx) when a row is planned
// against the date it keeps. The planned days stay the check's — the plan
// and the purchases dated from it agree — only the färdigdatum moves, so
// Planera prioritises the orders that really are urgent, Sen measures
// against the promise and the follow-ups stop asking for a replan just
// because the färdigdatum was the earliest possible day:
// - level 1 (the row's own article): the row's ship date for the date
//   (shipDateFor — what Leveransläget measures the row against, S16);
// - a semi-finished part: Flytta halvfabrikaten's rule — suggestDueDate
//   from the day its parent starts as the article overview dates it
//   (moStartDate: the parent's new färdigdatum minus its lead time, or its
//   planned days when they are locked or later), with the part's own lead
//   time as the floor;
// never before the batch's readyDate (the day the check finishes it — with
// S29 a parent may start the day its part is ready, so "the working day
// before" alone would make the part Sen at once). A row without a ship date
// here (it is not planned against its date) keeps the earlier rule:
// readyDate for every batch of it. Pure — no DB imports.
import { suggestDueDate } from "./due-date-suggestion.js";
import { moStartDate } from "./manufacturing-lead-time.js";

export interface DueDateBatch {
  key: string;
  rowKey: string;
  level: number;
  articleId: string;
  readyDate: string;
  operations: { workCenterId: string; days: { date: string; minutes: number }[] }[];
}

// Each batch's parent batch (null on level 1). The check pushes a part's
// batches while resolving its material and the part itself after them, so
// the batches come children before parents and the parent of a level-L
// batch is the first LATER batch of the same row on level L − 1.
export function batchParentKeys(batches: readonly Pick<DueDateBatch, "key" | "rowKey" | "level">[]): Map<string, string | null> {
  const parents = new Map<string, string | null>();
  batches.forEach((b, i) => {
    const parent = b.level > 1 ? batches.slice(i + 1).find((p) => p.rowKey === b.rowKey && p.level === b.level - 1) : undefined;
    parents.set(b.key, parent?.key ?? null);
  });
  return parents;
}

export function promiseDueDates(
  batches: readonly DueDateBatch[],
  opts: {
    // rowKey → the ship date the row is planned against (shipDateFor of
    // the date it keeps). A row left out keeps readyDate everywhere.
    shipDates: ReadonlyMap<string, string>;
    // The lead time of the TO a batch becomes, as the article overview
    // measures it (manufacturingLeadDays over its operations).
    leadDaysOf: (batch: DueDateBatch) => number;
    // The TOs' planned days are locked: a locked plan is binding, so the
    // parent's material is needed on its first planned day.
    lockPlans: boolean;
    today: string;
    offDays: ReadonlySet<string>;
  }
): Map<string, string> {
  const parents = batchParentKeys(batches);
  const byKey = new Map(batches.map((b) => [b.key, b]));
  const due = new Map<string, string>();
  // Parents before children: the reverse of the creation order.
  for (let i = batches.length - 1; i >= 0; i--) {
    const batch = batches[i]!;
    const ship = opts.shipDates.get(batch.rowKey);
    const parentKey = parents.get(batch.key) ?? null;
    if (ship === undefined) {
      due.set(batch.key, batch.readyDate);
      continue;
    }
    if (parentKey === null) {
      due.set(batch.key, maxDate(batch.readyDate, ship));
      continue;
    }
    const parent = byKey.get(parentKey)!;
    const parentStart = moStartDate({
      plannedStartDates: parent.operations.flatMap((o) => o.days.map((d) => d.date)),
      planFixed: opts.lockPlans,
      dueDate: due.get(parentKey)!,
      leadDays: opts.leadDaysOf(parent),
      offDays: opts.offDays,
    })!;
    const suggested = suggestDueDate(
      { date: parentStart, source: "shortage", documentType: null, documentId: null, documentNumber: null },
      { today: opts.today, offDays: opts.offDays, leadDays: opts.leadDaysOf(batch) }
    ).dueDate;
    due.set(batch.key, maxDate(batch.readyDate, suggested));
  }
  return due;
}

const maxDate = (a: string, b: string) => (a >= b ? a : b);
