import { z } from "zod";
import { dimensionFields } from "./dimensions.js";
import { businessDateSchema } from "./business-date.js";
import { materialShortageOverrideSchema } from "./manufacturing.js";
import { listQuerySchema, purchaseOrderStatusListParam, sortParam, statusListParam } from "./list.js";
import { blankSafe, INT4_MAX, LEAD_TIME_DAYS_MAX, numericMax, numericStep } from "./coerce.js";
import { batchDayInputSchema, batchNumberSchema, serialNumbersSchema } from "./stock.js";
import { vatRateSchema } from "./vat.js";
import { paymentReferenceSchema, supplierPaymentDetailsFields } from "./banking.js";
import { partnerDeliveryFields } from "./delivery.js";
import { countryCodeSchema, palletCardRowParam, palletCardSelectionSchema } from "./sales.js";
import { exchangeRateValueSchema } from "./currency.js";
import { documentLanguageSchema } from "./document-language.js";

export const purchaseOrderStatusSchema = z.enum([
  "draft",
  "sent",
  "confirmed",
  "partially_received",
  "received",
  "closed",
  "cancelled",
]);
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>;

// The open orders: header and rows editable, supply in the planning, late
// alerts, Bekräftad av leverantör, Avsändning lego and the order register's
// "open". Skickad (sent, 2026-11-23) is open like Utkast and Bekräftad.
export const PURCHASE_ORDER_OPEN_STATUSES: readonly PurchaseOrderStatus[] = ["draft", "sent", "confirmed", "partially_received"];
// Goods can be received on these: a Skickad order too (goods may come
// without an ordererkännande, and a mailed order could be received before
// 2026-11-23, when the mail made it Bekräftad) — an Utkast has not been
// ordered and is confirmed first.
export const PURCHASE_ORDER_RECEIVABLE_STATUSES: readonly PurchaseOrderStatus[] = ["sent", "confirmed", "partially_received"];

// Bekräftad av leverantör on the IO list (listPurchaseOrders derives it from
// the Bekräftat leveransdatum of the rows still to come): all ⇒ confirmed,
// some ⇒ partial, none ⇒ none. Null once received, closed or cancelled.
export type SupplierConfirmation = "confirmed" | "partial" | "none";

export const listPurchaseOrdersQuerySchema = listQuerySchema.extend({
  // Also "late" (Sen) and "need_late" (Kommer för sent för behovet) — see
  // purchaseOrderStatusListParam in list.ts.
  status: purchaseOrderStatusListParam(purchaseOrderStatusSchema.options),
  // Restricts the list to one supplier's orders (e.g. picking a received
  // order as invoice basis on a supplier invoice).
  supplierId: z.string().uuid().optional(),
  // Legoinköp: "lego" = orders with at least one row linked to a TO operation
  // (moOperationId), "regular" = orders without one.
  kind: z.enum(["lego", "regular"]).optional(),
  // Orders with a row of this article still short of its ordered quantity —
  // the goods receipt's answer to an article scanned before an order is
  // chosen (skanning, #4).
  openArticleId: z.string().uuid().optional(),
  // Översikten's Leveranser/Inleveranser denna vecka: deliveryTo keeps the
  // orders whose Nästa leveransdatum (the list's nextDeliveryDate) is on or
  // before that day (inclusive — late ones too; undated never), and
  // sort=delivery lists them earliest first (then the order number).
  deliveryTo: z.string().date().optional(),
  // Sortering (sortParam): the list's columns; delivery = Nästa leveransdatum.
  sort: sortParam(["orderNumber", "supplierName", "status", "currency", "delivery", "supplierConfirmation", "lastReminder"]),
  // Adds openRowCount (rows still short of their ordered quantity) to each
  // row — an extra correlated subquery, so it's opt-in. NOT z.coerce.boolean()
  // — see listUsersQuerySchema's includeDeleted for the "false" string pitfall.
  // .optional() comes AFTER .transform() here (unlike includeDeleted) so the
  // inferred field stays optional (boolean | undefined) instead of a required
  // boolean — callers that build ListPurchaseOrdersQuery by hand (tests, other
  // modules) don't have to pass it.
  withOpenRows: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
export type ListPurchaseOrdersQuery = z.infer<typeof listPurchaseOrdersQuerySchema>;

// Förfrågan (RFQ) — state machine: draft → sent → answered → ordered,
// cancellable until ordered. Validated in the purchase service.
export const inquiryStatusSchema = z.enum(["draft", "sent", "answered", "ordered", "cancelled"]);
export type InquiryStatus = z.infer<typeof inquiryStatusSchema>;

// Leverantörer: a plain list query plus the sort (also the CSV export's).
export const listSuppliersQuerySchema = listQuerySchema.extend({
  sort: sortParam(["supplierNumber", "name", "city", "currency", "active"]),
});
export type ListSuppliersQuery = z.infer<typeof listSuppliersQuerySchema>;

export const listInquiriesQuerySchema = listQuerySchema.extend({
  status: statusListParam(inquiryStatusSchema.options),
  // Sortering (sortParam): the list's columns.
  sort: sortParam(["inquiryNumber", "supplierName", "status", "expectedDeliveryDate"]),
});
export type ListInquiriesQuery = z.infer<typeof listInquiriesQuerySchema>;

const inquiryRowSchema = z
  .object({
    articleId: z.string().uuid(),
    // quantity/unitPrice are entered in the chosen unit (the article's base
    // unit when unitId is omitted/null) and stored converted to the base unit.
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
    // Left out until the supplier has answered with a price.
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
    unitId: z.string().uuid().nullable().optional(),
    // Lego (subcontract) link — at most one of the two; the service derives
    // the routing operation from the MO operation. A TO operation comes
    // from the behovsberäkning, a bare routing operation from the article
    // card (TO-less price inquiry) or the inquiry card's "Legooperation".
    moOperationId: z.string().uuid().optional(),
    routingOperationId: z.string().uuid().optional(),
    // Ställpris — omitted = defaulted from the operation by the service.
    setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 2))).optional(),
  })
  .refine((r) => !(r.moOperationId && r.routingOperationId), {
    message: "Ange antingen moOperationId eller routingOperationId",
    path: ["routingOperationId"],
  })
  .refine((r) => r.setupPrice === undefined || Boolean(r.moOperationId || r.routingOperationId), {
    message: "setupPrice kräver en legooperation",
    path: ["setupPrice"],
  });

