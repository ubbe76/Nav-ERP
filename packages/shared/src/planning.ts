import { z } from "zod";
import { orderRowConfigurationInputSchema } from "./configurator.js";
import { listQuerySchema, sortParam } from "./list.js";
import { abcClassListParam } from "./abc.js";
import { businessDateSchema } from "./business-date.js";
import { blankSafe, INT4_MAX, numericMax, numericStep } from "./coerce.js";

// Behovsberäkning (MRP light) — query and order-creation schemas. The
// requirements list itself is fully derived (never stored), so there is no
// create/update schema for requirement rows.

export const listRequirementsQuerySchema = listQuerySchema.extend({
  type: z.enum(["purchased", "manufactured"]).optional(),
  groupId: z.string().uuid().optional(),
  // Default (absent/false) shows only rows with a proposal; true shows every
  // article with any demand/supply/stock/reorder point.
  // NOT z.coerce.boolean() — that turns the string "false" into true.
  showAll: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  // Uppdatera: recompute now instead of reading the cached result (the
  // computed rows are cached for a minute so paging/search/filter don't
  // re-run the whole netting).
  refresh: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  // Tidsfasade förslag (#13): sort by article number (as before) or by the
  // earliest latest order/start date (undated last); `latest` keeps only the
  // proposals whose latest date falls inside the horizon — late = already
  // passed, the others up to and including the Sunday of this / next / the
  // fourth week (a passed date is inside every horizon).
  sort: z.enum(["article", "latest"]).default("article"),
  latest: z.enum(["late", "this_week", "next_week", "four_weeks"]).optional(),
  // The page's Alla / Artiklar / Lego toggle: "lego" = only the lego
  // operation rows (proposalKind subcontract), "article" = everything else.
  // Filtered BEFORE paging so total follows it — the web used to filter one
  // limit=1000 page itself, and the lego rows (sorted last) fell off it.
  kind: z.enum(["article", "lego"]).optional(),
  // The two routines on the one calculation (2026-12-12): Inköpsförslag =
  // bought articles and lego, Tillverkningsförslag = made articles and
  // configured sales-order rows (requirementArea). Filtered before paging.
  area: z.enum(["purchase", "manufacture"]).optional(),
});
export type ListRequirementsQuery = z.infer<typeof listRequirementsQuerySchema>;

// GET /articles/:id/overview: planned=true adds the behovsberäkning's derived
// demand (one row per proposal it comes from) and the article's own proposals
// — the Behovsberäkning page's panel asks for it.
export const articleOverviewQuerySchema = z.object({
  planned: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});

// ABC-klassning (#10, etapp 2): GET /planning/abc — the list pattern over a
// classification that is computed for the whole selection at every read
// (the cumulative share needs the total), then filtered and paged in
// memory. `class` takes a comma-separated list ("A,B").
export const listAbcQuerySchema = listQuerySchema.extend({
  class: abcClassListParam(),
  type: z.enum(["purchased", "manufactured"]).optional(),
  // Sortering (sortParam): in memory after the shares are counted; absent =
  // value descending (the classification's own order). No key on the value
  // or the shares: they are prices, hidden without canSeePrices, and a sort
  // on them would reveal their order (the default order already is it).
  sort: sortParam(["articleNumber", "name", "type", "consumed", "abcClass"]),
});
export type ListAbcQuery = z.infer<typeof listAbcQuerySchema>;

// Beläggning (E2) — the capacity matrix is a whole-dataset derivation, not a
// paged list; the only knobs are the horizon and an optional group filter.
// granularity=day (#18) answers with `days` day columns from today instead of
// the week columns (`weeks` is then not read).
export const capacityQuerySchema = z.object({
  weeks: z.coerce.number().int().min(1).max(26).default(8),
  granularity: z.enum(["week", "day"]).default("week"),
  days: z.coerce.number().int().min(7).max(42).default(14),
  productionGroupId: z.string().uuid().optional(),
});
export type CapacityQuery = z.infer<typeof capacityQuerySchema>;

