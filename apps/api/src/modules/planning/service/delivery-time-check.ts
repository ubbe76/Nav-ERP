// Leveranstidskontroll — the earliest ship and delivery date for a set of
// rows (a sales order, the Ny kundorder form or the stand-alone page) from
// what already exists (the projected balance of stock and open orders after
// the demands already promised — available to promise), the lead time on
// what has to be bought, and free capacity per resource and DAY (#18) for
// what has to be made, all levels down.
//
// Pure, like capacity-calc.ts and article-overview.ts: the planning service
// loads flat rows (the overviews are already on ship dates) and this module
// owns every rule. Capacity is placed through the shared capacity book
// (capacity-book.ts — the same rule Planera uses), but the check itself
// writes nothing: the batches it returns are what a reservation creates
// TOs from.
//
// Alternativa resurser (#15, etapp 3): the check runs twice on the same
// input — with only the routing's ordinarie resources, and with the
// alternatives tried by Valregeln (chooseResource, the förslag's rule with
// the "trial" base). runDeliveryTimeChecks/deliveryTimeAnswer below compose
// the answer: the alternatives count only when they give an earlier
// delivery date.
import { round4, roundUpToMultiple, roundToDecimals } from "@navet/shared";
import { explodeOneLevel, orderQuantityFor, type BomEdge } from "./requirements-calc.js";
import { isFirmOverviewRow, type ArticleOverviewRow } from "./article-overview.js";
import { suppliedPerOrder } from "./stock-control.js";
import {
  orderPlanStatus,
  routingOperationMinutes,
  type CapacityOperationRow,
  type DayScheduleNetRow,
  type HolidayRow,
  type PlannedDay,
  type WeekScheduleDayRow,
} from "./capacity-calc.js";
import {
  chooseResource,
  createCapacityBook,
  MIN_PLAN_MINUTES,
  operationChain,
  type PlanWorkCenter,
  type ResourceCandidate,
} from "./capacity-book.js";
import {
  addWorkingDays,
  deliveryFromShipDate,
  nextWorkingDayOnOrAfter,
  suggestPurchaseDeliveryDate,
  workingDaysBetween,
  type DeliverySettings,
} from "../../system/service/delivery-days.js";

export interface DtcArticle {
  articleId: string;
  articleNumber: string;
  name: string;
  type: "manufactured" | "purchased" | "service";
  rounding: number | null;
  // Orderkvantitet: a BOUGHT shortage is the order-quantity multiple, then
  // Avrundning (orderQuantityFor — the behovsberäkning's rule, so what
  // Skapa det som saknas buys is what Skapa ordrar would). A made batch
  // keeps Avrundning only (the reservation's TOs, as before). Left out =
  // none (the fixtures).
  orderQuantity?: number | null;
  // Styrning (stock-control.ts): a lagerstyrd made article's shortage is
  // dated like any other (made on the book), but it is the behovsberäkning's
  // refill — no batch, and nothing below it is a batch either. Left out =
  // Orderstyrd (the column's default; the pure fixtures).
  stockControlled?: boolean;
}

// Times in minutes (stored min/st, like routing_operations). Kalkyl
// (costing-only) operations are never worked and must not be passed in.
export interface DtcOperation {
  sequenceNo: number;
  workCenterId: string;
  description: string | null;
  setupTime: number;
  runTimePerUnit: number;
  // Alternativa resurser (#15): the routing row's ACTIVE alternatives in
  // rank order, times resolved like the TO's snapshot (the alternative's
  // own, else this operation's). Only tried in the run with alternatives;
  // left out or [] = the operation has none.
  alternatives?: DtcAlternative[];
}

export interface DtcAlternative {
  workCenterId: string;
  setupTime: number;
  runTimePerUnit: number;
}

// An operation step placed on an alternative: the ordinarie it stands in
// for, and the day the ordinarie would have finished (null = not within
// the horizon) — "120 (alternativ till 110, som ger 18 nov)".
export interface DtcAlternativeOf {
  workCenterId: string;
  workCenterCode: string;
  workCenterName: string;
  toDate: string | null;
}

// The resource as the book sees it (code/name/calendar/factor/lead time).
export type DtcWorkCenter = PlanWorkCenter;

export interface DtcSupplier {
  // Skapa det som saknas groups the bought lines per supplier. Left out in
  // the fixtures (the line then has no supplier).
  supplierId?: string;
  supplierName: string;
  leadTimeDays: number | null;
  settings: DeliverySettings; // the supplier's effective delivery days
}

// A TO already linked to a configured row (an earlier reservation, Skapa TO
// from the row): what it makes is this row's, ready when the TO is — its
// planned finish day (the last planned day of its pending operations in
// `existingOperations`), else its due date, or at once when it is done.
export interface DtcLinkedOrder {
  manufacturingOrderId: string;
  orderNumber: string;
  quantity: number;
  dueDate: string | null;
  done: boolean; // finished goods — in stock for the row now
}

// A configured (beställningsvara) row brings its own derived structure; the
// template itself has no pool — a configuration is unique. The service
// rounds the shortage up to the article's step BEFORE deriving (the material
// totals are for the batch quantity), and nets the row's linked TOs with
// uncoveredConfiguredQuantity — the one implementation behovsberäkningen
// uses — so a row that already has its TO is never made twice.
export interface DtcStructure {
  quantity: number; // the batch to make (the TO's quantity); 0 = nothing to make
  operations: DtcOperation[];
  materials: { articleId: string; quantity: number }[]; // totals for `quantity`
  // What the linked TOs cover of the row's quantity, and the TOs themselves
  // (the critical chain names the one that makes the date).
  covered?: { quantity: number; orders: DtcLinkedOrder[] };
}

export interface DtcRowInput {
  key: string;
  articleId: string;
  quantity: number;
  structure?: DtcStructure;
  error?: string; // e.g. an invalid configuration — the row gets no date
  // The delivery date the row is promised or asked for (the row's own, else
  // the order's) — the check then answers Håller / Håller inte against it.
  // Only with a customer: without one there is no delivery date to compare.
  promisedDate?: string;
  // Kundens önskade datum (Önskat leveransdatum, etapp 3, the user's choice
  // 2026-12-12): the check answers against promisedDate (Leveransdatum,
  // which follows the wish until another date is chosen) and says beside it
  // whether the wish holds — the result's `wish`, only when a row's wish
  // differs from its promised date.
  requestedDate?: string;
}

// Håller / Håller inte (leveranstid mot kundens datum, 2026-12-12): a row
// against its promised delivery date. `earliest` is the row's OWN earliest
// delivery — the check's rule per row (ready → ship the working day after,
// from stock today → today; then the customer's delivery days), so the
// latest row's is the order's deliveryDate and "Håller" never contradicts
// "Tidigast". Working days are the company's (mån–fre utom heldagshelger).
export interface DtcRowPromise {
  key: string;
  date: string; // the promised delivery date
  earliest: string | null; // null = no date within the horizon
  holds: boolean; // earliest ≤ date
  marginDays: number | null; // working days to spare when it holds (0 = Håller precis)
  daysLate: number | null; // working days late when it does not, at least 1; null = no date
  // Begränsas av (only when it does not hold): the index in the row's chain
  // of the step that sets the date — the last operation the load pushed
  // later than an empty resource would have finished it, else a bought or
  // incoming first step; null = nothing but the work itself.
  limitStep: number | null;
}

