import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isoWeekday, isoWeekOf, mondayOfIsoWeek, weeksInIsoYear } from "../../web/lib/date";
import { isoWeekNumber } from "../../web/lib/deliveryTimeCheck";
import {
  addMonths,
  calendarHolidays,
  clampDate,
  DATE_HINT,
  dateValidityMessage,
  dayTitle,
  gridYears,
  isIsoDate,
  longDate,
  monthGrid,
  monthTitle,
  moveByKey,
  parseDateText,
  resolvedText,
} from "../../web/lib/dateInput";

// Datumväljaren (Nav som program 2, förslag 5; användarens val 2026-11-28):
// every date field is components/ui/DateInput, which reads what is typed
// with lib/dateInput.ts and shows ISO weeks, Monday first.
const WEB = fileURLToPath(new URL("../../web/", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === ".next") return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(tsx?|jsx?)$/.test(name) ? [path] : [];
  });
}
const webSources = () => ["app", "components", "lib"].flatMap((d) => walk(join(WEB, d))).map((path) => relative(WEB, path));

describe("ISO weeks (lib/date.ts)", () => {
  it("numbers weeks Monday first, with the year of the week's Thursday", () => {
    expect(isoWeekOf("2026-11-28")).toEqual({ year: 2026, week: 48 });
    expect(isoWeekOf("2026-12-21")).toEqual({ year: 2026, week: 52 });
    // 2026 has 53 weeks: 1 January 2027 (a Friday) is still in it.
    expect(isoWeekOf("2026-12-31")).toEqual({ year: 2026, week: 53 });
    expect(isoWeekOf("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeekOf("2027-01-04")).toEqual({ year: 2027, week: 1 });
    // 29 December 2025 (a Monday) is week 1 of 2026.
    expect(isoWeekOf("2025-12-29")).toEqual({ year: 2026, week: 1 });
    expect(isoWeekNumber("2026-11-23")).toBe(48);
  });

  it("finds a week's Monday and how many weeks a year has", () => {
    expect(mondayOfIsoWeek(2026, 1)).toBe("2025-12-29");
    expect(mondayOfIsoWeek(2026, 52)).toBe("2026-12-21");
    expect(mondayOfIsoWeek(2026, 53)).toBe("2026-12-28");
    expect(mondayOfIsoWeek(2027, 1)).toBe("2027-01-04");
    expect(weeksInIsoYear(2026)).toBe(53);
    expect(weeksInIsoYear(2027)).toBe(52);
    expect(weeksInIsoYear(2020)).toBe(53);
    expect(isoWeekday("2026-11-28")).toBe(6);
    expect(isoWeekday("2026-11-29")).toBe(7);
  });

  it("has one implementation on the web", () => {
    const offenders = webSources()
      .filter((rel) => rel !== "lib/date.ts")
      .filter((rel) => /getUTCDay\(\)\s*\|\|\s*7/.test(readFileSync(join(WEB, rel), "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("what a typed date means (parseDateText)", () => {
  const today = "2026-11-28";

  it("reads a day written out, with or without dashes", () => {
    expect(parseDateText("2026-12-21", today)).toBe("2026-12-21");
    expect(parseDateText(" 2026-12-1 ", today)).toBe("2026-12-01");
    expect(parseDateText("20261221", today)).toBe("2026-12-21");
    expect(parseDateText("261221", today)).toBe("2026-12-21");
    expect(parseDateText("21/12 2026", today)).toBe("2026-12-21");
    expect(parseDateText("21.12.2026", today)).toBe("2026-12-21");
    expect(parseDateText("21/12-27", today)).toBe("2027-12-21");
  });

  it("gives a two-digit year this century up to twenty years ahead, otherwise the last", () => {
    expect(parseDateText("460101", today)).toBe("2046-01-01");
    expect(parseDateText("980301", today)).toBe("1998-03-01");
  });

  it("reads a day without a year in the nearest year", () => {
    expect(parseDateText("1221", today)).toBe("2026-12-21");
    expect(parseDateText("21/12", today)).toBe("2026-12-21");
    expect(parseDateText("15/1", today)).toBe("2027-01-15");
    expect(parseDateText("15/1", "2026-06-01")).toBe("2026-01-15");
    expect(parseDateText("20/12", "2027-01-10")).toBe("2026-12-20");
  });

  it("reads a week as its Monday, in the nearest year unless one is given", () => {
    expect(parseDateText("v52", today)).toBe("2026-12-21");
    expect(parseDateText("V 52", today)).toBe("2026-12-21");
    expect(parseDateText("vecka 48", today)).toBe("2026-11-23");
    // In December week 2 is next January; in January week 50 last December.
    expect(parseDateText("v2", "2026-12-10")).toBe("2027-01-11");
    expect(parseDateText("v50", "2027-01-10")).toBe("2026-12-07");
    expect(parseDateText("v52 2027", today)).toBe("2027-12-27");
    expect(parseDateText("v1-27", today)).toBe("2027-01-04");
    // Week 53 only where the year has one.
    expect(parseDateText("v53", today)).toBe("2026-12-28");
    expect(parseDateText("v53 2027", today)).toBeNull();
    expect(parseDateText("v54", today)).toBeNull();
    expect(parseDateText("v0", today)).toBeNull();
  });

  it("prefers the occurrence inside the field's min and max", () => {
    // Week 40 is nearest last October, but the field takes today or later.
    expect(parseDateText("v40", today)).toBe("2026-09-28");
    expect(parseDateText("v40", today, { min: today })).toBe("2027-10-04");
    expect(parseDateText("1/10", today, { max: today })).toBe("2026-10-01");
  });

  it("counts calendar days from today", () => {
    expect(parseDateText("+5", today)).toBe("2026-12-03");
    expect(parseDateText("+ 34", today)).toBe("2027-01-01");
    expect(parseDateText("-3", today)).toBe("2026-11-25");
    expect(parseDateText("+0", today)).toBe(today);
    expect(parseDateText("idag", today)).toBe(today);
    expect(parseDateText("I dag", today)).toBe(today);
  });

  it("refuses what is no date", () => {
    for (const text of ["", "  ", "2026-02-30", "2026-13-01", "20261301", "1301", "32/1", "2026", "v", "abc", "+", "21/12/2026/1", "12345-01-01"]) {
      expect(parseDateText(text, today), text).toBeNull();
    }
    expect(isIsoDate("2026-12-21")).toBe(true);
    expect(isIsoDate("2026-12-1")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });
});

describe("the field's check and the calendar's line", () => {
  it("says what is wrong, and nothing for an empty field", () => {
    expect(dateValidityMessage("", null, {})).toBe("");
    expect(dateValidityMessage("v60", null, {})).toBe(`Okänt datum. ${DATE_HINT}`);
    expect(dateValidityMessage("2026-11-01", "2026-11-01", { min: "2026-11-28" })).toBe("Tidigast 2026-11-28.");
    expect(dateValidityMessage("2026-12-01", "2026-12-01", { max: "2026-11-28" })).toBe("Senast 2026-11-28.");
    expect(dateValidityMessage("2026-12-01", "2026-12-01", { min: "", max: null })).toBe("");
  });

  it("shows what a typed text becomes", () => {
    expect(resolvedText("v52", "2026-12-21", {})).toBe("→ måndag 2026-12-21 · vecka 52");
    expect(resolvedText("2026-12-25", "2026-12-25", {})).toBe("fredag · vecka 52");
    expect(resolvedText("", null, {})).toBe(DATE_HINT);
    expect(resolvedText("x", null, {})).toBe(`Okänt datum. ${DATE_HINT}`);
    expect(resolvedText("-3", "2026-11-25", { min: "2026-11-28" })).toBe("→ onsdag 2026-11-25 · vecka 48 · Tidigast 2026-11-28.");
    expect(clampDate("2026-11-01", { min: "2026-11-28" })).toBe("2026-11-28");
  });
});

describe("the month grid", () => {
  it("is six Monday-first weeks with their week numbers", () => {
    const december = monthGrid(2026, 12);
    expect(december).toHaveLength(6);
    expect(december.map((w) => w.week)).toEqual([49, 50, 51, 52, 53, 1]);
    expect(december[0]!.days[0]).toEqual({ date: "2026-11-30", day: 30, inMonth: false, weekday: 1 });
    expect(december[0]!.days[1]).toEqual({ date: "2026-12-01", day: 1, inMonth: true, weekday: 2 });
    expect(december[5]!.days[6]!.date).toBe("2027-01-10");
    // A month starting on a Monday starts the grid with it.
    expect(monthGrid(2027, 2)[0]!.days[0]!.date).toBe("2027-02-01");
    expect(gridYears(2026, 12)).toEqual([2026, 2027]);
    expect(gridYears(2026, 6)).toEqual([2026]);
    expect(monthTitle(2026, 12)).toBe("december 2026");
  });

  it("moves with the keys", () => {
    expect(moveByKey("2026-12-31", "ArrowRight")).toBe("2027-01-01");
    expect(moveByKey("2026-12-01", "ArrowUp")).toBe("2026-11-24");
    expect(moveByKey("2026-12-24", "Home")).toBe("2026-12-21");
    expect(moveByKey("2026-12-24", "End")).toBe("2026-12-27");
    expect(moveByKey("2026-01-31", "PageDown")).toBe("2026-02-28");
    expect(moveByKey("2026-03-31", "PageUp")).toBe("2026-02-28");
    expect(moveByKey("2026-12-21", "PageDown", true)).toBe("2027-12-21");
    expect(moveByKey("2026-12-21", "a")).toBeNull();
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-11-15", -11)).toBe("2025-12-15");
  });

  it("marks the holiday register's days, whole or reduced", () => {
    const holidays = calendarHolidays([
      { date: "2026-12-24", name: "Julafton", dayScheduleId: null },
      { date: "2026-12-23", name: "Dan före julafton", dayScheduleId: "0b6f4a3e-0000-4000-8000-000000000001" },
    ]);
    expect(holidays.get("2026-12-24")).toEqual({ name: "Julafton", fullDay: true });
    expect(holidays.get("2026-12-23")?.fullDay).toBe(false);
    expect(dayTitle("2026-12-24", holidays.get("2026-12-24"))).toBe("torsdag 24 december 2026 · Julafton");
    expect(dayTitle("2026-12-23", holidays.get("2026-12-23"))).toBe("onsdag 23 december 2026 · Dan före julafton (halvdag)");
    expect(longDate("2026-12-21")).toBe("måndag 21 december 2026");
  });
});

describe("every date field is DateInput", () => {
  it("has no type=\"date\" outside components/ui/DateInput.tsx", () => {
    const offenders = webSources()
      .filter((rel) => rel !== "components/ui/DateInput.tsx")
      .filter((rel) => /type=["{'`]*date["'`}]/.test(readFileSync(join(WEB, rel), "utf8")));
    expect(offenders).toEqual([]);
  });
});
