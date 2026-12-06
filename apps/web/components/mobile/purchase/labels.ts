import type { SupplierConfirmation } from "../../../lib/types";

// Bekräftad av leverantör as the desktop list writes it (Ja / Delvis / Nej;
// – once nothing is left to come).
export const SUPPLIER_CONFIRMATION_LABEL: Record<SupplierConfirmation, string> = {
  confirmed: "Ja",
  partial: "Delvis",
  none: "Nej",
};

export const MOBILE_PURCHASE_ORDERS = "/mobil/inkopsorder";
export const mobilePurchaseOrderHref = (orderId: string) => `${MOBILE_PURCHASE_ORDERS}/${orderId}`;
