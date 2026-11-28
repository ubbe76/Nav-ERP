// Datumväljaren (Nav som program 2, förslag 5; användarens val 2026-11-28):
// the pure rules behind components/ui/DateInput — what a typed text means,
// the month grid with its week numbers, the holidays it marks and the
// field's validity message. Dates are "YYYY-MM-DD" and all arithmetic is UTC
// calendar arithmetic (lib/date.ts), so the browser's zone never shifts a
// day; "today" is always passed in (the component gives stockholmToday()).
import { addDaysIso, isoWeekday, isoWeekOf, mondayOfIsoWeek, weeksInIsoYear } from "./date";

export const DATE_HINT = "Skriv ett datum (2026-12-21), en vecka (v52) eller dagar från i dag (+5).";

const pad = (value: number, width = 2): string => String(value).padStart(width, "0");

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// A real calendar day as YYYY-MM-DD, or null (2026-02-30, month 13, a year
// outside 1000–9999).
export function calendarDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null;
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

// What a date field holds: a real YYYY-MM-DD (or "", which is not one).
export function isIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return !!m && calendarDate(Number(m[1]), Number(m[2]), Number(m[3])) === value;
}

export interface DateBounds {
  min?: string | null;
  max?: string | null;
}

const within = (date: string, bounds: DateBounds): boolean => (!bounds.min || date >= bounds.min) && (!bounds.max || date <= bounds.max);

const dayDistance = (a: string, b: string): number => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

// Of the candidates (the same day or week last, this and next year), the one
// nearest today — among those inside the field's min/max when any is. A tie
// goes to the later one. In December "v2" is next January, in January "v50"
// last December.
function nearest(candidates: (string | null)[], today: string, bounds: DateBounds): string | null {
  const real = candidates.filter((c): c is string => c !== null);
  const inside = real.filter((c) => within(c, bounds));
  let best: string | null = null;
  for (const candidate of inside.length > 0 ? inside : real) {
    if (best === null) {
      best = candidate;
      continue;
    }
    const distance = dayDistance(candidate, today);
    const bestDistance = dayDistance(best, today);
    if (distance < bestDistance || (distance === bestDistance && candidate > best)) best = candidate;
  }
  return best;
}

// A two-digit year: this century up to twenty years ahead, otherwise the
// last one (in 2026: 00–46 → 20xx, 47–99 → 19xx — an employment date in 1998).
function fullYear(twoDigits: number, today: string): number {
  const thisYear = Number(today.slice(0, 4));
  const year = Math.floor(thisYear / 100) * 100 + twoDigits;
  return year > thisYear + 20 ? year - 100 : year;
}

const yearOf = (text: string, today: string): number => (text.length === 2 ? fullYear(Number(text), today) : Number(text));

const weekMonday = (year: number, week: number): string | null =>
  year >= 1000 && year <= 9999 && week >= 1 && week <= weeksInIsoYear(year) ? mondayOfIsoWeek(year, week) : null;

// What a typed text means, as YYYY-MM-DD, or null when it is no date:
//   2026-12-21, 2026-12-1, 20261221, 261221   that day
//   1221, 21/12, 21.12                         that day, in the nearest year
//   21/12 2026, 21/12-26, 21.12.2026           that day of that year
//   v52, v 52, vecka 52                        Monday of week 52, nearest year
//   v52 2027, v52-27                           Monday of week 52 of 2027
//   +5, -3                                     calendar days from today
//   idag, i dag                                today
// The manual (Komma igång → Datumfält) lists the same forms.
export function parseDateText(text: string, today: string, bounds: DateBounds = {}): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  if (t === "idag" || t === "i dag") return today;
  const thisYear = Number(today.slice(0, 4));
  const years = [thisYear - 1, thisYear, thisYear + 1];
  let m: RegExpExecArray | null;
  if ((m = /^([+-]) ?(\d{1,4})$/.exec(t))) {
    const date = addDaysIso(today, (m[1] === "-" ? -1 : 1) * Number(m[2]));
    return isIsoDate(date) ? date : null;
  }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) return calendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
  if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(t))) return calendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
  if ((m = /^(\d{2})(\d{2})(\d{2})$/.exec(t))) return calendarDate(fullYear(Number(m[1]), today), Number(m[2]), Number(m[3]));
  if ((m = /^(\d{2})(\d{2})$/.exec(t))) {
    const [month, day] = [Number(m[1]), Number(m[2])];
    return nearest(years.map((y) => calendarDate(y, month, day)), today, bounds);
  }
  if ((m = /^(\d{1,2})[/.](\d{1,2})$/.exec(t))) {
    const [day, month] = [Number(m[1]), Number(m[2])];
    return nearest(years.map((y) => calendarDate(y, month, day)), today, bounds);
  }
  if ((m = /^(\d{1,2})[/.](\d{1,2})[/. -](\d{4}|\d{2})$/.exec(t))) return calendarDate(yearOf(m[3]!, today), Number(m[2]), Number(m[1]));
  if ((m = /^(?:v|vecka) ?(\d{1,2})$/.exec(t))) {
    const week = Number(m[1]);
    return nearest(years.map((y) => weekMonday(y, week)), today, bounds);
  }
  if ((m = /^(?:v|vecka) ?(\d{1,2})[ /-](\d{4}|\d{2})$/.exec(t))) return weekMonday(yearOf(m[2]!, today), Number(m[1]));
  return null;
}

// The browser's message for the field (setCustomValidity): "" = valid. An
// empty field is the `required` attribute's business.
export function dateValidityMessage(text: string, value: string | null, bounds: DateBounds): string {
  if (!text.trim()) return "";
  if (!value) return `Okänt datum. ${DATE_HINT}`;
  if (bounds.min && value < bounds.min) return `Tidigast ${bounds.min}.`;
  if (bounds.max && value > bounds.max) return `Senast ${bounds.max}.`;
  return "";
}