export const createInquirySchema = z.object({
  supplierId: z.string().uuid(),
  expectedDeliveryDate: z.string().date().optional(),
  note: z.string().optional(),
  // "Frakt på vårt konto" — omitted = the supplier's förval.
  freightPaidByUs: z.boolean().optional(),
  rows: z.array(inquiryRowSchema).min(1),
});
export type CreateInquiryInput = z.infer<typeof createInquirySchema>;

export const createInquiryRowSchema = inquiryRowSchema;
export type CreateInquiryRowInput = z.infer<typeof createInquiryRowSchema>;

export const updateInquiryRowSchema = z
  .object({
    // Interpreted in the row's unit (or the newly provided unitId; null
    // switches the row back to the article's base unit).
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    unitId: z.string().uuid().nullable().optional(),
    // Lego rows only (the service rejects it elsewhere); null clears. The
    // operation link itself is fixed after creation, like PO rows.
    setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 2))).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateInquiryRowInput = z.infer<typeof updateInquiryRowSchema>;

// Terms on the inquiry header (snapshotted from the supplier at creation) —
// editable with the same status rule as the rows (not ordered/cancelled).
export const updateInquiryHeaderSchema = z
  .object({
    deliveryTermId: z.string().uuid().nullable().optional(),
    paymentTermId: z.string().uuid().nullable().optional(),
    carrierId: z.string().uuid().nullable().optional(),
    // "Frakt på vårt konto" — carried to the PO on convert, printed on the PDF.
    freightPaidByUs: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateInquiryHeaderInput = z.infer<typeof updateInquiryHeaderSchema>;

export const createSupplierSchema = z.object({
  name: z.string().min(1).max(255),
  // Leverantörsnummer — omitted = allocated from the "supplier" number
  // series. Manually chosen numbers must be unique (409 on duplicates).
  supplierNumber: z.string().trim().min(1).max(50).optional(),
  contactName: z.string().max(255).optional(),
  email: z.string().email().max(255).optional(),
  // E-post för inköpsorder — the recipient of a sent purchase order
  // (omitted = the supplier's E-post).
  purchaseOrderEmail: z.string().email().max(255).optional(),
  phone: z.string().max(50).optional(),
  address: z.string().optional(),
  postalCode: z.string().max(20).optional(),
  city: z.string().max(100).optional(),
  orgNumber: z.string().max(20).optional(),
  vatNumber: z.string().max(30).optional(),
  deliveryTermId: z.string().uuid().optional(),
  paymentTermId: z.string().uuid().optional(),
  carrierId: z.string().uuid().optional(),
  carrierCustomerNumber: z.string().max(50).optional(),
  // Frakt på vårt konto (förval) for new inquiries and purchase orders.
  freightPaidByUsDefault: z.boolean().default(false),
  // Our customer number at this supplier — printed on inquiry/PO.
  ourCustomerNumber: z.string().max(50).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/, "3 stora bokstäver, t.ex. SEK").default("SEK"),
  // Språk (#7): the language of the inquiry and purchase order sent to the
  // supplier (printed live — a supplier document is never archived).
  language: documentLanguageSchema.default("sv"),
  // Momskoder: the supplier's country and its Momskod (förval) for new
  // supplier invoices — a code with direction both/purchase; omitted/null =
  // derived from the country (supplierDefaultVatCode).
  country: countryCodeSchema.default("SE"),
  defaultVatCodeId: z.string().uuid().nullable().optional(),
  // Kostnadsställe (förval) for the supplier's invoices.
  defaultCostCenterId: z.string().uuid().nullable().optional(),
  active: z.boolean().default(true),
  ...supplierPaymentDetailsFields,
  ...partnerDeliveryFields,
});
export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    // Optional but NOT nullable — a supplier always has a number.
    supplierNumber: z.string().trim().min(1).max(50).optional(),
    contactName: z.string().max(255).nullable().optional(),
    email: z.string().email().max(255).nullable().optional(),
    purchaseOrderEmail: z.string().email().max(255).nullable().optional(),
    phone: z.string().max(50).nullable().optional(),
    address: z.string().nullable().optional(),
    postalCode: z.string().max(20).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    orgNumber: z.string().max(20).nullable().optional(),
    vatNumber: z.string().max(30).nullable().optional(),
    deliveryTermId: z.string().uuid().nullable().optional(),
    paymentTermId: z.string().uuid().nullable().optional(),
    carrierId: z.string().uuid().nullable().optional(),
    carrierCustomerNumber: z.string().max(50).nullable().optional(),
    freightPaidByUsDefault: z.boolean().optional(),
    ourCustomerNumber: z.string().max(50).nullable().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/, "3 stora bokst\u00e4ver, t.ex. SEK").optional(),
    // Språk: not nullable — a supplier always has a document language.
    language: documentLanguageSchema.optional(),
    // Not nullable — a supplier always has a country.
    country: countryCodeSchema.optional(),
    defaultVatCodeId: z.string().uuid().nullable().optional(),
    defaultCostCenterId: z.string().uuid().nullable().optional(),
    active: z.boolean().optional(),
    ...supplierPaymentDetailsFields,
    ...partnerDeliveryFields,
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

