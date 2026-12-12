import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { articleGroups, articles } from "./article";
import { users } from "./auth";
import { bankFileEntries } from "./banking";
import { costCenters, projects } from "./dimensions";
import { vatCodes, verifications } from "./economy";
import { carriers, deliveryDayModeEnum, deliveryTerms, paymentTerms, quoteLossReasons, units } from "./register";
import { stockBatches, stockLocations, stockTransactions } from "./stock";

// Kod på pallkort (pallet card code): what machine-readable code the pallet
// card prints for the article number and the order number. The system
// setting pallet_card_code holds the default; customers.pallet_card_code
// overrides it for the customer-facing card (null = follow the system).
export const palletCardCodeEnum = pgEnum("pallet_card_code", ["none", "barcode", "qr"]);

// Överleverans till kund (#24): the customer's own choice, null = the system
// setting sales_over_delivery_percent. "allow" uses
// customers.over_delivery_percent (null there = no limit); "deny" = never
// more than ordered.
export const customerOverDeliveryEnum = pgEnum("customer_over_delivery", ["allow", "deny"]);
import type { StoredRates } from "./shipping";
import { freightProducts, shipments } from "./shipping";

// Same pattern as article.ts/system.ts — no built-in bytea helper.
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

// E-faktura (Peppol): how the customer wants invoices delivered. Steers
// which send button the invoice card leads with — blocks nothing, both
// ways always work (spec 2026-10-21-e-faktura-peppol-design.md §1).
export const invoiceDeliveryEnum = pgEnum("invoice_delivery", ["email", "peppol"]);

// Påslag på offert och order (#16, migration 0197): where a sales order
// row's à-pris came from. "manual" = an à-pris or a rabatt written by hand
// (and every row whose origin is unknown — the safe default); "chain" = the
// price chain set it, whatever step (kundpris, prislista, variantsteget,
// artikelpriset); "calculated" = the chain's Kalkylpris step. A change of
// the order's markups re-runs the chain for the chain and calculated rows
// that are neither delivered nor invoiced; manual rows never move.
export const salesRowPriceOriginEnum = pgEnum("sales_row_price_origin", ["manual", "chain", "calculated"]);