export interface DtcPromise {
  date: string | null; // the rows' common promised date; null when they differ
  holds: boolean; // every row with a date holds
  marginDays: number | null; // the smallest margin, when every row holds
  daysLate: number | null; // the largest lateness; null when it holds or a late row has no date
  lateRows: number;
  rows: DtcRowPromise[];
}

export interface DeliveryTimeCheckInput {
  today: string;
  offDays: ReadonlySet<string>;
  articles: Map<string, DtcArticle>;
  // The article overview (already on ship dates) per article in the tree.
  overviews: Map<string, { onHand: number; rows: ArticleOverviewRow[] }>;
  // Checking an existing order: its own rows are not existing demand.
  excludeSalesOrderId: string | null;
  bomEdges: BomEdge[];
  phantomIds: Set<string>;
  routings: Map<string, DtcOperation[]>;
  workCenters: Map<string, DtcWorkCenter>;
  schedule: { weekScheduleDays: WeekScheduleDayRow[]; daySchedules: DayScheduleNetRow[]; holidays: HolidayRow[] };
  // The open operations — planned ones (plannedDays) count on their
  // planned days, the rest on their due date.
  existingOperations: CapacityOperationRow[];
  // Standardkötid between a batch's operations (nextOperationFloor) — the
  // same chain Planera walks, so the day the check promises is the day a TO
  // created right after gets. The service passes the value its own load
  // read (in the reservation: inside the transaction, under the lock);
  // left out = 0 (the pure tests).
  queueDays?: number;
  suppliers: Map<string, DtcSupplier>;
  customer: DeliverySettings | null;
  rows: DtcRowInput[];
}

export type DtcStep =
  | { kind: "stock"; articleNumber: string; quantity: number; date: string }
  | {
      kind: "supply";
      articleNumber: string;
      quantity: number;
      date: string;
      documentType: ArticleOverviewRow["documentType"];
      documentNumber: string;
      undated: boolean; // the order has no date — counted as available t0
      late: boolean; // the order's date is before t0 — `date` is its own date, the row is ready t0
      isDraft: boolean; // a draft IO — counted, like the requirements calculation does
    }
  | {
      kind: "purchase";
      articleNumber: string;
      quantity: number;
      date: string;
      supplierName: string | null;
      leadTimeDays: number | null;
    }
  | {
      kind: "operation";
      articleNumber: string;
      quantity: number;
      sequenceNo: number;
      description: string | null;
      workCenterCode: string;
      workCenterName: string;
      fromDate: string; // the first day the operation books
      toDate: string; // the day it finishes
      days: PlannedDay[]; // the allocation (what was booked when the horizon was hit)
      date: string;
      // The run with alternatives: the ordinarie this step's resource stands
      // in for, null on the ordinarie. Left out by a run without them;
      // deliveryTimeAnswer sets it (null) on every operation step.
      alternativeOf?: DtcAlternativeOf | null;
    }
  | {
      kind: "subcontract";
      articleNumber: string;
      quantity: number;
      sequenceNo: number;
      description: string | null;
      workCenterCode: string;
      workCenterName: string;
      leadTimeDays: number | null;
      date: string;
    };

export interface DtcRowResult {
  key: string;
  articleId: string;
  articleNumber: string;
  quantity: number;
  readyDate: string | null; // null = no date (horizon, invalid configuration)
  chain: DtcStep[]; // the critical path, earliest step first
  notes: string[];
}

// A shortage the check would make: one TO per batch. Level 1 is the row's
// own article, 2+ the semi-finished parts below it; children come before
// their parents (the order a reservation creates the TOs in). Only batches
// that got a date — a row that hits the horizon has no complete tree — and
// only what is supplied per order: a lagerstyrd article and its subtree are
// dated but never a batch (Styrning, the row's note says so).
export interface DtcBatch {
  key: string; // unique within the result
  rowKey: string; // the row (sales order row) it is made for
  level: number;
  articleId: string;
  articleNumber: string;
  quantity: number; // rounded up to the article's step
  readyDate: string; // the TO's due date
  // Every operation of the batch in sequence order: the resource the run
  // chose (an alternative only in the run with alternatives) and the
  // allocation to write (lego, 0 minutes ⇒ []).
  operations: DtcBatchOperation[];
}

export interface DtcBatchOperation {
  sequenceNo: number;
  workCenterId: string;
  days: PlannedDay[];
  // A lego operation: the day it is back from the supplier in this chain
  // (Skapa det som saknas dates the lego IO row with it). Left out on the
  // own operations.
  returnDate?: string;
  // The run with alternatives: the ordinarie this operation's resource stands
  // in for, null on the ordinarie (left out by a run without them).
  alternativeOf?: DtcAlternativeOf | null;
}

// A bought shortage the order is supplied with (Skapa det som saknas): an
// orderstyrd purchased article short for a row (level 1, a handelsvara) or
// for a batch the check makes. Only what is supplied per order — not under a
// lagerstyrd part, and never a lagerstyrd article itself (stockShortages).
export interface DtcPurchase {
  key: string; // unique within the result
  rowKey: string;
  level: number; // 1 = the row's own article, 2+ = material of a batch
  articleId: string;
  articleNumber: string;
  quantity: number; // orderQuantityFor the shortage
  arrivalDate: string; // the earliest arrival if ordered today (the step's date)
  // When it is needed: the start day of the batch it is material for (its
  // first operation's first booked day), for a row's own article the ship
  // date; null = no date (the batch or the order got none).
  needDate: string | null;
  supplierId: string | null; // the primary supplier, null = none
  parentBatchKey: string | null; // the batch it is material for
}

// A lagerstyrd article the order is short of (Styrning): never supplied per
// order — the behovsberäkning refills it. Dated like any other shortage.
export interface DtcStockShortage {
  rowKey: string;
  articleId: string;
  articleNumber: string;
  type: "purchased" | "manufactured";
  quantity: number;
}

export interface DeliveryTimeCheckResult {
  shipDate: string | null;
  deliveryDate: string | null; // = shipDate without a customer
  rows: DtcRowResult[];
  notes: string[];
  batches: DtcBatch[];
  purchases: DtcPurchase[];
  stockShortages: DtcStockShortage[];
  // Set only when some row has a promisedDate and there is a customer.
  promise?: DtcPromise;
  // Kundens önskade datum: the same verdict against each row's wish (rows
  // without one are left out). Set only when some row's wish differs from
  // its promised date — otherwise it would repeat `promise`.
  wish?: DtcPromise;
}