// One proposal as Skapa ordrar takes it (the behovsberäkning's row, the
// Behöver beställas alert, the TO card's lego buy, Skapa det som saknas'
// refill of a lagerstyrd article).
export const planningOrderProposalSchema = z
  .object({
    articleId: z.string().uuid(),
    // User-editable before creation — Monitor lets the planner override.
    quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
    // "subcontract" = a lego operation needs buying: the proposal is
    // keyed by moOperationId (an operation, not an article-level need).
    // "configured" = a configured (beställningsvara) sales order row
    // needs its own TO: keyed by salesOrderRowId (konfigurator 4c).
    kind: z.enum(["purchase", "manufacture", "subcontract", "configured"]),
    moOperationId: z.string().uuid().optional(),
    salesOrderRowId: z.string().uuid().optional(),
    // Tidsfasade förslag (#13): the proposal's own need date — the TO's
    // färdigdatum and the IO row's önskade leveransdatum are counted
    // from it. Omitted (integrations) ⇒ the first firm demand decides,
    // as before.
    needDate: businessDateSchema.optional(),
    // The proposal's reason: a reorder-point proposal (and material for
    // one) is "now" for no deadline, and a forecast-only proposal
    // (Prognos #10) is for no deadline either, so Skapa ordrar never
    // warns that either is late. Omitted = an ordinary demand.
    reason: z.enum(["demand", "reorder_point", "safety_stock", "forecast", "undated"]).optional(),
    // The proposal's key as the list showed it (RequirementProposal.key,
    // e.g. "purchase:<articleId>:2026-11-16"). Given ⇒ the server
    // recomputes the behovsberäkning first and refuses the proposal
    // when the fresh result no longer has it — already covered by
    // orders someone else (another tab, a repeated click) just made.
    // Omitted (integrations, the TO card's Skapa inköpsorder) ⇒ no
    // check, as before.
    key: z.string().min(1).max(200).optional(),
  })
  .refine((p) => p.kind !== "subcontract" || p.moOperationId !== undefined, {
    message: "moOperationId is required for subcontract proposals",
    path: ["moOperationId"],
  })
  .refine((p) => p.kind !== "configured" || p.salesOrderRowId !== undefined, {
    message: "salesOrderRowId is required for configured proposals",
    path: ["salesOrderRowId"],
  });
export type PlanningOrderProposal = z.infer<typeof planningOrderProposalSchema>;

export const createPlanningOrdersSchema = z.object({
  proposals: z.array(planningOrderProposalSchema).min(1),
});
export type CreatePlanningOrdersInput = z.infer<typeof createPlanningOrdersSchema>;

// GET /articles/:id/due-date-suggestion — färdigdatumsförslag for a new TO.
// salesOrderRowId: the KO row the TO is made for (its own delivery date is
// then the firm demand).
// quantity: the TO quantity the lead time is counted for (the routing's
// setup + run × quantity when the article has no Ledtid (dagar) field);
// omitted ⇒ 1.
export const dueDateSuggestionQuerySchema = z.object({
  salesOrderRowId: z.string().uuid().optional(),
  quantity: z.coerce.number().min(numericStep(4)).max(numericMax(14, 4)).optional(),
});
export type DueDateSuggestionQuery = z.infer<typeof dueDateSuggestionQuerySchema>;

// Leveranstidskontroll: POST /delivery-time-check. salesOrderId = check an
// existing order (its own rows are not existing demand; without `rows` the
// order's open rows are checked). A configured row carries its selection.
// `rows`, when given, is never empty — an empty list with a salesOrderId
// would check nothing and answer with an empty result.
export const deliveryTimeCheckSchema = z
  .object({
    customerId: z.string().uuid().optional(),
    salesOrderId: z.string().uuid().optional(),
    // The delivery date to answer against (Håller / Håller inte): the form's
    // Leveransdatum, a row's own date wins. With salesOrderId and
    // no rows the server reads the order's own dates instead.
    promisedDate: businessDateSchema.optional(),
    // Kundens önskade datum (Önskat leveransdatum, etapp 3): answered beside
    // the promised date when it differs — the result's `wish`. A row's own
    // wins; with salesOrderId and no rows the server reads the order's.
    requestedDate: businessDateSchema.optional(),
    rows: z
      .array(
        z.object({
          articleId: z.string().uuid(),
          quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
          configuration: orderRowConfigurationInputSchema.optional(),
          promisedDate: businessDateSchema.optional(),
          requestedDate: businessDateSchema.optional(),
        })
      )
      .min(1)
      .max(200)
      .optional(),
  })
  .refine((d) => d.salesOrderId !== undefined || d.rows !== undefined, {
    message: "rows or salesOrderId required",
    path: ["rows"],
  });