// Leverantörens ordernummer (0238): the supplier's own number for the order,
// from its order confirmation — printed as Ert ordernummer on the PO
// document. Trimmed; blank is stored as none (null).
const supplierOrderNumberSchema = z
  .string()
  .trim()
  .max(50)
  .transform((value) => (value === "" ? null : value));

// Header only — rows are added separately via createPurchaseOrderRowSchema,
// mirroring the article/BOM pattern (create article, then add BOM rows).
// No `currency` here — it's always snapshotted from the supplier, never
// chosen per order. `exchangeRate` (SEK per 1 unit of the currency) is
// optional: omitted = today's rate from Riksbanken / Valutakurser, looked up
// by the service; a SEK order only accepts 1.
export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().uuid(),
  expectedDeliveryDate: z.string().date().optional(),
  note: z.string().optional(),
  exchangeRate: blankSafe(z.coerce.number().min(numericStep(6)).max(numericMax(12, 6))).optional(),
  // Er referens (the supplier's contact) / Vår referens (our buyer) —
  // printed on the PO document when set. Er referens omitted = the name of
  // the supplier's huvudkontakt; "" is an explicit "none".
  yourReference: z.string().max(100).optional(),
  ourReference: z.string().max(100).optional(),
  supplierOrderNumber: supplierOrderNumberSchema.optional(),
  // "Frakt på vårt konto" — omitted = the supplier's förval.
  freightPaidByUs: z.boolean().optional(),
  // Projekt (kostnadsställen och projekt): follows into the supplier invoice.
  projectId: z.string().uuid().nullable().optional(),
  // Avvikelser: the deviation this document is created for (Skapa
  // kreditfaktura/ersättningsorder/inköpsorder/tillverkningsorder) — linked in
  // deviation_links in the document's own create transaction; needs Kvalitet.
  deviationId: z.string().uuid().optional(),
});
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

// Byt leverantör på en inköpsorder (draft/confirmed, nothing received,
// dispatched or invoiced). The preview answers what the change would do;
// the change itself sends back what the user saw (`expected`: the new
// currency and rate and every row's new price, base unit) and is refused
// with 409 + the fresh preview when that no longer holds. `exchangeRate` is
// the typed rate when today's is missing (as on a new order); it is only
// read when the order changes currency.
export const changePurchaseOrderSupplierPreviewSchema = z
  .object({
    supplierId: z.string().uuid(),
    exchangeRate: blankSafe(z.coerce.number().min(numericStep(6)).max(numericMax(12, 6))).optional(),
  })
  .strict();
export type ChangePurchaseOrderSupplierPreviewInput = z.infer<typeof changePurchaseOrderSupplierPreviewSchema>;

export const changePurchaseOrderSupplierSchema = z
  .object({
    supplierId: z.string().uuid(),
    exchangeRate: blankSafe(z.coerce.number().min(numericStep(6)).max(numericMax(12, 6))).optional(),
    expected: z
      .object({
        // The supplier the order had when the preview was made.
        supplierId: z.string().uuid(),
        currency: z.string().length(3),
        exchangeRate: blankSafe(z.coerce.number().min(numericStep(6)).max(numericMax(12, 6))),
        rows: z
          .array(
            z
              .object({
                rowId: z.string().uuid(),
                unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))),
                setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 2))).nullable(),
              })
              .strict()
          )
          .max(2000),
      })
      .strict(),
  })
  .strict();
export type ChangePurchaseOrderSupplierInput = z.infer<typeof changePurchaseOrderSupplierSchema>;

// Where a row's price after the change comes from: the new supplier's
// catalog (staffel included), the old price converted to the new currency
// at the same value in kronor, or the old price as it was.
export type SupplierChangePriceOrigin = "catalog" | "converted" | "unchanged";

export type SupplierChangeBlockerCode =
  | "invalid-status-transition"
  | "purchase-order-has-receipts"
  | "purchase-order-has-dispatches"
  | "purchase-order-has-supplier-invoices"
  | "purchase-order-has-deviations";