// What a node (an article quantity) resolves to: when it is ready and the
// critical chain behind that date. readyDate null = it can't be planned.
interface Resolution {
  readyDate: string | null;
  chain: DtcStep[];
}

const EPS = 1e-9;
const maxDate = (a: string, b: string) => (a > b ? a : b);

// A row's notes. The repeating kinds — resources without a week schedule,
// undated supply, articles without a primary supplier, lego resources
// without lead time — are gathered and written as ONE note each: real data
// can name dozens, and a note per resource buries the result.
interface RowNotes {
  other: Set<string>;
  unscheduled: Set<string>; // resource codes without a capacity calendar
  undated: Set<string>; // document numbers of undated supply the row counts on
  late: Set<string>; // document numbers of supply dated before t0 the row counts on
  draft: Set<string>; // document numbers of draft IOs the row counts on
  noSupplier: Set<string>; // article numbers
  noPreparation: Set<string>; // made articles without structure and routing
  legoNoLead: Set<string>; // lego resource codes
  stockControlled: Set<string>; // lagerstyrda made articles short for the row — no batch
}

const newRowNotes = (): RowNotes => ({
  other: new Set(),
  unscheduled: new Set(),
  undated: new Set(),
  late: new Set(),
  draft: new Set(),
  noSupplier: new Set(),
  noPreparation: new Set(),
  legoNoLead: new Set(),
  stockControlled: new Set(),
});

