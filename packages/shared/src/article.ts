import { articleBarcodeSchema } from "./scan.js";
import { z } from "zod";
import { listQuerySchema, sortParam, statusListParam } from "./list.js";
import { abcClassListParam } from "./abc.js";
import { parcelKindSchema } from "./shipping.js";
// vatRates/vatRateSchema moved to vat.ts in B5 — imported here for the
// varugrupp schemas below, re-exported to consumers via index.ts.
import { vatRateSchema } from "./vat.js";
import { blankSafe, LEAD_TIME_DAYS_MAX, numericMax, numericStep, optionalText } from "./coerce.js";
import { markupPercentSchema } from "./costing.js";
import { articleProfileSchema } from "./material.js";

// Avrundning — a positive step with at most 3 decimals (numeric(14,3) in the
// database). The decimal check is on the scaled integer so float noise never
// rejects a legitimate 0.3.
const roundingSchema = z.coerce
  .number()
  .positive()
  .max(numericMax(14, 3))
  .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, "Avrundning får ha högst 3 decimaler");

export const articleTypeSchema = z.enum(["manufactured", "purchased", "service"]);
// Spårning (#8, etapp 2): antingen eller.
export const articleTrackingSchema = z.enum(["none", "batch", "serial"]);
export type ArticleTracking = z.infer<typeof articleTrackingSchema>;
export const articleSerialAssignedAtSchema = z.enum(["receipt", "delivery"]);
export type ArticleSerialAssignedAt = z.infer<typeof articleSerialAssignedAtSchema>;
export const SHELF_LIFE_DAYS_MAX = 36500;
export type ArticleType = z.infer<typeof articleTypeSchema>;

export const listArticlesQuerySchema = listQuerySchema.extend({
  // One or several types ("purchased,manufactured" — the register's chips
  // and Typ menu choose several at once).
  type: statusListParam(articleTypeSchema.options),
  groupId: z.string().uuid().optional(),
  // Artikelkod (Grunddata) — the list's selection besides the varugrupp.
  articleCodeId: z.string().uuid().optional(),
  // Only articles that can be put on an order row: excludes a template (mall)
  // in configurator mode `variants` — its variants are what gets ordered.
  // Omitted ⇒ the list is unchanged.
  orderable: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  // With orderable=true: templates in mode variants are listed again (the order
  // forms' Konfigurera entry point); they carry configuratorMode as always.
  // Without orderable it has no effect.
  configurable: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  // ABC-klassning (#10): only articles in these classes ("A,B"). The class
  // is derived for the whole register at read time (the planning module's
  // classification), so the filter is applied as an id list and `total`
  // follows it. Without a classification reader nothing matches.
  abcClass: abcClassListParam(),
  // ABC-klassning on the rows (abcClass): opt-in like withOperations — the
  // classification reads the whole register's consumption, and the
  // ArticlePicker searches this list on every keystroke. The register page
  // and its CSV ask for it; the abcClass filter implies it.
  withAbc: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  // Kopierat (#28): only the articles in the user's own copied list. Resolved
  // like abcClass — the list's ids go to the repository as an id list, so
  // `total` and paging follow; both filters together intersect. The list
  // belongs to the session user, so the route passes the user id along.
  copied: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  // Styrning: order = Orderstyrd, stock = Lagerstyrd, order_with_levels =
  // Orderstyrd with a Säkerhetslager or Beställningspunkt above 0 — fields
  // the behovsberäkning does not plan with for an orderstyrd article (the
  // user's definition 2026-12-01; the register finds them, nothing changes).
  stockControl: z.enum(["order", "stock", "order_with_levels"]).optional(),
  // Sortering (sortParam): the register's columns; absent = artikelnummer.
  // Not the ABC class (derived in memory) and not the standard cost (a price).
  sort: sortParam(["articleNumber", "name", "type", "groupName", "articleCodeName", "unit", "active"]),
});
export type ListArticlesQuery = z.infer<typeof listArticlesQuerySchema>;

// Kopierat (#28): the user's own working list of articles, at most this many.
// Checked against the resulting count in the article repository (400
// copied-articles-too-many, nothing written).
export const COPIED_ARTICLES_MAX = 5000;