export interface SupplierChangePreview {
  orderId: string;
  orderNumber: string;
  status: PurchaseOrderStatus;
  // A Skickad or Bekräftad order goes back to Utkast — the old supplier must be told.
  revertsToDraft: boolean;
  // Bekräftat leveransdatum was the old supplier's promise: the order's and
  // the rows' are cleared by the change. True when there is one to clear;
  // `confirmedDeliveryDate` (here and per row) is what is cleared.
  clearsConfirmedDates: boolean;
  confirmedDeliveryDate: string | null;
  // Leverantörens ordernummer was the old supplier's number: cleared by the
  // change. What is cleared (null = none). Not compared with `expected`.
  supplierOrderNumber: string | null;
  from: { supplierId: string; supplierName: string; currency: string; exchangeRate: number };
  to: { supplierId: string; supplierName: string; currency: string; exchangeRate: number };
  // What the order takes from the new supplier, as a new order would.
  terms: {
    deliveryTerm: string | null;
    paymentTerm: string | null;
    carrier: string | null;
    freightPaidByUs: boolean;
    yourReference: string | null;
  };
  // Why the supplier cannot be changed (Swedish text); empty = allowed.
  blockers: { code: SupplierChangeBlockerCode; message: string }[];
  // Prices in the article's base unit, like the row's own columns.
  rows: {
    rowId: string;
    articleId: string;
    articleNumber: string;
    articleName: string;
    quantity: number;
    unitCode: string;
    unitFactor: number | null;
    lego: boolean;
    confirmedDeliveryDate: string | null;
    before: { unitPrice: number; setupPrice: number | null };
    after: { unitPrice: number; setupPrice: number | null };
    origin: SupplierChangePriceOrigin;
    // No catalog price at the new supplier — the price needs a look.
    review: boolean;
    // Lego: the TO operation still names another supplier (not changed here).
    operationSupplierDiffers: boolean;
  }[];
}

// quantity/unitPrice are entered in the chosen unit (base unit when unitId
// is omitted/null) and stored converted to the article's base unit.
// `bumpRevision: false` saves without bumping the order's revision — the
// UI asks on every save; omitted means bump (external callers unchanged).
export const createPurchaseOrderRowSchema = z.object({
  articleId: z.string().uuid(),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
  unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))),
  unitId: z.string().uuid().nullable().optional(),
  bumpRevision: z.boolean().optional(),
  // Lego (subcontract) row: the MO operation this row buys. Receiving the
  // row auto-reports the operation. setupPrice (ställpris) is added ONCE to
  // the row amount: qty × unitPrice + setupPrice.
  moOperationId: z.string().uuid().nullable().optional(),
  setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 2))).nullable().optional(),
  // Önskat leveransdatum for this row; omitted/null = the order's date.
  expectedDeliveryDate: z.string().date().nullable().optional(),
  // Bekräftat leveransdatum for this row; omitted/null = the order's.
  confirmedDeliveryDate: businessDateSchema.nullable().optional(),
});
export type CreatePurchaseOrderRowInput = z.infer<typeof createPurchaseOrderRowSchema>;

// Rows stay editable until the order is fully received/closed — the
// repository additionally guards quantity against what's already received.
export const updatePurchaseOrderRowSchema = z
  .object({
    // Interpreted in the row's unit (or the newly provided unitId; null
    // switches the row back to the article's base unit).
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
    unitId: z.string().uuid().nullable().optional(),
    bumpRevision: z.boolean().optional(),
    // Nullable so a lego row's setup price can be cleared. The operation
    // link itself (moOperationId) is set at creation and not editable here.
    setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 2))).nullable().optional(),
    // null clears the row's own date (the row follows the order again).
    expectedDeliveryDate: z.string().date().nullable().optional(),
    confirmedDeliveryDate: businessDateSchema.nullable().optional(),
  })
  .refine(
    (data) => Object.keys(data).some((key) => key !== "bumpRevision"),
    "At least one field must be provided"
  );
export type UpdatePurchaseOrderRowInput = z.infer<typeof updatePurchaseOrderRowSchema>;

// Leveransadress on the purchase order (avsändning lego): where the
// supplier ships — e.g. a subcontractor delivering straight to our customer.
// Stored as a snapshot on the order (no FK to the customer's address). Null
// on the order = the company's own address. Same field shapes as the
// customer's delivery addresses; the name is the printed label.
export const purchaseOrderDeliveryAddressSchema = z.object({
  name: z.string().trim().min(1).max(255),
  address: z.string().trim().min(1),
  postalCode: z.string().trim().max(20).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  country: countryCodeSchema.default("SE"),
});
export type PurchaseOrderDeliveryAddressInput = z.infer<typeof purchaseOrderDeliveryAddressSchema>;