// Förlorad (lost): a quote the customer did not take — closed like
// cancelled, with a reason from quote_loss_reasons; Öppna igen takes it back
// to quote (uppföljning av offerter, 2026-10-21).
export const salesOrderStatusEnum = pgEnum("sales_order_status", [
  "quote",
  "confirmed",
  "in_production",
  "delivered",
  "invoiced",
  "cancelled",
  "lost",
  // Skapa kundorder från offert (migration 0211): a quote that has given at
  // least one order. Still a quote (salesDocumentKind) and a final status.
  "ordered",
]);

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Kundnummer — 1001, 1002, ... issued by number-series.ts's
  // getNextOrderNumber (key "customer") at insert time unless the caller
  // supplies one. Manually chosen numbers are free text (max 50) but must
  // stay unique; the series is not consulted for them.
  customerNumber: varchar("customer_number", { length: 50 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  contactName: varchar("contact_name", { length: 255 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  // Street address; postal code and city are separate fields.
  address: text("address"),
  postalCode: varchar("postal_code", { length: 20 }),
  city: varchar("city", { length: 100 }),
  // ISO 3166-1 alpha-2 (SE, DK, NO ...). Printed on documents only when it
  // differs from SE; Monitor's customer export carries it per address.
  country: varchar("country", { length: 2 }).notNull().default("SE"),
  orgNumber: varchar("org_number", { length: 20 }),
  vatNumber: varchar("vat_number", { length: 30 }),
  deliveryTermId: uuid("delivery_term_id").references(() => deliveryTerms.id, { onDelete: "restrict" }),
  paymentTermId: uuid("payment_term_id").references(() => paymentTerms.id, { onDelete: "restrict" }),
  carrierId: uuid("carrier_id").references(() => carriers.id, { onDelete: "restrict" }),
  // C3: the customer's assigned price list (chain level 3). Restrict like
  // the terms FKs — a list in use cannot be deleted.
  priceListId: uuid("price_list_id").references(() => priceLists.id, { onDelete: "restrict" }),
  // The customer's account number with the carrier (kundnummer hos speditör).
  carrierCustomerNumber: varchar("carrier_customer_number", { length: 50 }),
  // Frakt etapp 2: the customer's förvalda fraktprodukt — a new shipment
  // inherits it when its order has no chosen product of its own.
  defaultFreightProductId: uuid("default_freight_product_id").references(() => freightProducts.id, { onDelete: "restrict" }),
  // Kundrabatt: a blanket percentage applied by the price resolver as the
  // last fallback — on the price-list or base price, never on top of a
  // customer-specific price or group rule (Monitor's "Rabatt" on the customer).
  discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }).notNull().default("0"),
  // Påslag per kund (#16, migration 0195): the customer's own generellt
  // påslag and materialpåslag — null = inherit (varugrupp → företaget), 0 =
  // explicitly 0 %. Only the PRICE markups; a value on either field gives the
  // customer's rows the Kalkylpris step in the price chain (price-resolver.ts,
  // markup-levels.ts). numeric(6,2) and 0–1000 like the varugrupp's.
  generalMarkupPercent: numeric("general_markup_percent", { precision: 6, scale: 2 }),
  materialMarkupPercent: numeric("material_markup_percent", { precision: 6, scale: 2 }),
  // Invoice address (fakturaadress) — the plain address/postalCode/city
  // fields above are the visiting address (besöksadress). Delivery
  // addresses live in customer_delivery_addresses.
  // invoice_name replaces the customer name in the invoice address block
  // when set (c/o, holding company, ...); null = the customer name.
  invoiceName: varchar("invoice_name", { length: 255 }),
  invoiceAddress: text("invoice_address"),
  invoicePostalCode: varchar("invoice_postal_code", { length: 20 }),
  invoiceCity: varchar("invoice_city", { length: 100 }),
  invoiceCountry: varchar("invoice_country", { length: 2 }),
  invoiceEmail: varchar("invoice_email", { length: 255 }),
  // Vårt leverantörsnummer — the number the customer files US under in their
  // own system (mirror of suppliers.our_customer_number). Free text, NOT
  // unique, no snapshot on the invoice: documents always print the current
  // value, same line as the supplier side.
  ourSupplierNumber: varchar("our_supplier_number", { length: 50 }),
  // Samlingsfaktura: the customer is billed through the collective invoicing
  // routine (one invoice per customer across all delivered orders) and the
  // ordinary POST /invoices is refused for them (409).
  collectiveInvoicing: boolean("collective_invoicing").notNull().default(false),
  // Faktura i vänteläge — the customer's invoices are reviewed before they
  // go out: Samlingsfakturering's Utfärda direkt leaves them as drafts, and
  // the invoice card reminds the user. Issuing by hand is unaffected.
  invoiceOnHold: boolean("invoice_on_hold").notNull().default(false),
  // Privatperson: sales documents print prices including VAT and the card
  // labels org_number as "Personnummer". Bookkeeping is unaffected.
  privatePerson: boolean("private_person").notNull().default(false),
  // Omvänd betalningsskyldighet för byggtjänster (Momskoder): a service row
  // to this Swedish customer gets the momskod OB instead of svensk moms.
  reverseChargeConstruction: boolean("reverse_charge_construction").notNull().default(false),
  // Visa tilläggspriser — default for the quote/confirmation print & mail
  // dialog, and what the invoice PDF follows at issue (configurator 4b).
  showConfigurationPrices: boolean("show_configuration_prices").notNull().default(false),
  // Kod på pallkort — the customer's own choice for the final (TILL KUND)
  // card; null = the system setting pallet_card_code (migration 0129).
  palletCardCode: palletCardCodeEnum("pallet_card_code"),
  // Överleverans (#24, migration 0172): null = Systemets förval.
  overDelivery: customerOverDeliveryEnum("over_delivery"),
  overDeliveryPercent: numeric("over_delivery_percent", { precision: 7, scale: 2 }),
  // Webbsida — free text, may lack a scheme ("www.example.se").
  // Fasta leveransdagar (delivery-days.ts): ISO weekdays 1–7, sorted, no
  // duplicates (normalized by zod); empty = no fixed days. Mode and transit
  // days null = the system default for the side (system_settings).
  deliveryWeekdays: smallint("delivery_weekdays").array().notNull().default(sql`'{}'::smallint[]`),
  deliveryDayMode: deliveryDayModeEnum("delivery_day_mode"),
  transitDays: smallint("transit_days"),
  website: varchar("website", { length: 255 }),
  // E-faktura (Peppol, migration 0133): Fakturaleverans and the customer's
  // Peppol-id as "scheme:value" (0007:5560000000). Null = derived from the
  // organisationsnummer ("0007:" + digits) at send time, never stored.
  invoiceDelivery: invoiceDeliveryEnum("invoice_delivery").notNull().default("email"),
  peppolId: varchar("peppol_id", { length: 60 }),
  // Valuta (migration 0145): the customer's currency (ISO 4217). A new order
  // takes it (and today's rate); the customer's särpriser (customer_prices)
  // are in it.
  currency: varchar("currency", { length: 3 }).notNull().default("SEK"),
  // Språk (Dokument på engelska #7, migration 0175): the language of the
  // customer's documents — quote/order confirmation/delivery note/pallet
  // card follow it when printed; the invoice stamps it at Utfärda
  // (invoices.language). DOCUMENT_LANGUAGES in @navet/shared; extend the
  // CHECK when a language is added.
  language: varchar("language", { length: 2 }).notNull().default("sv"),
  // Dröjsmålsränta (migration 0151): whether the customer's overdue SEK
  // invoices are offered in Räntefakturering (förval ja), the Avtalad
  // räntesats (the TOTAL rate in %, replacing referensränta + marginal; null
  // = enligt räntelagen) and whether förseningsersättning (450 kr,
  // inkassokostnadslagen 4 a §) is charged — ignored for a privatperson.
  lateInterest: boolean("late_interest").notNull().default(true),
  lateInterestRate: numeric("late_interest_rate", { precision: 5, scale: 2 }),
  lateFee: boolean("late_fee").notNull().default(true),
  // Fakturakund (migration 0230): the customer the invoices for this
  // customer's orders go to — the default a new quote/order copies to
  // sales_orders.invoice_customer_id. null = the customer itself. Never a
  // chain: a customer that has one cannot be someone else's, and the one
  // chosen has none of its own (checked in the service under both rows'
  // locks — a CHECK cannot see the other row).
  invoiceCustomerId: uuid("invoice_customer_id").references((): AnyPgColumn => customers.id, { onDelete: "restrict" }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("customers_invoice_customer_not_self", sql`${table.invoiceCustomerId} <> ${table.id}`),
  // "Fakturakund åt" on the card, the chain check and the restrict FK's lookup.
  index("idx_customers_invoice_customer").on(table.invoiceCustomerId).where(sql`invoice_customer_id IS NOT NULL`),
  check("customers_delivery_weekdays", sql`${table.deliveryWeekdays} <@ '{1,2,3,4,5,6,7}'::smallint[]`),
  check("customers_transit_days", sql`${table.transitDays} between 0 and 60`),
  check("customers_currency_format", sql`${table.currency} ~ '^[A-Z]{3}$'`),
  check("customers_language_valid", sql`${table.language} IN ('sv', 'en')`),
  check("customers_late_interest_rate", sql`${table.lateInterestRate} IS NULL OR ${table.lateInterestRate} >= 0`),
  check(
    "customers_markups_range",
    sql`(${table.generalMarkupPercent} is null or ${table.generalMarkupPercent} between 0 and 1000) and (${table.materialMarkupPercent} is null or ${table.materialMarkupPercent} between 0 and 1000)`
  ),
  // A percentage only with Tillåt — Tillåt inte and Systemets förval have none.
  check(
    "customers_over_delivery_percent",
    sql`${table.overDeliveryPercent} IS NULL OR (${table.overDelivery} = 'allow' AND ${table.overDeliveryPercent} >= 0)`
  ),
]);

// Multiple delivery addresses per customer; at most one is the default,
// enforced by the partial unique index (same pattern as the primary
// contact). Selected per sales order via sales_orders.delivery_address_id.
export const customerDeliveryAddresses = pgTable(
  "customer_delivery_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 100 }).notNull(),
    address: text("address").notNull(),
    postalCode: varchar("postal_code", { length: 20 }),
    city: varchar("city", { length: 100 }),
    country: varchar("country", { length: 2 }).notNull().default("SE"),
    isDefault: boolean("is_default").notNull().default(false),
    // Engångsadress: typed in on a single order (Ny leveransadress) without
    // Spara på kunden. It lives here so every reader of an order's delivery
    // address (documents, pick list, freight) works through the same FK, but
    // it is hidden from the customer's list, the order's address picker and
    // the import's matching — and deleted again when the order switches to
    // another address. Never the default.
    oneOff: boolean("one_off").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_delivery_addresses_one_default").on(table.customerId).where(sql`${table.isDefault}`),
    check("customer_delivery_addresses_one_off_not_default", sql`not (${table.oneOff} and ${table.isDefault})`),
  ]
);

