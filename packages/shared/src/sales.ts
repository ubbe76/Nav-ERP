import { z } from "zod";
import { dimensionFields } from "./dimensions.js";
import { vatRateSchema } from "./vat.js";
import { listQuerySchema, salesOrderStatusListParam, sortParam, statusListParam } from "./list.js";
import { configuratorSelectionSchema, orderRowConfigurationInputSchema } from "./configurator.js";

import { blankSafe, numericMax, numericStep } from "./coerce.js";
import { batchChoiceSchema, serialChoiceSchema, serialNumbersSchema, SERIAL_NUMBERS_MAX } from "./stock.js";
import { round2, round4 } from "./money.js";
import { businessDateSchema } from "./business-date.js";
import { partnerDeliveryFields } from "./delivery.js";
import { palletCardCodeSchema } from "./system.js";
import { invoiceDeliverySchema, peppolIdFieldSchema } from "./einvoice.js";
import { currencyCodeSchema, exchangeRateValueSchema } from "./currency.js";
import { documentLanguageSchema } from "./document-language.js";
import { markupPercentSchema, type CalculatedPriceUnavailable } from "./costing.js";

// "lost" (Förlorad): a quote the customer did not take — closed like
// cancelled (no edits, no documents), reopenable to quote.
// "ordered" (Order, migration 0211): a quote that Skapa kundorder has made
// at least one order from. The quote itself stays — still a quote, still
// editable, and it can give more orders — but the status is final: no
// Förlorad, Makulera, Öppna igen, Bekräfta or manual status from it.
export const salesOrderStatusSchema = z.enum([
  "quote",
  "confirmed",
  "in_production",
  "delivered",
  "invoiced",
  "cancelled",
  "lost",
  "ordered",
]);
export type SalesOrderStatus = z.infer<typeof salesOrderStatusSchema>;

// The statuses of a LIVE quote: editable like a quote, printable and
// mailable as one, and the ones Skapa kundorder accepts. Everything that
// asks "is this an open quote" EXCEPT the follow-up (Utgången, Offerter att
// följa upp), which is status quote only — an ordered quote never expires.
export const LIVE_QUOTE_STATUSES = ["quote", "ordered"] as const satisfies readonly SalesOrderStatus[];
export function isLiveQuoteStatus(status: string): boolean {
  return (LIVE_QUOTE_STATUSES as readonly string[]).includes(status);
}

// The statuses in which a sales_orders row can be changed (header and rows):
// a live quote, or an order not yet fully delivered. A whitelist — the one
// list behind every edit guard in the sales module and the freight on a quote.
export const SALES_ORDER_EDITABLE_STATUSES = [
  "quote",
  "ordered",
  "confirmed",
  "in_production",
] as const satisfies readonly SalesOrderStatus[];
export function isSalesOrderEditableStatus(status: string): boolean {
  return (SALES_ORDER_EDITABLE_STATUSES as readonly string[]).includes(status);
}

// The statuses in which a kundorder can be delivered (and a delivery undone
// while rows remain): Bekräftad and Under tillverkning (the user's choice
// 2026-11-29 — an order of purchased articles is delivered straight from
// Bekräftad, a partial delivery keeps the status). A whitelist.
export const SALES_ORDER_DELIVERABLE_STATUSES = ["confirmed", "in_production"] as const satisfies readonly SalesOrderStatus[];
export function isSalesOrderDeliverableStatus(status: string): boolean {
  return (SALES_ORDER_DELIVERABLE_STATUSES as readonly string[]).includes(status);
}

// Offerter (migration 0138): quotes and orders share sales_orders, and which
// one a row is gets DERIVED, never stored. A quote is status quote/lost/
// ordered (a quote that gave an order is still the quote), or a
// cancelled row that still carries its own OF- number (cancelled as a quote).
// Everything else is an order — including older quotes cancelled with a KO-
// number (accepted). Mirrored by apps/web/lib and by the sales repository's
// SQL expression (documentKindSql).
export const salesDocumentKindSchema = z.enum(["quote", "order"]);
export type SalesDocumentKind = z.infer<typeof salesDocumentKindSchema>;

export function salesDocumentKind(order: {
  status: SalesOrderStatus;
  orderNumber: string;
  quoteNumber: string | null;
}): SalesDocumentKind {
  if (order.status === "quote" || order.status === "lost" || order.status === "ordered") return "quote";
  if (order.status === "cancelled" && order.quoteNumber !== null && order.orderNumber === order.quoteNumber) {
    return "quote";
  }
  return "order";
}

