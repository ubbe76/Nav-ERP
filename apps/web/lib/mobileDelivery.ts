import { addDaysIso, isoWeekday } from "./date";

// Mobildelens Utleverans (/mobil/utleverans): which deliverable customer
// orders the list shows. Pure — the server page builds the query from it and
// the API test suite loads it directly (test/web-mobile-delivery.test.ts).

export type MobileDeliveryView = "idag" | "veckan" | "alla";

// The segments, in the order they are shown; ?visa=<key>.
export const MOBILE_DELIVERY_VIEWS: readonly {
  key: MobileDeliveryView;
  label: string;
}[] = [
  { key: "idag", label: "I dag" },
  { key: "veckan", label: "Veckan" },
  { key: "alla", label: "Alla" },
];

// ?visa= as a view; anything else (absent, mistyped) is I dag — the start's
// count "Kundorder att leverera" is that list.
export function mobileDeliveryView(
  param: string | string[] | undefined,
): MobileDeliveryView {
  const value = Array.isArray(param) ? param[0] : param;
  return MOBILE_DELIVERY_VIEWS.some((v) => v.key === value)
    ? (value as MobileDeliveryView)
    : "idag";
}

// deliveryTo for a view: Nästa leveransdatum on or before that day — late
// orders too, undated never (listSalesOrdersQuerySchema). I dag = today,
// Veckan = the Sunday of today's ISO week, Alla = no limit (null: undated
// orders are listed as well).
export function mobileDeliveryTo(
  view: MobileDeliveryView,
  today: string,
): string | null {
  if (view === "idag") return today;
  if (view === "veckan") return addDaysIso(today, 7 - isoWeekday(today));
  return null;
}

// How many orders one screen lists (the list says when there are more).
export const MOBILE_DELIVERY_LIMIT = 200;

// The list's query: the deliverable orders of Försäljning → Utleverans
// (Bekräftad and Under tillverkning with open rows), earliest Nästa
// leveransdatum first.
export function mobileDeliveryListQuery(
  view: MobileDeliveryView,
  today: string,
): string {
  const to = mobileDeliveryTo(view, today);
  return `status=confirmed,in_production&withOpenRows=true&sort=delivery${to ? `&deliveryTo=${to}` : ""}&limit=${MOBILE_DELIVERY_LIMIT}`;
}

// Sen: Nästa leveransdatum has passed (a Stockholm day before today). An
// undated order is never late.
export function isLateDelivery(
  nextDeliveryDate: string | null | undefined,
  today: string,
): boolean {
  return !!nextDeliveryDate && nextDeliveryDate.slice(0, 10) < today;
}