export type DeliveryTimeCheckRequest = z.infer<typeof deliveryTimeCheckSchema>;

// GET /planning/run-plan — Körplan: a resource's coming work up to and
// including the day `toDate` (a Stockholm day; left out = the Sunday of next
// week). Without a resource the answer only carries the picker's stations.
export const runPlanQuerySchema = z.object({
  workCenterId: z.string().uuid().optional(),
  toDate: businessDateSchema.optional(),
});
export type RunPlanQuery = z.infer<typeof runPlanQuerySchema>;

// GET /planning/run-plan/pdf — the printout is always of one resource.
export const runPlanPdfQuerySchema = runPlanQuerySchema.required({ workCenterId: true });
export type RunPlanPdfQuery = z.infer<typeof runPlanPdfQuerySchema>;

// GET /planning/day-plan[/pdf] — Dagplan: every resource's work ONE day.
// `date` left out = today (Stockholm); the service refuses a day outside
// today … today + 41 (400 day-plan-date-out-of-range). An unknown
// productionGroupId is a selection without resources, never a 404.
export const dayPlanQuerySchema = z.object({
  date: businessDateSchema.optional(),
  productionGroupId: z.string().uuid().optional(),
});
export type DayPlanQuery = z.infer<typeof dayPlanQuerySchema>;

// GET /planning/day-plan/orders — Dagplanens Utleveranser och Inleveranser:
// the kundorder rows to ship and the inköpsorder rows to arrive ONE day.
// The same window and error as the dagplan; no production group (an order
// row is no resource's).
export const dayPlanOrdersQuerySchema = z.object({
  date: businessDateSchema.optional(),
});
export type DayPlanOrdersQuery = z.infer<typeof dayPlanOrdersQuerySchema>;

// PUT /planning/run-plan/order — the order within ONE day on a resource
// (#18): the WHOLE day's list of operations in the wanted order. The order
// only steers the körplan and the terminal's list, never a date.
export const runPlanOrderSchema = z.object({
  workCenterId: z.string().uuid(),
  date: businessDateSchema,
  moOperationIds: z
    .array(z.string().uuid())
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, { message: "moOperationIds must be unique" }),
});
export type RunPlanOrderInput = z.infer<typeof runPlanOrderSchema>;

// POST /planning/co-run[/preview] — Samkör: the chosen operations of ONE
// resource are moved to `date` with Flytta's rule, laid next to each other in
// the day's order and locked. `plannedStartDate` = the start day the list
// showed (null = unplanned) — another one under the lock refuses the whole
// request (409 co-run-changed). Sent in the order the block is to be run.
export const coRunSchema = z.object({
  workCenterId: z.string().uuid(),
  date: businessDateSchema,
  operations: z
    .array(z.object({ moOperationId: z.string().uuid(), plannedStartDate: businessDateSchema.nullable() }))
    .min(2)
    .max(50)
    .refine((ops) => new Set(ops.map((o) => o.moOperationId)).size === ops.length, { message: "operations must be unique" }),
});
export type CoRunInput = z.infer<typeof coRunSchema>;

// POST /planning/operations/:opId/move — Flytta: the operation starts on
// `date` (the day's whole capacity, overload allowed) and is locked; with
// moveFollowing the TO's later unlocked operations are replanned after it.
// `expectedStartDate` = the start day the view showed (null = unplanned):
// another stored start day under the lock refuses the move (409
// operation-plan-changed). Left out (integrations) = no test. The same body
// goes to …/move/preview, which answers what the move would do.
export const moveOperationSchema = z.object({
  date: businessDateSchema,
  moveFollowing: z.boolean().default(true),
  expectedStartDate: businessDateSchema.nullable().optional(),
});
export type MoveOperationInput = z.infer<typeof moveOperationSchema>;