export const listSalesOrdersQuerySchema = listQuerySchema.extend({
  // Also "late" (Sen) and "delivery_risk" (Leverans i fara) — see
  // salesOrderStatusListParam in list.ts.
  status: salesOrderStatusListParam(salesOrderStatusSchema.options),
  // Offerter vs Kundorder — filters on the derived document kind; the
  // status filter still applies on top.
  kind: salesDocumentKindSchema.optional(),
  // Översikten's Leveranser/Inleveranser denna vecka: deliveryTo keeps the
  // orders whose Nästa leveransdatum (the list's nextDeliveryDate) is on or
  // before that day (inclusive — late ones too; undated never), and
  // sort=delivery lists them earliest first (then the order number).
  deliveryTo: z.string().date().optional(),
  // Sortering (sortParam): the list's columns; delivery = Nästa leveransdatum
  // (Översikten's cards use sort=delivery), displayNumber = what Offert shows
  // (the OF- number once there is one).
  sort: sortParam(["orderNumber", "displayNumber", "customerName", "status", "currency", "delivery", "quoteValidUntil"]),
  // Adds openRowCount (rows still short of their ordered quantity) to each
  // row — an extra correlated subquery, so it's opt-in. Mirrors
  // listPurchaseOrdersQuerySchema's withOpenRows (see its comment for the
  // "true"/"false" string rationale — NOT z.coerce.boolean()).
  withOpenRows: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  // Leveransläget on the rows (deliveryOutlook) — opt-in like the article
  // register's withAbc: the outlook pegs the page's open orders at every
  // read, and this list is also every order picker's `?limit=1000` fetch.
  // Only the kundorder list (page, split list and its export) asks for it;
  // without it deliveryOutlook is null and nothing is computed. The filter
  // status=delivery_risk works either way (it needs the ids, not the mark).
  withOutlook: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
export type ListSalesOrdersQuery = z.infer<typeof listSalesOrdersQuerySchema>;

// Leveransläget on a kundorder list row (GET /sales-orders, derived at the
// read like the card's): the order's worst row and whether the order is
// Leverans i fara (Sen, Saknar täckning or Halvfabrikat sent). null on the
// row = no outlook (a quote, a delivered order, an order without rows that
// are a demand) — or a list read without withOutlook=true. No prices.
export const SALES_ORDER_OUTLOOK_STATUSES = ["on_time", "late", "undated", "uncovered"] as const;
export type SalesOrderOutlookStatus = (typeof SALES_ORDER_OUTLOOK_STATUSES)[number];
export interface SalesOrderListOutlook {
  status: SalesOrderOutlookStatus;
  daysLate: number; // working days, the largest among the rows; 0 unless late
  atRisk: boolean;
  // Why an order that is neither Sen nor Saknar täckning is at risk — the
  // worst cause below its rows (KO → TO → inköp etapp 4); null otherwise.
  riskCause: SalesOrderRiskCause | null;
}
// Worst first: material nothing covers, a halvfabrikat late, an inköp late.
export const SALES_ORDER_RISK_CAUSES = ["material_missing", "component_late", "material_late"] as const;
export type SalesOrderRiskCause = (typeof SALES_ORDER_RISK_CAUSES)[number];
export const SALES_ORDER_RISK_CAUSE_LABELS: Record<SalesOrderRiskCause, string> = {
  material_missing: "Material saknas",
  component_late: "Halvfabrikat sent",
  material_late: "Material sent",
};

// The mark as text — the list's CSV column Leveransläge. The web's pill uses
// the same words (apps/web/lib/deliveryRisk.ts, web-delivery-risk.test.ts).
export function salesOrderOutlookText(outlook: SalesOrderListOutlook | null): string {
  if (!outlook) return "";
  switch (outlook.status) {
    case "uncovered":
      return "Saknar täckning";
    case "late":
      return outlook.daysLate > 0 ? `Sen ${outlook.daysLate} ${outlook.daysLate === 1 ? "dag" : "dagar"}` : "Sen";
    default:
      // An order that is not late itself is at risk through what is below
      // its rows: Material saknas, Halvfabrikat sent or Material sent.
      if (outlook.atRisk) return SALES_ORDER_RISK_CAUSE_LABELS[outlook.riskCause ?? "component_late"];
      return outlook.status === "undated" ? "Tillgång utan datum" : "I tid";
  }
}

// Manual status override — any status, any direction, no transition guard.
// Bypasses the state machine on purpose (Monitor-style); never books stock
// and never assigns an invoice number.
export const setSalesOrderStatusSchema = z.object({
  status: salesOrderStatusSchema,
});
export type SetSalesOrderStatusInput = z.infer<typeof setSalesOrderStatusSchema>;

// POST /sales-orders/:id/lose — Förlorad: the reason is required (an active
// entry of the quote_loss_reasons register), the note optional. Only from
// status quote; POST .../reopen takes the quote back.
export const loseQuoteSchema = z.object({
  lossReasonId: z.string().uuid(),
  lossNote: z.string().trim().max(1000).nullable().optional(),
});
export type LoseQuoteInput = z.infer<typeof loseQuoteSchema>;

// ISO 3166-1 alpha-2, upper-cased on input ("se" → "SE"). Customers default
// to SE; documents print the country only when it differs.
export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Country must be an ISO 3166-1 alpha-2 code");

// Avtalad räntesats (%) on the customer: the total dröjsmålsränta, 0–100
// with two decimals (numeric(5,2)); blank clears it in the forms.
export const lateInterestRateSchema = blankSafe(z.coerce.number().min(0).max(100));

// Tillåten överleverans till kund (#24). The system setting
// salesOverDeliveryPercent is the default; a customer can follow it (null),
// allow its own percentage ("allow" + overDeliveryPercent, null = no limit)
// or deny it ("deny" = never more than ordered).
export const customerOverDeliverySchema = z.enum(["allow", "deny"]);
export type CustomerOverDelivery = z.infer<typeof customerOverDeliverySchema>;
export const overDeliveryPercentSchema = blankSafe(z.coerce.number().min(0).max(1000));

// The percentage past the ordered quantity a row may be delivered for this
// customer: null = no limit, 0 = never more than ordered.
export function effectiveOverDeliveryPercent(
  customer: { overDelivery: CustomerOverDelivery | null; overDeliveryPercent: number | string | null },
  systemPercent: number | null
): number | null {
  if (customer.overDelivery === "deny") return 0;
  if (customer.overDelivery === "allow") {
    return customer.overDeliveryPercent === null ? null : Number(customer.overDeliveryPercent);
  }
  return systemPercent;
}

export const createCustomerSchema = z.object({
  name: z.string().min(1).max(255),
  // Kundnummer — omitted = allocated from the "customer" number series.
  // Manually chosen numbers must be unique (409 on duplicates).
  customerNumber: z.string().trim().min(1).max(50).optional(),
  contactName: z.string().max(255).optional(),
  email: z.string().email().max(255).optional(),
  phone: z.string().max(50).optional(),
  // Besöksadress — invoice and delivery addresses are separate.
  address: z.string().optional(),
  postalCode: z.string().max(20).optional(),
  city: z.string().max(100).optional(),
  country: countryCodeSchema.default("SE"),
  invoiceName: z.string().max(255).optional(),
  invoiceAddress: z.string().optional(),
  invoicePostalCode: z.string().max(20).optional(),
  invoiceCity: z.string().max(100).optional(),
  invoiceCountry: countryCodeSchema.optional(),
  invoiceEmail: z.string().email().max(255).optional(),
  orgNumber: z.string().max(20).optional(),
  vatNumber: z.string().max(30).optional(),
  deliveryTermId: z.string().uuid().optional(),
  paymentTermId: z.string().uuid().optional(),
  carrierId: z.string().uuid().optional(),
  priceListId: z.string().uuid().optional(),
  carrierCustomerNumber: z.string().max(50).optional(),
  // Kundrabatt — blanket percentage, the price chain's last fallback.
  discountPercent: blankSafe(z.coerce.number().min(0).max(100)).default(0),
  // Påslag per kund (#16): the customer's own generellt påslag and
  // materialpåslag. null/omitted = inherit (varugrupp → företaget), 0 =
  // explicitly 0 %. A value on either gives the customer's rows the
  // Kalkylpris step of the price chain (no customer discount on it).
  generalMarkupPercent: markupPercentSchema.nullable().optional(),
  materialMarkupPercent: markupPercentSchema.nullable().optional(),
  // Vårt leverantörsnummer — the customer's number for us as their supplier.
  ourSupplierNumber: z.string().max(50).optional(),
  // Samlingsfaktura — billed via the collective invoicing routine only.
  collectiveInvoicing: z.boolean().default(false),
  // Faktura i vänteläge — invoices are reviewed before they are issued.
  invoiceOnHold: z.boolean().default(false),
  // Privatperson — documents print prices including VAT.
  privatePerson: z.boolean().default(false),
  // Omvänd betalningsskyldighet för byggtjänster (momskoder): a service row
  // to this Swedish customer gets the momskod OB.
  reverseChargeConstruction: z.boolean().default(false),
  // Visa tilläggspriser — default for the configured rows' price split on
  // quote/order confirmation (and what the invoice follows).
  showConfigurationPrices: z.boolean().default(false),
  // Kod på pallkort — the customer's own code type on the customer-facing
  // pallet card; null/omitted = the system setting pallet_card_code.
  palletCardCode: palletCardCodeSchema.nullable().optional(),
  // Överleverans (#24): null/omitted = Systemets förval; the percentage only
  // with "allow" (null there = no limit).
  overDelivery: customerOverDeliverySchema.nullable().optional(),
  overDeliveryPercent: overDeliveryPercentSchema.nullable().optional(),
  website: z.string().max(255).optional(),
  defaultFreightProductId: z.string().uuid().optional(),
  // E-faktura (Peppol): Fakturaleverans and the customer's Peppol-id
  // ("" clears — null = derived from the organisationsnummer).
  invoiceDelivery: invoiceDeliverySchema.default("email"),
  peppolId: peppolIdFieldSchema.optional(),
  // Valuta: the customer's currency (ISO 4217, "eur" → "EUR"). New orders
  // take it with today's rate; the customer's särpriser are in it.
  currency: currencyCodeSchema.default("SEK"),
  // Språk (#7): the language of the customer's documents — quote, order
  // confirmation, delivery note and pallet card follow it live, the invoice
  // stamps it at Utfärda (invoices.language).
  language: documentLanguageSchema.default("sv"),
  // Dröjsmålsränta: charged on overdue invoices (förval ja), the Avtalad
  // räntesats (total %, null = referensränta + marginal enligt räntelagen)
  // and förseningsersättning (förval ja, ignored for a privatperson).
  lateInterest: z.boolean().default(true),
  lateInterestRate: lateInterestRateSchema.nullable().optional(),
  lateFee: z.boolean().default(true),
  // Fakturakund (0230): the customer the invoices for this customer's
  // orders go to — the default a new quote/order takes. null/omitted (or
  // the customer itself) = the customer.
  invoiceCustomerId: z.string().uuid().nullable().optional(),
  active: z.boolean().default(true),
  ...partnerDeliveryFields,
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    // Optional but NOT nullable — a customer always has a number.
    customerNumber: z.string().trim().min(1).max(50).optional(),
    contactName: z.string().max(255).nullable().optional(),
    email: z.string().email().max(255).nullable().optional(),
    phone: z.string().max(50).nullable().optional(),
    address: z.string().nullable().optional(),
    postalCode: z.string().max(20).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    // Not nullable — a customer always has a country.
    country: countryCodeSchema.optional(),
    invoiceName: z.string().max(255).nullable().optional(),
    invoiceAddress: z.string().nullable().optional(),
    invoicePostalCode: z.string().max(20).nullable().optional(),
    invoiceCity: z.string().max(100).nullable().optional(),
    invoiceCountry: countryCodeSchema.nullable().optional(),
    invoiceEmail: z.string().email().max(255).nullable().optional(),
    orgNumber: z.string().max(20).nullable().optional(),
    vatNumber: z.string().max(30).nullable().optional(),
    deliveryTermId: z.string().uuid().nullable().optional(),
    paymentTermId: z.string().uuid().nullable().optional(),
    carrierId: z.string().uuid().nullable().optional(),
    // C3: the customer's assigned price list (chain level 3).
    priceListId: z.string().uuid().nullable().optional(),
    carrierCustomerNumber: z.string().max(50).nullable().optional(),
    discountPercent: blankSafe(z.coerce.number().min(0).max(100)).optional(),
    // Påslag per kund (#16): omitted = unchanged, null = inherit again.
    generalMarkupPercent: markupPercentSchema.nullable().optional(),
    materialMarkupPercent: markupPercentSchema.nullable().optional(),
    ourSupplierNumber: z.string().max(50).nullable().optional(),
    collectiveInvoicing: z.boolean().optional(),
    invoiceOnHold: z.boolean().optional(),
    privatePerson: z.boolean().optional(),
    reverseChargeConstruction: z.boolean().optional(),
    showConfigurationPrices: z.boolean().optional(),
    palletCardCode: palletCardCodeSchema.nullable().optional(),
    overDelivery: customerOverDeliverySchema.nullable().optional(),
    overDeliveryPercent: overDeliveryPercentSchema.nullable().optional(),
    website: z.string().max(255).nullable().optional(),
    defaultFreightProductId: z.string().uuid().nullable().optional(),
    invoiceDelivery: invoiceDeliverySchema.optional(),
    peppolId: peppolIdFieldSchema.optional(),
    // Valuta: not nullable — a customer always has a currency. Existing
    // orders keep theirs.
    currency: currencyCodeSchema.optional(),
    // Språk: not nullable — a customer always has a document language.
    // Issued invoices keep the language they were stamped with.
    language: documentLanguageSchema.optional(),
    lateInterest: z.boolean().optional(),
    lateInterestRate: lateInterestRateSchema.nullable().optional(),
    lateFee: z.boolean().optional(),
    // Fakturakund: omitted = unchanged, null (or the customer itself) = none.
    invoiceCustomerId: z.string().uuid().nullable().optional(),
    active: z.boolean().optional(),
    ...partnerDeliveryFields,
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

const quoteRowSchema = z.object({
  articleId: z.string().uuid(),
  // quantity/unitPrice are entered in the chosen unit (the article's base
  // unit when unitId is omitted/null) and stored converted to the base unit.
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
  // C3: omitted ⇒ the server resolves price AND discount via the price
  // chain (customer price → price list → base price). Sent ⇒ used verbatim,
  // including 0 (0 means free, never "look it up").
  unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  discountPercent: blankSafe(z.coerce.number().min(0).max(100)).optional(),
  unitId: z.string().uuid().nullable().optional(),
  // Konfigurator 4b: the choices for a beställningsvara row (the article is
  // the template). Omitted on an ordinary row; the server derives the rest.
  configuration: orderRowConfigurationInputSchema.optional(),
  // The row's own Leveransdatum; omitted/null = the order's date.
  expectedDeliveryDate: businessDateSchema.nullable().optional(),
  // The row's own Önskat leveransdatum; omitted/null = the order's. A new
  // row without its own Leveransdatum gets this one (promisedFollowsRequested).
  requestedDeliveryDate: businessDateSchema.nullable().optional(),
});

// Creates the order and all its rows atomically, per architecture.md §5's
// "skapa offert med rader" contract for the external configurator.
// Multiple delivery addresses per customer; at most one default.
export const createDeliveryAddressSchema = z.object({
  label: z.string().min(1).max(100),
  address: z.string().min(1),
  postalCode: z.string().max(20).optional(),
  city: z.string().max(100).optional(),
  country: countryCodeSchema.default("SE"),
  isDefault: z.boolean().default(false),
});
export type CreateDeliveryAddressInput = z.infer<typeof createDeliveryAddressSchema>;

export const updateDeliveryAddressSchema = z
  .object({
    label: z.string().min(1).max(100).optional(),
    address: z.string().min(1).optional(),
    postalCode: z.string().max(20).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    country: countryCodeSchema.optional(),
    isDefault: z.boolean().optional(),
    // Ändra inte befintliga ordrar: the orders using the address keep the
    // old one (each gets it as its own engångsadress) instead of following.
    keepOnOrders: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateDeliveryAddressInput = z.infer<typeof updateDeliveryAddressSchema>;

// Ny leveransadress typed in on the order itself. Without saveToCustomer it
// is an engångsadress: stored with the customer's addresses (so every reader
// goes through the order's delivery_address_id) but hidden from the
// customer's list and pickers. saveToCustomer adds it to the customer's
// delivery addresses like one created on the customer card.
export const newDeliveryAddressSchema = createDeliveryAddressSchema
  .omit({ isDefault: true })
  .extend({ saveToCustomer: z.boolean().default(false) });
export type NewDeliveryAddressInput = z.infer<typeof newDeliveryAddressSchema>;

const oneDeliveryAddressChoice = {
  message: "Ange antingen deliveryAddressId eller newDeliveryAddress, inte båda",
  path: ["newDeliveryAddress"],
};

// Header fields editable while the order is quote/confirmed/in_production.
export const updateSalesOrderHeaderSchema = z
  .object({
    customerOrderNumber: z.string().max(50).nullable().optional(),
    // Kundens förfrågan — the customer's inquiry/RFQ reference (0139).
    customerInquiryNumber: z.string().max(50).nullable().optional(),
    customerReference: z.string().max(100).nullable().optional(),
    deliveryAddressId: z.string().uuid().nullable().optional(),
    newDeliveryAddress: newDeliveryAddressSchema.optional(),
    deliveryTermId: z.string().uuid().nullable().optional(),
    paymentTermId: z.string().uuid().nullable().optional(),
    carrierId: z.string().uuid().nullable().optional(),
    // Fakturakund (0230): the customer the order is invoiced to — null (or
    // the ordering customer itself) = the ordering customer. Not in
    // createQuoteSchema: a new order takes the customer's förval, and an API
    // client never chooses who is billed. A change only decides invoices
    // created afterwards; the order's payment term follows it unless the
    // same PATCH sends paymentTermId.
    invoiceCustomerId: z.string().uuid().nullable().optional(),
    // Set by "Använd datumet" in Leveranstidskontroll on the order card.
    // businessDateSchema: the date feeds the planning's date arithmetic.
    expectedDeliveryDate: businessDateSchema.nullable().optional(),
    // Önskat leveransdatum (0250). A PATCH never moves Leveransdatum with
    // it — the card sends both when its Leveransdatum follows the wish.
    requestedDeliveryDate: businessDateSchema.nullable().optional(),
    // Giltig t.o.m. (quote only — 409 in any other status); null clears it.
    quoteValidUntil: businessDateSchema.nullable().optional(),
    // Valuta: the order's currency — only while the order has no rows (409
    // sales-order-currency-locked otherwise: the prices would stand in the
    // wrong currency). Without exchangeRate a change looks today's rate up.
    currency: currencyCodeSchema.optional(),
    // Valuta: SEK per 1 unit of the order's currency, as a quote or a
    // confirmed order (409 in any other status); only 1 for SEK. Existing
    // rows keep their prices — the rate converts SEK prices for new rows and
    // the reports' SEK sums.
    exchangeRate: exchangeRateValueSchema.optional(),
    // Kostnadsställen och projekt: the order's dimensions, the default for
    // the invoice rows billed from it.
    ...dimensionFields,
    // Påslag på offert och order (#16 etapp 3): the order's own generellt
    // påslag and materialpåslag. Omitted = unchanged, null = inherit again
    // (kund → varugrupp → företaget), 0 = explicitly 0 %. Not in
    // createQuoteSchema: set on the order card only, never by a client.
    // A change reprices the rows the price chain priced (price origin chain
    // or calculated, 0197) that are neither delivered nor invoiced; when
    // that changes a row, the save needs confirmRepricing
    // (409 markup-repricing-not-confirmed otherwise, with the preview of
    // POST /sales-orders/:id/markups/preview in `repricing`).
    generalMarkupPercent: markupPercentSchema.nullable().optional(),
    materialMarkupPercent: markupPercentSchema.nullable().optional(),
    confirmRepricing: z.boolean().optional(),
    // `false` saves without bumping the order's revision — the UI asks on
    // every save; omitted means bump (external callers unchanged).
    bumpRevision: z.boolean().optional(),
  })
  .refine(
    (data) => Object.keys(data).some((key) => key !== "bumpRevision" && key !== "confirmRepricing"),
    "At least one field must be provided"
  )
  .refine((data) => !(data.deliveryAddressId !== undefined && data.newDeliveryAddress), oneDeliveryAddressChoice);
export type UpdateSalesOrderHeaderInput = z.infer<typeof updateSalesOrderHeaderSchema>;

// Påslag på offert och order (#16 etapp 3): POST
// /sales-orders/:id/markups/preview — what saving these markups on the
// header would do to the rows, computed and answered, nothing written
// (readOnlySafe). Omitted = the order's current value, null = inherit.
// `exchangeRate` = the rate the same save gives the order (the header
// PATCH plans with it), omitted = the order's current one; the header's
// rules apply (SEK only 1, quote or confirmed only).
export const salesOrderMarkupsPreviewSchema = z
  .object({
    generalMarkupPercent: markupPercentSchema.nullable().optional(),
    materialMarkupPercent: markupPercentSchema.nullable().optional(),
    exchangeRate: exchangeRateValueSchema.optional(),
  })
  .strict();
export type SalesOrderMarkupsPreviewInput = z.infer<typeof salesOrderMarkupsPreviewSchema>;

// The order's two price markups as numbers, null = inherits.
export interface SalesOrderMarkups {
  generalMarkupPercent: number | null;
  materialMarkupPercent: number | null;
}

// Påslag (#16, migration 0197): where a sales order row's à-pris came from
// — sales_order_rows.price_origin. "manual" = an à-pris or a rabatt written
// by hand (and every row whose origin is unknown); "chain" = the price chain
// set it, whatever step; "calculated" = the chain's Kalkylpris step. Set by
// the server only. The rows' `calculatedPrice` is `priceOrigin ===
// "calculated"` (the order card's Kalkylpris tag).
export const SALES_ROW_PRICE_ORIGINS = ["manual", "chain", "calculated"] as const;
export type SalesRowPriceOrigin = (typeof SALES_ROW_PRICE_ORIGINS)[number];

// Why a row keeps its price when the order's markups change: its price was
// written by hand (or it is configured, a ställkostnad or the freight row —
// never priced by the chain), it is (partly) delivered or on an invoice row
// (a draft and a credit note count), the chain's new answer is the price it
// already has, or the chain has no price for it at all any more. "deleted"
// only after a save: the row was removed between the plan and the locks.
export type MarkupRepricingKeptReason = "manual" | "delivered" | "invoiced" | "unchanged" | "no-price" | "deleted";

// One row the new markups reprice: the price chain's answer for the row
// with the order's new markups, in the order's currency and at its rate,
// per base unit (like the stored row), and the row's price origin before and
// after. `calculatedPrice` is `after.priceOrigin === "calculated"` — false
// when the chain now prices it another way (a price list, the article's
// price because the step no longer applies or the calculation cannot carry
// it — `calculatedPriceUnavailable` says why); the row stays "chain" and
// follows the next markup change.
export interface MarkupRepricingRow {
  rowId: string;
  articleId: string;
  articleNumber: string;
  quantity: number;
  before: { unitPrice: number; discountPercent: number; priceOrigin: SalesRowPriceOrigin };
  after: { unitPrice: number; discountPercent: number; source: PriceSource; priceOrigin: SalesRowPriceOrigin };
  calculatedPrice: boolean;
  calculatedPriceUnavailable?: CalculatedPriceUnavailable;
}

// The preview's answer, the 409's `repricing` and the header PATCH's
// `repricing` after a save. `changed` = a markup actually changes (rounded
// to the column's two decimals); without a change nothing is repriced and
// both lists are empty.
export interface MarkupRepricing {
  changed: boolean;
  before: SalesOrderMarkups;
  after: SalesOrderMarkups;
  currency: string;
  exchangeRate: number;
  rows: MarkupRepricingRow[];
  kept: { rowId: string; articleNumber: string; reason: MarkupRepricingKeptReason }[];
}

export const createQuoteSchema = z.object({
  customerId: z.string().uuid(),
  // Avvikelser: the deviation this document is created for (Skapa
  // kreditfaktura/ersättningsorder/inköpsorder/tillverkningsorder) — linked in
  // deviation_links in the document's own create transaction; needs Kvalitet.
  deviationId: z.string().uuid().optional(),
  // Leveransdatum, the date promised. Omitted = the Önskat leveransdatum
  // below (promisedFollowsRequested).
  expectedDeliveryDate: businessDateSchema.optional(),
  // Önskat leveransdatum — the date the customer asked for (0250).
  requestedDeliveryDate: businessDateSchema.optional(),
  note: z.string().optional(),
  rows: z.array(quoteRowSchema).min(1),
  // The customer's own PO number, their inquiry/RFQ reference (Kundens
  // förfrågan — what a quote answers), their reference, and which of their
  // delivery addresses the order ships to.
  customerOrderNumber: z.string().max(50).optional(),
  customerInquiryNumber: z.string().max(50).optional(),
  customerReference: z.string().max(100).optional(),
  deliveryAddressId: z.string().uuid().optional(),
  // Or a new address typed in on the order (see newDeliveryAddressSchema),
  // created in the order's own transaction.
  newDeliveryAddress: newDeliveryAddressSchema.optional(),
  // Giltig t.o.m. — omitted: today + the system setting Offertens
  // giltighetstid (0 days = none); null: explicitly none. Never set when
  // `confirm` is true (a direct order is not a quote).
  quoteValidUntil: businessDateSchema.nullable().optional(),
  // Create as a confirmed order directly ("Ny kundorder") instead of a
  // quote — the order is confirmed via the normal status transition.
  confirm: z.boolean().default(false),
  // Valuta: omitted = the customer's currency; exchangeRate omitted = today's
  // rate (Riksbanken / Valutakurser — 409 exchange-rate-unavailable when
  // there is none, then send the rate). SEK always has rate 1.
  currency: currencyCodeSchema.optional(),
  exchangeRate: exchangeRateValueSchema.optional(),
  // Kostnadsställen och projekt (header).
  ...dimensionFields,
}).refine((data) => !(data.deliveryAddressId && data.newDeliveryAddress), oneDeliveryAddressChoice);
export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;

// Önskat leveransdatum (leveranstid mot kundens datum, etapp 3, the user's
// choice 2026-12-12): Leveransdatum follows the customer's wish until another
// date is chosen. A new order — or a new row with its own wish — without a
// Leveransdatum of its own gets its Önskat as Leveransdatum, so an order
// entered with only the wish is planned, checked and printed against it. A
// PATCH never applies this (the card's form follows the wish and sends both).
export function promisedFollowsRequested<T extends { expectedDeliveryDate?: string | null; requestedDeliveryDate?: string | null }>(
  input: T
): T {
  return input.expectedDeliveryDate == null && input.requestedDeliveryDate != null
    ? { ...input, expectedDeliveryDate: input.requestedDeliveryDate }
    : input;
}

// A row: its own wish moves its Leveransdatum only when the wish is its own
// — a row repeating the order's Önskat follows the order (an API client that
// sends the wish on every row must not override the order's Leveransdatum).
export function rowPromisedFollowsRequested<T extends { expectedDeliveryDate?: string | null; requestedDeliveryDate?: string | null }>(
  row: T,
  orderRequested: string | null | undefined
): T {
  return row.requestedDeliveryDate != null && row.requestedDeliveryDate === orderRequested ? row : promisedFollowsRequested(row);
}

// For adding further rows to a quote before it's confirmed. Extends (not
// mutates) quoteRowSchema — bumpRevision must not leak into createQuoteSchema.
export const createSalesOrderRowSchema = quoteRowSchema.extend({
  bumpRevision: z.boolean().optional(),
});
export type CreateSalesOrderRowInput = z.infer<typeof createSalesOrderRowSchema>;

// Rows stay editable until the order is delivered/invoiced — the
// repository additionally guards quantity against what's already delivered.
export const updateSalesOrderRowSchema = z
  .object({
    // Interpreted in the row's unit (or the newly provided unitId; null
    // switches the row back to the article's base unit).
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
    discountPercent: blankSafe(z.coerce.number().min(0).max(100)).optional(),
    unitId: z.string().uuid().nullable().optional(),
    // null clears the row's own date (the row follows the order again).
    expectedDeliveryDate: businessDateSchema.nullable().optional(),
    // The row's own Önskat leveransdatum; null = the order's. Never moves
    // the row's Leveransdatum (the card sends both when it follows).
    requestedDeliveryDate: businessDateSchema.nullable().optional(),
    bumpRevision: z.boolean().optional(),
  })
  .refine(
    (data) => Object.keys(data).some((key) => key !== "bumpRevision"),
    "At least one field must be provided"
  );
export type UpdateSalesOrderRowInput = z.infer<typeof updateSalesOrderRowSchema>;

// Ändra konfiguration — PUT /sales-orders/:id/rows/:rowId/configuration
// (konfigurator 4b). Replaces the row's choices; price is re-derived.
export const setRowConfigurationSchema = z.object({
  selection: configuratorSelectionSchema.default({}),
  bumpRevision: z.boolean().optional(),
});
export type SetRowConfigurationInput = z.infer<typeof setRowConfigurationSchema>;

// GET /serial-suggestions?articleId=&count= (Serienummer skapas vid utleverans).
export const serialSuggestionsQuerySchema = z.object({
  articleId: z.string().uuid(),
  count: z.coerce.number().int().min(1).max(SERIAL_NUMBERS_MAX),
});

export const deliverGoodsSchema = z.object({
  locationId: z.string().uuid().optional(),
  // Batch (#8): as on a deliverBatch row.
  batchId: batchChoiceSchema,
  // Serienummer (steg 4): as on a deliverBatch row.
  serialIds: serialChoiceSchema,
  serialNumbers: serialNumbersSchema.optional(),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
});
export type DeliverGoodsInput = z.infer<typeof deliverGoodsSchema>;

// Leveranstillfälle (delivery occasion) — C2. Each row is delivered with the
// same per-row semantics as the single row deliver endpoint (over-delivery
// guard etc.), but grouped into one följesedel-worthy delivery record.
// Location: the row's own locationId wins over the batch's, which wins over
// Automatiskt (no location at all) — the goods are then taken from the
// article's own location and after that from other locations with stock
// (see stock/service/outflow-allocation.ts).
export const deliverBatchSchema = z.object({
  locationId: z.string().uuid().optional(),
  rows: z
    .array(
      z.object({
        rowId: z.string().uuid(),
        quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
        locationId: z.string().uuid().optional(),
        // Batch (#8), a batchstyrd article's row: left out = Automatiskt
        // (oldest batch first, split over batches and places), null = Okänd,
        // an id = that batch for the row's WHOLE quantity (409
        // batch-insufficient when it does not cover it) — two chosen batches
        // are two deliveries.
        batchId: batchChoiceSchema,
        // Serienummer, numbers created VID INLEVERANS (the article is
        // lagerspårad): the chosen or scanned numbers — the ids of serial
        // numbers in stock, exactly as many as the styck (the base unit) —
        // or left out = Automatiskt (the oldest numbers). Not with batchId.
        serialIds: serialChoiceSchema,
        // Serienummer skapas VID UTLEVERANS (beslut 16–18): the numbers the
        // styck get, typed or scanned — exactly as many as the styck and new
        // to the article (409 serial-number-taken) — or left out = the next
        // numbers of the article's series (GET /serial-suggestions shows
        // them beforehand, without reserving). Refused on any other article.
        serialNumbers: serialNumbersSchema.optional(),
      })
    )
    .min(1),
});
export type DeliverBatchInput = z.infer<typeof deliverBatchSchema>;

// --- Kundfakturor (customer invoices) — C1 ---
// State machine: draft → issued → paid; cancelled only from draft (post-issue
// corrections go through a credit note). Validated in the invoice service.
export const invoiceStatusSchema = z.enum(["draft", "issued", "paid", "cancelled"]);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;
export const invoiceTypeSchema = z.enum(["invoice", "credit"]);
export type InvoiceType = z.infer<typeof invoiceTypeSchema>;

// Kunder: the plain list query plus a sort (also GET /customers/csv).
export const listCustomersQuerySchema = listQuerySchema.extend({
  sort: sortParam(["customerNumber", "name", "city", "currency", "active"]),
});
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;

export const listInvoicesQuerySchema = listQuerySchema.extend({
  // Sortering (sortParam): amount = Belopp (net + moms).
  sort: sortParam(["invoiceNumber", "type", "customerName", "invoiceDate", "dueDate", "amount", "status", "einvoiceStatus"]),
  status: statusListParam(invoiceStatusSchema.options),
  type: invoiceTypeSchema.optional(),
  customerId: z.string().uuid().optional(),
});
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;

// Row amounts (lineAmount/vatAmount) are computed in the service from
// quantity × unitPrice and the row's momskod — never sent by the client.
// Momskod: vatCodeId wins; a bare vatRate (integrations from before the
// momskoder) means that rate's domestic code (MP25/MP12/MP6/MF); neither ⇒
// derived from the customer and the article (salesVatCode).
// deliveryDate (Leveransdatum, ML 17 kap. 24 § p. 7): omitted ⇒ the linked
// order row's last non-undone delivery day; null clears it.
export const invoiceRowInputSchema = z.object({
  articleId: z.string().uuid().nullable().optional(),
  salesOrderRowId: z.string().uuid().nullable().optional(),
  shipmentId: z.string().uuid().optional(),
  description: z.string().min(1).max(255),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
  unitPrice: blankSafe(z.coerce.number().min(-numericMax(14, 4)).max(numericMax(14, 4))),
  discountPercent: blankSafe(z.coerce.number().min(0).max(100)).optional(),
  vatRate: vatRateSchema.optional(),
  vatCodeId: z.string().uuid().optional(),
  deliveryDate: businessDateSchema.nullable().optional(),
  // Enhet: the display unit of a FREE row with an article (one of its
  // alternative units; null/the base unit = the base unit). quantity and
  // unitPrice are still sent and stored in the base unit — the unit only
  // decides how the row is shown and printed. A row linked to an order row
  // (or a freight row) follows its order row and ignores the field; omitted
  // on a PATCH keeps the row's unit while its article stays the same.
  unitId: z.string().uuid().nullable().optional(),
  // Kostnadsställen och projekt: omitted on a new row = the linked order's
  // header dimensions, else the article group's Kostnadsställe (förval);
  // omitted on a PATCH keeps the row's; null = none.
  ...dimensionFields,
});
export const createInvoiceRowSchema = invoiceRowInputSchema;
export type CreateInvoiceRowInput = z.infer<typeof createInvoiceRowSchema>;

export const updateInvoiceRowSchema = invoiceRowInputSchema
  .omit({ shipmentId: true })
  .partial()
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateInvoiceRowInput = z.infer<typeof updateInvoiceRowSchema>;

// Valuta: currency omitted = the linked order rows' currency, else the
// customer's; a row from an order in another currency is refused (400
// invoice-row-currency-mismatch). exchangeRate = a rate typed in on the
// draft (otherwise decided at Utfärda: the invoice date's rate).
export const createInvoiceSchema = z.object({
  customerId: z.string().uuid(),
  paymentTermId: z.string().uuid().nullable().optional(),
  note: z.string().nullable().optional(),
  currency: currencyCodeSchema.optional(),
  exchangeRate: exchangeRateValueSchema.optional(),
  rows: z.array(invoiceRowInputSchema).default([]),
});
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

// Samlingsfakturering: one invoice per selected customer covering every
// delivered-but-uninvoiced order row. `issue` also issues each invoice
// (FA number + F verification) right away.
export const runCollectiveInvoicingSchema = z.object({
  customerIds: z.array(z.string().uuid()).min(1),
  issue: z.boolean().default(false),
});
export type RunCollectiveInvoicingInput = z.infer<typeof runCollectiveInvoicingSchema>;

// The customer stays locked after creation (identity for the delfakturering
// links and the eventual snapshot).
export const updateInvoiceHeaderSchema = z
  .object({
    paymentTermId: z.string().uuid().nullable().optional(),
    note: z.string().nullable().optional(),
    // Valuta (draft only, foreign currency only): a rate typed in on the
    // draft; null = automatic again (the invoice date's rate at Utfärda).
    exchangeRate: exchangeRateValueSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateInvoiceHeaderInput = z.infer<typeof updateInvoiceHeaderSchema>;

// Credit note: created as a draft prefilled from the source invoice; rows
// may be overridden at create (partial credit) or edited afterwards.
// A credit row may name the source invoice's row it mirrors — needed for a
// free row (a räntefaktura's, no order row to match on): the credit copies
// its momskod, leveransdatum, objekt and intäktskonto.
export const creditInvoiceRowInputSchema = invoiceRowInputSchema.extend({
  sourceRowId: z.string().uuid().optional(),
});
export const createCreditInvoiceSchema = z.object({
  rows: z.array(creditInvoiceRowInputSchema).optional(),
  // Avvikelser: the deviation this document is created for (Skapa
  // kreditfaktura/ersättningsorder/inköpsorder/tillverkningsorder) — linked in
  // deviation_links in the document's own create transaction; needs Kvalitet.
  deviationId: z.string().uuid().optional(),
});
export type CreateCreditInvoiceInput = z.infer<typeof createCreditInvoiceSchema>;

// --- Kundreskontra (B3): öppna poster och betalningar ---

// Open items = issued invoices/credit notes with a non-zero open amount. NOT
// z.coerce.boolean() for overdueOnly — that turns the string "false" into true
// (same pitfall as the kontoplan's includeInactive query param).
export const listOpenInvoicesQuerySchema = listQuerySchema.extend({
  // Sortering (sortParam): the amounts are the derived ones (open = what is left).
  sort: sortParam(["invoiceNumber", "customerName", "type", "dueDate", "grossAmount", "openAmount", "openAmountSek", "reminderCount"]),
  customerId: z.string().uuid().optional(),
  overdueOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});
export type ListOpenInvoicesQuery = z.infer<typeof listOpenInvoicesQuerySchema>;

export const listPaymentsQuerySchema = listQuerySchema.extend({
  // Sortering (sortParam): status = registered/cancelled, verificationDisplayNumber = series, year, number.
  sort: sortParam(["paymentNumber", "paymentDate", "customerName", "amount", "amountSek", "bankAccountNumber", "verificationDisplayNumber", "status"]),
  customerId: z.string().uuid().optional(),
});
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;

// One settled open item. appliedAmount is the CASH part applied to it —
// positive settles an invoice, negative settles a credit note (kvittning). The
// write-off is NEVER client-supplied: the service derives it from the invoice's
// open amount and the tolerance setting.
const paymentRowInputSchema = z.object({
  invoiceId: z.string().uuid(),
  appliedAmount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))),
});

// amount is the BANK part (0 = pure kvittning) and must equal Σ appliedAmount —
// checked in the service, where the message can name both figures.
//
// Valuta: amount and the rows are in the invoices' currency (one payment
// never mixes currencies — 400 payment-mixed-currencies; `currency`, when
// sent, must be that currency). For a payment in another currency than SEK,
// amountSek is the SEK the bank account actually got (for a refund: what
// left it — required unless amount is 0) and bankFeeSek the bank's fee in
// SEK (default 0); the difference to the SEK the payment releases is booked
// as kursvinst/kursförlust. For a SEK payment amountSek may only repeat
// amount and bankFeeSek only be 0 (400 customer-payment-amount-sek).
export const createPaymentSchema = z.object({
  customerId: z.string().uuid(),
  paymentDate: z.string().date(),
  // The betalkonto, chosen per payment from the ACTIVE chart of accounts
  // (/account-options); the posting validates that it exists and is active.
  bankAccountNumber: z.string().regex(/^[0-9]{4}$/),
  amount: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))),
  currency: currencyCodeSchema.optional(),
  amountSek: blankSafe(z.coerce.number().min(-numericMax(14, 2)).max(numericMax(14, 2))).optional(),
  bankFeeSek: blankSafe(z.coerce.number().min(0).max(numericMax(14, 2))).optional(),
  note: z.string().nullable().optional(),
  rows: z.array(paymentRowInputSchema).min(1),
});
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

// Betalningspåminnelse: the same to/subject/message trio as every other
// document email (sendDocumentEmailSchema minus attachDrawings, which a
// reminder never carries), plus the one decision that makes this more than an
// email — whether to charge the statutory påminnelseavgift. It defaults to
// FALSE: the fee can only ever be charged once per invoice, so it must be an
// explicit choice, never something a caller gets by omitting a field.
export const sendReminderSchema = z.object({
  to: z.string().trim().email().max(255),
  subject: z.string().trim().min(1).max(255),
  message: z.string().trim().max(5000).default(""),
  withFee: z.boolean().default(false),
});
export type SendReminderInput = z.infer<typeof sendReminderSchema>;

// --- C3 Kundpriser ---
// customer_discount = the customer's blanket discount applied on the price
// list / base price (last fallback, below every customer-specific rule).
// calculated = Kalkylpris (#16 etapp 2): the article's latest förkalkyl with
// the customer's (or the order's) price markups, after the price list and
// before the article's price, never with the customer discount. New in an
// existing enum — integrations comparing against the values must know it.
export const priceSourceSchema = z.enum([
  "customer_article",
  "customer_group",
  "price_list",
  "calculated",
  "customer_discount",
  "article",
]);
export type PriceSource = z.infer<typeof priceSourceSchema>;

// Valuta: the list's prices are in its currency (default SEK); the price
// chain only uses a list in the order's own currency. Changing it is refused
// while the list has rows (409 price-list-currency-locked).
export const createPriceListSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  currency: currencyCodeSchema.default("SEK"),
});
export type CreatePriceListInput = z.infer<typeof createPriceListSchema>;