// Multiple contacts per customer; at most one is the primary contact
// (huvudkontakt), enforced by the partial unique index.
export const customerContacts = pgTable(
  "customer_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 50 }),
    mobile: varchar("mobile", { length: 50 }),
    email: varchar("email", { length: 255 }),
    comment: text("comment"),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_contacts_one_primary").on(table.customerId).where(sql`${table.isPrimary}`),
  ]
);

// C3 Kundpriser: named price lists (chain level 3). Own register in sales —
// the generic register module serves bare arrays and cannot host per-article
// row subresources.
export const priceLists = pgTable("price_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: varchar("code", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  // Valuta (migration 0145): the list's prices are in this currency — the
  // price chain only uses a list in the order's own currency.
  currency: varchar("currency", { length: 3 }).notNull().default("SEK"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [check("price_lists_currency_format", sql`${table.currency} ~ '^[A-Z]{3}$'`)]);

// Price per (list, article, quantity break). Prices are in the article's
// BASE unit, like sales_order_rows.unit_price. from_quantity 1 = the plain
// single-tier price; resolution picks the highest break <= ordered quantity.
export const priceListRows = pgTable(
  "price_list_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    priceListId: uuid("price_list_id")
      .notNull()
      .references(() => priceLists.id, { onDelete: "cascade" }),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "restrict" }),
    fromQuantity: numeric("from_quantity", { precision: 14, scale: 4 }).notNull().default("1"),
    unitPrice: numeric("unit_price", { precision: 14, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.priceListId, table.articleId, table.fromQuantity),
    // The unique index starts on the list: the article card's Försäljning tab
    // and the FK check when an article is deleted read per article (0210).
    index("idx_price_list_rows_article").on(table.articleId),
  ]
);

// Customer-specific rules (chain levels 1-2): per article OR article group
// (exactly one), carrying a special price OR a discount% on the customer's
// list/base price (exactly one). Both pairs are CHECK-enforced — the zod
// layer validates first, the constraint is the race-proof guarantee.
export const customerPrices = pgTable(
  "customer_prices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "restrict" }),
    articleGroupId: uuid("article_group_id").references(() => articleGroups.id, { onDelete: "restrict" }),
    fromQuantity: numeric("from_quantity", { precision: 14, scale: 4 }).notNull().default("1"),
    unitPrice: numeric("unit_price", { precision: 14, scale: 4 }),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }),
    // Ställpris — a one-off charge per order row, in the rule's own currency
    // (like unit_price). A new quote/order row on a rule with a ställpris
    // gets a linked row with the Ställkostnadsartikel (setup_for_row_id
    // below). Null = none.
    setupPrice: numeric("setup_price", { precision: 14, scale: 4 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("customer_prices_setup_price_nonnegative", sql`setup_price IS NULL OR setup_price >= 0`),
    check("customer_prices_target_check", sql`(article_id IS NULL) <> (article_group_id IS NULL)`),
    check("customer_prices_value_check", sql`(unit_price IS NULL) <> (discount_percent IS NULL)`),
    uniqueIndex("uq_customer_prices_article")
      .on(table.customerId, table.articleId, table.fromQuantity)
      .where(sql`article_id IS NOT NULL`),
    uniqueIndex("uq_customer_prices_group")
      .on(table.customerId, table.articleGroupId, table.fromQuantity)
      .where(sql`article_group_id IS NOT NULL`),
    // Both unique indexes start on the customer: the article card's
    // Försäljning tab reads per article and per article group, and so do the
    // restrict FK checks when an article or a group is deleted (0210).
    index("idx_customer_prices_article").on(table.articleId).where(sql`article_id IS NOT NULL`),
    index("idx_customer_prices_article_group").on(table.articleGroupId).where(sql`article_group_id IS NOT NULL`),
  ]
);

// Kundens artikelnummer — what a customer calls one of our articles
// (Monitor's Kundkopplingar, "Kundens art.nr"). One per customer and article,
// edited on the customer card and printed as "Ert art.nr" on the sales
// documents. Read live at print time, like the article's own fields.
export const customerArticleNumbers = pgTable(
  "customer_article_numbers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    customerArticleNumber: varchar("customer_article_number", { length: 50 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("customer_article_numbers_customer_article_unique").on(table.customerId, table.articleId),
    index("idx_customer_article_numbers_article").on(table.articleId),
  ]
);