// POST /delivery-time-check/apply — the reservation: Leveranstidskontrollen is
// run again inside one transaction, the TOs for every shortage batch are
// created with the days the check booked, and the order's Förväntat
// leveransdatum is set. deliveryDate is the date the client was shown — a
// different outcome under the lock is refused (delivery-time-changed).
// expectedOrders: the number of TOs the client showed (the check's
// batches.length) — a different count under the lock is refused the same
// way. Left out, only the date is compared.
// useAlternatives (#15, förval true): the date the client chose when the
// check showed both — true = Med alternativa resurser (the alternatives are
// used when they give the earlier date; the TOs' operations on an
// alternative are written Vald för hand), false = Med ordinarie resurser.
// The server runs the check in that mode and compares deliveryDate with it.
// Left out = true.
// setDeliveryDate (etapp 2 of leveranstid mot datum, left out = true): set
// the order's Förväntat leveransdatum to deliveryDate. false keeps the
// order's date, and the TOs of the rows that hold their date are dated
// against it (promise-due-dates.ts) — deliveryDate is then only the guard.
// lockPlans (left out = true): lock the TOs' planned days.
export const applyDeliveryTimeSchema = z.object({
  salesOrderId: z.string().uuid(),
  deliveryDate: businessDateSchema,
  expectedOrders: z.number().int().min(0).max(INT4_MAX).optional(),
  useAlternatives: z.boolean().optional(),
  setDeliveryDate: z.boolean().optional(),
  lockPlans: z.boolean().optional(),
});
export type ApplyDeliveryTimeInput = z.infer<typeof applyDeliveryTimeSchema>;

// POST /manufacturing-orders/:id/component-moves — Flytta halvfabrikaten
// (pegging #9): the chosen TOs from GET …/coverage's `moves` with the due
// date to set and the one the dialog showed (expectedDueDate, null = none);
// a TO whose date changed meanwhile refuses the whole request
// (component-move-changed). Each TO at most once.
export const componentMovesSchema = z.object({
  moves: z
    .array(
      z.object({
        manufacturingOrderId: z.string().uuid(),
        dueDate: businessDateSchema,
        expectedDueDate: businessDateSchema.nullable(),
      })
    )
    .min(1)
    .refine((moves) => new Set(moves.map((m) => m.manufacturingOrderId)).size === moves.length, {
      message: "A manufacturing order may only be listed once",
    }),
});
export type ComponentMovesInput = z.infer<typeof componentMovesSchema>;

// POST /manufacturing-orders/:id/missing-components — Skapa saknade
// halvfabrikat (pegging #9): the tree the client confirmed from GET
// …/missing-components, as (articleId, quantity, level) — the server
// recomputes the preview under the plan lock and refuses another tree
// (missing-components-changed) or an empty one (nothing-to-create).
export const missingComponentsSchema = z.object({
  expected: z
    .array(
      z.object({
        articleId: z.string().uuid(),
        quantity: blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4))),
        level: z.number().int().min(1).max(INT4_MAX),
      })
    )
    .min(1),
});
export type MissingComponentsInput = z.infer<typeof missingComponentsSchema>;

// Skapa det som saknas (KO → TO → inköp, etapp 1) — GET
// /sales-orders/:id/supply: the order's preview. `withRefills` adds the
// behovsberäkning's refill proposals for the lagerstyrda articles the order
// is short of (the dialog; the card's hint leaves it out — it reads the
// cached behovsberäkning). `useAlternatives` as the reservation's.
export const supplyPreviewQuerySchema = z.object({
  withRefills: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  useAlternatives: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});
export type SupplyPreviewQuery = z.infer<typeof supplyPreviewQuerySchema>;

const supplyQuantity = blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(14, 4)));