// description is nullable here (unlike create's plain-optional string) so
// PATCH can actually clear it back to NULL — the column is nullable text,
// and without this the web form's only way to "clear" it was to send "",
// leaving a stored empty string instead of NULL (broke the `?? "–"`
// placeholder in the list view).
export const updatePriceListSchema = createPriceListSchema
  .partial()
  .extend({ description: z.string().max(500).nullable().optional() })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdatePriceListInput = z.infer<typeof updatePriceListSchema>;

export const listPriceListsQuerySchema = listQuerySchema.extend({
  // Sortering (sortParam)
  sort: sortParam(["code", "name", "description", "currency", "rowCount"]),
});
export type ListPriceListsQuery = z.infer<typeof listPriceListsQuerySchema>;

// Row prices are entered and stored in the article's BASE unit.
export const priceListRowInputSchema = z.object({
  articleId: z.string().uuid(),
  fromQuantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).default(1),
  unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))),
});
export type PriceListRowInput = z.infer<typeof priceListRowInputSchema>;

export const updatePriceListRowSchema = z
  .object({
    fromQuantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdatePriceListRowInput = z.infer<typeof updatePriceListRowSchema>;

// Exactly one target (article XOR group) and exactly one value
// (special price XOR discount%) — mirrors the DB CHECK constraints.
export const customerPriceInputSchema = z
  .object({
    articleId: z.string().uuid().nullable().optional(),
    articleGroupId: z.string().uuid().nullable().optional(),
    fromQuantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).default(1),
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    discountPercent: blankSafe(z.coerce.number().min(0).max(100)).nullable().optional(),
    // Ställpris — charged as its own Ställkostnad row on new order rows; null/0 = none.
    setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
  })
  .refine((data) => (data.articleId != null) !== (data.articleGroupId != null), {
    message: "Exactly one of articleId and articleGroupId must be set",
    path: ["articleId"],
  })
  .refine((data) => (data.unitPrice != null) !== (data.discountPercent != null), {
    message: "Exactly one of unitPrice and discountPercent must be set",
    path: ["unitPrice"],
  });
export type CustomerPriceInput = z.infer<typeof customerPriceInputSchema>;

// The target (article XOR group) never changes on an update — same
// immutability as price list rows' articleId. unitPrice/discountPercent stay
// nullable-but-not-both: whichever one the caller sends replaces the pair
// (the repository clears the other), so the CHECK constraint holds after an
// update too, not just at create. Sending both at once is rejected here so
// the repository never has to guess which one wins.
export const updateCustomerPriceSchema = z
  .object({
    fromQuantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    unitPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
    discountPercent: blankSafe(z.coerce.number().min(0).max(100)).optional(),
    // Ställpris; null clears.
    setupPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided")
  .refine((data) => !(data.unitPrice !== undefined && data.discountPercent !== undefined), {
    message: "Only one of unitPrice and discountPercent may be provided",
    path: ["unitPrice"],
  });
export type UpdateCustomerPriceInput = z.infer<typeof updateCustomerPriceSchema>;

// Kundens artikelnummer — one per customer and article (customer card).
export const customerArticleNumberInputSchema = z.object({
  articleId: z.string().uuid(),
  customerArticleNumber: z.string().trim().min(1).max(50),
});
export type CustomerArticleNumberInput = z.infer<typeof customerArticleNumberInputSchema>;

// The article never changes on an update — remove + add instead.
export const updateCustomerArticleNumberSchema = z.object({
  customerArticleNumber: z.string().trim().min(1).max(50),
});
export type UpdateCustomerArticleNumberInput = z.infer<typeof updateCustomerArticleNumberSchema>;

// --- Artikelkortets flik Försäljning ---
// PUT /articles/:id/customer-prices/:customerId and
// PUT /articles/:id/price-lists/:priceListId replace the whole staffel for
// one (customer | price list, article) pair; the server diffs on
// fromQuantity, the unique key. The quantity is compared in the column's
// four decimals (1 and 1.00001 are the same step), and the smallest step is
// the smallest the column can hold — 0.00004 would be stored as 0.
const STAFFEL_MAX_ROWS = 50;
const staffelQuantitySchema = blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4)));
const staffelPriceSchema = blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4)));
const uniqueFromQuantities = (rows: { fromQuantity: number }[]) =>
  new Set(rows.map((row) => round4(row.fromQuantity))).size === rows.length;