export const salesOrders = pgTable("sales_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  // KO-5001, KO-5002, ... (Kundorder) — issued by number-series.ts's
  // getNextOrderNumber (key "sales_order") at insert time.
  orderNumber: varchar("order_number", { length: 20 }).notNull().unique(),
  // Offerter (migration 0138): a quote created as such gets an OF- number
  // (key "quote") written to BOTH order_number and quote_number; when it
  // becomes an order, updateStatus gives order_number the next KO- number and
  // quote_number stays as the reference. Null for orders created confirmed
  // (Ny kundorder) and for quotes created before 0138 (they keep their KO-).
  // Whether a row is a quote or an order is derived (salesDocumentKind).
  quoteNumber: varchar("quote_number", { length: 20 }).unique(),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "restrict" }),
  // The customer's own PO number and contact reference for the order —
  // printed on the quote/order confirmation and the pick list.
  customerOrderNumber: varchar("customer_order_number", { length: 50 }),
  // Kundens förfrågan (migration 0139): the customer's own inquiry/RFQ
  // reference — what a quote answers, when there is no PO number yet.
  // Printed as "Er förfrågan:" on the quote and the order confirmation.
  customerInquiryNumber: varchar("customer_inquiry_number", { length: 50 }),
  customerReference: varchar("customer_reference", { length: 100 }),
  // Which of the customer's delivery addresses this order ships to.
  deliveryAddressId: uuid("delivery_address_id").references(() => customerDeliveryAddresses.id, {
    onDelete: "set null",
  }),
  // Snapshotted from the customer at creation (like the PO's currency) —
  // editable on the order, printed on quote/order confirmation when set.
  deliveryTermId: uuid("delivery_term_id").references(() => deliveryTerms.id, { onDelete: "restrict" }),
  paymentTermId: uuid("payment_term_id").references(() => paymentTerms.id, { onDelete: "restrict" }),
  carrierId: uuid("carrier_id").references(() => carriers.id, { onDelete: "restrict" }),
  // Frakt på offert (2026-10-08): the transport product chosen with "Lägg till
  // frakt", Sendify's price when it was added, and the last rates answer for the
  // order (rows are picked by id, never by a client price). A shipment booked
  // from this order inherits product + price as its choice.
  freightProductId: uuid("freight_product_id").references(() => freightProducts.id, { onDelete: "restrict" }),
  freightCarrierPrice: numeric("freight_carrier_price", { precision: 14, scale: 2 }),
  freightQuote: jsonb("freight_quote").$type<StoredRates>(),
  // Kostnadsställen och projekt (migration 0149): the order's dimensions —
  // the default for the invoice rows billed from it (the poster puts them on
  // the revenue row). Header fields, editable like the terms.
  costCenterId: uuid("cost_center_id").references(() => costCenters.id, { onDelete: "restrict" }),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "restrict" }),
  status: salesOrderStatusEnum("status").notNull().default("quote"),
  // Leveransdatum — the date promised to the customer.
  expectedDeliveryDate: date("expected_delivery_date"),
  // Önskat leveransdatum (leveranstid mot kundens datum, etapp 3, migration
  // 0250): the date the customer asked for. A new order's Leveransdatum
  // follows it unless another is given; the check's Använd X changes only
  // Leveransdatum, so the wish stays. Never printed (the PDFs print the
  // promise); read by Leveranstidskontrollen as "Kundens önskade datum".
  requestedDeliveryDate: date("requested_delivery_date"),
  note: text("note"),
  // Uppföljning av offerter: `quoted` = created as a quote (Ny kundorder
  // confirms at once and is NOT a quote — only quoted orders count in the
  // hit rate; backfilled true for the quotes open at migration 0135).
  // quote_valid_until = Giltig t.o.m., printed on the quote; expiry is
  // derived (status quote and the date before today), never a status.
  quoted: boolean("quoted").notNull().default(false),
  quoteValidUntil: date("quote_valid_until"),
  // Förlorad: set by lose (reason required there) or by the manual status
  // override (no reason — "Ingen orsak angiven"); cleared on reopen.
  lostReasonId: uuid("lost_reason_id").references(() => quoteLossReasons.id, { onDelete: "restrict" }),
  lostNote: text("lost_note"),
  lostAt: timestamp("lost_at", { withTimezone: true }),
  lostBy: uuid("lost_by").references(() => users.id, { onDelete: "set null" }),
  // Bumped by 1 on every content change (header/terms/rows) — never by
  // status transitions or deliveries. Printed on quote/order confirmation.
  revision: integer("revision").notNull().default(1),
  // Valuta (migration 0145): the order's currency (snapshotted from the
  // customer at creation, changeable only while the order has no rows) and
  // its rate, SEK per 1 unit (today's rate at creation, editable in the
  // header as a quote or confirmed order). Every price on the order is in
  // its currency; SEK orders have rate 1.
  currency: varchar("currency", { length: 3 }).notNull().default("SEK"),
  exchangeRate: numeric("exchange_rate", { precision: 14, scale: 6 }).notNull().default("1"),
  // Påslag på offert och order (#16 etapp 3, migration 0196): the order's
  // own generellt påslag and materialpåslag — null = inherit (kund →
  // varugrupp → företaget), 0 = explicitly 0 %. Only the PRICE markups; a
  // value on either gives the order's rows the Kalkylpris step of the price
  // chain, and a change reprices the rows priced from it (calculated_price,
  // not delivered, not invoiced) in the header's own transaction. Set on the
  // order card only — never on create, never by an API client. A quote that
  // is confirmed is the same row, so the markups follow it. numeric(6,2) and
  // 0–1000 like the customer's and the varugrupp's.
  generalMarkupPercent: numeric("general_markup_percent", { precision: 6, scale: 2 }),
  materialMarkupPercent: numeric("material_markup_percent", { precision: 6, scale: 2 }),
  // Legacy pre-C1 stamp: orders invoiced before the invoice module got an
  // FA- number written straight onto the order. Never written since C1 —
  // invoicing (partial and collective) lives in invoices/invoice_rows.
  // Skapa kundorder från offert (migration 0212): the quote this order was
  // created from — a COPY of it, the quote stays (status ordered) and may
  // give more orders. Only orders made that way carry it; a quote confirmed
  // the old way is the same row and has none. restrict: the quote cannot be
  // deleted from under its orders.
  sourceQuoteId: uuid("source_quote_id").references((): AnyPgColumn => salesOrders.id, { onDelete: "restrict" }),
  // Fakturakund (migration 0230): the customer this order is invoiced to —
  // copied from customers.invoice_customer_id at creation, changeable in the
  // header. null = the ordering customer. Prices, statistics and deliveries
  // stay the ordering customer's; only the invoice (its customer, and so
  // address, VAT, language, terms, ledger) follows this. Every reader of
  // "who is billed" uses coalesce(invoice_customer_id, customer_id).
  invoiceCustomerId: uuid("invoice_customer_id").references(() => customers.id, { onDelete: "restrict" }),
  invoiceNumber: varchar("invoice_number", { length: 20 }).unique(),
  invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("sales_orders_currency_format", sql`${table.currency} ~ '^[A-Z]{3}$'`),
  check("sales_orders_sek_rate", sql`${table.currency} <> 'SEK' OR ${table.exchangeRate} = 1`),
  check("sales_orders_rate_positive", sql`${table.exchangeRate} > 0`),
  check(
    "sales_orders_markups_range",
    sql`(${table.generalMarkupPercent} is null or ${table.generalMarkupPercent} between 0 and 1000) and (${table.materialMarkupPercent} is null or ${table.materialMarkupPercent} between 0 and 1000)`
  ),
  check("sales_orders_source_quote_not_self", sql`${table.sourceQuoteId} <> ${table.id}`),
  check("sales_orders_invoice_customer_not_orderer", sql`${table.invoiceCustomerId} <> ${table.customerId}`),
  // The invoice dialog's and the collective run's "orders billed to X".
  index("idx_sales_orders_invoice_customer").on(table.invoiceCustomerId).where(sql`invoice_customer_id IS NOT NULL`),
  // The quote card's "Ordrar från offerten" and the restrict FK's lookup.
  index("idx_sales_orders_source_quote").on(table.sourceQuoteId).where(sql`source_quote_id IS NOT NULL`),
]);