// GET /articles/copied?details=true — the page Kopierat (/artiklar/kopierat)
// wants the articles themselves (number, name, type, active) in the list's
// order; the count readers (the register's "Kopierat (N)", Förkalkylera
// flera) leave it out and get only the ids.
export const copiedArticlesListQuerySchema = z.object({
  details: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});
export type CopiedArticlesListQuery = z.infer<typeof copiedArticlesListQuerySchema>;

// POST /articles/copied `query`: the register's search and filters, without
// paging — every hit is copied, resolved on the server with the SAME where
// as GET /articles (repo.list / repo.listIds). `withAbc` is harmless here and
// `copied=true` resolves against the user's own list like the GET does.
export const copiedArticlesQuerySchema = listArticlesQuerySchema.omit({ limit: true, offset: true });
export type CopiedArticlesQuery = z.infer<typeof copiedArticlesQuerySchema>;

// POST /articles/copied — exactly one of `articleIds` (in the order to keep)
// and `query`. `add` appends what is new after the user's last position and
// leaves what is already copied where it was; `replace` empties the list
// first, in the same transaction. Unknown or deleted ids are ignored. No zod
// cap on articleIds: the 5 000 limit is the domain error with the count, not
// a validation failure.
export const copiedArticlesSetSchema = z
  .object({
    mode: z.enum(["add", "replace"]),
    articleIds: z.array(z.string().uuid()).min(1).optional(),
    query: copiedArticlesQuerySchema.optional(),
  })
  .refine((v) => (v.articleIds === undefined) !== (v.query === undefined), {
    message: "Exactly one of articleIds and query must be given",
  });
export type CopiedArticlesSetInput = z.infer<typeof copiedArticlesSetSchema>;

// POST /articles/copied/remove — the ids to take out of the list.
export const copiedArticlesRemoveSchema = z.object({
  articleIds: z.array(z.string().uuid()).min(1),
});
export type CopiedArticlesRemoveInput = z.infer<typeof copiedArticlesRemoveSchema>;

// GET /articles/:id?withAbc=true — the card's ABC class (opt-in for the same
// reason; the configurator and other readers call getArticle without it).
// withVariantOf=true — the card's "Variant av …" (the stocked variant's
// template and choices, null for any other article): one read for the
// header and the Konfigurator tab instead of two GET …/variant-of.
export const getArticleQuerySchema = z.object({
  withAbc: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  withVariantOf: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});

// "Kopiera från befintlig artikel": the parts of a source article a new
// article can be created from. Beredning (BOM + routing) only goes to a
// manufactured article and Inköp (supplier catalog) only to a purchased or
// service article — enforced in the article service, mirrored in the web's
// copy dialog (apps/web/lib/articleCopy.ts).
// revisioner = the drawings' revisions with their files (older ones too),
// only together with filer.
export const articleCopyParts = ["information", "beredning", "inkop", "filer", "revisioner"] as const;
export const articleCopyPartSchema = z.enum(articleCopyParts);
export type ArticleCopyPart = z.infer<typeof articleCopyPartSchema>;
export const ARTICLE_COPY_PART_TYPES: Partial<Record<ArticleCopyPart, readonly ArticleType[]>> = {
  beredning: ["manufactured"],
  inkop: ["purchased", "service"],
};
export function articleCopyPartAllowed(part: ArticleCopyPart, type: ArticleType): boolean {
  const allowed = ARTICLE_COPY_PART_TYPES[part];
  return allowed === undefined || allowed.includes(type);
}
export const articleCopyFromSchema = z.object({
  articleId: z.string().uuid(),
  parts: z
    .array(articleCopyPartSchema)
    .min(1)
    .refine((parts) => new Set(parts).size === parts.length, "Each part may only be given once")
    .refine((parts) => !parts.includes("revisioner") || parts.includes("filer"), "Ritningsrevisioner kopieras tillsammans med Ritningar och filer"),
});
export type ArticleCopyFromInput = z.infer<typeof articleCopyFromSchema>;

