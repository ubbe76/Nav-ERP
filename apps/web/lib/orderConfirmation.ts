import type { Status } from "../components/ui/StatusPill";
import type { InvoiceScanSupplier, ScanField } from "./invoiceScan";

// Ordererkännanden — the web's side of the contract in
// packages/shared/src/order-confirmation.ts (the web cannot import
// @navet/shared). Spec private/superpowers/specs/2026-11-30-ordererkannanden-design.md.

export type OrderConfirmationStatus = "new" | "interpreted" | "applied" | "rejected";
export type OrderConfirmationSource = "upload" | "card" | "email";
export type OrderConfirmationListStatus = "pending" | "applied" | "rejected" | "all";

export interface OrderConfirmationRow {
  description: string;
  supplierArticleNumber: string | null;
  quantity: number | null;
  unitPrice: number | null;
  deliveryDate: string | null;
  articleId: string | null;
  purchaseOrderRowId: string | null;
  confidence: "high" | "low";
}

export interface OrderConfirmationResult {
  version: number;
  supplier: InvoiceScanSupplier;
  purchaseOrderReference: ScanField<string>;
  purchaseOrderId: ScanField<string>;
  supplierOrderNumber: ScanField<string>;
  confirmationDate: ScanField<string>;
  deliveryDate: ScanField<string>;
  rows: OrderConfirmationRow[];
  checks: string[];
}

export interface OrderConfirmationListRow {
  id: string;
  confirmationNumber: string;
  source: OrderConfirmationSource;
  status: OrderConfirmationStatus;
  filename: string;
  contentType: string;
  emailFrom: string | null;
  emailReceivedAt: string | null;
  createdAt: string;
  appliedAt: string | null;
  aiError: string | null;
  purchaseOrderId: string | null;
  orderNumber: string | null;
  supplierName: string | null;
  supplierOrderNumber: string | null;
  deliveryDate: string | null;
}

export interface OrderConfirmationOrder {
  id: string;
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  status: string;
  currency: string;
  // SEK per 1 of the order's currency (Uppdatera standardpris).
  exchangeRate: string;
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
  supplierOrderNumber: string | null;
}

// The order's row in the ROW's unit (Bekräfta ordern sends quantity and
// price in it, as the card's Ändra).
export interface OrderConfirmationOrderRow {
  id: string;
  articleId: string;
  articleNumber: string;
  articleName: string;
  supplierArticleNumber: string | null;
  unitCode: string;
  quantity: number;
  quantityReceived: number;
  unitPrice: number;
  expectedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
  unitFactor: number | null;
  baseUnitCode: string;
  // What Bekräfta ordern can also write (lib/orderConfirmationPrices.ts):
  // the order supplier's catalog price for the row's quantity, in the row's
  // unit (fromQuantity = the staffel step in the base unit, null =
  // grundpris), and the article's standard price in SEK per base unit.
  supplierPrice: {
    current: number | null;
    fromQuantity: number | null;
    currency: string | null;
    blocker: "lego" | "no_catalog" | "currency" | null;
  };
  standardCost: { current: number | null; blocker: "lego" | "manufactured" | null };
}

export interface OrderConfirmationDetail {
  id: string;
  confirmationNumber: string;
  source: OrderConfirmationSource;
  status: OrderConfirmationStatus;
  filename: string;
  contentType: string;
  hasTextLayer: boolean | null;
  pageCount: number | null;
  interpretedBy: "rules" | "ai" | null;
  interpretedAt: string | null;
  aiError: string | null;
  purchaseOrderId: string | null;
  appliedAt: string | null;
  appliedByName: string | null;
  emailFrom: string | null;
  emailSubject: string | null;
  emailReceivedAt: string | null;
  rejectedReason: string | null;
  rejectedAt: string | null;
  rejectedByName: string | null;
  createdAt: string;
  // Tolka med AI is offered (läge Manuellt or Automatiskt and a key set).
  aiAvailable: boolean;
  result: OrderConfirmationResult | null;
  resultOutdated: boolean;
  purchaseOrder: OrderConfirmationOrder | null;
  purchaseOrderRows: OrderConfirmationOrderRow[];
  candidates: { id: string; orderNumber: string; supplierOrderNumber: string | null; status: string; createdAt: string }[];
}

export interface OrderConfirmationUploadResult {
  created: OrderConfirmationListRow[];
  duplicates: { filename: string; existing: { id: string; confirmationNumber: string; status: OrderConfirmationStatus } }[];
  rejected: { filename: string; reason: string }[];
}

// The purchase order card's Dokument tab (GET /purchase-orders/:id).
export interface PurchaseOrderConfirmationRef {
  id: string;
  confirmationNumber: string;
  filename: string;
  contentType: string;
  status: OrderConfirmationStatus;
  source: OrderConfirmationSource;
  appliedAt: string | null;
  createdAt: string;
}

export const ORDER_CONFIRMATION_TABS: { value: OrderConfirmationListStatus; label: string }[] = [
  { value: "pending", label: "Att granska" },
  { value: "applied", label: "Inlästa" },
  { value: "rejected", label: "Avvisade" },
  { value: "all", label: "Alla" },
];

export const ORDER_CONFIRMATION_SOURCE_LABELS: Record<OrderConfirmationSource, string> = {
  upload: "Uppladdad",
  card: "Från inköpsordern",
  email: "E-post",
};

export const ORDER_CONFIRMATION_STATUS: Record<OrderConfirmationStatus, { label: string; status: Status }> = {
  new: { label: "Ny", status: "draft" },
  interpreted: { label: "Tolkad", status: "running" },
  applied: { label: "Inläst", status: "done" },
  rejected: { label: "Avvisad", status: "stopped" },
};

export const isPendingConfirmation = (c: { status: OrderConfirmationStatus }): boolean => c.status === "new" || c.status === "interpreted";
