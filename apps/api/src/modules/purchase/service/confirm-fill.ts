// Bekräfta fyller i datumen (order-dates.md, the user 2026-11-23): the ONE
// rule for what a confirmation fills in when the supplier stated no date —
// read by the Bekräfta button (confirmOrder) and by applying an order
// confirmation (applyOrderConfirmation). Pure.
//
// No Bekräftat on the order: the order gets its Önskat (rows without dates of
// their own follow it), and a row with rest, an Önskat of its own that
// differs from that and no Bekräftat of its own gets its Önskat as
// Bekräftat. With a Bekräftat on the order already, nothing is filled — it
// covers every row without one of its own.

export interface ConfirmFillOrder {
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
}

export interface ConfirmFillRow {
  id: string;
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
  quantityOrdered: number;
  quantityReceived: number;
}

export interface ConfirmFill {
  // The order's new Bekräftat leveransdatum, null = left as it is.
  orderDate: string | null;
  // The rows that get their own Önskat as Bekräftat.
  rowIds: string[];
}

export function confirmFill(order: ConfirmFillOrder, rows: readonly ConfirmFillRow[]): ConfirmFill {
  if (order.confirmedDeliveryDate !== null) return { orderDate: null, rowIds: [] };
  const orderDate = order.expectedDeliveryDate;
  const rowIds = rows
    .filter(
      (r) =>
        r.confirmedDeliveryDate === null &&
        r.expectedDeliveryDate !== null &&
        r.expectedDeliveryDate !== orderDate &&
        r.quantityReceived < r.quantityOrdered
    )
    .map((r) => r.id);
  return { orderDate, rowIds };
}