// PO header fields — editable with the same status rule as the rows
// (draft/confirmed/partially_received). The currency stays locked to the
// snapshot taken from the supplier at creation.
export const updatePurchaseOrderHeaderSchema = z
  .object({
    expectedDeliveryDate: z.string().date().nullable().optional(),
    // Bekräftat leveransdatum — every row without its own inherits it.
    confirmedDeliveryDate: businessDateSchema.nullable().optional(),
    // true with a confirmedDeliveryDate: the rows still to come drop their
    // own confirmed date and follow the order's (the card asks; 2026-11-22).
    // Ignored without a date. Received rows keep theirs.
    rowsFollowConfirmed: z.boolean().optional(),
    note: z.string().nullable().optional(),
    // Not nullable — an order always has an exchange rate.
    exchangeRate: blankSafe(z.coerce.number().min(numericStep(6)).max(numericMax(12, 6))).optional(),
    yourReference: z.string().max(100).nullable().optional(),
    ourReference: z.string().max(100).nullable().optional(),
    supplierOrderNumber: supplierOrderNumberSchema.nullable().optional(),
    deliveryTermId: z.string().uuid().nullable().optional(),
    paymentTermId: z.string().uuid().nullable().optional(),
    carrierId: z.string().uuid().nullable().optional(),
    // "Frakt på vårt konto" — prints our carrier customer number on the PO.
    freightPaidByUs: z.boolean().optional(),
    projectId: z.string().uuid().nullable().optional(),
    // Leveransadress (avsändning lego): a snapshot on the order — null
    // clears it (the company's address again); omitted leaves it as is.
    deliveryAddress: purchaseOrderDeliveryAddressSchema.nullable().optional(),
    bumpRevision: z.boolean().optional(),
  })
  .refine(
    (data) => Object.keys(data).some((key) => key !== "bumpRevision" && key !== "rowsFollowConfirmed"),
    "At least one field must be provided"
  );
export type UpdatePurchaseOrderHeaderInput = z.infer<typeof updatePurchaseOrderHeaderSchema>;

// --- Avsändning till legoleverantör (dispatch of goods to a subcontractor) ---

// One dispatch: the lego rows sent (quantity in the ROW's unit like a goods
// receipt, stored in base unit) with their parcel counts. Duplicated rowIds
// are refused here, an empty list too; more than ordered is allowed (the
// web warns). Only lego rows (moOperationId) can be dispatched — the service
// answers 400 for others.
export const createPurchaseDispatchSchema = z.object({
  rows: z
    .array(
      z.object({
        rowId: z.string().uuid(),
        // At least one unit at the column's 4 decimals — a smaller positive
        // number would round to 0 and fall on the CHECK.
        quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
        parcels: blankSafe(z.coerce.number().int().min(1).max(INT4_MAX)).default(1),
      })
    )
    .min(1)
    .refine((rows) => new Set(rows.map((r) => r.rowId)).size === rows.length, "Each row may be dispatched once per dispatch"),
  note: z.string().max(500).nullable().optional(),
});
export type CreatePurchaseDispatchInput = z.infer<typeof createPurchaseDispatchSchema>;

// Pallkort till legoleverantör (GET /purchase-orders/:id/dispatches/
// :dispatchId/pallet-card): the same `row=<dispatchRowId>:<antal>,<antal>`
// shape as the delivery's card (deliveryPalletCardQuerySchema) — one card
// per listed quantity, an empty list skips the row, omitted = every row
// with the dispatched quantity as one card per parcel.
export const dispatchPalletCardRowSchema = z.object({
  dispatchRowId: z.string().uuid(),
  quantities: z.array(z.coerce.number().positive().max(numericMax(14, 4))).max(50),
});
export type DispatchPalletCardRow = z.infer<typeof dispatchPalletCardRowSchema>;

export const dispatchPalletCardQuerySchema = z.object({
  row: palletCardSelectionSchema(palletCardRowParam("dispatchRowId").pipe(dispatchPalletCardRowSchema)),
});
export type DispatchPalletCardQuery = z.infer<typeof dispatchPalletCardQuerySchema>;

// Pallkort INLEVERANS (POST /purchase-orders/:id/receipts/pallet-card): one
// entry per received row — `receiptIds` is one receipt, or the serial
// receipts of one receive call (one per styck, all on the same row) — and one
// card per listed kolli quantity, in the row's unit. A body rather than the
// other cards' `?row=` query: a serial entry can carry up to 1 000 ids. The
// kolli are never checked against the received total (as the other cards).
export const receiptPalletCardSchema = z.object({
  cards: z
    .array(
      z.object({
        receiptIds: z.array(z.string().uuid()).min(1).max(1000),
        quantities: z.array(blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4)))).min(1).max(50),
      })
    )
    .min(1)
    .max(200),
});
export type ReceiptPalletCardInput = z.infer<typeof receiptPalletCardSchema>;

// Manual status override — any status, any direction, no transition guard.
// Bypasses the state machine on purpose (Monitor-style); never books stock.
export const setPurchaseOrderStatusSchema = z.object({
  status: purchaseOrderStatusSchema,
});
export type SetPurchaseOrderStatusInput = z.infer<typeof setPurchaseOrderStatusSchema>;