// "a", "a och b", "a, b och c" — sorted so two loads read the same.
function swedishList(items: Set<string>): string {
  const list = [...items].sort((a, b) => a.localeCompare(b, "sv", { numeric: true }));
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} och ${list[list.length - 1]}`;
}

function rowNoteTexts(n: RowNotes): string[] {
  const texts = [...n.other];
  const many = (set: Set<string>) => set.size > 1;
  if (n.unscheduled.size > 0) {
    texts.push(
      `${many(n.unscheduled) ? "Resurserna" : "Resurs"} ${swedishList(n.unscheduled)} saknar veckoschema och timmar per dag — kapaciteten räknas inte`
    );
  }
  if (n.legoNoLead.size > 0) {
    texts.push(
      `${many(n.legoNoLead) ? "Legoresurserna" : "Legoresurs"} ${swedishList(n.legoNoLead)} saknar ledtid — ${many(n.legoNoLead) ? "räknade" : "räknad"} som 0 dagar`
    );
  }
  if (n.noSupplier.size > 0) {
    texts.push(
      `${swedishList(n.noSupplier)} saknar huvudleverantör — ${many(n.noSupplier) ? "räknade som tillgängliga" : "räknad som tillgänglig"} direkt`
    );
  }
  if (n.noPreparation.size > 0) {
    texts.push(
      `${swedishList(n.noPreparation)} saknar beredning — ${many(n.noPreparation) ? "räknade som tillgängliga" : "räknad som tillgänglig"} direkt`
    );
  }
  if (n.stockControlled.size > 0) {
    texts.push(
      many(n.stockControlled)
        ? `${swedishList(n.stockControlled)} är lagerstyrda — fylls på i Tillverkningsförslag, inga tillverkningsordrar för ordern`
        : `${swedishList(n.stockControlled)} är lagerstyrd — fylls på i Tillverkningsförslag, ingen tillverkningsorder för ordern`
    );
  }
  if (n.undated.size > 0) {
    texts.push(
      `${swedishList(n.undated)} saknar datum — ${many(n.undated) ? "räknade som tillgängliga" : "räknad som tillgänglig"} direkt`
    );
  }
  if (n.late.size > 0) {
    texts.push(
      `${swedishList(n.late)} ${many(n.late) ? "är försenade — räknade som tillgängliga" : "är försenad — räknad som tillgänglig"} direkt`
    );
  }
  if (n.draft.size > 0) {
    texts.push(
      `${swedishList(n.draft)} ${many(n.draft) ? "är utkast — räknade som tillgång" : "är ett utkast — räknat som tillgång"}`
    );
  }
  return texts;
}

// --- The pool of one article: available to promise ------------------------
// Everything the overview knows about the article as dated events on the
// projected balance: stock (t0), open supply on its date, existing demand
// on its date (undated demand last, like the overview — it still counts),
// plus what this check has already taken and the rounding surplus it has
// created. What the check may take on a day D is the least projected
// balance on any day from D on — taking it never makes a later promise
// short. So an existing demand only blocks the supply that actually covers
// it; stock that a supply arriving before that demand replaces is free now.
const FAR = "9999-12-31"; // undated demand sorts here

type PoolSource =
  | { kind: "stock" }
  | {
      kind: "supply";
      documentType: ArticleOverviewRow["documentType"];
      documentNumber: string;
      date: string | null; // the order's own date
      undated: boolean;
      late: boolean;
      isDraft: boolean;
    }
  // The rest of a rounded-up shortage (purchase or batch) this check already
  // resolved: the next row or level takes it instead of buying/making again,
  // and points at the same chain.
  | { kind: "surplus"; chain: DtcStep[] };

interface PoolEvent {
  date: string; // ≥ t0
  delta: number; // + supply, − demand (existing or this check's own takes)
  source: PoolSource | null; // null = demand
}

const flagged = (e: PoolEvent) => e.source?.kind === "supply" && (e.source.undated || e.source.late || e.source.isDraft);

interface PoolTake {
  quantity: number; // what could be covered (≤ asked)
  date: string;
  chain: DtcStep[]; // the step that makes the date (stock, the order, or a surplus' chain)
  countsOn: Extract<PoolSource, { kind: "supply" }>[]; // flagged supply the coverage rests on
}

class ArticlePool {
  private readonly events: PoolEvent[] = []; // sorted by date, insertion order within a day

  constructor(private readonly t0: string) {}

  add(event: PoolEvent) {
    let i = this.events.length;
    while (i > 0 && this.events[i - 1]!.date > event.date) i--;
    this.events.splice(i, 0, event);
  }

  // The least projected balance on any day from `date` on. The balance is
  // read at the end of each day (receipts and withdrawals of the same day
  // net), so a supply and the demand it covers on the same day cancel.
  availableFrom(date: string, include: (e: PoolEvent) => boolean = () => true): number {
    let balance = 0;
    let i = 0;
    for (; i < this.events.length && this.events[i]!.date <= date; i++) {
      if (include(this.events[i]!)) balance += this.events[i]!.delta;
    }
    let least = balance;
    while (i < this.events.length) {
      const day = this.events[i]!.date;
      for (; i < this.events.length && this.events[i]!.date === day; i++) {
        if (include(this.events[i]!)) balance += this.events[i]!.delta;
      }
      least = Math.min(least, balance);
    }
    return least;
  }

  // Cover as much of `quantity` as the projected balance ever allows, on the
  // earliest day it allows it, and record the take on that day.
  take(quantity: number, articleNumber: string): PoolTake | null {
    const coverable = Math.min(quantity, this.availableFrom(FAR));
    if (coverable <= EPS) return null;
    const covered = round4(coverable);
    const candidates = [this.t0, ...this.events.filter((e) => e.delta > 0 && e.date > this.t0).map((e) => e.date)];
    let date = FAR;
    for (const d of candidates) {
      if (this.availableFrom(d) >= covered - EPS) {
        date = d;
        break;
      }
    }
    // The first receipt of that day makes the date: stock (always first at
    // t0), else the order or surplus in the overview's order.
    const maker = this.events.find((e) => e.date === date && e.delta > 0 && e.source);
    const source: PoolSource = maker?.source ?? { kind: "stock" };
    const chain: DtcStep[] =
      source.kind === "stock"
        ? [{ kind: "stock", articleNumber, quantity: covered, date }]
        : source.kind === "supply"
          ? [
              {
                kind: "supply",
                articleNumber,
                quantity: covered,
                date: source.date ?? date,
                documentType: source.documentType,
                documentNumber: source.documentNumber,
                undated: source.undated,
                late: source.late,
                isDraft: source.isDraft,
              },
            ]
          : source.chain;
    // Undated, late and draft supply are noted when the coverage rests on
    // them: without all of them (up to the day) the day would not hold.
    const flaggedUpTo = this.events.filter((e) => e.date <= date && flagged(e));
    const countsOn =
      flaggedUpTo.length > 0 && this.availableFrom(date, (e) => !flagged(e)) < covered - EPS
        ? flaggedUpTo.map((e) => e.source as Extract<PoolSource, { kind: "supply" }>)
        : [];
    this.add({ date, delta: -covered, source: null });
    return { quantity: covered, date, chain, countsOn };
  }
}

export interface CheckOptions {
  // Try each operation's alternatives with Valregeln (chooseResource, base
  // "trial": the ordinarie with the load) and book the chosen resource.
  // Off (the default) = only the ordinarie, exactly as before #15.
  alternatives?: boolean;
  // The run with alternatives: only these operations may take one (by
  // choice key, see CheckRun); every other one stays on its ordinarie with
  // no trial. Left out = all — the beskärningspass in runDeliveryTimeChecks
  // narrows it.
  alternativesAt?: ReadonlySet<string>;
}

export function checkDeliveryTime(input: DeliveryTimeCheckInput, options: CheckOptions = {}): DeliveryTimeCheckResult {
  return runCheck(input, options).result;
}

// One run and the operations it put on an alternative, in the order it chose
// them (rows in order, children before parents, operations in sequence).
// A choice key names the operation the same way in every run on the same
// input: the row, the article path from the row's article down to the made
// one (a component under two parents is two keys) and the sequence number.
interface CheckRun {
  result: DeliveryTimeCheckResult;
  alternativeChoices: string[];
}

function runCheck(input: DeliveryTimeCheckInput, options: CheckOptions): CheckRun {
  const { today, offDays } = input;
  const alternativeChoices: string[] = [];
  const t0 = nextWorkingDayOnOrAfter(today, offDays);
  const globalNotes = new Set<string>();
  const batches: DtcBatch[] = [];
  // needDate undefined = not settled yet: its parent batch is still being
  // resolved (settlePurchases), or it is a row's own article (the ship date
  // at the end).
  const purchases: (Omit<DtcPurchase, "needDate"> & { needDate: string | null | undefined })[] = [];
  const stockShortages: DtcStockShortage[] = [];
  // The lines pushed since `mark` still unsettled are the direct material of
  // the batch being resolved: its start day, or null when it got no date.
  function settlePurchases(mark: number, needDate: string | null, parentBatchKey: string | null) {
    for (let i = mark; i < purchases.length; i++) {
      const line = purchases[i]!;
      if (line.needDate !== undefined) continue;
      line.needDate = needDate;
      line.parentBatchKey = parentBatchKey;
    }
  }

  // --- Capacity: the shared book (existing load rolled, this run's own
  // bookings on top) --------------------------------------------------------
  const book = createCapacityBook({
    today,
    offDays,
    workCenters: input.workCenters,
    schedule: input.schedule,
    existingOperations: input.existingOperations,
  });
  const usedResources = new Set<string>();
  // Something is made (an operation placed, a lego operation sent) for the
  // rows: what is made on a day ships the working day after — also when that
  // day is today, which the day-by-day book makes possible (#18; while the
  // plan counted in weeks a made row was never ready before the week's last
  // day, so the question did not arise).
  let makesSomething = false;
  // How many things were made so far — a row made something when it rose
  // while the row was resolved (its own ship rule for Håller / Håller inte).
  let madeCount = 0;
  // Håller / Håller inte: the operations the load pushed later than an
  // empty resource would have finished them (Begränsas av). Only looked for
  // when a row has a promised date — one more trial placement per operation.
  const answersPromise = input.customer !== null && input.rows.some((r) => r.promisedDate || r.requestedDate);
  const waitedSteps = new WeakSet<DtcStep>();

  // --- Pools: the projected balance per article for this check -------------
  const pools = new Map<string, ArticlePool>();
  function poolFor(articleId: string): ArticlePool {
    let pool = pools.get(articleId);
    if (pool) return pool;
    const overview = input.overviews.get(articleId);
    pool = new ArticlePool(t0);
    // Stock is the first event of t0. Negative stock is a shortage today
    // that the first supply fills before anyone may take — a demand.
    if (overview && Math.abs(overview.onHand) > EPS) {
      pool.add({ date: t0, delta: overview.onHand, source: overview.onHand > 0 ? { kind: "stock" } : null });
    }
    for (const row of overview?.rows ?? []) {
      // Prognos (#10): a forecast row never draws from the pool — a promised
      // delivery date rests on firm demand only.
      if (!isFirmOverviewRow(row)) continue;
      if (row.direction === "supply") {
        // Undated supply counts now (the overview counts it too), late
        // supply counts now as well — both flagged so the row can say so.
        pool.add({
          date: row.date === null ? t0 : maxDate(row.date, t0),
          delta: row.quantity,
          source: {
            kind: "supply",
            documentType: row.documentType,
            documentNumber: row.documentNumber,
            date: row.date,
            undated: row.date === null,
            late: row.date !== null && row.date < t0,
            isDraft: row.isDraft,
          },
        });
      } else {
        if (row.kind === "sales_order" && row.documentId === input.excludeSalesOrderId) continue;
        pool.add({ date: row.date === null ? FAR : maxDate(row.date, t0), delta: row.quantity, source: null });
      }
    }
    pools.set(articleId, pool);
    return pool;
  }

  // Operations in sequence order from `materialReady`, each placed through
  // the book. Returns the ready day and one step per operation — or, when
  // the horizon is exceeded, readyDate null with the steps that were planned
  // plus one for the operation that did not fit (its days are the ones
  // searched). The bookings the planned operations made are left in place:
  // the order will be made regardless, and a later row on the same resource
  // should see that load. `allocations` is the batch's plan (one entry per
  // operation, in sequence order).
  function scheduleOperations(
    article: DtcArticle,
    operations: DtcOperation[],
    quantity: number,
    materialReady: string,
    notes: RowNotes,
    choicePrefix: string
  ): { readyDate: string | null; steps: DtcStep[]; allocations: DtcBatch["operations"] } {
    const steps: DtcStep[] = [];
    const allocations: DtcBatch["operations"] = [];
    // The chain Planera walks (operationChain): the first operation may use
    // capacity from the day the material is ready, each next one from the
    // working day after the previous is ready plus the Standardkötid
    // (DeliveryTimeCheckInput.queueDays). Operations without time take no
    // place in it.
    const chain = operationChain(maxDate(materialReady, t0), input.queueDays ?? 0, offDays);
    for (const op of [...operations].sort((a, b) => a.sequenceNo - b.sequenceNo)) {
      const wc = input.workCenters.get(op.workCenterId);
      const code = wc?.code ?? "?";
      const base = {
        articleNumber: article.articleNumber,
        quantity,
        sequenceNo: op.sequenceNo,
        description: op.description,
        workCenterCode: code,
        workCenterName: wc?.name ?? "",
      };
      if (wc?.type === "subcontract") {
        if (wc.leadTimeDays == null) notes.legoNoLead.add(code);
        chain.advance(book.subcontract(wc, chain.floor()));
        makesSomething = true;
        madeCount++;
        const tag = options.alternatives ? { alternativeOf: null } : {};
        steps.push({ kind: "subcontract", ...base, leadTimeDays: wc.leadTimeDays, date: chain.ready });
        allocations.push({ sequenceNo: op.sequenceNo, workCenterId: op.workCenterId, days: [], returnDate: chain.ready, ...tag });
        continue;
      }
      const minutes = routingOperationMinutes(op, quantity);
      const tag = options.alternatives ? { alternativeOf: null } : {};
      if (minutes < MIN_PLAN_MINUTES) {
        steps.push({ kind: "operation", ...base, fromDate: chain.ready, toDate: chain.ready, days: [], date: chain.ready, ...tag });
        allocations.push({ sequenceNo: op.sequenceNo, workCenterId: op.workCenterId, days: [], ...tag });
        continue;
      }
      const floor = chain.floor();
      // Valregeln (the run with alternatives): the ordinarie is the base,
      // tried with the load; only when the load pushes it are the
      // alternatives tried, and one counts only on an earlier day. The
      // chosen resource is booked so the next operation and row see it.
      let target = { wc: wc ?? null, workCenterId: op.workCenterId, minutes, step: base, alternativeOf: null as DtcAlternativeOf | null };
      const choiceKey = `${choicePrefix}#${op.sequenceNo}`;
      if (options.alternatives && (op.alternatives?.length ?? 0) > 0 && (!options.alternativesAt || options.alternativesAt.has(choiceKey))) {
        const candidates: ResourceCandidate[] = [
          { workCenter: wc ?? null, minutes },
          ...op.alternatives!.map((a) => ({
            workCenter: input.workCenters.get(a.workCenterId) ?? null,
            minutes: routingOperationMinutes(a, quantity),
          })),
        ];
        const choice = chooseResource(book, candidates, floor, "trial");
        if (choice.index > 0) {
          alternativeChoices.push(choiceKey);
          const chosen = candidates[choice.index]!.workCenter!;
          target = {
            wc: chosen,
            workCenterId: chosen.workCenterId,
            minutes: candidates[choice.index]!.minutes,
            step: { ...base, workCenterCode: chosen.code, workCenterName: chosen.name },
            alternativeOf: { workCenterId: op.workCenterId, workCenterCode: code, workCenterName: wc?.name ?? "", toDate: choice.baseToDate },
          };
        }
      }
      const onTarget = options.alternatives ? { alternativeOf: target.alternativeOf } : {};
      const placed = book.place(target.wc, target.minutes, { floor });
      if (placed.horizonExceeded) {
        steps.push({
          kind: "operation",
          ...target.step,
          fromDate: placed.searchedFrom,
          toDate: placed.searchedTo,
          days: placed.partial,
          date: placed.searchedTo,
          ...onTarget,
        });
        return { readyDate: null, steps, allocations };
      }
      if (placed.unscheduled) notes.unscheduled.add(target.step.workCenterCode);
      else usedResources.add(target.wc!.workCenterId);
      // Ready the day its last minute is placed (never the week's last day).
      chain.advance(placed.readyDate);
      makesSomething = true;
      madeCount++;
      const step: DtcStep = { kind: "operation", ...target.step, fromDate: placed.fromDate, toDate: placed.toDate, days: placed.days, date: chain.ready, ...onTarget };
      if (answersPromise && !placed.unscheduled) {
        const bare = book.peek(target.wc, target.minutes, { floor, ignoreLoad: true });
        if (!bare.horizonExceeded && placed.toDate > bare.toDate) waitedSteps.add(step);
      }
      steps.push(step);
      allocations.push({ sequenceNo: op.sequenceNo, workCenterId: target.workCenterId, days: placed.days, ...onTarget });
    }
    return { readyDate: chain.ready, steps, allocations };
  }

  // A shortage of `quantity` on an article: bought, made or always there.
  // `path` is the chain of parents being made (cycle guard and the batch's
  // level: 1 = the row's article, 2+ = a semi-finished part under it).
  // `perOrder` = the parents are made for the order (no lagerstyrd one
  // above): only then is a made shortage a batch (suppliedPerOrder).
  function resolveShortage(
    article: DtcArticle,
    quantity: number,
    notes: RowNotes,
    path: Set<string>,
    rowKey: string,
    perOrder: boolean,
    structure?: DtcStructure
  ): Resolution {
    if (article.type === "service") return { readyDate: t0, chain: [] };
    if (article.type === "purchased" && !structure) {
      const supplier = input.suppliers.get(article.articleId);
      if (!supplier) notes.noSupplier.add(article.articleNumber);
      const date =
        suggestPurchaseDeliveryDate({
          demandDate: null,
          today,
          leadTimeDays: supplier?.leadTimeDays ?? 0,
          settings: supplier?.settings ?? { weekdays: [], mode: "arrival", transitDays: 0 },
          offDays,
        }).date ?? t0;
      // Skapa det som saknas: an orderstyrd article is bought for the order,
      // a lagerstyrd one is the behovsberäkning's refill (Styrning).
      if (perOrder) {
        if (suppliedPerOrder({ stockControlled: article.stockControlled === true })) {
          purchases.push({
            key: `${rowKey}:p:${purchases.length}`,
            rowKey,
            level: path.size + 1,
            articleId: article.articleId,
            articleNumber: article.articleNumber,
            quantity,
            arrivalDate: date,
            needDate: undefined,
            supplierId: supplier?.supplierId ?? null,
            parentBatchKey: null,
          });
        } else {
          stockShortages.push({ rowKey, articleId: article.articleId, articleNumber: article.articleNumber, type: "purchased", quantity });
        }
      }
      return {
        readyDate: date,
        chain: [
          {
            kind: "purchase",
            articleNumber: article.articleNumber,
            quantity,
            date,
            supplierName: supplier?.supplierName ?? null,
            leadTimeDays: supplier?.leadTimeDays ?? null,
          },
        ],
      };
    }
    // Made: its material (all levels), then its operations.
    if (path.has(article.articleId)) {
      throw new Error(`Cyclic BOM detected at article ${article.articleId} — this should be impossible`);
    }
    const nextPath = new Set(path).add(article.articleId);
    // A configured row is always made for its order; a lagerstyrd article
    // is the behovsberäkning's refill — dated the same, never a batch.
    const ownPerOrder = perOrder && (structure !== undefined || suppliedPerOrder({ stockControlled: article.stockControlled === true }));
    if (perOrder && !ownPerOrder) {
      notes.stockControlled.add(article.articleNumber);
      stockShortages.push({ rowKey, articleId: article.articleId, articleNumber: article.articleNumber, type: "manufactured", quantity });
    }
    const purchaseMark = purchases.length;
    const components = structure
      ? new Map(structure.materials.map((m) => [m.articleId, m.quantity] as const))
      : explodeOneLevel(input.bomEdges, input.phantomIds, article.articleId, quantity);
    let materialReady = t0;
    let critical: DtcStep[] = [];
    for (const [componentId, componentQuantity] of components) {
      const component = input.articles.get(componentId);
      if (!component) continue;
      const resolved = resolveNeed(component, componentQuantity, notes, nextPath, rowKey, ownPerOrder);
      if (resolved.readyDate === null) {
        settlePurchases(purchaseMark, null, null);
        return { readyDate: null, chain: resolved.chain };
      }
      if (resolved.readyDate > materialReady) {
        materialReady = resolved.readyDate;
        critical = resolved.chain;
      }
    }
    const operations = structure ? structure.operations : (input.routings.get(article.articleId) ?? []);
    // No structure and no routing: nothing to make a TO of — counted as
    // available at once (the note says so), no batch.
    if (!structure && components.size === 0 && operations.length === 0) {
      notes.noPreparation.add(article.articleNumber);
      return { readyDate: t0, chain: [] };
    }
    const scheduled = scheduleOperations(article, operations, quantity, materialReady, notes, `${rowKey}|${[...nextPath].join("/")}`);
    // The material is needed the day the first operation starts (its first
    // booked day; a lego operation first, or no time: the chain's floor).
    const firstStep = scheduled.steps[0];
    const startDate = firstStep?.kind === "operation" ? firstStep.fromDate : maxDate(materialReady, t0);
    if (scheduled.readyDate === null) {
      notes.other.add("Kapaciteten räcker inte inom två år");
      settlePurchases(purchaseMark, null, null);
    } else if (!ownPerOrder) {
      settlePurchases(purchaseMark, startDate, null);
    } else {
      // The components' batches were pushed while resolving them above —
      // children before this parent.
      const level = nextPath.size;
      const batchKey = `${rowKey}:${level}:${article.articleId}:${batches.length}`;
      settlePurchases(purchaseMark, startDate, batchKey);
      batches.push({
        key: batchKey,
        rowKey,
        level,
        articleId: article.articleId,
        articleNumber: article.articleNumber,
        quantity,
        readyDate: scheduled.readyDate,
        operations: scheduled.allocations,
      });
    }
    return { readyDate: scheduled.readyDate, chain: [...critical, ...scheduled.steps] };
  }

  // A need of `quantity`: first what the projected balance allows, then a
  // shortage. The shortage is rounded up to the article's step and the
  // surplus goes back into the pool on the shortage's ready date.
  function resolveNeed(
    article: DtcArticle,
    quantity: number,
    notes: RowNotes,
    path: Set<string>,
    rowKey: string,
    perOrder: boolean
  ): Resolution {
    if (article.type === "service") return { readyDate: t0, chain: [] };
    const pool = poolFor(article.articleId);
    const taken = pool.take(quantity, article.articleNumber);
    let covered: Resolution = { readyDate: null, chain: [] };
    if (taken) {
      covered = { readyDate: taken.date, chain: taken.chain };
      for (const s of taken.countsOn) {
        if (s.undated) notes.undated.add(s.documentNumber);
        if (s.late) notes.late.add(s.documentNumber);
        if (s.isDraft) notes.draft.add(s.documentNumber);
      }
    }
    const rest = round4(quantity - (taken?.quantity ?? 0));
    if (rest <= EPS) return covered;
    // Bought: the order-quantity multiple, then Avrundning (the
    // behovsberäkning's rule); made: Avrundning, as the reservation's TO.
    const shortage =
      article.type === "purchased"
        ? orderQuantityFor(rest, { orderQuantity: article.orderQuantity ?? null, rounding: article.rounding })
        : roundUpToMultiple(rest, article.rounding);
    const made = resolveShortage(article, shortage, notes, path, rowKey, perOrder);
    if (made.readyDate !== null && shortage - rest > EPS) {
      pool.add({ date: made.readyDate, delta: round4(shortage - rest), source: { kind: "surplus", chain: made.chain } });
    }
    if (made.readyDate === null || covered.readyDate === null || made.readyDate >= covered.readyDate) return made;
    return covered;
  }

  // The day a linked TO is ready: its planned finish as Sen and pegging read
  // it (orderPlanStatus — the last day of its pending operations' remaining
  // allocation, a lego operation after them through the chain's floor with
  // the Standardkötid and its own Ledtid + Kötid), never before t0. A TO
  // with a pending operation that lacks a plan has no finish: then the last
  // planned day it has, else its due date (null = undated).
  function linkedOrderReady(order: DtcLinkedOrder): string | null {
    const own = input.existingOperations.filter((op) => op.manufacturingOrderId === order.manufacturingOrderId);
    let last: string | null = null;
    for (const op of own) {
      if (op.operationStatus !== "pending") continue;
      for (const d of op.plannedDays ?? []) {
        if (last === null || d.date > last) last = d.date;
      }
    }
    if (last === null) return order.dueDate;
    const status = orderPlanStatus(own, { today, offDays, workCenters: input.workCenters, queueDays: input.queueDays ?? 0 });
    return maxDate(status.planned && status.plannedFinish !== null ? status.plannedFinish : last, t0);
  }

  // A configured row: first what its linked TOs already make (a private
  // pool — the template's stock is other configurations'), then the batch.
  function resolveConfigured(article: DtcArticle, row: DtcRowInput, structure: DtcStructure, notes: RowNotes): Resolution {
    let covered: Resolution = { readyDate: null, chain: [] };
    if (structure.covered && structure.covered.quantity > EPS && structure.covered.orders.length > 0) {
      const pool = new ArticlePool(t0);
      for (const order of structure.covered.orders) {
        const ready = order.done ? t0 : linkedOrderReady(order);
        pool.add({
          date: ready === null ? t0 : maxDate(ready, t0),
          delta: order.quantity,
          source: {
            kind: "supply",
            documentType: "manufacturing_order",
            documentNumber: order.orderNumber,
            date: ready,
            undated: ready === null,
            late: ready !== null && ready < t0,
            isDraft: false,
          },
        });
      }
      const taken = pool.take(structure.covered.quantity, article.articleNumber);
      covered = { readyDate: taken?.date ?? t0, chain: taken?.chain ?? [] };
      for (const s of taken?.countsOn ?? []) {
        if (s.undated) notes.undated.add(s.documentNumber);
        if (s.late) notes.late.add(s.documentNumber);
      }
    }
    if (structure.quantity <= EPS) return covered.readyDate === null ? { readyDate: t0, chain: [] } : covered;
    const made = resolveShortage(article, structure.quantity, notes, new Set(), row.key, true, structure);
    if (made.readyDate === null || covered.readyDate === null || made.readyDate >= covered.readyDate) return made;
    return covered;
  }

  // --- Rows ----------------------------------------------------------------
  const rowMakes = new Map<string, boolean>();
  const rows: DtcRowResult[] = input.rows.map((row) => {
    const article = input.articles.get(row.articleId);
    const notes = newRowNotes();
    const articleNumber = article?.articleNumber ?? "";
    if (row.error || !article) {
      if (row.error) notes.other.add(row.error);
      return { key: row.key, articleId: row.articleId, articleNumber, quantity: row.quantity, readyDate: null, chain: [], notes: rowNoteTexts(notes) };
    }
    const madeBefore = madeCount;
    const resolved = row.structure
      ? resolveConfigured(article, row, row.structure, notes)
      : resolveNeed(article, row.quantity, notes, new Set(), row.key, true);
    rowMakes.set(row.key, madeCount > madeBefore);
    return {
      key: row.key,
      articleId: row.articleId,
      articleNumber,
      quantity: row.quantity,
      readyDate: resolved.readyDate,
      chain: resolved.chain,
      notes: rowNoteTexts(notes),
    };
  });

  for (const wcId of usedResources) {
    const minutes = book.undatedMinutes(wcId);
    if (minutes > EPS) {
      const wc = input.workCenters.get(wcId)!;
      const hours = roundToDecimals(minutes / 60, 1).toLocaleString("sv-SE");
      globalNotes.add(`Resurs ${wc.code} har ${hours} h beläggning utan datum som inte räknas`);
    }
  }

  // Ready from stock today ⇒ ship today; anything arriving or made on a day
  // ships the working day after (the färdigdatum rule mirrored) — a row made
  // today included (makesSomething).
  let shipDate: string | null = null;
  if (rows.length > 0 && rows.every((r) => r.readyDate !== null)) {
    const latest = rows.reduce((d, r) => maxDate(d, r.readyDate!), t0);
    shipDate = latest <= t0 && !makesSomething ? t0 : addWorkingDays(latest, 1, offDays);
  }
  const deliveryDate =
    shipDate === null ? null : input.customer ? deliveryFromShipDate(shipDate, input.customer, offDays) : shipDate;
  // A row's own bought article is needed on the ship date.
  settlePurchases(0, shipDate, null);
  // Begränsas av: the last operation that waited for capacity, else a
  // bought or incoming first step (the material), else nothing.
  const limitStepOf = (chain: DtcStep[]): number | null => {
    for (let i = chain.length - 1; i >= 0; i--) if (waitedSteps.has(chain[i]!)) return i;
    const first = chain[0];
    if (first && (first.kind === "purchase" || (first.kind === "supply" && !first.undated && first.date > t0))) return 0;
    return null;
  };
  const promisedOf = new Map(input.rows.map((r) => [r.key, r.promisedDate]));
  const requestedOf = new Map(input.rows.map((r) => [r.key, r.requestedDate]));
  const verdict = (dateOf: ReadonlyMap<string, string | undefined>) =>
    promiseOf(
      rows.map((r) => ({
        key: r.key,
        promisedDate: dateOf.get(r.key),
        readyDate: r.readyDate,
        makes: rowMakes.get(r.key) ?? false,
        limitStep: limitStepOf(r.chain),
      })),
      { t0, offDays, customer: input.customer! }
    );
  const promise = answersPromise ? verdict(promisedOf) : null;
  const wishDiffers = input.rows.some((r) => r.requestedDate !== undefined && r.requestedDate !== r.promisedDate);
  const wish = answersPromise && wishDiffers ? verdict(requestedOf) : null;
  return {
    result: {
      shipDate,
      deliveryDate,
      rows,
      notes: [...globalNotes],
      batches,
      purchases: purchases.map((p) => ({ ...p, needDate: p.needDate ?? null })),
      stockShortages,
      ...(promise ? { promise } : {}),
      ...(wish ? { wish } : {}),
    },
    alternativeChoices,
  };
}