const UNIQUE_FROM_QUANTITY_MESSAGE = "Each fromQuantity may only occur once";

export const articleCustomerPricesSchema = z.object({
  // Kundens artikelnummer; null or blank = none.
  customerArticleNumber: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().min(1).max(50).nullable()
  ),
  prices: z
    .array(
      z
        .object({
          fromQuantity: staffelQuantitySchema,
          unitPrice: staffelPriceSchema.nullable().optional(),
          discountPercent: blankSafe(z.coerce.number().min(0).max(100)).nullable().optional(),
          // Ställpris; null/0 = none.
          setupPrice: staffelPriceSchema.nullable().optional(),
        })
        .refine((data) => (data.unitPrice != null) !== (data.discountPercent != null), {
          message: "Exactly one of unitPrice and discountPercent must be set",
          path: ["unitPrice"],
        })
    )
    .max(STAFFEL_MAX_ROWS)
    .refine(uniqueFromQuantities, UNIQUE_FROM_QUANTITY_MESSAGE),
});
export type ArticleCustomerPricesInput = z.infer<typeof articleCustomerPricesSchema>;

export const articlePriceListRowsSchema = z.object({
  rows: z
    .array(z.object({ fromQuantity: staffelQuantitySchema, unitPrice: staffelPriceSchema }))
    .max(STAFFEL_MAX_ROWS)
    .refine(uniqueFromQuantities, UNIQUE_FROM_QUANTITY_MESSAGE),
});
export type ArticlePriceListRowsInput = z.infer<typeof articlePriceListRowsSchema>;

