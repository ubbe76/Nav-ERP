import { z } from "zod";
import { costingMaterialSourceSchema, costingPreMaterialSourceSchema, costingSupplierPriceTierSchema } from "./costing.js";
import { deliveryDayModeSchema, transitDaysSchema } from "./delivery.js";
import { themeIdSchema } from "./themes.js";
import { blankSafe, INT4_MAX } from "./coerce.js";
import { mailSignatureCompanyFieldsSchema } from "./mail-signature.js";

// Materialbrist vid rapportering — see updateSystemSettingsSchema below.
export const manufacturingMaterialShortageSchema = z.enum(["none", "warn", "block"]);
export type ManufacturingMaterialShortage = z.infer<typeof manufacturingMaterialShortageSchema>;

// Kod på pallkort (pallet card code): which machine-readable code the pallet
// card prints for the article number and the order number — none (the card
// as before the setting existed), a Code 128 barcode or a QR code. The
// system setting is the default; a customer may override it for the
// customer-facing card (customers.pallet_card_code, null = follow this).
export const palletCardCodeSchema = z.enum(["none", "barcode", "qr"]);
export type PalletCardCode = z.infer<typeof palletCardCodeSchema>;

// Skriv ut arbetsorder och ritning i terminalen: when the stamp terminal
// prints the TO printout (the drawings ride along as extra pages) by itself
// after a stamp-in — "manual" (never by itself: the behaviour before the
// setting existed and the default when unset), the order's first stamp-in
// ("first_operation") or the first stamp-in on each operation
// ("every_operation"). The terminal's Skriv ut arbetsorder button works in
// every mode. apps/web/lib/terminalPrint.ts mirrors the values.
export const terminalPrintWorkOrderSchema = z.enum(["manual", "first_operation", "every_operation"]);
export type TerminalPrintWorkOrder = z.infer<typeof terminalPrintWorkOrderSchema>;

export const updateCompanyInfoSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    orgNumber: z.string().max(20).nullable().optional(),
    address: z.string().max(255).nullable().optional(),
    postalCode: z.string().max(20).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    // Godsadress (Leveransadress/godsmottagning): optional; blank = the
    // company's address is where suppliers deliver.
    deliveryAddress: z.string().max(255).nullable().optional(),
    deliveryPostalCode: z.string().max(20).nullable().optional(),
    deliveryCity: z.string().max(100).nullable().optional(),
    phone: z.string().max(50).nullable().optional(),
    email: z.string().email().max(255).nullable().optional(),
    website: z.string().max(255).nullable().optional(),
    // Payment/registration details printed in the footer of outgoing
    // documents (inquiry, purchase order, quote, order confirmation).
    bankgiro: z.string().max(20).nullable().optional(),
    plusgiro: z.string().max(20).nullable().optional(),
    bankName: z.string().max(100).nullable().optional(),
    iban: z.string().max(40).nullable().optional(),
    bic: z.string().max(15).nullable().optional(),
    vatNumber: z.string().max(30).nullable().optional(),
    companySeat: z.string().max(100).nullable().optional(),
    fSkatt: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateCompanyInfoInput = z.infer<typeof updateCompanyInfoSchema>;

// The documents the article's "Extra benämning" can be printed on — the
// setting extraDescriptionDocuments lists the chosen ones (none by default).
export const EXTRA_DESCRIPTION_DOCUMENTS = [
  "inquiry",
  "purchaseOrder",
  "quote",
  "orderConfirmation",
  "pickList",
  "deliveryNote",
  "invoice",
  "manufacturingOrder",
] as const;
export type ExtraDescriptionDocument = (typeof EXTRA_DESCRIPTION_DOCUMENTS)[number];
export const extraDescriptionDocumentSchema = z.enum(EXTRA_DESCRIPTION_DOCUMENTS);

