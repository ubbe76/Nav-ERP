import type {
  ApplyDeliveryTimeInput,
  CreateSupplyInput,
  CreateManufacturingSupplyInput,
  ArticleForecastUpdateInput,
  CapacityQuery,
  ComponentMovesInput,
  CoRunInput,
  MissingComponentsInput as MissingComponentsRequest,
  ConfiguratorSelection,
  CreatePlanningOrdersInput,
  DayPlanOrdersQuery,
  DayPlanQuery,
  DeliveryTimeCheckRequest,
  ListAbcQuery,
  ListRequirementsQuery,
  MoveOperationInput,
  Paged,
  ApplySalesFollowUpInput,
  ReplanStructureInput,
  ReplanStructurePreviewInput,
  RunPlanOrderInput,
  RunPlanPdfQuery,
  RunPlanQuery,
  StructureQuery,
  UnlockOrdersInput,
} from "@navet/shared";
import type { Tx } from "@navet/db";
import { parseSort, round4, roundToDecimals, roundUpToMultiple, SALES_ORDER_EDITABLE_STATUSES } from "@navet/shared";
import type { CoverageParentsLoad, PlanningRepository } from "../repository/planning.repository.js";
// Minska antal's floor (manufacturing's rule, a pure leaf function).
import { reduceMinimum } from "../../manufacturing/repository/order-follow-up.js";
import {
  FOLLOW_UP_OPEN_STATUSES,
  followUpChoiceProblem,
  followUpExpected,
  followUpReductions,
  followUpReplans,
  purchaseRowOwners,
  sameFollowUpExpected,
  type FollowUpCancelBlock,
  type FollowUpOrder,
  type FollowUpPurchaseRow,
  type FollowUpRow,
  type LinkedOrderFacts,
  type PurchaseCoverOwner,
  type SalesFollowUp,
} from "./sales-follow-up.js";
import type { SupplyOrderGroup, SupplyOrdersWriteResult } from "../../purchase/repository/purchase.repository.js";
import {
  buildManufacturingSupplyPreview,
  buildSupplyPreview,
  nothingToSupply,
  sameSupplyExpected,
  type ManufacturingSupplyPreview,
  type SupplyDraft,
  type SupplyGroup,
  type SupplyLine,
  type SupplyPreview,
  type SupplyRefill,
} from "./supply.js";
import { pegOverview, type PegAllocation, type PegSupplyKind, type Pegging } from "./pegging.js";
import {
  flattenMoves,
  moveCandidates,
  recordEarlierNeed,
  redateParentDemands,
  suggestMove,
  withEarliestNeed,
  type CoverageMove,
  type MoveCandidate,
} from "./component-moves.js";
import {
  MISSING_MAX_DEPTH,
  creationOrder,
  lateWarning,
  planMissingComponents,
  sameMissingOrders,
  type MissingArticle,
  type MissingComponentsPreview,
} from "./missing-components.js";
import {
  DEMAND_SALES_STATUSES,
  buildBomIndex,
  computeLowLevelCodes,
  computeRequirementsDetailed,
  explodeFromIndex,
  latestStartFor,
  proposalSummary,
  compareByLatest,
  type ConfiguredRowNeed,
  type LegoOperationRow,
  type DerivedDemand,
  type RequirementProposal,
  type RequirementRow,
  type RequirementsResult,
  type RequirementsInput,
  type PrimarySupplierWithBreaks,
} from "./requirements-calc.js";
import {
  buildLeadTimeContext,
  computeLegoOperationDates,
  computeMoStartDates,
  configuredLeadDays,
  moLeadDays,
  type DatingMoOperation,
  type LeadTimeContext,
} from "./requirements-dating.js";
import { legoReturnDate, manufacturingLeadDays, NO_LEAD_TIME_DEFAULTS } from "./manufacturing-lead-time.js";
import {
  mondayOf,
  capacityHorizon,
  computeCapacity,
  isLockedOperation,
  orderPlanStatus,
  orderPlannedRange,
  operationStarted,
  plannedDateRange,
  remainingOperationMinutes,
  resourceDayLoads,
  type CapacityDayLoad,
  type CapacityInput,
  type CapacityOperationRow,
  type CapacityResult,
  type PlannedDay,
} from "./capacity-calc.js";
import {
  buildArticleOverview,
  firmClosingBalance,
  firmDemandsOf,
  type ArticleOverview,
  type ArticleOverviewInput,
  type ArticleOverviewLoad,
} from "./article-overview.js";
import {
  articleForecastInput,
  firstDayOf,
  forecastMonthRows,
  historyMonths,
  horizonMonths,
  isForecastArticle,
  lastDayOf,
  type ArticleForecastInput,
  type ForecastMonth,
  type ForecastMonthRow,
} from "./forecast.js";
import type { AbcSettings, ForecastSettings } from "../../system/service/plan-settings.js";
import { classifyAbc, type AbcClass, type AbcClassification, type AbcSummaryRow } from "./abc.js";
import type { AbcArticleRow } from "../repository/planning.repository.js";
import { MIN_PLAN_MINUTES, PLAN_HORIZON_WEEKS, type PlanWorkCenter } from "./capacity-book.js";
import {
  longOperationWarnings,
  operationsWithPlan,
  planOperationMove,
  planProduction,
  type OperationPlan,
  type PlanOrder,
  type PlanWarning,
} from "./production-plan.js";
import {
  operationSuggestionOf,
  resourceSuggestions,
  type OperationResourceSuggestion,
  type ResourceSuggestion,
} from "./resource-suggestions.js";
import { lockProductionPlan } from "../repository/plan-lock.js";
import {
  buildRunPlan,
  defaultRunPlanToDate,
  runPlanStations,
  type RunPlanMaterial,
  type RunPlanOperationMaterials,
  type RunPlanResult,
  type RunPlanRow,
  type RunPlanStamp,
} from "./run-plan.js";
import { coRunOrder, coRunRunOrder, groupRunPlanByMaterial, planCoRun, type CoRunPlan, type CoRunResult } from "./co-run.js";
import { buildDayPlan, DAY_PLAN_MAX_AHEAD_DAYS, dayPlanDays, type DayPlanPresent, type DayPlanResult } from "./day-plan.js";
import { dayPlanArrivals, dayPlanOrderSpan, dayPlanShipments, onOrderSpan, type DayPlanOrdersResult } from "./day-plan-orders.js";
import {
  buildStructureTree,
  exclusiveOrderIds,
  nextStructureLevel,
  structureDemands,
  STRUCTURE_MAX_DEPTH,
  type StructureDemand,
  type StructureInput,
  type StructureOrderFacts,
  type StructureResult,
  type StructureRootRow,
} from "./structure-tree.js";
import {
  planStructure,
  replanOrders,
  replanSelection,
  replanStructureOutcome,
  replanTree,
  REPLAN_MAX_INCLUDED,
  sameReplanExpected,
  type ReplanStructureResult,
} from "./structure-replan.js";
import { isCoRunMaterial, linkedOperationMaterials } from "../../manufacturing/service/operation-materials.js";
import type { RunPlanPdfInput } from "../../mail/service/document-pdf.js";
import type { AuditEntry, AuditWriter } from "../../system/repository/audit.repository.js";
import {
  deliveryTimeAnswer,
  runDeliveryTimeChecks,
  type DeliveryTimeAnswer,
  type DeliveryTimeRuns,
  type DtcArticle,
  type DtcOperation,
  type DtcRowInput,
  type DtcWorkCenter,
} from "./delivery-time-check.js";
import {
  findFirmDemand,
  holidayLookbackStart,
  suggestDueDate,
  type DueDateSuggestion,
  type FirmDemand,
} from "./due-date-suggestion.js";
import { uncoveredConfiguredQuantity } from "./configured-coverage.js";
import {
  endsStep,
  legoRowCoverage,
  purchaseRowCoverage,
  uniqueEnds,
  type EndsWalkNode,
  type PurchaseCoverageEnd,
  type PurchaseCoverageRow,
} from "./purchase-coverage.js";
import {
  configuredRowCoverage,
  orderOutlook,
  outlookRow,
  type OrderOutlook,
  type OutlookAllocation,
  type OutlookOrderHead,
  type OutlookRow,
  type SalesOrderDeliveryOutlook,
} from "./delivery-outlook.js";
import {
  deliveryFromShipDate,
  deliveryHolidayWindow,
  effectiveDeliverySettings,
  shipDateFor,
  suggestPurchaseDeliveryDate,
  // Anchored in Europe/Stockholm — a UTC date would be yesterday's for the
  // first hours after midnight (summer time).
  stockholmToday,
  type DeliveryDefaults,
  type DeliverySettings,
  type PartnerDeliveryFields,
} from "../../system/service/delivery-days.js";
import { promiseDueDates } from "./promise-due-dates.js";
import { resolveSupplierPrice } from "../../purchase/service/supplier-price.js";
import { configurationLines } from "../../configurator/service/configuration-lines.js";
import { selectionFromEntries } from "../../configurator/service/variant-identity.js";
import { addDays, previousWorkingDay } from "../../system/service/delivery-days.js";
import type { ConfiguredStructureReader } from "../../configurator/service/configurator.service.js";

// Own copy rather than importing the article module's class — planning
// stays a leaf that only knows its repository (same as costing.service.ts).
export class ArticleNotFoundError extends Error {
  constructor(id: string) {
    super(`Article ${id} not found`);
    this.name = "ArticleNotFoundError";
  }
}

// Own copy for the same reason (pegging #9: GET /manufacturing-orders/:id/coverage).
// Prognos (#10): PUT /articles/:id/forecast with a month outside the
// horizon (the current month plus planning_forecast_horizon_months − 1) —
// 400, nothing written.
export class ForecastMonthOutsideHorizonError extends Error {
  constructor(public readonly month: string) {
    super(`Month ${month} is outside the forecast horizon`);
    this.name = "ForecastMonthOutsideHorizonError";
  }
}

// ABC-klassning (#10, etapp 2): one row of GET /planning/abc — the article,
// its förbrukning over the period, the value and the class, plus the
// Planering card's fields shown beside it. The price columns (standardCost,
// value, share, cumulativeShare) are nulled by the route for a user
// without price permission.
export interface AbcRow extends AbcArticleRow, AbcClassification {
  consumed: number;
}

export interface AbcList {
  rows: AbcRow[];
  total: number;
  // The whole classification's count and value per class (not the filter's).
  summary: AbcSummaryRow[];
  // The period the consumption was summed over (whole months before the
  // current one) and the limits in force — for the page's help text.
  period: { months: number; from: string; to: string };
  limits: { aPercent: number; bPercent: number };
}

export interface ArticleForecast {
  forecastControlled: boolean;
  historyMonths: number;
  horizonMonths: number;
  average: number;
  history: { month: ForecastMonth; consumed: number }[];
  months: ForecastMonthRow[];
}

export class ManufacturingOrderNotFoundError extends Error {
  constructor(id: string) {
    super(`Manufacturing order ${id} not found`);
    this.name = "ManufacturingOrderNotFoundError";
  }
}

// Till på inköpsordern: same code as the purchase module's (own copy, like
// ManufacturingOrderNotFoundError above).
export class PurchaseOrderNotFoundError extends Error {
  constructor(id: string) {
    super(`Purchase order ${id} not found`);
    this.name = "PurchaseOrderNotFoundError";
  }
}

// Till på inköpsordern (KO → TO → inköp, etapp 3): GET
// /purchase-orders/:id/coverage — per open row what it covers
// (purchase-coverage.ts). A received, closed or cancelled order has no rows.
export interface PurchaseOrderCoverage {
  purchaseOrderId: string;
  orderNumber: string;
  status: string;
  rows: PurchaseCoverageRow[];
}

// Inköp kommer för sent för behovet (the alert, KO → TO → inköp etapp 4).
export interface NeedLatePurchaseOrder {
  purchaseOrderId: string;
  orderNumber: string;
  supplierName: string;
  lateRows: number;
  daysLate: number; // working days, the latest row
  earliestNeed: string | null; // the earliest need a late row misses
}

// Flytta halvfabrikaten: a TO in the request is not open (same code as the
// manufacturing module's header PATCH — own copy, planning stays a leaf).
export class InvalidStatusTransitionError extends Error {
  constructor(public orderNumber: string, public status: string) {
    super(`Cannot move the planned finish date of a ${status} order (${orderNumber})`);
    this.name = "InvalidStatusTransitionError";
  }
}

// Flytta halvfabrikaten: a TO's due date is no longer the one the dialog
// showed (expectedDueDate) — someone moved it meanwhile. Nothing is written.
export class ComponentMoveChangedError extends Error {
  constructor(
    public orderNumber: string,
    public expectedDueDate: string | null,
    public currentDueDate: string | null
  ) {
    super(`The due date of ${orderNumber} changed meanwhile (expected ${expectedDueDate ?? "none"}, now ${currentDueDate ?? "none"})`);
    this.name = "ComponentMoveChangedError";
  }
}

// Skapa saknade halvfabrikat: the preview recomputed under the lock is not
// the one the client confirmed (expected) — a TO created meanwhile, a
// changed need. 409; the body carries the fresh preview, nothing written.
// Skapa saknade halvfabrikat's answer (GET/POST …/missing-components): the
// TOs and the notes, as before the buy mode (Skapa det som saknas).
export type MissingComponentsAnswer = Pick<MissingComponentsPreview, "orders" | "notes">;
const missingAnswer = (preview: MissingComponentsPreview): MissingComponentsAnswer => ({ orders: preview.orders, notes: preview.notes });

export class MissingComponentsChangedError extends Error {
  constructor(public result: MissingComponentsAnswer) {
    super("Läget har ändrats sedan förhandsvisningen — se de nya tillverkningsordrarna och försök igen");
    this.name = "MissingComponentsChangedError";
  }
}

// Skapa saknade halvfabrikat: nothing left to make a TO for (covered
// meanwhile, or what is missing is bought). 409.
export class NothingToCreateError extends Error {
  constructor() {
    super("Det finns inga saknade halvfabrikat att skapa tillverkningsordrar för");
    this.name = "NothingToCreateError";
  }
}

// Skapa det som saknas: the outcome changed since the dialog's preview (a
// date, a TO, a bought line, the draft the rows go on). 409 with the fresh
// preview in `result`; nothing written.
export class SupplyChangedError extends Error {
  constructor(public result: SupplyPreview | ManufacturingSupplyPreview) {
    super("Läget har ändrats sedan förhandsvisningen — se den nya och försök igen");
    this.name = "SupplyChangedError";
  }
}

// Skapa det som saknas: nothing to make or buy for the order (covered, or
// what is short is lagerstyrt — the behovsberäkning's). 409.
export class NothingToSupplyError extends Error {
  constructor() {
    super("Ordern saknar inget som skapas här — det som fattas täcks redan eller är lagerstyrt");
    this.name = "NothingToSupplyError";
  }
}

// Leveranstidskontroll's own lookups — planning stays a leaf, so these are
// its own classes; the derived codes match the sales module's
// (customer-not-found, sales-order-not-found, configuration-required).
export class CustomerNotFoundError extends Error {
  constructor(id: string) {
    super(`Customer ${id} not found`);
    this.name = "CustomerNotFoundError";
  }
}

export class SalesOrderNotFoundError extends Error {
  constructor(id: string) {
    super(`Sales order ${id} not found`);
    this.name = "SalesOrderNotFoundError";
  }
}

// Kundorderns ändringar följer med (KO → TO → inköp etapp 5): what was made
// for the row or order is no longer what the dialog listed (`expected`), or
// a chosen TO can no longer be cancelled. Nothing written; `result` is the
// fresh follow-up. 409.
export class SalesFollowUpChangedError extends Error {
  constructor(public result: SalesFollowUp) {
    super("Läget har ändrats sedan förhandsvisningen — se den nya och försök igen");
    this.name = "SalesFollowUpChangedError";
  }
}

// The choice itself is not allowed (a halvfabrikat without its parent, an
// IO row still needed, something not listed). 400.
export class SalesFollowUpChoiceInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SalesFollowUpChoiceInvalidError";
  }
}

// Leveranstidskontroll on an order that is no longer open (delivered,
// invoiced, cancelled): there is nothing left to promise a date for. 409.
// The reservation ("reserve") is stricter — its TOs are linked to the rows
// like Skapa TO, which needs a confirmed order, so a quote is refused too.
export class SalesOrderNotOpenError extends Error {
  constructor(public status: string, action: "check" | "reserve" = "check") {
    super(
      action === "reserve"
        ? `Kundordern är inte bekräftad (status ${status}) — tillverkningsordrar kan bara skapas för en bekräftad order eller en order under tillverkning`
        : `Kundordern är inte öppen (status ${status}) — leveranstiden kan bara kontrolleras för offert, bekräftad eller under tillverkning`
    );
    this.name = "SalesOrderNotOpenError";
  }
}

// The statuses Leveranstidskontroll accepts — the same set the order card's
// header edits allow (quote/ordered/confirmed/in_production): a quote that
// has given an order (ordered) is checked like any quote — it can give more.
const OPEN_SALES_ORDER_STATUSES: ReadonlySet<string> = new Set(SALES_ORDER_EDITABLE_STATUSES);
// The statuses the reservation accepts — a linked TO needs a confirmed order
// (prepareCreate's LinkedOrderStatusError), so the guard sits up front.
const RESERVABLE_SALES_ORDER_STATUSES: ReadonlySet<string> = new Set(["confirmed", "in_production"]);

// A beställningsvara row whose stored choices the template now resolves to
// another configuration (a group added later with a förval) — the
// behovsberäkningen's row, the färdigdatum's lead time and the
// Leveranstidskontroll's row; the TO itself is refused the same way.
export const TEMPLATE_CHANGED_MESSAGE = "Mallen har ändrats sedan raden konfigurerades — använd Ändra konfiguration";

// Reservationen: the check run under the lock gave another delivery date
// than the one the client was shown. 409 — the body carries the new result
// so the dialog can show it and offer the button again. Nothing is written.
export class DeliveryTimeChangedError extends Error {
  constructor(
    // The date in the mode the client chose (useAlternatives); `result` is
    // the check's own answer, as POST /delivery-time-check gives it.
    public deliveryDate: string | null,
    public result: DeliveryTimeAnswer,
    // The date held but the number of TOs to create did not (expectedOrders).
    public orders?: { expected: number; actual: number }
  ) {
    super(
      deliveryDate === null
        ? "Läget har ändrats sedan kontrollen — det går inte längre att lova ett datum"
        : orders
          ? `Läget har ändrats sedan kontrollen — det skapas nu ${orders.actual} tillverkningsordrar i stället för ${orders.expected}`
          : `Läget har ändrats sedan kontrollen — det nya datumet är ${deliveryDate}`
    );
    this.name = "DeliveryTimeChangedError";
  }
}

// Reservationen: the check found no shortage batch on a manufactured
// article — nothing to make a TO for (what is missing is bought, or already
// on its way). 409.
export class NothingToReserveError extends Error {
  constructor() {
    super("Kontrollen fann inget att tillverka — det som saknas köps in eller finns redan på väg");
    this.name = "NothingToReserveError";
  }
}

// Produktionsplanering: Flytta / Lås upp on an operation that does not exist.
export class OperationNotFoundError extends Error {
  constructor(id: string) {
    super(`Operation ${id} not found`);
    this.name = "OperationNotFoundError";
  }
}

// Flytta on an operation the plan cannot place: done, lego, 0 minutes, or
// its order is not released/in progress. 409.
export class OperationNotPlannableError extends Error {
  constructor(public reason: "done" | "subcontract" | "no_time" | "order_not_open") {
    super(
      reason === "done"
        ? "Operationen är klar och kan inte flyttas"
        : reason === "subcontract"
          ? "En legooperation planeras inte på egen kapacitet"
          : reason === "no_time"
            ? "Operationen har ingen återstående tid att planera"
            : "Tillverkningsordern är inte frisläppt eller pågående"
    );
    this.name = "OperationNotPlannableError";
  }
}

// Flytta to a day before today: the work cannot happen in the past (the
// engine would clamp it to today silently). 400.
export class PlanDateInPastError extends Error {
  constructor(public date: string, public today: string) {
    super(`${date} har passerat — en operation kan inte flyttas till en dag före i dag (${today})`);
    this.name = "PlanDateInPastError";
  }
}

// Körplan for a legoresurs: a supplier's work is bought, never run on our
// own floor — the körplan lists own resources only. 400.
export class RunPlanSubcontractResourceError extends Error {
  constructor(public workCenterCode: string) {
    super(`${workCenterCode} är en legoresurs — körplanen visar bara egna resurser`);
    this.name = "RunPlanSubcontractResourceError";
  }
}

// Ordningen inom dagen: the day's operations on the resource are not the
// ones the client sent — one was moved, finished or switched resource in
// the meantime, or an id is unknown. Nothing is written; the web reads the
// körplan again. 409.
export class RunPlanOrderChangedError extends Error {
  constructor(public workCenterCode: string, public date: string) {
    super(`Körplanen för ${workCenterCode} ${date} har ändrats — läs om listan`);
    this.name = "RunPlanOrderChangedError";
  }
}

// Samkör: a selected operation is not where the list showed it — another
// resource, another start day, done, or its order no longer open. Nothing is
// written; the web reads the list again. 409.
export class CoRunChangedError extends Error {
  constructor(public workCenterCode: string, public date: string) {
    super(`Planen för ${workCenterCode} har ändrats sedan listan lästes — läs om listan och välj operationerna igen`);
    this.name = "CoRunChangedError";
  }
}

// Flytta with expectedStartDate: the operation's stored start day is another
// than the one the view showed (someone moved it, or Planera ran, in
// between). Nothing is written; the web reads again. 409.
export class OperationPlanChangedError extends Error {
  constructor(public orderNumber: string, public sequenceNo: number) {
    super(`Operation ${sequenceNo} på ${orderNumber} har flyttats sedan vyn lästes — läs om och försök igen`);
    this.name = "OperationPlanChangedError";
  }
}

// Planera om strukturen: the tree or its dates are not what the preview
// showed — a TO more or less under the top, another färdigdatum, other
// planned days, or a chosen TO that may not be chosen. Nothing is written;
// the body carries the fresh preview (as missing-components-changed). 409.
export class ReplanStructureChangedError extends Error {
  constructor(public result: ReplanStructureResult) {
    super("Strukturen eller planen har ändrats sedan förhandsvisningen — den har räknats om");
    this.name = "ReplanStructureChangedError";
  }
}

// Planera om strukturen: a chosen TO does not fit within the plan horizon
// (S32) — its parent would have no day to stand on. Nothing is written. 409.
export class ReplanStructureNotPlannableError extends Error {
  constructor(public orderNumbers: string[]) {
    super(`Kapaciteten räcker inte inom två år för ${orderNumbers.join(", ")} — strukturen kan inte planeras om`);
    this.name = "ReplanStructureNotPlannableError";
  }
}

// Dagplan for a day outside its window: a passed day, or one more than
// DAY_PLAN_MAX_AHEAD_DAYS ahead (S5 — Beläggning's day view at its widest). 400.
export class DayPlanDateOutOfRangeError extends Error {
  constructor(public date: string, public today: string) {
    super(`${date} ligger utanför dagplanen — den visar i dag (${today}) och sex veckor framåt`);
    this.name = "DayPlanDateOutOfRangeError";
  }
}

// The körplan's Swedish texts, shared by every surface the API prints them
// on (the PDF). The web has its own labels for the same fields.
const formatRunPlanHours = (hours: number) =>
  `${hours.toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace("−", "-")} h`;
// The körplan PDF's day headings (Monday first).
const RUN_PLAN_WEEKDAYS = ["mån", "tis", "ons", "tor", "fre", "lör", "sön"] as const;
const formatRunPlanQuantity = (quantity: number) =>
  quantity.toLocaleString("sv-SE", { maximumFractionDigits: 4 }).replace("−", "-");
function runPlanStatusLabel(row: RunPlanRow): string {
  switch (row.status) {
    case "planned_order":
      return "Planerad TO";
    case "ready":
      return "Redo";
    case "partial":
      return `${formatRunPlanQuantity(row.available ?? 0)} redo · väntar på op ${row.waitingForSequenceNo}`;
    case "not_ready":
      return `Väntar på op ${row.waitingForSequenceNo}`;
  }
}

// Dagplanens material cell in the PDF — text only, no symbols (S13).
function dayPlanMaterialText(row: RunPlanRow): string {
  if (!row.materialLinked) return "–";
  return row.materials
    .map((m) => {
      if (m.status === "available") return `${m.articleNumber} (finns)`;
      const missing = `saknas ${formatRunPlanQuantity(m.missingQuantity)}${m.unit ? ` ${m.unit}` : ""}`;
      if (!m.supply) return `${m.articleNumber} (${missing})`;
      // "kommer 2026-12-02 IO-88", an overdue supply "försenad 2026-11-25
      // IO-88" — and what nothing covers of the row beside it.
      const coming = `${m.supply.late ? "försenad" : "kommer"} ${m.supply.date ?? "utan datum"} ${m.supply.documentNumber}`;
      return `${m.articleNumber} (${coming}${m.missingQuantity > 0 ? `, ${missing}` : ""})`;
    })
    .join("; ");
}

// Flytta to a day where the resource has no capacity at all (a weekend, a
// röd dag, a free day in its schedule — or, for a resource without a
// calendar, not a working day): the forced start took nothing that day and
// the operation would silently land — and be locked — some later day.
// Refused instead (review 2026-11-10, per day since #18).
export class PlanDateNoCapacityError extends Error {
  constructor(
    public date: string,
    public workCenterCode: string
  ) {
    super(`${workCenterCode} har ingen kapacitet ${date} — välj en annan dag`);
    this.name = "PlanDateNoCapacityError";
  }
}

// What Planera, Flytta and the planning of a new TO answer with.
export interface PlanRunResult {
  plannedAt: string;
  orders: number;
  operations: number;
  warnings: PlanWarning[];
  // Förslag på resurs (#15) on the plan this run just wrote — Planera never
  // switches a resource itself, the notice lists what could be switched.
  resourceSuggestions: ResourceSuggestion[];
}

export interface PlannedOperationDates {
  plannedStartDate: string | null;
  plannedEndDate: string | null;
  planLocked: boolean;
}

export interface MoveOperationResult {
  operation: PlannedOperationDates;
  following: { moOperationId: string; sequenceNo: number; plannedStartDate: string | null; plannedEndDate: string | null }[];
  warnings: PlanWarning[];
}

// POST /planning/operations/:opId/move/preview — what the move would do,
// nothing written: the operation's and the following operations' new days
// and the warnings exactly as the move answers them, plus the target day's
// load on the operation's resource before and after (resourceDayLoads — the
// matrix's bucket, overload from the flag).
export interface MoveOperationPreview {
  operation: { plannedStartDate: string | null; plannedEndDate: string | null };
  following: MoveOperationResult["following"];
  warnings: PlanWarning[];
  dayLoad: { before: CapacityDayLoad; after: CapacityDayLoad };
}

// The TO list's plan summary per order (min/max over the pending
// operations' planned days, Sen from the plan walk).
export interface OrderPlanSummary {
  plannedStartDate: string | null;
  plannedEndDate: string | null;
  late: boolean;
  // orderPlanStatus's finish (the last day of the plan's remaining
  // allocation, lego through the resource's Ledtid + Kötid after the
  // chain's floor, never before today) when the TO
  // is planned, else null. Pegging (#9) reads the TO's ready date as
  // plannedFinish ?? dueDate — the same rule that decides Sen, from the
  // same load, so the two can never disagree.
  plannedFinish: string | null;
}

// What the manufacturing module needs from the plan (bound late in app.ts,
// like the configurator's readers): a new TO's operations planned inside
// its own create transaction, and the list's summaries.
export interface ManufacturingPlanReader {
  // `refuseMismatch` (the reservation on the date with alternatives): a
  // given plan the TO's operations no longer match throws
  // ReservedPlanMismatchError instead of the engine's plan with a warning.
  planNewOrderInTx(tx: Tx, manufacturingOrderId: string, given?: GivenOperationPlan[], opts?: GivenPlanOptions): Promise<string[]>;
  // Ändra operationer: the order's operations replanned inside the edit's
  // transaction (Planera's rules for one order), the warnings as texts.
  replanOrderInTx(tx: Tx, manufacturingOrderId: string): Promise<string[]>;
  orderPlanSummaries(orderIds: string[]): Promise<Map<string, OrderPlanSummary>>;
  // Förslag på resurs (#15) for one TO's operations (the TO card), keyed by
  // mo_operations.id; only operations with a förslag are in the map.
  // Optional for the fixtures' readers: left out = no förslag.
  operationResourceSuggestions?(manufacturingOrderId: string): Promise<Map<string, OperationResourceSuggestion>>;
  // Pegging (#9): of the given TOs, those with Halvfabrikat sent — a TO
  // covering one of their material needs is late for it. Optional for the
  // fixtures' readers: left out = nothing is component-late.
  componentLateOrders?(orderIds: string[]): Promise<Set<string>>;
  // The same batch with Material sent / Material saknas (KO → TO → inköp
  // etapp 4) — each TO's OWN material; only open TOs are in the map.
  // Optional like componentLateOrders: left out = no marks.
  orderMaterialStates?(orderIds: string[]): Promise<Map<string, OrderMaterialState>>;
}

// A TO's own material against what covers it (pegging #9; KO → TO → inköp
// etapp 4): Halvfabrikat sent = a late allocation from a TO supply,
// Material sent = a late allocation from an inköpsorder, Material saknas = a
// material row with a quantity nothing covers (any article but a tjänst —
// a halvfabrikat without a TO is missing material too). Signals only: the
// plan does not wait for material.
export interface OrderMaterialState {
  componentLate: boolean;
  materialLate: boolean;
  materialMissing: boolean;
}
const NO_MATERIAL_STATE: OrderMaterialState = { componentLate: false, materialLate: false, materialMissing: false };

// --- Pegging (#9): the TO card's coverage ---------------------------------
export interface CoverageAllocation {
  kind: PegSupplyKind;
  documentId: string | null; // null = stock
  documentNumber: string | null;
  quantity: number;
  readyDate: string | null; // floored at today; null = undated
  late: boolean;
  undated: boolean;
  daysLate: number;
  isDraft: boolean;
}

// One of the parent's material needs (a material row with rest, or a planned
// TO's explosion) and what covers it.
export interface CoverageMaterial {
  rowId: string; // the overview row id (mat:<rowId> / pmat:<moId>)
  kind: "mo_material" | "mo_planned_material";
  articleId: string;
  articleNumber: string;
  articleName: string;
  articleType: "manufactured" | "purchased" | "service";
  needDate: string | null;
  quantity: number; // rest, base unit
  allocations: CoverageAllocation[];
  uncovered: number;
}

// Where the parent's own output goes — the demands its supply row covers.
// kind "stock": the shortage of a negative balance (today).
export interface CoverageGoesTo {
  kind: "sales_order" | "mo_material" | "mo_planned_material" | "stock";
  documentId: string | null;
  documentNumber: string | null;
  partner: string | null;
  needDate: string | null;
  quantity: number;
  late: boolean;
  daysLate: number;
}

export interface ManufacturingOrderCoverage {
  manufacturingOrderId: string;
  orderNumber: string;
  status: string;
  materials: CoverageMaterial[];
  goesTo: CoverageGoesTo[];
  surplus: number; // "till lager"
  componentLate: boolean;
  // Material sent / Material saknas — the TO's own material (OrderMaterialState).
  materialLate: boolean;
  materialMissing: boolean;
  // Flytta halvfabrikaten: the TOs covering this TO's needs whose due date
  // should change, and theirs (component-moves.ts) — flat, depth-first.
  moves: CoverageMove[];
}

// Flytta halvfabrikaten's answer. The notice is a user-facing Swedish text
// like the warnings elsewhere (Skapa ordrar, releaseWarnings).
export interface ComponentMovesResult {
  moved: { id: string; orderNumber: string; dueDate: string }[];
  notice: string;
}
export const COMPONENT_MOVE_NOTICE = "Kör Planera i Beläggning för att lägga om veckorna.";

// Skapa saknade halvfabrikat's answer: the TOs in creation order (children
// before parents), `quantity` the TO's own quantity from the create.
export interface CreateMissingComponentsResult {
  manufacturingOrders: { id: string; orderNumber: string; articleNumber: string; quantity: number; level: number }[];
  // The preview's late rows (hinner inte) and the TOs' releaseWarnings
  // prefixed with the TO number. Never a refusal.
  warnings: string[];
}

// What the manufacturing module answers Flytta halvfabrikaten's write
// (setDueDatesInTx): every TO must exist, be open and still have the due
// date the dialog showed, else nothing is written.
export type SetDueDatesOutcome =
  | { ok: true; updated: { id: string; orderNumber: string; before: string | null; after: string }[] }
  | { ok: false; reason: "not_found"; manufacturingOrderId: string }
  | { ok: false; reason: "invalid_status"; manufacturingOrderId: string; orderNumber: string; status: string }
  | {
      ok: false;
      reason: "due_date_changed";
      manufacturingOrderId: string;
      orderNumber: string;
      expectedDueDate: string | null;
      currentDueDate: string | null;
    };

const OPEN_MO_STATUSES: ReadonlySet<string> = new Set(["released", "in_progress"]);
// The händelselogg's view of a reservation's switch: "Op 20: 110 → 120".
const switchAuditView = (s: ReservedResourceSwitch) => ({ sequenceNo: s.sequenceNo, fromCode: s.fromCode, toCode: s.toCode });
const hasPlan = (op: CapacityOperationRow) => !!op.plannedDays && op.plannedDays.length > 0;

export class ConfigurationRequiredError extends Error {
  constructor(public articleNumber: string) {
    super(`${articleNumber} är en mall i konfiguratorn — konfigurera den`);
    this.name = "ConfigurationRequiredError";
  }
}

export class ConfigurationNotAllowedError extends Error {
  constructor(public articleNumber: string) {
    super(`${articleNumber} är ingen mall i konfiguratorn`);
    this.name = "ConfigurationNotAllowedError";
  }
}

// Narrow creator interfaces declared consumer-side (the StockBalanceReader
// pattern): satisfied structurally by purchaseService/manufacturingService.
// Order creation goes through the existing services' own creation paths so
// number series, validation and transactions stay in one place.
export interface PurchaseOrderCreator {
  createPurchaseOrder(
    // No rate: the purchase service looks today's up for a supplier in
    // another currency (a failure is an error row, like any other).
    input: { supplierId: string; expectedDeliveryDate?: string },
    createdBy: string
    // currency: the order's (the supplier's) — a catalog price in another
    // currency is not put on the row.
    // exchangeRate: the order's SEK rate — a lego operation's prices are in
    // kronor and are converted with it for an order in another currency.
  ): Promise<{ id: string; orderNumber: string; currency?: string; exchangeRate?: string | number }>;
  addRow(
    purchaseOrderId: string,
    input: {
      articleId: string;
      quantity: number;
      unitPrice: number;
      // Lego rows: the MO operation the row buys + the one-off ställpris.
      moOperationId?: string;
      setupPrice?: number;
      // Önskat leveransdatum when it differs from the order's.
      expectedDeliveryDate?: string;
    }
  ): Promise<unknown>;
  cancel(purchaseOrderId: string): Promise<unknown>;
}

export interface ManufacturingOrderCreator {
  // releaseWarnings: the new TO's release shortage warnings (it is released
  // at creation), passed on in Skapa ordrar's result.
  createManufacturingOrder(
    input: { articleId: string; quantity: number; note?: string; dueDate?: string },
    createdBy: string | null
  ): Promise<{ id: string; orderNumber: string; releaseWarnings?: string[] }>;
  // Konfigurator 4c: a configured proposal's TO is made FROM its KO row — the
  // row owns the choices (and the manufacturing service derives the
  // structure, re-checking the row's key under the row lock).
  createFromSalesOrderRow(
    rowId: string,
    input: { quantity?: number; dueDate?: string | null; onlyUncovered?: boolean },
    createdBy: string | null
  ): Promise<{ id: string; orderNumber: string; releaseWarnings?: string[] }>;
  // Reservationen: the same create inside the caller's transaction (the
  // whole tree of TOs, all or nothing), with the days the check booked
  // written as the plan (by sequence number and resource — an alternative
  // the check chose is switched to, Vald för hand). With a salesOrderRowId
  // the TO is linked to the row and the KO flips to in_production, exactly
  // like Skapa TO; a configured row's structure is derived from the row.
  createManufacturingOrderInTx(
    tx: Tx,
    input: { articleId?: string; salesOrderRowId?: string; quantity: number; note?: string; dueDate?: string | null },
    createdBy: string | null,
    opts?: { plannedDays?: GivenOperationPlan[] } & GivenPlanOptions
  ): Promise<{ id: string; orderNumber: string; quantity: string | number; releaseWarnings: string[]; createdAudit: AuditEntry }>;
  // Flytta halvfabrikaten (pegging #9): the TOs' due dates set inside the
  // planning transaction — the manufacturing module owns manufacturing_orders
  // (the lock, the status guard and the expected-date check live there).
  setDueDatesInTx(tx: Tx, moves: ComponentMovesInput["moves"]): Promise<SetDueDatesOutcome>;
}

// Reservationen's sales-side writes: the KO rows locked up front (the lock
// order advisory → rows → header, see applyDeliveryTime) and, last, the
// KO's Förväntat leveransdatum, set by the sales service inside the
// planning transaction with the header PATCH's status guard (declared
// consumer-side like the creators above; app.ts passes salesService).
// What the check's load leaves for Skapa det som saknas (supply.ts) — the
// same rows the check counted with, never a second load.
export interface DeliveryCheckContext {
  today: string;
  orderInfo: { status: string; expectedDeliveryDate: string | null } | null;
  articles: Map<string, { articleNumber: string; name: string }>;
  suppliers: Map<string, PrimarySupplierWithBreaks>;
  delivery: { defaults: DeliveryDefaults; offDays: ReadonlySet<string> };
  routingLego: Map<string, string | null>;
  configuredRowKeys: Set<string>;
  // Ordrarna mot datumet (etapp 2): the customer's effective delivery
  // settings (null = no customer) and the order rows with a leveransdatum
  // of their own — a write of the order's date leaves those.
  customer: DeliverySettings | null;
  ownDateRowKeys: Set<string>;
}

