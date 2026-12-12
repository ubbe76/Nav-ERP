import {
  formatDtcAlternativeSummary,
  holdsOnlyWithAlternatives,
  promiseHeadline,
  promiseLimitText,
  wishLine,
  type DeliveryTimeCheckRequest,
} from "./deliveryTimeCheck";
import { shortDate } from "./planning";
import type { DeliveryTimeCheckResult } from "./types";

// Pure parts of the Leveranstid box (offert, Ny offert, Ny kundorder): the
// key that decides when the estimate is recomputed, and the texts.

// A stable key of what the check depends on: the customer, the promised
// date, the customer's wish and the rows (article, quantity in base units,
// the configuration's choices, the row's own dates). Row order, whitespace and
// object key order do not change it; null request = "".
export function estimateKey(request: DeliveryTimeCheckRequest | null): string {
  if (!request) return "";
  const rows = (request.rows ?? []).map((r) => {
    const selection = r.configuration?.selection ?? null;
    const choices = selection
      ? Object.keys(selection)
          .map((k) => [k.trim(), typeof selection[k] === "string" ? (selection[k] as string).trim() : selection[k]] as const)
          .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      : null;
    return JSON.stringify([r.articleId.trim(), Number(r.quantity), choices, r.promisedDate ?? null, r.requestedDate ?? null]);
  });
  rows.sort();
  return JSON.stringify([
    request.customerId?.trim() ?? null,
    request.salesOrderId?.trim() ?? null,
    request.promisedDate ?? null,
    request.requestedDate ?? null,
    rows,
  ]);
}

export interface EstimateLine {
  // The headline, e.g. "Tidigast leverans 12 dec (avsändning 10 dec)" — or,
  // against a promised date, "Håller 18 dec · tidigast 12 dec, 4
  // arbetsdagars marginal" / "Håller inte 18 dec · tidigast 23 dec, 3
  // arbetsdagar sent".
  text: string;
  // The extra line when alternative resources gave the date.
  alternative: string | null;
  // The date "Använd datumet" hands on (YYYY-MM-DD); null = nothing to use.
  date: string | null;
  // Håller / Håller inte: null without a promised date (or without a customer).
  verdict: "holds" | "late" | null;
  // Begränsas av: … when it does not hold.
  limit: string | null;
  // Kundens önskade datum …: when the wish differs from Leveransdatum.
  wish: string | null;
  // The button: "Använd datumet", "Använd 23 dec" when the date does not
  // hold; null = no button (the promised date holds — nothing to change).
  useLabel: string | null;
}

export const ESTIMATE_NO_DATE = "Ingen leveransdag inom två år";
export const ESTIMATE_CONFIGURE = "Konfigurera raden för att se leveranstiden";
export const ESTIMATE_COUNTING = "Räknar…";

export const USE_DATE_LABEL = "Använd datumet";

export function estimateLine(result: DeliveryTimeCheckResult, withCustomer: boolean): EstimateLine {
  const date = result.deliveryDate;
  const promise = withCustomer ? (result.promise ?? null) : null;
  const wish = withCustomer && result.wish ? wishLine(result.wish) : null;
  if (promise) {
    const holds = promise.holds;
    return {
      text: promiseHeadline(promise, holdsOnlyWithAlternatives(result)),
      alternative:
        result.usesAlternatives && date
          ? formatDtcAlternativeSummary(shortDate(date), result.ordinaryDeliveryDate ? shortDate(result.ordinaryDeliveryDate) : null)
          : null,
      date,
      verdict: holds ? "holds" : "late",
      limit: promiseLimitText(result, promise),
      wish,
      useLabel: holds ? null : date ? `Använd ${shortDate(date)}` : USE_DATE_LABEL,
    };
  }
  if (!date) return { text: ESTIMATE_NO_DATE, alternative: null, date: null, verdict: null, limit: null, wish, useLabel: USE_DATE_LABEL };
  const text = withCustomer
    ? `Tidigast leverans ${shortDate(date)}${result.shipDate ? ` (avsändning ${shortDate(result.shipDate)})` : ""}`
    : `Tidigast avsändning ${shortDate(result.shipDate ?? date)}`;
  const alternative = result.usesAlternatives
    ? formatDtcAlternativeSummary(shortDate(date), result.ordinaryDeliveryDate ? shortDate(result.ordinaryDeliveryDate) : null)
    : null;
  return { text, alternative, date, verdict: null, limit: null, wish, useLabel: USE_DATE_LABEL };
}

// Without a customer there is no delivery date to compare the form's date
// with — the box says so under "Tidigast avsändning".
export const ESTIMATE_PICK_CUSTOMER = "Välj kund för att jämföra med leveransdatumet";

// The text for a failed check: a row that needs a configuration is a hint,
// not an error.
export function estimateErrorLine(code: string | undefined, message: string | null): string {
  return code === "configuration-required" ? ESTIMATE_CONFIGURE : (message ?? "Kunde inte räkna ut leveranstiden");
}