// Håller / Håller inte. A row's earliest delivery follows the order's ship
// rule applied to the row alone: ready from stock today ⇒ ships today,
// anything arriving or made ships the working day after it is ready. The
// latest row's ship day is therefore the order's (same rule, same days).
// Rows without a promised date get no verdict; none at all ⇒ null.
export function promiseOf(
  rows: { key: string; promisedDate: string | undefined; readyDate: string | null; makes: boolean; limitStep: number | null }[],
  ctx: { t0: string; offDays: ReadonlySet<string>; customer: DeliverySettings }
): DtcPromise | null {
  const verdicts: DtcRowPromise[] = [];
  for (const r of rows) {
    if (!r.promisedDate) continue;
    let earliest: string | null = null;
    if (r.readyDate !== null) {
      const ready = maxDate(r.readyDate, ctx.t0);
      const ship = ready <= ctx.t0 && !r.makes ? ctx.t0 : addWorkingDays(ready, 1, ctx.offDays);
      earliest = deliveryFromShipDate(ship, ctx.customer, ctx.offDays);
    }
    const holds = earliest !== null && earliest <= r.promisedDate;
    verdicts.push({
      key: r.key,
      date: r.promisedDate,
      earliest,
      holds,
      marginDays: holds ? workingDaysBetween(earliest!, r.promisedDate, ctx.offDays) : null,
      // A delivery day after the promised one is late even when no working
      // day lies between (a Saturday after a Friday): at least 1.
      daysLate: holds || earliest === null ? null : Math.max(1, workingDaysBetween(r.promisedDate, earliest, ctx.offDays)),
      limitStep: holds ? null : r.limitStep,
    });
  }
  if (verdicts.length === 0) return null;
  const late = verdicts.filter((v) => !v.holds);
  const dates = new Set(verdicts.map((v) => v.date));
  return {
    date: dates.size === 1 ? verdicts[0]!.date : null,
    holds: late.length === 0,
    marginDays: late.length === 0 ? Math.min(...verdicts.map((v) => v.marginDays!)) : null,
    daysLate: late.length === 0 || late.some((v) => v.daysLate === null) ? null : Math.max(...late.map((v) => v.daysLate!)),
    lateRows: late.length,
    rows: verdicts,
  };
}

