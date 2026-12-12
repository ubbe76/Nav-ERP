import { apiFetch } from "./api";
import { isoWeekOf } from "./date";
import { plannedDateLabel, shortDate } from "./planning";
import type { ApplyDeliveryTimeResult, DeliveryTimeCheckResult, DtcPromise, DtcRowPromise, DtcStep } from "./types";

export interface DeliveryTimeCheckRequest {
  customerId?: string;
  salesOrderId?: string;
  // Håller / Håller inte: the form's Leveransdatum; a row's own date wins.
  // With salesOrderId alone the server reads the order's dates.
  promisedDate?: string;
  // Kundens önskade datum: the form's Önskat leveransdatum (a row's own wins).
  requestedDate?: string;
  rows?: {
    articleId: string;
    quantity: number;
    configuration?: { selection: Record<string, string | number | boolean | null> };
    promisedDate?: string;
    requestedDate?: string;
  }[];
}

export function runDeliveryTimeCheck(body: DeliveryTimeCheckRequest): Promise<DeliveryTimeCheckResult> {
  return apiFetch<DeliveryTimeCheckResult>("/api/v1/delivery-time-check", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// "Använd datumet" with "Skapa tillverkningsordrar för det som saknas":
// creates the manufacturing orders of the check's shortage batches and sets
// the order's expected delivery date in one transaction. 409
// delivery-time-changed carries the fresh check as `result`.
// expectedOrders is the number of manufacturing orders the user was shown
// (the check's batch count); a different count under the lock is refused with
// the same 409.
export function applyDeliveryTime(body: {
  salesOrderId: string;
  deliveryDate: string;
  expectedOrders?: number;
  // false = the date with ordinary resources; omitted = with alternatives.
  useAlternatives?: boolean;
  // Ordrarna mot datumet (etapp 2): false keeps the order's date and dates
  // the TOs against it; omitted = set (as before). lockPlans omitted = locked.
  setDeliveryDate?: boolean;
  lockPlans?: boolean;
}): Promise<ApplyDeliveryTimeResult> {
  return apiFetch<ApplyDeliveryTimeResult>("/api/v1/delivery-time-check/apply", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// ISO 8601 week number of a YYYY-MM-DD date (the API sends Mondays) — the
// one implementation in lib/date.ts.
export function isoWeekNumber(isoDate: string): number {
  return isoWeekOf(isoDate).week;
}

const QUANTITY = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 4 });
export const formatDtcQuantity = (value: number): string => QUANTITY.format(value);

// The chain step as one line of text. The wording is quoted verbatim by the
// manual (Leveranstidskontroll) — change both together.
export function formatDtcStep(step: DtcStep): string {
  switch (step.kind) {
    case "stock":
      return `Lagersaldo — ${formatDtcQuantity(step.quantity)} st ${step.articleNumber}`;
    case "supply": {
      const flags = [step.late ? "försenad" : null, step.isDraft ? "utkast" : null].filter(Boolean);
      const suffix = flags.length > 0 ? ` (${flags.join(", ")})` : "";
      return `${step.articleNumber}: ${step.documentNumber} ${step.undated ? "(utan datum)" : step.date}${suffix}`;
    }
    case "purchase": {
      const supplier = step.supplierName ?? "ingen huvudleverantör";
      const lead = step.leadTimeDays === null ? "" : `, ledtid ${step.leadTimeDays} dagar`;
      return `Köps ${formatDtcQuantity(step.quantity)} ${step.articleNumber} — ankomst ${step.date} (${supplier}${lead})`;
    }
    case "operation": {
      const days = plannedDateLabel(step.fromDate, step.toDate);
      // toDate null = the ordinary resource has no room within the horizon —
      // the same wording as formatDtcAlternativeSummary below.
      const ordinary =
        step.alternativeOf && step.alternativeOf.toDate !== null
          ? `ordinarie ${shortDate(step.alternativeOf.toDate)}`
          : "ordinarie ger ingen dag inom två år";
      const alt = step.alternativeOf ? ` (alternativ till ${step.alternativeOf.workCenterCode}, ${ordinary})` : "";
      return `${step.articleNumber} op ${step.sequenceNo}${step.description ? ` ${step.description}` : ""} — ${step.workCenterName} (${step.workCenterCode})${alt}, ${days}, klar ${step.date}`;
    }
    case "subcontract": {
      const days = step.leadTimeDays === null ? "" : ` ${step.leadTimeDays} dagar,`;
      return `${step.articleNumber} op ${step.sequenceNo}${step.description ? ` ${step.description}` : ""} — lego ${step.workCenterName} (${step.workCenterCode}),${days} klar ${step.date}`;
    }
  }
}

// The one line under the dates when the alternatives give an earlier date.
// Quoted by the manual (Leveranstidskontroll).
export function formatDtcAlternativeSummary(date: string, ordinary: string | null): string {
  return ordinary
    ? `Leverans ${date} med alternativa resurser (ordinarie: ${ordinary})`
    : `Leverans ${date} med alternativa resurser (ordinarie resurser ger inget datum inom två år)`;
}

// Which date the dialog hands on: with alternatives (the default) or the
// ordinary one. Without usesAlternatives there is only one date.
export function chosenDtcDate(
  result: { usesAlternatives?: boolean; deliveryDate: string | null; ordinaryDeliveryDate?: string | null },
  withAlternatives: boolean
): string | null {
  if (!result.usesAlternatives) return result.deliveryDate;
  return withAlternatives ? result.deliveryDate : (result.ordinaryDeliveryDate ?? null);
}

// --- Håller / Håller inte (leveranstid mot kundens datum, 2026-12-12) ------
// The check answers against the promised date: the box (Leveranstid), the
// dialog and the stand-alone page show these texts. Quoted by the manual
// (Leveranstidskontroll) — change both together.

const marginText = (n: number) => (n === 1 ? "1 arbetsdags marginal" : `${n} arbetsdagars marginal`);
const lateText = (n: number) => (n === 1 ? "1 arbetsdag sent" : `${n} arbetsdagar sent`);

// The verdict the dialog's choice of resources stands for: with only the
// ordinarie when the user picked Med ordinarie resurser.
export function chosenPromise(result: DeliveryTimeCheckResult, withAlternatives = true): DtcPromise | null {
  if (result.usesAlternatives && !withAlternatives) return result.ordinaryPromise ?? null;
  return result.promise ?? null;
}

// Kundens önskade datum (Önskat leveransdatum, etapp 3, the user's choice
// 2026-12-12): the check answers against Leveransdatum, which follows the
// wish until another date is chosen; when they differ the verdict on the wish
// stands beside it as one line. Same choice of resources as chosenPromise.
export function chosenWish(result: DeliveryTimeCheckResult, withAlternatives = true): DtcPromise | null {
  if (result.usesAlternatives && !withAlternatives) return result.ordinaryWish ?? null;
  return result.wish ?? null;
}

export function wishLine(wish: DtcPromise): string {
  if (wish.date !== null) {
    const head = `Kundens önskade datum ${shortDate(wish.date)}`;
    const earliest = latestEarliest(wish);
    if (wish.holds) return wish.marginDays === 0 || earliest === null ? `${head} håller precis` : `${head} håller · ${marginText(wish.marginDays ?? 0)}`;
    if (earliest === null) return `${head} håller inte · ingen leveransdag inom två år`;
    return `${head} håller inte · ${lateText(wish.daysLate ?? 1)}`;
  }
  if (wish.holds) return "Kundens önskade datum håller på alla rader";
  return wish.lateRows === 1 ? "Kundens önskade datum håller inte på 1 rad" : `Kundens önskade datum håller inte på ${wish.lateRows} rader`;
}

// The rows' latest earliest delivery (null when one has none) — with a
// common date the order's own.
function latestEarliest(promise: DtcPromise): string | null {
  let latest: string | null = null;
  for (const r of promise.rows) {
    if (r.earliest === null) return null;
    if (latest === null || r.earliest > latest) latest = r.earliest;
  }
  return latest;
}

// The order's verdict in one line. `alternatives` = it holds only with the
// alternative resources (the ordinarie's verdict does not).
export function promiseHeadline(promise: DtcPromise, alternatives = false): string {
  const alt = alternatives ? " med alternativa resurser" : "";
  if (promise.date !== null) {
    const date = shortDate(promise.date);
    const earliest = latestEarliest(promise);
    if (promise.holds) {
      if (promise.marginDays === 0 || earliest === null) return `Håller precis ${date}${alt}`;
      return `Håller ${date}${alt} · tidigast ${shortDate(earliest)}, ${marginText(promise.marginDays ?? 0)}`;
    }
    if (earliest === null) return `Håller inte ${date} · ingen leveransdag inom två år`;
    return `Håller inte ${date} · tidigast ${shortDate(earliest)}, ${lateText(promise.daysLate ?? 1)}`;
  }
  if (promise.holds) {
    const margin = promise.marginDays ?? 0;
    return `Alla rader håller sina leveransdatum${alt}${margin > 0 ? ` · minst ${marginText(margin)}` : ""}`;
  }
  const head = promise.lateRows === 1 ? "1 rad håller inte sitt leveransdatum" : `${promise.lateRows} rader håller inte sina leveransdatum`;
  return promise.daysLate !== null ? `${head} · upp till ${lateText(promise.daysLate)}` : head;
}

// --- Ordrarna mot datumet (etapp 2, beslut B2 b) ---------------------------
// Lås dagarna is ticked unless the TOs are dated against a date the order
// keeps and holds with more than LOCK_MARGIN_DAYS working days to spare —
// then Planera may move them within the margin. Setting the order's date
// (the earliest), a date that does not hold or no date at all: locked. Both
// dialogs (the reservation's and Skapa det som saknas) use it.
export const LOCK_MARGIN_DAYS = 2;

export function defaultLockPlans(promise: DtcPromise | null | undefined, setDeliveryDate: boolean): boolean {
  if (setDeliveryDate || !promise || !promise.holds) return true;
  return (promise.marginDays ?? 0) <= LOCK_MARGIN_DAYS;
}

// The line under an unticked Lås dagarna when the order's date is kept.
export const UNLOCKED_HINT = "Planera får flytta tillverkningsordrarna inom marginalen — färdigdatumen räknas bakåt från kundens datum.";

// The reservation's result: the date written, or the order's kept.
export function appliedDateText(applied: Pick<ApplyDeliveryTimeResult, "deliveryDate" | "deliveryDateSet">): string {
  return applied.deliveryDateSet === false ? "Orderns leveransdatum behålls." : `Leveransdatum satt till ${applied.deliveryDate}.`;
}

// One row's verdict (the dialog's row cards).
export function rowPromiseText(row: DtcRowPromise): string {
  const date = shortDate(row.date);
  if (row.holds) return row.marginDays === 0 ? `Håller precis ${date}` : `Håller ${date}, ${marginText(row.marginDays ?? 0)}`;
  return row.daysLate === null ? `Håller inte ${date}` : `Håller inte ${date}, ${lateText(row.daysLate)}`;
}

// Does the verdict hold only thanks to the alternative resources?
export function holdsOnlyWithAlternatives(result: DeliveryTimeCheckResult): boolean {
  return result.usesAlternatives === true && result.promise?.holds === true && result.ordinaryPromise?.holds === false;
}

// Begränsas av: the step that sets the date of the latest late row (the
// API marks it — the operation the load pushed, else the material).
export function promiseLimitText(result: DeliveryTimeCheckResult, promise: DtcPromise | null = result.promise ?? null): string | null {
  if (!promise || promise.holds) return null;
  const late = promise.rows
    .filter((r) => !r.holds && r.limitStep !== null)
    .sort((a, b) => (b.daysLate ?? Infinity) - (a.daysLate ?? Infinity));
  for (const r of late) {
    const step = result.rows.find((row) => row.key === r.key)?.chain[r.limitStep!];
    if (step) return `Begränsas av: ${formatDtcStep(step)}`;
  }
  return null;
}
