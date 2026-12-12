import { describe, expect, it } from "vitest";
import { batchParentKeys, promiseDueDates, type DueDateBatch } from "../src/modules/planning/service/promise-due-dates.js";

// Ordrarna mot kundens datum (leveranstid mot datum, etapp 2): the
// färdigdatum of the reservation's TOs when a row is planned against its
// date. December 2026: the 7th is a Monday.
const day = (date: string, minutes = 240) => ({ date, minutes });
const batch = (key: string, rowKey: string, level: number, articleId: string, readyDate: string, days: string[]): DueDateBatch => ({
  key,
  rowKey,
  level,
  articleId,
  readyDate,
  operations: [{ workCenterId: "wc", days: days.map((d) => day(d)) }],
});
const LEAD: Record<string, number> = { top: 2, part: 1, sub: 1, other: 1 };
const base = { leadDaysOf: (b: DueDateBatch) => LEAD[b.articleId]!, lockPlans: false, today: "2026-12-07", offDays: new Set<string>() };

// Row r1: sub (level 3) → part (level 2) → top (level 1); row r2: other.
const tree = [
  batch("r1:3:sub:0", "r1", 3, "sub", "2026-12-07", ["2026-12-07"]),
  batch("r1:2:part:1", "r1", 2, "part", "2026-12-08", ["2026-12-08"]),
  batch("r1:1:top:2", "r1", 1, "top", "2026-12-10", ["2026-12-09", "2026-12-10"]),
  batch("r2:1:other:3", "r2", 1, "other", "2026-12-08", ["2026-12-08"]),
];

describe("batchParentKeys", () => {
  it("the first later batch of the same row one level up", () => {
    const batches = [
      batch("a:3:x:0", "a", 3, "x", "2026-12-07", []),
      batch("a:2:y:1", "a", 2, "y", "2026-12-08", []),
      batch("a:2:z:2", "a", 2, "z", "2026-12-08", []),
      batch("b:1:q:3", "b", 1, "q", "2026-12-09", []),
      batch("a:1:p:4", "a", 1, "p", "2026-12-09", []),
    ];
    expect(Object.fromEntries(batchParentKeys(batches))).toEqual({
      "a:3:x:0": "a:2:y:1",
      "a:2:y:1": "a:1:p:4",
      "a:2:z:2": "a:1:p:4",
      "b:1:q:3": null,
      "a:1:p:4": null,
    });
  });
});

describe("promiseDueDates", () => {
  it("a row without a ship date keeps readyDate everywhere (as before etapp 2)", () => {
    const due = promiseDueDates(tree, { ...base, shipDates: new Map() });
    expect(Object.fromEntries(due)).toEqual({
      "r1:3:sub:0": "2026-12-07",
      "r1:2:part:1": "2026-12-08",
      "r1:1:top:2": "2026-12-10",
      "r2:1:other:3": "2026-12-08",
    });
  });

  it("level 1 finishes on the row's ship date; the parts on the day before their parent starts", () => {
    const due = promiseDueDates(tree, { ...base, shipDates: new Map([["r1", "2026-12-21"]]) });
    // top: the ship date. Its start = 21 dec − 2 working days = 17 dec (the
    // planned 9 dec is earlier and not binding) ⇒ part the working day
    // before, 16 dec. part starts 16 − 1 = 15 dec ⇒ sub 14 dec. r2 untouched.
    expect(Object.fromEntries(due)).toEqual({
      "r1:3:sub:0": "2026-12-14",
      "r1:2:part:1": "2026-12-16",
      "r1:1:top:2": "2026-12-21",
      "r2:1:other:3": "2026-12-08",
    });
  });

  it("locked days are binding: the parts are needed on the parent's first planned day", () => {
    const due = promiseDueDates(tree, { ...base, lockPlans: true, shipDates: new Map([["r1", "2026-12-21"]]) });
    // top starts on its planned 9 dec ⇒ part 8 dec (= its readyDate); part
    // starts 8 dec ⇒ the working day before is 7 dec, but Flytta's floor
    // (today + 1 working day of lead time) is 8 dec — what the TO card
    // would suggest too, so it shows no move.
    expect(due.get("r1:1:top:2")).toBe("2026-12-21");
    expect(due.get("r1:2:part:1")).toBe("2026-12-08");
    expect(due.get("r1:3:sub:0")).toBe("2026-12-08");
  });

  it("never before the batch's readyDate", () => {
    // The ship date before the top's own ready day (a row that does not
    // quite hold): the ready day.
    expect(promiseDueDates(tree, { ...base, shipDates: new Map([["r1", "2026-12-09"]]) }).get("r1:1:top:2")).toBe("2026-12-10");
    // A part ready after the working day before its parent's start.
    const late = [batch("r:2:part:0", "r", 2, "part", "2026-12-17", ["2026-12-17"]), batch("r:1:top:1", "r", 1, "top", "2026-12-18", ["2026-12-18"])];
    // top 21 dec, start 17 dec ⇒ 16 dec suggested, the part is ready 17 dec.
    expect(promiseDueDates(late, { ...base, shipDates: new Map([["r", "2026-12-21"]]) }).get("r:2:part:0")).toBe("2026-12-17");
  });

  it("counts working days past the holidays", () => {
    const due = promiseDueDates(tree, { ...base, offDays: new Set(["2026-12-24", "2026-12-25"]), shipDates: new Map([["r1", "2026-12-28"]]) });
    // 28 dec − 2 working days over Christmas = 22 dec ⇒ part 21 dec.
    expect(due.get("r1:2:part:1")).toBe("2026-12-21");
  });

  it("the part's own lead time is the floor (Flytta halvfabrikaten's suggestDueDate)", () => {
    const due = promiseDueDates(tree, {
      ...base,
      today: "2026-12-07",
      leadDaysOf: (b) => (b.articleId === "part" ? 10 : LEAD[b.articleId]!),
      shipDates: new Map([["r1", "2026-12-21"]]),
    });
    // The parent starts 17 dec but the part cannot be ready before
    // today + 10 working days = 21 dec.
    expect(due.get("r1:2:part:1")).toBe("2026-12-21");
  });
});
