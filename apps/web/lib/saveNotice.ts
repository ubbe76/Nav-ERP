// "Sparad hh:mm" in the status bar (Nav som program 2, förslag 3): a form
// was submitted — its Spara button, Ctrl+S, Enter in a dialog — and a write
// to the API then succeeded. Only after a form, so the many writes that are
// not someone saving (a column dragged wider, a status button, a label PDF)
// never claim it; and never for the calls that only compute or check.
import { publishPageStatus } from "./pageStatus";

// Long enough for a question the form asks before it saves (a new revision?).
const WINDOW_MS = 60_000;
const NOT_A_SAVE = /\/(auth|preview|validate|labels|delivery-time-check|open-tabs)(\/|\?|$)/;

let pendingUntil = 0;

export function noteFormSubmit(now = Date.now()): void {
  pendingUntil = now + WINDOW_MS;
}

export function isSaveAfterSubmit(method: string, path: string, now: number, until: number): boolean {
  return method.toUpperCase() !== "GET" && now <= until && !NOT_A_SAVE.test(path);
}

// The first write after the form is its save; later ones (a column dragged,
// a status button) are not — and a form whose save failed claims nothing.
export function noteWriteSucceeded(method: string, path: string, now = Date.now()): void {
  if (!isSaveAfterSubmit(method, path, now, pendingUntil)) return;
  pendingUntil = 0;
  publishPageStatus({ savedAt: now });
}

export function noteWriteFailed(method: string): void {
  if (method.toUpperCase() !== "GET") pendingUntil = 0;
}
