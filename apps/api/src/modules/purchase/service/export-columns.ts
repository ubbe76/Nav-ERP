// F2: CSV column definitions for the purchase module's list endpoints.
// Column labels/order mirror the corresponding web list page's visible
// columns (apps/web/components/purchase/*PageClient.tsx) — extra fields
// useful in an export but not shown on screen (addresses, notes, timestamps)
// are appended at the end. Status enums are exported as their Swedish label,
// mirroring the *_STATUS_PILL maps in apps/web/lib/types.ts (there is no
// server-side equivalent, so the labels are inlined here).
import type { CsvColumn, SupplierConfirmation, SupplierInvoiceStage } from "@navet/shared";
import { PURCHASE_REMINDER_KIND_LABELS } from "@navet/shared";
import { stockholmDateOf } from "../../system/service/delivery-days.js";
import type { LastPurchaseReminder } from "../repository/last-reminder.js";
import type {
  inquiries,
  inquiryStatusEnum,
  purchaseOrders,
  purchaseOrderStatusEnum,
  suppliers,
  supplierInvoices,
  supplierInvoiceStatusEnum,
  supplierPayments,
} from "@navet/db";

// --- Leverantörer (suppliers) ---

type SupplierRow = typeof suppliers.$inferSelect;

export const SUPPLIER_CSV_COLUMNS: CsvColumn<SupplierRow>[] = [
  { label: "Lev.nr", value: (r) => r.supplierNumber },
  { label: "Namn", value: (r) => r.name },
  { label: "Kontaktperson", value: (r) => r.contactName },
  { label: "E-post", value: (r) => r.email },
  { label: "Telefon", value: (r) => r.phone },
  { label: "Valuta", value: (r) => r.currency },
  { label: "Status", value: (r) => (r.active ? "Aktiv" : "Inaktiv") },
  { label: "Adress", value: (r) => r.address },
  { label: "Postnr", value: (r) => r.postalCode },
  { label: "Ort", value: (r) => r.city },
  { label: "Org.nr", value: (r) => r.orgNumber },
  { label: "Momsreg.nr", value: (r) => r.vatNumber },
  { label: "Skapad", value: (r) => r.createdAt.toISOString(), format: "datetime" },
];

// --- Förfrågningar (inquiries) ---

const INQUIRY_STATUS_LABELS: Record<(typeof inquiryStatusEnum.enumValues)[number], string> = {
  draft: "Utkast",
  sent: "Skickad",
  answered: "Besvarad",
  ordered: "Beställd",
  cancelled: "Avbruten",
};

type InquiryRow = typeof inquiries.$inferSelect & { supplierName: string };