// Skapa det som saknas: the purchase module's parts of the ONE transaction
// (purchaseService; optional so the fixtures that never supply need not
// wire them).
export interface SupplyPurchaseWriter {
  supplyRate(supplierId: string): Promise<{ currency: string; exchangeRate: number }>;
  prepareSupplyRows(
    rows: { articleId: string; quantity: number; unitPrice: number; expectedDeliveryDate?: string }[]
  ): Promise<(SupplyOrderGroup["rows"][number])[]>;
  supplyDraftTargets(supplierIds: string[], dbc?: Tx): Promise<Map<string, { purchase: SupplyDraft | null; subcontract: SupplyDraft | null }>>;
  writeSupplyOrdersInTx(tx: Tx, groups: SupplyOrderGroup[], createdBy: string): Promise<SupplyOrdersWriteResult>;
  auditSupplyOrders(orders: (SupplyOrdersWriteResult & { ok: true })["orders"], userId: string | null): Promise<void>;
}

export interface SalesOrderDateWriter {
  lockRowsInTx(tx: Tx, rowIds: string[]): Promise<void>;
  setExpectedDeliveryDateInTx(tx: Tx, salesOrderId: string, date: string): Promise<{ orderNumber: string; previous: string | null }>;
}

// Kundorderns ändringar följer med (etapp 5): the three modules' writes in
// the planning transaction (app.ts passes salesService, manufacturingService
// and purchaseService). Each returns its händelselogg entries; the planning
// service logs them after the commit.
export interface SalesFollowUpWriters {
  sales: {
    deleteRowInTx(tx: Tx, salesOrderId: string, rowId: string, bumpRevision: boolean, userId: string | null): Promise<AuditEntry>;
    cancelInTx(tx: Tx, salesOrderId: string, userId: string | null): Promise<AuditEntry>;
  };
  manufacturing: {
    cancelInTx(
      tx: Tx,
      moId: string,
      context: { forOrder: string },
      userId: string | null
    ): Promise<{ ok: true; audit: AuditEntry } | { ok: false; reason: string }>;
    unlinkSalesRowsInTx(
      tx: Tx,
      moIds: readonly string[],
      context: { forOrder: string; rowLabels: ReadonlyMap<string, string> },
      userId: string | null
    ): Promise<AuditEntry[]>;
  };
  purchase: {
    deleteRowInTx(tx: Tx, purchaseOrderId: string, rowId: string, context: { forOrder: string }, userId: string | null): Promise<AuditEntry[]>;
  };
}

// What POST /sales-orders/:id/follow-up did.
export interface ApplySalesFollowUpResult {
  salesOrderId: string;
  orderNumber: string;
  action: "remove_row" | "cancel_order";
  cancelledOrders: string[];
  keptOrders: string[];
  removedPurchaseRows: { orderNumber: string; articleNumber: string }[];
}

// The reservation's given plan for one operation of a new TO (the check's
// batch): the days to write, keyed by sequence number, and the resource the
// check placed it on. A resource other than the operation's own must be one
// of its possible resources (mo_operation_resources) — then the operation
// is switched to it (Vald för hand) before the days are written. Left out
// = the operation's own resource. The days are written as they are (no
// engine run) through the one writer, which rounds them (roundPlanDays).
export interface GivenOperationPlan {
  sequenceNo: number;
  workCenterId?: string;
  days: PlannedDay[];
}

export interface GivenPlanOptions {
  // Refuse (ReservedPlanMismatchError) instead of planning on the ordinarie
  // with a warning when the TO's operations no longer match the given plan.
  refuseMismatch?: boolean;
}

// Reservationen on the date with alternatives (#15, granskningen av etapp
// 3): a TO's operations or possible resources no longer match what the
// check under the lock planned — a routing edit or a deactivated resource
// committed between the check's read and the TO's snapshot, so the
// alternative the date rests on is not among the operation's resources.
// planNewOrderInTx throws it (refuseMismatch) and applyDeliveryTime turns it
// into DeliveryTimeChangedError with a fresh check, after the rollback.
export class ReservedPlanMismatchError extends Error {
  constructor() {
    super("The TO's operations no longer match the reservation's plan");
    this.name = "ReservedPlanMismatchError";
  }
}

// An operation the reservation put on an alternative (read back from the
// TO: Vald för hand on another resource than rank 0).
export interface ReservedResourceSwitch {
  sequenceNo: number;
  fromWorkCenterId: string;
  fromCode: string;
  toWorkCenterId: string;
  toCode: string;
}

// What POST /delivery-time-check/apply answers with.
export interface ApplyDeliveryTimeResult {
  // The check's delivery date the client was shown (the guard).
  deliveryDate: string;
  shipDate: string;
  // The order's Förväntat leveransdatum was set to deliveryDate (false =
  // kept; the TOs are dated against the rows' dates — etapp 2).
  deliveryDateSet: boolean;
  // The TOs were made on the date with alternatives (the check's
  // usesAlternatives in the mode the client chose).
  usesAlternatives: boolean;
  // In creation order: children before their parents; level 1 = the KO
  // row's own article (linked to the row), 2+ = semi-finished parts.
  manufacturingOrders: {
    id: string;
    orderNumber: string;
    articleNumber: string;
    quantity: number;
    level: number;
    salesOrderRowId: string | null;
    // The operations put on an alternative, Vald för hand ([] = none).
    resourceSwitches: ReservedResourceSwitch[];
  }[];
  // The TOs' releaseWarnings (material shortage, a plan the engine had to
  // make), prefixed with the TO number. Never a refusal.
  warnings: string[];
}

// POST /sales-orders/:id/supply — what was made and bought in the ONE
// transaction, plus the refills Skapa ordrar made afterwards (its own
// partial-success result; null = none asked for).
export interface CreateSupplyResult {
  salesOrderId: string;
  orderNumber: string;
  deliveryDate: string | null; // set on the order (null = left as it was)
  manufacturingOrders: ApplyDeliveryTimeResult["manufacturingOrders"];
  purchaseOrders: {
    id: string;
    orderNumber: string;
    supplierId: string;
    supplierName: string;
    kind: "purchase" | "subcontract";
    created: boolean; // false = the rows went on an existing draft
    rowCount: number;
  }[];
  warnings: string[];
  refill: CreatedOrdersResult | null;
}

// POST /manufacturing-orders/:id/supply (etapp 2) — the same shape as the
// kundorder's, without a delivery date.
export interface CreateManufacturingSupplyResult {
  manufacturingOrderId: string;
  orderNumber: string;
  manufacturingOrders: CreateMissingComponentsResult["manufacturingOrders"];
  purchaseOrders: CreateSupplyResult["purchaseOrders"];
  warnings: string[];
  refill: CreatedOrdersResult | null;
}

export interface CreatedOrdersResult {
  // supplierId travels with the order so the caller can look the supplier's
  // email up — the behovsberäkning offers to mail the draft straight away.
  purchaseOrders: { id: string; orderNumber: string; supplierId: string; supplierName: string; rowCount: number }[];
  // releaseWarnings: the new TO is released at creation, and these are the
  // shortage warnings its release gave (as on Ny tillverkningsorder) — the
  // web shows them in the result and hands them to the TO card.
  manufacturingOrders: { id: string; orderNumber: string; articleNumber: string; releaseWarnings: string[] }[];
  errors: { articleId: string; articleNumber: string; message: string }[];
  // Fasta leveransdagar: an IO row whose earliest possible arrival (lead
  // time, the supplier's days, transit) comes after the demand — and, since
  // tidsfasade förslag (#13), a TO whose earliest possible finish (today plus
  // the lead time) comes after the working day before the need. Never stops
  // the order — always present, empty when nothing is late.
  warnings: { orderNumber: string; articleNumber: string; demandDate: string; deliveryDate: string; message: string }[];
}

// Tidsfasade förslag: the CSV export has one line per proposal — the article
// row repeated with each of its proposals (`proposal` null for a row without
// any, shown with showAll).
export type RequirementExportRow = RequirementRow & { proposal: RequirementProposal | null };

// The horizon filter's last day: the Sunday of the current week, of the next,
// or of the fourth week counted from the current one. "late" has no end —
// it is strictly before today.
function latestHorizonEnd(latest: NonNullable<ListRequirementsQuery["latest"]>, today: string): string | null {
  const thisMonday = mondayOf(today);
  switch (latest) {
    case "late":
      return null;
    case "this_week":
      return addDays(thisMonday, 6);
    case "next_week":
      return addDays(thisMonday, 13);
    case "four_weeks":
      return addDays(thisMonday, 27);
  }
}

// Skapa ordrar: a proposal the fresh recomputation no longer has.
export const STALE_PROPOSAL_MESSAGE = "Förslaget finns inte längre — uppdatera förslagen";

// Inköpsförslag / Tillverkningsförslag (2026-12-12): which routine a row of
// the one calculation belongs to. A proposal decides (lego and bought ⇒
// purchase, made and configured ⇒ manufacture); a row without one (Visa
// alla artiklar) goes by the article's type.
export function requirementArea(row: Pick<RequirementRow, "proposalKind" | "type">): "purchase" | "manufacture" {
  if (row.proposalKind === "purchase" || row.proposalKind === "subcontract") return "purchase";
  if (row.proposalKind === "manufacture" || row.proposalKind === "configured") return "manufacture";
  return row.type === "purchased" ? "purchase" : "manufacture";
}

// A lego operation's prices (mo_operations.unit_price / the one-off) are
// kronor. On an IO in another currency they are divided by the order's own
// rate (SEK per unit of the currency) and rounded to the IO column's scale
// (à-pris 4, ställpris 2 decimals); an order without a usable rate gets 0,
// like a catalog price in another currency. SEK or no currency (fixtures):
// unchanged.
export function legoPriceConverter(order: { currency?: string; exchangeRate?: string | number }) {
  const rate = Number(order.exchangeRate);
  return (sek: number, decimals: 2 | 4): number => {
    if (order.currency === undefined || order.currency === "SEK") return sek;
    if (!Number.isFinite(rate) || rate <= 0) return 0;
    return roundToDecimals(sek / rate, decimals);
  };
}

// The rows with only the proposals inside the horizon (a passed latest date
// is inside every horizon); a row left without proposals is dropped. The
// cached rows are never mutated — copies all the way.
function filterByLatest(rows: RequirementRow[], latest: NonNullable<ListRequirementsQuery["latest"]>, today: string): RequirementRow[] {
  const end = latestHorizonEnd(latest, today);
  // Passerat is part of every horizon — including a dated purchase with no
  // possible arrival at all (late, latestDate null).
  const inside = (p: RequirementProposal) => p.late || (end !== null && p.latestDate !== null && p.latestDate <= end);
  const out: RequirementRow[] = [];
  for (const row of rows) {
    const proposals = row.proposals.filter(inside);
    if (proposals.length === 0) continue;
    out.push({
      ...row,
      proposals,
      proposalQuantity: round4(proposals.reduce((sum, p) => sum + p.quantity, 0)),
      ...proposalSummary(proposals),
    });
  }
  return out;
}

// Domain errors carry user-readable messages and pass through; anything that
// smells like an internal error (Drizzle's "Failed query: <full SQL>", or
// oversized technical dumps) is replaced — SQL must never reach the client.
function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message && !err.message.includes("Failed query") && err.message.length <= 200) {
    return err.message;
  }
  return "Kunde inte skapa order";
}

// How long one behovsberäkning result is reused. The netting covers the
// whole dataset (the cascade needs every article) while the list pages,
// searches and filters the RESULT — so without the cache every page change
// re-ran everything. A minute of staleness is the accepted price; Uppdatera
// (refresh) and Skapa ordrar recompute at once.
export const REQUIREMENTS_CACHE_MS = 60_000;

// A lego IO row's dating: the Önskat leveransdatum, whether it comes after
// the operation's finish date, and that finish date (null = undated TO).
type LegoReturn = { date: string; late: boolean; finishDate: string | null };