export const receiveGoodsSchema = z.object({
  locationId: z.string().uuid().optional(),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
  // Batch (#8): the supplier's batch number on a batchstyrd article's row;
  // left out or "" = the IO number. A row split over several batches is
  // one receipt per batch (each its own kvitto, undone on its own).
  batchNumber: batchNumberSchema,
  // Utgångsdatum (etapp 2) of the batch the goods are booked in (the named
  // one, or the IO number's): the supplier's date, the batch's last usable
  // day. Left out or "" = none — the server never computes one for bought
  // goods. A batch that already has ANOTHER date is refused (409
  // batch-expiry-mismatch); one without gets it. Only on a spårad article.
  expiresOn: batchDayInputSchema,
  // Serienummer (0215): a serienummerstyrd article (numbers created vid
  // inleverans) takes ONE number per styck in the base unit, scanned or
  // typed, and nothing is received without all of them (400
  // serial-numbers-required / serial-count-mismatch; a number already in
  // stock 409 serial-already-in-stock). Each styck becomes its own kvitto.
  // Refused on any other article (400 article-not-serial-tracked).
  serialNumbers: serialNumbersSchema.optional(),
  // Materialbrist: a lego row's receipt reports the TO operation, which
  // draws its linked material — report anyway after a 409 material-shortage
  // in mode "warn" (see materialShortageOverrideSchema in manufacturing.ts).
  allowMaterialShortage: materialShortageOverrideSchema,
  // Bokför per (#19): the Stockholm day the goods arrived — the stock row is
  // valued at that day's end and the receipt counts as received then
  // (leveransprecision, the receipt logs). Left out or today = now; a later
  // day 400 stock-backdate-in-future; a lego row (it reports the TO
  // operation) 400 purchase-receipt-backdate-lego; a closed year, a locked
  // period or a count/saldoimport on the place that day or later 409
  // stock-backdate-refused.
  receivedOn: businessDateSchema.optional(),
});
export type ReceiveGoodsInput = z.infer<typeof receiveGoodsSchema>;

// --- Article supplier catalog (leverantörskatalog per artikel) ---
// A purchased article can list several suppliers, each with the supplier's own
// article number, price and lead time, and at most one huvudleverantör.
const currencyField = z.string().regex(/^[A-Z]{3}$/, "3 stora bokstäver, t.ex. SEK");

// Stafflade priser: a break is an absolute price valid from its quantity.
// Quantity 1 is the row's own `price` (grundpriset), so a break must start
// above 1 — the DB CHECK says the same. The whole set is sent at once and
// REPLACES the stored set (`[]` clears it), so duplicates are caught here
// rather than by the unique constraint.
export const supplierPriceBreakSchema = z.object({
  fromQuantity: blankSafe(z.coerce.number().gt(1, "Från antal måste vara större än 1").max(numericMax(14, 4))),
  price: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))),
});
export type SupplierPriceBreakInput = z.infer<typeof supplierPriceBreakSchema>;

// The most staffel steps one catalog row may carry. Webbspegel in
// apps/web/lib/supplierPriceBreaks.ts (guarded by supplier-price.test.ts).
export const SUPPLIER_PRICE_BREAKS_MAX = 50;

const priceBreaksField = z
  .array(supplierPriceBreakSchema)
  .max(SUPPLIER_PRICE_BREAKS_MAX)
  .superRefine((rows, ctx) => {
    const seen = new Set<number>();
    rows.forEach((row, index) => {
      if (seen.has(row.fromQuantity)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "fromQuantity"], message: "Från antal måste vara unikt" });
      }
      seen.add(row.fromQuantity);
    });
  });

export const createArticleSupplierSchema = z.object({
  supplierId: z.string().uuid(),
  supplierArticleNumber: z.string().max(100).optional(),
  price: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  currency: currencyField.default("SEK"),
  leadTimeDays: blankSafe(z.coerce.number().int().nonnegative().max(LEAD_TIME_DAYS_MAX)).optional(),
  isPrimary: z.boolean().default(false),
  priceBreaks: priceBreaksField.optional(),
});
export type CreateArticleSupplierInput = z.infer<typeof createArticleSupplierSchema>;