// System-wide behavior toggles, stored as key–value rows in system_settings.
// atfMinutesPerWeek is the company-wide ATF accrual (0 = ATF off); employees
// can override it individually on the personalkort.
// SMTP fields configure the external mail server used for document emails.
// smtpPassword is write-only: GET /settings answers with smtpPasswordSet
// instead, and PATCH with an empty string keeps the stored password.
const systemSettingsFieldsSchema = z.object({
    allowMultipleStamps: z.boolean().optional(),
    // Använd batch- och serienummer (#8), off by default: an article can
    // only be made Batchstyrd while it is on, and it can only be switched
    // off while no article is (409 batch-tracking-in-use).
    batchTrackingEnabled: z.boolean().optional(),
    // Flera lager, off by default: off = one warehouse the user never sees
    // (stock/service/warehouse-mode.ts); it can only be switched off while
    // at most one warehouse is in use (409 multiple-warehouses-in-use).
    multipleWarehouses: z.boolean().optional(),
    // Print the active article/drawing revisions per row on external
    // documents (offert/orderbekräftelse, inköpsorder, förfrågan).
    showRevisionsOnDocuments: z.boolean().optional(),
    // Print the order's own revision after the document number
    // ("Inköpsorder IO2500123 / 2") on offert/orderbekräftelse/inköpsorder.
    // Defaults ON when the key was never set.
    showOrderRevisionOnDocuments: z.boolean().optional(),
    // Streckkod på inköpsorder: the order number as a Code 128 beside the
    // title on the purchase order PDF, scanned in Inleverans (#4, #23).
    // Defaults ON when the key was never set.
    purchaseOrderBarcode: z.boolean().optional(),
    // The documents that print the article's Extra benämning under the name
    // (the whole list; [] = none).
    extraDescriptionDocuments: z.array(extraDescriptionDocumentSchema).max(EXTRA_DESCRIPTION_DOCUMENTS.length).optional(),
    // E-postsignatur: the company details every user's signature carries
    // (Företagsinfo), in the catalog's order; never set = the default.
    mailSignatureCompanyFields: mailSignatureCompanyFieldsSchema.optional(),
    atfMinutesPerWeek: z.number().int().min(0).max(600).optional(),
    // Tillåt ATF-uttag via schemat: week schedules may carry ordinary time and
    // ATF per week (utjämning — the last workday balances the week). Off =
    // stored values are ignored and the day schedules apply as they are.
    scheduleBalancing: z.boolean().optional(),
    // Daily overtime grace period (minutes) — worked time past schedule must
    // exceed this before it counts as overtime on a scheduled day. 0 = every
    // minute past schedule is overtime.
    payrollOvertimeThresholdMinutes: z.number().int().min(0).max(600).optional(),
    // Stamp terminal: require a reason (from attendance_deviation_reasons) when
    // attendance starts later / ends earlier than the schedule by more than the
    // tolerance, and ask how overtime is compensated on Gå hem.
    attendanceReasonRequired: z.boolean().optional(),
    attendanceReasonToleranceMinutes: z.number().int().min(0).max(120).optional(),
    terminalOvertimeChoice: z.boolean().optional(),
    // Dela tid i ställ och produktion (#14 etapp 3): the terminal stamps in as
    // Ställ or Produktion and the manual reports get Typ. Off = no type is
    // offered; the server never requires one either way.
    timeKindSplit: z.boolean().optional(),
    // Kräv kod i stämpelterminalen: after the anställningsnummer the terminal
    // asks for the employee's own four-digit code, and the API refuses a
    // terminal account's calls for an employee without the proof that code
    // gives (timereport.md). Off = exactly as before.
    terminalPinRequired: z.boolean().optional(),
    // Skriv ut arbetsorder och ritning i terminalen — see the schema above.
    terminalPrintWorkOrder: terminalPrintWorkOrderSchema.optional(),
    // PAXml löneart codes used by the payroll export — must match the
    // payroll system's own löneartstabell. An empty string is accepted (it
    // means "clear the override") and getSettings() decodes it back to the
    // Monitor-like default.
    paxmlCodeWorked: z.string().trim().max(20).optional(),
    paxmlCodeOvertime: z.string().trim().max(20).optional(),
    paxmlCodeOvertimeOffSchedule: z.string().trim().max(20).optional(),
    // Same as above, for overtime banked as comp time (komptid) instead of
    // paid out — separate löneart codes since payroll treats them differently.
    paxmlCodeOvertimeComp: z.string().trim().max(20).optional(),
    paxmlCodeOvertimeOffScheduleComp: z.string().trim().max(20).optional(),
    paxmlCodeAtf: z.string().trim().max(20).optional(),
    smtpHost: z.string().trim().max(255).optional(),
    smtpPort: z.number().int().min(1).max(65535).optional(),
    smtpSecure: z.boolean().optional(),
    smtpUser: z.string().trim().max(255).optional(),
    smtpPassword: z.string().max(255).optional(),
    smtpFromName: z.string().trim().max(255).optional(),
    smtpFromEmail: z.union([z.literal(""), z.string().trim().email().max(255)]).optional(),
    // Costing (System → Kalkyler). The markups build Monitor's påläggskalkyl:
    // dM + MO% x dM, dL + TO% x dL (TO per work center), Lego + LO% x Lego
    // = TVK, + Affo% x TVK = SVK, + generellt påslag % x SVK
    // + materialpåslag % x (dM + MO) + TO = sales price. TO and the
    // materialpåslag are outside TVK/SVK. All default to 0 / "standard", so
    // the calculation is unchanged until someone configures it. Decimals
    // allowed (12.5 %).
    // Förkalkylens materialkälla (and the configurator's preview).
    costingMaterialSource: costingPreMaterialSourceSchema.optional(),
    // Efterkalkylens — the only one that can read Verklig kostnad.
    costingPostMaterialSource: costingMaterialSourceSchema.optional(),
    costingSupplierPriceTier: costingSupplierPriceTierSchema.optional(),
    costingMoPercent: z.number().min(0).max(1000).optional(),
    costingLoPercent: z.number().min(0).max(1000).optional(),
    costingAffoPercent: z.number().min(0).max(1000).optional(),
    costingGeneralMarkupPercent: z.number().min(0).max(1000).optional(),
    costingMaterialMarkupPercent: z.number().min(0).max(1000).optional(),
    // Tillåten överleverans på inköpsorder: how far past the ordered quantity
    // a purchase order row may be received, in percent of the row's ordered
    // quantity. null = no limit; 0 = never past the ordered quantity (the
    // behaviour before the setting existed, and the default when unset).
    purchaseOverReceiptPercent: z.number().min(0).max(1000).nullable().optional(),
    // Påminnelse till leverantören (2026-12-08): the IO list warns before
    // sending more reminders than this at once (never a refusal). Default 10.
    purchaseReminderWarnLimit: z.number().int().min(1).max(1000).optional(),
    // Tillåten överleverans på kundorder (#24): the same for a sales order
    // row's delivery — the default for every customer whose card says
    // Systemets förval. null = no limit; 0 (unset) = never more than ordered.
    salesOverDeliveryPercent: z.number().min(0).max(1000).nullable().optional(),
    // Materialbrist vid rapportering: what a manufacturing report that draws
    // more component material than is in stock runs into — nothing ("none",
    // the behaviour before the setting existed and the default when unset),
    // a question the client can override ("warn") or a refusal ("block").
    manufacturingMaterialShortage: manufacturingMaterialShortageSchema.optional(),
    // Kod på pallkort: the default code type on pallet cards ("none" = no
    // codes, the behaviour before the setting existed and the default when
    // unset). Customers may override it for their own cards.
    palletCardCode: palletCardCodeSchema.optional(),
    // Tillåt utskrift av pallkort även om kollina inte stämmer med totalt
    // antal: the dialog's rule (the server never checks the sum); false when
    // unset = Skriv ut is disabled while the kolli differ from the total.
    palletCardAllowQuantityMismatch: z.boolean().optional(),
    // Rest som förslag i antalsfältet: whether the field starts with the
    // remaining amount (true) or empty (false) in Inleverans, Utleverans,
    // Rapportera on the TO card and Stämpla ut. Defaults when unset: on, on,
    // on, off — the behaviour before the setting existed.
    restSuggestReceipt: z.boolean().optional(),
    restSuggestDelivery: z.boolean().optional(),
    restSuggestReport: z.boolean().optional(),
    restSuggestStamp: z.boolean().optional(),
    // Orimligt mycket tid: Planera and a new TO warn for an operation whose
    // remaining time alone fills its resource for more than this many normal
    // weeks. Decimals allowed; 0 = no warning; default 4 when unset.
    planningLongOperationWeeks: z.number().min(0).max(104).optional(),
    // Standardledtid/Standardkötid för tillverkning (working days): the lead
    // time of a manufactured article with neither Ledtid (dagar) nor a
    // routing, and the waiting time between consecutive operations when the
    // lead time comes from them. At most one decimal like a resource's Kötid
    // (dagar); 0 = off (the default when unset).
    planningDefaultLeadTimeDays: z.number().min(0).max(60).multipleOf(0.1).optional(),
    planningQueueTimeDays: z.number().min(0).max(60).multipleOf(0.1).optional(),
    // Prognos (#10): the history window (whole months before the current one
    // the average consumption is taken over, 1–36, default 12) and the
    // horizon (the current month plus the following ones that get a forecast
    // demand, 1–24, default 6).
    planningForecastHistoryMonths: z.number().int().min(1).max(36).optional(),
    planningForecastHorizonMonths: z.number().int().min(1).max(24).optional(),
    // ABC-klassning (#10): the period (whole months before the current one
    // the förbrukningsvärde is summed over, 1–36, default 12) and the class
    // limits as cumulative percent of the total value (A below the first,
    // B below the second, C the rest; defaults 80 and 95). The limits are a
    // pair: 1 ≤ A < B ≤ 100, so they are always sent together (the refine
    // on updateSystemSettingsSchema) — a stored pair that breaks the rule
    // decodes to the defaults (plan-settings.ts).
    planningAbcPeriodMonths: z.number().int().min(1).max(36).optional(),
    planningAbcClassAPercent: z.number().int().min(1).max(100).optional(),
    planningAbcClassBPercent: z.number().int().min(1).max(100).optional(),
    // Fasta leveransdagar: the default mode and transit days for suppliers
    // and customers without their own (delivery-days.ts decodes the keys).
    supplierDeliveryDayMode: deliveryDayModeSchema.optional(),
    supplierTransitDays: transitDaysSchema.optional(),
    customerDeliveryDayMode: deliveryDayModeSchema.optional(),
    customerTransitDays: transitDaysSchema.optional(),
    // Automatic accounting (Ekonomi → automatkontering) — BAS-styled 4-digit
    // account codes used when posting customer/supplier invoices to the
    // ledger automatically. An empty string clears the override (same
    // convention as the PAXml codes) and getSettings() decodes it back to
    // the BAS-standard default. The revenue and VAT accounts per rate moved
    // to the momskoder (vat_codes, migration 0142).
    postingAccountsReceivable: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingAccountsPayable: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingDefaultCost: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // Kundreskontra (B3): the bank/betalkonto a customer payment is debited
    // against, the account a reminder fee is credited to, and the account for
    // öres-/kronutjämning (payment write-offs within tolerance). Same
    // 4-digit/empty-to-reset convention as the other posting accounts.
    postingBank: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingReminderFeeAccount: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingPaymentWriteOff: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // Momsrapport (B5): redovisningskonto för moms — the momsomföring's
    // counter account. Same 4-digit/empty-to-reset convention.
    postingVatSettlement: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // Årsbokslut (steg 2): lager och lagerförändring. Same 4-digit/"" convention.
    postingInventory: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingInventoryChange: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // Årsbokslut, Produkter i arbete: PIA and its change account. Same 4-digit/"" convention.
    postingWip: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingWipChange: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // Valuta: kursvinst, kursförlust and bankkostnader — the accounts a
    // payment in another currency books its exchange difference and the
    // bank's fee on. Same 4-digit/"" convention.
    postingFxGain: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingFxLoss: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingBankFees: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // How much a payment may miss the invoice's remaining amount by and still
    // count as fully paid (kr), and the fee charged per payment reminder
    // (kr). Always required when sent — there is no "reset to default" for
    // these two (unlike the account codes, an empty amount is not valid).
    paymentTolerance: z.number().min(0).max(100000).optional(),
    reminderFee: z.number().min(0).max(100000).optional(),
    // Dröjsmålsränta och förseningsersättning (etapp 5 C): whether the
    // routine (and the invoice text) is on, the räntemarginal in
    // procentenheter over Riksbankens referensränta (räntelagen 6 §: 8),
    // the smallest ränta worth a räntefaktura (kr), whether the
    // förseningsersättning is charged, and the two revenue accounts (same
    // 4-digit/"" convention as the other posting accounts).
    lateInterestEnabled: z.boolean().optional(),
    lateInterestMargin: z.number().min(0).max(100).optional(),
    lateInterestMinAmount: z.number().min(0).max(100000).optional(),
    lateFeeEnabled: z.boolean().optional(),
    postingLateInterest: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    postingLateFee: z.union([z.literal(""), z.string().regex(/^[0-9]{4}$/)]).optional(),
    // Aviseringar: when the daily digest is sent (Stockholm time, HH:MM),
    // how far ahead "Leverantörsfakturor att betala" looks (days), and Navs
    // adress for the links in the digest mail — a http(s) URL or "" (= no
    // links in the mail).
    alertDigestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    alertSupplierInvoiceDays: z.number().int().min(0).max(60).optional(),
    // Offerter att följa upp inom (dagar) — the quote_followup alert's window.
    alertQuoteFollowupDays: z.number().int().min(0).max(60).optional(),
    // Batcher som går ut inom (dagar) — the batch_expiry alert's window
    // (#8 etapp 2; default 30).
    alertBatchExpiryDays: z.number().int().min(0).max(365).optional(),
    // Offertens giltighetstid (dagar): the default Giltig t.o.m. of a new
    // quote = today + N; 0 = no validity date.
    quoteValidityDays: z.number().int().min(0).max(365).optional(),
    // Marginal i leveransprecisionen (#29), per side: Sen efter (a delivery
    // is late only MORE than N days after the promised date; 0 = the day
    // after, the default) and För tidig före (early when MORE than M days
    // before it; null = off, the default). Whole days 0–365
    // (precision-settings.ts decodes the keys).
    precisionSalesLateMarginDays: z.number().int().min(0).max(365).optional(),
    precisionSalesEarlyMarginDays: z.number().int().min(0).max(365).nullable().optional(),
    precisionPurchaseLateMarginDays: z.number().int().min(0).max(365).optional(),
    precisionPurchaseEarlyMarginDays: z.number().int().min(0).max(365).nullable().optional(),
    // Ställkostnadsartikel: the article a customer price's ställpris is
    // charged on, as its own row under the article row. Null = off.
    setupChargeArticleId: z.string().uuid().nullable().optional(),
    // Egna teman: the company's default theme (a built-in id or a custom
    // theme's key — the service checks it exists) and Lås temat för alla
    // användare.
    defaultTheme: themeIdSchema.optional(),
    themeChoiceLocked: z.boolean().optional(),
    publicBaseUrl: z
      .union([
        z.literal(""),
        z
          .string()
          .trim()
          .max(255)
          .url()
          .refine((value) => /^https?:\/\//i.test(value), "Must be an http(s) URL"),
      ])
      .optional(),
  });

export const updateSystemSettingsSchema = systemSettingsFieldsSchema
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided")
  // ABC-klassning: the limits are a pair — given one, give both, and A < B.
  .refine(
    (data) =>
      (data.planningAbcClassAPercent === undefined) === (data.planningAbcClassBPercent === undefined) &&
      (data.planningAbcClassAPercent === undefined || data.planningAbcClassAPercent < data.planningAbcClassBPercent!),
    { message: "ABC class limits must be given together with A < B", path: ["planningAbcClassBPercent"] }
  );
export type UpdateSystemSettingsInput = z.infer<typeof updateSystemSettingsSchema>;

// PATCH /settings/posting — exactly the keys Ekonomi → Konteringsregler
// edits (the standard accounts and the two kundreskontra amounts), so the
// Ekonomi permission can maintain them without the admin role. Strict: any
// other settings key (SMTP, PAXml, costing…) is a 400, never silently saved.
export const POSTING_SETTINGS_KEYS = [
  "postingAccountsReceivable",
  "postingAccountsPayable",
  "postingDefaultCost",
  "postingBank",
  "postingReminderFeeAccount",
  "postingPaymentWriteOff",
  "postingVatSettlement",
  "postingInventory",
  "postingInventoryChange",
  "postingWip",
  "postingWipChange",
  "postingFxGain",
  "postingFxLoss",
  "postingBankFees",
  "paymentTolerance",
  "reminderFee",
  "lateInterestEnabled",
  "lateInterestMargin",
  "lateInterestMinAmount",
  "lateFeeEnabled",
  "postingLateInterest",
  "postingLateFee",
] as const;

export const updatePostingSettingsSchema = systemSettingsFieldsSchema
  .pick(Object.fromEntries(POSTING_SETTINGS_KEYS.map((k) => [k, true])) as { [K in (typeof POSTING_SETTINGS_KEYS)[number]]: true })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdatePostingSettingsInput = z.infer<typeof updatePostingSettingsSchema>;

// The company's own customer number at a carrier (Företagsinformation →
// Speditörer). The carrier link is fixed after creation — change = remove +
// add — so only the number is editable.
export const createCompanyCarrierSchema = z.object({
  carrierId: z.string().uuid(),
  customerNumber: z.string().min(1).max(50),
});
export type CreateCompanyCarrierInput = z.infer<typeof createCompanyCarrierSchema>;

export const updateCompanyCarrierSchema = z.object({
  customerNumber: z.string().min(1).max(50),
});
export type UpdateCompanyCarrierInput = z.infer<typeof updateCompanyCarrierSchema>;

// Every number series seeded by migrations. "customer" (kundnummer, no
// prefix) arrived with the customer-number feature; "supplier" (leverantörsnummer,
// no prefix) arrived with the supplier-number feature; the four keys before them
// were seeded in C1/B3/B4 but this list had fallen behind. "payment_batch"
// (BO-, betalningsomgångar) arrived with bankfiler. "quote" (OF-, Offert)
// arrived with Offerter (migration 0138). "invoice_scan" (FI-, Fakturainkorg)
// arrived with fakturaskanningen (migration 0152). "deviation" (AV-,
// Avvikelser) arrived with Kvalitet (migration 0153).
export const numberSeriesKeys = [
  "purchase_order",
  "sales_order",
  "quote",
  "manufacturing_order",
  "inquiry",
  "invoice",
  "supplier_invoice",
  "customer_payment",
  "supplier_payment",
  "customer",
  "supplier",
  "stock_count",
  "fixed_asset",
  "payment_batch",
  "invoice_scan",
  "deviation",
  "article",
] as const;
export type NumberSeriesKey = (typeof numberSeriesKeys)[number];

export const updateNumberSeriesSchema = z
  .object({
    // Empty prefix is legal — the customer series prints bare numbers
    // ("1001"), and the series page always submits the field.
    prefix: z.string().max(20).optional(),
    nextNumber: blankSafe(z.coerce.number().int().positive().max(INT4_MAX)).optional(),
    digits: blankSafe(z.coerce.number().int().min(0).max(10)).optional(),
    // Only the user's own article series have a name (the built-in ones are
    // labelled by the web).
    name: z.string().trim().min(1).max(100).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateNumberSeriesInput = z.infer<typeof updateNumberSeriesSchema>;

// Egna artikelnummerserier (migration 0127): created on System →
// Nummerserier and linked to article groups. The key is generated.
export const createArticleNumberSeriesSchema = z.object({
  name: z.string().trim().min(1).max(100),
  prefix: z.string().max(20).default(""),
  nextNumber: blankSafe(z.coerce.number().int().positive().max(INT4_MAX)).default(1),
  digits: blankSafe(z.coerce.number().int().min(0).max(10)).default(0),
  // Serienummerserier (#8 etapp 2, 0215): true makes it a serial number
  // series (chosen on a serienummerstyrd article) instead of an article
  // number series.
  forSerials: z.boolean().optional(),
});
export type CreateArticleNumberSeriesInput = z.infer<typeof createArticleNumberSeriesSchema>;