export const createArticleSchema = z.object({
  // Omitted ⇒ the next free number in an article number series: the one
  // given (numberSeriesKey), else the group's, else the default "article".
  articleNumber: z.string().min(1).max(50).optional(),
  numberSeriesKey: z.string().min(1).max(50).optional(),
  name: z.string().min(1).max(255),
  type: articleTypeSchema,
  // Phantom BOM article (Monitor-style fantomartikel) — locked after creation, like `type`.
  isPhantom: z.boolean().default(false),
  // Base unit (grundenhet) from the units register; omitted = the "st" unit
  // (created on first use). Default purchase/sales units must be the base
  // unit or one of the article's alternative units; null = base unit.
  unitId: z.string().uuid().optional(),
  purchaseUnitId: z.string().uuid().nullable().optional(),
  salesUnitId: z.string().uuid().nullable().optional(),
  standardCost: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  salesPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  // No VAT rate of its own since 0155: the varugrupp's (groupId) applies.
  // Nettovikt (kg) and dimensions (mm) — used later for volume/transport.
  weight: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 3))).optional(),
  length: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).optional(),
  width: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).optional(),
  height: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).optional(),
  // Vikt per meter (kg/m): beams and standard profiles (HEA, IPE, UPE, L …)
  // carry the catalogue's figure instead of a density (weight.ts).
  weightPerMeter: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 4))).optional(),
  // Material och form (0242): the material (materials register, active) and
  // the form with its dimensions — the weights on Allmänt come from them.
  materialId: z.string().uuid().optional(),
  profile: articleProfileSchema.optional(),
  // Standard packaging: base units per kolli + the kolli type (register).
  quantityPerPackage: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  packageTypeId: z.string().uuid().optional(),
  // Frakt, egna mått: kolliart (omitted = Paket), stapelbar, pallplatser and
  // flakmeter (derived from pallplatser when omitted — deriveLoadingMeters).
  parcelKind: parcelKindSchema.optional(),
  stackable: z.boolean().optional(),
  palletSpaces: blankSafe(z.coerce.number().nonnegative().max(numericMax(8, 2))).optional(),
  loadingMeters: blankSafe(z.coerce.number().nonnegative().max(numericMax(8, 2))).optional(),
  // Planning (E1 behovsberäkning): beställningspunkt + orderkvantitet, plus
  // Avrundning — the step proposals AND order-row quantities are rounded up
  // to (roundUpToMultiple in units.ts). Positive, at most 3 decimals.
  reorderPoint: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  orderQuantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
  rounding: roundingSchema.optional(),
  // Säkerhetslager (base unit) and Styrning Lagerstyrd (true) / Orderstyrd.
  safetyStock: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).optional(),
  stockControlled: z.boolean().optional(),
  // Prognosstyrd (#10): the behovsberäkning adds a forecast demand.
  forecastControlled: z.boolean().optional(),
  // Spårning (#8, etapp 2): none | batch | serial — only while the system
  // setting batchTrackingEnabled is on, never a Tjänst or a phantom.
  // `batchTracked` is the older alias (true = batch); `tracking` wins when
  // both are sent.
  tracking: articleTrackingSchema.optional(),
  batchTracked: z.boolean().optional(),
  // Hållbarhet (dagar): a manufactured batch's utgångsdatum = the day it is
  // received + this.
  shelfLifeDays: blankSafe(z.coerce.number().int().min(1).max(SHELF_LIFE_DAYS_MAX)).optional(),
  // Serienummer skapas (beslut 16): vid inleverans (förval) or vid
  // utleverans — then the stock is untracked and the number is given at the
  // delivery. Only read while tracking = serial.
  serialAssignedAt: articleSerialAssignedAtSchema.optional(),
  // Serienummerserie (0215): one of the serial number series; left out or
  // null = the common one.
  serialSeriesKey: z.string().min(1).max(50).nullable().optional(),
  // Ledtid (dagar) — tillverkningsledtid in whole working days (#13); omitted
  // = the routing's time decides.
  manufacturingLeadTimeDays: blankSafe(z.coerce.number().int().min(0).max(LEAD_TIME_DAYS_MAX)).optional(),
  // "Ytbehandling" / "Färg" — free text printed on documents (see the
  // articles schema); blank = not filled in.
  surfaceTreatment: optionalText(200).optional(),
  colour: optionalText(200).optional(),
  // "Extra benämning" — multi-line free text, printed on the documents the
  // setting extraDescriptionDocuments lists; blank = none.
  extraDescription: optionalText(2000).optional(),
  // Benämning (engelska) / Extra benämning (engelska) (#7): used on English
  // documents when filled in, else the Swedish text (localized); blank =
  // none. Never printed on Swedish documents.
  nameEn: optionalText(255).optional(),
  extraDescriptionEn: optionalText(2000).optional(),
  // Streckkod (EAN/GTIN, #4); blank = none.
  barcode: articleBarcodeSchema.optional(),
  groupId: z.string().uuid().optional(),
  // Artikelkod (Grunddata): selection/grouping in the lists only.
  articleCodeId: z.string().uuid().optional(),
  // Default stock location; omitted = the auto-created "***" location.
  defaultLocationId: z.string().uuid().optional(),
  active: z.boolean().default(true),
  // Copy the chosen parts of an existing article into the new one, in the
  // same transaction as the create. Fields sent in this request always win
  // over the source's; articleNumber/name never come from the source. The
  // new-article form's own fields (type, isPhantom, unitId, standardCost,
  // groupId, defaultLocationId) are NEVER taken from the source either —
  // the client pre-fills them from it (isPhantom's zod default makes "not
  // sent" indistinguishable from false).
  copyFrom: articleCopyFromSchema.optional(),
});
export type CreateArticleInput = z.infer<typeof createArticleSchema>;