// --- Alternativa resurser: the two runs and the answer (#15, etapp 3) ----

// Does any operation the check may place have an alternative? Without one
// the check runs once, exactly as before #15.
function hasAlternatives(input: DeliveryTimeCheckInput): boolean {
  const any = (ops: DtcOperation[]) => ops.some((o) => (o.alternatives?.length ?? 0) > 0);
  return [...input.routings.values()].some(any) || input.rows.some((r) => r.structure !== undefined && any(r.structure.operations));
}

export interface DeliveryTimeRuns {
  ordinary: DeliveryTimeCheckResult; // only the routing's ordinarie resources
  // null = no operation has an alternative. When it gives the earlier
  // delivery date this is the PRUNED run (pruneAlternatives): only the
  // alternatives the date needs.
  withAlternatives: DeliveryTimeCheckResult | null;
  // The resources by id — the answer names each batch operation's resource.
  workCenters: ReadonlyMap<string, Pick<DtcWorkCenter, "code" | "name">>;
}

// Both runs on the SAME input (each with its own book). Pure, so the check
// and the reservation's run under the lock give the same answer on the same
// data — the beskärningspass included, so the answer and the reservation
// write the same alternatives.
export function runDeliveryTimeChecks(input: DeliveryTimeCheckInput): DeliveryTimeRuns {
  const ordinary = checkDeliveryTime(input);
  let withAlternatives: DeliveryTimeCheckResult | null = null;
  if (hasAlternatives(input)) {
    const full = runCheck(input, { alternatives: true });
    withAlternatives = alternativesGiveEarlierDate({ ordinary, withAlternatives: full.result })
      ? pruneAlternatives(input, full)
      : full.result;
  }
  return { ordinary, withAlternatives, workCenters: input.workCenters };
}

