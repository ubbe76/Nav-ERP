// "Today" in Sweden — never the server/container's local timezone. The
// Docker containers run UTC, so `new Date().toISOString().slice(0, 10)`
// silently returns tomorrow's date for a few hours every evening. Format
// used (sv-SE) yields YYYY-MM-DD directly.
export function stockholmToday(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
}

const STOCKHOLM_DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" });
const STOCKHOLM_DATE_TIME = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" });

// A timestamp shown in Swedish time — never the server's (UTC in Docker,
// which also makes server and browser render different text) nor the browser's.
export const formatStockholmDate = (iso: string | null): string => (iso ? STOCKHOLM_DATE.format(new Date(iso)) : "–");
export const formatStockholmDateTime = (iso: string | null): string => (iso ? STOCKHOLM_DATE_TIME.format(new Date(iso)) : "–");

// The current calendar year in Sweden.
export const stockholmYear = (): number => Number(stockholmToday().slice(0, 4));

// The month before the current Swedish one (month 1-12) — the period a
// supervisor normally attests.
export function previousStockholmMonth(): { year: number; month: number } {
  const year = stockholmYear();
  const month = Number(stockholmToday().slice(5, 7));
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

// ISO instant -> "YYYY-MM-DDTHH:MM" for <input type="datetime-local">, in the
// browser's local time (the input has no timezone of its own). Deliberately
// local: every reader turns the value back with `new Date(value)`, which is
// also local, so the pair round-trips in any zone; only used in editors and
// dialogs opened by a click, never in the server render.
export function toDateTimeLocalValue(iso: string): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// YYYY-MM-DD plus whole calendar days (pure calendar arithmetic in UTC, so
// the browser's timezone and DST never shift the result).
export function addDaysIso(day: string, days: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// --- ISO 8601 weeks (Monday first; the week with the year's first Thursday
// is week 1). The one implementation on the web: the date picker, the
// Leveranstidskontroll and the behovsberäkning's "vecka 48" all read it.

const utcOf = (isoDate: string): Date => {
  const [y = 0, m = 1, d = 1] = isoDate.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

// 1 = Monday … 7 = Sunday.
export function isoWeekday(isoDate: string): number {
  return utcOf(isoDate).getUTCDay() || 7;
}

// The ISO week and its year (2026-12-31 is week 53 of 2026, 2027-01-01 too).
export function isoWeekOf(isoDate: string): { year: number; week: number } {
  const date = utcOf(isoDate);
  // Thursday of the same week decides the ISO year.
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  const week = Math.ceil(((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return { year, week };
}

// Monday of week 1 is the Monday on or before 4 January.
export function mondayOfIsoWeek(year: number, week: number): string {
  const jan4 = `${String(year).padStart(4, "0")}-01-04`;
  return addDaysIso(jan4, (week - 1) * 7 - (isoWeekday(jan4) - 1));
}

// 52 or 53: a year has week 53 when 28 December (always in the last week) is in it.
export function weeksInIsoYear(year: number): number {
  return isoWeekOf(`${String(year).padStart(4, "0")}-12-28`).week;
}