// The same article may appear on several rows (0177) — split deliveries with
// their own dates; configured rows (4b) of one template may repeat too.
export const salesOrderRows = pgTable(
  "sales_order_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    salesOrderId: uuid("sales_order_id")
      .notNull()
      .references(() => salesOrders.id, { onDelete: "cascade" }),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "restrict" }),
    quantityOrdered: numeric("quantity_ordered", { precision: 14, scale: 4 }).notNull(),
    quantityDelivered: numeric("quantity_delivered", { precision: 14, scale: 4 }).notNull().default("0"),
    unitPrice: numeric("unit_price", { precision: 14, scale: 4 }).notNull(),
    // C3: row discount in percent, printed on documents. Baked into the
    // invoice row's lineAmount — never a separate ledger figure.
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }).notNull().default("0"),
    // Display unit the row was entered in (null = the article's base unit).
    // Quantities/price are always stored in the base unit; unit_factor is the
    // article's quantity_per_base snapshotted at entry time.
    unitId: uuid("unit_id").references(() => units.id, { onDelete: "restrict" }),
    unitFactor: numeric("unit_factor", { precision: 16, scale: 6 }),
    // Leveransdatum for THIS row when it differs from the order's — null =
    // follow sales_orders.expected_delivery_date. Effective date =
    // coalesce(row, header), the day the customer gets the goods.
    expectedDeliveryDate: date("expected_delivery_date"),
    // Önskat leveransdatum for THIS row (0250) — null = the order's. A new
    // row with its own wish and no own Leveransdatum gets the wish as its
    // Leveransdatum too.
    requestedDeliveryDate: date("requested_delivery_date"),
    // Konfigurator 4b: a beställningsvara row keeps the template as article
    // and its choices, labels and price split here (OrderRowConfiguration in
    // @navet/shared). null = ordinary row.
    configuration: jsonb("configuration"),
    // Konfigurator 4c: the configuration's förkalkyl at the row's quantity
    // (OrderRowConfigurationCost) — what the row's margin is measured
    // against. Its own column on purpose: `configuration` is copied to the
    // invoice row and returned to OAuth clients; our self cost is neither's
    // business. Written by sales on create, Ändra konfiguration and every
    // quantity change.
    configurationCost: jsonb("configuration_cost"),
    // Ställkostnad: this row is the setup charge of the row it points at
    // (the customer price's ställpris on the Ställkostnadsartikel). The
    // freight lookup (setFreightRow) skips these rows. set null: the charge
    // stays a plain row if its article row goes (the service removes an
    // undelivered one with it).
    setupForRowId: uuid("setup_for_row_id").references((): AnyPgColumn => salesOrderRows.id, { onDelete: "set null" }),
    // Påslag per kund och order (#16, migration 0197 — replaced 0195's
    // calculated_price boolean): where the à-pris came from
    // (salesRowPriceOriginEnum). Set by the server only: the chain's step
    // when the à-pris and the rabatt are omitted, manual when either is sent
    // (on a PATCH only when it differs from the stored one — the card always
    // resends them). The default is manual, so a row written without an
    // origin (ställkostnad, frakt) is never repriced; 0197 made the old
    // calculated rows "calculated" and every other existing row "manual".
    // A change of the order's markups reprices the chain and calculated rows.
    priceOrigin: salesRowPriceOriginEnum("price_origin").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The same article may sit on several rows (split deliveries with their
    // own dates). Plain index: the row lookups by order need it; the single
    // freight row is guarded by setFreightRow's find-or-add under the
    // order's row lock, not by the database.
    index("idx_sales_order_rows_order_article").on(table.salesOrderId, table.articleId),
  ]
);