export const updateStandardCostSchema = z.object({
  standardCost: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))),
});
export type UpdateStandardCostInput = z.infer<typeof updateStandardCostSchema>;

// Everything on the article is editable, including articleNumber (unique —
// duplicates come back as 409), type and isPhantom. groupId/articleCodeId
// are nullable to allow clearing them.
export const updateArticleSchema = z
  .object({
    articleNumber: z.string().min(1).max(50).optional(),
    name: z.string().min(1).max(255).optional(),
    type: articleTypeSchema.optional(),
    isPhantom: z.boolean().optional(),
    // Blocked (409) while the article has alternative units — changing the
    // base unit would silently change what the factors mean.
    unitId: z.string().uuid().optional(),
    purchaseUnitId: z.string().uuid().nullable().optional(),
    salesUnitId: z.string().uuid().nullable().optional(),
    active: z.boolean().optional(),
    salesPrice: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    // The varugrupp also sets the article's VAT rate (no rate of its own).
    groupId: z.string().uuid().nullable().optional(),
    articleCodeId: z.string().uuid().nullable().optional(),
    // Null resets to the "***" fallback behavior.
    defaultLocationId: z.string().uuid().nullable().optional(),
    // Nettovikt (kg) and dimensions (mm); null clears the value.
    weight: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 3))).nullable().optional(),
    length: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).nullable().optional(),
    width: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).nullable().optional(),
    height: blankSafe(z.coerce.number().nonnegative().max(numericMax(10, 2))).nullable().optional(),
    // Vikt per meter (kg/m); null clears.
    weightPerMeter: blankSafe(z.coerce.number().nonnegative().max(numericMax(12, 4))).nullable().optional(),
    // Material och form (0242); null clears. A changed material must be
    // active (one deactivated after it was chosen may stay).
    materialId: z.string().uuid().nullable().optional(),
    profile: articleProfileSchema.nullable().optional(),
    // Standard packaging (null clears).
    quantityPerPackage: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    packageTypeId: z.string().uuid().nullable().optional(),
    // Frakt, egna mått (null clears).
    parcelKind: parcelKindSchema.nullable().optional(),
    stackable: z.boolean().optional(),
    palletSpaces: blankSafe(z.coerce.number().nonnegative().max(numericMax(8, 2))).nullable().optional(),
    loadingMeters: blankSafe(z.coerce.number().nonnegative().max(numericMax(8, 2))).nullable().optional(),
    // Planning (E1 behovsberäkning); null clears.
    reorderPoint: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    orderQuantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).nullable().optional(),
    rounding: roundingSchema.nullable().optional(),
    // Säkerhetslager; null clears. Styrning: true = Lagerstyrd.
    safetyStock: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable().optional(),
    stockControlled: z.boolean().optional(),
    // Prognosstyrd (#10).
    forecastControlled: z.boolean().optional(),
    // Spårning (#8) — may always be switched off; the batches stay in the
    // log. `batchTracked: false` only switches BATCH off (resolveTracking).
    tracking: articleTrackingSchema.optional(),
    batchTracked: z.boolean().optional(),
    // Hållbarhet (dagar); null clears.
    shelfLifeDays: blankSafe(z.coerce.number().int().min(1).max(SHELF_LIFE_DAYS_MAX)).nullable().optional(),
    serialAssignedAt: articleSerialAssignedAtSchema.optional(),
    // null = the common serial number series.
    serialSeriesKey: z.string().min(1).max(50).nullable().optional(),
    // Ledtid (dagar); null clears (the routing's time decides again).
    manufacturingLeadTimeDays: blankSafe(z.coerce.number().int().min(0).max(LEAD_TIME_DAYS_MAX)).nullable().optional(),
    // "Ytbehandling" / "Färg" — free text printed on documents; "" clears.
    surfaceTreatment: optionalText(200).optional(),
    colour: optionalText(200).optional(),
    // "Extra benämning"; "" clears.
    extraDescription: optionalText(2000).optional(),
    // The English texts (#7); "" clears.
    nameEn: optionalText(255).optional(),
    extraDescriptionEn: optionalText(2000).optional(),
    // Streckkod (EAN/GTIN, #4); "" or null clears.
    barcode: articleBarcodeSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateArticleInput = z.infer<typeof updateArticleSchema>;