// What the dialog showed — compared under the lock as multisets (any order);
// a different outcome is 409 supply-changed with the fresh preview.
export const supplyExpectedSchema = z.object({
  deliveryDate: businessDateSchema.nullable(),
  orders: z.array(z.object({ articleId: z.string().uuid(), quantity: supplyQuantity, level: z.number().int().min(1).max(INT4_MAX) })).max(600),
  purchases: z.array(z.object({ articleId: z.string().uuid(), supplierId: z.string().uuid(), quantity: supplyQuantity })).max(600),
  lego: z
    .array(
      z.object({
        articleId: z.string().uuid(),
        sequenceNo: z.number().int().min(0).max(INT4_MAX),
        supplierId: z.string().uuid(),
        quantity: supplyQuantity,
      })
    )
    .max(600),
  // Where each supplier's rows go: the draft named (null = a new draft).
  targets: z
    .array(
      z.object({
        supplierId: z.string().uuid(),
        kind: z.enum(["purchase", "subcontract"]),
        purchaseOrderId: z.string().uuid().nullable(),
      })
    )
    .max(600),
});
export type SupplyExpected = z.infer<typeof supplyExpectedSchema>;

// POST /sales-orders/:id/supply — ONE transaction: the TOs (children before
// parents, on the check's days, locked when `lockPlans`), the IO rows per
// supplier (the oldest open draft or a new one), the KO's Förväntat
// leveransdatum when `setDeliveryDate`. `refills` = the behovsberäkning's
// own proposals for lagerstyrda articles, made after the commit through
// Skapa ordrar (with their key, so an already covered one is refused).
const supplyRefillsSchema = z
  .array(
    planningOrderProposalSchema.refine((p) => (p.kind === "purchase" || p.kind === "manufacture") && p.key !== undefined, {
      message: "a refill is a purchase or manufacture proposal with its key",
    })
  )
  .max(200)
  .default([]);

export const createSupplySchema = z.object({
  useAlternatives: z.boolean().optional(),
  lockPlans: z.boolean().default(true),
  setDeliveryDate: z.boolean().default(false),
  expected: supplyExpectedSchema,
  refills: supplyRefillsSchema,
});
export type CreateSupplyInput = z.infer<typeof createSupplySchema>;

// GET /manufacturing-orders/:id/supply (etapp 2, the TO card).
export const manufacturingSupplyQuerySchema = z.object({
  withRefills: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});

// POST /manufacturing-orders/:id/supply — ONE transaction: the semi-finished
// TOs (deepest first), the IO rows per supplier (the oldest open draft or a
// new one) for the bought material and the lego operations of the TO and
// the new TOs. `expected.deliveryDate` is null (a TO has no delivery date);
// `refills` as on the kundorder.
export const createManufacturingSupplySchema = z.object({
  expected: supplyExpectedSchema,
  refills: supplyRefillsSchema,
});
export type CreateManufacturingSupplyInput = z.infer<typeof createManufacturingSupplySchema>;

// Prognos (#10): PUT /articles/:id/forecast — the own quantity per month
// ("YYYY-MM"; null removes it so the average applies again). Only months in
// the horizon are accepted (400 forecast-month-outside-horizon); a month is
// given at most once.
export const forecastMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must be YYYY-MM");
export const articleForecastUpdateSchema = z.object({
  months: z
    .array(z.object({ month: forecastMonthSchema, quantity: blankSafe(z.coerce.number().nonnegative().max(numericMax(14, 4))).nullable() }))
    .min(1)
    .refine((months) => new Set(months.map((m) => m.month)).size === months.length, { message: "each month at most once" }),
});
export type ArticleForecastUpdateInput = z.infer<typeof articleForecastUpdateSchema>;

// GET /planning/structure — Strukturvyn (planeringsverktyget etapp 4): ONE
// order's whole tree, opened on a tillverkningsorder or on a kundorder —
// exactly one of the two. `withMaterials=true` (opt-in like withOutlook /
// withAbc; Tillverkningsorderöversikten): every drawn TO node also carries
// ALL its material rows (planned, withdrawn, rest) — the tree's own material
// nodes are only the open needs — and a TO that is not open its operations.
// Without it the answer is unchanged.
export const structureQuerySchema = z
  .object({
    manufacturingOrderId: z.string().uuid().optional(),
    salesOrderId: z.string().uuid().optional(),
    withMaterials: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
  })
  .refine((q) => (q.manufacturingOrderId ? 1 : 0) + (q.salesOrderId ? 1 : 0) === 1, {
    message: "exactly one of manufacturingOrderId and salesOrderId",
  });