// Valuta: the price in a currency — salesOrderId takes the order's currency
// and rate (and wins); else currency (default the customer's) and
// exchangeRate (default today's rate, 409 exchange-rate-unavailable when
// there is none). The answer carries `currency`.
export const priceQuoteQuerySchema = z.object({
  customerId: z.string().uuid(),
  articleId: z.string().uuid(),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
  salesOrderId: z.string().uuid().optional(),
  currency: currencyCodeSchema.optional(),
  exchangeRate: exchangeRateValueSchema.optional(),
});
export type PriceQuoteQuery = z.infer<typeof priceQuoteQuerySchema>;

// Pallkort on a delivery (GET /deliveries/:id/pallet-card): which rows to
// print and the quantity of each kolli. `row` is repeated —
// `row=<deliveryRowId>:<antal>,<antal>,…` — one card per listed quantity
// (in the row's unit, > 0, 1–50 per row); an empty list (`row=<id>:`) skips
// the row. Fastify hands a single value as a string and several as an
// array, so both shapes are accepted and normalised to a list. Omitted ⇒
// every row, one card with the delivered quantity (the behaviour before the
// dialog existed). Listing only skipped rows prints nothing, which is
// refused here (⇒ 400 validation-failed) rather than answering with an
// empty PDF. The kolli are never checked against the delivered total.
export const deliveryPalletCardRowSchema = z.object({
  deliveryRowId: z.string().uuid(),
  quantities: z.array(z.coerce.number().positive().max(numericMax(14, 4))).max(50),
});
export type DeliveryPalletCardRow = z.infer<typeof deliveryPalletCardRowSchema>;

