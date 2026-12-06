import { toUnitPrice, toUnitQuantity } from "./units";

// Ändra on an inköpsorder row — the rules the desktop card and the mobile
// part (/mobil/inkopsorder) share. Pure: no React, no fetch
// (test web-purchase-row-edit.test.ts).

// The row's fields as the edit form holds them: texts, "" = empty (a date
// that follows the order, no ställpris, the article's base unit).
export interface PurchaseRowEditFields {
  quantity: string;
  unitId: string;
  price: string;
  setup: string;
  date: string;
  confirmed: string;
}

export interface EditableRow {
  quantityOrdered: string;
  unitPrice: string;
  unitId: string | null;
  unitFactor: string | null;
  setupPrice: string | null;
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
}

// What the form starts from: quantity and price in the ROW's unit.
export function purchaseRowEditStart(row: EditableRow): PurchaseRowEditFields {
  return {
    quantity: String(toUnitQuantity(Number(row.quantityOrdered), row.unitFactor)),
    unitId: row.unitId ?? "",
    price: String(toUnitPrice(Number(row.unitPrice), row.unitFactor)),
    setup: row.setupPrice != null ? String(Number(row.setupPrice)) : "",
    date: row.expectedDeliveryDate ?? "",
    confirmed: row.confirmedDeliveryDate ?? "",
  };
}

// What Spara sends — only what was changed: an untouched quantity, unit or
// price is never re-sent, so the server never re-expresses it with the
// article's current factor (a removed unit gave every Ändra 400 invalid-unit,
// a raised factor 409 over-receipt). A price the catalog re-quoted for a new
// quantity differs from the start and goes along; a typed one always does.
// An empty object = nothing to save.
export function purchaseRowPatch(
  start: PurchaseRowEditFields,
  current: PurchaseRowEditFields,
  priceTouched: boolean
): Record<string, unknown> {
  const unitChanged = current.unitId !== start.unitId;
  const body: Record<string, unknown> = {};
  if (unitChanged || current.quantity !== start.quantity) body.quantity = Number(current.quantity);
  if (unitChanged) body.unitId = current.unitId === "" ? null : current.unitId;
  if (unitChanged || priceTouched || current.price !== start.price) body.unitPrice = Number(current.price);
  if (current.setup !== start.setup) body.setupPrice = current.setup.trim() === "" ? null : Number(current.setup);
  if (current.date !== start.date) body.expectedDeliveryDate = current.date || null;
  if (current.confirmed !== start.confirmed) body.confirmedDeliveryDate = current.confirmed || null;
  return body;
}

// The row's amount. Quantity and price are both stored in the article's base
// unit, so it is the same number whichever unit the row is shown in; a lego
// row's ställpris is a one-off charge added once per row.
export function purchaseRowAmount(row: { quantityOrdered: string; unitPrice: string; setupPrice: string | null }): number {
  return Number(row.quantityOrdered) * Number(row.unitPrice) + (row.setupPrice != null ? Number(row.setupPrice) : 0);
}

// A row can be removed until something is received on it (the API's rule,
// mirrored: deleteRow refuses a row with a live receipt).
export function purchaseRowRemovable(row: { quantityReceived: string }): boolean {
  return Number(row.quantityReceived) === 0;
}
