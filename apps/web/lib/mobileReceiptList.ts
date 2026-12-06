// Mobildelens Inleverans (/mobil/inleverans): what is the receipt list's own
// in Väntas in — how an order's next delivery date and rows read. The
// segments (?visa=, deliveryTo per view, Sen) are the same rule as
// Utleverans' list and live in lib/mobileDelivery.ts. Pure and without
// imports, so the API test suite loads it directly
// (test/web-mobile-receipt.test.ts).

// Whether the next delivery date is the supplier's (bekräftat) or ours
// (önskat). The list says it per order (Bekräftad av leverantör): with only
// some rows confirmed the date itself may be either.
export function deliveryDateKind(supplierConfirmation: "confirmed" | "partial" | "none" | null | undefined): string | null {
  if (supplierConfirmation === "confirmed") return "bekräftat";
  if (supplierConfirmation === "none") return "önskat";
  if (supplierConfirmation === "partial") return "delvis bekräftat";
  return null;
}

// "3 rader kvar".
export function rowsLeftLabel(openRowCount: number | null | undefined): string | null {
  if (openRowCount == null) return null;
  return `${openRowCount} rad${openRowCount === 1 ? "" : "er"} kvar`;
}