// Beskärningspasset (granskningen av etapp 3): the greedy run puts every
// operation whose ordinarie is full on an alternative — also on rows that do
// not decide the delivery date, and the reservation would write Vald för
// hand on each of them. In a fixed order (the order the full run chose them)
// each alternative is put back on its ordinarie, the run redone, and the
// restore kept as long as the delivery date holds (no later than the full
// run's). The allowed set only shrinks — a later run may never take an
// alternative the full run did not — so one pass is complete, and what is
// left is the alternatives the date needs. Deterministic: the same input
// gives the same pass, in the check and in the reservation's run.
function pruneAlternatives(input: DeliveryTimeCheckInput, full: CheckRun): DeliveryTimeCheckResult {
  const target = full.result.deliveryDate!;
  let allowed = new Set(full.alternativeChoices);
  let kept = full.result;
  for (const key of full.alternativeChoices) {
    const narrower = new Set(allowed);
    narrower.delete(key);
    const trial = runCheck(input, { alternatives: true, alternativesAt: narrower }).result;
    if (trial.deliveryDate !== null && trial.deliveryDate <= target) {
      allowed = narrower;
      kept = trial;
    }
  }
  return kept;
}

// The answer POST /delivery-time-check gives (and the run the reservation
// writes). The alternatives count only when they give an EARLIER delivery
// date than the ordinarie alone (or a date where the ordinarie gives none
// within the horizon) — Valregeln's "earlier or not at all" for the whole
// promise: when they do not, the answer is the ordinarie run, with no
// alternative anywhere, and the reservation makes its TOs on the ordinarie.
// When they do, the run is the pruned one (runDeliveryTimeChecks): only the
// operations the date needs are on an alternative.
// A batch operation as the answer gives it: the resource it was placed on,
// named, and the ordinarie it stands in for (null = on the ordinarie) — every
// operation, not only the critical chain's.
export interface AnsweredBatchOperation extends DtcBatchOperation {
  workCenterCode: string;
  workCenterName: string;
  alternativeOf: DtcAlternativeOf | null;
}