// Leveranstillfälle (delivery occasion) — C2. One row per utleverans event,
// so a följesedel can document exactly what shipped THAT time. Deliveries
// before this table exist only as sales_order_rows.quantity_delivered
// accumulators and get no delivery note — the history was never grouped and
// is not reconstructable. stock_transactions is deliberately untouched: its
// referenceId stays the sales order id (existing readers depend on that);
// the occasion grouping lives here. deliveryNumber comes from the
// number_series key "delivery" (FS- prefix, seeded in the C2 migration).
export const deliveries = pgTable(
  "deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    salesOrderId: uuid("sales_order_id")
      .notNull()
      .references(() => salesOrders.id, { onDelete: "restrict" }),
    deliveryNumber: varchar("delivery_number", { length: 20 }).notNull().unique(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [index("idx_deliveries_order").on(table.salesOrderId)]
);

export const deliveryRows = pgTable(
  "delivery_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => deliveries.id, { onDelete: "cascade" }),
    salesOrderRowId: uuid("sales_order_row_id")
      .notNull()
      .references(() => salesOrderRows.id, { onDelete: "restrict" }),
    quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
    // Set when the row was undone; the row stays (the följesedel number is
    // never reused). A följesedel whose rows are all undone counts as undone.
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneBy: uuid("undone_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [index("idx_delivery_rows_delivery").on(table.deliveryId)]
);

// Ångra utleverans (migration 0132, split per location in 0179): where each
// part of a delivery row's goods was taken from and the stock movement that
// took it — the undo puts every part back exactly there. One delivery row
// has one part per location the automatic allocation drew from (Uttag där
// saldot finns), or exactly one when a location was chosen. A delivery row
// without parts (a 0132 backfill that could not pair) is never undoable.
export const deliveryRowLocations = pgTable(
  "delivery_row_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliveryRowId: uuid("delivery_row_id")
      .notNull()
      .references(() => deliveryRows.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id, { onDelete: "restrict" }),
    quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
    stockTransactionId: uuid("stock_transaction_id")
      .notNull()
      .references(() => stockTransactions.id, { onDelete: "restrict" }),
  },
  (table) => [
    index("idx_delivery_row_locations_row").on(table.deliveryRowId),
    index("delivery_row_locations_by_stock_transaction").on(table.stockTransactionId),
  ]
);

// Serienummer skapas vid utleverans (#8 etapp 2, beslut 16–18; migration
// 0216): the serial numbers a delivery row GAVE its styck. The stock of such
// an article is untracked (its stock rows carry no batch), so the number
// cannot stand on the stock row — this link is where the trace of the number
// begins (number → följesedel → kund). One number is given ONCE per article
// (stock_batches' unique index) and to one delivery row (the primary key on
// the number). Ångra utleverans keeps the rows: the numbers of an undone
// delivery row are BURNT — derived from delivery_rows.undone_at, never
// stored — and a new delivery gets new ones.
export const deliveryRowSerials = pgTable(
  "delivery_row_serials",
  {
    batchId: uuid("batch_id")
      .primaryKey()
      .references(() => stockBatches.id, { onDelete: "restrict" }),
    deliveryRowId: uuid("delivery_row_id")
      .notNull()
      .references(() => deliveryRows.id, { onDelete: "cascade" }),
  },
  (table) => [index("idx_delivery_row_serials_row").on(table.deliveryRowId)]
);

// Kundfaktura (customer invoice) — C1. The invoice is its own document,
// decoupled from the order: draft → issued → paid, cancellable only as a
// draft (corrections after issue go through a credit note). The FA number
// is allocated at ISSUE time (unbroken series — cancelled drafts never burn
// numbers); legacy orders invoiced before C1 keep their stamp on
// sales_orders.invoice_number and are never touched by this module.
export const invoiceStatusEnum = pgEnum("invoice_status", ["draft", "issued", "paid", "cancelled"]);
export const invoiceTypeEnum = pgEnum("invoice_type", ["invoice", "credit"]);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Null while draft; assigned from the number_series key "invoice" (FA-)
    // atomically with the draft → issued transition.
    invoiceNumber: varchar("invoice_number", { length: 20 }).unique(),
    type: invoiceTypeEnum("type").notNull().default("invoice"),
    // Credit notes reference the invoice they correct. Restrict: an invoice
    // with credits must stay readable.
    creditedInvoiceId: uuid("credited_invoice_id").references((): AnyPgColumn => invoices.id, {
      onDelete: "restrict",
    }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    paymentTermId: uuid("payment_term_id").references(() => paymentTerms.id, { onDelete: "restrict" }),
    status: invoiceStatusEnum("status").notNull().default("draft"),
    // Valuta (migration 0145): the order's currency (a free invoice: the
    // customer's). exchange_rate is SEK per 1 unit: 1 for SEK; for another
    // currency null in draft (decided at Utfärda = the invoice date's rate)
    // unless typed in on the draft (exchange_rate_manual). A credit note
    // takes its source invoice's currency and rate. gross_amount_sek =
    // the receivable in SEK, toSek(brutto), stamped at issue (positive like
    // the rows — the credit sign is applied by invoices.type).
    currency: varchar("currency", { length: 3 }).notNull().default("SEK"),
    exchangeRate: numeric("exchange_rate", { precision: 14, scale: 6 }),
    exchangeRateManual: boolean("exchange_rate_manual").notNull().default(false),
    grossAmountSek: numeric("gross_amount_sek", { precision: 14, scale: 2 }),
    invoiceDate: date("invoice_date"),
    dueDate: date("due_date"),
    ocrNumber: varchar("ocr_number", { length: 30 }),
    // Value snapshots frozen at issue so reprints stay stable regardless of
    // later customer/register edits. Null while draft.
    customerName: varchar("customer_name", { length: 255 }),
    // The customer's number at issue time — nullable: invoices issued before
    // the customer-number feature simply don't print it (no backfill).
    customerNumber: varchar("customer_number", { length: 50 }),
    invoiceAddress: text("invoice_address"),
    invoicePostalCode: varchar("invoice_postal_code", { length: 20 }),
    invoiceCity: varchar("invoice_city", { length: 100 }),
    // Snapshot of the recipient's country at issue; printed only when ≠ SE.
    invoiceCountry: varchar("invoice_country", { length: 2 }),
    orgNumber: varchar("org_number", { length: 20 }),
    vatNumber: varchar("vat_number", { length: 30 }),
    // Privatperson snapshot: the PDF prints prices including VAT. Frozen at
    // issue like the fields above (false while draft — drafts never print).
    privatePerson: boolean("private_person").notNull().default(false),
    // Språk (#7): the customer's document language stamped at issue — the
    // archived PDF, the reprints and the reminders are written in it. A
    // draft follows the customer's current language instead ('sv' here
    // until issued; invoices issued before 0175 were written in Swedish).
    language: varchar("language", { length: 2 }).notNull().default("sv"),
    paymentTermCode: varchar("payment_term_code", { length: 50 }),
    paymentTermName: varchar("payment_term_name", { length: 100 }),
    note: text("note"),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    // B2 automatkontering: the booked verification created atomically with
    // the draft → issued transition. Null while draft; restrict — a booked
    // verification with an invoice pointing at it must stay readable.
    verificationId: uuid("verification_id").references(() => verifications.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_invoices_customer").on(table.customerId),
    index("idx_invoices_status").on(table.status),
    index("idx_invoices_credited").on(table.creditedInvoiceId),
    index("idx_invoices_verification").on(table.verificationId),
    // Kundreskontra (B3): the open-items list orders by due date and filters
    // "endast förfallna" on it; the OCR lookup matches an incoming payment
    // reference. NOT unique — the OCR is a pure function of the unique FA
    // number, so uniqueness is already guaranteed upstream and an index that
    // enforced it would only add a way for a repair script to fail.
    index("idx_invoices_due_date").on(table.dueDate),
    index("idx_invoices_ocr").on(table.ocrNumber),
    // Valuta: SEK ⇒ rate 1 (or not yet set) and never a typed rate; a typed
    // rate is a rate.
    check(
      "invoices_sek_rate",
      sql`${table.currency} <> 'SEK' OR ((${table.exchangeRate} IS NULL OR ${table.exchangeRate} = 1) AND NOT ${table.exchangeRateManual})`
    ),
    check("invoices_rate_positive", sql`${table.exchangeRate} IS NULL OR ${table.exchangeRate} > 0`),
    check("invoices_manual_rate_set", sql`NOT ${table.exchangeRateManual} OR ${table.exchangeRate} IS NOT NULL`),
    check("invoices_language_valid", sql`${table.language} IN ('sv', 'en')`),
  ]
);

// Invoice lines. articleId is nullable (free/freight/rounding rows) and
// there is deliberately NO unique(invoiceId, articleId): partial and
// consolidated invoicing legitimately repeat an article. Credit-note rows
// are stored POSITIVE — the sign is applied by invoices.type in exactly two
// places (the invoiced-quantity aggregation and the PDF rendering).
export const invoiceRows = pgTable(
  "invoice_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    articleId: uuid("article_id").references(() => articles.id, { onDelete: "restrict" }),
    // The delfakturering link: which order row this line settles. Restrict —
    // the derived invoiced-quantity audit trail must not lose its anchor.
    salesOrderRowId: uuid("sales_order_row_id").references(() => salesOrderRows.id, { onDelete: "restrict" }),
    // Frakt etapp 2: the shipment this freight line bills. Restrict — the
    // link is the double-billing guard. The partial unique index below cannot
    // see the invoice's status, so cancelling a draft clears the link and
    // credit rows never carry it.
    shipmentId: uuid("shipment_id").references(() => shipments.id, { onDelete: "restrict" }),
    description: varchar("description", { length: 255 }).notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
    unitPrice: numeric("unit_price", { precision: 14, scale: 4 }).notNull(),
    // C3: row discount in percent, printed on documents. Baked into the
    // invoice row's lineAmount — never a separate ledger figure.
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }).notNull().default("0"),
    // Display unit snapshot — same pattern as sales_order_rows.
    unitId: uuid("unit_id").references(() => units.id, { onDelete: "restrict" }),
    unitFactor: numeric("unit_factor", { precision: 16, scale: 6 }),
    // Momskod (migration 0142): decides the revenue/VAT accounts and the
    // invoice text. vat_rate stays as the snapshot of the code's rate the
    // VAT amount was computed with.
    vatCodeId: uuid("vat_code_id")
      .notNull()
      .references(() => vatCodes.id, { onDelete: "restrict" }),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
    lineAmount: numeric("line_amount", { precision: 14, scale: 2 }).notNull(),
    vatAmount: numeric("vat_amount", { precision: 14, scale: 2 }).notNull(),
    // Valuta (migration 0145): the row's net in SEK exactly as the F
    // verification booked it — the restmetod's share (invoiceSekAmounts,
    // öresresten included), stamped at Utfärda in the issue transaction;
    // null on a draft. Positive like line_amount (the sign is invoices.type).
    // The periodisk sammanställning sums it, so its EUV/EUT amounts are the
    // booked SEK and reconcile with ruta 35/39 whatever the invoice currency.
    lineAmountSek: numeric("line_amount_sek", { precision: 14, scale: 2 }),
    // Leveransdatum (ML 17 kap. 24 § p. 7): the last non-undone delivery day
    // of the order row the invoice row bills; null = not delivered.
    deliveryDate: date("delivery_date"),
    // Konfigurator 4b: copy of the order row's configuration when the row was
    // linked (or of the credited invoice row); written once with the row,
    // never updated on an issued invoice.
    configuration: jsonb("configuration"),
    // Kostnadsställen och projekt (migration 0149): defaulted from the order
    // header, else the article group's Kostnadsställe (förval); the F
    // verification carries them on the revenue row only.
    costCenterId: uuid("cost_center_id").references(() => costCenters.id, { onDelete: "restrict" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "restrict" }),
    // Dröjsmålsränta (migration 0151): the row's own revenue account — wins
    // over the konteringsregel and the momskod's account in the poster.
    // Written by Räntefakturering (8313 for the interest, 3990 for the
    // förseningsersättning), copied by a credit note, never client input.
    revenueAccount: varchar("revenue_account", { length: 4 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_invoice_rows_invoice").on(table.invoiceId),
    index("idx_invoice_rows_order_row").on(table.salesOrderRowId),
    uniqueIndex("invoice_rows_shipment_unique").on(table.shipmentId).where(sql`${table.shipmentId} IS NOT NULL`),
  ]
);