// The day the calendar starts on: the field's date, otherwise today — moved
// inside min/max.
export function clampDate(date: string, bounds: DateBounds): string {
  if (bounds.min && date < bounds.min) return bounds.min;
  if (bounds.max && date > bounds.max) return bounds.max;
  return date;
}

export function isSelectable(date: string, bounds: DateBounds): boolean {
  return within(date, bounds);
}

// --- The month grid ---------------------------------------------------------

export interface CalendarDay {
  date: string;
  day: number;
  inMonth: boolean;
  // 1 = Monday … 7 = Sunday.
  weekday: number;
}

export interface CalendarWeek {
  week: number;
  days: CalendarDay[];
}

// The month as six Monday-first weeks (always six, so the calendar keeps its
// height from month to month), each with its ISO week number.
export function monthGrid(year: number, month: number): CalendarWeek[] {
  const first = calendarDate(year, month, 1);
  if (!first) return [];
  const start = addDaysIso(first, -(isoWeekday(first) - 1));
  return Array.from({ length: 6 }, (_, w) => {
    const monday = addDaysIso(start, w * 7);
    return {
      week: isoWeekOf(monday).week,
      days: Array.from({ length: 7 }, (_, i) => {
        const date = addDaysIso(monday, i);
        return { date, day: Number(date.slice(8, 10)), inMonth: Number(date.slice(5, 7)) === month, weekday: i + 1 };
      }),
    };
  });
}

// The calendar years a month's grid shows (December's last week can be in
// January), for the holiday register.
export function gridYears(year: number, month: number): number[] {
  const grid = monthGrid(year, month);
  const first = grid[0]?.days[0]?.date;
  const last = grid[grid.length - 1]?.days[6]?.date;
  if (!first || !last) return [];
  const from = Number(first.slice(0, 4));
  const to = Number(last.slice(0, 4));
  return from === to ? [from] : [from, to];
}

export function addMonths(isoDate: string, months: number): string {
  const [y = 0, m = 1, d = 1] = isoDate.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return calendarDate(year, month, Math.min(d, daysInMonth(year, month))) ?? isoDate;
}

// Where a key moves the calendar's day; null = not a calendar key. ←/→ a
// day, ↑/↓ a week, PgUp/PgDn a month (with Shift a year), Home/End the
// week's Monday/Sunday.
export function moveByKey(isoDate: string, key: string, shift = false): string | null {
  let next: string;
  switch (key) {
    case "ArrowLeft":
      next = addDaysIso(isoDate, -1);
      break;
    case "ArrowRight":
      next = addDaysIso(isoDate, 1);
      break;
    case "ArrowUp":
      next = addDaysIso(isoDate, -7);
      break;
    case "ArrowDown":
      next = addDaysIso(isoDate, 7);
      break;
    case "PageUp":
      next = addMonths(isoDate, shift ? -12 : -1);
      break;
    case "PageDown":
      next = addMonths(isoDate, shift ? 12 : 1);
      break;
    case "Home":
      next = addDaysIso(isoDate, -(isoWeekday(isoDate) - 1));
      break;
    case "End":
      next = addDaysIso(isoDate, 7 - isoWeekday(isoDate));
      break;
    default:
      return null;
  }
  return isIsoDate(next) ? next : isoDate;
}

// --- Texts --------------------------------------------------------------------

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
const WEEKDAYS = ["måndag", "tisdag", "onsdag", "torsdag", "fredag", "lördag", "söndag"];

// The column heads, Monday first.
export const WEEKDAY_LETTERS = ["M", "T", "O", "T", "F", "L", "S"];
export const weekdayName = (weekday: number): string => WEEKDAYS[weekday - 1] ?? "";

// "december 2026"
export function monthTitle(year: number, month: number): string {
  return `${MONTHS[month - 1] ?? ""} ${year}`;
}

// "måndag 21 december 2026"
export function longDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${weekdayName(isoWeekday(isoDate))} ${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

// The calendar's line under the days for what the field holds: what a typed
// text becomes ("→ måndag 2026-12-21 · vecka 52"), the date's weekday and
// week once it is written out ("måndag · vecka 52"), or the problem.
export function resolvedText(text: string, value: string | null, bounds: DateBounds): string {
  if (!text.trim()) return DATE_HINT;
  if (!value) return `Okänt datum. ${DATE_HINT}`;
  const week = isoWeekOf(value).week;
  const weekday = weekdayName(isoWeekday(value));
  const line = text.trim() === value ? `${weekday} · vecka ${week}` : `→ ${weekday} ${value} · vecka ${week}`;
  const problem = dateValidityMessage(text, value, bounds);
  return problem ? `${line} · ${problem}` : line;
}

// --- Holidays (helgdagsregistret) ---------------------------------------------

export interface CalendarHoliday {
  name: string;
  // true = a whole day off (röd dag, no day schedule); false = a reduced day
  // (halvdag) — the same distinction the delivery days make (delivery-days.ts).
  fullDay: boolean;
}

export function calendarHolidays(rows: readonly { date: string; name: string; dayScheduleId: string | null }[]): Map<string, CalendarHoliday> {
  return new Map(rows.map((r) => [r.date.slice(0, 10), { name: r.name, fullDay: r.dayScheduleId === null }]));
}

// A day's tooltip: "fredag 25 december 2026 · Juldagen", "… · Julafton (halvdag)".
export function dayTitle(date: string, holiday: CalendarHoliday | undefined): string {
  const name = holiday ? ` · ${holiday.name}${holiday.fullDay ? "" : " (halvdag)"}` : "";
  return `${longDate(date)}${name}`;
}