export interface DeliveryTimeAnswer extends Omit<DeliveryTimeCheckResult, "rows" | "batches"> {
  batches: (Omit<DtcBatch, "operations"> & { operations: AnsweredBatchOperation[] })[];
  // The dates, rows, chains and batches rest on alternatives.
  usesAlternatives: boolean;
  // With only the ordinarie resources — set only when usesAlternatives
  // (null otherwise: the same dates); with usesAlternatives a null means the
  // ordinarie gives no date within the horizon.
  ordinaryShipDate: string | null;
  ordinaryDeliveryDate: string | null;
  // Håller / Håller inte with only the ordinarie — set only when
  // usesAlternatives and the check had a promised date ("Håller med
  // alternativa resurser" when this one does not hold).
  ordinaryPromise?: DtcPromise;
  // Kundens önskade datum with only the ordinarie (as ordinaryPromise).
  ordinaryWish?: DtcPromise;
  rows: (DtcRowResult & { ordinaryReadyDate: string | null })[]; // the row's ready day with only the ordinarie
}

export function alternativesGiveEarlierDate(runs: Pick<DeliveryTimeRuns, "ordinary" | "withAlternatives">): boolean {
  const alt = runs.withAlternatives;
  if (alt === null || alt.deliveryDate === null) return false;
  return runs.ordinary.deliveryDate === null || alt.deliveryDate < runs.ordinary.deliveryDate;
}

// `useAlternatives` false = the ordinarie run whatever the alternatives give
// (the reservation of a user who chose Med ordinarie resurser).
export function deliveryTimeAnswer(runs: DeliveryTimeRuns, useAlternatives = true): DeliveryTimeAnswer {
  const usesAlternatives = useAlternatives && alternativesGiveEarlierDate(runs);
  const primary = usesAlternatives ? runs.withAlternatives! : runs.ordinary;
  const ordinaryReady = new Map(runs.ordinary.rows.map((r) => [r.key, r.readyDate]));
  return {
    ...primary,
    rows: primary.rows.map((r) => ({
      ...r,
      chain: r.chain.map((step) => (step.kind === "operation" ? { ...step, alternativeOf: step.alternativeOf ?? null } : step)),
      ordinaryReadyDate: ordinaryReady.get(r.key) ?? null,
    })),
    batches: primary.batches.map((b) => ({
      ...b,
      operations: b.operations.map((o) => ({
        ...o,
        workCenterCode: runs.workCenters.get(o.workCenterId)?.code ?? "?",
        workCenterName: runs.workCenters.get(o.workCenterId)?.name ?? "",
        alternativeOf: o.alternativeOf ?? null,
      })),
    })),
    usesAlternatives,
    ordinaryShipDate: usesAlternatives ? runs.ordinary.shipDate : null,
    ordinaryDeliveryDate: usesAlternatives ? runs.ordinary.deliveryDate : null,
    ...(usesAlternatives && runs.ordinary.promise ? { ordinaryPromise: runs.ordinary.promise } : {}),
    ...(usesAlternatives && runs.ordinary.wish ? { ordinaryWish: runs.ordinary.wish } : {}),
  };
}