// The supplier link itself is fixed after creation (change = remove + add) —
// only the catalog details are editable.
export const updateArticleSupplierSchema = z
  .object({
    supplierArticleNumber: z.string().max(100).nullable().optional(),
    price: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    currency: currencyField.optional(),
    leadTimeDays: blankSafe(z.coerce.number().int().nonnegative().max(LEAD_TIME_DAYS_MAX)).nullable().optional(),
    isPrimary: z.boolean().optional(),
    priceBreaks: priceBreaksField.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateArticleSupplierInput = z.infer<typeof updateArticleSupplierSchema>;

// GET /supplier-price-quote — the catalog price of ONE supplier for an
// article at a quantity (base unit), for the purchase order card's à-pris
// prefill. Mirrors the sales side's /price-quote.
export const supplierPriceQuoteQuerySchema = z.object({
  supplierId: z.string().uuid(),
  articleId: z.string().uuid(),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
});
export type SupplierPriceQuoteQuery = z.infer<typeof supplierPriceQuoteQuerySchema>;

export interface SupplierPriceQuote {
  articleNumber: string;
  // null = the supplier has no catalog row / no price for the article.
  price: { unitPrice: number; currency: string; fromQuantity: number; source: "break" | "base" } | null;
}

// --- Supplier invoices (leverantörsfaktura / AP) ---
// State machine: draft → approved → paid, cancellable from draft/approved.
// Validated in the supplier-invoice service.
export const supplierInvoiceStatusSchema = z.enum(["draft", "approved", "paid", "cancelled"]);
export type SupplierInvoiceStatus = z.infer<typeof supplierInvoiceStatusSchema>;

// Betalningsläge (2026-12-08, användaren: registrera, betala och rapportera
// betald "känns inte intuitivt"): where the invoice stands on its way to
// Betald — derived at read time from the status and its live payment-file
// row (pending = in a draft file, exported = sent to the bank), never stored.
// THE rule is supplierInvoiceStageSql (purchase/repository/
// supplier-invoice-stage.ts), read by the list, its filter and the card.
export const supplierInvoiceStageSchema = z.enum(["draft", "to_pay", "in_batch", "at_bank", "paid", "cancelled"]);
export type SupplierInvoiceStage = z.infer<typeof supplierInvoiceStageSchema>;

export const listSupplierInvoicesQuerySchema = listQuerySchema.extend({
  status: statusListParam(supplierInvoiceStatusSchema.options),
  // The list's tabs (Att godkänna, Att betala …): a comma list of stages.
  stage: statusListParam(supplierInvoiceStageSchema.options),
  sort: sortParam([
    "registrationNumber",
    "invoiceNumber",
    "supplierName",
    "invoiceDate",
    "dueDate",
    "status",
    "grossAmount",
    "openAmount",
    "verificationDisplayNumber",
  ]),
  supplierId: z.string().uuid().optional(),
  // Restricts the list to invoices with a row for this article (article card).
  articleId: z.string().uuid().optional(),
});
export type ListSupplierInvoicesQuery = z.infer<typeof listSupplierInvoicesQuerySchema>;

// Row amounts (lineAmount/vatAmount) are computed in the service from
// quantity × unitPrice (and vatRate) — never sent by the client — so a row
// can never contradict itself. Header net/vat/gross come straight from the
// physical invoice and stay authoritative.
const supplierInvoiceRowInputSchema = z.object({
  // Null on freight/fee/rounding lines.
  articleId: z.string().uuid().nullable().optional(),
  // Optional PO row to match this line against (price/quantity deviation).
  purchaseOrderRowId: z.string().uuid().nullable().optional(),
  description: z.string().min(1).max(255),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).default(1),
  // Signed — a credit line can be negative.
  unitPrice: blankSafe(z.coerce.number().min(-numericMax(14, 4)).max(numericMax(14, 4))),
  // Enum-locked to the Swedish set since B5 (was free 0-100) — same
  // vatRateSchema as the sales side. Informational only since the momskoder:
  // the row's VAT is never posted (header is authoritative).
  vatRate: vatRateSchema.optional(),
  // Momskod for this row (direction both/purchase); omitted/null = the
  // invoice's own code.
  vatCodeId: z.string().uuid().nullable().optional(),
  // Kostnadsställen och projekt: the row's own; omitted on a new row = the
  // article group's Kostnadsställe (förval), null = follows the header.
  ...dimensionFields,
});
export const createSupplierInvoiceRowSchema = supplierInvoiceRowInputSchema;
export type CreateSupplierInvoiceRowInput = z.infer<typeof createSupplierInvoiceRowSchema>;

export const updateSupplierInvoiceRowSchema = z
  .object({
    articleId: z.string().uuid().nullable().optional(),
    purchaseOrderRowId: z.string().uuid().nullable().optional(),
    description: z.string().min(1).max(255).optional(),
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    unitPrice: blankSafe(z.coerce.number().min(-numericMax(14, 4)).max(numericMax(14, 4))).optional(),
    vatRate: vatRateSchema.nullable().optional(),
    // null = back to following the invoice's code.
    vatCodeId: z.string().uuid().nullable().optional(),
    ...dimensionFields,
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateSupplierInvoiceRowInput = z.infer<typeof updateSupplierInvoiceRowSchema>;

export const createSupplierInvoiceSchema = z.object({
  supplierId: z.string().uuid(),
  invoiceNumber: z.string().min(1).max(50),
  purchaseOrderId: z.string().uuid().nullable().optional(),
  invoiceDate: z.string().date(),
  dueDate: z.string().date().nullable().optional(),
  netAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).default(0),
  vatAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).default(0),
  grossAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).default(0),
  note: z.string().nullable().optional(),
  paymentReference: paymentReferenceSchema.nullable().optional(),
  // Momskod (direction both/purchase) for every row without a code of its
  // own and the remainder; omitted = the supplier's Momskod (förval), else
  // derived from the supplier's country.
  vatCodeId: z.string().uuid().optional(),
  // Valuta: SEK per 1 unit of the invoice's currency (the supplier's). Omitted
  // = looked up for the invoice date (Riksbanken / Valutakurser), with the
  // linked purchase order's rate as the fallback; for a SEK invoice only 1
  // is accepted.
  exchangeRate: exchangeRateValueSchema.optional(),
  // Kostnadsställen och projekt (header = the rows' default): omitted = the
  // supplier's Kostnadsställe (förval) and the linked purchase order's
  // project; null = none.
  ...dimensionFields,
  rows: z.array(supplierInvoiceRowInputSchema).default([]),
});
export type CreateSupplierInvoiceInput = z.infer<typeof createSupplierInvoiceSchema>;