// ONE parser for the `row=<id>:<antal>,<antal>` parameter — the delivery's
// pallet card and the subcontractor dispatch's (purchase.ts) read the same
// shape, keyed by their own row id field.
export function palletCardRowParam<K extends string>(idKey: K) {
  return z
    .string()
    .transform((raw, ctx) => {
      const colon = raw.indexOf(":");
      if (colon === -1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Expected <${idKey}>:<quantity>,<quantity>,…` });
        return z.NEVER;
      }
      const list = raw.slice(colon + 1).trim();
      return { [idKey]: raw.slice(0, colon), quantities: list === "" ? [] : list.split(",") } as Record<K, string> & {
        // unknown[] (not string[]): zod 4's pipe needs the row schema's
        // input — coerced numbers take unknown — to accept this output.
        quantities: unknown[];
      };
    });
}

export function palletCardSelectionSchema<T extends { quantities: number[] }>(rowSchema: z.ZodType<T, unknown>) {
  return z
    .preprocess((value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]), z.array(rowSchema).min(1).optional())
    // Runs on dirty data too (zod keeps going after an element failed), so
    // an element that never parsed is skipped rather than dereferenced.
    .refine((rows) => rows === undefined || rows.some((r) => Array.isArray(r?.quantities) && r.quantities.length > 0), "At least one row must get a card");
}

const deliveryPalletCardRowParam = palletCardRowParam("deliveryRowId").pipe(deliveryPalletCardRowSchema);

export const deliveryPalletCardQuerySchema = z.object({
  row: palletCardSelectionSchema(deliveryPalletCardRowParam),
});
export type DeliveryPalletCardQuery = z.infer<typeof deliveryPalletCardQuerySchema>;

// The ONE rule for a sales row's net amount and VAT — the invoice row
// (invoice.service resolveRow, stored as invoice_rows.line_amount/vat_amount)
// and the quote's/order's momssummering (order-vat.ts: the PDF and the card)
// both call it, so an order and the invoice issued for it can never differ by
// a rounding öre. The discount is baked into the net with a single rounding,
// and the VAT is rounded per row on the rounded net. Quantity and price in
// the article's base unit, as stored.
export function salesRowAmounts(input: { quantity: number; unitPrice: number; discountPercent: number; vatRate: number }): {
  lineAmount: number;
  vatAmount: number;
} {
  const lineAmount = round2(input.quantity * input.unitPrice * (1 - input.discountPercent / 100));
  const vatAmount = round2(lineAmount * (input.vatRate / 100));
  return { lineAmount, vatAmount };
}