// Inline editing in the article register: Benämning, Typ, Grupp and
// Standardenhet only, 1–500 rows per request. Field validators are the ones
// updateArticleSchema uses; each row is strict and needs at least one field.
const updateArticleFields = updateArticleSchema.innerType().shape;
export const batchUpdateArticleRowSchema = z
  .object({
    id: z.string().uuid(),
    name: updateArticleFields.name,
    type: updateArticleFields.type,
    groupId: updateArticleFields.groupId,
    unitId: updateArticleFields.unitId,
  })
  .strict()
  .refine((row) => Object.keys(row).length > 1, "At least one field besides id must be provided");
export const batchUpdateArticlesSchema = z.object({ rows: z.array(batchUpdateArticleRowSchema).min(1).max(500) });
export type BatchUpdateArticleRow = z.infer<typeof batchUpdateArticleRowSchema>;
export type BatchUpdateArticlesInput = z.infer<typeof batchUpdateArticlesSchema>;

// BOM = Bill of Materials / struktur — komponentrad kopplad till en parent-artikel
export const createBomComponentSchema = z.object({
  componentArticleId: z.string().uuid(),
  quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
  // Unit the quantity is entered in — the component's base unit (null/omitted)
  // or one of its alternative units. Stored quantity is always in the base
  // unit; the factor is snapshotted on the row for display.
  unitId: z.string().uuid().nullable().optional(),
  // Optional link to one of the parent article's routing operations — the
  // component is drawn from stock when that operation is reported complete.
  routingOperationId: z.string().uuid().nullable().optional(),
  // "Pos." — the position on the drawing; blank = none.
  position: optionalText(20).optional(),
  // "Kalkyl" (Monitor's End. kal.) — the row is counted in the pre-calculation
  // only: never snapshotted onto a manufacturing order, no dependent demand.
  // Omitted = false. The material twin of createRoutingOperationSchema.costingOnly.
  costingOnly: z.boolean().optional(),
});
export type CreateBomComponentInput = z.infer<typeof createBomComponentSchema>;

// Quantity and the operation link are editable on a BOM row — swapping the
// component itself is remove + add, which keeps cycle validation in one place.
export const updateBomComponentSchema = z
  .object({
    // Interpreted in the row's unit (or the newly provided unitId).
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))).optional(),
    // Null switches the row back to the component's base unit.
    unitId: z.string().uuid().nullable().optional(),
    routingOperationId: z.string().uuid().nullable().optional(),
    // "Pos."; "" clears.
    position: optionalText(20).optional(),
    // "Kalkyl" — see createBomComponentSchema.
    costingOnly: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateBomComponentInput = z.infer<typeof updateBomComponentSchema>;