// Betalningspåminnelse (payment reminder) — B3. One row per reminder sent for
// an invoice: the level (1, 2, 3 ...), the statutory one-time fee it charged
// (0 for a fee-free reminder) and the K verification that booked that fee.
// There is no status and no "cancelled" — a reminder is an event that either
// happened or did not, and the row is only ever written after the email has
// actually left the building (see invoice.service.ts's sendReminder).
//
// The fee is what makes this table part of the open-item arithmetic: it is
// the third term of open-amounts.ts's formula, so charging it raises what the
// customer owes and the invoice cannot close until invoice + fee are settled.
export const invoiceReminders = pgTable(
  "invoice_reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Restrict: the derived open amount must never lose its anchor (same rule
    // as customer_payment_rows.invoiceId).
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    // 1 for the first reminder, then +1 per reminder — printed as
    // "Betalningspåminnelse {level}" on the PDF. Deliberately NOT unique per
    // invoice: two reminders sent in the same second are a duplicate mailing,
    // not a data-integrity failure, and refusing the second one after its
    // email already went out would be the worse outcome.
    level: integer("level").notNull(),
    // The fee charged BY this reminder (kr), 0 for a fee-free one.
    fee: numeric("fee", { precision: 14, scale: 2 }).notNull().default("0"),
    // The K verification that booked the fee — null for a fee-free reminder.
    // Restrict, like every other verification link in this schema.
    feeVerificationId: uuid("fee_verification_id").references(() => verifications.id, { onDelete: "restrict" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_invoice_reminders_invoice").on(table.invoiceId),
    // THE statutory guarantee (lag om ersättning för inkassokostnader): a
    // påminnelseavgift may be charged ONCE per invoice. The service's own
    // pre-check gives the friendly 409; this partial index is what makes a
    // second fee impossible for any writer, including a racing transaction
    // that never took the invoice's row lock.
    uniqueIndex("invoice_reminders_one_fee").on(table.invoiceId).where(sql`${table.fee} > 0`),
  ]
);

// Arkiverade fakturadokument — the PDF exactly as issued/sent. An issued
// invoice (or credit note) and every sent betalningspåminnelse is a
// verifikation (bokföringslagen 5 kap 6 §) whose copy must stay unchanged
// for 7 år (7 kap). Rendering again later would follow LIVE company data
// (bankgiro, address, logo, vårt leverantörsnr hos er) — so the PDF is
// stored once and every reprint/email serves these bytes. Never updated or
// deleted: no code path writes anything but an insert, and both FKs are
// restrict. kind "invoice" is one per invoice; "reminder" one per reminder.
export const invoiceDocuments = pgTable(
  "invoice_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    kind: varchar("kind", { length: 20 }).notNull(), // "invoice" | "reminder"
    reminderId: uuid("reminder_id").references(() => invoiceReminders.id, { onDelete: "restrict" }),
    filename: varchar("filename", { length: 255 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_invoice_documents_invoice").on(table.invoiceId),
    uniqueIndex("invoice_documents_one_invoice_pdf").on(table.invoiceId).where(sql`${table.kind} = 'invoice'`),
    uniqueIndex("invoice_documents_one_per_reminder").on(table.reminderId),
    check(
      "invoice_documents_kind",
      sql`(${table.kind} = 'invoice' and ${table.reminderId} is null) or (${table.kind} = 'reminder' and ${table.reminderId} is not null)`
    ),
  ]
);

// Kundbetalning (customer payment) — B3. One registration per received
// payment: BET-1, BET-2 ... allocated inside the registration transaction,
// one customer per payment, and one row per open item it settles. There is
// deliberately NO status enum: "Makulerad" is derived from cancelledAt (the
// nullfälts-model), because a payment only ever has two states and the
// cancellation carries three facts (when, by whom, with which omföring) that
// a status column could not.
export const customerPayments = pgTable(
  "customer_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentNumber: varchar("payment_number", { length: 20 }).notNull().unique(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    paymentDate: date("payment_date").notNull(),
    // The betalkonto the money landed on, picked per payment from the active
    // chart of accounts — snapshotted as a NUMBER (the verification rows carry
    // the account id) so a later renumbering cannot rewrite history.
    bankAccountNumber: varchar("bank_account_number", { length: 4 }).notNull(),
    // The BANK part only: 0 for a pure kvittning between open items. In the
    // payment's currency.
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    // Valuta (migration 0145): the invoices' currency — one payment never
    // mixes currencies. amount_sek is the SEK that landed on (or, for a
    // refund, left) the bank account (= amount for SEK) and bank_fee_sek the
    // bank's fee in SEK (0 for SEK); the difference to the SEK the rows
    // release is booked as kursvinst/kursförlust.
    currency: varchar("currency", { length: 3 }).notNull().default("SEK"),
    amountSek: numeric("amount_sek", { precision: 14, scale: 2 }).notNull(),
    bankFeeSek: numeric("bank_fee_sek", { precision: 14, scale: 2 }).notNull().default("0"),
    note: text("note"),
    // The K verification booked in the same transaction as the registration.
    // NULL for a pure kvittning, which moves nothing in the ledger and is
    // therefore not a bokföringshändelse (see verification-poster.ts).
    // Restrict — a booked verification with a payment pointing at it must stay
    // readable.
    verificationId: uuid("verification_id").references(() => verifications.id, { onDelete: "restrict" }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
    // The omföring booked when the payment was cancelled — null both for a
    // payment that never booked anything and for one whose verification had
    // already been reversed manually.
    cancellationVerificationId: uuid("cancellation_verification_id").references(() => verifications.id, {
      onDelete: "restrict",
    }),
    // Bankfiler: the credit entry this payment booked. A cancelled payment
    // frees the entry again (the partial index only counts live payments).
    bankFileEntryId: uuid("bank_file_entry_id").references(() => bankFileEntries.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_customer_payments_customer").on(table.customerId),
    index("idx_customer_payments_verification").on(table.verificationId),
    index("idx_customer_payments_cancellation").on(table.cancellationVerificationId),
    uniqueIndex("customer_payments_entry_live")
      .on(table.bankFileEntryId)
      .where(sql`${table.cancelledAt} is null and ${table.bankFileEntryId} is not null`),
    // A SEK payment moves exactly its amount and has no fee of its own.
    check(
      "customer_payments_sek_amounts",
      sql`${table.currency} <> 'SEK' OR (${table.amountSek} = ${table.amount} AND ${table.bankFeeSek} = 0)`
    ),
    check("customer_payments_bank_fee_non_negative", sql`${table.bankFeeSek} >= 0`),
  ]
);

// What one payment settles, one row per open item (invoice or credit note).
// Both amounts are SIGNED: appliedAmount is the cash part (positive settles an
// invoice, negative settles a credit note) and writeOffAmount is the
// server-computed tolerance difference. What actually leaves the open item is
// their sum — see open-amounts.ts, the single aggregation authority.
export const customerPaymentRows = pgTable(
  "customer_payment_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => customerPayments.id, { onDelete: "cascade" }),
    // Restrict: the derived open amount must never lose its anchor.
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    appliedAmount: numeric("applied_amount", { precision: 14, scale: 2 }).notNull(),
    writeOffAmount: numeric("write_off_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    // Valuta (migration 0145): the SEK each part releases from the invoice's
    // gross_amount_sek (frigjort SEK, @navet/shared releasedSek), signed like
    // the amounts — equal to them on a SEK invoice.
    appliedAmountSek: numeric("applied_amount_sek", { precision: 14, scale: 2 }).notNull(),
    writeOffAmountSek: numeric("write_off_amount_sek", { precision: 14, scale: 2 }).notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_customer_payment_rows_payment").on(table.paymentId),
    index("idx_customer_payment_rows_invoice").on(table.invoiceId),
  ]
);

// Dröjsmålsränta och förseningsersättning (migration 0151, bokförings-
// granskningen etapp 5 del C). One row per charge made by Räntefakturering:
// the SOURCE invoice (invoice_id) and the period of late interest
// (from_date–to_date, days, amount) or the förseningsersättning (fee, no
// period) that its row on the räntefaktura (charge_invoice_row_id) bills.
// Interest and fee for the same source invoice in the same run are TWO rows
// (one per invoice row). Nothing here is a status: a charge is ACTIVE —
// blocks the period / the fee from being charged again — exactly while its
// räntefaktura is not cancelled and not fully credited (derived at read time,
// late-interest.repository.ts). Deleting the row on a draft räntefaktura
// deletes the charge (cascade), so the period is free again at once.
export const lateInterestCharges = pgTable(
  "late_interest_charges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    fromDate: date("from_date"),
    toDate: date("to_date"),
    days: integer("days").notNull().default(0),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull().default("0"),
    fee: numeric("fee", { precision: 14, scale: 2 }).notNull().default("0"),
    chargeInvoiceId: uuid("charge_invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    chargeInvoiceRowId: uuid("charge_invoice_row_id")
      .notNull()
      .references(() => invoiceRows.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_late_interest_charges_invoice").on(table.invoiceId),
    index("idx_late_interest_charges_charge_invoice").on(table.chargeInvoiceId),
    check(
      "late_interest_charges_period",
      sql`(${table.fromDate} IS NULL AND ${table.toDate} IS NULL) OR (${table.fromDate} IS NOT NULL AND ${table.toDate} IS NOT NULL AND ${table.toDate} >= ${table.fromDate})`
    ),
    check("late_interest_charges_amount", sql`${table.amount} >= 0`),
    check("late_interest_charges_fee", sql`${table.fee} >= 0`),
    check("late_interest_charges_days", sql`${table.days} >= 0`),
  ]
);
