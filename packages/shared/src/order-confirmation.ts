import { z } from "zod";
import { listQuerySchema, sortParam } from "./list.js";
import { blankSafe, numericMax, numericStep } from "./coerce.js";
import { businessDateSchema } from "./business-date.js";
import {
  INVOICE_SCAN_ENGINES,
  SCAN_CONFIDENCES,
  emptyScanField,
  invoiceScanSupplierSchema,
  scanField,
  type InvoiceScanSupplier,
  type ScanField,
} from "./invoice-scan.js";

// Ordererkännanden — the shared contract. Spec
// private/superpowers/specs/2026-11-30-ordererkannanden-design.md.
// A supplier's order confirmation is interpreted into a PROPOSAL (this
// result) that a person reviews beside the original and applies to the
// purchase order: Leverantörens ordernummer, Bekräftat leveransdatum on the
// order and its rows, and — row by row, by choice — the confirmed quantity
// and price; the order becomes Bekräftad.

export const ORDER_CONFIRMATION_STATUSES = ["new", "interpreted", "applied", "rejected"] as const;
export type OrderConfirmationStatus = (typeof ORDER_CONFIRMATION_STATUSES)[number];

// upload = the inbox, card = the purchase order card's button, email = the
// confirmations' own mailbox (step 4).
export const ORDER_CONFIRMATION_SOURCES = ["upload", "card", "email"] as const;
export type OrderConfirmationSource = (typeof ORDER_CONFIRMATION_SOURCES)[number];

// The inbox's tabs: Att granska (new + interpreted), Tillämpade, Avvisade, Alla.
export const ORDER_CONFIRMATION_LIST_STATUSES = ["pending", "applied", "rejected", "all"] as const;
export type OrderConfirmationListStatus = (typeof ORDER_CONFIRMATION_LIST_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// One row of the confirmation as the AI reads it (the rules read no rows,
// as for invoices), matched against the order's rows.
export const orderConfirmationRowSchema = z.object({
  description: z.string(),
  supplierArticleNumber: z.string().nullable(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  deliveryDate: isoDate.nullable(),
  articleId: z.string().uuid().nullable(),
  purchaseOrderRowId: z.string().uuid().nullable(),
  confidence: z.enum(SCAN_CONFIDENCES),
});
export type OrderConfirmationRow = z.infer<typeof orderConfirmationRowSchema>;

export const ORDER_CONFIRMATION_RESULT_VERSION = 1;

export const orderConfirmationResultSchema = z.object({
  version: z.literal(ORDER_CONFIRMATION_RESULT_VERSION),
  supplier: invoiceScanSupplierSchema,
  // Our order number as it stood (Er order, Ert ordernr …) and the order it
  // matched among the supplier's open orders.
  purchaseOrderReference: scanField(z.string()),
  purchaseOrderId: scanField(z.string().uuid()),
  // The supplier's own number for the order (Ordernr, Vårt ordernr …).
  supplierOrderNumber: scanField(z.string()),
  confirmationDate: scanField(isoDate),
  // The confirmed delivery date for the whole order; a week ("v. 49") is the
  // Friday of the ISO week.
  deliveryDate: scanField(isoDate),
  rows: z.array(orderConfirmationRowSchema),
  // Swedish sentences: "Leveransveckan 49 tolkades som fredagen 2026-12-04".
  checks: z.array(z.string()),
});
export type OrderConfirmationResult = z.infer<typeof orderConfirmationResultSchema>;

export function emptyOrderConfirmationResult(checks: string[] = []): OrderConfirmationResult {
  const supplier: InvoiceScanSupplier = {
    matchedSupplierId: null,
    matchedBy: null,
    confidence: "low",
    candidates: [],
    name: emptyScanField(),
    orgNumber: emptyScanField(),
    vatNumber: emptyScanField(),
    bankgiro: emptyScanField(),
    plusgiro: emptyScanField(),
    iban: emptyScanField(),
    bic: emptyScanField(),
    address: emptyScanField(),
    postalCode: emptyScanField(),
    city: emptyScanField(),
    country: emptyScanField(),
  };
  const empty = <T>(): ScanField<T> => emptyScanField<T>();
  return {
    version: ORDER_CONFIRMATION_RESULT_VERSION,
    supplier,
    purchaseOrderReference: empty(),
    purchaseOrderId: empty(),
    supplierOrderNumber: empty(),
    confirmationDate: empty(),
    deliveryDate: empty(),
    rows: [],
    checks,
  };
}

// --- Routes ---

export const listOrderConfirmationsQuerySchema = listQuerySchema.extend({
  status: z.enum(ORDER_CONFIRMATION_LIST_STATUSES).default("pending"),
  source: z.enum(ORDER_CONFIRMATION_SOURCES).optional(),
  sort: sortParam(["confirmationNumber", "received", "source", "filename", "supplierName", "orderNumber"]),
});
export type ListOrderConfirmationsQuery = z.infer<typeof listOrderConfirmationsQuerySchema>;

// The card's button: the order the file belongs to (multipart query).
export const uploadOrderConfirmationQuerySchema = z.object({ purchaseOrderId: z.string().uuid().optional() }).strict();
export type UploadOrderConfirmationQuery = z.infer<typeof uploadOrderConfirmationQuerySchema>;

export const interpretOrderConfirmationSchema = z.object({ engine: z.enum(INVOICE_SCAN_ENGINES).default("rules") }).strict();
export type InterpretOrderConfirmationInput = z.infer<typeof interpretOrderConfirmationSchema>;

export const rejectOrderConfirmationSchema = z.object({ reason: z.string().trim().min(1).max(200) }).strict();
export type RejectOrderConfirmationInput = z.infer<typeof rejectOrderConfirmationSchema>;

// Bekräfta ordern: what the reviewer chose. A field left out leaves the
// order as it is; `null` clears (the supplier's number, a confirmed date).
// Quantity and price are in the ROW's unit (as the card's Ändra) and only
// sent for the rows the reviewer chose to change. `confirm` false applies
// the dates without changing the status (an order already confirmed stays).
export const applyOrderConfirmationSchema = z
  .object({
    purchaseOrderId: z.string().uuid(),
    supplierOrderNumber: z
      .string()
      .trim()
      .max(50)
      .transform((value) => (value === "" ? null : value))
      .nullable()
      .optional(),
    confirmedDeliveryDate: businessDateSchema.nullable().optional(),
    rows: z
      .array(
        z
          .object({
            rowId: z.string().uuid(),
            confirmedDeliveryDate: businessDateSchema.nullable().optional(),
            quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
            unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
            // The row's price after the confirmation, also into the order
            // supplier's catalog (the price the row's quantity uses) and the
            // article's standard price in SEK — chosen per row (the user
            // 2026-12-09).
            updateSupplierPrice: z.boolean().optional(),
            updateStandardCost: z.boolean().optional(),
          })
          .strict()
      )
      .max(2000)
      .default([])
      .refine((rows) => new Set(rows.map((r) => r.rowId)).size === rows.length, "A row may be sent once"),
    confirm: z.boolean().default(true),
  })
  .strict();
export type ApplyOrderConfirmationInput = z.infer<typeof applyOrderConfirmationSchema>;