export const INQUIRY_CSV_COLUMNS: CsvColumn<InquiryRow>[] = [
  { label: "Nummer", value: (r) => r.inquiryNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Status", value: (r) => INQUIRY_STATUS_LABELS[r.status] },
  { label: "Önskat leveransdatum", value: (r) => r.expectedDeliveryDate, format: "date" },
  { label: "Notering", value: (r) => r.note },
  { label: "Skapad", value: (r) => r.createdAt.toISOString(), format: "datetime" },
];

// --- Inköpsordrar (purchase orders) ---

export const PURCHASE_ORDER_STATUS_LABELS: Record<(typeof purchaseOrderStatusEnum.enumValues)[number], string> = {
  draft: "Utkast",
  sent: "Skickad",
  confirmed: "Bekräftad",
  partially_received: "Delvis mottagen",
  received: "Mottagen",
  closed: "Stängd",
  cancelled: "Avbruten",
};

// Bekräftad av leverantör — the web list's labels (PurchaseOrdersPageClient).
export const SUPPLIER_CONFIRMATION_LABELS: Record<SupplierConfirmation, string> = {
  confirmed: "Ja",
  partial: "Delvis",
  none: "Nej",
};

type PurchaseOrderRow = typeof purchaseOrders.$inferSelect & {
  supplierName: string;
  nextDeliveryDate: string | null;
  supplierConfirmation: SupplierConfirmation | null;
  lastReminder: LastPurchaseReminder | null;
};

// Påmind: "2026-12-08 · leverans" — the Stockholm day of the latest reminder.
function lastReminderText(reminder: LastPurchaseReminder | null): string | null {
  if (!reminder) return null;
  return `${stockholmDateOf(new Date(reminder.at))} · ${PURCHASE_REMINDER_KIND_LABELS[reminder.kind].toLowerCase()}`;
}

export const PURCHASE_ORDER_CSV_COLUMNS: CsvColumn<PurchaseOrderRow>[] = [
  { label: "Ordernummer", value: (r) => r.orderNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Status", value: (r) => PURCHASE_ORDER_STATUS_LABELS[r.status] },
  { label: "Valuta", value: (r) => r.currency },
  { label: "Önskat leveransdatum", value: (r) => r.expectedDeliveryDate, format: "date" },
  { label: "Bekräftat leveransdatum", value: (r) => r.confirmedDeliveryDate, format: "date" },
  { label: "Nästa leveransdatum", value: (r) => r.nextDeliveryDate, format: "date" },
  { label: "Bekräftad av leverantör", value: (r) => (r.supplierConfirmation ? SUPPLIER_CONFIRMATION_LABELS[r.supplierConfirmation] : null) },
  { label: "Påmind", value: (r) => lastReminderText(r.lastReminder) },
  { label: "Leverantörens ordernummer", value: (r) => r.supplierOrderNumber },
  { label: "Er referens", value: (r) => r.yourReference },
  { label: "Vår referens", value: (r) => r.ourReference },
  { label: "Notering", value: (r) => r.note },
  { label: "Skapad", value: (r) => r.createdAt.toISOString(), format: "datetime" },
];

// --- Inleveranslogg (goods receipts, per-article — no dedicated list page;
// mirrors the article card's Inköp-flik "Inleveranser" log). ---

export interface GoodsReceiptCsvRow {
  id: string;
  date: Date;
  quantity: string;
  orderNumber: string;
  supplierName: string;
  currency: string;
  unitPrice: string;
  locationName: string | null;
}

export const GOODS_RECEIPT_CSV_COLUMNS: CsvColumn<GoodsReceiptCsvRow>[] = [
  { label: "Datum", value: (r) => r.date.toISOString(), format: "datetime" },
  { label: "Ordernummer", value: (r) => r.orderNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Antal", value: (r) => r.quantity, format: "number" },
  { label: "À-pris", value: (r) => r.unitPrice, format: "money" },
  { label: "Valuta", value: (r) => r.currency },
  { label: "Lagerplats", value: (r) => r.locationName },
];

// --- Prislogg (price history, per-article — no dedicated list page). ---

export interface PriceHistoryCsvRow {
  id: string;
  date: Date;
  orderNumber: string;
  supplierName: string;
  unitPrice: string;
  currency: string;
  quantity: string;
}

export const PRICE_HISTORY_CSV_COLUMNS: CsvColumn<PriceHistoryCsvRow>[] = [
  { label: "Datum", value: (r) => r.date.toISOString(), format: "datetime" },
  { label: "Ordernummer", value: (r) => r.orderNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Antal", value: (r) => r.quantity, format: "number" },
  { label: "À-pris", value: (r) => r.unitPrice, format: "money" },
  { label: "Valuta", value: (r) => r.currency },
];

// --- Fakturaunderlag (purchase invoice basis) ---

export interface PurchaseInvoiceBasisCsvRow {
  id: string;
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  currency: string;
  status: (typeof purchaseOrderStatusEnum.enumValues)[number];
  receivedAt: string | null;
  receivedValue: string;
  invoiceId: string | null;
  invoiceRegistrationNumber: string | null;
}

export const PURCHASE_INVOICE_BASIS_CSV_COLUMNS: CsvColumn<PurchaseInvoiceBasisCsvRow>[] = [
  { label: "Ordernr", value: (r) => r.orderNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Mottaget", value: (r) => r.receivedAt, format: "datetime" },
  { label: "Mottaget värde", value: (r) => r.receivedValue, format: "money" },
  { label: "Valuta", value: (r) => r.currency },
  {
    label: "Fakturastatus",
    value: (r) => (r.invoiceId ? `Fakturerad (${r.invoiceRegistrationNumber ?? ""})` : "Ej fakturerad"),
  },
  { label: "Orderstatus", value: (r) => PURCHASE_ORDER_STATUS_LABELS[r.status] },
];

// --- Leverantörsfakturor (supplier invoices, AP) ---

const SUPPLIER_INVOICE_STATUS_LABELS: Record<(typeof supplierInvoiceStatusEnum.enumValues)[number], string> = {
  draft: "Utkast",
  approved: "Godkänd",
  paid: "Betald",
  cancelled: "Avbruten",
};

type SupplierInvoiceRow = typeof supplierInvoices.$inferSelect & {
  supplierName: string;
  verificationDisplayNumber: string | null;
  grossSekValue: string | null;
  paymentStage: SupplierInvoiceStage;
  openAmount: number | null;
  paymentBatch: { id: string; batchNumber: string } | null;
};

// Betalningsläge — the list's Status column (lib/supplierInvoiceStage.ts in
// the web has the same words).
const SUPPLIER_INVOICE_STAGE_LABELS: Record<SupplierInvoiceStage, string> = {
  draft: "Utkast",
  to_pay: "Att betala",
  in_batch: "I betalfil",
  at_bank: "Skickad till banken",
  paid: "Betald",
  cancelled: "Avbruten",
};

export const SUPPLIER_INVOICE_CSV_COLUMNS: CsvColumn<SupplierInvoiceRow>[] = [
  { label: "Reg.nr", value: (r) => r.registrationNumber },
  { label: "Leverantörens fakturanr", value: (r) => r.invoiceNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Fakturadatum", value: (r) => r.invoiceDate, format: "date" },
  { label: "Förfallodatum", value: (r) => r.dueDate, format: "date" },
  { label: "Status", value: (r) => SUPPLIER_INVOICE_STATUS_LABELS[r.status] },
  { label: "Betalning", value: (r) => SUPPLIER_INVOICE_STAGE_LABELS[r.paymentStage] },
  { label: "Betalfil", value: (r) => r.paymentBatch?.batchNumber ?? null },
  { label: "Belopp", value: (r) => r.grossAmount, format: "money" },
  { label: "Varav moms", value: (r) => r.vatAmount, format: "money" },
  { label: "Öppet belopp", value: (r) => r.openAmount, format: "money" },
  { label: "Valuta", value: (r) => r.currency },
  // Six decimals at most — "number" would cut it at four.
  { label: "Kurs", value: (r) => String(Number(r.exchangeRate)).replace(".", ","), cell: "decimal" },
  { label: "Belopp SEK", value: (r) => r.grossSekValue, format: "money" },
  { label: "Verifikat", value: (r) => r.verificationDisplayNumber },
  { label: "Notering", value: (r) => r.note },
  { label: "Skapad", value: (r) => r.createdAt.toISOString(), format: "datetime" },
];

// --- Öppna leverantörsfakturor (AP reskontra) ---

export interface OpenSupplierInvoiceCsvRow {
  id: string;
  registrationNumber: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  invoiceDate: string;
  dueDate: string | null;
  grossAmount: number;
  openAmount: number;
  currency: string;
  openAmountSek: number | null;
}

export const OPEN_SUPPLIER_INVOICE_CSV_COLUMNS: CsvColumn<OpenSupplierInvoiceCsvRow>[] = [
  { label: "Reg.nr", value: (r) => r.registrationNumber },
  { label: "Leverantörens fakturanr", value: (r) => r.invoiceNumber },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Fakturadatum", value: (r) => r.invoiceDate, format: "date" },
  { label: "Förfallodatum", value: (r) => r.dueDate, format: "date" },
  { label: "Belopp", value: (r) => r.grossAmount, format: "money" },
  { label: "Öppet belopp", value: (r) => r.openAmount, format: "money" },
  { label: "Valuta", value: (r) => r.currency },
  { label: "Öppet belopp SEK", value: (r) => r.openAmountSek, format: "money" },
];

// --- Leverantörsbetalningar (supplier payments) ---

type SupplierPaymentRow = typeof supplierPayments.$inferSelect & {
  supplierName: string;
  verificationDisplayNumber: string | null;
  cancellationDisplayNumber: string | null;
};

export const SUPPLIER_PAYMENT_CSV_COLUMNS: CsvColumn<SupplierPaymentRow>[] = [
  { label: "UTB-nr", value: (r) => r.paymentNumber },
  { label: "Datum", value: (r) => r.paymentDate, format: "date" },
  { label: "Leverantör", value: (r) => r.supplierName },
  { label: "Belopp", value: (r) => r.amount, format: "money" },
  { label: "Valuta", value: (r) => r.currency },
  { label: "Belopp SEK", value: (r) => r.amountSek, format: "money" },
  { label: "Bankavgift SEK", value: (r) => r.bankFeeSek, format: "money" },
  { label: "Konto", value: (r) => r.bankAccountNumber },
  { label: "Verifikat", value: (r) => r.verificationDisplayNumber },
  { label: "Status", value: (r) => (r.cancelledAt === null ? "Registrerad" : "Makulerad") },
  { label: "Notering", value: (r) => r.note },
  { label: "Skapad", value: (r) => r.createdAt.toISOString(), format: "datetime" },
];