// supplierId = the supplier the invoice is paid to (draft only). The rows'
// PO matching is left as it is, so an invoice from another supplier than the
// one the goods were ordered from (a factoring company, a parent company)
// still reconciles against the purchase order.
export const updateSupplierInvoiceHeaderSchema = z
  .object({
    supplierId: z.string().uuid().optional(),
    invoiceNumber: z.string().min(1).max(50).optional(),
    purchaseOrderId: z.string().uuid().nullable().optional(),
    invoiceDate: z.string().date().optional(),
    dueDate: z.string().date().nullable().optional(),
    netAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).optional(),
    vatAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).optional(),
    grossAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).optional(),
    note: z.string().nullable().optional(),
    paymentReference: paymentReferenceSchema.nullable().optional(),
    vatCodeId: z.string().uuid().optional(),
    // Valuta (draft only): a number is a rate typed on the invoice (source
    // manual); null goes back to the automatic rate — looked up for the
    // invoice date, and when there is none the invoice is "kurs saknas"
    // (no source, no error). Left out, the rate is looked up again when the
    // currency changes (byte av leverantör), when the invoice date changes
    // and the rate was not typed, and whenever the rate is missing —
    // whichever field the PATCH changes.
    exchangeRate: exchangeRateValueSchema.nullable().optional(),
    ...dimensionFields,
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateSupplierInvoiceHeaderInput = z.infer<typeof updateSupplierInvoiceHeaderSchema>;

// --- Leverantörsreskontra (B4): open items and payments ---

// Open items = approved supplier invoices/credit notes with a non-zero open
// amount. NOT z.coerce.boolean() for overdueOnly — that turns the string
// "false" into true (same pitfall as the kontoplan's includeInactive query
// param).
export const listOpenSupplierInvoicesQuerySchema = listQuerySchema.extend({
  supplierId: z.string().uuid().optional(),
  sort: sortParam(["registrationNumber", "supplierName", "dueDate", "grossAmount", "openAmount", "openAmountSek", "paymentBatch"]),
  overdueOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});
export type ListOpenSupplierInvoicesQuery = z.infer<typeof listOpenSupplierInvoicesQuerySchema>;

export const listSupplierPaymentsQuerySchema = listQuerySchema.extend({
  supplierId: z.string().uuid().optional(),
  sort: sortParam(["paymentNumber", "paymentDate", "supplierName", "amount", "amountSek", "bankAccountNumber", "verificationDisplayNumber", "status"]),
});
export type ListSupplierPaymentsQuery = z.infer<typeof listSupplierPaymentsQuerySchema>;

// One settled open item. appliedAmount is the CASH part applied to it —
// positive settles a debit invoice (pengar UT), negative settles a credit
// invoice (kvittning). The write-off is NEVER client-supplied: the service
// derives it from the invoice's open amount and the tolerance setting.
const supplierPaymentRowInputSchema = z.object({
  supplierInvoiceId: z.string().uuid(),
  appliedAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))),
});

// amount is the BANK part (0 = pure kvittning) and must equal Σ appliedAmount —
// checked in the service, where the message can name both figures. No OCR:
// supplier invoices are matched manually via supplierInvoiceId, not parsed
// from a betalningsreferens.
//
// Valuta: amount and the rows are in the invoices' currency (one payment
// never mixes currencies — 400 payment-mixed-currencies). For a payment in
// another currency than SEK, amountSek is the SEK amount that actually left
// the bank account (required unless amount is 0) and bankFeeSek the bank's
// fee in SEK (default 0); the difference to the SEK the payment releases is
// booked as kursvinst/kursförlust. For a SEK payment amountSek may only
// repeat amount and bankFeeSek only be 0 (400 supplier-payment-amount-sek).
export const createSupplierPaymentSchema = z.object({
  supplierId: z.string().uuid(),
  paymentDate: z.string().date(),
  // The betalkonto, chosen per payment from the ACTIVE chart of accounts
  // (/account-options); the posting validates that it exists and is active.
  bankAccountNumber: z.string().regex(/^[0-9]{4}$/),
  amount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))),
  amountSek: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).optional(),
  bankFeeSek: blankSafe(z.coerce.number().min(0).max(numericMax(14, 2))).optional(),
  note: z.string().nullable().optional(),
  rows: z.array(supplierPaymentRowInputSchema).min(1),
});
export type SupplierPaymentInput = z.infer<typeof createSupplierPaymentSchema>;

// --- Per-article purchase logs (read-only, keyed by articleId) ---
export const listGoodsReceiptsQuerySchema = listQuerySchema.extend({
  articleId: z.string().uuid(),
});
export type ListGoodsReceiptsQuery = z.infer<typeof listGoodsReceiptsQuerySchema>;

export const listPriceHistoryQuerySchema = listQuerySchema.extend({
  articleId: z.string().uuid(),
});
export type ListPriceHistoryQuery = z.infer<typeof listPriceHistoryQuerySchema>;

// Fakturaunderlag: received purchase orders awaiting a supplier invoice.
// `invoiced` filters on a linked non-cancelled supplier invoice — omitted
// defaults to "uninvoiced" (the worklist).
export const listPurchaseInvoiceBasisQuerySchema = listQuerySchema.extend({
  supplierId: z.string().uuid().optional(),
  sort: sortParam(["orderNumber", "supplierName", "receivedAt", "receivedValue", "invoiceRegistrationNumber"]),
  invoiced: z.enum(["invoiced", "uninvoiced", "all"]).optional(),
});
export type ListPurchaseInvoiceBasisQuery = z.infer<typeof listPurchaseInvoiceBasisQuerySchema>;
