// Statusraden (Nav som program 2, förslag 3–4): what the page in view says
// about itself at the bottom of the window — how many rows its list shows,
// the rows marked in it with their sum, and when a form was last saved. The
// status bar is the frame's (a tab's page has none of its own), so a page
// posts its status to the window the bar lives in: the frame around a tab,
// or its own window. The bar keeps one status per page window and shows the
// one in view. Pure parts below; publishPageStatus is the only DOM use.
import { isEmbedded } from "./documentTabs";
import { formatMoney, formatQuantity, round2, round4 } from "./format";

// One column's total over the marked rows: Table puts the row's figure on
// the cell (data-sum-*), KeyboardShortcuts adds them up per label and unit —
// a list mixing currencies gets one total per currency.
export type SumKind = "money" | "quantity";
export interface PageSum {
  label: string;
  unit: string;
  kind: SumKind;
  value: number;
}

export interface PageStatus {
  // The list table: rows shown (fetched so far) and the list's total.
  rows?: { shown: number; total: number } | null;
  marked?: { count: number; sums: PageSum[] } | null;
  // When a form on the page was last saved (epoch ms).
  savedAt?: number | null;
}

export interface PageStatusMessage {
  type: "nav-page-status";
  status: PageStatus;
}

export function isPageStatusMessage(data: unknown): data is PageStatusMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === "nav-page-status" &&
    typeof (data as { status?: unknown }).status === "object" &&
    (data as { status?: unknown }).status !== null
  );
}

// A patch: the keys it carries replace the page's, the others stay.
export function mergePageStatus(current: PageStatus | undefined, patch: PageStatus): PageStatus {
  return { ...current, ...patch };
}

export function publishPageStatus(patch: PageStatus): void {
  if (typeof window === "undefined") return;
  const target = isEmbedded() ? window.parent : window;
  const message: PageStatusMessage = { type: "nav-page-status", status: patch };
  target.postMessage(message, window.location.origin);
}

// The cells of the marked rows → one total per column label and unit, in
// the order the columns come.
export function sumCells(cells: readonly { label: string; unit: string; kind: SumKind; value: number }[]): PageSum[] {
  const sums: PageSum[] = [];
  for (const cell of cells) {
    if (!Number.isFinite(cell.value)) continue;
    const found = sums.find((s) => s.label === cell.label && s.unit === cell.unit && s.kind === cell.kind);
    if (found) found.value += cell.value;
    else sums.push({ ...cell });
  }
  return sums.map((s) => ({ ...s, value: s.kind === "money" ? round2(s.value) : round4(s.value) }));
}

function formatSum(sum: PageSum): string {
  const figure = sum.kind === "money" ? formatMoney(sum.value) : formatQuantity(sum.value);
  return `${sum.label} ${figure}${sum.unit ? ` ${sum.unit}` : ""}`;
}

const clock = new Intl.DateTimeFormat("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

// The texts the bar shows, in order: the rows, the marked rows with their
// totals, Sparad hh:mm.
export function pageStatusTexts(status: PageStatus | undefined): string[] {
  if (!status) return [];
  const out: string[] = [];
  const rows = status.rows;
  if (rows) {
    out.push(
      rows.shown >= rows.total
        ? `${rows.total.toLocaleString("sv-SE")} ${rows.total === 1 ? "rad" : "rader"}`
        : `Visar ${rows.shown.toLocaleString("sv-SE")} av ${rows.total.toLocaleString("sv-SE")}`
    );
  }
  const marked = status.marked;
  if (marked && marked.count > 0) {
    out.push([`${marked.count} ${marked.count === 1 ? "markerad" : "markerade"}`, ...marked.sums.map(formatSum)].join(" · "));
  }
  if (status.savedAt) out.push(`Sparad ${clock.format(new Date(status.savedAt))}`);
  return out;
}