export function createPlanningService(
  repo: PlanningRepository,
  deps: {
    purchase: PurchaseOrderCreator;
    manufacturing: ManufacturingOrderCreator;
    // Konfigurator 4c: derives a configured KO row's material for the
    // cascade (bound late in app.ts). Optional so the unit tests' fakes need
    // not wire it; a configured row without a reader gets an error row.
    configuredStructure?: ConfiguredStructureReader;
    // 0 = no caching (the integration tests change data between calls).
    requirementsCacheMs?: number;
    now?: () => number;
    // Today as a Stockholm day; the unit tests pin it.
    today?: () => string;
    // Produktionsplanering's händelselogg (Planera, Flytta, Lås upp) —
    // optional for the fixtures, app.ts passes the real one.
    audit?: AuditWriter;
    // Körplanens utskrift (app.ts passes the document PDF service).
    // Optional so the fixtures that never print need not wire it.
    runPlanPdf?: { renderRunPlan(input: RunPlanPdfInput): Promise<Buffer> };
    // Reservationen's KO date write (app.ts passes salesService). Optional
    // so the fixtures that never reserve need not wire it.
    salesOrderDates?: SalesOrderDateWriter;
    // Skapa det som saknas: the purchase module's parts of the transaction
    // (app.ts passes purchaseService). Optional like salesOrderDates.
    supplyPurchase?: SupplyPurchaseWriter;
    // Kundorderns ändringar följer med (etapp 5). Optional like the two
    // above — the fixtures that never remove a row need not wire it.
    followUp?: SalesFollowUpWriters;
  }
) {
  const cacheMs = deps.requirementsCacheMs ?? REQUIREMENTS_CACHE_MS;
  const audit: AuditWriter = deps.audit ?? { async log() {} };
  const now = deps.now ?? Date.now;
  const todayFn = deps.today ?? stockholmToday;
  // Shared by every user — the result doesn't depend on who asks. The
  // PROMISE is cached so concurrent requests share one computation; a failed
  // one is dropped so the next request retries.
  // `result` also carries where each derived demand came from (the
  // artikelöversikt's planned rows); `rows` is its rows, the readers' view.
  type CachedRequirements = { at: number; result: Promise<RequirementsResult>; rows: Promise<RequirementRow[]> };
  let cache: CachedRequirements | null = null;
  // Skapa ordrar runs one call at a time in this process (one API container):
  // a second call — another tab, a click repeated after a timeout — waits
  // for the first, so its fresh recomputation sees the orders the first one
  // made. Each order is still created in its own transaction.
  let orderCreationQueue: Promise<unknown> = Promise.resolve();
  function serializedOrderCreation<T>(run: () => Promise<T>): Promise<T> {
    const next = orderCreationQueue.then(run, run);
    orderCreationQueue = next.catch(() => undefined);
    return next;
  }

  // Fasta leveransdagar: a sales order's date is the day the customer gets
  // the goods; what we must have ready is the SHIP date (transit days and the
  // customer's dispatch days back). Every place that plans by a KO date goes
  // through here, so the pure builders keep reading expectedDeliveryDate.
  // A row without customer fields (test fakes) follows the system defaults.
  const NO_PARTNER_SETTINGS: PartnerDeliveryFields = { deliveryWeekdays: [], deliveryDayMode: null, transitDays: null };
  type DeliveryContext = { defaults: DeliveryDefaults; offDays: ReadonlySet<string> };
  function shiftToShipDates<T extends { expectedDeliveryDate: string | null; customerDelivery?: PartnerDeliveryFields }>(
    rows: T[],
    ctx: DeliveryContext
  ): T[] {
    return rows.map((r) =>
      r.expectedDeliveryDate
        ? {
            ...r,
            expectedDeliveryDate: shipDateFor(
              r.expectedDeliveryDate,
              effectiveDeliverySettings(r.customerDelivery ?? NO_PARTNER_SETTINGS, "customer", ctx.defaults),
              ctx.offDays
            ),
          }
        : r
    );
  }
  async function toShipDates<T extends { expectedDeliveryDate: string | null; customerDelivery?: PartnerDeliveryFields }>(
    rows: T[],
    dbc?: Tx
  ): Promise<T[]> {
    const dates = rows.flatMap((r) => (r.expectedDeliveryDate ? [r.expectedDeliveryDate] : []));
    if (dates.length === 0) return rows;
    // Transit days are at most 60 working days.
    return shiftToShipDates(rows, await repo.deliveryContext(deliveryHolidayWindow(dates, 60), dbc));
  }

  // The lead-time rules for a set of articles (field, routing, resources).
  // Optional on the repo for the unit tests' fakes ⇒ lead time 0 everywhere.
  async function leadTimeInputsFor(filter: { orderIds: string[]; articleIds: string[] }, dbc?: Tx) {
    const inputs = (await repo.loadMoDatingInputs?.(filter, dbc)) ?? {
      operations: [],
      routings: [],
      workCenters: [],
      articleLeadTimes: new Map<string, number | null>(),
      orderQuantities: new Map<string, number>(),
      defaults: NO_LEAD_TIME_DEFAULTS,
    };
    return { ...inputs, context: buildLeadTimeContext(inputs) };
  }

  // The holiday window the dating needs: the dates themselves, the transit
  // search (60 working days) and the longest Ledtid (dagar) field — a
  // routing-derived lead time beyond 60 working days is not realistic, and
  // beyond the window the holidays simply are not subtracted.
  function datingWindow(dates: string[], articleLeadTimes: ReadonlyMap<string, number | null>) {
    const maxField = Math.max(0, ...[...articleLeadTimes.values()].map((d) => d ?? 0));
    return deliveryHolidayWindow(dates, 60 + maxField);
  }

  // Prognos (#10): the forecast inputs for a set of prognosstyrd articles in
  // ONE batch — the settings first (they decide the window), then the
  // consumption over the window plus the current month to today, the first
  // stock movements and the own quantities in parallel. forecast.ts turns
  // them into each article's average/own/consumed-so-far.
  type ForecastLoad = {
    settings: ForecastSettings;
    history: ForecastMonth[];
    horizon: ForecastMonth[];
    horizonEnd: string;
    articles: Map<string, ArticleForecastInput>;
    consumption: Map<string, Map<ForecastMonth, number>>;
  };
  async function loadForecastInputs(articleIds: string[], today: string, dbc?: Tx): Promise<ForecastLoad> {
    const settings = await repo.forecastSettings(dbc);
    const history = historyMonths(today, settings.historyMonths);
    const horizon = horizonMonths(today, settings.horizonMonths);
    const horizonEnd = lastDayOf(horizon[horizon.length - 1]!);
    const consumption = new Map<string, Map<ForecastMonth, number>>();
    const articles = new Map<string, ArticleForecastInput>();
    if (articleIds.length === 0) return { settings, history, horizon, horizonEnd, articles, consumption };
    const ids = [...new Set(articleIds)];
    const [rows, firstMovement, own] = await Promise.all([
      repo.consumptionByMonth(ids, firstDayOf(history[0]!), today, dbc),
      repo.firstMovementByArticle(ids, dbc),
      repo.ownForecastQuantities(ids, dbc),
    ]);
    for (const r of rows) {
      const months = consumption.get(r.articleId) ?? new Map<ForecastMonth, number>();
      months.set(r.month, r.consumed);
      consumption.set(r.articleId, months);
    }
    for (const articleId of ids) {
      articles.set(
        articleId,
        articleForecastInput({
          articleId,
          consumption: consumption.get(articleId) ?? new Map(),
          own: own.get(articleId) ?? new Map(),
          firstMovementDate: firstMovement.get(articleId) ?? null,
          history,
          today,
        })
      );
    }
    return { settings, history, horizon, horizonEnd, articles, consumption };
  }

  // Tidsfasade förslag (#13): the artikelöversikt's material rows and planned
  // TOs are dated with the TO's START (moStartDate), not its due date — the
  // material must be there when the work begins. One dating load and ONE
  // delivery context for the whole set (KO ship dates and TO starts share
  // the holiday register); nothing is loaded for a set without dates or TOs.
  async function dateOverviewLoads(
    loads: ArticleOverviewLoad[],
    dbc?: Tx,
    // A forecast load the caller already has for these articles
    // (getArticleForecast needs it for every article, flagged or not).
    preloaded?: ForecastLoad
  ): Promise<ArticleOverviewInput[]> {
    const dates: string[] = [];
    const moIds = new Set<string>();
    const parentIds = new Set<string>();
    for (const l of loads) {
      for (const r of l.salesRows) if (r.expectedDeliveryDate) dates.push(r.expectedDeliveryDate);
      for (const m of [...l.materialRows, ...l.plannedMos]) {
        moIds.add(m.moId);
        parentIds.add(m.parentArticleId);
        if (m.dueDate) dates.push(m.dueDate);
      }
    }
    // Prognos (#10): the prognosstyrda articles' forecast inputs in one
    // batch; the holiday window must then reach the horizon's end.
    const today = todayFn();
    const forecastIds = loads.filter((l) => isForecastArticle(l.article)).map((l) => l.article.articleId);
    const forecast = forecastIds.length > 0 ? (preloaded ?? (await loadForecastInputs(forecastIds, today, dbc))) : null;
    if (forecast) dates.push(today, forecast.horizonEnd);
    const dating = moIds.size > 0 ? await leadTimeInputsFor({ orderIds: [...moIds], articleIds: [...parentIds] }, dbc) : null;
    const ctx: DeliveryContext | null =
      dates.length > 0 ? await repo.deliveryContext(datingWindow(dates, dating?.articleLeadTimes ?? new Map()), dbc) : null;
    const starts = dating
      ? computeMoStartDates({
          orders: [
            ...new Map(
              loads
                .flatMap((l) => [
                  // The TO's remaining quantity, as the behovsberäkning dates
                  // it — matters only for a TO without operations (timed on
                  // the article's routing for that quantity).
                  ...l.materialRows.map((m) => ({
                    manufacturingOrderId: m.moId,
                    articleId: m.parentArticleId,
                    quantity: dating.orderQuantities.get(m.moId) ?? 0,
                    dueDate: m.dueDate,
                  })),
                  ...l.plannedMos.map((m) => ({ manufacturingOrderId: m.moId, articleId: m.parentArticleId, quantity: m.quantity, dueDate: m.dueDate })),
                ])
                .map((o) => [o.manufacturingOrderId, o] as const)
            ).values(),
          ],
          operations: dating.operations,
          articleLeadTimes: dating.articleLeadTimes,
          context: dating.context,
          offDays: ctx?.offDays ?? new Set<string>(),
        })
      : new Map<string, string | null>();
    return loads.map((l) => {
      const forecastInput = forecast?.articles.get(l.article.articleId);
      return {
        ...l,
        salesRows: ctx ? shiftToShipDates(l.salesRows, ctx) : l.salesRows,
        materialRows: l.materialRows.map((m) => ({ ...m, needDate: starts.get(m.moId) ?? null })),
        plannedMos: l.plannedMos.map((m) => ({ ...m, needDate: starts.get(m.moId) ?? null })),
        ...(forecast && forecastInput
          ? { forecast: { input: forecastInput, calendar: { today, offDays: ctx?.offDays ?? new Set<string>(), horizon: forecast.horizon } } }
          : {}),
      };
    });
  }

  async function loadOverviewInput(articleId: string): Promise<ArticleOverviewInput> {
    const input = await repo.loadArticleOverviewInput(articleId);
    if (!input) throw new ArticleNotFoundError(articleId);
    return (await dateOverviewLoads([input]))[0]!;
  }

  // The same for a set of articles (Leveranstidskontroll's whole tree): one
  // batch load and ONE delivery context for every KO row and TO across the
  // set. Unknown ids are absent, never an error. `dbc`: the reservation
  // reads inside its own transaction (undefined = the plain db, as every
  // other read).
  async function loadOverviewInputs(articleIds: string[], dbc?: Tx) {
    const inputs = await repo.loadArticleOverviewInputs(articleIds, dbc);
    const dated = await dateOverviewLoads([...inputs.values()], dbc);
    return new Map<string, ArticleOverviewInput>(dated.map((input) => [input.article.articleId, input]));
  }

  // The lego IO rows' Önskat leveransdatum for Skapa ordrar: each
  // operation's finish date (computeLegoOperationDates — the same backward
  // dating as the behovsberäkning's lego rows) floored at the earliest
  // return when ordered today (legoReturnDate). One dating load and one
  // delivery context for the whole batch. `dbc`: Skapa det som saknas reads
  // them in its transaction (the TO card's own lego operations).
  async function legoReturnDates(
    ops: (Pick<LegoOperationRow, "moOperationId" | "manufacturingOrderId" | "articleId" | "orderQuantity"> & {
      workCenterId: string;
      dueDate: string | null;
    })[],
    dbc?: Tx
  ): Promise<Map<string, LegoReturn>> {
    if (ops.length === 0) return new Map();
    const today = todayFn();
    const inputs = await leadTimeInputsFor(
      {
        orderIds: [...new Set(ops.map((o) => o.manufacturingOrderId))],
        articleIds: [...new Set(ops.map((o) => o.articleId))],
      },
      dbc
    );
    const dueDates = ops.flatMap((o) => (o.dueDate ? [o.dueDate] : []));
    const { offDays } = await repo.deliveryContext(datingWindow([today, ...dueDates], inputs.articleLeadTimes), dbc);
    const orders = [
      ...new Map(
        ops.map((o) => [
          o.manufacturingOrderId,
          {
            manufacturingOrderId: o.manufacturingOrderId,
            articleId: o.articleId,
            quantity: inputs.orderQuantities.get(o.manufacturingOrderId) ?? o.orderQuantity,
            dueDate: o.dueDate,
          },
        ])
      ).values(),
    ];
    const starts = computeMoStartDates({
      orders,
      operations: inputs.operations,
      articleLeadTimes: inputs.articleLeadTimes,
      context: inputs.context,
      offDays,
    });
    const dates = computeLegoOperationDates({
      legoOperationIds: ops.map((o) => o.moOperationId),
      orders,
      operations: inputs.operations,
      starts,
      context: inputs.context,
      offDays,
    });
    return new Map(
      ops.map((o) => {
        const finishDate = dates.get(o.moOperationId)?.finishDate ?? null;
        const r = legoReturnDate({
          finishDate,
          today,
          lego: inputs.context.resourceOf(o.workCenterId),
          orderLeadTimeDays: inputs.context.orderLeadTimeDaysOf(o.workCenterId),
          offDays,
        });
        return [o.moOperationId, { ...r, finishDate }];
      })
    );
  }

  // The behovsberäkning's input, dated (tidsfasade förslag #13): the KO rows
  // on their ship dates, every open TO's start date (its material's need
  // date), the lego operations' dates and the lead-time rules — ONE
  // delivery context and ONE dating load for the whole run, never per
  // article. Konfigurator 4c: the configured rows and their cascade are
  // derived here too, once per distinct (template, configuration) per run,
  // so the pure calc never calls the configurator. An invalid configuration
  // keeps its row (with the engine's message) but cascades nothing.
  async function loadDatedInput(): Promise<RequirementsInput> {
    const [load, loadedConfigured] = await Promise.all([repo.loadRequirementsInput(), repo.loadConfiguredSalesRows()]);
    const today = todayFn();
    const dating = load.dating;
    const leadTime = buildLeadTimeContext(dating);
    // Prognos (#10): one batch for every prognosstyrd article; the holiday
    // window then reaches the horizon's end.
    const forecastIds = load.articles.filter(isForecastArticle).map((a) => a.articleId);
    const forecast = forecastIds.length > 0 ? await loadForecastInputs(forecastIds, today) : null;
    const dates = [
      today,
      ...(forecast ? [forecast.horizonEnd] : []),
      ...load.salesRows.flatMap((r) => (r.expectedDeliveryDate ? [r.expectedDeliveryDate] : [])),
      ...loadedConfigured.flatMap((r) => (r.expectedDeliveryDate ? [r.expectedDeliveryDate] : [])),
      ...load.manufacturingOrders.flatMap((o) => (o.dueDate ? [o.dueDate] : [])),
    ];
    const delivery = await repo.deliveryContext(datingWindow(dates, dating.articleLeadTimes));
    const offDays: ReadonlySet<string> = delivery.offDays;

    const starts = computeMoStartDates({
      orders: load.manufacturingOrders,
      operations: dating.operations,
      articleLeadTimes: dating.articleLeadTimes,
      context: leadTime,
      offDays,
    });
    const salesRows = shiftToShipDates(load.salesRows, delivery);
    const manufacturingOrders = load.manufacturingOrders.map((o) => ({ ...o, startDate: starts.get(o.manufacturingOrderId) ?? null }));
    const moMaterialRows = load.moMaterialRows.map((r) => ({ ...r, needDate: starts.get(r.manufacturingOrderId) ?? null }));
    // A lego operation is needed at the supplier on its start date —
    // backward from the TO's färdigdatum through the operations after it
    // (computeLegoOperationDates; Planera never plans a lego operation, so
    // there is no planned week to read). Ledtid beställning is the resource's.
    const legoDates = computeLegoOperationDates({
      legoOperationIds: load.legoOperationRows.map((op) => op.moOperationId),
      orders: load.manufacturingOrders,
      operations: dating.operations,
      starts,
      context: leadTime,
      offDays,
    });
    const legoOperationRows = load.legoOperationRows.map((op) => ({
      ...op,
      needDate: legoDates.get(op.moOperationId)?.startDate ?? null,
      orderLeadTimeDays: leadTime.orderLeadTimeDaysOf(op.workCenterId),
    }));

    // The proposal row shows the date its TO is planned by (the ship date).
    const configured = shiftToShipDates(loadedConfigured, delivery);
    const roundingOf = new Map(load.articles.map((a) => [a.articleId, a.rounding]));
    // An inactive template is treated as an inactive ordinary article: its
    // rows are shown (Inaktiv) but get no proposal (the calc) and cascade no
    // material (here) — the TO cannot be made before the template is active.
    const inactiveTemplates = new Set(load.articles.filter((a) => !a.active).map((a) => a.articleId));
    const needs: ConfiguredRowNeed[] = configured.map((r) => ({
      salesOrderRowId: r.rowId,
      salesOrderId: r.salesOrderId,
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      templateArticleId: r.articleId,
      templateActive: !inactiveTemplates.has(r.articleId),
      expectedDeliveryDate: r.expectedDeliveryDate,
      summary: configurationLines(r.configuration.selection).join(" · "),
      // Avrundning: the TO Skapa ordrar makes is rounded up to the template's
      // step (createManufacturingOrder) — the proposal, and so the summed
      // derivation the cascade is built from, use the same rounded quantity.
      uncoveredQuantity: roundUpToMultiple(
        uncoveredConfiguredQuantity({
          quantityOrdered: r.quantityOrdered,
          quantityDelivered: r.quantityDelivered,
          linkedOrders: r.linkedOrders,
        }),
        roundingOf.get(r.articleId) ?? null
      ),
      error: null,
      // Set below once the structure is derived: the template's field, else
      // the derived operations for the row's quantity.
      leadDays: dating.articleLeadTimes.get(r.articleId) ?? 0,
    }));
    // Group the uncovered rows per (template, key): the derivation is linear
    // in quantity, so one call at the summed quantity equals the sum of the
    // per-row calls — each row then gets its share, dated with its own TO's
    // latest start (the component must be there when that TO begins).
    const groups = new Map<
      string,
      { templateId: string; configKey: string; selection: ConfiguratorSelection; quantity: number; needs: ConfiguredRowNeed[] }
    >();
    configured.forEach((r, i) => {
      const need = needs[i]!;
      if (need.uncoveredQuantity <= 0 || !need.templateActive) return;
      const key = `${r.articleId}:${r.configuration.key}`;
      const g = groups.get(key) ?? {
        templateId: r.articleId,
        configKey: r.configuration.key,
        selection: selectionFromEntries(r.configuration.selection),
        quantity: 0,
        needs: [],
      };
      g.quantity += need.uncoveredQuantity;
      g.needs.push(need);
      groups.set(key, g);
    });
    const derivedDemands: DerivedDemand[] = [];
    for (const g of groups.values()) {
      try {
        // A wiring fault (no reader) lands on the row as text — in Swedish.
        if (!deps.configuredStructure) throw new Error("Konfiguratorn är inte kopplad till behovsberäkningen");
        // Avvikelse 5: material only — the förkalkyl is not needed here.
        const s = await deps.configuredStructure(g.templateId, g.selection, g.quantity, { withCost: false });
        if (!s.valid) {
          for (const n of g.needs) n.error = s.errors[0] ?? "Konfigurationen är inte giltig";
          continue;
        }
        // The stored choices now resolve to another configuration (a group
        // added to the template later with a förval): no material for
        // choices the row does not show — the TO is refused the same way
        // (prepareCreate's key check) until Ändra konfiguration.
        if (s.key !== g.configKey) {
          for (const n of g.needs) n.error = TEMPLATE_CHANGED_MESSAGE;
          continue;
        }
        const operations = s.operations.map((o) => ({
          workCenterId: o.workCenterId,
          setupTime: Number(o.setupTime),
          runTimePerUnit: Number(o.runTimePerUnit),
        }));
        for (const n of g.needs) {
          n.leadDays = configuredLeadDays(dating.articleLeadTimes.get(g.templateId), operations, n.uncoveredQuantity, leadTime);
          const needDate = n.expectedDeliveryDate === null ? null : latestStartFor(n.expectedDeliveryDate, n.leadDays, offDays);
          const share = n.uncoveredQuantity / g.quantity;
          for (const m of s.materials) {
            derivedDemands.push({
              articleId: m.componentArticleId,
              quantity: m.totalQuantity * share,
              needDate,
              salesOrderRowId: n.salesOrderRowId,
            });
          }
        }
      } catch (err) {
        for (const n of g.needs) n.error = errorMessage(err);
      }
    }
    return {
      ...load,
      salesRows,
      manufacturingOrders,
      moMaterialRows,
      legoOperationRows,
      configuredRows: needs,
      configuredCascade: new Map(),
      derivedDemands,
      ...(forecast ? { forecast: { calendar: { today, offDays, horizon: forecast.horizon }, articles: [...forecast.articles.values()] } } : {}),
      today,
      offDays,
      deliveryDefaults: delivery.defaults,
      leadDaysFor: leadTime.leadDaysFor,
    };
  }

  // The firm demand a new TO is dated from. Konfigurator 4c: a CONFIGURED
  // (beställningsvara) KO row is its own firm demand — the template's stock
  // and other rows' TOs are other configurations' units, so the pooled
  // coverage in findFirmDemand must not cover it (row B would otherwise be
  // dated from row A's TO, or left undated by a free unit in stock). No date
  // on the row, or nothing left to deliver on it (ordered − delivered ≤ 0,
  // the same delivered clamp as uncoveredConfiguredQuantity — the row's own
  // TOs are deliberately NOT netted: an extra TO is the operator's decision)
  // ⇒ nothing to plan by. Ordinary rows and calls without a row keep the
  // pooled rule, whose overview demand is the remaining quantity already.
  type ConfiguredRowRef = { configuration: ConfiguratorSelection; key: string };
  async function firmDemandFor(
    articleId: string,
    today: string,
    salesOrderRowId: string | undefined
  ): Promise<{ demand: FirmDemand | null; configuredRow: ConfiguredRowRef | null }> {
    if (salesOrderRowId) {
      const loaded = await repo.salesOrderRowForDueDate(salesOrderRowId);
      if (loaded?.configured && loaded.articleId === articleId) {
        const configuredRow: ConfiguredRowRef | null = loaded.configuration
          ? { configuration: selectionFromEntries(loaded.configuration.selection), key: loaded.configuration.key }
          : null;
        if (loaded.quantityOrdered - loaded.quantityDelivered <= 0) return { demand: null, configuredRow };
        const [row] = await toShipDates([loaded]);
        if (!DEMAND_SALES_STATUSES.has(row!.orderStatus) || !row!.expectedDeliveryDate) return { demand: null, configuredRow };
        const demand: FirmDemand = {
          date: row!.expectedDeliveryDate,
          source: "sales_order_row",
          documentType: "sales_order",
          documentId: row!.salesOrderId,
          documentNumber: row!.orderNumber,
        };
        return { demand, configuredRow };
      }
    }
    const demand = findFirmDemand(buildArticleOverview(await loadOverviewInput(articleId)), { today, salesOrderRowId });
    return { demand, configuredRow: null };
  }

  // The lead time a new TO is dated with: the article's field, else its
  // routing for the quantity — or, for a configured (beställningsvara) row,
  // the template's field, else the derived structure's operations. A failed
  // derivation falls back to the template's routing: the date is a
  // suggestion, the create itself refuses an invalid configuration.
  async function leadDaysForNewOrder(articleId: string, quantity: number, configuredRow: ConfiguredRowRef | null): Promise<number> {
    const { context, articleLeadTimes } = await leadTimeInputsFor({ orderIds: [], articleIds: [articleId] });
    if (configuredRow && deps.configuredStructure) {
      try {
        const s = await deps.configuredStructure(articleId, configuredRow.configuration, quantity, { withCost: false });
        // A template changed since the row was configured falls back like
        // an invalid one — the create refuses it until Ändra konfiguration.
        if (s.valid && s.key === configuredRow.key) {
          return configuredLeadDays(
            articleLeadTimes.get(articleId),
            s.operations.map((o) => ({ workCenterId: o.workCenterId, setupTime: Number(o.setupTime), runTimePerUnit: Number(o.runTimePerUnit) })),
            quantity,
            context
          );
        }
      } catch {
        // Fall through to the template's own routing.
      }
    }
    return context.leadDaysFor(articleId, quantity);
  }

  // The holidays suggestDueDate can reach: back from the demand (the working
  // day before) and forward from today over the lead time (the floor).
  async function dueDateOffDays(demandDate: string, today: string, leadDays: number): Promise<Set<string>> {
    const from = holidayLookbackStart(demandDate) < today ? holidayLookbackStart(demandDate) : today;
    const floorEnd = addDays(today, 2 * leadDays + 14);
    const to = demandDate > floorEnd ? demandDate : floorEnd;
    return new Set(await repo.fullDayHolidaysBetween(from, to));
  }

  // The färdigdatum for a TO of `quantity` dated from a KNOWN need (a
  // proposal's needDate): the working day before it, floored at today plus
  // the lead time (late ⇒ the floor). The source is "shortage" — Skapa
  // ordrar reads only dueDate/demandDate/late from it.
  async function dueDateForNeed(
    articleId: string,
    needDate: string,
    quantity: number,
    configuredRow: ConfiguredRowRef | null
  ): Promise<DueDateSuggestion> {
    const today = todayFn();
    const leadDays = await leadDaysForNewOrder(articleId, quantity, configuredRow);
    const demand: FirmDemand = { date: needDate, source: "shortage", documentType: null, documentId: null, documentNumber: null };
    return suggestDueDate(demand, { today, offDays: await dueDateOffDays(needDate, today, leadDays), leadDays });
  }

  function computedRequirements(refresh: boolean): CachedRequirements {
    const t = now();
    if (refresh || !cache || t - cache.at >= cacheMs) {
      const result = loadDatedInput().then(computeRequirementsDetailed);
      // The catch below handles a failure through `rows` (derived from
      // `result`), so a failed run is never an unhandled rejection.
      const rows = result.then((r) => r.rows);
      const entry = { at: t, result, rows };
      cache = entry;
      rows.catch(() => {
        if (cache === entry) cache = null;
      });
    }
    return cache!;
  }

  // --- Produktionsplanering ----------------------------------------------
  // The plan's world: every open operation with its allocation, the
  // resources as the book sees them (lead time included), the calendars and
  // the full-day holidays out to the horizon. Read through `dbc` so a run
  // reads AFTER the production_plan lock in its own transaction.
  // `resources` loads the operations' possible resources and rörd (#15) —
  // only the readers that suggest ask for it.
  async function loadPlanWorld(dbc?: Tx, opts: { resources?: boolean } = {}) {
    const today = todayFn();
    const horizonTo = addDays(today, PLAN_HORIZON_WEEKS * 7 + 14);
    const capacity = await repo.loadCapacityInput(addDays(today, -7), horizonTo, dbc, { resources: opts.resources });
    // Optional on the repo for the unit tests' fakes ⇒ the default limit.
    const longOperationWeeks = await repo.longOperationWeeks?.(dbc);
    // `capacity` = the raw load, for the readers of the same world that are
    // not the book (resourceDayLoads in Samkör's answer).
    return { ...planWorldOf(capacity, today), longOperationWeeks, capacity };
  }
  // queueDays = Standardkötid as the load read it (this run's own value,
  // never a process constant); the resources carry their own Kötid for lego.
  function planWorldOf(capacity: CapacityInput & { queueDays?: number }, today: string) {
    const workCenters = new Map<string, PlanWorkCenter>(
      capacity.workCenters.map((w) => [
        w.workCenterId,
        {
          workCenterId: w.workCenterId,
          code: w.code,
          name: w.name,
          type: w.type,
          weekScheduleId: w.weekScheduleId,
          hoursPerDay: w.hoursPerDay,
          capacityFactor: w.capacityFactor,
          leadTimeDays: w.leadTimeDays ?? null,
          queueTimeDays: w.queueTimeDays ?? null,
          active: w.active,
        },
      ])
    );
    return {
      today,
      queueDays: capacity.queueDays ?? 0,
      offDays: new Set(capacity.holidays.filter((h) => h.dayScheduleId === null).map((h) => h.date)) as ReadonlySet<string>,
      workCenters,
      schedule: { weekScheduleDays: capacity.weekScheduleDays, daySchedules: capacity.daySchedules, holidays: capacity.holidays },
      operations: capacity.operations,
    };
  }
  // Påbörjad: something reported, or an open/paused stamp session.
  const startedOf = (op: CapacityOperationRow, stamped: ReadonlySet<string>) =>
    operationStarted(op, stamped.has(op.moOperationId));
  function groupOrders(operations: CapacityOperationRow[], stamped: ReadonlySet<string>): PlanOrder[] {
    const byOrder = new Map<string, PlanOrder>();
    for (const op of operations) {
      const order = byOrder.get(op.manufacturingOrderId) ?? {
        id: op.manufacturingOrderId,
        orderNumber: op.orderNumber,
        dueDate: op.dueDate,
        operations: [],
      };
      order.operations.push({ ...op, started: startedOf(op, stamped) });
      byOrder.set(op.manufacturingOrderId, order);
    }
    return [...byOrder.values()];
  }

  // A new TO's operations planned in its own create transaction (the caller
  // — createManufacturingOrderInTx — already holds the production_plan
  // lock; the advisory lock is reentrant, so taking it again is harmless and
  // keeps this safe to call on its own). Every other open operation is
  // existing load. With `given` (the reservation) the allocations are
  // written as they are, keyed by (sequence number, resource) — no engine
  // run. Returns the warnings as texts for releaseWarnings: the horizon
  // ("not planned") and Sen, never a refusal — except ReservedPlanMismatchError
  // with `refuseMismatch`.
  async function planNewOrderInTx(
    tx: Tx,
    manufacturingOrderId: string,
    given?: GivenOperationPlan[],
    opts: GivenPlanOptions = {}
  ): Promise<string[]> {
    await lockProductionPlan(tx);
    const world = await loadPlanWorld(tx);
    let own = world.operations.filter((o) => o.manufacturingOrderId === manufacturingOrderId);
    if (own.length === 0) return [];
    const plannedAt = new Date();
    // The reservation's days are keyed by (sequence number, resource): when
    // the TO's operations are not the ones the check planned (a configured
    // row whose template changed in between, an alternative that is not
    // among the operation's possible resources) the engine plans it on the
    // ordinarie instead and says so — or, with refuseMismatch (the
    // reservation on the date with alternatives), refuses.
    const bySeq = new Map(own.map((o) => [o.sequenceNo, o]));
    const resources = new Map<string, { workCenterId: string; setupTime: number; runTimePerUnit: number }[]>();
    if (given?.some((g) => g.workCenterId !== undefined && g.workCenterId !== bySeq.get(g.sequenceNo)?.workCenterId)) {
      for (const r of await repo.orderOperationResources(tx, manufacturingOrderId)) {
        resources.set(r.moOperationId, [
          ...(resources.get(r.moOperationId) ?? []),
          { workCenterId: r.workCenterId, setupTime: Number(r.setupTime), runTimePerUnit: Number(r.runTimePerUnit) },
        ]);
      }
    }
    // The target row of a given plan: null = on the operation's own
    // resource, undefined = no match.
    const targetOf = (g: GivenOperationPlan) => {
      const op = bySeq.get(g.sequenceNo);
      if (!op) return undefined;
      if (g.workCenterId === undefined || g.workCenterId === op.workCenterId) return null;
      return resources.get(op.moOperationId)?.find((r) => r.workCenterId === g.workCenterId);
    };
    const givenMatches = given !== undefined && given.length === own.length && given.every((g) => targetOf(g) !== undefined);
    const warnings: string[] = [];
    if (given && !givenMatches) {
      // The reservation on the date with alternatives: the date rests on the
      // given plan, never on the engine's (409 delivery-time-changed).
      if (opts.refuseMismatch) throw new ReservedPlanMismatchError();
      warnings.push("Operationerna stämmer inte med leveranstidskontrollens — ordern planerades på ledig kapacitet i stället");
      given = undefined;
    }
    if (given) {
      // The alternatives the check chose: switched through the one switch
      // writer (the row's times, Vald för hand) BEFORE the days are
      // written — the days were booked on the alternative. The TO is this
      // transaction's own, so no one else can have moved it.
      const switches = given.flatMap((g) => {
        const target = targetOf(g);
        const op = bySeq.get(g.sequenceNo)!;
        return target ? [{ op, target }] : [];
      });
      if (switches.length > 0) {
        const switched = await repo.switchOperationResources(
          tx,
          switches.map(({ op, target }) => ({
            moOperationId: op.moOperationId,
            fromWorkCenterId: op.workCenterId,
            toWorkCenterId: target.workCenterId,
            resourceLocked: true,
          }))
        );
        if (switched.length !== switches.length) throw new Error("The reservation's resource switch did not apply to its own TO");
        const moved = new Map(switches.map(({ op, target }) => [op.moOperationId, target]));
        own = own.map((o) => {
          const target = moved.get(o.moOperationId);
          return target ? { ...o, workCenterId: target.workCenterId, setupTime: target.setupTime, runTimePerUnit: target.runTimePerUnit, resourceLocked: true } : o;
        });
      }
      const plans: OperationPlan[] = [];
      const clear: string[] = [];
      for (const g of given) {
        const op = bySeq.get(g.sequenceNo);
        if (!op) continue;
        const days = [...g.days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
        if (days.length === 0) clear.push(op.moOperationId);
        else {
          plans.push({
            operationId: op.moOperationId,
            manufacturingOrderId,
            days,
            startDate: days[0]!.date,
            endDate: days[days.length - 1]!.date,
          });
        }
      }
      await repo.writeOperationPlans(tx, { plans, clear, plannedAt });
      return longOperationWarnings({
        today: world.today,
        offDays: world.offDays,
        workCenters: world.workCenters,
        schedule: world.schedule,
        orders: [{ id: manufacturingOrderId, orderNumber: own[0]!.orderNumber, dueDate: own[0]!.dueDate, operations: own.map((o) => ({ ...o, started: false })) }],
        longOperationWeeks: world.longOperationWeeks,
      }).map((w) => w.message);
    }
    const ownOrder: PlanOrder = {
      id: manufacturingOrderId,
      orderNumber: own[0]!.orderNumber,
      dueDate: own[0]!.dueDate,
      operations: own.map((o) => ({ ...o, started: false })),
    };
    const others = world.operations.filter((o) => o.manufacturingOrderId !== manufacturingOrderId);
    const result = planProduction({
      today: world.today,
      offDays: world.offDays,
      workCenters: world.workCenters,
      schedule: world.schedule,
      queueDays: world.queueDays,
      orders: [ownOrder],
      existingOperations: others,
      longOperationWeeks: world.longOperationWeeks,
    });
    await repo.writeOperationPlans(tx, { plans: result.plans, clear: result.clear, plannedAt });
    // Orimligt mycket tid is the one to catch here — the TO was just made
    // from the routing. A sequence break cannot happen on a fresh TO, and an
    // unscheduled resource is the matrix's business.
    const shown = new Set<PlanWarning["kind"]>(["long_operation", "horizon", "late"]);
    return [...warnings, ...result.warnings.filter((w) => shown.has(w.kind)).map((w) => w.message)];
  }

  // Ändra operationer: one order replanned with exactly Planera's rules —
  // påbörjad via reported quantities or an open stamp, locked operations
  // stay as fixed load, every other open operation is existing load — in
  // the edit's own transaction (the caller holds the production_plan lock;
  // the advisory lock is reentrant). Returns the warnings that concern the
  // edited order as texts: orimligt mycket tid, the horizon, Sen and a
  // sequence break.
  async function replanOrderInTx(tx: Tx, manufacturingOrderId: string): Promise<string[]> {
    await lockProductionPlan(tx);
    const [world, stamped] = [await loadPlanWorld(tx), await repo.stampedOperationIds(tx)];
    const own = world.operations.filter((o) => o.manufacturingOrderId === manufacturingOrderId);
    if (own.length === 0) return [];
    const others = world.operations.filter((o) => o.manufacturingOrderId !== manufacturingOrderId);
    const result = planProduction({
      today: world.today,
      offDays: world.offDays,
      workCenters: world.workCenters,
      schedule: world.schedule,
      queueDays: world.queueDays,
      orders: groupOrders(own, stamped),
      existingOperations: others,
      longOperationWeeks: world.longOperationWeeks,
    });
    await repo.writeOperationPlans(tx, { plans: result.plans, clear: result.clear, plannedAt: new Date() });
    const shown = new Set<PlanWarning["kind"]>(["long_operation", "horizon", "late", "sequence"]);
    return result.warnings.filter((w) => shown.has(w.kind)).map((w) => w.message);
  }

  // `dbc`: Skapa saknade halvfabrikat pegs under the plan lock in its own
  // transaction (undefined = the plain db, as every other read).
  async function orderPlanSummaries(orderIds: string[], dbc?: Tx): Promise<Map<string, OrderPlanSummary>> {
    return (await loadOrderPlans(orderIds, dbc)).summaries;
  }
  // The load behind the summaries, with what it read: the orders' operations
  // and the plan world (resources, full-day holidays out to `horizonTo`).
  // Strukturvyn draws its bars from the very operations Sen was decided on —
  // ONE loadCapacityInput for all of a tree's TOs. `world` is null when
  // there is nothing to load.
  async function loadOrderPlans(orderIds: string[], dbc?: Tx) {
    const summaries = new Map<string, OrderPlanSummary>();
    const today = todayFn();
    const horizonTo = addDays(today, PLAN_HORIZON_WEEKS * 7 + 14);
    if (orderIds.length === 0) return { summaries, operations: [] as CapacityOperationRow[], world: null, horizonTo };
    const capacity = await repo.loadCapacityInput(addDays(today, -7), horizonTo, dbc, { orderIds });
    const world = planWorldOf(capacity, today);
    const byOrder = new Map<string, CapacityOperationRow[]>();
    for (const op of capacity.operations) byOrder.set(op.manufacturingOrderId, [...(byOrder.get(op.manufacturingOrderId) ?? []), op]);
    for (const [orderId, ops] of byOrder) {
      const status = orderPlanStatus(ops, { today, offDays: world.offDays, workCenters: world.workCenters, queueDays: world.queueDays });
      const range = orderPlannedRange(ops);
      summaries.set(orderId, {
        plannedStartDate: range.start,
        plannedEndDate: range.end,
        late: status.late,
        plannedFinish: status.planned ? status.plannedFinish : null,
      });
    }
    return { summaries, operations: capacity.operations, world, horizonTo };
  }

  // --- Pegging (#9) ----------------------------------------------------
  // The coverage for a set of parent TOs in a fixed number of loads: the
  // parents' component articles (their material rows with rest) → their
  // artikelöversikter in ONE batch (one dating, one delivery context) → the
  // TO supplies' ready dates from ONE orderPlanSummaries call (plannedFinish
  // ?? dueDate — the rule that decides Sen) → pegOverview per article. Never
  // per order. A parent is a released/in-progress TO (OPEN_MO_STATUSES —
  // the set the list's component_late filter and Sen are built on): a
  // planned TO (legacy — every new TO is released in its create) has no
  // material table and behaves like a closed one here, although it stays a
  // supply and a move candidate as every planned TO does.
  // `withParentArticles`: the parents' own articles too (Går till). `dbc`:
  // every load bound to a transaction (Skapa saknade halvfabrikat under the
  // plan lock) — the loads already run one after the other.
  // pegArticles is the article half on its own (Leveransläget pegs the
  // kundorder rows' articles without any parent TO): a set of articles'
  // overviews, their peggings and what they were computed with.
  type PeggedArticles = {
    today: string;
    overviews: Map<string, ArticleOverview>;
    peggings: Map<string, Pegging>;
    // What the peggings were computed with — Flytta halvfabrikaten re-pegs a
    // re-dated overview with the same ready dates and holidays.
    readyDates: Map<string, string | null>;
    offDays: Set<string>;
    // The plan summaries of every TO supply — and of `extraOrderIds`, so a
    // caller with TOs of its own (Leveransläget's configured rows) shares
    // the ONE capacity load.
    summaries: Map<string, OrderPlanSummary>;
  };
  type PeggedParents = PeggedArticles & {
    parents: CoverageParentsLoad["orders"];
    // Every given TO that exists, whatever its status (`parents` are the
    // open ones) — Strukturvyn draws a planned or closed TO as a node.
    heads: CoverageParentsLoad["orders"];
    componentsOf: Map<string, string[]>;
  };
  async function pegParents(parentIds: string[], opts: { withParentArticles?: boolean } = {}, dbc?: Tx): Promise<PeggedParents> {
    const load = await repo.coverageParents(parentIds, dbc);
    const parents = load.orders.filter((o) => OPEN_MO_STATUSES.has(o.status));
    const componentsOf = new Map<string, string[]>();
    for (const o of parents) componentsOf.set(o.id, [...(load.materialComponents.get(o.id) ?? [])]);
    const articleIds = new Set<string>([...componentsOf.values()].flat());
    if (opts.withParentArticles) for (const o of parents) articleIds.add(o.articleId);
    return { ...(await pegArticles([...articleIds], dbc)), parents, heads: load.orders, componentsOf };
  }
  async function pegArticles(articleIds: string[], dbc?: Tx, extraOrderIds: string[] = []): Promise<PeggedArticles> {
    const today = todayFn();
    const overviews = articleIds.length > 0 ? await loadOverviewInputs(articleIds, dbc) : new Map<string, ArticleOverviewInput>();
    const built = new Map<string, ArticleOverview>([...overviews].map(([id, input]) => [id, buildArticleOverview(input)]));

    const moSupplyIds = new Set<string>(extraOrderIds);
    const dates: string[] = [today];
    for (const overview of built.values()) {
      for (const row of overview.rows) {
        if (row.kind === "manufacturing_order") moSupplyIds.add(row.documentId!);
        if (row.date) dates.push(row.date);
      }
    }
    const summaries = moSupplyIds.size > 0 ? await orderPlanSummaries([...moSupplyIds], dbc) : new Map<string, OrderPlanSummary>();
    const readyDates = new Map<string, string | null>();
    for (const overview of built.values()) {
      for (const row of overview.rows) {
        if (row.kind !== "manufacturing_order") continue;
        const ready = summaries.get(row.documentId!)?.plannedFinish ?? row.date;
        readyDates.set(row.id, ready);
        if (ready) dates.push(ready);
      }
    }
    // Full-day holidays over the span for daysLate; nothing to count without
    // a dated row.
    const offDays =
      dates.length > 1
        ? new Set(await repo.fullDayHolidaysBetween(dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b)), dbc))
        : new Set<string>();
    const peggings = new Map<string, Pegging>([...built].map(([id, overview]) => [id, pegOverview(overview, { today, readyDates, offDays })]));
    return { today, overviews: built, peggings, readyDates, offDays, summaries };
  }

  // --- Flytta halvfabrikaten (pegging #9, etapp 2) ------------------------
  // The move rows for one parent (component-moves.ts owns the rules), level
  // by level: the TO supplies covering the level's parents' needs → ONE
  // dating load for their lead times and ONE holiday load for the
  // suggestions → the suggested due dates → the moved TOs become the next
  // level's parents: their start dates are recomputed in memory with the
  // suggested due dates (computeMoStartDates, the overview's own rule), their
  // material rows in the next level's overviews (pegParents, one batch) are
  // re-dated and re-pegged, and their halvfabrikat get rows under them.
  // Never per order. A TO is listed once; an article already on the path
  // from the parent is not descended into (cycle guard); MOVE_MAX_DEPTH
  // bounds the chain.
  //
  // A TO shared between two levels (P needs H and S, H needs S, one TO-S
  // covers both): listed at level 1 from P's need, it reappears at level 2
  // from the moved H's need, which the re-dated pegging may put EARLIER than
  // anything known at level 1. Its suggestion must follow the earliest of
  // ALL its needs, so such a find is recorded as an override
  // (recordEarlierNeed) and the whole chain is recomputed with the overrides
  // applied (withEarliestNeed), until a pass finds none — a fixpoint, capped
  // at MOVE_MAX_PASSES (the last result stands). Without a shared TO the
  // first pass is final, so the common case costs exactly what it did.
  const MOVE_MAX_DEPTH = 10;
  const MOVE_MAX_PASSES = 5;
  type MoveLevelParent = { id: string; moveId: string | null; articlePath: string[] };
  const isDemandOf = (parentId: string) => (d: Pegging["demands"][number]) =>
    !!d.row && d.row.documentId === parentId && (d.row.kind === "mo_material" || d.row.kind === "mo_planned_material");

  async function componentMoves(world: PeggedParents, parent: CoverageParentsLoad["orders"][number]): Promise<CoverageMove[]> {
    const overrides = new Map<string, string>();
    for (let pass = 1; ; pass++) {
      const { moves, newOverrides } = await componentMovesPass(world, parent, overrides);
      if (!newOverrides || pass >= MOVE_MAX_PASSES) return moves;
    }
  }

  async function componentMovesPass(
    world: PeggedParents,
    parent: CoverageParentsLoad["orders"][number],
    overrides: Map<string, string>
  ): Promise<{ moves: CoverageMove[]; newOverrides: boolean }> {
    const today = world.today;
    const out: CoverageMove[] = [];
    let newOverrides = false;
    // The earliest need each listed TO was suggested from (after the
    // overrides) — a later, earlier find for the same TO is an override.
    const usedNeed = new Map<string, string | null>();
    // The starts of every moved TO so far — a TO deep in the chain can need
    // an article a TO higher up needs too.
    const movedStarts = new Map<string, string | null>();
    let parents: MoveLevelParent[] = [{ id: parent.id, moveId: null, articlePath: [parent.articleId] }];
    let levelWorld = world;
    for (let level = 1; parents.length > 0 && level <= MOVE_MAX_DEPTH; level++) {
      const candidates: { parent: MoveLevelParent; candidate: MoveCandidate }[] = [];
      for (const p of parents) {
        for (const articleId of levelWorld.componentsOf.get(p.id) ?? []) {
          if (p.articlePath.includes(articleId)) continue;
          const pegging = levelWorld.peggings.get(articleId);
          const overview = levelWorld.overviews.get(articleId);
          if (!pegging || !overview) continue;
          for (const found of moveCandidates(pegging, overview.article, isDemandOf(p.id))) {
            const id = found.manufacturingOrderId;
            if (id === parent.id) continue;
            if (usedNeed.has(id)) {
              if (recordEarlierNeed(overrides, id, usedNeed.get(id)!, found.earliestNeed)) newOverrides = true;
              continue;
            }
            const candidate = withEarliestNeed(found, overrides.get(id));
            usedNeed.set(id, candidate.earliestNeed);
            candidates.push({ parent: p, candidate });
          }
        }
      }
      if (candidates.length === 0) break;

      // The candidates' lead times — the same measure as their start dates
      // (moLeadDays: own operations, else the routing for the quantity).
      const dating = await leadTimeInputsFor({
        orderIds: candidates.map((c) => c.candidate.manufacturingOrderId),
        articleIds: [...new Set(candidates.map((c) => c.candidate.articleId))],
      });
      const opsOf = new Map<string, DatingMoOperation[]>();
      for (const op of dating.operations) opsOf.set(op.manufacturingOrderId, [...(opsOf.get(op.manufacturingOrderId) ?? []), op]);
      const orderOf = (c: MoveCandidate, dueDate: string | null) => ({
        manufacturingOrderId: c.manufacturingOrderId,
        articleId: c.articleId,
        quantity: dating.orderQuantities.get(c.manufacturingOrderId) ?? 0,
        dueDate,
      });
      const leadOf = new Map(
        candidates.map(({ candidate: c }) => [
          c.manufacturingOrderId,
          moLeadDays(orderOf(c, c.currentDueDate), opsOf.get(c.manufacturingOrderId), dating.articleLeadTimes, dating.context),
        ])
      );
      // The holidays the suggestions and the new starts can reach — the
      // window of dueDateOffDays over the level's needs and lead times. The
      // new starts share its bound (today + 2 × lead + 14 days): a very long
      // lead time can walk past it and then skips no holidays — the same
      // deliberate limit as the dating window's.
      const needs = candidates.flatMap((c) => (c.candidate.earliestNeed ? [c.candidate.earliestNeed] : []));
      let offDays = new Set<string>();
      if (needs.length > 0) {
        const minNeed = needs.reduce((a, b) => (a < b ? a : b));
        const maxNeed = needs.reduce((a, b) => (a > b ? a : b));
        const maxLead = Math.max(0, ...leadOf.values());
        const from = holidayLookbackStart(minNeed) < today ? holidayLookbackStart(minNeed) : today;
        const floorEnd = addDays(today, 2 * maxLead + 14);
        offDays = new Set(await repo.fullDayHolidaysBetween(from, maxNeed > floorEnd ? maxNeed : floorEnd));
      }

      const moves: { parent: MoveLevelParent; candidate: MoveCandidate; move: CoverageMove }[] = [];
      for (const { parent: p, candidate: c } of candidates) {
        const s = suggestMove(c, { today, offDays, leadDays: leadOf.get(c.manufacturingOrderId) ?? 0 });
        if (!s) continue;
        const move: CoverageMove = {
          id: `mv:${c.manufacturingOrderId}`,
          parentMoveId: p.moveId,
          manufacturingOrderId: c.manufacturingOrderId,
          orderNumber: c.orderNumber,
          articleId: c.articleId,
          articleNumber: c.articleNumber,
          level,
          currentDueDate: c.currentDueDate,
          suggestedDueDate: s.suggestedDueDate,
          late: s.late,
          exclusive: c.exclusive,
          preselected: c.exclusive,
          reason: s.reason,
        };
        moves.push({ parent: p, candidate: c, move });
        out.push(move);
      }
      if (moves.length === 0) break;

      // Next level: the moved TOs' own needs, dated by their new starts.
      const starts = computeMoStartDates({
        orders: moves.map((m) => orderOf(m.candidate, m.move.suggestedDueDate)),
        operations: dating.operations,
        articleLeadTimes: dating.articleLeadTimes,
        context: dating.context,
        offDays,
      });
      for (const [id, start] of starts) movedStarts.set(id, start);
      parents = moves.map((m) => ({ id: m.move.manufacturingOrderId, moveId: m.move.id, articlePath: [...m.parent.articlePath, m.move.articleId] }));
      levelWorld = await pegParents(parents.map((p) => p.id));
      for (const [articleId, overview] of levelWorld.overviews) {
        const redated = redateParentDemands(overview, movedStarts);
        if (redated === overview) continue;
        levelWorld.overviews.set(articleId, redated);
        levelWorld.peggings.set(articleId, pegOverview(redated, { today, readyDates: levelWorld.readyDates, offDays: levelWorld.offDays }));
      }
    }
    return { moves: flattenMoves(out), newOverrides };
  }

  // The parent's material needs in the component articles' peggings: the
  // demand rows whose document is the parent (mo_material / mo_planned_material).
  function parentDemands(world: PeggedParents, parentId: string) {
    const out: { articleId: string; pegging: Pegging; demand: Pegging["demands"][number] }[] = [];
    for (const articleId of world.componentsOf.get(parentId) ?? []) {
      const pegging = world.peggings.get(articleId);
      if (!pegging) continue;
      for (const demand of pegging.demands) {
        const row = demand.row;
        if (row && row.documentId === parentId && (row.kind === "mo_material" || row.kind === "mo_planned_material")) {
          out.push({ articleId, pegging, demand });
        }
      }
    }
    return out;
  }
  const supplyOf = (pegging: Pegging, allocation: PegAllocation) => pegging.supplies.find((s) => s.id === allocation.supplyId)!;
  // Går till: where a TO's own output goes — the demands its supply row
  // covers in its own article's pegging — and what is left for stock. The TO
  // card's coverage and Strukturvyn's root share it.
  function goesToOf(own: Pegging | undefined, manufacturingOrderId: string): { goesTo: CoverageGoesTo[]; surplus: number } {
    const supply = own?.supplies.find((s) => s.id === `mo:${manufacturingOrderId}`);
    const goesTo: CoverageGoesTo[] = (supply?.allocations ?? []).map((a) => {
      const demand = own!.demands.find((d) => d.id === a.demandId)!;
      return {
        kind: (demand.row?.kind as CoverageGoesTo["kind"] | undefined) ?? "stock",
        documentId: demand.row?.documentId ?? null,
        documentNumber: demand.row?.documentNumber ?? null,
        partner: demand.row?.partner ?? null,
        needDate: demand.date,
        quantity: a.quantity,
        late: a.late,
        daysLate: a.daysLate,
      };
    });
    return { goesTo, surplus: supply?.surplus ?? 0 };
  }

  // --- Till på inköpsordern (KO → TO → inköp, etapp 3) ------------------
  // What each open IO row covers (purchase-coverage.ts) in a fixed number of
  // loads: the purchase rows' articles in ONE pegArticles (the TO card's Täcks
  // av is the same pegging seen from the demand), the lego rows' need dates
  // from ONE legoReturnDates (pending operations on open TOs — Skapa ordrars
  // lego dating), the holidays over the lego dates for daysLate. Without the
  // walk up to the kundordrar: the IO list's filter needs only Late, the card
  // adds the walk (coverageEnds).
  type CoverageRowLoad = Awaited<ReturnType<PlanningRepository["purchaseCoverageRows"]>>[number];
  async function coverPurchaseRows(rows: CoverageRowLoad[], dbc?: Tx): Promise<Map<string, PurchaseCoverageRow>> {
    const today = todayFn();
    const purchase = rows.filter((r) => r.moOperationId === null);
    const lego = rows.filter((r) => r.moOperationId !== null && r.manufacturingOrderId !== null);
    const pegged = purchase.length > 0 ? await pegArticles([...new Set(purchase.map((r) => r.articleId))], dbc) : null;
    const pending = lego.filter(
      (r) => r.operationStatus === "pending" && r.moStatus !== null && OPEN_MO_STATUSES.has(r.moStatus) && r.workCenterId !== null
    );
    const returns =
      pending.length > 0
        ? await legoReturnDates(
            pending.map((r) => ({
              moOperationId: r.moOperationId!,
              manufacturingOrderId: r.manufacturingOrderId!,
              articleId: r.articleId,
              orderQuantity: r.moQuantity ?? 0,
              workCenterId: r.workCenterId!,
              dueDate: r.moDueDate,
            })),
            dbc
          )
        : new Map<string, LegoReturn>();
    const needOf = (r: CoverageRowLoad) => returns.get(r.moOperationId!)?.finishDate ?? null;
    const dates = lego.flatMap((r) => [r.arrivalDate, needOf(r)]).filter((d): d is string => d !== null);
    const offDays =
      dates.length > 0
        ? new Set(
            await repo.fullDayHolidaysBetween(
              [today, ...dates].reduce((a, b) => (a < b ? a : b)),
              [today, ...dates].reduce((a, b) => (a > b ? a : b)),
              dbc
            )
          )
        : new Set<string>();
    const out = new Map<string, PurchaseCoverageRow>();
    for (const r of purchase) {
      out.set(r.rowId, purchaseRowCoverage(pegged!.peggings.get(r.articleId), { rowId: r.rowId, arrivalDate: r.arrivalDate, quantity: r.rest }));
    }
    for (const r of lego) {
      out.set(
        r.rowId,
        legoRowCoverage(
          {
            rowId: r.rowId,
            arrivalDate: r.arrivalDate,
            quantity: r.rest,
            manufacturingOrderId: r.manufacturingOrderId!,
            orderNumber: r.moOrderNumber ?? "",
            articleId: r.articleId,
            articleLabel: `${r.articleNumber} — ${r.articleName}`,
            sequenceNo: r.sequenceNo ?? 0,
          },
          needOf(r),
          today,
          offDays
        )
      );
    }
    return out;
  }

  // The open IOs with a row that comes after what it covers needs it — the
  // IO list's filter (its ids) and the alert Inköp kommer för sent för
  // behovet (KO → TO → inköp etapp 4): how many rows, the most working days
  // late and the earliest need among them. Order-number order.
  async function needLatePurchaseOrders(): Promise<NeedLatePurchaseOrder[]> {
    const loaded = await repo.purchaseCoverageRows({});
    const covered = await coverPurchaseRows(loaded);
    const byOrder = new Map<string, NeedLatePurchaseOrder>();
    for (const r of loaded) {
      const row = covered.get(r.rowId);
      if (!row?.late) continue;
      const order = byOrder.get(r.purchaseOrderId) ?? {
        purchaseOrderId: r.purchaseOrderId,
        orderNumber: r.orderNumber,
        supplierName: r.supplierName,
        lateRows: 0,
        daysLate: 0,
        earliestNeed: null,
      };
      order.lateRows += 1;
      order.daysLate = Math.max(order.daysLate, row.daysLate);
      for (const t of row.targets) {
        if (t.late && t.needDate && (order.earliestNeed === null || t.needDate < order.earliestNeed)) order.earliestNeed = t.needDate;
      }
      byOrder.set(r.purchaseOrderId, order);
    }
    return [...byOrder.values()].sort((a, b) => a.orderNumber.localeCompare(b.orderNumber, "sv", { numeric: true }));
  }

  // The kundordrar (or stock) the given TOs' output ends in, every level of
  // halvfabrikat walked up: the reachable TOs are expanded once each, one
  // pegArticles per level (endsStep), then each start collects the ends of
  // everything it reaches in memory — so a TO reached from two starts, or at
  // two depths, counts for both. A TO deeper than ENDS_MAX_DEPTH adds nothing.
  const ENDS_MAX_DEPTH = 10;
  async function coverageEnds(starts: EndsWalkNode[], dbc?: Tx): Promise<Map<string, PurchaseCoverageEnd[]>> {
    const graph = new Map<string, { ends: PurchaseCoverageEnd[]; parents: EndsWalkNode[] }>();
    let level = new Map(starts.map((s) => [s.manufacturingOrderId, s]));
    for (let depth = 0; level.size > 0 && depth < ENDS_MAX_DEPTH; depth++) {
      const nodes = [...level.values()];
      const { peggings } = await pegArticles([...new Set(nodes.map((n) => n.articleId))], dbc);
      const next = new Map<string, EndsWalkNode>();
      for (const [id, step] of endsStep(nodes, peggings)) {
        graph.set(id, step);
        for (const parent of step.parents) {
          if (!graph.has(parent.manufacturingOrderId) && !level.has(parent.manufacturingOrderId)) next.set(parent.manufacturingOrderId, parent);
        }
      }
      level = next;
    }
    const out = new Map<string, PurchaseCoverageEnd[]>();
    for (const start of new Set(starts.map((s) => s.manufacturingOrderId))) {
      const ends: PurchaseCoverageEnd[] = [];
      const visited = new Set<string>();
      const stack = [start];
      while (stack.length > 0) {
        const id = stack.pop()!;
        if (visited.has(id)) continue;
        visited.add(id);
        const step = graph.get(id);
        if (!step) continue;
        ends.push(...step.ends);
        for (const parent of step.parents) stack.push(parent.manufacturingOrderId);
      }
      out.set(start, uniqueEnds(ends));
    }
    return out;
  }

  // --- Körplanens och dagplanens extras ----------------------------------
  // What the körplan and the dagplan show per listed operation beyond the
  // plan: its co-run materials (B3 — purchased, linked to the operation,
  // something left) against the shelf, and who is stamped in on it. ONE
  // function for both readers, a fixed number of loads whatever the list:
  // the linked material rows, the usable balances, the open stamps — and
  // the pegging (pegParents, one batch) ONLY for the orders with a row that
  // is short. Nothing short ⇒ no pegging at all (the mötesläge reads again
  // every minute).
  async function loadRunPlanExtras(
    operationIds: string[],
    orderIdOf: ReadonlyMap<string, string>
  ): Promise<{ materials: Map<string, RunPlanOperationMaterials>; stamps: Map<string, RunPlanStamp[]> }> {
    const materials = new Map<string, RunPlanOperationMaterials>();
    const stamps = new Map<string, RunPlanStamp[]>();
    if (operationIds.length === 0) return { materials, stamps };

    const linked = linkedOperationMaterials(await repo.runPlanMaterialRows(operationIds));
    const coRun = new Map([...linked].map(([operationId, list]) => [operationId, list.filter(isCoRunMaterial)]));
    const onHand = await repo.usableOnHand([...new Set([...coRun.values()].flat().map((m) => m.articleId))]);
    for (const [operationId, list] of linked) {
      materials.set(operationId, {
        linked: list.some((m) => m.articleType === "purchased"),
        materials: coRun.get(operationId)!.map((m): RunPlanMaterial => {
          // Per row against the article's WHOLE usable balance —
          // Materialbrist's base at reporting, not the FIFO allocation.
          const usableOnHand = round4(onHand.get(m.articleId) ?? 0);
          const available = usableOnHand >= m.remainingQuantity;
          return {
            materialRowId: m.rowId,
            articleId: m.articleId,
            articleNumber: m.articleNumber,
            articleName: m.articleName,
            unit: m.unit,
            remainingQuantity: m.remainingQuantity,
            usableOnHand,
            status: available ? "available" : "short",
            missingQuantity: available ? 0 : round4(m.remainingQuantity - Math.max(usableOnHand, 0)),
            supply: null,
          };
        }),
      });
    }

    // Kommer d — only for the short rows: what the pegging says covers the
    // order's need of the article.
    const shortOrderIds = new Set<string>();
    for (const [operationId, entry] of materials) {
      const orderId = orderIdOf.get(operationId);
      if (orderId && entry.materials.some((m) => m.status === "short")) shortOrderIds.add(orderId);
    }
    if (shortOrderIds.size > 0) {
      const world = await pegParents([...shortOrderIds]);
      const demandsOf = new Map<string, ReturnType<typeof parentDemands>>();
      for (const [operationId, entry] of materials) {
        const orderId = orderIdOf.get(operationId);
        if (!orderId || !shortOrderIds.has(orderId)) continue;
        if (!demandsOf.has(orderId)) demandsOf.set(orderId, parentDemands(world, orderId));
        for (const material of entry.materials) {
          if (material.status !== "short") continue;
          // The demand of exactly THIS material row (the overview's id of
          // an mo_material row) — never the order's every row of the
          // article: the same article on another operation, or unlinked,
          // has its own demand and its own cover.
          const demands = demandsOf
            .get(orderId)!
            .filter((d) => d.articleId === material.articleId && d.demand.id === `mat:${material.materialRowId}`);
          const uncovered = round4(demands.reduce((sum, d) => sum + d.demand.uncovered, 0));
          // The allocation that arrives LAST decides when the row is whole
          // (an undated one counts as last); stock is there already.
          let last: { pegging: Pegging; allocation: PegAllocation } | null = null;
          for (const { pegging, demand } of demands) {
            for (const allocation of demand.allocations) {
              if (supplyOf(pegging, allocation).kind === "stock") continue;
              const later =
                last == null ||
                (last.allocation.readyDate != null && (allocation.readyDate == null || allocation.readyDate > last.allocation.readyDate));
              if (later) last = { pegging, allocation };
            }
          }
          const supply = last ? supplyOf(last.pegging, last.allocation) : null;
          if (supply?.row?.documentId) {
            // The pegging floors a passed ready date at today (a late supply
            // is not done). Shown here it would say "kommer i dag" every
            // day, so an overdue supply carries its OWN day and is marked.
            const ownDate = world.readyDates.has(supply.id) ? (world.readyDates.get(supply.id) ?? null) : supply.row.date;
            const late = ownDate != null && ownDate < world.today;
            material.missingQuantity = uncovered;
            material.supply = {
              kind: supply.kind as "purchase_order" | "manufacturing_order",
              documentId: supply.row.documentId,
              documentNumber: supply.row.documentNumber,
              date: late ? ownDate : last!.allocation.readyDate,
              late,
              isDraft: supply.row.isDraft,
            };
          } else {
            // No supply on its way: what the pegging leaves uncovered, never
            // less than the row lacks on the shelf.
            material.missingQuantity = Math.max(uncovered, material.missingQuantity);
          }
        }
      }
    }

    for (const stamp of await repo.openStampsByOperation(operationIds)) {
      const list = stamps.get(stamp.moOperationId) ?? [];
      list.push({ employeeId: stamp.employeeId, name: stamp.name, paused: stamp.paused });
      stamps.set(stamp.moOperationId, list);
    }
    return { materials, stamps };
  }
  // One resource's load on one day in the plan world with `operations` in
  // place of the loaded ones — resourceDayLoads, the matrix's bucket. Shared
  // by the previews of Samkör and Flytta (before / after).
  function worldDayLoad(
    world: Awaited<ReturnType<typeof loadPlanWorld>>,
    today: string,
    workCenterId: string,
    date: string,
    operations: CapacityOperationRow[]
  ): CapacityDayLoad {
    return (
      resourceDayLoads({ ...world.capacity, operations }, today, date).get(workCenterId) ?? {
        date,
        loadHours: 0,
        availableHours: null,
        overloaded: false,
      }
    );
  }

  // Flytta, the part the move and its preview share: the tests and the rule,
  // in ONE order, writing nothing. `dbc` undefined = outside a transaction
  // (the preview); the move passes its transaction and already holds the
  // production_plan lock. The operation row is read without FOR UPDATE — the
  // advisory lock is what every writer of the plan takes. Throws, in this
  // order: unknown operation (404), a passed day (400), another stored start
  // day than expectedStartDate (409 operation-plan-changed), what cannot be
  // planned (409) and a day without capacity (409).
  async function prepareMove(dbc: Tx | undefined, opId: string, input: MoveOperationInput) {
    const op = await repo.planOperation(opId, dbc);
    if (!op) throw new OperationNotFoundError(opId);
    const today = todayFn();
    if (input.date < today) throw new PlanDateInPastError(input.date, today);
    // The precondition: the view's start day against the stored one. Left
    // out = no test (integrations).
    if (input.expectedStartDate !== undefined && input.expectedStartDate !== op.plannedStartDate) {
      throw new OperationPlanChangedError(op.orderNumber, op.sequenceNo);
    }
    if (op.operationStatus === "done") throw new OperationNotPlannableError("done");
    if (op.workCenterType === "subcontract") throw new OperationNotPlannableError("subcontract");
    if (!OPEN_MO_STATUSES.has(op.orderStatus)) throw new OperationNotPlannableError("order_not_open");
    const world = await loadPlanWorld(dbc);
    const target = world.operations.find((o) => o.moOperationId === opId);
    if (!target) throw new OperationNotPlannableError("order_not_open");
    // Under the book's threshold nothing would be written (roundPlanDays).
    if (remainingOperationMinutes(target) < MIN_PLAN_MINUTES) throw new OperationNotPlannableError("no_time");
    const stamped = await repo.stampedOperationIds(dbc);

    // The rule itself (which of the order's operations move, follow or
    // lie fast) is planOperationMove — shared with Samkör.
    const result = planOperationMove(world, stamped, {
      operationId: opId,
      date: input.date,
      moveFollowing: input.moveFollowing,
    });
    // The forced day took nothing (no capacity that day: a weekend, a
    // röd dag, a free day in the schedule) — the book went on to the
    // first day with capacity. Tested on the plan BEFORE the write, so
    // nothing is written.
    const ownPlan = result.plans.find((p) => p.operationId === opId);
    if (ownPlan && ownPlan.startDate !== input.date) {
      throw new PlanDateNoCapacityError(input.date, op.workCenterCode);
    }
    const seqOf = new Map(
      world.operations
        .filter((o) => o.manufacturingOrderId === op.manufacturingOrderId)
        .map((o) => [o.moOperationId, o.sequenceNo])
    );
    const following = [
      ...result.plans
        .filter((p) => p.operationId !== opId)
        .map((p) => ({ moOperationId: p.operationId, sequenceNo: seqOf.get(p.operationId)!, plannedStartDate: p.startDate, plannedEndDate: p.endDate })),
      ...result.clear
        .filter((id) => id !== opId && (seqOf.get(id) ?? 0) > op.sequenceNo)
        .map((id) => ({ moOperationId: id, sequenceNo: seqOf.get(id)!, plannedStartDate: null, plannedEndDate: null })),
    ].sort((a, b) => a.sequenceNo - b.sequenceNo);
    return { op, today, world, target, result, following };
  }

  // --- Samkör (co-run.ts owns the rules) -----------------------------------
  // What the preview and the write share: the resource, the day and the
  // selected operations tested, the world loaded and the co-run planned in
  // memory. `dbc` undefined = outside a transaction (the preview); with
  // `lock` the selected operations are locked FOR UPDATE in id order — never
  // the order row — and the caller already holds the production_plan lock.
  // null = the resource does not exist (404 in the route). Throws, in this
  // order: a legoresurs (400), a passed day (400), an unknown operation
  // (404), an operation that is not where the list showed it (409
  // co-run-changed), one without time to plan (409) and a day without
  // capacity (409).
  async function prepareCoRun(dbc: Tx | undefined, input: CoRunInput, opts: { lock: boolean }) {
    const workCenter = await repo.runPlanWorkCenter(dbc, input.workCenterId);
    if (!workCenter) return null;
    if (workCenter.type === "subcontract") throw new RunPlanSubcontractResourceError(workCenter.code);
    const today = todayFn();
    if (input.date < today) throw new PlanDateInPastError(input.date, today);
    const operationIds = input.operations.map((o) => o.moOperationId);
    const selected = new Map((await repo.coRunOperations(dbc, operationIds, opts)).map((row) => [row.moOperationId, row]));
    for (const id of operationIds) if (!selected.has(id)) throw new OperationNotFoundError(id);
    for (const sent of input.operations) {
      const row = selected.get(sent.moOperationId)!;
      if (
        row.workCenterId !== workCenter.id ||
        row.operationStatus !== "pending" ||
        !OPEN_MO_STATUSES.has(row.orderStatus) ||
        row.plannedStartDate !== sent.plannedStartDate
      ) {
        throw new CoRunChangedError(workCenter.code, input.date);
      }
    }
    const world = await loadPlanWorld(dbc);
    const stamped = await repo.stampedOperationIds(dbc);
    const inWorld = new Map(world.operations.map((o) => [o.moOperationId, o]));
    for (const id of operationIds) {
      const op = inWorld.get(id);
      // Under the book's threshold nothing would be written (roundPlanDays).
      if (!op || remainingOperationMinutes(op) < MIN_PLAN_MINUTES) throw new OperationNotPlannableError("no_time");
    }
    const plan = planCoRun(world, stamped, { date: input.date, operationIds });
    if (plan.noCapacity) throw new PlanDateNoCapacityError(input.date, workCenter.code);
    return { workCenter, today, operationIds, selected, world, plan };
  }
  type CoRunPrepared = NonNullable<Awaited<ReturnType<typeof prepareCoRun>>>;

  // The resource's pending, planned operations on the day as the co-run
  // LEAVES them, computed on the world in memory (the preview): the ones
  // that start there afterwards, with the place they hold today — a place
  // survives only on the same start day, as writeOperationPlans keeps it.
  function coRunDayOperationsAfter(
    prepared: CoRunPrepared,
    date: string,
    current: { id: string; runPosition: number | null }[]
  ): CoRunDayOperation[] {
    const positionOf = new Map(current.map((op) => [op.id, op.runPosition]));
    return prepared.plan.operationsAfter
      .filter(
        (op) =>
          op.workCenterId === prepared.workCenter.id && op.operationStatus === "pending" && plannedDateRange(op)?.start === date
      )
      .map((op) => ({
        id: op.moOperationId,
        orderNumber: op.orderNumber,
        sequenceNo: op.sequenceNo,
        runPosition: positionOf.get(op.moOperationId) ?? null,
      }));
  }
  type CoRunDayOperation = { id: string; orderNumber: string; sequenceNo: number; runPosition: number | null };

  // The answer of both routes, in two parts. `dayOperations` = the day's
  // operations after the co-run (read back under the lock by the write, in
  // memory by the preview) — coRunRunOrder gives the places from them.
  //
  // coRunOutcomeOf is everything but the materials: no load, nothing that
  // reads the database — the write computes it BEFORE commit (a throw rolls
  // the co-run back instead of answering 500 on a committed write) and logs
  // from it. It never assumes an operation is in the planned world: the day
  // read back under the lock can hold one the world did not (its order
  // became open in between).
  function coRunOutcomeOf(prepared: CoRunPrepared, date: string, dayOperations: CoRunDayOperation[]): Omit<CoRunResult, "materials"> {
    const { workCenter, today, operationIds, selected, world, plan } = prepared;
    const before = new Map(world.operations.map((o) => [o.moOperationId, o]));
    const after = new Map(plan.operationsAfter.map((o) => [o.moOperationId, o]));
    const isSelected = new Set(operationIds);

    const operations = operationIds.map((id) => {
      const row = selected.get(id)!;
      const planned = after.get(id);
      const range = planned ? plannedDateRange(planned) : null;
      return {
        moOperationId: id,
        manufacturingOrderId: row.manufacturingOrderId,
        orderNumber: row.orderNumber,
        sequenceNo: row.sequenceNo,
        fromDate: row.plannedStartDate,
        plannedStartDate: range?.start ?? null,
        plannedEndDate: range?.end ?? null,
        outcome: plan.outcomes.get(id)!,
      };
    });

    // Flyttas också: what the moves touched besides the selected ones, when
    // its days are others than before (a plan written again on the same
    // days, or the clearing of an operation that had none, is no change).
    const following: CoRunResult["following"] = [];
    for (const id of new Set([...plan.plans.map((p) => p.operationId), ...plan.clear])) {
      if (isSelected.has(id)) continue;
      const op = after.get(id);
      if (!op) continue;
      const was = before.get(id);
      const from = was ? plannedDateRange(was) : null;
      const to = plannedDateRange(op);
      if ((from?.start ?? null) === (to?.start ?? null) && (from?.end ?? null) === (to?.end ?? null)) continue;
      following.push({
        moOperationId: id,
        manufacturingOrderId: op.manufacturingOrderId,
        orderNumber: op.orderNumber,
        sequenceNo: op.sequenceNo,
        workCenterCode: world.workCenters.get(op.workCenterId)?.code ?? "?",
        fromStartDate: from?.start ?? null,
        plannedStartDate: to?.start ?? null,
        plannedEndDate: to?.end ?? null,
      });
    }
    following.sort((a, b) => a.orderNumber.localeCompare(b.orderNumber, "sv", { numeric: true }) || a.sequenceNo - b.sequenceNo);

    // Dagens last: the same rule on the world before and after.
    const loadOf = (ops: CapacityOperationRow[]) => worldDayLoad(world, today, workCenter.id, date, ops);

    return {
      workCenter: { id: workCenter.id, code: workCenter.code, name: workCenter.name },
      date,
      operations,
      following,
      dayLoad: { before: loadOf(world.operations), after: loadOf(plan.operationsAfter) },
      lateOrders: plan.warnings
        .filter((w) => w.kind === "late")
        .map((w) => ({
          manufacturingOrderId: w.manufacturingOrderId,
          orderNumber: w.orderNumber,
          dueDate: w.dueDate ?? null,
          plannedFinish: w.plannedFinish ?? null,
        })),
      warnings: plan.warnings,
      runOrder: coRunRunOrder(dayOperations, operationIds),
    };
  }

  // The answer's materials — the only part that loads (the write runs it
  // after commit AND after the händelselogg).
  async function coRunMaterials(prepared: CoRunPrepared): Promise<CoRunResult["materials"]> {
    const { workCenter, today, operationIds, selected, plan } = prepared;
    // The selected operations' rows as the körplan builds them (buildRunPlan
    // over their orders — no T.o.m., so an operation beyond the horizon is
    // in too) with the extras, grouped by the Material-läge's own function.
    const orderIdOf = new Map(operationIds.map((id) => [id, selected.get(id)!.manufacturingOrderId]));
    const orderIds = new Set(orderIdOf.values());
    const extras = await loadRunPlanExtras(operationIds, orderIdOf);
    const rowOf = new Map(
      buildRunPlan({
        today,
        toDate: "9999-12-31",
        workCenter,
        stations: [],
        operations: plan.operationsAfter.filter((o) => orderIds.has(o.manufacturingOrderId)),
        plannedOrderOperations: [],
        ...extras,
      }).rows.map((row) => [row.moOperationId, row])
    );
    const materialRows = operationIds.map((id) => rowOf.get(id)).filter((row): row is RunPlanRow => row !== undefined);

    return groupRunPlanByMaterial(materialRows).groups;
  }

  // The listed operations of a run plan's rows: a Planerad TO's operation
  // carries no extras (buildRunPlan never reads them for it).
  const extrasOperationsOf = (rows: RunPlanRow[]) => {
    const orderIdOf = new Map<string, string>();
    for (const row of rows) if (row.moOperationId && row.status !== "planned_order") orderIdOf.set(row.moOperationId, row.manufacturingOrderId);
    return { operationIds: [...orderIdOf.keys()], orderIdOf };
  };

  // The TO's own material state (OrderMaterialState) from its pegged
  // material rows — EN regel for the TO card, the TO list, Beläggning and
  // Leveransläget. Halvfabrikat sent alone was isComponentLate.
  function materialStateOf(world: PeggedParents, parentId: string): OrderMaterialState {
    const state = { ...NO_MATERIAL_STATE };
    for (const { articleId, pegging, demand } of parentDemands(world, parentId)) {
      if (world.overviews.get(articleId)?.article.type === "service") continue;
      if (demand.uncovered > 0) state.materialMissing = true;
      for (const a of demand.allocations) {
        if (!a.late) continue;
        const kind = supplyOf(pegging, a).kind;
        if (kind === "manufacturing_order") state.componentLate = true;
        else if (kind === "purchase_order") state.materialLate = true;
      }
    }
    return state;
  }
  const isComponentLate = (world: PeggedParents, parentId: string) => materialStateOf(world, parentId).componentLate;

  async function componentLateOrders(orderIds: string[]): Promise<Set<string>> {
    const { states } = await pegMaterialStates(orderIds);
    return new Set([...states].filter(([, s]) => s.componentLate).map(([id]) => id));
  }
  async function orderMaterialStates(orderIds: string[]): Promise<Map<string, OrderMaterialState>> {
    return (await pegMaterialStates(orderIds)).states;
  }
  // The states of the given TOs' own material with the batch they were read
  // from (null = nothing to peg): Strukturvyn's first TO level under a
  // kundorder is exactly the TOs Leveransläget asked about, so it draws them
  // from this world instead of pegging them a second time. Only open TOs (the
  // batch's parents) are in the map.
  async function pegMaterialStates(orderIds: string[]): Promise<{ states: Map<string, OrderMaterialState>; world: PeggedParents | null }> {
    const ids = [...new Set(orderIds)];
    if (ids.length === 0) return { states: new Map(), world: null };
    const world = await pegParents(ids);
    return { states: new Map(world.parents.map((p) => [p.id, materialStateOf(world, p.id)])), world };
  }

  // Material sent / Material saknas anywhere below the given TOs
  // (Leveransläget, KO → TO → inköp etapp 4): Strukturvyn's level walk — ONE
  // pegParents per TO level, the TO supplies allocated to a level's material
  // are the next level — and each TO's own state OR'ed with every TO below
  // it (a cycle is cut where it closes, MATERIAL_MAX_DEPTH bounds the walk).
  // Halvfabrikat sent stays the TO's own. `first` is the batch already pegged
  // for the given TOs, so Leveransläget pegs them once. Every level pegged
  // here lands in `levels` (keyed by levelKey) — Strukturvyn under a
  // kundorder walks the same levels and takes them from there.
  const MATERIAL_MAX_DEPTH = 10;
  const levelKey = (ids: string[]) => [...new Set(ids)].sort().join(",");
  async function deepMaterialStates(
    first: { states: Map<string, OrderMaterialState>; world: PeggedParents | null },
    levels?: Map<string, PeggedParents>
  ) {
    const own = new Map(first.states);
    const children = new Map<string, string[]>();
    let world = first.world;
    for (let depth = 1; world && depth < MATERIAL_MAX_DEPTH; depth++) {
      const next = new Set<string>();
      for (const parent of world.parents) {
        const kids = new Set<string>();
        for (const { pegging, demand } of parentDemands(world, parent.id)) {
          for (const a of demand.allocations) {
            const supply = supplyOf(pegging, a);
            if (supply.kind === "manufacturing_order" && supply.row?.documentId) kids.add(supply.row.documentId);
          }
        }
        children.set(parent.id, [...kids]);
        for (const kid of kids) if (!own.has(kid)) next.add(kid);
      }
      if (next.size === 0) break;
      const level = await pegMaterialStates([...next]);
      if (level.world) levels?.set(levelKey([...next]), level.world);
      // A planned, closed or done TO below has no material table: no state.
      for (const id of next) own.set(id, level.states.get(id) ?? NO_MATERIAL_STATE);
      world = level.world;
    }
    const deep = new Map<string, OrderMaterialState>();
    const visit = (id: string, path: Set<string>): OrderMaterialState => {
      const known = deep.get(id);
      if (known) return known;
      const state = { ...(own.get(id) ?? NO_MATERIAL_STATE) };
      path.add(id);
      for (const kid of children.get(id) ?? []) {
        if (path.has(kid)) continue;
        const below = visit(kid, path);
        state.materialLate ||= below.materialLate;
        state.materialMissing ||= below.materialMissing;
      }
      path.delete(id);
      deep.set(id, state);
      return state;
    };
    for (const id of first.states.keys()) visit(id, new Set());
    return deep;
  }

  // --- Leveransläge (planeringsverktyget etapp 3) -------------------------
  // Will the kundorder rows leave on the day they were promised? Derived at
  // every read from a FIXED number of loads, whatever the number of orders:
  //   1. repo.outlookRows — the heads and their demand rows, one query;
  //   2. repo.linkedOrdersForRows — the configured rows' own TOs (S19);
  //   3. pegArticles — the ordinary rows' articles pegged in one batch, the
  //      plan summaries of the configured rows' TOs in the same capacity
  //      load. The row's demand is the pegging's `so:<rowId>` (the overview
  //      row), so its allocations are the very ones the TO card's Går till
  //      shows from the other side;
  //   4. repo.deliveryContext — the delivery defaults and the holidays for
  //      the ship dates and the estimated deliveries;
  //   5. pegMaterialStates — Halvfabrikat sent, Material sent and Material
  //      saknas for every allocated TO, one pegging batch more, and
  //      deepMaterialStates — one more per TO level below them (Material
  //      sent/saknas anywhere under the row, KO → TO → inköp etapp 4).
  // A quote, a delivered order or any other status: a head without rows
  // ("none"). Unknown ids are absent.
  type DeliveryOutlookEntry = { order: OutlookOrderHead; rows: OutlookRow[]; outlook: OrderOutlook };
  async function deliveryOutlooks(orderIds: string[] | "open"): Promise<Map<string, DeliveryOutlookEntry>> {
    return (await loadDeliveryOutlooks(orderIds)).entries;
  }
  // The same answer with the worlds it was computed in: the ordinary rows'
  // pegging (null when no order was found), the batch behind Halvfabrikat
  // sent — every allocated TO pegged as a parent (null without any) — and
  // each row's article type. Strukturvyn reads the rows' exclusive TOs from
  // the very peggings the allocations came from, and its first TO level
  // from the allocated TOs' batch.
  async function loadDeliveryOutlooks(orderIds: string[] | "open"): Promise<{
    entries: Map<string, DeliveryOutlookEntry>;
    world: PeggedArticles | null;
    allocatedWorld: PeggedParents | null;
    // The TO levels below the allocated TOs that Material sent/saknas pegged
    // (deepMaterialStates), keyed by levelKey.
    levelWorlds: Map<string, PeggedParents>;
    articleTypeOfRow: Map<string, "manufactured" | "purchased" | "service">;
  }> {
    const loaded = await repo.outlookRows(orderIds);
    const result = new Map<string, DeliveryOutlookEntry>();
    if (loaded.length === 0) return { entries: result, world: null, allocatedWorld: null, levelWorlds: new Map(), articleTypeOfRow: new Map() };
    // Tjänsteartiklar have no stock and no outlook.
    const lines = loaded.flatMap((l) => (l.row && l.row.articleType !== "service" ? [{ order: l.order, row: l.row }] : []));

    const configuredIds = lines.filter((l) => l.row.configured).map((l) => l.row.rowId);
    const linkedByRow = await repo.linkedOrdersForRows(configuredIds);
    const linkedOpenIds = [...linkedByRow.values()].flat().map((o) => o.id);
    const world = await pegArticles([...new Set(lines.filter((l) => !l.row.configured).map((l) => l.row.articleId))], undefined, linkedOpenIds);
    const today = world.today;

    // The ordinary rows' allocations, before Halvfabrikat sent is known.
    type Draft = { line: (typeof lines)[number]; promisedShipDate: string | null; allocations: OutlookAllocation[]; uncovered: number };
    const drafts: Draft[] = [];
    const dates: string[] = [today];
    for (const line of lines) {
      if (line.row.promisedDate) dates.push(line.row.promisedDate);
      if (line.row.configured) continue;
      const pegging = world.peggings.get(line.row.articleId);
      const demand = pegging?.demands.find((d) => d.id === `so:${line.row.rowId}`);
      // The row came in (or left) between the two reads.
      if (!pegging || !demand) continue;
      drafts.push({
        line,
        promisedShipDate: demand.date,
        allocations: demand.allocations.map((a) => {
          const supply = supplyOf(pegging, a);
          return {
            kind: supply.kind,
            documentId: supply.row?.documentId ?? null,
            documentNumber: supply.row?.documentNumber ?? null,
            quantity: a.quantity,
            readyDate: a.readyDate,
            late: a.late,
            undated: a.undated,
            daysLate: a.daysLate,
            isDraft: supply.row?.isDraft ?? false,
            documentStatus: supply.row?.status ?? null,
            partner: supply.row?.partner ?? null,
            componentLate: false,
            materialLate: false,
            materialMissing: false,
          };
        }),
        uncovered: demand.uncovered,
      });
    }
    // A configured row's TO is ready on its planned finish, else its
    // färdigdatum — the pegging's rule for a TO supply.
    const linkedReady = (o: { id: string; dueDate: string | null }) => world.summaries.get(o.id)?.plannedFinish ?? o.dueDate;
    for (const orders of linkedByRow.values()) {
      for (const o of orders) {
        const ready = linkedReady(o);
        if (ready) dates.push(ready);
      }
    }
    for (const d of drafts) for (const a of d.allocations) if (a.readyDate) dates.push(a.readyDate);

    // Transit days are at most 60 working days (toShipDates).
    const delivery = await repo.deliveryContext(deliveryHolidayWindow(dates, 60));
    const settingsOf = (line: (typeof lines)[number]) => effectiveDeliverySettings(line.order.customerDelivery, "customer", delivery.defaults);
    for (const line of lines) {
      if (!line.row.configured) continue;
      // The date the row's TO is planned by — shiftToShipDates' rule.
      const promisedShipDate = line.row.promisedDate ? shipDateFor(line.row.promisedDate, settingsOf(line), delivery.offDays) : null;
      const coverage = configuredRowCoverage({
        today,
        promisedShipDate,
        quantityOrdered: line.row.quantityOrdered,
        quantityDelivered: line.row.quantityDelivered,
        linkedOrders: (linkedByRow.get(line.row.rowId) ?? []).map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          status: o.status,
          quantity: o.quantity,
          received: o.received,
          readyDate: linkedReady(o),
          componentLate: false,
          materialLate: false,
          materialMissing: false,
        })),
        offDays: delivery.offDays,
      });
      drafts.push({ line, promisedShipDate, allocations: coverage.allocations, uncovered: coverage.uncovered });
    }

    const allocatedOrderIds = new Set<string>();
    for (const d of drafts) for (const a of d.allocations) if (a.kind === "manufacturing_order" && a.documentId) allocatedOrderIds.add(a.documentId);
    const allocated = await pegMaterialStates([...allocatedOrderIds]);
    const allocatedWorld = allocated.world;
    // Halvfabrikat sent is the allocated TO's own; Material sent/saknas
    // anywhere below it.
    const levelWorlds = new Map<string, PeggedParents>();
    const states = await deepMaterialStates(allocated, levelWorlds);

    const rowsByOrder = new Map<string, OutlookRow[]>();
    const draftByRow = new Map(drafts.map((d) => [d.line.row.rowId, d]));
    // In the card's row order (the load's), whatever order the drafts were built in.
    for (const line of lines) {
      const d = draftByRow.get(line.row.rowId);
      if (!d) continue;
      const settings = settingsOf(line);
      const row = outlookRow({
        today,
        row: {
          salesOrderRowId: line.row.rowId,
          articleId: line.row.articleId,
          articleNumber: line.row.articleNumber,
          articleName: line.row.articleName,
          restQuantity: round4(line.row.quantityOrdered - line.row.quantityDelivered),
          configured: line.row.configured,
          promisedDate: line.row.promisedDate,
          promisedShipDate: d.promisedShipDate,
        },
        allocations: d.allocations.map((a) => {
          const state = a.kind === "manufacturing_order" && a.documentId ? states.get(a.documentId) : undefined;
          return state ? { ...a, ...state } : a;
        }),
        uncovered: d.uncovered,
        // The Leveranstidskontroll's last step, for the order's customer.
        deliver: (shipDate) => deliveryFromShipDate(shipDate, settings, delivery.offDays),
      });
      rowsByOrder.set(line.order.salesOrderId, [...(rowsByOrder.get(line.order.salesOrderId) ?? []), row]);
    }
    for (const l of loaded) {
      if (result.has(l.order.salesOrderId)) continue;
      const rows = rowsByOrder.get(l.order.salesOrderId) ?? [];
      result.set(l.order.salesOrderId, {
        order: {
          salesOrderId: l.order.salesOrderId,
          orderNumber: l.order.orderNumber,
          orderStatus: l.order.orderStatus,
          customerId: l.order.customerId,
          customerName: l.order.customerName,
          promisedDate: l.order.promisedDate,
        },
        rows,
        outlook: orderOutlook(rows, l.order.promisedDate),
      });
    }
    return { entries: result, world, allocatedWorld, levelWorlds, articleTypeOfRow: new Map(lines.map((l) => [l.row.rowId, l.row.articleType])) };
  }

  // Leverans i fara (S18): the open kundorder with a row that is Sen, Saknar
  // täckning or covered by a TO with Halvfabrikat sent.
  async function deliveryRiskOrderIds(): Promise<string[]> {
    return [...(await deliveryOutlooks("open")).values()].filter((e) => e.outlook.atRisk).map((e) => e.order.salesOrderId);
  }

  // --- Strukturvy (planeringsverktyget etapp 4) ---------------------------
  // ONE order's whole tree (structure-tree.ts owns the drawing; nothing is
  // stored and no rule is new). The loads, whatever the size of the tree:
  //   1. the root — a kundorder: loadDeliveryOutlooks([id]) (Leveransläget's
  //      rows, and its pegging for the rows' exclusive TOs); a TO: its own
  //      level below, with its article pegged too (Går till);
  //   2. ONE pegParents per TO level — the level's TOs are the TO supplies
  //      in the level above that are not expanded yet (the first level
  //      under a kundorder is the batch Leveransläget already pegged for
  //      Halvfabrikat sent — it is not pegged twice). The levels are
  //      sequential (the next one is unknown until this one is pegged), at
  //      most down to TO depth STRUCTURE_MAX_DEPTH: the deepest drawn level
  //      is loaded too, for its heads and so the depth flag is exact;
  //   3. ONE loadOrderPlans for every TO in the tree (the operations, Sen
  //      and the planned finish from the same rows) and ONE
  //      stampedOperationIds.
  // A planned, closed or done TO is a node without children, like coverage.
  // The tree's TO levels as they are loaded — shared by Strukturvyn and
  // Planera om strukturen (the same peggings, the same material rows).
  // `onLevel` sees each pegged level with its world.
  // Kundorderns ändringar följer med (KO → TO → inköp etapp 5): what was
  // made for the kundorder's rows — one row (Ändra, Ta bort) or every open
  // row (Avbryt order, a new date on the order). The linked TOs by their
  // stored link; under the released/in-progress ones the Strukturvy's
  // levels (ONE pegParents per level) give the halvfabrikat (replanTree,
  // its `exclusive`) and the IO rows on their material; the rows' own
  // pegging gives the IO rows bought straight for a row (a handelsvara).
  // What each IO row covers decides whether it can go (sales-follow-up.ts).
  async function loadSalesFollowUp(salesOrderId: string, rowId: string | null, dbc?: Tx): Promise<SalesFollowUp> {
    const lines = await repo.outlookRows([salesOrderId], dbc);
    if (lines.length === 0) throw new SalesOrderNotFoundError(salesOrderId);
    const head = lines[0]!.order;
    const all = lines.flatMap((l) => (l.row ? [l.row] : []));
    const scope = rowId === null ? all : all.filter((r) => r.rowId === rowId);
    const scopeIds = scope.map((r) => r.rowId);
    const base = { salesOrderId, orderNumber: head.orderNumber, orderStatus: head.orderStatus, rowId };
    if (scope.length === 0) {
      return { ...base, rows: [], reductions: [], replans: [], orders: [], purchaseRows: [], expected: followUpExpected([], []) };
    }

    const shipped = await toShipDates(
      scope.map((r) => ({ rowId: r.rowId, expectedDeliveryDate: r.promisedDate, customerDelivery: head.customerDelivery })),
      dbc
    );
    const shipDateOf = new Map(shipped.map((r) => [r.rowId, r.expectedDeliveryDate]));
    const linked = await repo.followUpLinkedOrders(scopeIds, dbc);

    // The tree under the released/in-progress linked TOs, and the IO rows
    // on their material (`po:` supplies) as each level is pegged.
    const tops = linked.filter((o) => OPEN_MO_STATUSES.has(o.status)).map((o) => o.id);
    const poSupplies = new Map<string, Pegging>();
    const heads = new Map<string, { quantity: number; received: number }>();
    const recordPo = (pegging: Pegging, a: PegAllocation) => {
      const supply = supplyOf(pegging, a);
      if (supply.kind === "purchase_order" && !poSupplies.has(supply.id)) poSupplies.set(supply.id, pegging);
    };
    const levels = structureLevels((ids, world) => {
      for (const h of world.heads) if (!heads.has(h.id)) heads.set(h.id, { quantity: h.quantity, received: h.received });
      for (const parentId of ids) {
        for (const { pegging, demand } of parentDemands(world, parentId)) for (const a of demand.allocations) recordPo(pegging, a);
      }
    });
    if (tops.length > 0) await levels.descend(tops, 0, dbc);
    const linkedIds = new Set(linked.map((o) => o.id));
    const halfNodes = new Map<string, ReturnType<typeof replanTree>[number]>();
    for (const top of tops) {
      for (const node of replanTree(top, levels.orders, levels.demandsByOrder)) {
        if (node.level === 0 || linkedIds.has(node.manufacturingOrderId) || halfNodes.has(node.manufacturingOrderId)) continue;
        if (FOLLOW_UP_OPEN_STATUSES.has(node.orderStatus)) halfNodes.set(node.manufacturingOrderId, node);
      }
    }

    // A handelsvara: the IO rows the row's own demand is pegged to.
    const ordinary = scope.filter((r) => !r.configured);
    if (ordinary.length > 0) {
      const direct = await pegArticles([...new Set(ordinary.map((r) => r.articleId))], dbc);
      for (const r of ordinary) {
        const pegging = direct.peggings.get(r.articleId);
        const demand = pegging?.demands.find((d) => d.id === `so:${r.rowId}`);
        if (pegging && demand) for (const a of demand.allocations) recordPo(pegging, a);
      }
    }

    const treeOrderIds = new Set<string>([...tops, ...halfNodes.keys()]);
    const scopeRowSet = new Set(scopeIds);
    const ownersByRow = new Map<string, PurchaseCoverOwner[]>();
    for (const [supplyId, pegging] of poSupplies) {
      const supply = pegging.supplies.find((s) => s.id === supplyId)!;
      ownersByRow.set(
        supplyId.slice("po:".length),
        supply.allocations.map((a): PurchaseCoverOwner => {
          const demand = pegging.demands.find((d) => d.id === a.demandId);
          const row = demand?.row ?? null;
          if (row && (row.kind === "mo_material" || row.kind === "mo_planned_material")) return { kind: "order", id: row.documentId };
          if (demand && row?.kind === "sales_order") return { kind: "row", id: demand.id.slice("so:".length) };
          return { kind: "other", id: null };
        })
      );
    }
    // The lego rows bought for the tree's operations.
    for (const l of await repo.legoRowsOfOrders([...treeOrderIds], dbc)) {
      ownersByRow.set(l.rowId, [...(ownersByRow.get(l.rowId) ?? []), { kind: "order", id: l.manufacturingOrderId }]);
    }
    const purchaseRows: FollowUpPurchaseRow[] = (await repo.followUpPurchaseRows([...ownersByRow.keys()], dbc)).map((r) => {
      const owners = purchaseRowOwners(ownersByRow.get(r.rowId) ?? [], treeOrderIds, scopeRowSet);
      return {
        purchaseOrderId: r.purchaseOrderId,
        orderNumber: r.orderNumber,
        status: r.status,
        rowId: r.rowId,
        articleNumber: r.articleNumber,
        articleName: r.articleName,
        quantity: r.quantityOrdered,
        received: r.quantityReceived,
        arrivalDate: r.arrivalDate,
        lego: r.moOperationId !== null,
        ...owners,
        removable:
          r.status === "draft" &&
          r.quantityReceived === 0 &&
          !r.liveDispatch &&
          !owners.shared &&
          owners.forOrderIds.length + owners.forRowIds.length > 0,
      };
    });

    // The TOs: Makulera's rule (cancelBlocks), Minska antal's floor.
    const openLinked = linked.filter((o) => FOLLOW_UP_OPEN_STATUSES.has(o.status));
    const blocks = await repo.cancelBlocks(
      [
        ...openLinked.map((o) => ({ id: o.id, quantityReceived: o.received })),
        ...[...halfNodes.keys()].map((id) => ({ id, quantityReceived: heads.get(id)?.received ?? 0 })),
      ],
      dbc
    );
    const okByOrder = await repo.maxOperationOk(openLinked.map((o) => o.id), dbc);
    const cancelState = (id: string, status: string) => {
      const block: FollowUpCancelBlock | null = FOLLOW_UP_OPEN_STATUSES.has(status) ? (blocks.get(id) ?? null) : "status";
      return { cancellable: block === null, cancelBlock: block };
    };
    const orders: FollowUpOrder[] = [
      ...linked.map(
        (o): FollowUpOrder => ({
          manufacturingOrderId: o.id,
          orderNumber: o.orderNumber,
          articleNumber: o.articleNumber,
          articleName: o.articleName,
          status: o.status,
          quantity: o.quantity,
          received: o.received,
          dueDate: o.dueDate,
          level: 0,
          parentOrderId: null,
          salesOrderRowId: o.salesOrderRowId,
          exclusive: true,
          ...cancelState(o.id, o.status),
        })
      ),
      ...[...halfNodes.values()].map(
        (n): FollowUpOrder => ({
          manufacturingOrderId: n.manufacturingOrderId,
          orderNumber: n.orderNumber,
          articleNumber: n.articleNumber,
          articleName: n.articleName,
          status: n.orderStatus,
          quantity: heads.get(n.manufacturingOrderId)?.quantity ?? 0,
          received: heads.get(n.manufacturingOrderId)?.received ?? 0,
          dueDate: n.dueDate,
          level: n.level,
          parentOrderId: n.parentOrderId,
          salesOrderRowId: null,
          exclusive: n.exclusive,
          ...cancelState(n.manufacturingOrderId, n.orderStatus),
        })
      ),
    ];

    const facts: LinkedOrderFacts[] = linked
      .filter((o) => o.status !== "cancelled")
      .map((o) => ({
        manufacturingOrderId: o.id,
        orderNumber: o.orderNumber,
        articleNumber: o.articleNumber,
        status: o.status,
        quantity: o.quantity,
        received: o.received,
        dueDate: o.dueDate,
        salesOrderRowId: o.salesOrderRowId,
        ...reduceMinimum(okByOrder.get(o.id) ?? 0, o.received),
        cancellable: cancelState(o.id, o.status).cancellable,
      }));
    const rows: FollowUpRow[] = scope.map((r) => ({
      rowId: r.rowId,
      articleId: r.articleId,
      articleNumber: r.articleNumber,
      articleName: r.articleName,
      quantityOrdered: r.quantityOrdered,
      quantityDelivered: r.quantityDelivered,
      promisedDate: r.promisedDate,
      shipDate: shipDateOf.get(r.rowId) ?? null,
      linkedQuantity: round4(facts.filter((o) => o.salesOrderRowId === r.rowId).reduce((sum, o) => sum + o.quantity, 0)),
    }));
    return {
      ...base,
      rows,
      reductions: followUpReductions(rows, facts),
      replans: followUpReplans(rows, facts),
      orders,
      purchaseRows,
      expected: followUpExpected(orders, purchaseRows),
    };
  }

  function structureLevels(onLevel?: (ids: string[], world: PeggedParents) => void) {
    const demandsByOrder = new Map<string, StructureDemand[]>();
    const orders = new Map<string, StructureOrderFacts>();
    const expanded = new Set<string>();
    // One pegged level: every TO's head, its material rows with what covers
    // them and Halvfabrikat sent — all from the level's own world.
    const addLevel = (ids: string[], world: PeggedParents) => {
      onLevel?.(ids, world);
      const headById = new Map(world.heads.map((h) => [h.id, h]));
      for (const id of ids) {
        expanded.add(id);
        const demands = structureDemands(
          id,
          parentDemands(world, id).map((d) => ({ article: world.overviews.get(d.articleId)!.article, pegging: d.pegging, demand: d.demand }))
        );
        demandsByOrder.set(id, demands);
        const head = headById.get(id);
        if (!head) continue;
        orders.set(id, {
          manufacturingOrderId: id,
          orderNumber: head.orderNumber,
          orderStatus: head.status,
          articleId: head.articleId,
          articleNumber: head.articleNumber,
          articleName: head.articleName,
          remainingQuantity: Math.max(0, round4(head.quantity - head.received)),
          dueDate: head.dueDate,
          plan: null, // set from the ONE capacity load below
          componentLate: isComponentLate(world, id),
        });
      }
    };
    // ONE pegParents per TO level from `level` (at TO depth `depth`) down to
    // STRUCTURE_MAX_DEPTH — a level Leveransläget already pegged for
    // Material sent/saknas (`known`, the same TOs) is taken from there.
    const descend = async (level: string[], depth: number, dbc?: Tx, known?: Map<string, PeggedParents>) => {
      for (; level.length > 0 && depth <= STRUCTURE_MAX_DEPTH; depth += 1) {
        const ids = level;
        addLevel(ids, known?.get(levelKey(ids)) ?? (await pegParents(ids, {}, dbc)));
        level = nextStructureLevel(
          ids.flatMap((id) => demandsByOrder.get(id) ?? []),
          expanded
        );
      }
    };
    return { demandsByOrder, orders, expanded, addLevel, descend };
  }

  async function getStructure(query: StructureQuery): Promise<StructureResult> {
    const today = todayFn();
    const { demandsByOrder, orders, expanded, addLevel, descend } = structureLevels();

    let root: StructureInput["root"];
    // The TOs of the next level to peg and their depth (TO levels below the root).
    let level: string[];
    let depth = 1;
    let known: Map<string, PeggedParents> | undefined;
    if (query.manufacturingOrderId) {
      const id = query.manufacturingOrderId;
      const world = await pegParents([id], { withParentArticles: true });
      const head = world.heads.find((h) => h.id === id);
      if (!head) throw new ManufacturingOrderNotFoundError(id);
      addLevel([id], world);
      // A TO that is not open has no own article in the world: no Går till.
      root = { kind: "manufacturing_order", manufacturingOrderId: id, goesTo: goesToOf(world.peggings.get(head.articleId), id).goesTo };
      level = nextStructureLevel(demandsByOrder.get(id) ?? [], expanded);
    } else {
      const id = query.salesOrderId!;
      const loaded = await loadDeliveryOutlooks([id]);
      const entry = loaded.entries.get(id);
      if (!entry) throw new SalesOrderNotFoundError(id);
      const rows: StructureRootRow[] = entry.rows.map((row) => {
        const allocated = row.allocations.flatMap((a) => (a.kind === "manufacturing_order" && a.documentId ? [a.documentId] : []));
        const pegging = loaded.world?.peggings.get(row.articleId);
        const article = loaded.world?.overviews.get(row.articleId)?.article;
        return {
          row,
          manufacturable: loaded.articleTypeOfRow.get(row.salesOrderRowId) === "manufactured",
          // A configured row's linked TOs are all its own (S19); an ordinary
          // row asks moveCandidates on the pegging its allocations came from.
          exclusiveOrderIds: row.configured
            ? new Set(allocated)
            : pegging && article
              ? exclusiveOrderIds(pegging, article, (d) => d.id === `so:${row.salesOrderRowId}`)
              : new Set<string>(),
        };
      });
      root = {
        kind: "sales_order",
        salesOrderId: id,
        orderNumber: entry.order.orderNumber,
        customerName: entry.order.customerName,
        outlook: entry.outlook,
        rows,
      };
      // The rows' TOs (depth 1) are the batch behind Halvfabrikat sent.
      const first = [
        ...new Set(entry.rows.flatMap((r) => r.allocations.flatMap((a) => (a.kind === "manufacturing_order" && a.documentId ? [a.documentId] : [])))),
      ];
      level = first;
      known = loaded.levelWorlds;
      if (loaded.allocatedWorld && first.length > 0) {
        addLevel(first, loaded.allocatedWorld);
        level = nextStructureLevel(first.flatMap((x) => demandsByOrder.get(x) ?? []), expanded);
        depth = 2;
      }
    }
    await descend(level, depth, undefined, known);

    const plans = await loadOrderPlans([...expanded]);
    for (const [id, facts] of orders) facts.plan = plans.summaries.get(id) ?? null;
    const stamped = plans.operations.length > 0 ? await repo.stampedOperationIds() : new Set<string>();
    let workCenters: ReadonlyMap<string, PlanWorkCenter> = plans.world?.workCenters ?? new Map<string, PlanWorkCenter>();
    // withMaterials (TO-översikten, the user's choice 2026-12-06: every
    // row): ALL material rows of the tree's TOs in ONE query, and the
    // operations of the TOs that are not open (the capacity load above reads
    // only open orders) in one more — never per node.
    let extras: Pick<StructureInput, "materialRowsByOrder" | "closedOperations"> = {};
    if (query.withMaterials === true) {
      const ids = [...expanded];
      const closedIds = ids.filter((id) => !OPEN_MO_STATUSES.has(orders.get(id)?.orderStatus ?? ""));
      const [materialRowsByOrder, closed] = await Promise.all([repo.structureMaterialRows(ids), repo.structureClosedOperations(closedIds)]);
      extras = { materialRowsByOrder, closedOperations: closed.operations };
      if (closed.workCenters.length > 0) {
        const merged = new Map(workCenters);
        for (const wc of closed.workCenters) if (!merged.has(wc.workCenterId)) merged.set(wc.workCenterId, wc);
        workCenters = merged;
      }
    }
    const input: Omit<StructureInput, "offDays"> = {
      today,
      root,
      demandsByOrder,
      orders,
      operations: plans.operations,
      workCenters,
      stamped,
      ...extras,
    };
    // The axis' days off: the capacity load's full-day holidays reach the
    // plan horizon. Only a tree without any open TO, or one whose axis ends
    // beyond the horizon, reads the holidays for its own axis.
    const tree = buildStructureTree({ ...input, offDays: plans.world?.offDays ?? new Set<string>() });
    if (plans.world && tree.axis.to <= plans.horizonTo) return tree;
    return buildStructureTree({ ...input, offDays: new Set(await repo.fullDayHolidaysBetween(tree.axis.from, tree.axis.to)) });
  }

  // --- Planera om strukturen (planeringsverktyget etapp 5) ----------------
  // What the preview and the write share, writing nothing (structure-replan.ts
  // owns the rules, planStructure the placing — Planera's engine, one TO at
  // a time, children before parents):
  //   1. the tree from the top with Strukturvyn's own loader (one pegParents
  //      per TO level), every read through `dbc`;
  //   2. the choice (replanSelection: the default, or includeOrderIds);
  //   3. with `lock`: the chosen TOs' operations FOR UPDATE in id order —
  //      never the order row (the caller holds the production_plan lock);
  //   4. the plan world and the stamps, read AFTER the locks;
  //   5. planStructure;
  //   6. the färdigdatum in memory: the top's new one, and with
  //      moveComponentDueDates each chosen halvfabrikat's NEW klar-dag (the
  //      reservation's rule: a TO it creates is due the day it is ready) —
  //      then planStructure once more with those dates, so Sen and the
  //      warnings are counted on them (the placing never reads a due date:
  //      the days are the same);
  //   7. the answer.
  // `dbc` undefined = outside a transaction (the preview). Throws, in this
  // order: unknown top (404), a top that is not open (409
  // invalid-status-transition), an includeOrderIds that may not be chosen
  // (409 replan-structure-changed with the answer for the valid part).
  type ReplanRequest = { dueDate: string | null; moveComponentDueDates: boolean; includeOrderIds?: string[] };
  async function prepareReplanStructure(dbc: Tx | undefined, topId: string, input: ReplanRequest, opts: { lock: boolean }) {
    // "delas med": the other demands a halvfabrikat-TO covers, per place in
    // the tree (parent|child) — Går till of the TO in the pegging its parent
    // was pegged with.
    const sharedByLink = new Map<string, string[]>();
    const levels = structureLevels((ids, world) => {
      for (const parentId of ids) {
        for (const { pegging, demand } of parentDemands(world, parentId)) {
          for (const a of demand.allocations) {
            const supply = supplyOf(pegging, a);
            const childId = supply.kind === "manufacturing_order" ? (supply.row?.documentId ?? null) : null;
            if (childId === null || sharedByLink.has(`${parentId}|${childId}`)) continue;
            const others = goesToOf(pegging, childId)
              .goesTo.filter((g) => g.documentId !== parentId)
              .map((g) => g.documentNumber ?? "lagret");
            sharedByLink.set(`${parentId}|${childId}`, [...new Set(others)]);
          }
        }
      }
    });
    const topWorld = await pegParents([topId], {}, dbc);
    const head = topWorld.heads.find((h) => h.id === topId);
    if (!head) throw new ManufacturingOrderNotFoundError(topId);
    if (!OPEN_MO_STATUSES.has(head.status)) throw new InvalidStatusTransitionError(head.orderNumber, head.status);
    levels.addLevel([topId], topWorld);
    await levels.descend(nextStructureLevel(levels.demandsByOrder.get(topId) ?? [], levels.expanded), 1, dbc);

    const tree = replanTree(topId, levels.orders, levels.demandsByOrder);
    const selection = replanSelection(tree, input.includeOrderIds);
    const chosenIds = tree.map((n) => n.manufacturingOrderId).filter((id) => selection.included.has(id));
    if (opts.lock && dbc) await repo.lockOrdersOperations(dbc, [...chosenIds].sort());
    const world = await loadPlanWorld(dbc);
    const stamped = await repo.stampedOperationIds(dbc);

    // The färdigdatum that would be written — only where it changes.
    const dueDates = new Map<string, { before: string | null; after: string; late: boolean }>();
    if (input.dueDate !== null && input.dueDate !== head.dueDate) {
      dueDates.set(topId, { before: head.dueDate, after: input.dueDate, late: false });
    }
    const ordersWithDates = () =>
      replanOrders(tree, selection.included, levels.demandsByOrder, (id) => {
        const due = dueDates.get(id);
        return due ? due.after : (levels.orders.get(id)?.dueDate ?? null);
      });
    let plan = planStructure(world, stamped, ordersWithDates());
    if (input.moveComponentDueDates) {
      for (const node of tree) {
        const id = node.manufacturingOrderId;
        const finish = plan.finishOf.get(id) ?? null;
        // A TO beyond the horizon has no klar-dag: its date is left alone.
        if (id === topId || !selection.included.has(id) || finish === null || finish === node.dueDate) continue;
        dueDates.set(id, { before: node.dueDate, after: finish, late: false });
      }
      plan = planStructure(world, stamped, ordersWithDates());
    }
    const result = replanStructureOutcome({
      tree,
      included: selection.included,
      sharedWith: new Map(
        tree.flatMap((n) =>
          n.parentOrderId === null ? [] : [[n.manufacturingOrderId, sharedByLink.get(`${n.parentOrderId}|${n.manufacturingOrderId}`) ?? []] as const]
        )
      ),
      dueDates,
      world,
      capacity: world.capacity,
      stamped,
      plan,
      notes: selection.capped
        ? [`Fler än ${REPLAN_MAX_INCLUDED} halvfabrikat kan inte planeras om på en gång — resten är inte valda`]
        : [],
    });
    if (!selection.valid) throw new ReplanStructureChangedError(result);
    return { head, plan, dueDates, result };
  }
  // The färdigdatum changed between the read and the order rows' lock: the
  // write is rolled back and answered with a preview read again.
  class ReplanDueDateRace {
    constructor(public manufacturingOrderId: string) {}
  }

  // --- Skapa saknade halvfabrikat (pegging #9, etapp 3) -------------------
  // The preview for one parent, computed from a fixed number of loads: the
  // parent pegged (pegParents, one batch) → the articles its uncovered
  // manufactured needs can reach through the demand BOM (one edge load, one
  // phantom load, the walk in memory) → their overviews in ONE batch (the
  // closing balances the netting starts from) → their configurator modes,
  // lead-time rules and routings in one load each → the holidays over the
  // window → planMissingComponents (missing-components.ts owns the rules).
  // `dbc`: the create recomputes it under the plan lock in its transaction.
  // null = no such TO; a closed/done/cancelled parent gives an empty preview.
  // `buy` (Skapa det som saknas on the TO card): the purchased shortages are
  // bought instead of noted, and the walk's articles, lead-time context and
  // today come back for the preview's purchase and lego lines.
  type MissingComputed = {
    head: CoverageParentsLoad["orders"][number];
    open: boolean;
    preview: MissingComponentsPreview;
    today: string;
    articles: ReadonlyMap<string, MissingArticle>;
    // The walk's lead-time rules (null when nothing was short).
    lead: LeadTimeContext | null;
  };
  const EMPTY_MISSING: MissingComponentsPreview = { orders: [], notes: [], purchases: [], stockShortages: [] };
  async function computeMissingComponents(parentId: string, dbc?: Tx, opts: { buy?: boolean } = {}): Promise<MissingComputed | null> {
    const world = await pegParents([parentId], {}, dbc);
    const parent = world.parents.find((p) => p.id === parentId);
    if (!parent) {
      const [head] = (await repo.coverageParents([parentId], dbc)).orders;
      if (!head) return null;
      return { head, open: false, preview: EMPTY_MISSING, today: world.today, articles: new Map(), lead: null };
    }
    const today = world.today;
    const needs = parentDemands(world, parent.id).map(({ articleId, demand }) => ({ articleId, needDate: demand.date, uncovered: demand.uncovered }));
    // Every article the parent is short of — a purchased one gets its note
    // (level 1 is read from `articles` too) — and the manufactured ones the
    // tree grows from.
    const shortIds = [...new Set(needs.filter((n) => n.uncovered > 0).map((n) => n.articleId))];
    const seeds = shortIds.filter((id) => world.overviews.get(id)?.article.type === "manufactured");
    const empty: MissingComputed = { head: parent, open: true, preview: EMPTY_MISSING, today, articles: new Map(), lead: null };
    if (shortIds.length === 0) return empty;

    // The demand BOM and the phantoms (one load each), then every article
    // the tree can reach from the seeds — phantoms dissolved, cycle guard,
    // the same depth bound as the planner.
    const [bomEdges, phantomIdList] = await loadAll(!!dbc, [() => repo.loadBomEdges(dbc), () => repo.phantomArticleIds(dbc)]);
    const bomIndex = buildBomIndex(bomEdges);
    const phantomIds = new Set(phantomIdList);
    const reachable = new Set<string>(shortIds);
    let frontier = seeds.map((id) => ({ id, path: new Set([parent.articleId, id]) }));
    for (let level = 2; frontier.length > 0 && level <= MISSING_MAX_DEPTH; level++) {
      const next: typeof frontier = [];
      for (const f of frontier) {
        for (const childId of explodeFromIndex(bomIndex, phantomIds, f.id, 1).keys()) {
          if (f.path.has(childId)) continue;
          reachable.add(childId);
          next.push({ id: childId, path: new Set([...f.path, childId]) });
        }
      }
      frontier = next;
    }
    const missingOverviews = [...reachable].filter((id) => !world.overviews.has(id));
    const extra = missingOverviews.length > 0 ? await loadOverviewInputs(missingOverviews, dbc) : new Map<string, ArticleOverviewInput>();
    const overviews = new Map<string, ArticleOverview>(world.overviews);
    for (const [id, input] of extra) overviews.set(id, buildArticleOverview(input));
    const ids = [...reachable].filter((id) => overviews.has(id));
    const [modes, dating] = await loadAll(!!dbc, [
      () => repo.deliveryCheckArticles(ids, dbc),
      () => leadTimeInputsFor({ orderIds: [], articleIds: ids }, dbc),
    ]);
    const modeOf = new Map(modes.map((a) => [a.articleId, a.configuratorMode]));
    const stockControlledOf = new Map(modes.map((a) => [a.articleId, a.stockControlled]));
    const routed = new Set(dating.routings.map((r) => r.articleId));
    const articles = new Map<string, MissingArticle>(
      ids.map((id) => {
        const o = overviews.get(id)!;
        return [
          id,
          {
            articleId: id,
            articleNumber: o.article.articleNumber,
            name: o.article.name,
            type: o.article.type,
            unitCode: o.article.unitCode,
            orderQuantity: o.article.orderQuantity,
            rounding: o.article.rounding,
            closingBalance: firmClosingBalance(o),
            active: o.article.active,
            stockControlled: stockControlledOf.get(id) ?? false,
            configuratorMode: modeOf.get(id) ?? null,
            hasRouting: routed.has(id),
          },
        ];
      })
    );
    // The holidays the suggestions and the new starts can reach: the
    // dueDateOffDays window over the needs, with the longest lead time the
    // dating window allows (60 working days plus the largest Ledtid field).
    const needDates = needs.flatMap((n) => (n.needDate ? [n.needDate] : []));
    const maxField = Math.max(0, ...[...dating.articleLeadTimes.values()].map((d) => d ?? 0));
    const from = needDates.length > 0 ? [holidayLookbackStart(needDates.reduce((a, b) => (a < b ? a : b))), today].sort()[0]! : today;
    const floorEnd = addDays(today, 2 * (60 + maxField) + 14);
    const maxNeed = needDates.length > 0 ? needDates.reduce((a, b) => (a > b ? a : b)) : today;
    const offDays = new Set(await repo.fullDayHolidaysBetween(from, maxNeed > floorEnd ? maxNeed : floorEnd, dbc));
    const preview = planMissingComponents({
      parent: { articleId: parent.articleId, articleNumber: parent.articleNumber },
      today,
      offDays,
      needs,
      articles,
      bomIndex,
      phantomIds,
      leadDaysFor: dating.context.leadDaysFor,
      buy: opts.buy,
    });
    return { head: parent, open: true, preview, today, articles, lead: dating.context };
  }

  // Förslag på resurs for one TO (the TO card): the whole open load is read
  // once (the book needs it), the förslag computed for this order only. The
  // manufacturing service asks only when one of the order's operations
  // could get one.
  async function operationResourceSuggestions(manufacturingOrderId: string): Promise<Map<string, OperationResourceSuggestion>> {
    const world = await loadPlanWorld(undefined, { resources: true });
    const list = resourceSuggestions(world, new Set([manufacturingOrderId]));
    return new Map(list.map((s) => [s.moOperationId, operationSuggestionOf(s)]));
  }

  // Promise.all, or one load at a time: a transaction has one connection,
  // which cannot run statements concurrently.
  async function loadAll<T extends readonly unknown[] | []>(
    sequential: boolean,
    thunks: { [K in keyof T]: () => Promise<T[K]> }
  ): Promise<T> {
    const list = thunks as readonly (() => Promise<unknown>)[];
    if (!sequential) return (await Promise.all(list.map((load) => load()))) as unknown as T;
    const out: unknown[] = [];
    for (const load of list) out.push(await load());
    return out as unknown as T;
  }

  // Leveranstidskontroll — the earliest ship/delivery date for a set of
  // rows from stock, open orders, material lead times and free capacity.
  // The pure rules are in delivery-time-check.ts; this loads the rows. With
  // `dbc` every read is bound to the reservation's transaction (the
  // configurator's derivation is a plain committed read, like
  // prepareCreate's); `action: "reserve"` also requires a confirmed order.
  // Alternativa resurser (#15): both runs on the same loaded input — with
  // only the ordinarie and with the alternatives (runDeliveryTimeChecks);
  // deliveryTimeAnswer composes what the caller shows or reserves.
  async function runDeliveryTimeCheck(
    request: DeliveryTimeCheckRequest,
    opts: { dbc?: Tx; action: "check" | "reserve" } = { action: "check" }
  ): Promise<{ runs: DeliveryTimeRuns; order: { id: string; orderNumber: string } | null; context: DeliveryCheckContext }> {
    const dbc = opts.dbc;
    const today = todayFn();
    let customerId = request.customerId ?? null;
    let checkedOrder: { id: string; orderNumber: string } | null = null;
    // Skapa det som saknas reads the checked order's status and promised date.
    let checkedOrderInfo: { status: string; expectedDeliveryDate: string | null } | null = null;
    const ownDateRowKeys = new Set<string>();
    // coverage: an order row's linked TOs (a configured row's own TOs are
    // netted by uncoveredConfiguredQuantity below — the one implementation
    // behovsberäkningen uses — so a row that already has its TO is never
    // made twice; an ordinary row's linked TO is supply in the overview).
    type RequestRow = {
      key: string;
      articleId: string;
      quantity: number;
      selection: ConfiguratorSelection | null;
      // A saved order row's key: its stored choices must still resolve to
      // it (null for the form's rows, which are evaluated as typed).
      storedKey?: string | null;
      // Håller / Håller inte: the date the row is answered against.
      promisedDate?: string;
      // Kundens önskade datum (Önskat leveransdatum, etapp 3).
      requestedDate?: string;
      coverage?: {
        quantityOrdered: number;
        quantityDelivered: number;
        linkedOrders: { id: string; orderNumber: string; status: string; quantity: number; received: number; dueDate: string | null }[];
      };
    };
    let requestRows: RequestRow[] = (request.rows ?? []).map((r, i) => ({
      key: String(i),
      articleId: r.articleId,
      quantity: r.quantity,
      selection: r.configuration ? r.configuration.selection : null,
      promisedDate: r.promisedDate ?? request.promisedDate,
      requestedDate: r.requestedDate ?? request.requestedDate,
    }));
    if (request.salesOrderId) {
      const order = await repo.deliveryCheckOrder(request.salesOrderId, dbc);
      if (!order) throw new SalesOrderNotFoundError(request.salesOrderId);
      if (!OPEN_SALES_ORDER_STATUSES.has(order.status)) throw new SalesOrderNotOpenError(order.status);
      if (opts.action === "reserve" && !RESERVABLE_SALES_ORDER_STATUSES.has(order.status)) {
        throw new SalesOrderNotOpenError(order.status, "reserve");
      }
      checkedOrder = { id: order.id, orderNumber: order.orderNumber };
      checkedOrderInfo = { status: order.status, expectedDeliveryDate: order.expectedDeliveryDate };
      customerId ??= order.customerId;
      for (const r of order.rows) if (r.expectedDeliveryDate) ownDateRowKeys.add(r.rowId);
      if (!request.rows) {
        requestRows = order.rows
          .filter((r) => r.rest > 0)
          .map((r) => ({
            key: r.rowId,
            articleId: r.articleId,
            quantity: r.rest,
            selection: r.configuration ? selectionFromEntries(r.configuration.selection) : null,
            storedKey: r.configuration?.key ?? null,
            coverage: { quantityOrdered: r.quantityOrdered, quantityDelivered: r.quantityDelivered, linkedOrders: r.linkedOrders },
            // The row's effective date (its own, else the order's) — the
            // date Leveransläget promises (salesRowDeliveryDate).
            promisedDate: r.expectedDeliveryDate ?? order.expectedDeliveryDate ?? undefined,
            // The row's own wish, else the order's (null = follows it).
            requestedDate: r.requestedDeliveryDate ?? order.requestedDeliveryDate ?? undefined,
          }));
      }
    }

    const promisedByKey = new Map(requestRows.flatMap((r) => (r.promisedDate ? [[r.key, r.promisedDate] as const] : [])));
    const requestedByKey = new Map(requestRows.flatMap((r) => (r.requestedDate ? [[r.key, r.requestedDate] as const] : [])));
    const rowArticles = new Map(
      (await repo.deliveryCheckArticles([...new Set(requestRows.map((r) => r.articleId))], dbc)).map((a) => [a.articleId, a])
    );
    // Configured rows: derived structure, or an existing variant as a
    // plain article. The check never creates a variant.
    const dtcRows: DtcRowInput[] = [];
    // A configured row's operations with the template routing row behind
    // them (base operations) — their alternatives are loaded with the tree's.
    const configuredOperations: { op: DtcOperation; routingOperationId: string | null }[] = [];
    for (const r of requestRows) {
      const a = rowArticles.get(r.articleId);
      if (!a) throw new ArticleNotFoundError(r.articleId);
      if (a.configuratorMode === null) {
        if (r.selection) throw new ConfigurationNotAllowedError(a.articleNumber);
        dtcRows.push({ key: r.key, articleId: r.articleId, quantity: r.quantity });
        continue;
      }
      if (!r.selection) throw new ConfigurationRequiredError(a.articleNumber);
      if (!deps.configuredStructure) throw new Error("ConfiguredStructureReader not wired");
      // The batch: what the row's linked TOs do not already make, rounded
      // up to the article's step like an ordinary row's shortage — and the
      // structure is derived at THAT quantity, since the TO (prepareCreate
      // rounds the same way) carries the material totals for it.
      const uncovered = r.coverage
        ? uncoveredConfiguredQuantity({
            quantityOrdered: r.coverage.quantityOrdered,
            quantityDelivered: r.coverage.quantityDelivered,
            linkedOrders: r.coverage.linkedOrders,
          })
        : r.quantity;
      const batchQuantity = uncovered > 0 ? roundUpToMultiple(uncovered, a.rounding) : 0;
      const covered = {
        quantity: Math.max(0, Number((r.quantity - uncovered).toFixed(4))),
        orders: (r.coverage?.linkedOrders ?? []).map((o) => ({
          manufacturingOrderId: o.id,
          orderNumber: o.orderNumber,
          quantity: o.quantity,
          dueDate: o.dueDate,
          done: o.status === "done" || o.status === "closed",
        })),
      };
      const s = await deps.configuredStructure(r.articleId, r.selection, batchQuantity > 0 ? batchQuantity : r.quantity, {
        withCost: false,
        allowVariants: true,
      });
      if (!s.valid) {
        dtcRows.push({ key: r.key, articleId: r.articleId, quantity: r.quantity, error: s.errors[0] ?? "Konfigurationen är inte giltig" });
        continue;
      }
      if (r.storedKey && s.key !== r.storedKey) {
        dtcRows.push({ key: r.key, articleId: r.articleId, quantity: r.quantity, error: TEMPLATE_CHANGED_MESSAGE });
        continue;
      }
      const variantId = a.configuratorMode === "variants" && s.key ? await repo.findVariantByKey(r.articleId, s.key, dbc) : null;
      if (variantId) {
        dtcRows.push({ key: r.key, articleId: variantId, quantity: r.quantity });
        continue;
      }
      const operations: DtcOperation[] = [];
      if (batchQuantity > 0) {
        for (const o of s.operations) {
          const op: DtcOperation = {
            sequenceNo: o.sequenceNo,
            workCenterId: o.workCenterId,
            description: o.description,
            setupTime: Number(o.setupTime),
            runTimePerUnit: Number(o.runTimePerUnit),
          };
          operations.push(op);
          configuredOperations.push({ op, routingOperationId: o.routingOperationId });
        }
      }
      dtcRows.push({
        key: r.key,
        articleId: r.articleId,
        quantity: r.quantity,
        structure: {
          quantity: batchQuantity,
          operations,
          materials: batchQuantity > 0 ? s.materials.map((m) => ({ articleId: m.componentArticleId, quantity: m.totalQuantity })) : [],
          covered,
        },
      });
    }

    // The whole tree: every article reachable through the BOM (phantoms
    // included) from the rows and the configured rows' material.
    const bomEdges = await repo.loadBomEdges(dbc);
    const childrenOf = new Map<string, string[]>();
    for (const e of bomEdges) childrenOf.set(e.parentArticleId, [...(childrenOf.get(e.parentArticleId) ?? []), e.componentArticleId]);
    const treeIds = new Set<string>();
    const queue = dtcRows.flatMap((r) => (r.structure ? r.structure.materials.map((m) => m.articleId) : [r.articleId]));
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (treeIds.has(id)) continue;
      treeIds.add(id);
      queue.push(...(childrenOf.get(id) ?? []));
    }
    for (const r of dtcRows) treeIds.add(r.articleId);
    const ids = [...treeIds];

    const horizonTo = addDays(today, PLAN_HORIZON_WEEKS * 7 + 14);
    // Sequential inside a transaction (one connection, no concurrent
    // statements on it); parallel on the plain db as before.
    const [treeArticles, routingRows, leadTimes, capacity, suppliers, delivery, customerFields] = await loadAll(dbc !== undefined, [
      () => repo.deliveryCheckArticles(ids, dbc),
      () => repo.routingsForArticles(ids, dbc),
      () => repo.workCenterLeadTimes(dbc),
      () => repo.loadCapacityInput(addDays(today, -7), horizonTo, dbc),
      () => repo.primarySuppliersForArticles(ids, dbc),
      () => repo.deliveryContext({ from: addDays(today, -200), to: horizonTo }, dbc),
      () => (customerId ? repo.customerDeliveryFields(customerId, dbc) : Promise.resolve(null)),
    ]);
    if (customerId && !customerFields) throw new CustomerNotFoundError(customerId);
    const customerSettings = customerFields ? effectiveDeliverySettings(customerFields, "customer", delivery.defaults) : null;

    const articles = new Map<string, DtcArticle>(
      treeArticles.map((a) => [
        a.articleId,
        {
          articleId: a.articleId,
          articleNumber: a.articleNumber,
          name: a.name,
          type: a.type,
          rounding: a.rounding,
          orderQuantity: a.orderQuantity,
          stockControlled: a.stockControlled,
        },
      ])
    );
    // Overviews (on ship dates) for everything with a pool — not the
    // configured templates themselves. One batch load for the whole tree.
    const overviews = new Map<string, { onHand: number; rows: ArticleOverview["rows"] }>();
    const configuredTemplates = new Set(dtcRows.filter((r) => r.structure).map((r) => r.articleId));
    const poolIds = treeArticles
      .filter((a) => !(a.type === "service" || a.isPhantom || configuredTemplates.has(a.articleId)))
      .map((a) => a.articleId);
    for (const [articleId, input] of await loadOverviewInputs(poolIds, dbc)) {
      const overview = buildArticleOverview(input);
      overviews.set(articleId, { onHand: overview.onHand, rows: overview.rows });
    }
    // Alternativa resurser (#15): the routing rows' alternatives as the TO's
    // snapshot would take them, times resolved against the operation's own
    // (the alternative's, else the operation's) — for the tree's routings
    // and a configured row's base operations still on the row's ordinarie.
    const alternativeRows = await repo.routingAlternatives(
      [...new Set([...routingRows.map((r) => r.id), ...configuredOperations.flatMap((c) => (c.routingOperationId ? [c.routingOperationId] : []))])],
      dbc
    );
    const alternativesOf = new Map<string, typeof alternativeRows>();
    for (const a of alternativeRows) alternativesOf.set(a.routingOperationId, [...(alternativesOf.get(a.routingOperationId) ?? []), a]);
    const resolvedAlternatives = (routingOperationId: string | null, op: Omit<DtcOperation, "alternatives">) =>
      (routingOperationId ? (alternativesOf.get(routingOperationId) ?? []) : [])
        .filter((a) => a.ordinaryWorkCenterId === op.workCenterId)
        .map((a) => ({
          workCenterId: a.workCenterId,
          setupTime: a.setupTime ?? op.setupTime,
          runTimePerUnit: a.runTimePerUnit ?? op.runTimePerUnit,
        }));
    for (const c of configuredOperations) c.op.alternatives = resolvedAlternatives(c.routingOperationId, c.op);
    const routings = new Map<string, DtcOperation[]>();
    for (const r of routingRows) {
      const op = { sequenceNo: r.sequenceNo, workCenterId: r.workCenterId, description: r.description, setupTime: r.setupTime, runTimePerUnit: r.runTimePerUnit };
      routings.set(r.articleId, [...(routings.get(r.articleId) ?? []), { ...op, alternatives: resolvedAlternatives(r.id, op) }]);
    }
    const leadTimeOf = new Map(leadTimes.map((l) => [l.workCenterId, l.leadTimeDays]));
    const workCenters = new Map<string, DtcWorkCenter>(
      capacity.workCenters.map((w) => [
        w.workCenterId,
        {
          workCenterId: w.workCenterId,
          code: w.code,
          name: w.name,
          type: w.type,
          weekScheduleId: w.weekScheduleId,
          hoursPerDay: w.hoursPerDay,
          capacityFactor: w.capacityFactor,
          leadTimeDays: leadTimeOf.get(w.workCenterId) ?? null,
          // Lego counts Ledtid + Kötid in the book (#18, S6) — the resource's
          // own Kötid; Standardkötiden is the chain's (queueDays below).
          queueTimeDays: w.queueTimeDays ?? null,
          // Valregeln never tries an inactive alternative.
          active: w.active,
        },
      ])
    );

    const runs = runDeliveryTimeChecks({
      today,
      offDays: delivery.offDays,
      articles,
      overviews,
      excludeSalesOrderId: request.salesOrderId ?? null,
      bomEdges,
      phantomIds: new Set(treeArticles.filter((a) => a.isPhantom).map((a) => a.articleId)),
      routings,
      workCenters,
      schedule: { weekScheduleDays: capacity.weekScheduleDays, daySchedules: capacity.daySchedules, holidays: capacity.holidays },
      existingOperations: capacity.operations,
      // Standardkötid as THIS run's load read it (loadCapacityInput reads
      // loadLeadTimeDefaults through the same `dbc`): in the reservation
      // that is inside the transaction, under the production_plan lock, so
      // the check redone there counts the queue the TOs are planned with —
      // and a setting changed since the client's check shows as another date.
      queueDays: capacity.queueDays ?? 0,
      suppliers: new Map(
        suppliers.map((s) => [
          s.articleId,
          {
            supplierId: s.supplierId,
            supplierName: s.supplierName,
            leadTimeDays: s.leadTimeDays,
            settings: effectiveDeliverySettings(s.supplierDelivery ?? NO_PARTNER_SETTINGS, "supplier", delivery.defaults),
          },
        ])
      ),
      customer: customerSettings,
      // Håller / Håller inte: each row with the date it is answered against
      // (the pure check gives a verdict only with a customer).
      rows: dtcRows.map((r) => {
        const promisedDate = promisedByKey.get(r.key);
        const requestedDate = requestedByKey.get(r.key);
        return { ...r, ...(promisedDate ? { promisedDate } : {}), ...(requestedDate ? { requestedDate } : {}) };
      }),
    });
    return {
      runs,
      order: checkedOrder,
      // What Skapa det som saknas builds its preview from — the same load,
      // never a second one (supply.ts).
      context: {
        today,
        orderInfo: checkedOrderInfo,
        articles: new Map(treeArticles.map((a) => [a.articleId, { articleNumber: a.articleNumber, name: a.name }])),
        suppliers: new Map(suppliers.map((s) => [s.articleId, s])),
        delivery,
        routingLego: new Map(routingRows.map((r) => [`${r.articleId}:${r.sequenceNo}`, r.subcontractSupplierId])),
        configuredRowKeys: new Set(dtcRows.filter((r) => r.structure).map((r) => r.key)),
        customer: customerSettings,
        ownDateRowKeys,
      },
    };
  }

  // Ordrarna mot kundens datum (etapp 2, beslut B1 b): the färdigdatum of
  // the batches' TOs (promise-due-dates.ts). A row is planned against its
  // date when the write KEEPS that date — a row's own leveransdatum always,
  // the order's when Sätt orderns leveransdatum is off — and the check says
  // the row holds it (the chosen run's verdict). Undefined = no row is, and
  // every TO gets its readyDate as before. The lead times are read only
  // then, inside the caller's transaction.
  async function promiseDueDatesFor(
    answer: DeliveryTimeAnswer,
    context: DeliveryCheckContext,
    opts: { setDeliveryDate: boolean; lockPlans: boolean; dbc?: Tx }
  ): Promise<Map<string, string> | undefined> {
    const customer = context.customer;
    if (!customer || !answer.promise) return undefined;
    const shipDates = new Map<string, string>();
    for (const row of answer.promise.rows) {
      const kept = !opts.setDeliveryDate || context.ownDateRowKeys.has(row.key);
      if (kept && row.holds) shipDates.set(row.key, shipDateFor(row.date, customer, context.delivery.offDays));
    }
    if (!answer.batches.some((b) => shipDates.has(b.rowKey))) return undefined;
    const lead = await leadTimeInputsFor({ orderIds: [], articleIds: [...new Set(answer.batches.map((b) => b.articleId))] }, opts.dbc);
    return promiseDueDates(answer.batches, {
      shipDates,
      // As the article overview will measure the new TO (moLeadDays over
      // its operations): the field Ledtid (dagar) wins, else the batch's own
      // operations — the minutes the check placed on the resource it chose
      // — plus the Standardkötid, else the Standardledtid.
      leadDaysOf: (b) =>
        manufacturingLeadDays(
          lead.articleLeadTimes.get(b.articleId),
          b.operations.map((o) => ({
            minutes: o.days.reduce((sum, d) => sum + d.minutes, 0),
            resource: lead.context.resourceOf(o.workCenterId),
          })),
          lead.defaults
        ),
      lockPlans: opts.lockPlans,
      today: context.today,
      offDays: context.delivery.offDays,
    });
  }

  // The reservation's TOs — and Skapa det som saknas' (the same batches, the
  // same write): one per batch, children before parents (the check's order),
  // level 1 linked to its KO row (the KO flips to in production, as Skapa
  // TO), the days the check booked written as the plan and, with
  // `lockPlans`, locked so Planera keeps the promised date. The caller holds
  // the production_plan lock and has locked the KO rows.
  async function createBatchOrdersInTx(
    tx: Tx,
    batches: DeliveryTimeAnswer["batches"],
    opts: {
      usesAlternatives: boolean;
      lockPlans: boolean;
      note: string;
      userId: string | null;
      // Ordrarna mot datumet: the färdigdatum per batch key (promiseDueDatesFor);
      // a batch left out gets its readyDate.
      dueDates?: ReadonlyMap<string, string>;
    }
  ) {
    const manufacturingOrders: (ApplyDeliveryTimeResult["manufacturingOrders"][number] & { batchKey: string })[] = [];
    // Each new TO's `created` entry, logged after the commit (never part of the answer).
    const createdAudits = new Map<string, AuditEntry>();
    const warnings: string[] = [];
    for (const batch of batches) {
      const linked = batch.level === 1;
      const dueDate = opts.dueDates?.get(batch.key) ?? batch.readyDate;
      const created = await deps.manufacturing.createManufacturingOrderInTx(
        tx,
        linked
          ? { salesOrderRowId: batch.rowKey, quantity: batch.quantity, dueDate }
          : { articleId: batch.articleId, quantity: batch.quantity, dueDate, note: opts.note },
        opts.userId,
        // By (sequence number, resource): an operation the check put on
        // an alternative is switched to it, Vald för hand, before its
        // days are written (planNewOrderInTx). On the date with
        // alternatives a TO that no longer matches is refused — the
        // engine's plan on the ordinarie would not hold the date.
        {
          plannedDays: batch.operations.map((o) => ({ sequenceNo: o.sequenceNo, workCenterId: o.workCenterId, days: o.days })),
          refuseMismatch: opts.usesAlternatives,
        }
      );
      // The promised days are locked: Planera keeps them until Lås upp
      // (operations without a plan — lego, 0 minutes, beyond the horizon —
      // have nothing to lock). With Vald för hand the resource is locked too.
      if (opts.lockPlans) await repo.lockOrderPlans(tx, created.id);
      // What was actually switched, read back (without alternatives a TO
      // whose operations no longer matched the check was planned on the
      // ordinarie instead).
      const resourceSwitches = opts.usesAlternatives ? await repo.orderResourceSwitches(tx, created.id) : [];
      createdAudits.set(created.orderNumber, created.createdAudit);
      manufacturingOrders.push({
        id: created.id,
        orderNumber: created.orderNumber,
        articleNumber: batch.articleNumber,
        // The TO's own quantity (prepareCreate rounds to the article's
        // step — the check rounds the same way, this is the authority).
        quantity: Number(created.quantity),
        level: batch.level,
        salesOrderRowId: linked ? batch.rowKey : null,
        resourceSwitches,
        batchKey: batch.key,
      });
      warnings.push(...created.releaseWarnings.map((w) => `${created.orderNumber}: ${w}`));
    }
    return { manufacturingOrders, createdAudits, warnings };
  }

  // After the commit: each new TO's `created` and `released` entries.
  async function auditBatchOrders(
    made: { manufacturingOrders: ApplyDeliveryTimeResult["manufacturingOrders"]; createdAudits: Map<string, AuditEntry> },
    userId: string | null
  ) {
    for (const mo of made.manufacturingOrders) {
      const createdAudit = made.createdAudits.get(mo.orderNumber);
      if (createdAudit) await audit.log(createdAudit);
      await audit.log({
        entityType: "manufacturing_order",
        entityId: mo.orderNumber,
        action: "released",
        // The operations the reservation put on an alternative (Vald för hand).
        detail: mo.resourceSwitches.length > 0 ? { resourceSwitches: mo.resourceSwitches.map(switchAuditView) } : undefined,
        userId,
      });
    }
  }

  // Skapa det som saknas: the behovsberäkning's own proposals for the
  // lagerstyrda articles the order is short of — its cache (a lagerstyrd
  // article's proposal is a whole-company number, read as the list shows it).
  async function refillsFor(articleIds: string[]): Promise<Map<string, SupplyRefill[]>> {
    const refills = new Map<string, SupplyRefill[]>();
    const wanted = new Set(articleIds);
    if (wanted.size === 0) return refills;
    for (const row of await computedRequirements(false).rows) {
      if (!wanted.has(row.articleId) || (row.proposalKind !== "purchase" && row.proposalKind !== "manufacture")) continue;
      const kind = row.proposalKind;
      refills.set(
        row.articleId,
        row.proposals.map((p) => ({
          key: p.key,
          kind,
          quantity: p.quantity,
          needDate: p.needDate,
          latestDate: p.latestDate,
          late: p.late,
          reason: p.reason,
        }))
      );
    }
    return refills;
  }

  // Skapa det som saknas: the IO rows the preview's groups become — a bought
  // line at the catalog price for its quantity (0 in another currency than
  // the order's, as Skapa ordrar and the IO card), a lego line on the
  // operation `legoOf` names with the snapshot's kronor prices in the
  // order's currency (legoPriceConverter); a row whose date differs from
  // the order's keeps its own. `legoOf` answers null when the operation is
  // no longer the preview's (another supplier, gone) ⇒ `changed()`.
  function supplyOrderGroupsOf(
    groups: readonly SupplyGroup[],
    rates: ReadonlyMap<string, { currency: string; exchangeRate: number }>,
    suppliers: ReadonlyMap<string, PrimarySupplierWithBreaks>,
    legoOf: (
      line: SupplyLine,
      group: SupplyGroup
    ) => { quantity: number; moOperationId: string; unitPrice: number | null; oneOff: number | null } | null,
    changed: () => Error
  ): SupplyOrderGroup[] {
    return groups.map((group) => {
      const rate = rates.get(group.key);
      if (!rate) throw changed();
      const headerDate = group.target ? group.target.expectedDeliveryDate : group.orderDate;
      const ownDate = (date: string | null) => (date && date !== headerDate ? { expectedDeliveryDate: date } : {});
      const rows: SupplyOrderGroup["rows"] = group.lines.map((line) => {
        if (group.kind === "purchase") {
          const supplier = suppliers.get(line.articleId);
          const price = supplier && supplier.currency === rate.currency ? (resolveSupplierPrice(supplier, line.quantity).price ?? 0) : 0;
          return { articleId: line.articleId, quantity: line.quantity, unitPrice: price, unitId: null, unitFactor: null, ...ownDate(line.deliveryDate) };
        }
        const op = legoOf(line, group);
        if (!op) throw changed();
        const toOrderCurrency = legoPriceConverter(rate);
        return {
          articleId: line.articleId,
          quantity: op.quantity,
          unitPrice: toOrderCurrency(op.unitPrice ?? 0, 4),
          ...(op.oneOff !== null ? { setupPrice: toOrderCurrency(op.oneOff, 2) } : {}),
          moOperationId: op.moOperationId,
          unitId: null,
          unitFactor: null,
          ...ownDate(line.deliveryDate),
        };
      });
      return {
        supplierId: group.supplierId,
        kind: group.kind,
        target: group.target ? { purchaseOrderId: group.target.purchaseOrderId } : null,
        currency: rate.currency,
        exchangeRate: rate.exchangeRate,
        expectedDeliveryDate: group.target ? null : group.orderDate,
        rows,
      };
    });
  }

  // Skapa det som saknas: the rates for the groups going on a new draft (a
  // draft keeps its own) and the bought rows' guard (resolveRowInput) —
  // BEFORE the transaction (no HTTP in it).
  async function prepareSupplyWrite(writer: SupplyPurchaseWriter, groups: readonly SupplyGroup[]) {
    const rates = new Map<string, { currency: string; exchangeRate: number }>();
    for (const group of groups) {
      rates.set(
        group.key,
        group.target ? { currency: group.target.currency, exchangeRate: group.target.exchangeRate } : await writer.supplyRate(group.supplierId)
      );
    }
    await writer.prepareSupplyRows(
      groups.filter((g) => g.kind === "purchase").flatMap((g) => g.lines.map((l) => ({ articleId: l.articleId, quantity: l.quantity, unitPrice: 0 })))
    );
    return rates;
  }

  // Skapa det som saknas on the TO card (etapp 2): the walk in buy mode
  // (computeMissingComponents — the semi-finished TOs, the bought lines, the
  // lagerstyrda shortages), then one load each: the bought articles' primary
  // suppliers, the new TOs' routings, the TO's own pending lego operations
  // and their return dates (legoReturnDates), the delivery context, the
  // drafts and the lego suppliers' names — and, for the dialog, the
  // refills. `dbc`: the write recomputes it under the plan lock.
  async function loadManufacturingSupply(manufacturingOrderId: string, opts: { dbc?: Tx; withRefills?: boolean }) {
    const { dbc } = opts;
    const computed = await computeMissingComponents(manufacturingOrderId, dbc, { buy: true });
    if (!computed) throw new ManufacturingOrderNotFoundError(manufacturingOrderId);
    const { head, preview: plan, today } = computed;
    const purchasedIds = [...new Set(plan.purchases.map((p) => p.articleId))];
    const newArticleIds = [...new Set(plan.orders.map((o) => o.articleId))];
    const [supplierRows, routings, parentOps] = await loadAll(dbc !== undefined, [
      () => repo.primarySuppliersForArticles(purchasedIds, dbc),
      () => repo.routingsForArticles(newArticleIds, dbc),
      () => (computed.open ? repo.pendingLegoOperationsOfOrder(manufacturingOrderId, dbc) : Promise.resolve([])),
    ]);
    const open = parentOps
      .map((op) => ({ ...op, remaining: round4(op.orderQuantity - op.orderedQuantity) }))
      .filter((op) => op.remaining > 0);
    const returns = await legoReturnDates(open, dbc);
    const needDates = [...plan.purchases.map((p) => p.needDate), ...plan.orders.map((o) => o.dueDate)].filter((d): d is string => d !== null);
    const delivery = await repo.deliveryContext(datingWindow([today, ...needDates], new Map()), dbc);
    const legoSupplierIds = [
      ...routings.flatMap((r) => (r.subcontractSupplierId ? [r.subcontractSupplierId] : [])),
      ...open.flatMap((op) => (op.supplierId ? [op.supplierId] : [])),
    ];
    const supplierIds = [...new Set([...supplierRows.map((r) => r.supplierId), ...legoSupplierIds])];
    const [drafts, supplierNames] = await loadAll(dbc !== undefined, [
      () =>
        deps.supplyPurchase
          ? deps.supplyPurchase.supplyDraftTargets(supplierIds, dbc)
          : Promise.resolve(new Map<string, { purchase: SupplyDraft | null; subcontract: SupplyDraft | null }>()),
      () => repo.supplierNames([...new Set(legoSupplierIds)], dbc),
    ]);
    const refills = opts.withRefills ? await refillsFor(plan.stockShortages.map((s) => s.articleId)) : null;
    const suppliers = new Map(supplierRows.map((r) => [r.articleId, r]));
    const lead = computed.lead;
    const preview = buildManufacturingSupplyPreview({
      order: {
        id: head.id,
        orderNumber: head.orderNumber,
        status: head.status,
        articleId: head.articleId,
        articleNumber: head.articleNumber,
        articleName: head.articleName,
      },
      plan,
      today,
      articles: computed.articles,
      suppliers,
      delivery,
      routings,
      lead: {
        resourceOf: (id) => lead?.resourceOf(id) ?? null,
        orderLeadTimeDaysOf: (id) => lead?.orderLeadTimeDaysOf(id) ?? null,
        queueDays: lead?.defaults.queueDays ?? 0,
      },
      parentLego: open.map((op) => {
        const back = returns.get(op.moOperationId);
        return { sequenceNo: op.sequenceNo, supplierId: op.supplierId, quantity: op.remaining, returnDate: back?.date ?? null, late: back?.late ?? false };
      }),
      supplierNames,
      drafts,
      refills,
    });
    return { preview, head, open: computed.open, plan, parentOps: open, suppliers };
  }

  // Skapa det som saknas: the check (reserve mode) and its context, the
  // suppliers' drafts, the lego suppliers' names and — for the dialog — the
  // behovsberäkning's refill proposals (its cache: a lagerstyrd article's
  // proposal is a whole-company number, read as the list shows it).
  async function loadSupply(salesOrderId: string, opts: { dbc?: Tx; withRefills?: boolean; useAlternatives?: boolean }) {
    const { order, runs, context } = await runDeliveryTimeCheck({ salesOrderId }, { dbc: opts.dbc, action: "reserve" });
    const answer = deliveryTimeAnswer(runs, opts.useAlternatives ?? true);
    const legoSupplierIds = answer.batches.flatMap((b) =>
      b.operations.flatMap((o) => {
        if (o.returnDate === undefined) return [];
        const id = context.routingLego.get(`${b.articleId}:${o.sequenceNo}`);
        return id ? [id] : [];
      })
    );
    const supplierIds = [...new Set([...answer.purchases.flatMap((p) => (p.supplierId ? [p.supplierId] : [])), ...legoSupplierIds])];
    const [drafts, supplierNames] = await loadAll(opts.dbc !== undefined, [
      () =>
        deps.supplyPurchase
          ? deps.supplyPurchase.supplyDraftTargets(supplierIds, opts.dbc)
          : Promise.resolve(new Map<string, { purchase: SupplyDraft | null; subcontract: SupplyDraft | null }>()),
      () => repo.supplierNames([...new Set(legoSupplierIds)], opts.dbc),
    ]);
    const refills = opts.withRefills ? await refillsFor(answer.stockShortages.map((s) => s.articleId)) : null;
    const preview = buildSupplyPreview({
      order: {
        id: order!.id,
        orderNumber: order!.orderNumber,
        status: context.orderInfo!.status,
        expectedDeliveryDate: context.orderInfo!.expectedDeliveryDate,
      },
      answer,
      today: context.today,
      articles: context.articles,
      suppliers: context.suppliers,
      delivery: context.delivery,
      routingLego: context.routingLego,
      supplierNames,
      configuredRowKeys: context.configuredRowKeys,
      drafts,
      refills,
    });
    return { preview, answer, context, order: order! };
  }

  const service = {
    // Derived at read time, cached briefly (see REQUIREMENTS_CACHE_MS);
    // filters/paging apply to the cached result and never mutate it.
    async listRequirements(
      query: ListRequirementsQuery
    ): Promise<Paged<RequirementRow> & { computedAt: string }> {
      const entry = computedRequirements(query.refresh);
      let rows = await entry.rows;

      if (!query.showAll) rows = rows.filter((r) => r.proposalQuantity > 0);
      // Configured rows are typed "manufactured" by the calc, so the type
      // filter treats them as such without a special case.
      if (query.type) rows = rows.filter((r) => r.type === query.type);
      if (query.groupId) rows = rows.filter((r) => r.groupId === query.groupId);
      if (query.area) rows = rows.filter((r) => requirementArea(r) === query.area);
      if (query.kind) {
        const lego = query.kind === "lego";
        rows = rows.filter((r) => (r.proposalKind === "subcontract") === lego);
      }
      if (query.search) {
        const term = query.search.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.articleNumber.toLowerCase().includes(term) ||
            r.articleName.toLowerCase().includes(term) ||
            // Konfigurator 4c: a configured row is also found by its KO
            // number and its choices ("Lås B").
            (r.salesOrderNumber?.toLowerCase().includes(term) ?? false) ||
            (r.configurationSummary?.toLowerCase().includes(term) ?? false)
        );
      }
      // Tidsfasade förslag: the horizon filter trims the proposals (and
      // drops rows left without any) BEFORE paging, so total counts what is
      // shown; the sort by latest date is a copy — the cache stays as is.
      if (query.latest) rows = filterByLatest(rows, query.latest, todayFn());
      if (query.sort === "latest") rows = [...rows].sort(compareByLatest);

      return {
        rows: rows.slice(query.offset, query.offset + query.limit),
        total: rows.length,
        computedAt: new Date(entry.at).toISOString(),
      };
    },

    // The CSV export's rows: the same filters, then one line per proposal (a
    // row without proposals — showAll — is one line with `proposal` null).
    // Paging applies to the flattened lines, so the export cap counts them.
    async listRequirementsForExport(query: ListRequirementsQuery): Promise<Paged<RequirementExportRow>> {
      const { rows } = await this.listRequirements({ ...query, offset: 0, limit: Number.MAX_SAFE_INTEGER });
      const lines: RequirementExportRow[] = rows.flatMap((row): RequirementExportRow[] =>
        row.proposals.length === 0 ? [{ ...row, proposal: null }] : row.proposals.map((proposal) => ({ ...row, proposal }))
      );
      return { rows: lines.slice(query.offset, query.offset + query.limit), total: lines.length };
    },

    // Aviseringar (Behöver beställas / Behöver tillverkas): the rows with a
    // proposal, read through the same cache as the list — never a recompute
    // and never a mutation of the cached rows (filter copies).
    async requirementProposals(): Promise<RequirementRow[]> {
      const rows = await computedRequirements(false).rows;
      return rows.filter((r) => r.proposalQuantity > 0);
    },

    // Artikelöversikt (planeringsbild) — one article's open rows in date
    // order with a running balance. Derived at read time like the MRP.
    // `planned` (?planned=true): plus the behovsberäkning's derived demand
    // and the article's own proposals, from the cached run the Behovsberäkning
    // page shows (recomputed only when the cache is stale, like the list).
    async getArticleOverview(articleId: string, opts: { planned?: boolean } = {}): Promise<ArticleOverview> {
      const input = await loadOverviewInput(articleId);
      if (!opts.planned) return buildArticleOverview(input);
      const entry = computedRequirements(false);
      const { rows, derivedByArticle } = await entry.result;
      // The article's own row — not a lego row (keyed per operation) or a
      // configured row (per KO row), which carry the same articleId.
      const row = rows.find((r) => r.articleId === articleId && r.moOperationId === undefined && r.salesOrderRowId === undefined);
      return buildArticleOverview({
        ...input,
        planned: {
          computedAt: new Date(entry.at).toISOString(),
          derived: derivedByArticle.get(articleId) ?? [],
          proposals: row?.proposals ?? [],
          supplierName: row?.proposalKind === "purchase" ? (row.primarySupplier?.supplierName ?? null) : null,
        },
      });
    },

    // The same for a set of articles in one batch (Leveranstidskontroll's
    // tree) — identical to getArticleOverview per article; unknown ids are
    // left out instead of failing the set.
    async getArticleOverviews(articleIds: string[]): Promise<Map<string, ArticleOverview>> {
      const inputs = await loadOverviewInputs(articleIds);
      return new Map([...inputs].map(([articleId, input]) => [articleId, buildArticleOverview(input)]));
    },

    // Prognos (#10): the article's forecast picture — the history window's
    // consumption, the average and one row per horizon month (own quantity,
    // forecast, real demand as the overview dates it, consumed so far,
    // forecast demand). Computed for every article, flagged or not, so the
    // card can show what Prognosstyrd would do; only the flag makes the
    // behovsberäkning and the overview plan for it.
    async getArticleForecast(articleId: string): Promise<ArticleForecast> {
      const raw = await repo.loadArticleOverviewInput(articleId);
      if (!raw) throw new ArticleNotFoundError(articleId);
      const today = todayFn();
      // ONE forecast load, shared with the overview's dating (which would
      // otherwise load it again for a prognosstyrd article).
      const loaded = await loadForecastInputs([articleId], today);
      const input = (await dateOverviewLoads([raw], undefined, loaded))[0]!;
      const article = loaded.articles.get(articleId)!;
      const consumption = loaded.consumption.get(articleId) ?? new Map<ForecastMonth, number>();
      // The overview without forecast rows: the firm rows are what the forecast is consumed by.
      const overview = buildArticleOverview({ ...input, forecast: undefined });
      return {
        forecastControlled: input.article.forecastControlled === true,
        historyMonths: loaded.settings.historyMonths,
        horizonMonths: loaded.settings.horizonMonths,
        average: article.average,
        history: loaded.history.map((month) => ({ month, consumed: consumption.get(month) ?? 0 })),
        months: forecastMonthRows(article, firmDemandsOf(overview.rows), { today, horizon: loaded.horizon }),
      };
    },

    // PUT /articles/:id/forecast: the own quantities for the given months
    // (null removes one), only months in the horizon, one transaction, a
    // händelselogg entry on the article when something changed.
    async updateArticleForecast(articleId: string, input: ArticleForecastUpdateInput, userId: string | null): Promise<ArticleForecast> {
      const [info] = await repo.articleInfoForIds([articleId]);
      if (!info) throw new ArticleNotFoundError(articleId);
      const settings = await repo.forecastSettings();
      const horizon = new Set(horizonMonths(todayFn(), settings.horizonMonths));
      for (const m of input.months) if (!horizon.has(m.month)) throw new ForecastMonthOutsideHorizonError(m.month);
      const { before, after } = await repo.replaceArticleForecasts(articleId, input.months, userId);
      const text = (values: Map<ForecastMonth, number>) =>
        input.months.map((m) => `${m.month}: ${values.has(m.month) ? String(values.get(m.month)) : "—"}`).join(", ");
      if (text(before) !== text(after)) {
        await audit.log({
          entityType: "article",
          entityId: articleId,
          action: "forecast_updated",
          detail: { articleNumber: info.articleNumber, before: text(before), after: text(after) },
          userId,
        });
      }
      return this.getArticleForecast(articleId);
    },

    // ABC-klassning (#10, etapp 2): the whole classification at every read
    // — the settings, the selection and the consumption over the period
    // (consumptionByMonth over every article, the ONE consumption
    // definition shared with the prognos) in three queries, then the pure
    // classifyAbc. The cumulative share needs the total, so the filters of
    // GET /planning/abc and the article register's abcClass are applied to
    // this result in memory, never per row. Nothing is cached: three
    // indexed queries per read, and a standard cost change shows at once.
    async computeAbc(): Promise<AbcList & { byArticle: Map<string, AbcClass> }> {
      const today = todayFn();
      const settings: AbcSettings = await repo.abcSettings();
      const months = historyMonths(today, settings.periodMonths);
      const from = firstDayOf(months[0]!);
      const to = lastDayOf(months[months.length - 1]!);
      const [articles, consumption] = await Promise.all([repo.abcArticles(), repo.consumptionByMonth(null, from, to)]);
      const consumed = new Map<string, number>();
      for (const r of consumption) consumed.set(r.articleId, round4((consumed.get(r.articleId) ?? 0) + r.consumed));
      const classified = classifyAbc(
        articles.map((a) => ({ ...a, consumed: consumed.get(a.articleId) ?? 0 })),
        settings
      );
      return {
        rows: classified.rows,
        total: classified.rows.length,
        summary: classified.summary,
        period: { months: settings.periodMonths, from, to },
        limits: { aPercent: settings.aPercent, bPercent: settings.bPercent },
        byArticle: new Map(classified.rows.map((r) => [r.articleId, r.abcClass])),
      };
    },

    // GET /planning/abc: the list pattern over the classification — search
    // on article number/name, class and type filters, then paging; `total`
    // follows the filters, `summary` is the whole classification's.
    async listAbc(query: ListAbcQuery): Promise<AbcList> {
      const { byArticle: _byArticle, ...computed } = await this.computeAbc();
      let rows = computed.rows;
      if (query.class && query.class.length > 0) {
        const wanted = new Set<AbcClass>(query.class);
        rows = rows.filter((r) => wanted.has(r.abcClass));
      }
      if (query.type) rows = rows.filter((r) => r.type === query.type);
      if (query.search) {
        const term = query.search.toLowerCase();
        rows = rows.filter((r) => r.articleNumber.toLowerCase().includes(term) || r.name.toLowerCase().includes(term));
      }
      // Sortering: after the shares are counted (they depend on the whole
      // set), before the slice. Array.sort is stable, so equal values keep
      // the classification's own order (value descending).
      const choice = parseSort(query.sort);
      if (choice) {
        const sortValue = (r: AbcRow): string | number => r[choice.key as "articleNumber" | "name" | "type" | "consumed" | "abcClass"];
        rows = [...rows].sort((a, b) => {
          const av = sortValue(a);
          const bv = sortValue(b);
          if (av === bv) return 0;
          const dir = choice.desc ? -1 : 1;
          return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av) < String(bv) ? -1 : 1) * dir;
        });
      }
      // `id` for the fetch-on-scroll list (useListRows keys its rows on it).
      return { ...computed, rows: rows.slice(query.offset, query.offset + query.limit).map((r) => ({ ...r, id: r.articleId })), total: rows.length };
    },

    // The article register's and the article card's ABC column: class per
    // selected article (absent = outside the selection — inactive, service,
    // phantom, template). Bound late into the article service in app.ts.
    async abcClassByArticle(): Promise<Map<string, AbcClass>> {
      return (await this.computeAbc()).byArticle;
    },

    // Färdigdatumsförslag for a new TO on the article — one working day
    // before its first firm demand not already covered by stock or open
    // IO/TO (or before the linked KO row's delivery date, if that row is
    // uncovered), today at the earliest. null = no uncovered dated demand.
    // Never before the earliest possible finish: today plus the article's
    // lead time (the field Ledtid (dagar), else the routing for `quantity`,
    // 1 when not given) — below that floor the floor is suggested with
    // `late`.
    async suggestManufacturingDueDate(
      articleId: string,
      opts: { salesOrderRowId?: string; quantity?: number } = {}
    ): Promise<DueDateSuggestion | null> {
      const today = todayFn();
      const { demand, configuredRow } = await firmDemandFor(articleId, today, opts.salesOrderRowId);
      if (!demand) return null;
      const leadDays = await leadDaysForNewOrder(articleId, opts.quantity ?? 1, configuredRow);
      return suggestDueDate(demand, { today, offDays: await dueDateOffDays(demand.date, today, leadDays), leadDays });
    },

    // Leveranstidskontroll — reads only (nothing is booked). With
    // alternatives (#15) the answer is the run with them when it gives an
    // earlier delivery date, with the ordinarie's dates beside it.
    async checkDeliveryTime(request: DeliveryTimeCheckRequest): Promise<DeliveryTimeAnswer> {
      const { runs } = await runDeliveryTimeCheck(request);
      return deliveryTimeAnswer(runs);
    },

    // Reservationen (Skapa tillverkningsordrar för det som saknas): ONE
    // transaction under the production_plan lock — the check is run again
    // with every read bound to the transaction, its delivery date must be
    // the one the client was shown, then a TO per shortage batch (children
    // before parents, planned in exactly the weeks the check booked; level
    // 1 linked to the KO row like Skapa TO, lower levels with a note), and
    // last the KO's Förväntat leveransdatum. Any error rolls everything
    // back — no half trees. Logged after the commit: "released" per TO and
    // delivery_time_applied on the KO.
    async applyDeliveryTime(input: ApplyDeliveryTimeInput, userId: string | null): Promise<ApplyDeliveryTimeResult> {
      const dates = deps.salesOrderDates;
      if (!dates) throw new Error("SalesOrderDateWriter not wired");
      const applied = await repo.transaction(async (tx) => {
        // The lock FIRST, before the check reads: what it sees is what the
        // TOs are planned against (same order as every other plan write).
        await lockProductionPlan(tx);
        const { order, runs, context } = await runDeliveryTimeCheck({ salesOrderId: input.salesOrderId }, { dbc: tx, action: "reserve" });
        // The run in the mode the client chose (useAlternatives, förval
        // true: the alternatives when they give the earlier date) — the
        // same pure composition the check answered with, on what the
        // transaction reads under the lock. A 409 carries the check's own
        // answer so the dialog can show both dates again.
        const result = deliveryTimeAnswer(runs, input.useAlternatives);
        if (result.deliveryDate !== input.deliveryDate || result.shipDate === null) {
          throw new DeliveryTimeChangedError(result.deliveryDate, deliveryTimeAnswer(runs));
        }
        // The client showed N TOs: a different count now (a TO created in
        // between covers a row, a template changed) is a changed outcome too.
        if (input.expectedOrders !== undefined && input.expectedOrders !== result.batches.length) {
          throw new DeliveryTimeChangedError(result.deliveryDate, deliveryTimeAnswer(runs), {
            expected: input.expectedOrders,
            actual: result.batches.length,
          });
        }
        if (result.batches.length === 0) throw new NothingToReserveError();
        const orderNumber = order!.orderNumber;
        // Lock order: advisory → the KO rows (sorted) → the order header.
        // Every row that gets a TO is locked here, before the first create —
        // the create takes the configured row's lock and then the header
        // (markInProduction), so without this a second row would be locked
        // AFTER the header, the reverse of updateRow/replaceRowConfiguration.
        await dates.lockRowsInTx(
          tx,
          result.batches.filter((b) => b.level === 1).map((b) => b.rowKey)
        );
        // Left out (integrations): the date is set and the days locked, as
        // before etapp 2.
        const setDeliveryDate = input.setDeliveryDate ?? true;
        const lockPlans = input.lockPlans ?? true;
        const dueDates = await promiseDueDatesFor(result, context, { setDeliveryDate, lockPlans, dbc: tx });
        const { manufacturingOrders, createdAudits, warnings } = await createBatchOrdersInTx(tx, result.batches, {
          usesAlternatives: result.usesAlternatives,
          lockPlans,
          note: `Skapad från leveranstidskontroll för ${orderNumber}`,
          userId,
          dueDates,
        });
        const dateWrite = setDeliveryDate ? await dates.setExpectedDeliveryDateInTx(tx, input.salesOrderId, input.deliveryDate) : null;
        return {
          orderNumber,
          previousDeliveryDate: dateWrite?.previous ?? null,
          createdAudits,
          lockPlans,
          result: {
            deliveryDate: input.deliveryDate,
            shipDate: result.shipDate,
            deliveryDateSet: setDeliveryDate,
            usesAlternatives: result.usesAlternatives,
            manufacturingOrders: manufacturingOrders.map(({ batchKey: _batchKey, ...mo }) => mo),
            warnings,
          },
        };
      }).catch(async (err: unknown): Promise<never> => {
        if (!(err instanceof ReservedPlanMismatchError)) throw err;
        // Rolled back: a routing edit or a deactivated resource committed
        // between the check under the lock and a TO's snapshot, so the
        // alternative the date rests on is gone. A fresh check (committed
        // state, nothing of ours) is the 409's body, like any changed outcome.
        const { runs } = await runDeliveryTimeCheck({ salesOrderId: input.salesOrderId });
        throw new DeliveryTimeChangedError(deliveryTimeAnswer(runs, input.useAlternatives).deliveryDate, deliveryTimeAnswer(runs));
      });
      // The reservation's TOs cover proposals — the same cache drop as Skapa
      // ordrar, after the commit (review 2026-11-10).
      cache = null;
      await auditBatchOrders({ manufacturingOrders: applied.result.manufacturingOrders, createdAudits: applied.createdAudits }, userId);
      await audit.log({
        entityType: "sales_order",
        entityId: applied.orderNumber,
        action: "delivery_time_applied",
        detail: {
          deliveryDate: applied.result.deliveryDate,
          shipDate: applied.result.shipDate,
          // Ordrarna mot datumet: the order's date kept (the TOs dated
          // from it), the days left unlocked.
          ...(applied.result.deliveryDateSet ? { previousDeliveryDate: applied.previousDeliveryDate } : { deliveryDateKept: true }),
          ...(applied.lockPlans ? {} : { lockPlans: false }),
          manufacturingOrders: applied.result.manufacturingOrders.map((mo) => ({
            orderNumber: mo.orderNumber,
            articleNumber: mo.articleNumber,
            quantity: mo.quantity,
            level: mo.level,
            ...(mo.resourceSwitches.length > 0 ? { resourceSwitches: mo.resourceSwitches.map(switchAuditView) } : {}),
          })),
          ...(applied.result.usesAlternatives ? { usesAlternatives: true } : {}),
          warnings: applied.result.warnings,
        },
        userId,
      });
      return applied.result;
    },

    // Skapa det som saknas (KO → TO → inköp, etapp 1) — GET
    // /sales-orders/:id/supply: what the order is still missing, grouped as
    // the action would make and buy it (supply.ts). Writes nothing.
    async getSalesOrderSupply(salesOrderId: string, query: { withRefills?: boolean; useAlternatives?: boolean } = {}): Promise<SupplyPreview> {
      return (await loadSupply(salesOrderId, query)).preview;
    },

    // POST /sales-orders/:id/supply — ONE transaction, all or nothing:
    // production_plan lock → the preview again under it (= the dialog's
    // `expected`, else 409 supply-changed) → the KO rows → the TOs (the
    // reservation's batches, locked when lockPlans) → the IO rows per
    // supplier (the oldest open draft or a new one; the lego rows on the new
    // TOs' operations) → the KO's Förväntat leveransdatum (setDeliveryDate).
    // The rates are looked up and the bought rows checked BEFORE it (no HTTP
    // in a transaction). Serialized with Skapa ordrar (one at a time per
    // process). The refills of lagerstyrda articles are the behovsberäkning's
    // own proposals, made AFTER the commit through Skapa ordrar.
    async createSupply(salesOrderId: string, input: CreateSupplyInput, userId: string): Promise<CreateSupplyResult> {
      const dates = deps.salesOrderDates;
      const writer = deps.supplyPurchase;
      if (!dates || !writer) throw new Error("Skapa det som saknas is not wired");
      const done = await serializedOrderCreation(async () => {
        // Unlocked: is the dialog's picture still the outcome — and the
        // rates for new drafts, the bought rows' guard (resolveRowInput).
        const before = await loadSupply(salesOrderId, { useAlternatives: input.useAlternatives });
        if (!sameSupplyExpected(before.preview.expected, input.expected)) throw new SupplyChangedError(before.preview);
        // Only the refills of lagerstyrda articles: nothing to write here.
        if (nothingToSupply(before.preview)) {
          if (input.refills.length > 0) return null;
          throw new NothingToSupplyError();
        }
        const rates = await prepareSupplyWrite(writer, before.preview.groups);

        const written = await repo
          .transaction(async (tx) => {
            await lockProductionPlan(tx);
            const locked = await loadSupply(salesOrderId, { dbc: tx, useAlternatives: input.useAlternatives });
            if (!sameSupplyExpected(locked.preview.expected, input.expected)) throw new SupplyChangedError(locked.preview);
            const { answer, preview } = locked;
            const orderNumber = preview.orderNumber;
            // Lock order: advisory → the KO rows (sorted) → … → the order header.
            await dates.lockRowsInTx(
              tx,
              answer.batches.filter((b) => b.level === 1).map((b) => b.rowKey)
            );
            const made = await createBatchOrdersInTx(tx, answer.batches, {
              usesAlternatives: answer.usesAlternatives,
              lockPlans: input.lockPlans,
              note: `Skapad för ${orderNumber} (Skapa det som saknas)`,
              userId,
              dueDates: await promiseDueDatesFor(answer, locked.context, {
                // Only a date that is written replaces the promise.
                setDeliveryDate: input.setDeliveryDate && answer.deliveryDate !== null,
                lockPlans: input.lockPlans,
                dbc: tx,
              }),
            });
            const moByBatch = new Map(made.manufacturingOrders.map((mo) => [mo.batchKey, mo]));
            const legoOps = await repo.legoOperationsOfOrdersInTx(
              tx,
              made.manufacturingOrders.map((mo) => mo.id)
            );
            // Lego: the operation of the TO just made, as snapshotted — its
            // supplier must be the preview's.
            const groups = supplyOrderGroupsOf(
              preview.groups,
              rates,
              locked.context.suppliers,
              (line, group) => {
                const mo = line.batchKey ? moByBatch.get(line.batchKey) : undefined;
                const op = legoOps.find((o) => o.manufacturingOrderId === mo?.id && o.sequenceNo === line.sequenceNo);
                if (!mo || !op || op.supplierId !== group.supplierId) return null;
                return { quantity: mo.quantity, moOperationId: op.moOperationId, unitPrice: op.unitPrice, oneOff: op.oneOff };
              },
              () => new SupplyChangedError(preview)
            );
            const io = await writer.writeSupplyOrdersInTx(tx, groups, userId);
            if (!io.ok) throw new SupplyChangedError(preview);
            const dateWrite =
              input.setDeliveryDate && answer.deliveryDate !== null
                ? await dates.setExpectedDeliveryDateInTx(tx, salesOrderId, answer.deliveryDate)
                : null;
            return { preview, made, io: io.orders, dateWrite };
          })
          .catch(async (err: unknown): Promise<never> => {
            if (!(err instanceof ReservedPlanMismatchError)) throw err;
            // A routing edit between the check under the lock and a TO's
            // snapshot (the reservation's case): a fresh preview is the 409.
            throw new SupplyChangedError((await loadSupply(salesOrderId, { useAlternatives: input.useAlternatives })).preview);
          });
        return written;
      });
      // Lagerstyrda: the behovsberäkning's own proposals, through Skapa
      // ordrar (keys checked against a fresh run; partial success there).
      const makeRefills = () =>
        input.refills.length > 0 ? service.createOrdersFromProposals({ proposals: input.refills }, userId) : Promise.resolve(null);
      if (done === null) {
        const order = await repo.deliveryCheckOrder(salesOrderId);
        return {
          salesOrderId,
          orderNumber: order?.orderNumber ?? "",
          deliveryDate: null,
          manufacturingOrders: [],
          purchaseOrders: [],
          warnings: [],
          refill: await makeRefills(),
        };
      }
      // The new orders cover proposals — after the commit, like Skapa ordrar.
      cache = null;
      const manufacturingOrders = done.made.manufacturingOrders.map(({ batchKey: _batchKey, ...mo }) => mo);
      await auditBatchOrders({ manufacturingOrders, createdAudits: done.made.createdAudits }, userId);
      await writer.auditSupplyOrders(done.io, userId);
      const nameOf = new Map(done.preview.groups.map((g) => [g.supplierId, g.supplierName]));
      const purchaseOrders = done.io.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        supplierId: o.supplierId,
        supplierName: nameOf.get(o.supplierId) ?? "",
        kind: o.kind,
        created: o.created,
        rowCount: o.rows.length,
      }));
      await audit.log({
        entityType: "sales_order",
        entityId: done.preview.orderNumber,
        action: "supply_created",
        detail: {
          manufacturingOrders: manufacturingOrders.map((mo) => mo.orderNumber).join(", "),
          purchaseOrders: purchaseOrders.map((o) => o.orderNumber).join(", "),
          ...(done.dateWrite ? { deliveryDate: done.preview.deliveryDate, previousDeliveryDate: done.dateWrite.previous } : {}),
          ...(input.lockPlans ? {} : { lockPlans: false }),
          warnings: done.made.warnings,
        },
        userId,
      });
      const refill = await makeRefills();
      return {
        salesOrderId,
        orderNumber: done.preview.orderNumber,
        deliveryDate: done.dateWrite ? done.preview.deliveryDate : null,
        manufacturingOrders,
        purchaseOrders,
        warnings: done.made.warnings,
        refill,
      };
    },

    // Kundorderns ändringar följer med (KO → TO → inköp etapp 5).
    async getSalesFollowUp(salesOrderId: string, rowId: string | null): Promise<SalesFollowUp> {
      return loadSalesFollowUp(salesOrderId, rowId);
    },

    // Ta bort raden / Avbryt order with what was made for it — ONE
    // transaction. Unlocked first: the dialog's picture (`expected`) and
    // the choice. Then the production_plan lock (every TO and supply
    // creation takes it first, so none runs beside this) → the kundorder
    // rows (FOR UPDATE, sorted) → the follow-up again under the locks →
    // the Utkast IO rows (row → IO) → the chosen TOs cancelled → the other
    // linked TOs let go of the row (Behåll till lager) → the row removed or
    // the order cancelled (its header last). The IO rows come before the
    // TOs like a lego receipt (IO → TO operation → TO), the kundorder's
    // header after everything like Skapa det som saknas. Anything refused
    // rolls back all; the händelselogg is written after the commit.
    async applySalesFollowUp(salesOrderId: string, input: ApplySalesFollowUpInput, userId: string | null): Promise<ApplySalesFollowUpResult> {
      const writers = deps.followUp;
      const rowLocks = deps.salesOrderDates;
      if (!writers || !rowLocks) throw new Error("Kundorderns följdändringar is not wired");
      const rowId = input.action === "remove_row" ? input.rowId : null;
      const choiceOf = (followUp: SalesFollowUp) => ({
        removedRowIds: input.action === "remove_row" ? [input.rowId] : followUp.rows.map((r) => r.rowId),
        cancelOrderIds: input.cancelOrderIds,
        removePurchaseRowIds: input.removePurchaseRowIds,
      });
      const before = await loadSalesFollowUp(salesOrderId, rowId);
      if (!sameFollowUpExpected(before.expected, input.expected)) throw new SalesFollowUpChangedError(before);
      const problem = followUpChoiceProblem(before, choiceOf(before));
      if (problem) throw new SalesFollowUpChoiceInvalidError(problem);

      const done = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        await rowLocks.lockRowsInTx(tx, [...choiceOf(before).removedRowIds].sort());
        const locked = await loadSalesFollowUp(salesOrderId, rowId, tx);
        if (!sameFollowUpExpected(locked.expected, input.expected) || followUpChoiceProblem(locked, choiceOf(locked))) {
          throw new SalesFollowUpChangedError(locked);
        }
        const forOrder = locked.orderNumber;
        const entries: AuditEntry[] = [];
        const purchaseById = new Map(locked.purchaseRows.map((r) => [r.rowId, r]));
        for (const id of [...input.removePurchaseRowIds].sort()) {
          entries.push(...(await writers.purchase.deleteRowInTx(tx, purchaseById.get(id)!.purchaseOrderId, id, { forOrder }, userId)));
        }
        const cancelled = new Set(input.cancelOrderIds);
        for (const id of [...input.cancelOrderIds].sort()) {
          const result = await writers.manufacturing.cancelInTx(tx, id, { forOrder }, userId);
          if (!result.ok) throw new SalesFollowUpChangedError(locked);
          entries.push(result.audit);
        }
        // The linked TOs: a removed row lets go of every one (the restrict
        // FK — cancelled and done ones too); a cancelled order keeps the
        // link on what is cancelled or made (its history) and lets go of
        // the open ones kept for stock.
        const linked = locked.orders.filter((o) => o.level === 0);
        const unlink = linked.filter((o) =>
          input.action === "remove_row" ? true : FOLLOW_UP_OPEN_STATUSES.has(o.status) && !cancelled.has(o.manufacturingOrderId)
        );
        const rowLabels = new Map(locked.rows.map((r) => [r.rowId, r.articleNumber]));
        const unlinked = await writers.manufacturing.unlinkSalesRowsInTx(tx, unlink.map((o) => o.manufacturingOrderId), { forOrder, rowLabels }, userId);
        const cancelledNumbers = new Set(linked.filter((o) => cancelled.has(o.manufacturingOrderId)).map((o) => o.orderNumber));
        entries.push(...unlinked.filter((e) => !cancelledNumbers.has(e.entityId ?? "")));
        entries.push(
          input.action === "remove_row"
            ? await writers.sales.deleteRowInTx(tx, salesOrderId, input.rowId, input.bumpRevision, userId)
            : await writers.sales.cancelInTx(tx, salesOrderId, userId)
        );
        return { locked, entries };
      });
      // The cancelled TOs and removed IO rows were supply in the proposals.
      cache = null;
      for (const entry of done.entries) await audit.log(entry);
      const { locked } = done;
      const cancelled = new Set(input.cancelOrderIds);
      const removed = new Set(input.removePurchaseRowIds);
      return {
        salesOrderId,
        orderNumber: locked.orderNumber,
        action: input.action,
        cancelledOrders: locked.orders.filter((o) => cancelled.has(o.manufacturingOrderId)).map((o) => o.orderNumber),
        keptOrders: locked.orders
          .filter((o) => o.level === 0 && FOLLOW_UP_OPEN_STATUSES.has(o.status) && !cancelled.has(o.manufacturingOrderId))
          .map((o) => o.orderNumber),
        removedPurchaseRows: locked.purchaseRows
          .filter((r) => removed.has(r.rowId))
          .map((r) => ({ orderNumber: r.orderNumber, articleNumber: r.articleNumber })),
      };
    },

    // Beläggning (E2) — fully derived at read time, like listRequirements.
    // granularity/days are optional here (the route's schema defaults them):
    // left out = the week view.
    async getCapacity(
      query: Pick<CapacityQuery, "weeks" | "productionGroupId"> & Partial<Pick<CapacityQuery, "granularity" | "days">>
    ): Promise<CapacityResult> {
      // Anchor "today" in Europe/Stockholm — a UTC date would flip the week
      // column on Sunday evenings (winter time). sv-SE formats as YYYY-MM-DD.
      const today = todayFn();
      // Same horizon authority as the calc itself — the holiday query bounds
      // can never drift from the week columns.
      const { firstMonday } = capacityHorizon(today, query.weeks);
      // Holidays out to the plan horizon, not just the visible weeks: Sen
      // walks a planned operation's finish day (and a lego lead time) past
      // the matrix's last column.
      const input = await repo.loadCapacityInput(firstMonday, addDays(today, PLAN_HORIZON_WEEKS * 7 + 14), undefined, {
        resources: true,
      });
      const world = planWorldOf(input, today);
      // Förslag på resurs (#15) on the same input, in the same read.
      const suggestions = resourceSuggestions(world);
      // Halvfabrikat sent (pegging #9), Material sent and Material saknas
      // (KO → TO → inköp etapp 4) on the order chips — one batch over every
      // order in the load, each TO's own material.
      const states = await orderMaterialStates([...new Set(input.operations.map((op) => op.manufacturingOrderId))]);
      const withState = (key: keyof OrderMaterialState) => new Set([...states].filter(([, st]) => st[key]).map(([id]) => id));
      const result = computeCapacity(input, {
        today,
        weeks: query.weeks,
        granularity: query.granularity,
        days: query.days,
        offDays: world.offDays,
        queueDays: world.queueDays,
        resourceSuggestions: suggestions,
        componentLateOrders: withState("componentLate"),
        materialLateOrders: withState("materialLate"),
        materialMissingOrders: withState("materialMissing"),
      });
      if (query.productionGroupId) {
        result.groups = result.groups.filter((g) => g.productionGroupId === query.productionGroupId);
      }
      return result;
    },

    // Körplan — a resource's coming work (run-plan.ts owns the list, every
    // figure is Beläggning's or the terminal's rule). Derived at every read.
    // null = the resource does not exist (the route answers 404).
    async getRunPlan(query: RunPlanQuery): Promise<RunPlanResult | null> {
      const today = todayFn();
      const toDate = query.toDate ?? defaultRunPlanToDate(today);
      const workCenters = await repo.runPlanWorkCenters();
      const stations = runPlanStations(workCenters);
      if (!query.workCenterId) {
        return {
          workCenter: null,
          today,
          toDate,
          rows: [],
          days: [],
          totalMinutes: 0,
          totalHours: 0,
          stations,
          materialGroups: [],
          unlinkedRowKeys: [],
        };
      }
      const workCenter = workCenters.find((w) => w.id === query.workCenterId);
      if (!workCenter) return null;
      if (workCenter.type === "subcontract") throw new RunPlanSubcontractResourceError(workCenter.code);
      const [orderIds, plannedOrderOperations] = await Promise.all([
        repo.runPlanOpenOrderIds(workCenter.id),
        repo.runPlanPlannedOrderOperations(workCenter.id),
      ]);
      // Beläggning's own loader, narrowed to the orders with work here: the
      // same rows (quantities, time flags, planned days) the matrix reads.
      // The calendars are not read by the körplan — no holiday span needed.
      const operations = orderIds.length === 0 ? [] : (await repo.loadCapacityInput(today, today, undefined, { orderIds })).operations;
      // The list first (pure), then the extras for exactly the listed
      // operations — the rows are built again with them; the order, the
      // selection and the days never read them.
      const input = { today, toDate, workCenter, stations, operations, plannedOrderOperations };
      const listed = extrasOperationsOf(buildRunPlan(input).rows);
      const extras = await loadRunPlanExtras(listed.operationIds, listed.orderIdOf);
      return buildRunPlan({ ...input, ...extras });
    },

    // Dagplan — every resource's work ONE day (day-plan.ts owns the list;
    // the rows are the körplan's, the load Beläggning's). Derived at every
    // read from ONE capacity load over all open orders.
    async getDayPlan(query: DayPlanQuery): Promise<DayPlanResult> {
      const today = todayFn();
      const date = query.date ?? today;
      const lastDate = addDays(today, DAY_PLAN_MAX_AHEAD_DAYS);
      if (date < today || date > lastDate) throw new DayPlanDateOutOfRangeError(date, today);
      // One day past the window, so Nästa dag at the edge sees its holidays.
      const capacity = await repo.loadCapacityInput(today, addDays(lastDate, 1));
      // Full-day holidays, as planWorldOf reads them.
      const offDays = new Set(capacity.holidays.filter((h) => h.dayScheduleId === null).map((h) => h.date));
      const base = {
        today,
        date,
        offDays,
        workCenters: capacity.workCenters,
        productionGroups: capacity.productionGroups,
        productionGroupId: query.productionGroupId ?? null,
        operations: capacity.operations,
        dayLoads: resourceDayLoads(capacity, today, date),
      };
      // The day's list first (pure), then the extras for the operations it
      // SHOWS (carried + rows) — never for the whole floor's pending work.
      const empty = { materials: new Map<string, RunPlanOperationMaterials>(), stamps: new Map<string, RunPlanStamp[]>() };
      const shown = buildDayPlan({ ...base, ...empty, present: new Map() }).resources.flatMap((r) => [...r.carried, ...r.rows]);
      const listed = extrasOperationsOf(shown);
      const extras = await loadRunPlanExtras(listed.operationIds, listed.orderIdOf);
      // På plats is a fact about now — only today's dagplan carries it.
      const present = new Map<string, DayPlanPresent[]>();
      if (date === today) {
        for (const p of await repo.presentByWorkCenter()) {
          const list = present.get(p.workCenterId) ?? [];
          list.push({ employeeId: p.employeeId, name: p.name });
          present.set(p.workCenterId, list);
        }
      }
      return buildDayPlan({ ...base, ...extras, present });
    },

    // The dagplan as a PDF (A4 landscape): one group per resource with rows,
    // Kvar från tidigare first (no number), then the day's in körordning.
    async getDayPlanPdf(query: DayPlanQuery): Promise<{ filename: string; content: Buffer }> {
      if (!deps.runPlanPdf) throw new Error("The körplan PDF renderer is not wired");
      const plan = await this.getDayPlan(query);
      const group = query.productionGroupId ? plan.productionGroups.find((g) => g.id === query.productionGroupId) : null;
      const pdfRow = (row: RunPlanRow, nr: string) => ({
        day: nr,
        orderNumber: row.orderNumber,
        article: `${row.articleNumber} ${row.articleName}`,
        operation: row.description ? `Op ${row.sequenceNo} ${row.description}` : `Op ${row.sequenceNo}`,
        remainingQuantity: formatRunPlanQuantity(row.remainingQuantity),
        remainingTime: formatRunPlanHours(row.remainingHours),
        dueDate: row.dueDate ?? "–",
        status: `${runPlanStatusLabel(row)}${row.planLocked ? " · Låst" : ""}`,
        locked: "",
        material: dayPlanMaterialText(row),
      });
      const loadText = (load: DayPlanResult["resources"][number]["load"]) =>
        load.availableHours == null
          ? formatRunPlanHours(load.loadHours)
          : load.availableHours === 0
            ? `${formatRunPlanHours(load.loadHours)} — ingen kapacitet`
            : `${formatRunPlanHours(load.loadHours)} av ${formatRunPlanHours(load.availableHours)}`;
      const content = await deps.runPlanPdf.renderRunPlan({
        title: `Dagplan — ${RUN_PLAN_WEEKDAYS[plan.weekday - 1]} ${plan.date} (vecka ${plan.isoWeek})`,
        subtitle: `${query.productionGroupId ? (group ? `${group.code} ${group.name}` : "Okänd produktionsgrupp") : "Alla resurser"} · Utskriven ${plan.today}`,
        emptyText: "Inga planerade operationer den dagen.",
        firstColumnHeading: "Nr",
        materialHeading: "Material",
        groups: plan.resources
          .filter((r) => r.carried.length + r.rows.length > 0)
          .map((r) => ({
            heading: `${r.workCenter.code} ${r.workCenter.name} — ${loadText(r.load)}`,
            totalLabel: `Summa ${r.workCenter.code}`,
            total: formatRunPlanHours(r.rowHours),
            rows: [...r.carried.map((row) => pdfRow(row, "–")), ...r.rows.map((row, i) => pdfRow(row, String(i + 1)))],
          })),
        totalLabel: "Summa tid kvar",
        total: formatRunPlanHours(plan.totals.hours),
      });
      return { filename: `dagplan-${plan.date}.pdf`, content };
    },

    // Dagplanens Utleveranser och Inleveranser (day-plan-orders.ts owns the
    // lists): the kundorder rows to ship and the inköpsorder rows to arrive
    // on the day, today with what has passed. Same window and error as the
    // dagplan. The Leveransläge is computed only for the orders with a row
    // on the day: a light read of every open row's ship date first (the
    // pegging's own date, shiftToShipDates), then deliveryOutlooks for those
    // orders — whose rows decide (a row that moved in between drops out).
    async getDayPlanOrders(query: DayPlanOrdersQuery): Promise<DayPlanOrdersResult> {
      const today = todayFn();
      const date = query.date ?? today;
      const lastDate = addDays(today, DAY_PLAN_MAX_AHEAD_DAYS);
      if (date < today || date > lastDate) throw new DayPlanDateOutOfRangeError(date, today);
      // The holidays for Föregående/Nästa and the span's end, which can lie
      // a few days past the window's last day.
      const { offDays } = await repo.deliveryContext({ from: today, to: addDays(lastDate, 14) });
      const span = dayPlanOrderSpan(today, date, offDays);

      const open = await repo.outlookRows("open");
      const dated = open.flatMap((l) =>
        l.row?.promisedDate
          ? [{ salesOrderId: l.order.salesOrderId, expectedDeliveryDate: l.row.promisedDate, customerDelivery: l.order.customerDelivery }]
          : []
      );
      const shipDays = await toShipDates(dated);
      const orderIds = [...new Set(shipDays.filter((r) => onOrderSpan(r.expectedDeliveryDate, span)).map((r) => r.salesOrderId))];
      const [outlooks, arrivalRows] = await Promise.all([
        orderIds.length > 0 ? deliveryOutlooks(orderIds) : Promise.resolve(new Map<string, DeliveryOutlookEntry>()),
        repo.dayPlanArrivalRows(span.through),
      ]);
      const shownArticles = [...outlooks.values()].flatMap((e) =>
        e.rows.filter((row) => onOrderSpan(row.promisedShipDate, span)).map((row) => row.articleId)
      );
      const units = await repo.articleUnitCodes([...new Set(shownArticles)]);
      return {
        ...dayPlanDays(today, date, offDays),
        through: span.through,
        shipments: dayPlanShipments(outlooks.values(), span, units),
        arrivals: dayPlanArrivals(arrivalRows, span),
      };
    },

    // The körplan as a PDF (A4 landscape), the same selection as the list,
    // one group per day.
    async getRunPlanPdf(query: RunPlanPdfQuery): Promise<{ filename: string; content: Buffer } | null> {
      if (!deps.runPlanPdf) throw new Error("The körplan PDF renderer is not wired");
      const plan = await this.getRunPlan(query);
      if (!plan || !plan.workCenter) return null;
      const dayLabel = (date: string) => `${RUN_PLAN_WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]} ${date}`;
      const rowsOf = (group: RunPlanResult["days"][number]) =>
        plan.rows.filter((row) =>
          group.kind === "late" ? row.late : group.kind === "unplanned" ? row.date == null : !row.late && row.date === group.date
        );
      const content = await deps.runPlanPdf.renderRunPlan({
        title: `Körplan — ${plan.workCenter.code} ${plan.workCenter.name}`,
        subtitle: `T.o.m. ${plan.toDate} · Utskriven ${plan.today}`,
        emptyText: "Inga väntande operationer på resursen i perioden.",
        groups: plan.days.map((group) => ({
          heading:
            group.kind === "late"
              ? "Försenad"
              : group.kind === "unplanned"
                ? "Ej planerad"
                : `${dayLabel(group.date!)} (vecka ${group.isoWeek})`,
          totalLabel: group.kind === "day" ? `Summa ${dayLabel(group.date!)}` : group.kind === "late" ? "Summa försenad" : "Summa ej planerad",
          total: formatRunPlanHours(group.hours),
          rows: rowsOf(group).map((row) => ({
            day: row.date ?? "–",
            orderNumber: row.orderNumber,
            article: `${row.articleNumber} ${row.articleName}`,
            operation: row.description ? `Op ${row.sequenceNo} ${row.description}` : `Op ${row.sequenceNo}`,
            remainingQuantity: formatRunPlanQuantity(row.remainingQuantity),
            remainingTime: formatRunPlanHours(row.remainingHours),
            dueDate: row.dueDate ?? "–",
            status: runPlanStatusLabel(row),
            locked: row.planLocked ? "Låst" : "",
          })),
        })),
        totalLabel: "Summa tid kvar",
        total: formatRunPlanHours(plan.totalHours),
      });
      return { filename: `korplan-${plan.workCenter.code}-${plan.toDate}.pdf`, content };
    },

    // Ordningen inom dagen (#18) — the WHOLE day's list on the resource in
    // the wanted order ⇒ run_position 1..n. Steers only the körplan and the
    // terminal's list: no date, no allocation and no lock is touched.
    // Lock order: production_plan → the operations (FOR UPDATE, by id) —
    // never the order row. null = the resource does not exist (404 in the
    // route). Idempotent; the event is logged only when the order changed.
    async setRunPlanOrder(input: RunPlanOrderInput, userId: string | null): Promise<{ date: string; moOperationIds: string[] } | null> {
      const written = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const workCenter = await repo.runPlanWorkCenter(tx, input.workCenterId);
        if (!workCenter) return null;
        if (workCenter.type === "subcontract") throw new RunPlanSubcontractResourceError(workCenter.code);
        const current = await repo.lockRunPlanDayOperations(tx, workCenter.id, input.date);
        const byId = new Map(current.map((o) => [o.id, o]));
        if (current.length !== input.moOperationIds.length || input.moOperationIds.some((id) => !byId.has(id))) {
          throw new RunPlanOrderChangedError(workCenter.code, input.date);
        }
        const changed = input.moOperationIds.some((id, i) => byId.get(id)!.runPosition !== i + 1);
        if (changed) await repo.writeRunPositions(tx, input.moOperationIds);
        return { workCenter, changed, orderNumbers: input.moOperationIds.map((id) => byId.get(id)!.orderNumber) };
      });
      if (!written) return null;
      if (written.changed) {
        await audit.log({
          entityType: "production_plan",
          entityId: null,
          action: "run_order_changed",
          detail: { workCenterCode: written.workCenter.code, date: input.date, orderNumbers: written.orderNumbers.join(", ") },
          userId,
        });
      }
      return { date: input.date, moOperationIds: input.moOperationIds };
    },

    // Planera — every open TO's pending operations placed on free capacity
    // in priority order (production-plan.ts). One transaction under the
    // production_plan lock; the load is read after it.
    async planProductionRun(userId: string | null): Promise<PlanRunResult> {
      const run = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const [world, stamped] = [await loadPlanWorld(tx, { resources: true }), await repo.stampedOperationIds(tx)];
        const orders = groupOrders(world.operations, stamped);
        const result = planProduction({
          today: world.today,
          offDays: world.offDays,
          workCenters: world.workCenters,
          schedule: world.schedule,
          queueDays: world.queueDays,
          orders,
          longOperationWeeks: world.longOperationWeeks,
        });
        const plannedAt = new Date();
        await repo.writeOperationPlans(tx, { plans: result.plans, clear: result.clear, plannedAt });
        // Förslag på resurs (#15) on the plan just written, in memory — no
        // second read. Planera itself never switches a resource.
        const suggestions = resourceSuggestions({ ...world, operations: operationsWithPlan(world.operations, result) });
        return {
          plannedAt: plannedAt.toISOString(),
          orders: orders.length,
          operations: result.plans.length,
          warnings: result.warnings,
          resourceSuggestions: suggestions,
        };
      });
      await audit.log({
        entityType: "production_plan",
        entityId: null,
        action: "planned",
        detail: { orders: run.orders, operations: run.operations, warnings: run.warnings },
        userId,
      });
      return run;
    },

    // Flytta — the operation starts on `date` (the day's whole capacity,
    // overload allowed) and is locked. The TO's earlier operations and, without
    // moveFollowing, its later ones keep their days (fixed load, like a
    // lock); with moveFollowing the later unlocked ones are replanned from
    // the new finish day (next working day + Standardkötid). Everything else
    // is existing load.
    async moveOperation(opId: string, input: MoveOperationInput, userId: string | null): Promise<MoveOperationResult> {
      const moved = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const { op, result, following } = await prepareMove(tx, opId, input);
        await repo.writeOperationPlans(tx, { plans: result.plans, clear: result.clear, plannedAt: new Date() });
        // Locked only when it got a plan — beyond the horizon it is cleared
        // (the CHECK forbids a lock without days) and the warning says so.
        const placed = result.plans.some((p) => p.operationId === opId);
        const row = placed
          ? (await repo.setOperationLock(tx, opId, true))!
          : { plannedStartDate: null, plannedEndDate: null, planLocked: false };
        return { op, operation: row, following, warnings: result.warnings };
      });
      await audit.log({
        entityType: "manufacturing_order",
        entityId: moved.op.orderNumber,
        action: "operation_moved",
        detail: {
          moOperationId: opId,
          sequenceNo: moved.op.sequenceNo,
          workCenterCode: moved.op.workCenterCode,
          fromDate: moved.op.plannedStartDate,
          toDate: input.date,
          plannedStartDate: moved.operation.plannedStartDate,
          plannedEndDate: moved.operation.plannedEndDate,
          moveFollowing: input.moveFollowing,
          warnings: moved.warnings,
        },
        userId,
      });
      return { operation: moved.operation, following: moved.following, warnings: moved.warnings };
    },

    // Flytta, the preview — what POST …/move would do with the same body,
    // computed on the plan as it is right now: no transaction, no
    // production_plan lock, nothing written and nothing logged. The same
    // refusals as the move, in the same order (prepareMove).
    async previewMoveOperation(opId: string, input: MoveOperationInput): Promise<MoveOperationPreview> {
      const { today, world, target, result, following } = await prepareMove(undefined, opId, input);
      // The operation's days as writeOperationPlans would mirror them
      // (operationsWithPlan rounds with the writer's own roundPlanDays).
      const operationsAfter = operationsWithPlan(world.operations, result);
      const own = operationsAfter.find((o) => o.moOperationId === opId);
      const range = own ? plannedDateRange(own) : null;
      const loadOf = (ops: CapacityOperationRow[]) => worldDayLoad(world, today, target.workCenterId, input.date, ops);
      return {
        operation: { plannedStartDate: range?.start ?? null, plannedEndDate: range?.end ?? null },
        following,
        warnings: result.warnings,
        dayLoad: { before: loadOf(world.operations), after: loadOf(operationsAfter) },
      };
    },

    // Samkör, the preview — what POST /planning/co-run would do, computed
    // on the plan as it is right now: no transaction, no production_plan
    // lock, nothing written. null = the resource does not exist.
    async previewCoRun(input: CoRunInput): Promise<CoRunResult | null> {
      const prepared = await prepareCoRun(undefined, input, { lock: false });
      if (!prepared) return null;
      const current = await repo.runPlanDayOperations(undefined, prepared.workCenter.id, input.date, { lock: false });
      const outcome = coRunOutcomeOf(prepared, input.date, coRunDayOperationsAfter(prepared, input.date, current));
      return { ...outcome, materials: await coRunMaterials(prepared) };
    },

    // Samkör — the selected operations moved to ONE day with Flytta's rule
    // (planCoRun: one at a time against one world), locked and laid next to
    // each other after the day's already ordered ones. ONE transaction.
    // Lock order: production_plan → the selected operations (FOR UPDATE, by
    // id) → the day's operations (FOR UPDATE, by id) — never the order row.
    // The places are written LAST: writeOperationPlans drops run_position
    // for every operation whose start day changes. null = the resource does
    // not exist.
    async coRun(input: CoRunInput, userId: string | null): Promise<CoRunResult | null> {
      const written = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const prepared = await prepareCoRun(tx, input, { lock: true });
        if (!prepared) return null;
        const { plan } = prepared;
        await repo.writeOperationPlans(tx, { plans: plan.plans, clear: plan.clear, plannedAt: new Date() });
        await repo.setOperationLocks(tx, plan.lockIds, true);
        const current = await repo.runPlanDayOperations(tx, prepared.workCenter.id, input.date, { lock: true });
        const order = coRunOrder(current, prepared.operationIds);
        if (order.length > 0) await repo.writeRunPositions(tx, order);
        // The answer (all but the materials) is computed BEFORE commit:
        // nothing between the commit and the händelselogg can throw.
        return { prepared, result: coRunOutcomeOf(prepared, input.date, current) };
      });
      if (!written) return null;
      const { prepared, result } = written;
      // The same event as Flytta for every operation a move was run on (one
      // beyond the horizon lost its days: logged too, with no days), marked
      // as part of a co-run; one already on the day was not moved.
      for (const op of result.operations) {
        if (op.outcome === "already_on_day") continue;
        await audit.log({
          entityType: "manufacturing_order",
          entityId: op.orderNumber,
          action: "operation_moved",
          detail: {
            moOperationId: op.moOperationId,
            sequenceNo: op.sequenceNo,
            workCenterCode: prepared.workCenter.code,
            fromDate: op.fromDate,
            toDate: input.date,
            plannedStartDate: op.plannedStartDate,
            plannedEndDate: op.plannedEndDate,
            moveFollowing: true,
            warnings: result.warnings.filter((w) => w.manufacturingOrderId === op.manufacturingOrderId),
            reason: "co_run",
          },
          userId,
        });
      }
      await audit.log({
        entityType: "production_plan",
        entityId: null,
        action: "co_run",
        detail: {
          workCenterCode: prepared.workCenter.code,
          date: input.date,
          operations: result.operations.map((op) => `${op.orderNumber} op ${op.sequenceNo}`).join(", "),
          moved: result.operations.filter((op) => op.outcome === "moved").length,
        },
        userId,
      });
      return { ...result, materials: await coRunMaterials(prepared) };
    },

    // Lås upp — the allocation stays until the next Planera. Idempotent.
    async unlockOperation(opId: string, userId: string | null): Promise<{ operation: PlannedOperationDates }> {
      const unlocked = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const op = await repo.planOperation(opId, tx);
        if (!op) throw new OperationNotFoundError(opId);
        const row = (await repo.setOperationLock(tx, opId, false))!;
        return { op, row };
      });
      if (unlocked.op.planLocked) {
        await audit.log({
          entityType: "manufacturing_order",
          entityId: unlocked.op.orderNumber,
          action: "operation_unlocked",
          detail: { moOperationId: opId, sequenceNo: unlocked.op.sequenceNo, workCenterCode: unlocked.op.workCenterCode },
          userId,
        });
      }
      return { operation: unlocked.row };
    },

    // Lås upp hela ordern / Lås upp strukturen (S27): every locked pending
    // operation of the given TOs, in ONE transaction. Lock order as every
    // writer of the plan: production_plan (advisory) → the operations FOR
    // UPDATE in id order — never the order row. Idempotent, so no
    // `expected`; the days stay until the next Planera, like Lås upp. An
    // unknown TO refuses the whole request (404, nothing written).
    // Händelselogg after commit, one row per TO that actually had a lock.
    async unlockOrders(
      input: UnlockOrdersInput,
      userId: string | null
    ): Promise<{ unlocked: { manufacturingOrderId: string; orderNumber: string; operations: number }[] }> {
      const ids = input.manufacturingOrderIds;
      const result = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const loaded = await repo.lockOrdersOperations(tx, ids);
        const numberOf = new Map(loaded.orders.map((o) => [o.manufacturingOrderId, o.orderNumber]));
        for (const id of ids) if (!numberOf.has(id)) throw new ManufacturingOrderNotFoundError(id);
        const locked = loaded.operations.filter(isLockedOperation);
        await repo.setOperationLocks(tx, locked.map((op) => op.moOperationId), false);
        // In the request's order.
        return ids.map((id) => ({
          manufacturingOrderId: id,
          orderNumber: numberOf.get(id)!,
          sequenceNos: locked.filter((op) => op.manufacturingOrderId === id).map((op) => op.sequenceNo).sort((a, b) => a - b),
        }));
      });
      for (const order of result) {
        if (order.sequenceNos.length === 0) continue;
        await audit.log({
          entityType: "manufacturing_order",
          entityId: order.orderNumber,
          action: "order_plan_unlocked",
          detail: { operations: order.sequenceNos.map((n) => `op ${n}`).join(", "), count: order.sequenceNos.length },
          userId,
        });
      }
      return { unlocked: result.map(({ sequenceNos, ...order }) => ({ ...order, operations: sequenceNos.length })) };
    },

    // Planera om strukturen, the preview: what the write would do, on the
    // plan as it is right now — no transaction, no production_plan lock,
    // nothing written.
    async previewReplanStructure(topId: string, input: ReplanStructurePreviewInput): Promise<ReplanStructureResult> {
      return (await prepareReplanStructure(undefined, topId, input, { lock: false })).result;
    },

    // Planera om strukturen — the top TO and the chosen halvfabrikat-TOs
    // planned again (children before parents, each from the day its
    // material is ready) and locked on their days; with the färdigdatum the
    // dialog chose. ONE transaction.
    // Lock order: production_plan (advisory) → the chosen TOs' operations
    // (FOR UPDATE, by id) → their order rows (setDueDatesInTx, by id) —
    // operation before order, as the reports (operation → order) and the
    // operation edits (advisory → operations → order). The writers that
    // start on the order row (Flytta halvfabrikaten, the header PATCH,
    // Makulera/Slutför/Förbruka) never take an operation after it, so no
    // cycle. Never a kundorder row.
    // 409 replan-structure-changed when the tree or its dates are not the
    // ones the preview showed (`expected`), 409
    // replan-structure-not-plannable when a chosen TO does not fit within
    // the horizon — nothing written. Other load is not tested: the answer
    // shows the actual outcome. Händelselogg after commit.
    async replanStructure(topId: string, input: ReplanStructureInput, userId: string | null): Promise<ReplanStructureResult> {
      let written: Awaited<ReturnType<typeof prepareReplanStructure>>;
      try {
        written = await repo.transaction(async (tx) => {
          await lockProductionPlan(tx);
          const prepared = await prepareReplanStructure(tx, topId, input, { lock: true });
          if (!sameReplanExpected(prepared.result.expected, input.expected)) throw new ReplanStructureChangedError(prepared.result);
          if (prepared.plan.blocked.length > 0) {
            throw new ReplanStructureNotPlannableError(prepared.plan.blocked.map((b) => b.orderNumber));
          }
          const moves = [...prepared.dueDates].map(([manufacturingOrderId, due]) => ({
            manufacturingOrderId,
            dueDate: due.after,
            expectedDueDate: due.before,
          }));
          if (moves.length > 0) {
            const outcome = await deps.manufacturing.setDueDatesInTx(tx, moves);
            if (!outcome.ok) {
              switch (outcome.reason) {
                case "not_found":
                  throw new ManufacturingOrderNotFoundError(outcome.manufacturingOrderId);
                case "invalid_status":
                  throw new InvalidStatusTransitionError(outcome.orderNumber, outcome.status);
                case "due_date_changed":
                  throw new ReplanDueDateRace(outcome.manufacturingOrderId);
              }
            }
          }
          // ONE write for the whole tree (run_position dropped where the
          // start day changes, as always), then the locks.
          await repo.writeOperationPlans(tx, { plans: prepared.plan.plans, clear: prepared.plan.clear, plannedAt: new Date() });
          await repo.setOperationLocks(tx, prepared.plan.lockIds, true);
          // The answer was computed before any write — nothing between the
          // commit and the händelselogg can throw.
          return prepared;
        });
      } catch (err) {
        if (!(err instanceof ReplanDueDateRace)) throw err;
        throw new ReplanStructureChangedError((await prepareReplanStructure(undefined, topId, input, { lock: false })).result);
      }
      // The starts move the proposals' dates.
      cache = null;
      const { result } = written;
      const planned = result.orders.filter((o) => o.included);
      for (const order of planned) {
        const withDays = order.operations.filter((op) => op.after.start !== null);
        const changed = order.operations.some(
          (op) => op.before.start !== op.after.start || op.before.end !== op.after.end || (op.after.start !== null && !op.wasLocked)
        );
        if (changed) {
          const warnings = result.warnings.filter((w) => w.manufacturingOrderId === order.manufacturingOrderId).map((w) => w.message);
          await audit.log({
            entityType: "manufacturing_order",
            entityId: order.orderNumber,
            action: "structure_replanned",
            detail: {
              forOrder: result.top.orderNumber,
              plannedStartDate: order.planned.after.start,
              plannedEndDate: order.planned.after.end,
              before: { plannedStartDate: order.planned.before.start, plannedEndDate: order.planned.before.end },
              floorDate: order.floor?.date ?? null,
              // ONE text — Historik writes lists as raw JSON.
              operations: withDays
                .map((op) => `op ${op.sequenceNo} ${op.after.start}${op.after.end !== op.after.start ? `–${op.after.end}` : ""}`)
                .join(", "),
              unlocked: order.operations.filter((op) => op.wasLocked).length,
              ...(warnings.length > 0 ? { warnings: warnings.join("; ") } : {}),
            },
            userId,
          });
        }
        const due = written.dueDates.get(order.manufacturingOrderId);
        if (due) {
          await audit.log({
            entityType: "manufacturing_order",
            entityId: order.orderNumber,
            action: "updated",
            detail: { before: { dueDate: due.before }, after: { dueDate: due.after }, reason: "structure_replan", forOrder: result.top.orderNumber },
            userId,
          });
        }
      }
      await audit.log({
        entityType: "production_plan",
        entityId: null,
        action: "structure_replanned",
        detail: { top: result.top.orderNumber, orders: planned.map((o) => o.orderNumber).join(", "), count: planned.length },
        userId,
      });
      return result;
    },

    getStructure,
    planNewOrderInTx,
    replanOrderInTx,
    orderPlanSummaries,
    operationResourceSuggestions,
    componentLateOrders,
    orderMaterialStates,
    deliveryOutlooks,
    deliveryRiskOrderIds,

    // Leveransläget on the kundorder card. An order that is no demand (a
    // quote, delivered, …) answers "none" without rows.
    async getSalesOrderDeliveryOutlook(salesOrderId: string): Promise<SalesOrderDeliveryOutlook> {
      const entry = (await deliveryOutlooks([salesOrderId])).get(salesOrderId);
      if (!entry) throw new SalesOrderNotFoundError(salesOrderId);
      return {
        salesOrderId,
        orderNumber: entry.order.orderNumber,
        orderStatus: entry.order.orderStatus,
        today: todayFn(),
        ...entry.outlook,
        rows: entry.rows,
      };
    },

    // Pegging (#9) — the TO card's Täcks av / Går till: what covers each of
    // the TO's material needs, and which demands its own output goes to,
    // plus Flytta halvfabrikaten's rows (`moves`, only computed here — the
    // list's and Beläggning's componentLateOrders never pay for the chain).
    // A closed/done/cancelled TO has none of it.
    async getManufacturingOrderCoverage(manufacturingOrderId: string): Promise<ManufacturingOrderCoverage> {
      const world = await pegParents([manufacturingOrderId], { withParentArticles: true });
      const parent = world.parents.find((p) => p.id === manufacturingOrderId);
      if (!parent) {
        const [head] = (await repo.coverageParents([manufacturingOrderId])).orders;
        if (!head) throw new ManufacturingOrderNotFoundError(manufacturingOrderId);
        return {
          manufacturingOrderId,
          orderNumber: head.orderNumber,
          status: head.status,
          materials: [],
          goesTo: [],
          surplus: 0,
          ...NO_MATERIAL_STATE,
          moves: [],
        };
      }
      const materials: CoverageMaterial[] = parentDemands(world, parent.id).map(({ articleId, pegging, demand }) => {
        const article = world.overviews.get(articleId)!.article;
        const row = demand.row!;
        return {
          rowId: row.id,
          kind: row.kind as CoverageMaterial["kind"],
          articleId,
          articleNumber: article.articleNumber,
          articleName: article.name,
          articleType: article.type,
          needDate: demand.date,
          quantity: demand.quantity,
          allocations: demand.allocations.map((a) => {
            const supply = supplyOf(pegging, a);
            return {
              kind: supply.kind,
              documentId: supply.row?.documentId ?? null,
              documentNumber: supply.row?.documentNumber ?? null,
              quantity: a.quantity,
              readyDate: a.readyDate,
              late: a.late,
              undated: a.undated,
              daysLate: a.daysLate,
              isDraft: supply.row?.isDraft ?? false,
            };
          }),
          uncovered: demand.uncovered,
        };
      });
      materials.sort((a, b) => a.articleNumber.localeCompare(b.articleNumber, "sv", { numeric: true }) || a.rowId.localeCompare(b.rowId));

      const { goesTo, surplus } = goesToOf(world.peggings.get(parent.articleId), parent.id);
      return {
        manufacturingOrderId,
        orderNumber: parent.orderNumber,
        status: parent.status,
        materials,
        goesTo,
        surplus,
        ...materialStateOf(world, parent.id),
        moves: await componentMoves(world, parent),
      };
    },

    // Till på inköpsordern (KO → TO → inköp, etapp 3): per open row what it
    // covers, the TOs among it walked up to their kundordrar, each kundorder
    // with what was promised (its row's Leveransdatum). A received, closed or
    // cancelled order has no rows; 404 without the order.
    async getPurchaseOrderCoverage(purchaseOrderId: string): Promise<PurchaseOrderCoverage> {
      const head = await repo.purchaseOrderHead(purchaseOrderId);
      if (!head) throw new PurchaseOrderNotFoundError(purchaseOrderId);
      const loaded = await repo.purchaseCoverageRows({ purchaseOrderId });
      const covered = await coverPurchaseRows(loaded);
      const rows = loaded.map((r) => covered.get(r.rowId)!);
      const targets = rows.flatMap((r) => r.targets);
      const ends = await coverageEnds(
        targets.flatMap((t) =>
          t.kind === "manufacturing_order" && t.documentId && t.articleId ? [{ manufacturingOrderId: t.documentId, articleId: t.articleId }] : []
        )
      );
      const salesRowIds = new Set<string>();
      for (const t of targets) {
        if (t.salesOrderRowId) salesRowIds.add(t.salesOrderRowId);
        for (const e of (t.documentId && ends.get(t.documentId)) || []) if (e.salesOrderRowId) salesRowIds.add(e.salesOrderRowId);
      }
      const promised = await repo.salesRowDeliveryDates([...salesRowIds]);
      const promisedOf = (rowId: string | null) => (rowId ? (promised.get(rowId) ?? null) : null);
      return {
        purchaseOrderId,
        orderNumber: head.orderNumber,
        status: head.status,
        rows: rows.map((r) => ({
          ...r,
          targets: r.targets.map((t) => ({
            ...t,
            promisedDate: promisedOf(t.salesOrderRowId),
            ends:
              t.kind === "manufacturing_order" && t.documentId
                ? (ends.get(t.documentId) ?? []).map((e) => ({ ...e, promisedDate: promisedOf(e.salesOrderRowId) }))
                : [],
          })),
        })),
      };
    },

    // Kommer för sent för behovet — the IO list's filter: every open order
    // with a row late for what it covers (the card's rule, without the walk).
    async needLatePurchaseOrderIds(): Promise<Set<string>> {
      return new Set((await needLatePurchaseOrders()).map((o) => o.purchaseOrderId));
    },
    needLatePurchaseOrders,

    // Flytta halvfabrikaten: the chosen TOs' due dates, all or nothing, in
    // ONE transaction through the manufacturing module (it owns the table:
    // the TOs FOR UPDATE sorted by id, open, and still on the due date the
    // dialog showed — else 409 and nothing written). Planned weeks are not
    // touched: Planera re-prioritises on the due date (the notice says so).
    // Händelselogg after commit: `updated` per moved TO like the header
    // PATCH, with the reason and the parent order.
    async moveComponentOrders(manufacturingOrderId: string, input: ComponentMovesInput, userId: string | null): Promise<ComponentMovesResult> {
      const [head] = (await repo.coverageParents([manufacturingOrderId])).orders;
      if (!head) throw new ManufacturingOrderNotFoundError(manufacturingOrderId);
      const updated = await repo.transaction(async (tx) => {
        const outcome = await deps.manufacturing.setDueDatesInTx(tx, input.moves);
        if (outcome.ok) return outcome.updated;
        switch (outcome.reason) {
          case "not_found":
            throw new ManufacturingOrderNotFoundError(outcome.manufacturingOrderId);
          case "invalid_status":
            throw new InvalidStatusTransitionError(outcome.orderNumber, outcome.status);
          case "due_date_changed":
            throw new ComponentMoveChangedError(outcome.orderNumber, outcome.expectedDueDate, outcome.currentDueDate);
        }
      });
      for (const u of updated) {
        if (u.before === u.after) continue;
        await audit.log({
          entityType: "manufacturing_order",
          entityId: u.orderNumber,
          action: "updated",
          detail: { before: { dueDate: u.before }, after: { dueDate: u.after }, reason: "component_move", forOrder: head.orderNumber },
          userId,
        });
      }
      // New färdigdatum move the proposals' dates.
      cache = null;
      return { moved: updated.map((u) => ({ id: u.id, orderNumber: u.orderNumber, dueDate: u.after })), notice: COMPONENT_MOVE_NOTICE };
    },

    // Skapa det som saknas on the TO card (KO → TO → inköp, etapp 2) — GET
    // /manufacturing-orders/:id/supply: the semi-finished TOs, the bought
    // material and the lego operations (the TO's own and the new TOs')
    // grouped per supplier as the action would write them (supply.ts).
    // Writes nothing; a closed TO has nothing, 404 for an unknown one.
    async getManufacturingOrderSupply(manufacturingOrderId: string, query: { withRefills?: boolean } = {}): Promise<ManufacturingSupplyPreview> {
      return (await loadManufacturingSupply(manufacturingOrderId, query)).preview;
    },

    // POST /manufacturing-orders/:id/supply — ONE transaction, all or
    // nothing, serialized with Skapa ordrar: the preview unlocked (=
    // `expected`, else 409 supply-changed), the rates and the bought rows'
    // guard BEFORE; then production_plan → the preview again under it →
    // the TOs deepest level first (createManufacturingOrderInTx, each
    // planned) → the lego operations read from the TO's and the new TOs'
    // snapshot → the IO rows per supplier on the oldest open draft or a new
    // one. Lock order: advisory → the TOs' own → IO drafts. After the
    // commit: the TOs' created/released, the IO rows' row_added, the TO's
    // supply_created; then the refills through Skapa ordrar.
    async createManufacturingOrderSupply(
      manufacturingOrderId: string,
      input: CreateManufacturingSupplyInput,
      userId: string
    ): Promise<CreateManufacturingSupplyResult> {
      const writer = deps.supplyPurchase;
      if (!writer) throw new Error("Skapa det som saknas is not wired");
      const done = await serializedOrderCreation(async () => {
        const before = await loadManufacturingSupply(manufacturingOrderId, {});
        if (!before.open) throw new InvalidStatusTransitionError(before.head.orderNumber, before.head.status);
        if (!sameSupplyExpected(before.preview.expected, input.expected)) throw new SupplyChangedError(before.preview);
        if (nothingToSupply(before.preview)) {
          if (input.refills.length > 0) return { orderNumber: before.head.orderNumber, written: null };
          throw new NothingToSupplyError();
        }
        const rates = await prepareSupplyWrite(writer, before.preview.groups);
        const written = await repo.transaction(async (tx) => {
          await lockProductionPlan(tx);
          const locked = await loadManufacturingSupply(manufacturingOrderId, { dbc: tx });
          if (!locked.open) throw new InvalidStatusTransitionError(locked.head.orderNumber, locked.head.status);
          const { preview } = locked;
          if (!sameSupplyExpected(preview.expected, input.expected)) throw new SupplyChangedError(preview);
          const manufacturingOrders: CreateManufacturingSupplyResult["manufacturingOrders"] = [];
          const createdAudits = new Map<string, AuditEntry>();
          const warnings: string[] = preview.manufacture.filter((o) => o.late).map(lateWarning);
          const moByKey = new Map<string, { id: string; quantity: number }>();
          for (const row of creationOrder(preview.manufacture)) {
            const made = await deps.manufacturing.createManufacturingOrderInTx(
              tx,
              { articleId: row.articleId, quantity: row.quantity, dueDate: row.dueDate, note: `Skapad för ${locked.head.orderNumber} (halvfabrikat)` },
              userId
            );
            const quantity = Number(made.quantity);
            moByKey.set(row.key, { id: made.id, quantity });
            manufacturingOrders.push({ id: made.id, orderNumber: made.orderNumber, articleNumber: row.articleNumber, quantity, level: row.level });
            createdAudits.set(made.orderNumber, made.createdAudit);
            warnings.push(...made.releaseWarnings.map((w) => `${made.orderNumber}: ${w}`));
          }
          // Lego: the new TO's operation as snapshotted, or the TO's own
          // pending one (the quantity not yet bought, as previewed) — the
          // supplier must be the preview's.
          const legoOps = await repo.legoOperationsOfOrdersInTx(tx, [manufacturingOrderId, ...[...moByKey.values()].map((m) => m.id)]);
          const groups = supplyOrderGroupsOf(
            preview.groups,
            rates,
            locked.suppliers,
            (line, group) => {
              const mo = line.batchKey ? moByKey.get(line.batchKey) : { id: manufacturingOrderId, quantity: line.quantity };
              const op = legoOps.find((o) => o.manufacturingOrderId === mo?.id && o.sequenceNo === line.sequenceNo);
              if (!mo || !op || op.supplierId !== group.supplierId) return null;
              if (!line.batchKey && !locked.parentOps.some((p) => p.moOperationId === op.moOperationId)) return null;
              return { quantity: mo.quantity, moOperationId: op.moOperationId, unitPrice: op.unitPrice, oneOff: op.oneOff };
            },
            () => new SupplyChangedError(preview)
          );
          const io = groups.length > 0 ? await writer.writeSupplyOrdersInTx(tx, groups, userId) : { ok: true as const, orders: [] };
          if (!io.ok) throw new SupplyChangedError(preview);
          return { preview, manufacturingOrders, createdAudits, warnings, io: io.orders };
        });
        return { orderNumber: before.head.orderNumber, written };
      });
      const makeRefills = () =>
        input.refills.length > 0 ? service.createOrdersFromProposals({ proposals: input.refills }, userId) : Promise.resolve(null);
      const written = done.written;
      if (written === null) {
        return {
          manufacturingOrderId,
          orderNumber: done.orderNumber,
          manufacturingOrders: [],
          purchaseOrders: [],
          warnings: [],
          refill: await makeRefills(),
        };
      }
      // The new orders cover proposals — dropped after the commit.
      cache = null;
      for (const mo of written.manufacturingOrders) {
        const createdAudit = written.createdAudits.get(mo.orderNumber);
        if (createdAudit) await audit.log(createdAudit);
        await audit.log({ entityType: "manufacturing_order", entityId: mo.orderNumber, action: "released", userId });
      }
      await writer.auditSupplyOrders(written.io, userId);
      const nameOf = new Map(written.preview.groups.map((g) => [g.supplierId, g.supplierName]));
      const purchaseOrders = written.io.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        supplierId: o.supplierId,
        supplierName: nameOf.get(o.supplierId) ?? "",
        kind: o.kind,
        created: o.created,
        rowCount: o.rows.length,
      }));
      await audit.log({
        entityType: "manufacturing_order",
        entityId: done.orderNumber,
        action: "supply_created",
        detail: {
          manufacturingOrders: written.manufacturingOrders.map((mo) => mo.orderNumber).join(", "),
          purchaseOrders: purchaseOrders.map((o) => o.orderNumber).join(", "),
          warnings: written.warnings,
        },
        userId,
      });
      const refill = await makeRefills();
      return {
        manufacturingOrderId,
        orderNumber: done.orderNumber,
        manufacturingOrders: written.manufacturingOrders,
        purchaseOrders,
        warnings: written.warnings,
        refill,
      };
    },

    // Skapa saknade halvfabrikat: the preview (GET) — the TOs that would
    // cover what the parent's material needs are left without, the whole
    // structure down. A closed parent has nothing; 404 for an unknown TO.
    async getMissingComponents(manufacturingOrderId: string): Promise<MissingComponentsAnswer> {
      const computed = await computeMissingComponents(manufacturingOrderId);
      if (!computed) throw new ManufacturingOrderNotFoundError(manufacturingOrderId);
      return missingAnswer(computed.preview);
    },

    // Skapa saknade halvfabrikat: the create, all or nothing, in ONE
    // transaction — the production_plan lock FIRST (every create takes it
    // again, reentrant), the preview recomputed with every read bound to the
    // transaction, nothing left ⇒ 409 nothing-to-create, another tree than
    // the client confirmed ⇒ 409 missing-components-changed with the fresh
    // preview, then the TOs deepest level first (children before parents,
    // as the reservation) through the manufacturing module's create — each
    // planned in the transaction. Logged after the commit: `released` per
    // TO and component_orders_created on the parent.
    async createMissingComponents(
      manufacturingOrderId: string,
      input: MissingComponentsRequest,
      userId: string | null
    ): Promise<CreateMissingComponentsResult> {
      const created = await repo.transaction(async (tx) => {
        await lockProductionPlan(tx);
        const computed = await computeMissingComponents(manufacturingOrderId, tx);
        if (!computed) throw new ManufacturingOrderNotFoundError(manufacturingOrderId);
        if (!computed.open) throw new InvalidStatusTransitionError(computed.head.orderNumber, computed.head.status);
        const { preview } = computed;
        if (preview.orders.length === 0) throw new NothingToCreateError();
        if (!sameMissingOrders(preview.orders, input.expected)) throw new MissingComponentsChangedError(missingAnswer(preview));
        const manufacturingOrders: CreateMissingComponentsResult["manufacturingOrders"] = [];
        // Each new TO's `created` entry, logged after the commit (never part of the answer).
        const createdAudits = new Map<string, AuditEntry>();
        const warnings: string[] = preview.orders.filter((o) => o.late).map(lateWarning);
        for (const row of creationOrder(preview.orders)) {
          const made = await deps.manufacturing.createManufacturingOrderInTx(
            tx,
            {
              articleId: row.articleId,
              quantity: row.quantity,
              dueDate: row.dueDate,
              note: `Skapad för ${computed.head.orderNumber} (halvfabrikat)`,
            },
            userId
          );
          manufacturingOrders.push({
            id: made.id,
            orderNumber: made.orderNumber,
            articleNumber: row.articleNumber,
            // The TO's own quantity (prepareCreate rounds to the article's
            // step — orderQuantityFor rounds the same way; this is the authority).
            quantity: Number(made.quantity),
            level: row.level,
          });
          createdAudits.set(made.orderNumber, made.createdAudit);
          warnings.push(...made.releaseWarnings.map((w) => `${made.orderNumber}: ${w}`));
        }
        return { orderNumber: computed.head.orderNumber, manufacturingOrders, warnings, createdAudits };
      });
      // The new TOs cover proposals — dropped after the commit, as in Skapa
      // ordrar (review 2026-11-10).
      cache = null;
      for (const mo of created.manufacturingOrders) {
        const createdAudit = created.createdAudits.get(mo.orderNumber);
        if (createdAudit) await audit.log(createdAudit);
        await audit.log({ entityType: "manufacturing_order", entityId: mo.orderNumber, action: "released", userId });
      }
      await audit.log({
        entityType: "manufacturing_order",
        entityId: created.orderNumber,
        action: "component_orders_created",
        // One readable line in Historik (AuditDetail prints "key: value" and
        // JSON for arrays/objects); each new TO has its own `released` row,
        // and the warnings were shown in the dialog (as for any new TO).
        detail: { orderNumbers: created.manufacturingOrders.map((mo) => mo.orderNumber).join(", ") },
        userId,
      });
      return { manufacturingOrders: created.manufacturingOrders, warnings: created.warnings };
    },

    // One draft IO per primary supplier (Monitor-style grouping) plus one
    // planned TO per manufactured article. No batch transaction on purpose:
    // each order is created through its own service's transaction, partial
    // success keeps the created orders and reports the failures per article.
    async createOrdersFromProposals(
      input: CreatePlanningOrdersInput,
      createdBy: string
    ): Promise<CreatedOrdersResult> {
      return serializedOrderCreation(async () => {
        const result: CreatedOrdersResult = { purchaseOrders: [], manufacturingOrders: [], errors: [], warnings: [] };

        const articleNumbers = new Map(
          (await repo.articleInfoForIds(input.proposals.map((p) => p.articleId))).map((a) => [
            a.articleId,
            a.articleNumber,
          ])
        );
        const numberFor = (articleId: string) => articleNumbers.get(articleId) ?? "";
        const pushError = (articleId: string, message: string) =>
          result.errors.push({ articleId, articleNumber: numberFor(articleId), message });

        // A proposal from the list carries its key: the behovsberäkning is
        // recomputed first (the minute cache may be older than orders another
        // tab or a repeated click just made — this call runs after any earlier
        // one, serializedOrderCreation) and a proposal the fresh result no
        // longer has is refused instead of ordered twice. A proposal still
        // there is created with the user's own quantity.
        let proposals = input.proposals;
        if (proposals.some((p) => p.key !== undefined)) {
          const fresh = await computedRequirements(true).rows;
          const live = new Set(fresh.flatMap((r) => r.proposals.map((p) => p.key)));
          proposals = proposals.filter((p) => {
            if (p.key === undefined || live.has(p.key)) return true;
            pushError(p.articleId, STALE_PROPOSAL_MESSAGE);
            return false;
          });
        }

        const purchaseProposals = proposals.filter((p) => p.kind === "purchase");
        const manufactureProposals = proposals.filter((p) => p.kind === "manufacture");
        const subcontractProposals = proposals.filter((p) => p.kind === "subcontract");
        const configuredProposals = proposals.filter((p) => p.kind === "configured");

        // Tidsfasade förslag (#13): a proposal that carries its needDate is
        // dated from it (the TO's färdigdatum, the IO row's önskade
        // leveransdatum); one without (integrations) from the article's first
        // firm demand, as before. A TO whose earliest possible finish comes
        // after the need is created anyway and reported in `warnings`, exactly
        // like a late IO row — except a reorder-point proposal: it is dated
        // today for no deadline (the list never marks it Passerat), so its
        // floor date is simply "as soon as possible". The same for a
        // forecast-only proposal (Prognos #10): a forecast is not a deadline,
        // and for the safety-stock refill (safety_stock): a floor to restore.
        const today = todayFn();
        const noDeadline = (reason: CreatePlanningOrdersInput["proposals"][number]["reason"]) =>
          reason === "reorder_point" || reason === "safety_stock" || reason === "forecast";
        const pushLateManufacturing = (
          orderNumber: string,
          articleId: string,
          s: DueDateSuggestion | null,
          reason: CreatePlanningOrdersInput["proposals"][number]["reason"]
        ) => {
          if (!s?.late || noDeadline(reason)) return;
          result.warnings.push({
            orderNumber,
            articleNumber: numberFor(articleId),
            demandDate: s.demandDate,
            deliveryDate: s.dueDate,
            message: `Färdigdatumet (${s.dueDate}) hinner inte före behovet (${s.demandDate})`,
          });
        };

        // Konfigurator 4c: configured rows first — they are parents (their TO's
        // material is what the component proposals below were netted against).
        // The manufacturing service derives the structure from the row's own
        // choices and refuses a row whose configuration is no longer valid.
        for (const proposal of configuredProposals) {
          try {
            // The TO is made from the row, so the row must be the configured
            // row OF this proposal's article — the article id is otherwise
            // only used for the result's labels, and a stale or mismatched
            // pair would silently make another article's TO.
            const linked = await repo.salesOrderRowForDueDate(proposal.salesOrderRowId!);
            if (!linked || !linked.configured || linked.articleId !== proposal.articleId) {
              pushError(proposal.articleId, "Kundorderraden hör inte till artikeln eller är inte konfigurerad");
              continue;
            }
            const suggestion = proposal.needDate
              ? await dueDateForNeed(
                  proposal.articleId,
                  proposal.needDate,
                  proposal.quantity,
                  linked.configuration
                    ? { configuration: selectionFromEntries(linked.configuration.selection), key: linked.configuration.key }
                    : null
                )
              : await this.suggestManufacturingDueDate(proposal.articleId, {
                  salesOrderRowId: proposal.salesOrderRowId,
                  quantity: proposal.quantity,
                });
            // onlyUncovered: the proposal may come from a cached list (up to
            // REQUIREMENTS_CACHE_MS old) or a second click — the row's TO is
            // only created for what it still lacks, checked under its lock.
            const mo = await deps.manufacturing.createFromSalesOrderRow(
              proposal.salesOrderRowId!,
              { quantity: proposal.quantity, onlyUncovered: true, ...(suggestion ? { dueDate: suggestion.dueDate } : {}) },
              createdBy
            );
            result.manufacturingOrders.push({
              id: mo.id,
              orderNumber: mo.orderNumber,
              articleNumber: numberFor(proposal.articleId),
              releaseWarnings: mo.releaseWarnings ?? [],
            });
            pushLateManufacturing(mo.orderNumber, proposal.articleId, suggestion, proposal.reason);
          } catch (err) {
            pushError(proposal.articleId, errorMessage(err));
          }
        }

        // TOs FIRST, parents before components (low-level code order, like the
        // MRP's own netting): a new planned TO is material demand in its
        // components' overview, so both a component TO's färdigdatum and a
        // purchased component's önskade leveransdatum (below) land before it.
        // Within a level the proposals keep their order (stable sort) — two
        // week proposals of one article become two TOs.
        if (manufactureProposals.length > 1) {
          const levels = computeLowLevelCodes(await repo.loadBomEdges());
          manufactureProposals.sort((a, b) => (levels.get(a.articleId) ?? 0) - (levels.get(b.articleId) ?? 0));
        }

        for (const proposal of manufactureProposals) {
          try {
            const suggestion = proposal.needDate
              ? await dueDateForNeed(proposal.articleId, proposal.needDate, proposal.quantity, null)
              : await this.suggestManufacturingDueDate(proposal.articleId, { quantity: proposal.quantity });
            const mo = await deps.manufacturing.createManufacturingOrder(
              {
                articleId: proposal.articleId,
                quantity: proposal.quantity,
                note: "Skapad från tillverkningsförslag",
                ...(suggestion ? { dueDate: suggestion.dueDate } : {}),
              },
              createdBy
            );
            result.manufacturingOrders.push({
              id: mo.id,
              orderNumber: mo.orderNumber,
              articleNumber: numberFor(proposal.articleId),
              releaseWarnings: mo.releaseWarnings ?? [],
            });
            pushLateManufacturing(mo.orderNumber, proposal.articleId, suggestion, proposal.reason);
          } catch (err) {
            pushError(proposal.articleId, errorMessage(err));
          }
        }

        const supplierByArticle = new Map(
          (await repo.primarySuppliersForArticles(purchaseProposals.map((p) => p.articleId))).map((s) => [
            s.articleId,
            s,
          ])
        );

        // The raw demand date per purchase proposal: its own needDate, else the
        // article's first firm demand (the TO färdigdatum rule's demand — a
        // KO's ship date or a TO's start), looked up once per article. Only the
        // demand: a purchased article has no manufacturing lead time to load
        // (its arrival is the supplier's, below). A failed lookup is just no
        // date — it must not stop the order (a real problem fails addRow).
        const firstDemandByArticle = new Map<string, Promise<string | null>>();
        const firstDemandDateFor = (articleId: string) => {
          let pending = firstDemandByArticle.get(articleId);
          if (!pending) {
            pending = firmDemandFor(articleId, today, undefined)
              .then(({ demand }) => demand?.date ?? null)
              .catch(() => null);
            firstDemandByArticle.set(articleId, pending);
          }
          return pending;
        };

        type PurchaseRow = {
          articleId: string;
          quantity: number;
          unitPrice: number;
          // The catalog row's currency — compared with the order's below.
          priceCurrency: string;
          demandDate: string | null;
          // A reorder-point or forecast-only proposal: dated, but never
          // reported late (no deadline behind it).
          noDeadline: boolean;
          // The fallback date when the delivery context cannot be loaded (the
          // working day before the demand, today at the earliest — the TO
          // färdigdatum rule, exactly as before fasta leveransdagar).
          fallbackDate: string | null;
        };
        const bySupplier = new Map<string, { supplierName: string; rows: PurchaseRow[] }>();
        for (const proposal of purchaseProposals) {
          const supplier = supplierByArticle.get(proposal.articleId);
          if (!supplier) {
            pushError(proposal.articleId, "Artikeln saknar huvudleverantör");
            continue;
          }
          const demandDate = proposal.needDate ?? (await firstDemandDateFor(proposal.articleId));
          // The working day before the need, today at the earliest (no
          // holidays without the context).
          const before = demandDate ? previousWorkingDay(demandDate, new Set<string>()) : null;
          const fallbackDate = before === null ? null : before < today ? today : before;
          const group = bySupplier.get(supplier.supplierId) ?? { supplierName: supplier.supplierName, rows: [] };
          group.rows.push({
            articleId: proposal.articleId,
            quantity: proposal.quantity,
            // Stafflat: the break for the proposal quantity, else grundpriset.
            unitPrice: resolveSupplierPrice(supplier, proposal.quantity).price ?? 0,
            priceCurrency: supplier.currency,
            demandDate,
            noDeadline: noDeadline(proposal.reason),
            fallbackDate,
          });
          bySupplier.set(supplier.supplierId, group);
        }

        // Önskat leveransdatum: the raw demand date per row, then the latest
        // arrival before it that the supplier's days allow, never earlier than
        // the earliest possible arrival with lead time and transit (late ⇒ a
        // warning). Without settings: the working day before the demand,
        // exactly as before.
        const knownDemands = [...bySupplier.values()].flatMap((g) => g.rows.flatMap((r) => (r.demandDate ? [r.demandDate] : [])));
        const maxLead = Math.max(0, ...[...supplierByArticle.values()].map((s) => s.leadTimeDays ?? 0));
        // The delivery context (defaults + holidays) is a convenience for the
        // dates, never a reason to fail — the TOs above already exist. Without
        // it the rows are dated as before fasta leveransdagar: the TO
        // färdigdatum rule's own date (the working day before the demand).
        const delivery =
          bySupplier.size > 0
            ? await repo.deliveryContext(deliveryHolidayWindow([today, ...knownDemands], maxLead + 60)).catch(() => null)
            : null;

        for (const [supplierId, group] of bySupplier) {
          // Tidsfasade förslag: ONE draft IO per supplier with the rows in
          // need-date order (undated last). An article with proposals in two
          // weeks gets two rows on it, each with its own date — the same
          // article may sit on several rows of an order.
          const bucket = [...group.rows].sort((a, b) =>
            a.demandDate === b.demandDate ? 0 : a.demandDate === null ? 1 : b.demandDate === null ? -1 : a.demandDate < b.demandDate ? -1 : 1
          );
          // The order gets the earliest date; a row whose own date is later
          // keeps it on the row (null = follows the order).
          const dates = bucket.map((row) => {
            const supplier = supplierByArticle.get(row.articleId)!;
            return delivery
              ? suggestPurchaseDeliveryDate({
                  demandDate: row.demandDate,
                  today,
                  leadTimeDays: supplier.leadTimeDays,
                  settings: effectiveDeliverySettings(supplier.supplierDelivery ?? NO_PARTNER_SETTINGS, "supplier", delivery.defaults),
                  offDays: delivery.offDays,
                })
              : { date: row.fallbackDate, late: false };
          });
          const orderDate = dates
            .map((d) => d.date)
            .filter((d): d is string => d !== null)
            .sort()[0];

          let order: { id: string; orderNumber: string; currency?: string };
          try {
            order = await deps.purchase.createPurchaseOrder(
              { supplierId, ...(orderDate ? { expectedDeliveryDate: orderDate } : {}) },
              createdBy
            );
          } catch (err) {
            for (const row of bucket) pushError(row.articleId, errorMessage(err));
            continue;
          }
          let rowCount = 0;
          for (const [i, row] of bucket.entries()) {
            const { date: rowDate, late } = dates[i]!;
            try {
              await deps.purchase.addRow(order.id, {
                articleId: row.articleId,
                quantity: row.quantity,
                // A catalog price in another currency than the order's is not
                // the order's price — 0, as when the price is missing (the IO
                // card's prefill skips the same case).
                unitPrice: order.currency !== undefined && row.priceCurrency !== order.currency ? 0 : row.unitPrice,
                ...(rowDate && rowDate !== orderDate ? { expectedDeliveryDate: rowDate } : {}),
              });
              rowCount += 1;
              if (late && rowDate && row.demandDate && !row.noDeadline) {
                result.warnings.push({
                  orderNumber: order.orderNumber,
                  articleNumber: numberFor(row.articleId),
                  demandDate: row.demandDate,
                  deliveryDate: rowDate,
                  message: `Leveransen (${rowDate}) kommer efter behovet (${row.demandDate})`,
                });
              }
            } catch (err) {
              pushError(row.articleId, errorMessage(err));
            }
          }
          if (rowCount === 0) {
            // Every row failed — don't leave a rowless draft IO in the register
            // and don't report it as created. Best-effort cancel; the row
            // failures above are already reported per article.
            try {
              await deps.purchase.cancel(order.id);
            } catch {
              // The empty draft survives as junk, but the user already gets one
              // error per row; a cancel failure has nothing actionable to add.
            }
            continue;
          }
          result.purchaseOrders.push({
            id: order.id,
            orderNumber: order.orderNumber,
            supplierId,
            supplierName: group.supplierName,
            rowCount,
          });
        }

        // --- Subcontract (lego) proposals: grouped per supplier into ONE
        // draft IO like the purchase proposals, but keyed per MO OPERATION.
        // Supplier and prices are reloaded server-side from the operation
        // snapshot — the client only carries ids and quantities.
        if (subcontractProposals.length > 0) {
          const operationById = new Map(
            (await repo.legoOperationsForIds(subcontractProposals.map((p) => p.moOperationId!))).map((op) => [
              op.moOperationId,
              op,
            ])
          );

          type LegoRow = {
            articleId: string;
            quantity: number;
            unitPrice: number;
            setupPrice?: number;
            moOperationId: string;
          };
          // One draft IO per supplier; two lego operations on the same article
          // become two rows on it.
          const rowsBySupplier = new Map<string, { supplierName: string; rows: LegoRow[] }>();

          for (const proposal of subcontractProposals) {
            const operation = operationById.get(proposal.moOperationId!);
            if (!operation) {
              pushError(proposal.articleId, "Legooperationen finns inte längre eller är redan klar");
              continue;
            }
            if (!operation.supplierId) {
              pushError(
                proposal.articleId,
                `Legooperationen saknar leverantör (${operation.orderNumber} · Op ${operation.sequenceNo})`
              );
              continue;
            }
            const group = rowsBySupplier.get(operation.supplierId) ?? {
              supplierName: operation.supplierName ?? operation.supplierId,
              rows: [],
            };
            const row: LegoRow = {
              articleId: operation.articleId,
              quantity: proposal.quantity,
              unitPrice: operation.unitPrice ?? 0,
              setupPrice: operation.setupPrice ?? undefined,
              moOperationId: operation.moOperationId,
            };
            group.rows.push(row);
            rowsBySupplier.set(operation.supplierId, group);
          }

          // Önskat leveransdatum (user decision 2026-11-04): when the
          // operation must be back from the supplier — backward from the TO's
          // färdigdatum, never before the earliest return when ordered today
          // (legoReturnDates). The dating never fails the call: without it
          // the rows stay undated, as before the rule.
          const returns = await legoReturnDates([...operationById.values()]).catch(() => new Map<string, LegoReturn>());

          for (const [supplierId, group] of rowsBySupplier) {
            // Same shape as the purchase branch: rows in date order (undated
            // last), the order gets the earliest date and a row with a later
            // one keeps its own.
            const bucket = [...group.rows].sort((a, b) => {
              const dateA = returns.get(a.moOperationId)?.date ?? null;
              const dateB = returns.get(b.moOperationId)?.date ?? null;
              return dateA === dateB ? 0 : dateA === null ? 1 : dateB === null ? -1 : dateA < dateB ? -1 : 1;
            });
            const orderDate = bucket
              .map((row) => returns.get(row.moOperationId)?.date ?? null)
              .filter((d): d is string => d !== null)
              .sort()[0];
            let order: { id: string; orderNumber: string; currency?: string; exchangeRate?: string | number };
            try {
              order = await deps.purchase.createPurchaseOrder(
                { supplierId, ...(orderDate ? { expectedDeliveryDate: orderDate } : {}) },
                createdBy
              );
            } catch (err) {
              for (const row of bucket) pushError(row.articleId, errorMessage(err));
              continue;
            }
            // The operation's Styckpris and Ställpris are kronor (the costing
            // reads them as SEK): an order in another currency gets them
            // converted with its own rate (user decision 2026-11-10).
            const toOrderCurrency = legoPriceConverter(order);
            let rowCount = 0;
            for (const row of bucket) {
              const dated = returns.get(row.moOperationId);
              try {
                await deps.purchase.addRow(order.id, {
                  ...row,
                  unitPrice: toOrderCurrency(row.unitPrice, 4),
                  ...(row.setupPrice !== undefined ? { setupPrice: toOrderCurrency(row.setupPrice, 2) } : {}),
                  ...(dated && dated.date !== orderDate ? { expectedDeliveryDate: dated.date } : {}),
                });
                rowCount += 1;
                if (dated?.late && dated.finishDate) {
                  result.warnings.push({
                    orderNumber: order.orderNumber,
                    articleNumber: numberFor(row.articleId),
                    demandDate: dated.finishDate,
                    deliveryDate: dated.date,
                    message: `Leveransen (${dated.date}) kommer efter behovet (${dated.finishDate})`,
                  });
                }
              } catch (err) {
                pushError(row.articleId, errorMessage(err));
              }
            }
            if (rowCount === 0) {
              // Same best-effort cleanup as the purchase branch above.
              try {
                await deps.purchase.cancel(order.id);
              } catch {
                // The empty draft survives as junk; each row already
                // reported its own error.
              }
              continue;
            }
            result.purchaseOrders.push({
              id: order.id,
              orderNumber: order.orderNumber,
              supplierId,
              supplierName: group.supplierName,
              rowCount,
            });
          }
        }

        // The new orders cover the proposals — drop the cached result AFTER
        // they exist, so a read racing the creation can't re-cache the old one.
        cache = null;
        return result;
      });
    },
  };
  return service;
}

export type PlanningService = ReturnType<typeof createPlanningService>;