// Varugrupper (artikelgrupper in the code, Monitor-style): kontering, momssats, statistik/rapportuppdelning.
export const articleGroupCodeSchema = z.string().regex(/^\d{1,4}$/, "Koden ska vara 1–4 siffror");

export const createArticleGroupSchema = z.object({
  code: articleGroupCodeSchema,
  name: z.string().min(1).max(100),
  description: optionalText(500).optional(),
  // The article number series new articles in the group draw from; null =
  // the default series.
  numberSeriesKey: z.string().min(1).max(50).nullable().optional(),
  // Kostnadsställe (förval) for invoice/supplier invoice rows in the group.
  defaultCostCenterId: z.string().uuid().nullable().optional(),
  // Momssats: the rate of every article in the group; omitted = 25 %.
  vatRate: vatRateSchema.optional(),
  // Påslag per varugrupp (#16): the group's generellt påslag and
  // materialpåslag in the förkalkyl. null/omitted = inherit the company's
  // (System → Kalkyler); 0 = explicitly 0 %.
  generalMarkupPercent: markupPercentSchema.nullable().optional(),
  materialMarkupPercent: markupPercentSchema.nullable().optional(),
});
export type CreateArticleGroupInput = z.infer<typeof createArticleGroupSchema>;

export const updateArticleGroupSchema = z.object({
  code: articleGroupCodeSchema,
  name: z.string().min(1).max(100),
  description: optionalText(500).optional(),
  numberSeriesKey: z.string().min(1).max(50).nullable().optional(),
  defaultCostCenterId: z.string().uuid().nullable().optional(),
  // Omitted = unchanged.
  vatRate: vatRateSchema.optional(),
  // Omitted = unchanged, null = inherit the company's again.
  generalMarkupPercent: markupPercentSchema.nullable().optional(),
  materialMarkupPercent: markupPercentSchema.nullable().optional(),
});
export type UpdateArticleGroupInput = z.infer<typeof updateArticleGroupSchema>;

// Artikelrevisioner & ritningar (drawing numbers with their own revisions) —
// pure metadata registers on the article, at most one active revision each.
export const createArticleRevisionSchema = z.object({
  revision: z.string().min(1).max(20),
  comment: z.string().optional(),
  isActive: z.boolean().default(false),
});
export type CreateArticleRevisionInput = z.infer<typeof createArticleRevisionSchema>;

export const updateArticleRevisionSchema = z
  .object({
    revision: z.string().min(1).max(20).optional(),
    comment: z.string().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateArticleRevisionInput = z.infer<typeof updateArticleRevisionSchema>;

export const createArticleDrawingSchema = z.object({
  drawingNumber: z.string().min(1).max(50),
});
export type CreateArticleDrawingInput = z.infer<typeof createArticleDrawingSchema>;

export const updateArticleDrawingSchema = z.object({
  drawingNumber: z.string().min(1).max(50),
});
export type UpdateArticleDrawingInput = z.infer<typeof updateArticleDrawingSchema>;

// Ritningsrevisionens fil (0200): POST /articles/:id/files?drawingRevisionId=
// uploads the revision's file; PUT …/revisions/:revisionId/file takes one of
// the article's loose files.
export const articleFileUploadQuerySchema = z.object({ drawingRevisionId: z.string().uuid().optional() });
export const linkDrawingRevisionFileSchema = z.object({ fileId: z.string().uuid() });
export type LinkDrawingRevisionFileInput = z.infer<typeof linkDrawingRevisionFileSchema>;

// Drawing revisions share the article revision's shape.
export const createDrawingRevisionSchema = createArticleRevisionSchema;
export type CreateDrawingRevisionInput = z.infer<typeof createDrawingRevisionSchema>;
export const updateDrawingRevisionSchema = updateArticleRevisionSchema;
export type UpdateDrawingRevisionInput = z.infer<typeof updateDrawingRevisionSchema>;
