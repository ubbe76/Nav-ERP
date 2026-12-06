import { openedOnEarlierDay } from "./terminalOperations";
import type { AttendanceSession, StampSession } from "./types";

// Stämpla in the mobile part (the user, 2026-12-06: "Jag vill ha
// stämpelterminal även på mobil. Är man inte instämplad som närvarande får
// man en varning som säger det i stället, och man får inte stämpla
// arbeten."). Work only — närvaro is never stamped on a phone (decision 1 of
// lib/mobile.ts): no Kom, Gå hem or ATF, and a stamp-in is sent with
// requireAttendance so the server refuses it (409 not-present) rather than
// clocking the employee in as the terminal does. The person identifies as
// at the terminal — anställningsnummer, and the terminalkod when Kräv kod i
// stämpelterminalen is on.

// Where the phone keeps the last anställningsnummer (a convenience of this
// browser only, prefilled in the field — never the code).
export const REMEMBERED_NUMBER_KEY = "nav-mobil-anstallningsnummer";

// The employee's närvaro as the phone sees it: present today, still open
// since an earlier day (glömd utstämpling — fixed at the terminal), or not
// present. Only "present" may stamp work.
export type Presence =
  | { kind: "absent" }
  | { kind: "forgotten"; startedAt: string }
  | { kind: "present"; startedAt: string };

export function presenceOf(openAttendance: readonly AttendanceSession[], employeeId: string, now: number): Presence {
  const open = openAttendance.find((a) => a.employeeId === employeeId && a.stoppedAt === null);
  if (!open) return { kind: "absent" };
  if (openedOnEarlierDay(open.startedAt, now)) return { kind: "forgotten", startedAt: open.startedAt };
  return { kind: "present", startedAt: open.startedAt };
}

// The employee's own open work, oldest first (as the terminal lists it).
export function ownStamps(openSessions: readonly StampSession[], employeeId: string): StampSession[] {
  return openSessions
    .filter((s) => s.employeeId === employeeId && s.stoppedAt === null)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

// Tillåt flera samtidiga stämplingar: without it, the open work is stamped
// out before the next is started (the terminal's rule).
export function canStartWork(allowMultipleStamps: boolean, ownOpen: number): boolean {
  return allowMultipleStamps || ownOpen === 0;
}

// The operations a Starta sends: all the checked ones, or (without several
// stamps at a time) only one — the list then works as a single choice.
export function toggleChoice(selected: readonly string[], operationId: string, allowMultipleStamps: boolean): string[] {
  if (selected.includes(operationId)) return selected.filter((id) => id !== operationId);
  return allowMultipleStamps ? [...selected, operationId] : [operationId];
}

// Mina resurser: the stations the employee works at (employee_work_centers),
// the operation list's first choice when there are any — as the terminal
// opens its list on them.
export const MY_STATIONS = "mine";

export function stationQuery(choice: string, myStationIds: readonly string[]): string {
  const ids = choice === MY_STATIONS ? myStationIds : choice ? [choice] : [];
  return ids.length > 0 ? `?workCenterIds=${ids.join(",")}` : "";
}

// The phone's time of day (07:02), Stockholm.
export function clockText(iso: string): string {
  return new Date(iso).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

// The day of a forgotten attendance (6 dec.).
export function dayText(iso: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });
}