export type StructureQuery = z.infer<typeof structureQuerySchema>;

// POST /planning/unlock-orders — Lås upp hela ordern (one TO) / Lås upp
// strukturen (every TO of the shown tree). Idempotent, so no `expected`:
// removing a lock can never hurt. Each TO at most once.
export const unlockOrdersSchema = z.object({
  manufacturingOrderIds: z
    .array(z.string().uuid())
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { message: "A manufacturing order may only be listed once" }),
});
export type UnlockOrdersInput = z.infer<typeof unlockOrdersSchema>;

// POST /manufacturing-orders/:id/replan-structure[/preview] — Planera om
// strukturen (planeringsverktyget etapp 5): the top TO and the chosen
// halvfabrikat-TOs under it planned again, children before parents, and
// locked. `dueDate` = the top's new färdigdatum (null = leave it);
// `moveComponentDueDates` writes Flytta halvfabrikatens suggestions for the
// chosen TOs; `includeOrderIds` = the chosen halvfabrikat (the top is always
// in). The preview may leave them out = the default choice. `expected` is
// what the preview answered (the tree's TOs with their due dates and planned
// days) — sent back unchanged; anything else under the lock is 409
// replan-structure-changed. No number fields.
const replanIncludeOrderIds = z
  .array(z.string().uuid())
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length, { message: "A manufacturing order may only be listed once" });
const replanStructureBase = z.object({
  dueDate: businessDateSchema.nullable(),
  moveComponentDueDates: z.boolean(),
});
export const replanStructurePreviewSchema = replanStructureBase.extend({ includeOrderIds: replanIncludeOrderIds.optional() });
export type ReplanStructurePreviewInput = z.infer<typeof replanStructurePreviewSchema>;
export const replanStructureSchema = replanStructureBase.extend({
  includeOrderIds: replanIncludeOrderIds,
  expected: z
    .array(
      z.object({
        manufacturingOrderId: z.string().uuid(),
        dueDate: businessDateSchema.nullable(),
        plannedStartDate: businessDateSchema.nullable(),
        plannedEndDate: businessDateSchema.nullable(),
      })
    )
    .min(1)
    // The whole tree, chosen or not — Strukturvyn's own bound on a tree.
    .max(600)
    .refine((rows) => new Set(rows.map((r) => r.manufacturingOrderId)).size === rows.length, {
      message: "A manufacturing order may only be listed once",
    }),
});
export type ReplanStructureInput = z.infer<typeof replanStructureSchema>;

// Kundorderns ändringar följer med (KO → TO → inköp etapp 5).
// GET /sales-orders/:id/follow-up[?rowId=] — what was made for one row (or
// the whole order: a cancellation, a changed date). POST — the row removed
// or the order cancelled in ONE transaction with the TOs the user chose to
// cancel and the Utkast IO rows to remove; the other linked TOs are kept
// for stock (unlinked). `expected` = the TO and IO row ids the preview
// listed, unchanged.
export const salesFollowUpQuerySchema = z.object({
  rowId: z.string().uuid().optional(),
});
export type SalesFollowUpQuery = z.infer<typeof salesFollowUpQuerySchema>;

const uniqueUuids = (max: number, what: string) =>
  z
    .array(z.string().uuid())
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, { message: `${what} must be unique` });

const followUpChoiceFields = {
  cancelOrderIds: uniqueUuids(600, "cancelOrderIds"),
  removePurchaseRowIds: uniqueUuids(600, "removePurchaseRowIds"),
  expected: z
    .object({
      orderIds: uniqueUuids(600, "orderIds"),
      purchaseRowIds: uniqueUuids(600, "purchaseRowIds"),
    })
    .strict(),
};

export const applySalesFollowUpSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("remove_row"),
      rowId: z.string().uuid(),
      // The row PATCH's revision question (askBumpRevision).
      bumpRevision: z.boolean().default(true),
      ...followUpChoiceFields,
    })
    .strict(),
  z
    .object({
      action: z.literal("cancel_order"),
      ...followUpChoiceFields,
    })
    .strict(),
]);
export type ApplySalesFollowUpInput = z.infer<typeof applySalesFollowUpSchema>;
