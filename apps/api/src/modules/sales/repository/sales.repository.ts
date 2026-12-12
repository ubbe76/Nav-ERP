import { batchTrackedSql, trackedSql } from "../../stock/service/batch-tracking.js";
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, exists, getTableColumns, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { customerArticleNumberMap } from "./customer-article-numbers.js";
import { readArticleSalesPrices, replaceArticleCustomerPrices, replaceArticlePriceListRows } from "./article-sales-prices.js";
import {
  articleGroups,
  articles,
  carriers,
  configuratorVariants,
  costCenters,
  projects,
  customerContacts,
  customerDeliveryAddresses,
  customerArticleNumbers,
  customerPrices,
  customers,
  deliveries,
  deliveryRowLocations,
  deliveryRowSerials,
  deliveryRows,
  deliveryTerms,
  freightProducts,
  invoiceRows,
  invoices,
  manufacturingOrders,
  paymentTerms,
  priceListRows,
  priceLists,
  quoteLossReasons,
  salesOrderRows,
  salesOrders,
  shipmentDeliveries,
  shipments,
  stockBatches,
  stockLocations,
  stockTransactions,
  units,
  users,
  warehouses,
  type Db,
} from "@navet/db";
import {
  ilikePattern,
  isLiveQuoteStatus,
  isSalesOrderEditableStatus,
  salesDocumentKind,
  type ArticleCustomerPricesInput,
  type ArticlePriceListRowsInput,
  type CreateContactInput,
  type CustomerChangePreview,
  type CreateCustomerInput,
  type CreateDeliveryAddressInput,
  type CreatePriceListInput,
  type CreateQuoteInput,
  type CreateSalesOrderRowInput,
  type CustomerPriceInput,
  type ListPriceListsQuery,
  type ListCustomersQuery,
  type ListSalesOrdersQuery,
  splitLateFilter,
  type NewDeliveryAddressInput,
  type OrderRowConfiguration,
  type PalletCardCode,
  type OrderRowConfigurationCost,
  type PriceListRowInput,
  type SalesDocumentKind,
  type SalesOrderStatus,
  type SalesRowPriceOrigin,
  type UpdateContactInput,
  type UpdateCustomerInput,
  type UpdateCustomerPriceInput,
  type UpdateDeliveryAddressInput,
  type UpdatePriceListInput,
  type UpdatePriceListRowInput,
  type UpdateSalesOrderHeaderInput,
  type UpdateSalesOrderRowInput,
  isSalesOrderDeliverableStatus,
} from "@navet/shared";
import { orderHasProduction } from "./order-production.js";
import { salesOrderLate } from "../../planning/repository/late-orders.js";
import { documentKindSql } from "./document-kind.js";
import { changeOrderCustomer, loadCustomerChangeFacts } from "./customer-change.js";
import { customerCopySource, insertCustomerCopyRelated, type CustomerCopyRelated } from "./partner-copy.js";
import {
  assertInvoiceCustomerForCustomer,
  billToCustomerIdSql,
  listInvoiceCustomerFor,
  loadInvoiceCustomerChoice,
} from "./invoice-customer.js";
import { getNextOrderNumber, insertWithSeriesNumber } from "../../system/service/number-series.js";
import { pluginEvents } from "../../system/service/plugin-events.js";
import { resolveDimensions, type DimensionInput, type ResolveDimensionsOptions } from "../../economy/service/dimension-check.js";
import { resolveStockLocation } from "../../stock/service/location-resolver.js";
import { deactivateEmptyLocation } from "../../stock/service/location-lifecycle.js";
import { assertLocationNotUnderCount } from "../../stock/service/count-guard.js";
import { allocateOutflowLocations, lockArticlesForOutflow } from "../../stock/service/outflow-locations.js";
import { compareBatches } from "../../stock/service/outflow-allocation.js";
import { ArticleNotSerialTrackedError } from "../../stock/service/batch.errors.js";
import { deliveryRowSerialNumbers } from "./delivered-batches.js";
import {
  assertSerialsOutOfStock,
  assignDeliverySerials,
  deliverySerialArticles,
  lockSerialSeries,
  lockSerials,
  previewSerialNumbers,
} from "../../stock/service/serial-numbers.js";
import { batchAgeDateSql } from "../../stock/repository/batch-balances.js";
import { isStockedArticle, stockedArticleIds } from "../../stock/service/stocked-article.js";
import {
  PriceListInUseError,
  RowHasManufacturingOrdersError,
  SalesOrderCancelHasDeliveriesError,
  SalesOrderCurrencyChangedError,
  SalesOrderMarkupsChangedError,
  SalesOrderRowsLockedError,
} from "../service/sales.errors.js";
import type { PriceMarkups } from "../service/price-resolver.js";
import { isForeignKeyViolation, isUniqueViolation } from "../../system/service/db-errors.js";
import { loadDeliveryContext } from "../../system/repository/delivery-context.js";
import { getInvoicedQuantitiesWith } from "./invoice.repository.js";
import { loadVatCodeBook } from "../../economy/repository/vat-codes.js";
import { articleVatRateSql } from "../../article/repository/article-vat-rate.js";
import { round4 } from "@navet/shared";

// users joined a second time for "who marked the quote lost" (the order's
// created_by is not the same person).
const lostByUser = alias(users, "lost_by_user");
// Kostnadsställen och projekt: the order header's objects as { id, code, name }.
const orderCostCenters = alias(costCenters, "order_cost_centers");
const orderProjects = alias(projects, "order_projects");
// Skapa kundorder från offert: the quote an order was created from.
const sourceQuotes = alias(salesOrders, "source_quotes");
// Fakturakund (0230): the customer an order is invoiced to, when not the orderer.
const invoiceCustomers = alias(customers, "invoice_customers");
// …and the paying customer's own payment term, for the order's snapshot.
const customerInvoiceCustomers = alias(customers, "customer_invoice_customers");

// A plain sales_orders row (from insert/update … returning) with its derived
// document kind, so every write path answers in the same shape as the reads.
function withDocumentKind<T extends { status: SalesOrderStatus; orderNumber: string; quoteNumber: string | null }>(
  row: T
): T & { documentKind: SalesDocumentKind } {
  return { ...row, documentKind: salesDocumentKind(row) };
}

// Statuses that make a row an order: leaving a quote for one of these
// gives an OF- numbered quote its KO- number (updateStatus).
const ORDER_STATUSES: readonly SalesOrderStatus[] = ["confirmed", "in_production", "delivered", "invoiced"];

// Leveranstillfälle (delivery occasion) — C2. The whole batch is one
// transaction: every row goes through the exact per-row guard/lock/booking
// sequence deliverGoods used to run standalone (over-delivery guard, stock
// booking, location cleanup), and a "row_not_found"/"over_delivery" failure
// on ANY row rolls the entire batch back — no partial delivery, no orphaned
// delivery/delivery_rows/stock_transactions rows. The single-row deliver
// endpoint is now just a 1-row call into this same path (see
// sales.service.ts's deliverGoods).
// E3 (KO→TO-koppling): the row-level read manufacturing validates a link
// against before its own create-tx starts — reads committed data, no Tx
// param (mirrors findRowById plus the joins the manufacturing service needs
// for its own error messages/checks: order status, article type, customer).
export interface SalesOrderRowForManufacturing {
  id: string;
  salesOrderId: string;
  orderNumber: string;
  orderStatus: SalesOrderStatus;
  customerName: string;
  // Dokument på engelska (#7): the customer's language — the final pallet
  // card of the last operation is printed in it.
  customerLanguage: string;
  // Kundens ordernummer — printed on the pallet card (Etapp F); null when
  // the order carries none.
  customerOrderNumber: string | null;
  articleId: string;
  articleType: string;
  quantityOrdered: number;
  // Konfigurator 4c: the row's stored configuration — a beställningsvara's
  // TO is derived from its selection; null on a plain row.
  configuration: OrderRowConfiguration | null;
  // Pallkort: the customer's Kod på pallkort (null = the system setting) and
  // the order's chosen delivery address (null = none chosen), both printed
  // on the final card of the last operation.
  customerPalletCardCode: PalletCardCode | null;
  deliveryAddress: { address: string; postalCode: string | null; city: string | null; country: string | null } | null;
}

export type DeliverBatchResult =
  | {
      ok: true;
      deliveryId: string;
      deliveryNumber: string;
      orderStatus: SalesOrderStatus;
      rows: (typeof salesOrderRows.$inferSelect)[];
      // Serienummer skapas vid utleverans: the numbers each such row gave.
      assignedSerials: { rowId: string; serialNumbers: string[] }[];
    }
  | { ok: false; reason: "order_not_found" | "invalid_status" }
  | { ok: false; reason: "row_not_found"; rowId: string }
  // maxQuantity: the most the row may hold delivered, in the base unit.
  | { ok: false; reason: "over_delivery"; rowId: string; maxQuantity: number };

// Ångra utleverans — one delivery row reversed (see undoDeliveryRow below).
// Every refusal is decided before anything is written, so returning it from
// inside the transaction commits nothing.
export type UndoDeliveryRowResult =
  | {
      ok: true;
      deliveryRow: typeof deliveryRows.$inferSelect;
      deliveryNumber: string;
      orderNumber: string;
      articleId: string;
      // Where the goods went back, one entry per part the delivery drew.
      // batchNumber (#8): the batch the part went back into, null = Okänd.
      locations: { locationId: string; quantity: number; batchNumber: string | null }[];
      statusBefore: SalesOrderStatus;
      orderStatus: SalesOrderStatus;
    }
  | { ok: false; reason: "delivery_not_found" | "row_not_found" | "already_undone" | "not_undoable" }
  | { ok: false; reason: "invalid_status"; status: SalesOrderStatus }
  | { ok: false; reason: "on_shipment"; shipmentNumber: string }
  | { ok: false; reason: "invoiced"; invoiced: number; deliveredAfter: number };

// Internal control-flow signals only — never leave deliverBatch below.
// db.transaction() only rolls back on a THROWN error: a plain `{ ok: false }`
// return from inside the callback is a normal return value and COMMITS,
// which would leave an earlier row's already-booked stock/quantity_delivered
// writes in place if a later row in the same batch fails its guard. So every
// failure branch inside the transaction throws one of these instead, and the
// catch block below converts it back into the discriminated result — same
// "no matching row" convention as IssueRaceError in invoice.repository.ts.
class BatchOrderNotFoundError extends Error {}
class BatchInvalidStatusError extends Error {}
class BatchRowNotFoundError extends Error {
  constructor(public rowId: string) {
    super();
  }
}
class BatchOverDeliveryError extends Error {
  constructor(
    public rowId: string,
    public maxQuantity: number
  ) {
    super();
  }
}

// Row-level unit snapshot resolved by the service (null = the article's base
// unit). Quantities/prices on the same input arrive already converted to the
// base unit.
export type UnitSnapshot = { unitId: string | null; unitFactor: number | null };
// What the service hands the repository for a new row: the zod input with the
// unit snapshot resolved and (konfigurator 4b) the raw `configuration:
// { selection }` replaced by the evaluated one — null/omitted on an ordinary row.
// Konfigurator 4c: `configurationCost` is the configuration's förkalkyl at
// the row's quantity (null on an ordinary row, or when it is not derivable).
export type SalesRowWrite = Omit<CreateSalesOrderRowInput, "configuration"> &
  UnitSnapshot & {
    configuration?: OrderRowConfiguration | null;
    configurationCost?: OrderRowConfigurationCost | null;
    // Ställkostnad: written as its own row (quantity 1, the Ställkostnads-
    // artikel) right after this one, linked by setup_for_row_id.
    setupCharge?: { articleId: string; unitPrice: number } | null;
    // Påslag (#16, 0197): where the à-pris came from (the chain's step,
    // or manual). Server-derived only; omitted = manual (the column's default).
    priceOrigin?: SalesRowPriceOrigin;
  };

// The linked Ställkostnad row of `mainRowId` — one shape for createQuote and
// addRow. Base unit, no discount, follows the order's Leveransdatum.
function setupChargeRowValues(
  salesOrderId: string,
  mainRowId: string,
  charge: { articleId: string; unitPrice: number },
  createdAt: Date
) {
  return {
    salesOrderId,
    articleId: charge.articleId,
    quantityOrdered: "1",
    unitPrice: String(charge.unitPrice),
    discountPercent: "0",
    unitId: null,
    unitFactor: null,
    setupForRowId: mainRowId,
    createdAt,
  };
}

export type SalesRowMutationResult =
  | { ok: true; row: typeof salesOrderRows.$inferSelect | null; orderStatus: SalesOrderStatus }
  | {
      ok: false;
      reason: "row_not_found" | "quantity_below_delivered" | "row_has_deliveries" | "row_has_invoice_rows" | "markups_changed";
    };

export type RowConfigurationMutationResult =
  | { ok: true; row: typeof salesOrderRows.$inferSelect; previous: typeof salesOrderRows.$inferSelect; orderStatus: SalesOrderStatus }
  | {
      ok: false;
      reason: "row_not_found" | "order_status" | "delivered" | "manufacturing_order" | "invoice_row" | "markups_changed";
      orderStatus?: SalesOrderStatus;
    };

// Påslag på offert och order (#16 etapp 3): the repricing the service planned
// OUTSIDE the header's transaction (the price chain reads the settings and
// the configurator's variant step on their own connections), re-checked
// under the locks. One entry per row the lock below selects — priced by the
// chain (origin chain or calculated), undelivered, neither configured nor a
// ställkostnad — with the row's stored columns as the plan read them and the
// planned new price and origin (null = the row keeps its price: invoiced,
// unchanged, no price, the freight row). An `after` with the row's own price
// and another origin only moves the origin.
export type PlannedRowReprice = {
  articleId: string;
  quantityOrdered: string;
  unitFactor: string | null;
  unitPrice: string;
  discountPercent: string;
  priceOrigin: SalesRowPriceOrigin;
  after: { unitPrice: number; discountPercent: number; priceOrigin: SalesRowPriceOrigin } | null;
};

// Why a planned row was not written by the header's save: it sits on a live
// invoice now (a draft or a credit note included), or it left the
// candidates between the plan and the locks — deleted, delivered or given a
// handwritten price.
export type RepricingKeptUnderLock = { rowId: string; reason: "invoiced" | "deleted" | "delivered" | "manual" };

// Sent with every header PATCH that carries a markup field: what the plan
// was made against (re-read under the order's lock — any difference is
// "stale" and the service plans again) and the plan itself (null = the
// markups do not change, nothing is repriced).
export type HeaderMarkupsGuard = {
  expected: { currency: string; exchangeRate: string; generalMarkupPercent: string | null; materialMarkupPercent: string | null };
  reprice: Map<string, PlannedRowReprice> | null;
};

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// The rows a change of the order's markups may reprice: priced by the chain
// (price_origin chain or calculated — never manual), nothing delivered, not
// configured, not a ställkostnad. Invoiced rows are told apart afterwards
// (rowsOnInvoices).
const REPRICED_ORIGINS: SalesRowPriceOrigin[] = ["chain", "calculated"];
function repricingCandidateWhere(orderId: string) {
  return and(
    eq(salesOrderRows.salesOrderId, orderId),
    inArray(salesOrderRows.priceOrigin, REPRICED_ORIGINS),
    eq(salesOrderRows.quantityDelivered, "0"),
    isNull(salesOrderRows.configuration),
    isNull(salesOrderRows.setupForRowId)
  );
}

// The rows that sit on an invoice row of a live invoice — a draft and a
// credit note count, a cancelled invoice does not. Such a row keeps its
// price when the order's markups change.
async function rowsOnInvoices(exec: Db | Tx, rowIds: string[]): Promise<Set<string>> {
  if (rowIds.length === 0) return new Set();
  const found = await exec
    .selectDistinct({ rowId: invoiceRows.salesOrderRowId })
    .from(invoiceRows)
    .innerJoin(invoices, eq(invoices.id, invoiceRows.invoiceId))
    .where(and(inArray(invoiceRows.salesOrderRowId, rowIds), ne(invoices.status, "cancelled")));
  return new Set(found.map((r) => r.rowId).filter((id): id is string => id !== null));
}

// The order's own markups as the numbers a row was priced with.
function orderMarkupsOf(order: { generalMarkupPercent: string | null; materialMarkupPercent: string | null }): PriceMarkups {
  return {
    generalMarkupPercent: order.generalMarkupPercent === null ? null : Number(order.generalMarkupPercent),
    materialMarkupPercent: order.materialMarkupPercent === null ? null : Number(order.materialMarkupPercent),
  };
}

// A row priced by the chain (an omitted à-pris) used the order's markups as
// the service read them, before the row's transaction. The header PATCH
// changes them under the order's FOR UPDATE and reprices only the rows it
// can see, so the writer re-reads them FOR KEY SHARE (which waits for that
// lock) after its own row lock: unchanged ⇒ the price stands; changed ⇒ the
// row is refused (sales-order-markups-changed) instead of landing with the
// old markups' price. null `priced` = no markups of the order's own.
async function orderMarkupsUnchanged(tx: Tx, orderId: string, priced: PriceMarkups | null): Promise<boolean> {
  const [order] = await tx
    .select({ generalMarkupPercent: salesOrders.generalMarkupPercent, materialMarkupPercent: salesOrders.materialMarkupPercent })
    .from(salesOrders)
    .where(eq(salesOrders.id, orderId))
    .for("key share");
  if (!order) return true;
  const current = orderMarkupsOf(order);
  return (
    current.generalMarkupPercent === (priced?.generalMarkupPercent ?? null) &&
    current.materialMarkupPercent === (priced?.materialMarkupPercent ?? null)
  );
}

// One order row (and its ställkostnadsrad, when the write carries one)
// inside the caller's transaction — shared by addRow and findOrAddArticleRow.
async function insertRow(tx: Tx, salesOrderId: string, input: SalesRowWrite) {
  const [row] = await tx
    .insert(salesOrderRows)
    .values({
      salesOrderId,
      articleId: input.articleId,
      quantityOrdered: String(input.quantity),
      unitPrice: String(input.unitPrice),
      // Same optional-input guard as createQuote.
      discountPercent: String(input.discountPercent ?? 0),
      unitId: input.unitId,
      unitFactor: input.unitFactor !== null ? String(input.unitFactor) : null,
      configuration: input.configuration ?? null,
      configurationCost: input.configurationCost ?? null,
      expectedDeliveryDate: input.expectedDeliveryDate ?? null,
      requestedDeliveryDate: input.requestedDeliveryDate ?? null,
      priceOrigin: input.priceOrigin ?? "manual",
    })
    .returning();
  if (input.setupCharge) {
    await tx
      .insert(salesOrderRows)
      .values(setupChargeRowValues(salesOrderId, row!.id, input.setupCharge, new Date(row!.createdAt.getTime() + 1)));
  }
  if (input.bumpRevision !== false) await bumpRevision(tx, salesOrderId);
  return row!;
}

// The order rows (of `rowIds`) that have delivery rows — undone ones too —
// and those on any invoice row, whatever the invoice's status: the restrict
// FKs that keep a row with history from being deleted.
async function rowHistory(tx: Tx, rowIds: string[]) {
  // One after the other: both run on the transaction's connection.
  const delivered = await tx
    .selectDistinct({ rowId: deliveryRows.salesOrderRowId })
    .from(deliveryRows)
    .where(inArray(deliveryRows.salesOrderRowId, rowIds));
  const invoiced = await tx
    .selectDistinct({ rowId: invoiceRows.salesOrderRowId })
    .from(invoiceRows)
    .where(inArray(invoiceRows.salesOrderRowId, rowIds));
  return {
    delivered: new Set(delivered.map((r) => r.rowId)),
    invoiced: new Set(invoiced.map((r) => r.rowId).filter((id): id is string => id !== null)),
  };
}

// Ny leveransadress on an order (create or header PATCH), inside the order's
// own transaction: an engångsadress unless Spara på kunden is ticked. Never
// the default — the customer card decides that.
async function insertNewDeliveryAddress(tx: Tx, customerId: string, input: NewDeliveryAddressInput) {
  const { saveToCustomer, ...address } = input;
  const [row] = await tx
    .insert(customerDeliveryAddresses)
    .values({ ...address, customerId, isDefault: false, oneOff: !saveToCustomer })
    .returning();
  return row!;
}

// A customer's own (not one-off) delivery address, FOR NO KEY UPDATE — not
// FOR UPDATE: an order header PATCH holds its order's lock and then takes KEY
// SHARE on the address it points at (the FK check), so FOR UPDATE here while
// detachOrdersFromAddress waits for that order's lock would deadlock.
async function lockDeliveryAddress(tx: Tx, customerId: string, addressId: string) {
  const [row] = await tx
    .select()
    .from(customerDeliveryAddresses)
    .where(
      and(
        eq(customerDeliveryAddresses.id, addressId),
        eq(customerDeliveryAddresses.customerId, customerId),
        eq(customerDeliveryAddresses.oneOff, false)
      )
    )
    .for("no key update");
  return row ?? null;
}

// Every order pointing at `address` gets a copy of it as its own
// engångsadress (one per order — an order switching away deletes its
// one-off, so a shared copy would vanish from the others) and is repointed
// to it. Orders are locked in id order first, as the header PATCH locks
// one: the repoint is not a content change (no revision bump).
async function detachOrdersFromAddress(tx: Tx, address: typeof customerDeliveryAddresses.$inferSelect) {
  const orders = await tx
    .select({ id: salesOrders.id })
    .from(salesOrders)
    .where(eq(salesOrders.deliveryAddressId, address.id))
    .orderBy(asc(salesOrders.id))
    .for("update");
  for (const order of orders) {
    const [copy] = await tx
      .insert(customerDeliveryAddresses)
      .values({
        customerId: address.customerId,
        label: address.label,
        address: address.address,
        postalCode: address.postalCode,
        city: address.city,
        country: address.country,
        isDefault: false,
        oneOff: true,
      })
      .returning({ id: customerDeliveryAddresses.id });
    await tx.update(salesOrders).set({ deliveryAddressId: copy!.id }).where(eq(salesOrders.id, order.id));
  }
}

// bumpRevision is a directive, not a column — stripped before the spread.
// Valuta: the rate is numeric (a string column), resolved by the service.
// Påslag (#16 etapp 3): the two markups are numeric columns (strings);
// confirmRepricing is a directive like bumpRevision.
async function writeSalesOrderHeader(dbc: Db | Tx, orderId: string, input: UpdateSalesOrderHeaderInput) {
  const {
    bumpRevision,
    confirmRepricing: _confirmRepricing,
    newDeliveryAddress: _newDeliveryAddress,
    exchangeRate,
    generalMarkupPercent,
    materialMarkupPercent,
    ...fields
  } = input;
  const [row] = await dbc
    .update(salesOrders)
    .set({
      ...fields,
      ...(exchangeRate !== undefined ? { exchangeRate: String(exchangeRate) } : {}),
      generalMarkupPercent: markupColumn(generalMarkupPercent),
      materialMarkupPercent: markupColumn(materialMarkupPercent),
      revision: bumpRevision !== false ? sql`${salesOrders.revision} + 1` : undefined,
      updatedAt: new Date(),
    })
    .where(eq(salesOrders.id, orderId))
    .returning();
  return row ?? null;
}

// Content changes (header/terms/rows) bump the order's revision by 1 inside
// the same transaction — status transitions and deliveries never do. Callers
// can opt out per save via the bumpRevision flag (the UI asks on every save).
// Rows → header, taken once and at the strongest mode by the row writers that
// go on to bump the revision and recompute the status (updateRow,
// replaceRowConfiguration, deleteRow) — right after their row lock. Before
// 2026-11-14 the header was first touched weaker (the markups re-read's KEY
// SHARE, the revision bump's NO KEY UPDATE) and taken FOR UPDATE only in
// recomputeDeliveredStatus: that upgrade waited on any other transaction
// holding a weaker header lock (addRow's KEY SHARE, an FK check), which in
// turn waited on our NO KEY UPDATE — a deadlock (40P01, seen in the
// concurrent header/row PATCH test). Holding FOR UPDATE from the start, the
// writer waits BEFORE it holds anything on the header.
async function lockOrderHeaderForRowWrite(tx: Tx, orderId: string): Promise<void> {
  await tx.select({ id: salesOrders.id }).from(salesOrders).where(eq(salesOrders.id, orderId)).for("update");
}

async function bumpRevision(tx: Tx, orderId: string) {
  await tx
    .update(salesOrders)
    .set({ revision: sql`${salesOrders.revision} + 1`, updatedAt: new Date() })
    .where(eq(salesOrders.id, orderId));
}

// A row edit/delete on a deliverable order (Bekräftad or Under tillverkning —
// a Bekräftad order can be partly delivered since 2026-11-29) can make every
// remaining row fully delivered — mirror deliverBatch's status
// recomputation. Other statuses are left untouched (the service guards which
// ones are editable).
async function recomputeDeliveredStatus(tx: Tx, orderId: string): Promise<SalesOrderStatus> {
  // The header FOR UPDATE (rows → header, as the delivery takes them) before
  // the rows are read: a row lowered to its delivered quantity while a
  // delivery finishes another row otherwise sees that row still open, the
  // delivery sees this one, and a fully delivered order stays Under
  // tillverkning.
  const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, orderId)).for("update");
  if (!order || !isSalesOrderDeliverableStatus(order.status)) return order?.status ?? "in_production";
  const allRows = await tx.select().from(salesOrderRows).where(eq(salesOrderRows.salesOrderId, orderId));
  const allDelivered =
    allRows.length > 0 && allRows.every((r) => Number(r.quantityDelivered) >= Number(r.quantityOrdered));
  if (!allDelivered) return order.status;
  await tx.update(salesOrders).set({ status: "delivered", updatedAt: new Date() }).where(eq(salesOrders.id, orderId));
  return "delivered";
}

// Ändra konfiguration (4b): the four guards that lock a row's configuration
// — order status, delivery, a live TO and an invoice row — shared by the
// locked re-check inside replaceRowConfiguration (`lock` = FOR UPDATE on the
// row, inside its transaction) and the service's unlocked pre-read
// (readRowConfigurationLock). One implementation so the two can never
// disagree about what counts as locked.
async function rowConfigurationGuards(
  exec: Db | Tx,
  orderId: string,
  rowId: string,
  lock: boolean
): Promise<
  | { ok: true; row: typeof salesOrderRows.$inferSelect; orderStatus: SalesOrderStatus }
  | Extract<RowConfigurationMutationResult, { ok: false }>
> {
  const query = exec
    .select({ row: salesOrderRows, orderStatus: salesOrders.status })
    .from(salesOrderRows)
    .innerJoin(salesOrders, eq(salesOrders.id, salesOrderRows.salesOrderId))
    .where(and(eq(salesOrderRows.id, rowId), eq(salesOrderRows.salesOrderId, orderId)));
  const [found] = lock ? await query.for("update", { of: salesOrderRows }) : await query;
  if (!found) return { ok: false, reason: "row_not_found" };
  if (!isSalesOrderEditableStatus(found.orderStatus)) {
    return { ok: false, reason: "order_status", orderStatus: found.orderStatus };
  }
  if (Number(found.row.quantityDelivered) > 0) return { ok: false, reason: "delivered" };
  // A cancelled TO is history, not a lock (E3's coverage reads the link the
  // same way).
  const [mo] = await exec
    .select({ id: manufacturingOrders.id })
    .from(manufacturingOrders)
    .where(and(eq(manufacturingOrders.salesOrderRowId, rowId), ne(manufacturingOrders.status, "cancelled")))
    .limit(1);
  if (mo) return { ok: false, reason: "manufacturing_order" };
  const [inv] = await exec.select({ id: invoiceRows.id }).from(invoiceRows).where(eq(invoiceRows.salesOrderRowId, rowId)).limit(1);
  if (inv) return { ok: false, reason: "invoice_row" };
  return { ok: true, row: found.row, orderStatus: found.orderStatus };
}

// A customer's price markup (#16) for its numeric(6,2) column: undefined =
// leave it (drizzle skips the key), null = inherit again.
function markupColumn(value: number | null | undefined): string | null | undefined {
  return value === undefined || value === null ? value : String(value);
}

// Överleverans on a customer PATCH: the percentage belongs to Tillåt only
// (CHECK customers_over_delivery_percent). Another choice clears it; a
// percentage sent alone is kept only if the stored choice is Tillåt.
function overDeliveryUpdate(
  overDelivery: "allow" | "deny" | null | undefined,
  overDeliveryPercent: number | null | undefined
) {
  const percent = overDeliveryPercent == null ? null : String(overDeliveryPercent);
  if (overDelivery !== undefined) {
    if (overDelivery !== "allow") return { overDelivery, overDeliveryPercent: null };
    return overDeliveryPercent === undefined ? { overDelivery } : { overDelivery, overDeliveryPercent: percent };
  }
  if (overDeliveryPercent === undefined) return {};
  return {
    overDeliveryPercent: sql<string | null>`case when ${customers.overDelivery} = 'allow' then ${percent}::numeric end`,
  };
}

import { listSortOrder } from "../../system/repository/list-sort.js";

// Every status write — Bekräfta, Förlorad, Avbryt, manual — under the
// order's lock; see updateStatus.
async function updateStatusInTx(
  tx: Tx,
  id: string,
  status: SalesOrderStatus,
  lostBy: string | null = null,
  fromStatus?: SalesOrderStatus,
  opts: { nothingDelivered?: boolean } = {}
) {
  const [current] = await tx
    .select({ status: salesOrders.status, orderNumber: salesOrders.orderNumber, quoteNumber: salesOrders.quoteNumber })
    .from(salesOrders)
    .where(eq(salesOrders.id, id))
    .for("update");
  if (!current || (fromStatus && current.status !== fromStatus)) return null;
  if (opts.nothingDelivered) {
    const [delivered] = await tx
      .select({ id: salesOrderRows.id })
      .from(salesOrderRows)
      .where(and(eq(salesOrderRows.salesOrderId, id), sql`${salesOrderRows.quantityDelivered} > 0`))
      .limit(1);
    if (delivered) throw new SalesOrderCancelHasDeliveriesError(current.orderNumber);
  }
  // Skapa kundorder från offert: Order (ordered) is final and only
  // createOrderFromQuote writes it — never left and never entered
  // through here, whatever the caller checked before the lock.
  if (current.status === "ordered" || status === "ordered") return null;
  const numberedAsQuote = current.quoteNumber !== null && current.orderNumber === current.quoteNumber;
  // A quote that ends as Förlorad/Makulerad goes back to its OF- number
  // — it may hold a KO- number reserved by a confirmation send that
  // failed (reserveOrderNumber), which is then left unused.
  const endsAsQuote =
    (status === "lost" || status === "cancelled") &&
    (current.status === "quote" || current.status === "lost") &&
    current.quoteNumber !== null &&
    !numberedAsQuote;
  const orderNumber =
    ORDER_STATUSES.includes(status) && numberedAsQuote
      ? await getNextOrderNumber(tx, "sales_order")
      : endsAsQuote
        ? current.quoteNumber!
        : undefined;
  const [row] = await tx
    .update(salesOrders)
    .set(
      status === "lost"
        ? {
            status,
            orderNumber,
            lostAt: sql`coalesce(${salesOrders.lostAt}, now())`,
            lostBy: sql`coalesce(${salesOrders.lostBy}, ${lostBy}::uuid)`,
            updatedAt: new Date(),
          }
        : { status, orderNumber, lostReasonId: null, lostNote: null, lostAt: null, lostBy: null, updatedAt: new Date() }
    )
    .where(eq(salesOrders.id, id))
    .returning();
  // Tillägg: every way from an offert to an order status runs through
  // here (Bekräfta, the order confirmation mail, a manual status — also
  // from Förlorad or a cancelled offert), and so does every
  // cancellation. The document kind before the change decides
  // (salesDocumentKind): an offert reaching an order status is
  // confirmed; only an ORDER being cancelled is a cancelled order —
  // a cancelled offert is not, and an order already cancelled sends
  // nothing again.
  const kindBefore = salesDocumentKind(current);
  if (row && kindBefore === "quote" && ORDER_STATUSES.includes(status)) {
    await pluginEvents.emit(tx, { type: "sales_order.confirmed", entityId: row.id, entityNumber: row.orderNumber });
  }
  if (row && status === "cancelled" && current.status !== "cancelled" && kindBefore === "order") {
    await pluginEvents.emit(tx, { type: "sales_order.cancelled", entityId: row.id, entityNumber: row.orderNumber });
  }
  return row ? withDocumentKind(row) : null;
}

// One row's removal inside a transaction — the row lock, the header, the
// history checks, its Ställkostnad, the DELETE and the delivered status.
async function deleteRowInTx(tx: Tx, orderId: string, rowId: string, bump: boolean): Promise<SalesRowMutationResult> {
  const [row] = await tx
    .select()
    .from(salesOrderRows)
    .where(and(eq(salesOrderRows.id, rowId), eq(salesOrderRows.salesOrderId, orderId)))
    .for("update");
  if (!row) return { ok: false, reason: "row_not_found" };
  await lockOrderHeaderForRowWrite(tx, orderId);
  if (Number(row.quantityDelivered) > 0) return { ok: false, reason: "row_has_deliveries" };
  // History the delivered quantity no longer shows: an undone delivery
  // keeps its delivery_rows (undone_at), a cancelled draft or a credited
  // invoice keeps its invoice_rows — both restrict FKs, so the DELETE
  // below would fail with a bare 23503. Checked under the row lock (a
  // delivery or an invoice row takes the row lock too).
  const history = await rowHistory(tx, [rowId]);
  if (history.delivered.has(rowId)) return { ok: false, reason: "row_has_deliveries" };
  if (history.invoiced.has(rowId)) return { ok: false, reason: "row_has_invoice_rows" };
  // The row's own Ställkostnad goes with it while undelivered and
  // without history; otherwise it stays as a plain row (setup_for_row_id
  // set null by the FK).
  const setupRows = await tx
    .select({ id: salesOrderRows.id })
    .from(salesOrderRows)
    .where(and(eq(salesOrderRows.setupForRowId, rowId), eq(salesOrderRows.quantityDelivered, "0")));
  if (setupRows.length > 0) {
    const setupHistory = await rowHistory(tx, setupRows.map((r) => r.id));
    const removable = setupRows
      .map((r) => r.id)
      .filter((id) => !setupHistory.delivered.has(id) && !setupHistory.invoiced.has(id));
    if (removable.length > 0) await tx.delete(salesOrderRows).where(inArray(salesOrderRows.id, removable));
  }

  // E3: a linked (non-deleted) manufacturing_orders row blocks this
  // DELETE via its restrict FK — caught right here where it's thrown,
  // rather than left to bubble out of db.transaction uncaught. The two
  // other restrict FKs (delivery_rows, invoice_rows) are ruled out by
  // rowHistory above.
  try {
    await tx.delete(salesOrderRows).where(eq(salesOrderRows.id, rowId));
  } catch (err) {
    if (isForeignKeyViolation(err, "manufacturing_orders_sales_order_row_id_sales_order_rows_id_fk")) {
      throw new RowHasManufacturingOrdersError();
    }
    throw err;
  }

  if (bump) await bumpRevision(tx, orderId);
  const orderStatus = await recomputeDeliveredStatus(tx, orderId);
  return { ok: true, row: null, orderStatus };
}

export function createSalesRepository(db: Db) {
  return {
    // The customer number comes from the "customer" number series unless the
    // caller supplied one, in which case it's inserted as-is and never
    // retried — a collision there is the caller's error and surfaces as a
    // 409. Otherwise, self-healing allocation that steps past a manually
    // taken number instead of failing — see number-series.ts's
    // insertWithSeriesNumber for why and how.
    // Kopiera till kund: `related` = the contacts and delivery addresses
    // copied from a supplier, written in the customer's own transaction.
    async createCustomer(input: CreateCustomerInput, related?: CustomerCopyRelated) {
      // discountPercent is optional here — callers that bypass the zod
      // schema's .default(0) (every service-level test in this codebase,
      // and any other direct caller) never set it. String(undefined) would
      // insert the literal text "undefined" into the numeric column and
      // fail the query, so an omitted value is left out of the insert
      // entirely and falls through to the column's own DEFAULT 0 — same
      // guard updateCustomer already applies below.
      // Dröjsmålsränta: lateInterestRate is numeric(5,2) — the same
      // string/omit treatment as discountPercent (null clears).
      const { discountPercent, lateInterestRate, overDelivery, overDeliveryPercent, generalMarkupPercent, materialMarkupPercent, ...rest } = input;
      const values = {
        ...rest,
        ...(discountPercent === undefined ? {} : { discountPercent: String(discountPercent) }),
        // Påslag per kund (#16): numeric(6,2), null/omitted = inherit.
        generalMarkupPercent: markupColumn(generalMarkupPercent),
        materialMarkupPercent: markupColumn(materialMarkupPercent),
        ...(lateInterestRate === undefined ? {} : { lateInterestRate: lateInterestRate === null ? null : String(lateInterestRate) }),
        // Överleverans: the percentage belongs to Tillåt only (CHECK
        // customers_over_delivery_percent).
        overDelivery: overDelivery ?? null,
        overDeliveryPercent: overDelivery === "allow" && overDeliveryPercent != null ? String(overDeliveryPercent) : null,
      };
      // Tillägg: customer.created commits with the customer.
      const insert = (customerNumber: string) =>
        db.transaction(async (tx) => {
          // Fakturakund: exists, active, no chain — under the chosen row's lock.
          if (values.invoiceCustomerId) await assertInvoiceCustomerForCustomer(tx, null, values.invoiceCustomerId);
          const [row] = await tx
            .insert(customers)
            .values({ ...values, customerNumber })
            .returning();
          if (related) await insertCustomerCopyRelated(tx, row!.id, related);
          await pluginEvents.emit(tx, { type: "customer.created", entityId: row!.id, entityNumber: row!.customerNumber });
          return row!;
        });
      return input.customerNumber !== undefined
        ? insert(input.customerNumber)
        : insertWithSeriesNumber(db, "customer", insert);
    },

    // Kopiera till leverantör: what the customer card hands over (the
    // purchase module reads it through CustomerCopyReader).
    async customerCopySource(id: string) {
      return customerCopySource(db, id);
    },

    async updateCustomer(id: string, input: UpdateCustomerInput) {
      const { discountPercent, lateInterestRate, overDelivery, overDeliveryPercent, generalMarkupPercent, materialMarkupPercent, ...rest } = input;
      const set = {
        ...rest,
        ...(discountPercent === undefined ? {} : { discountPercent: String(discountPercent) }),
        // Påslag per kund (#16): undefined = unchanged (drizzle skips the key), null = inherit again.
        generalMarkupPercent: markupColumn(generalMarkupPercent),
        materialMarkupPercent: markupColumn(materialMarkupPercent),
        ...(lateInterestRate === undefined ? {} : { lateInterestRate: lateInterestRate === null ? null : String(lateInterestRate) }),
        ...overDeliveryUpdate(overDelivery, overDeliveryPercent),
      };
      return db.transaction(async (tx) => {
        // Fakturakund: the customer itself is "none" (the service normalizes
        // too); a real choice is checked under both customers' row locks.
        if (set.invoiceCustomerId === id) set.invoiceCustomerId = null;
        if (set.invoiceCustomerId) await assertInvoiceCustomerForCustomer(tx, id, set.invoiceCustomerId);
        const [row] = await tx.update(customers).set(set).where(eq(customers.id, id)).returning();
        if (row) await pluginEvents.emit(tx, { type: "customer.updated", entityId: row.id, entityNumber: row.customerNumber });
        return row ?? null;
      });
    },

    // Fasta leveransdagar: the system defaults + full-day holidays in the
    // window, for the delivery date suggestion (delivery-context.ts).
    async deliveryContext(window: { from: string; to: string }) {
      return loadDeliveryContext(db, window);
    },

    async findCustomerById(id: string) {
      const [row] = await db
        .select({
          ...getTableColumns(customers),
          deliveryTermCode: deliveryTerms.code,
          deliveryTermName: deliveryTerms.name,
          paymentTermCode: paymentTerms.code,
          paymentTermName: paymentTerms.name,
          carrierCode: carriers.code,
          carrierName: carriers.name,
          defaultFreightCarrierName: freightProducts.carrierName,
          defaultFreightProductName: freightProducts.productName,
          // Fakturakund (0230): the card's field.
          invoiceCustomerNumber: customerInvoiceCustomers.customerNumber,
          invoiceCustomerName: customerInvoiceCustomers.name,
        })
        .from(customers)
        .leftJoin(customerInvoiceCustomers, eq(customerInvoiceCustomers.id, customers.invoiceCustomerId))
        .leftJoin(deliveryTerms, eq(deliveryTerms.id, customers.deliveryTermId))
        .leftJoin(paymentTerms, eq(paymentTerms.id, customers.paymentTermId))
        .leftJoin(carriers, eq(carriers.id, customers.carrierId))
        .leftJoin(freightProducts, eq(freightProducts.id, customers.defaultFreightProductId))
        .where(eq(customers.id, id));
      return row ?? null;
    },

    // Momskoder: the company's name and invoice text per code (Swedish and
    // English — #7), for the quote/order confirmation (renderSalesOrderPdf)
    // and the card's momssummering.
    // Fakturakund: the customers that name this one ("Fakturakund åt"), and
    // a customer as a candidate for an order's choice.
    async listInvoiceCustomerFor(customerId: string) {
      return listInvoiceCustomerFor(db, customerId);
    },
    async findInvoiceCustomerChoice(id: string) {
      return loadInvoiceCustomerChoice(db, id);
    },

    async vatCodeInvoiceTexts() {
      const book = await loadVatCodeBook(db);
      return new Map(
        [...book.byCode.values()].map((row) => [row.code, { name: row.name, nameEn: row.nameEn, invoiceText: row.invoiceText, invoiceTextEn: row.invoiceTextEn }] as const)
      );
    },

    async freightProductExists(id: string) {
      const [row] = await db.select({ id: freightProducts.id }).from(freightProducts).where(eq(freightProducts.id, id));
      return row !== undefined;
    },

    async listCustomers(query: ListCustomersQuery) {
      const pattern = query.search ? ilikePattern(query.search) : null;
      const where = pattern
        ? or(
            ilike(customers.customerNumber, pattern),
            ilike(customers.name, pattern),
            ilike(customers.contactName, pattern),
            // The organisationsnummer too — Kopiera till kund/leverantör
            // looks for the company on the other side by it.
            ilike(customers.orgNumber, pattern)
          )
        : undefined;
      const [rows, totalRows] = await Promise.all([
        db
          .select()
          .from(customers)
          .where(where)
          .orderBy(
            ...listSortOrder(
              query.sort,
              {
                customerNumber: customers.customerNumber,
                name: customers.name,
                city: customers.city,
                currency: customers.currency,
                active: customers.active,
              },
              [asc(customers.name)],
              customers.id
            )
          )
          .limit(query.limit)
          .offset(query.offset),
        db.select({ total: count() }).from(customers).where(where),
      ]);
      return { rows, total: totalRows[0]!.total };
    },

    async listCustomerContacts(customerId: string) {
      return db
        .select()
        .from(customerContacts)
        .where(eq(customerContacts.customerId, customerId))
        .orderBy(desc(customerContacts.isPrimary), asc(customerContacts.name));
    },

    // Making a contact primary demotes the previous primary in the same
    // transaction — otherwise the partial unique index rejects the write.
    async createCustomerContact(customerId: string, input: CreateContactInput) {
      return db.transaction(async (tx) => {
        if (input.isPrimary) {
          await tx
            .update(customerContacts)
            .set({ isPrimary: false })
            .where(and(eq(customerContacts.customerId, customerId), eq(customerContacts.isPrimary, true)));
        }
        const [row] = await tx.insert(customerContacts).values({ ...input, customerId }).returning();
        return row!;
      });
    },

    // Scoped to the customer so a contact id from another customer 404s.
    async updateCustomerContact(customerId: string, contactId: string, input: UpdateContactInput) {
      return db.transaction(async (tx) => {
        // The target first: an unknown contact id must not demote the
        // customer's current primary contact on its way to a 404.
        const [target] = await tx
          .select({ id: customerContacts.id })
          .from(customerContacts)
          .where(and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)))
          .for("update");
        if (!target) return null;
        if (input.isPrimary === true) {
          await tx
            .update(customerContacts)
            .set({ isPrimary: false })
            .where(and(eq(customerContacts.customerId, customerId), eq(customerContacts.isPrimary, true)));
        }
        const [row] = await tx
          .update(customerContacts)
          .set(input)
          .where(and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)))
          .returning();
        return row ?? null;
      });
    },

    async deleteCustomerContact(customerId: string, contactId: string) {
      const [row] = await db
        .delete(customerContacts)
        .where(and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)))
        .returning();
      return row ?? null;
    },

    // --- Delivery addresses (leveransadresser) — contact-pattern CRUD ---
    // An order's engångsadress (one_off) is not part of the customer's
    // register: hidden from the list and untouchable through these routes.
    // findDeliveryAddress returns it, so the service can let an order keep
    // its own one.

    // orderCount: the orders (any status) pointing at the address — the
    // edit dialog's Ändra inte befintliga ordrar and the delete text.
    async listDeliveryAddresses(customerId: string) {
      return db
        .select({
          ...getTableColumns(customerDeliveryAddresses),
          // Written out qualified: drizzle renders a lone table's columns
          // unqualified, so "id" inside the subquery bound to sales_orders.id.
          orderCount: sql<number>`(SELECT count(*)::int FROM sales_orders so WHERE so.delivery_address_id = customer_delivery_addresses.id)`,
        })
        .from(customerDeliveryAddresses)
        .where(and(eq(customerDeliveryAddresses.customerId, customerId), eq(customerDeliveryAddresses.oneOff, false)))
        .orderBy(desc(customerDeliveryAddresses.isDefault), asc(customerDeliveryAddresses.label));
    },

    async findDeliveryAddress(customerId: string, addressId: string) {
      const [row] = await db
        .select()
        .from(customerDeliveryAddresses)
        .where(and(eq(customerDeliveryAddresses.id, addressId), eq(customerDeliveryAddresses.customerId, customerId)));
      return row ?? null;
    },

    // Making an address default demotes the previous default in the same
    // transaction — otherwise the partial unique index rejects the write.
    async createDeliveryAddress(customerId: string, input: CreateDeliveryAddressInput) {
      return db.transaction(async (tx) => {
        if (input.isDefault) {
          await tx
            .update(customerDeliveryAddresses)
            .set({ isDefault: false })
            .where(
              and(eq(customerDeliveryAddresses.customerId, customerId), eq(customerDeliveryAddresses.isDefault, true))
            );
        }
        const [row] = await tx.insert(customerDeliveryAddresses).values({ ...input, customerId }).returning();
        return row!;
      });
    },

    // keepOnOrders (Ändra inte befintliga ordrar): every order pointing at
    // the address gets the old address as its own engångsadress first, so
    // the change only reaches new orders. Without it the orders follow, as
    // before (the FK is the only link).
    async updateDeliveryAddress(customerId: string, addressId: string, input: UpdateDeliveryAddressInput) {
      const { keepOnOrders, ...fields } = input;
      return db.transaction(async (tx) => {
        // The target first: an unknown or one-off address id must not demote
        // the customer's default on its way to a 404.
        const target = await lockDeliveryAddress(tx, customerId, addressId);
        if (!target) return null;
        if (keepOnOrders) await detachOrdersFromAddress(tx, target);
        if (Object.keys(fields).length === 0) return target;
        if (fields.isDefault === true) {
          await tx
            .update(customerDeliveryAddresses)
            .set({ isDefault: false })
            .where(
              and(eq(customerDeliveryAddresses.customerId, customerId), eq(customerDeliveryAddresses.isDefault, true))
            );
        }
        const [row] = await tx
          .update(customerDeliveryAddresses)
          .set(fields)
          .where(eq(customerDeliveryAddresses.id, addressId))
          .returning();
        return row ?? null;
      });
    },

    // The orders keep the address (user decision 2026-11-10): each one
    // pointing at it gets it as its own engångsadress before it goes, so
    // documents, the pick list and freight read the same address as before
    // — the FK's set null would otherwise move them to the customer's.
    async deleteDeliveryAddress(customerId: string, addressId: string) {
      return db.transaction(async (tx) => {
        const target = await lockDeliveryAddress(tx, customerId, addressId);
        if (!target) return null;
        await detachOrdersFromAddress(tx, target);
        const [row] = await tx.delete(customerDeliveryAddresses).where(eq(customerDeliveryAddresses.id, addressId)).returning();
        return row ?? null;
      });
    },

    // Header fields editable while quote/confirmed/in_production (service guard).
    // Reservationen (Leveranstidskontroll → Skapa tillverkningsordrar): the
    // order's status read under its row lock, inside the caller's
    // transaction — the guard and the date write cannot straddle a
    // concurrent status change. null = no such order.
    async lockSalesOrderForHeader(tx: Tx, orderId: string) {
      const [row] = await tx
        .select({
          id: salesOrders.id,
          orderNumber: salesOrders.orderNumber,
          status: salesOrders.status,
          expectedDeliveryDate: salesOrders.expectedDeliveryDate,
        })
        .from(salesOrders)
        .where(eq(salesOrders.id, orderId))
        .for("update");
      return row ?? null;
    },

    // `dbc`: the reservation writes the date inside its own transaction.
    async updateSalesOrderHeader(orderId: string, input: UpdateSalesOrderHeaderInput, dbc: Db | Tx = db) {
      return writeSalesOrderHeader(dbc, orderId, input);
    },

    // Kostnadsställen och projekt: the one dimension rule (dimension-check.ts)
    // through this repository's connection.
    async resolveDimensions(input: DimensionInput, opts: ResolveDimensionsOptions = {}) {
      return resolveDimensions(db, input, opts);
    },

    // Header PATCH: the status guard is re-read under the order's row lock
    // (the service's own check is an unlocked pre-read), a Ny leveransadress
    // is created in the same transaction, and an engångsadress the order no
    // longer uses is deleted — nothing else can reference it, but the
    // NOT EXISTS keeps a second order pointing at it (only possible through
    // a bug) from losing its address.
    //
    // Påslag på offert och order (#16 etapp 3): with `markups` (any markup
    // field sent) the plan the service made outside is re-checked here. Lock
    // order rad → order, as updateRow/deliverBatch/the invoice's commit: the
    // candidate rows FOR UPDATE in id order first, then the order. Under the
    // order's lock no row can be added (addRow's KEY SHARE waits) and the
    // candidates are read again without a lock — a row that became one in
    // between (committed after the first read) makes the plan "stale", as
    // does a locked row whose columns differ from the plan's, or an order
    // whose currency, rate or markups are no longer the ones planned with.
    // Stale ⇒ nothing written, the service plans again. Then the header and
    // the planned prices are written, a row now on an invoice (a draft
    // included) keeping its price. A planned row the lock no longer selected
    // (deleted, delivered or made manual in between) keeps its price too;
    // `kept` says why for each. No price chain runs in here.
    async updateSalesOrderHeaderWithAddress(orderId: string, input: UpdateSalesOrderHeaderInput, markups?: HeaderMarkupsGuard) {
      return db.transaction(async (tx) => {
        const locked = markups?.reprice
          ? await tx.select().from(salesOrderRows).where(repricingCandidateWhere(orderId)).orderBy(asc(salesOrderRows.id)).for("update")
          : [];
        const [order] = await tx
          .select({
            id: salesOrders.id,
            status: salesOrders.status,
            customerId: salesOrders.customerId,
            deliveryAddressId: salesOrders.deliveryAddressId,
            currency: salesOrders.currency,
            exchangeRate: salesOrders.exchangeRate,
            generalMarkupPercent: salesOrders.generalMarkupPercent,
            materialMarkupPercent: salesOrders.materialMarkupPercent,
          })
          .from(salesOrders)
          .where(eq(salesOrders.id, orderId))
          .for("update");
        if (!order) return { ok: false as const, reason: "not_found" as const };
        if (!isSalesOrderEditableStatus(order.status)) {
          return { ok: false as const, reason: "status" as const, status: order.status };
        }
        // Giltig t.o.m. is a quote's field — once confirmed the date is history.
        if (input.quoteValidUntil !== undefined && !isLiveQuoteStatus(order.status)) {
          return { ok: false as const, reason: "status" as const, status: order.status };
        }
        // Valuta: currency and rate as a quote or a confirmed order only, and
        // a new currency only on an order without rows — read under the
        // order's lock. addRow reads the currency FOR KEY SHARE before its
        // insert, so a concurrent first row either commits first (and is
        // seen here: currency_locked) or waits for this and is refused when
        // the currency it was priced in is gone (sales-order-currency-changed).
        if ((input.currency !== undefined || input.exchangeRate !== undefined) && !isLiveQuoteStatus(order.status) && order.status !== "confirmed") {
          return { ok: false as const, reason: "status" as const, status: order.status };
        }
        if (input.currency !== undefined && input.currency !== order.currency) {
          const [row] = await tx
            .select({ id: salesOrderRows.id })
            .from(salesOrderRows)
            .where(eq(salesOrderRows.salesOrderId, orderId))
            .limit(1);
          if (row) return { ok: false as const, reason: "currency_locked" as const };
        }
        const repriced: string[] = [];
        const kept: RepricingKeptUnderLock[] = [];
        if (markups) {
          const { expected, reprice } = markups;
          const sameMarkups =
            order.generalMarkupPercent === expected.generalMarkupPercent && order.materialMarkupPercent === expected.materialMarkupPercent;
          // Without a plan only the markups matter (another PATCH changed
          // them ⇒ this one does change them after all); with one the
          // currency and rate the prices were planned in too.
          const sameBasis = sameMarkups && (!reprice || (order.currency === expected.currency && order.exchangeRate === expected.exchangeRate));
          if (!sameBasis) return { ok: false as const, reason: "stale" as const };
          if (reprice) {
            const lockedIds = new Set(locked.map((r) => r.id));
            const now = await tx.select({ id: salesOrderRows.id }).from(salesOrderRows).where(repricingCandidateWhere(orderId));
            if (now.some((r) => !lockedIds.has(r.id))) return { ok: false as const, reason: "stale" as const };
            const asPlanned = (row: (typeof locked)[number], plan: PlannedRowReprice | undefined) =>
              plan !== undefined &&
              plan.articleId === row.articleId &&
              plan.quantityOrdered === row.quantityOrdered &&
              plan.unitFactor === row.unitFactor &&
              plan.unitPrice === row.unitPrice &&
              plan.discountPercent === row.discountPercent &&
              plan.priceOrigin === row.priceOrigin;
            if (locked.some((row) => !asPlanned(row, reprice.get(row.id)))) return { ok: false as const, reason: "stale" as const };
            const onInvoices = await rowsOnInvoices(
              tx,
              locked.filter((r) => reprice.get(r.id)!.after).map((r) => r.id)
            );
            for (const row of locked) {
              const after = reprice.get(row.id)!.after;
              if (!after) continue;
              if (onInvoices.has(row.id)) {
                kept.push({ rowId: row.id, reason: "invoiced" });
                continue;
              }
              await tx
                .update(salesOrderRows)
                .set({ unitPrice: String(after.unitPrice), discountPercent: String(after.discountPercent), priceOrigin: after.priceOrigin })
                .where(eq(salesOrderRows.id, row.id));
              repriced.push(row.id);
            }
            // The planned rows that left the candidates before the lock: why
            // each kept its price — for the answer only, nothing is written
            // on it.
            const left = [...reprice.entries()].filter(([id, plan]) => plan.after && !lockedIds.has(id)).map(([id]) => id);
            if (left.length > 0) {
              const current = new Map(
                (
                  await tx
                    .select({ id: salesOrderRows.id, priceOrigin: salesOrderRows.priceOrigin, quantityDelivered: salesOrderRows.quantityDelivered })
                    .from(salesOrderRows)
                    .where(inArray(salesOrderRows.id, left))
                ).map((r) => [r.id, r])
              );
              for (const id of left) {
                const row = current.get(id);
                kept.push({
                  rowId: id,
                  reason: !row ? "deleted" : row.priceOrigin === "manual" ? "manual" : Number(row.quantityDelivered) > 0 ? "delivered" : "manual",
                });
              }
            }
          }
        }
        const { newDeliveryAddress, ...fields } = input;
        // Fakturakund: the ordering customer itself is "none" — decided
        // under the order's lock (the CHECK would refuse it otherwise).
        if (fields.invoiceCustomerId === order.customerId) fields.invoiceCustomerId = null;
        if (newDeliveryAddress) {
          fields.deliveryAddressId = (await insertNewDeliveryAddress(tx, order.customerId, newDeliveryAddress)).id;
        }
        const updated = await writeSalesOrderHeader(tx, orderId, fields);
        const previous = order.deliveryAddressId;
        if (fields.deliveryAddressId !== undefined && previous && previous !== fields.deliveryAddressId) {
          await tx
            .delete(customerDeliveryAddresses)
            .where(
              and(
                eq(customerDeliveryAddresses.id, previous),
                eq(customerDeliveryAddresses.oneOff, true),
                sql`not exists (select 1 from ${salesOrders} where ${salesOrders.deliveryAddressId} = ${previous})`
              )
            );
        }
        return { ok: true as const, order: updated!, repriced, kept };
      });
    },

    // Byt kund (customer-change.ts): the facts read unlocked for the
    // preview, and the one transaction that changes the customer.
    async customerChangeFacts(orderId: string, customerId: string) {
      return loadCustomerChangeFacts(db, orderId, customerId);
    },
    async changeCustomer(orderId: string, customerId: string, plan: CustomerChangePreview, basis: string) {
      return changeOrderCustomer(db, orderId, customerId, plan, basis);
    },

    // Påslag (#16 etapp 3): the plan's read of which rows sit on a live
    // invoice (rowsOnInvoices) — re-read under the locks when the plan is
    // carried out.
    async rowsOnInvoices(rowIds: string[]) {
      return rowsOnInvoices(db, rowIds);
    },

    // Atomic: the order header and all its rows are created together, per
    // architecture.md §5's "skapa offert med rader" contract.
    // quoteValidUntil is RESOLVED by the service (today + the setting, or
    // the caller's date; null for a direct order) — the repository writes
    // what it gets. `quoted` = created as a quote, the hit-rate population.
    async createQuote(
      input: Omit<CreateQuoteInput, "rows" | "quoteValidUntil" | "currency" | "exchangeRate"> & {
        rows: SalesRowWrite[];
        quoteValidUntil: string | null;
        // Valuta: resolved by the service (the customer's currency, today's rate).
        currency?: string;
        exchangeRate?: number;
      },
      createdBy: string | null,
      // Runs last inside the create transaction (Avvikelser: the case link of
      // Skapa ersättningsorder).
      inTx?: (tx: Tx, orderId: string) => Promise<unknown>
    ) {
      return db.transaction(async (tx) => {
        // Terms are snapshotted from the customer at creation (like the PO's
        // currency) — later changes on the customer card don't touch orders.
        const [customer] = await tx.select().from(customers).where(eq(customers.id, input.customerId));
        // Fakturakund (0230): the customer's förval, copied as it is. The
        // payment term printed on the quote/confirmation is then the paying
        // customer's (the invoice takes that customer's term at Utfärda).
        const invoiceCustomerId = customer?.invoiceCustomerId ?? null;
        const billTo = invoiceCustomerId ? await loadInvoiceCustomerChoice(tx, invoiceCustomerId) : null;
        // Offerter (0138): a quote is numbered from its own series (OF-) and
        // carries the number twice — order_number (what every reader shows)
        // and quote_number (the reference that survives the confirmation).
        // A direct order (Ny kundorder) takes a KO- number and burns no OF-.
        const orderNumber = await getNextOrderNumber(tx, input.confirm ? "sales_order" : "quote");
        const deliveryAddressId = input.newDeliveryAddress
          ? (await insertNewDeliveryAddress(tx, input.customerId, input.newDeliveryAddress)).id
          : input.deliveryAddressId;
        const [order] = await tx
          .insert(salesOrders)
          .values({
            orderNumber,
            quoteNumber: input.confirm ? null : orderNumber,
            customerId: input.customerId,
            customerOrderNumber: input.customerOrderNumber,
            customerInquiryNumber: input.customerInquiryNumber,
            customerReference: input.customerReference,
            deliveryAddressId,
            deliveryTermId: customer?.deliveryTermId ?? null,
            paymentTermId: (billTo ? billTo.paymentTermId : customer?.paymentTermId) ?? null,
            carrierId: customer?.carrierId ?? null,
            invoiceCustomerId,
            expectedDeliveryDate: input.expectedDeliveryDate,
            requestedDeliveryDate: input.requestedDeliveryDate,
            note: input.note,
            quoted: !input.confirm,
            quoteValidUntil: input.quoteValidUntil,
            currency: input.currency ?? "SEK",
            exchangeRate: String(input.exchangeRate ?? 1),
            // Kostnadsställen och projekt (header) — validated by the service.
            costCenterId: input.costCenterId ?? null,
            projectId: input.projectId ?? null,
            createdBy,
          })
          .returning();

        // One statement for all rows ⇒ one defaultNow() (the transaction
        // start) for every created_at, and listRowsByOrder sorts on it — so
        // the rows are stamped a millisecond apart in input order (the same
        // fix as invoice.repository's createInvoice rows). Two configured rows
        // of the same template are legal, so the article is no tiebreaker.
        const now = Date.now();
        // A row with a Ställkostnad gets its id up front, so the charge row
        // right after it can point at it in the same statement.
        let stamp = 0;
        const rows = await tx
          .insert(salesOrderRows)
          .values(
            input.rows.flatMap((r) => {
              const id = r.setupCharge ? randomUUID() : undefined;
              const main = {
                ...(id ? { id } : {}),
                salesOrderId: order!.id,
                articleId: r.articleId,
                quantityOrdered: String(r.quantity),
                unitPrice: String(r.unitPrice),
                // discountPercent is optional on the input type (the price
                // chain fills it in when the service calls resolveRowInput,
                // but direct repository callers — e.g. pre-C3 tests — may omit
                // it entirely). String(undefined) would send the literal text
                // "undefined" to a numeric column; default to the column's own
                // "0" instead.
                discountPercent: String(r.discountPercent ?? 0),
                unitId: r.unitId,
                unitFactor: r.unitFactor !== null ? String(r.unitFactor) : null,
                configuration: r.configuration ?? null,
                configurationCost: r.configurationCost ?? null,
                // null = the row follows the order's Leveransdatum.
                expectedDeliveryDate: r.expectedDeliveryDate ?? null,
                requestedDeliveryDate: r.requestedDeliveryDate ?? null,
                priceOrigin: r.priceOrigin ?? "manual",
                createdAt: new Date(now + stamp++),
              };
              return id && r.setupCharge
                ? [main, setupChargeRowValues(order!.id, id, r.setupCharge, new Date(now + stamp++))]
                : [main];
            })
          )
          .returning();

        // Tillägg: quote.created. Ny kundorder (confirm) is confirmed by the
        // service right after, through updateStatus, which sends
        // sales_order.confirmed.
        if (!input.confirm) {
          await pluginEvents.emit(tx, { type: "quote.created", entityId: order!.id, entityNumber: order!.orderNumber });
        }
        if (inTx) await inTx(tx, order!.id);

        return { order: withDocumentKind(order!), rows };
      });
    },

    async findSalesOrderById(id: string) {
      const [row] = await db
        .select({
          ...getTableColumns(salesOrders),
          documentKind: documentKindSql,
          customerName: customers.name,
          // The order card's "Fakturera" points at the samlingsfakturering
          // routine instead of the invoice dialog for flagged customers.
          // Fakturakund (0230): the flag of the customer the order is billed
          // to — the fakturakund's when the order has one.
          customerCollectiveInvoicing: sql<boolean>`coalesce(${invoiceCustomers.collectiveInvoicing}, ${customers.collectiveInvoicing})`,
          customerNumber: customers.customerNumber,
          billToCustomerId: billToCustomerIdSql,
          invoiceCustomerNumber: invoiceCustomers.customerNumber,
          invoiceCustomerName: invoiceCustomers.name,
          // Språk (#7): the language the quote/order confirmation/delivery
          // note are printed in (live) — the card's mail defaults follow it.
          customerLanguage: customers.language,
          deliveryAddressLabel: customerDeliveryAddresses.label,
          deliveryAddress: customerDeliveryAddresses.address,
          deliveryPostalCode: customerDeliveryAddresses.postalCode,
          deliveryCity: customerDeliveryAddresses.city,
          deliveryCountry: customerDeliveryAddresses.country,
          // The order card shows an engångsadress, which the customer's
          // address list (its picker) does not carry.
          deliveryAddressOneOff: customerDeliveryAddresses.oneOff,
          deliveryTermCode: deliveryTerms.code,
          deliveryTermName: deliveryTerms.name,
          paymentTermCode: paymentTerms.code,
          paymentTermName: paymentTerms.name,
          // Dokument på engelska (#7): the terms' English names for the PDFs.
          deliveryTermNameEn: deliveryTerms.nameEn,
          paymentTermNameEn: paymentTerms.nameEn,
          carrierCode: carriers.code,
          carrierName: carriers.name,
          // Förlorad: the reason's code/name and who marked it (null unless lost).
          lostReasonCode: quoteLossReasons.code,
          lostReasonName: quoteLossReasons.name,
          lostByName: lostByUser.name,
          // Kostnadsställen och projekt: the header's objects for the card.
          costCenter: { id: orderCostCenters.id, code: orderCostCenters.code, name: orderCostCenters.name },
          project: { id: orderProjects.id, code: orderProjects.code, name: orderProjects.name },
          // Skapa kundorder från offert: the source quote's number (its OF-
          // number; a quote from before 0138 has only its order number) —
          // the card's Offertnummer and the confirmation's "Vår offert:".
          // null = the order was not created from a quote.
          sourceQuoteNumber: sql<string | null>`coalesce(${sourceQuotes.quoteNumber}, ${sourceQuotes.orderNumber})`,
        })
        .from(salesOrders)
        .innerJoin(customers, eq(customers.id, salesOrders.customerId))
        .leftJoin(invoiceCustomers, eq(invoiceCustomers.id, salesOrders.invoiceCustomerId))
        .leftJoin(sourceQuotes, eq(sourceQuotes.id, salesOrders.sourceQuoteId))
        .leftJoin(customerDeliveryAddresses, eq(customerDeliveryAddresses.id, salesOrders.deliveryAddressId))
        .leftJoin(deliveryTerms, eq(deliveryTerms.id, salesOrders.deliveryTermId))
        .leftJoin(paymentTerms, eq(paymentTerms.id, salesOrders.paymentTermId))
        .leftJoin(carriers, eq(carriers.id, salesOrders.carrierId))
        .leftJoin(quoteLossReasons, eq(quoteLossReasons.id, salesOrders.lostReasonId))
        .leftJoin(lostByUser, eq(lostByUser.id, salesOrders.lostBy))
        .leftJoin(orderCostCenters, eq(orderCostCenters.id, salesOrders.costCenterId))
        .leftJoin(orderProjects, eq(orderProjects.id, salesOrders.projectId))
        .where(eq(salesOrders.id, id));
      return row ?? null;
    },

    // `today` (Stockholm) dates the status filter Sen (late-orders.ts).
    // `onlyIds`: the status filter Leverans i fara, resolved by the service
    // from the planning service — an empty list means "nothing matches".
    async listSalesOrders(query: ListSalesOrdersQuery, today: string, opts: { onlyIds?: string[] } = {}) {
      // Nästa leveransdatum: the earliest effective date among rows not
      // fully delivered, else the order's own — same rule as
      // listPurchaseOrders, so one early row shows the order late. Also the
      // deliveryTo filter's and sort=delivery's date.
      const nextDeliveryDateSql = sql<string | null>`coalesce((select min(coalesce(r.expected_delivery_date, ${salesOrders.expectedDeliveryDate})) from ${salesOrderRows} r where r.sales_order_id = ${salesOrders}.id and r.quantity_delivered < r.quantity_ordered), ${salesOrders.expectedDeliveryDate})`;
      const conditions = [];
      if (query.search) {
        const pattern = ilikePattern(query.search);
        // Also matches on the order's own rows — an article number/name, not
        // just the order number/customer — mirrors listPurchaseOrders' EXISTS
        // search; and on the order customer's own article number for a row
        // (Kundens artikelnummer, 2026-11-30), what the customer quotes.
        conditions.push(
          or(
            ilike(salesOrders.orderNumber, pattern),
            // A confirmed quote is still found on its OF- number.
            ilike(salesOrders.quoteNumber, pattern),
            ilike(customers.name, pattern),
            exists(
              db
                .select({ one: sql`1` })
                .from(salesOrderRows)
                .innerJoin(articles, eq(articles.id, salesOrderRows.articleId))
                .leftJoin(
                  customerArticleNumbers,
                  and(
                    eq(customerArticleNumbers.articleId, salesOrderRows.articleId),
                    eq(customerArticleNumbers.customerId, salesOrders.customerId)
                  )
                )
                .where(
                  and(
                    eq(salesOrderRows.salesOrderId, salesOrders.id),
                    or(
                      ilike(articles.articleNumber, pattern),
                      ilike(articles.name, pattern),
                      ilike(customerArticleNumbers.customerArticleNumber, pattern)
                    )
                  )
                )
            )
          )
        );
      }
      const { statuses, late } = splitLateFilter(query.status);
      if (statuses) conditions.push(inArray(salesOrders.status, statuses));
      if (late) conditions.push(salesOrderLate(today));
      if (opts.onlyIds) conditions.push(opts.onlyIds.length > 0 ? inArray(salesOrders.id, opts.onlyIds) : sql`false`);
      if (query.kind) conditions.push(sql`${documentKindSql} = ${query.kind}`);
      if (query.deliveryTo) conditions.push(sql`${nextDeliveryDateSql} <= ${query.deliveryTo}::date`);
      const where = conditions.length > 0 ? and(...conditions) : undefined;

      // Correlated-subquery shape as listPurchaseOrders' openRowCount —
      // opt-in (withOpenRows) so the plain register list doesn't pay for it.
      const openRowCountSql = sql<number>`(select count(*)::int from ${salesOrderRows} r where r.sales_order_id = ${salesOrders}.id and r.quantity_delivered < r.quantity_ordered)`;

      // The stored Sendify answer (freight_quote jsonb) is detail-only —
      // the register list would otherwise ship it on every row.
      const { freightQuote: _freightQuote, ...listColumns } = getTableColumns(salesOrders);

      const [rows, totalRows] = await Promise.all([
        db
          .select({
            ...listColumns,
            documentKind: documentKindSql,
            customerName: customers.name,
            nextDeliveryDate: nextDeliveryDateSql,
            lostReasonCode: quoteLossReasons.code,
            lostReasonName: quoteLossReasons.name,
            lostByName: lostByUser.name,
            ...(query.withOpenRows ? { openRowCount: openRowCountSql } : {}),
          })
          .from(salesOrders)
          .innerJoin(customers, eq(customers.id, salesOrders.customerId))
          .leftJoin(quoteLossReasons, eq(quoteLossReasons.id, salesOrders.lostReasonId))
          .leftJoin(lostByUser, eq(lostByUser.id, salesOrders.lostBy))
          .where(where)
          .orderBy(
            ...listSortOrder(
              query.sort,
              {
                orderNumber: salesOrders.orderNumber,
                // Offert shows the OF- number once the quote has one.
                displayNumber: sql`coalesce(${salesOrders.quoteNumber}, ${salesOrders.orderNumber})`,
                customerName: customers.name,
                status: salesOrders.status,
                currency: salesOrders.currency,
                delivery: [nextDeliveryDateSql, salesOrders.orderNumber],
                quoteValidUntil: salesOrders.quoteValidUntil,
              },
              [desc(salesOrders.orderNumber)],
              salesOrders.id
            )
          )
          .limit(query.limit)
          .offset(query.offset),
        db
          .select({ total: count() })
          .from(salesOrders)
          .innerJoin(customers, eq(customers.id, salesOrders.customerId))
          .where(where),
      ]);
      return { rows, total: totalRows[0]!.total };
    },

    // State-machine transitions and the manual override. Leaving `lost`
    // clears the lost_* columns (Öppna igen's rule applies to setStatus
    // too); entering it through the override stamps when/who without a
    // reason — "Ingen orsak angiven" — unless the order already is lost.
    // fromStatus makes the update conditional (null = the order had moved on),
    // so a confirm cannot overwrite a concurrent Förlorad and vice versa.
    //
    // Offerter (0138): the one writer of a quote → order transition (Bekräfta,
    // the order confirmation mail, setStatus and create-with-confirm all come
    // through here), so it also hands out the KO- number: an order status on
    // a row still numbered by its quote (order_number = quote_number) takes
    // the next sales_order number, quote_number stays as the reference. The
    // row is locked first and the number drawn only when the transition
    // really happens — a failed fromStatus burns nothing, and a concurrent
    // second transition sees the new number and draws none.
    // `nothingDelivered` (Avbryt order): refuse once any row has been
    // delivered — read after the header lock, which a delivery takes last
    // (rows → header), so one in flight has committed or will find the new
    // status.
    async updateStatus(
      id: string,
      status: SalesOrderStatus,
      lostBy: string | null = null,
      fromStatus?: SalesOrderStatus,
      opts: { nothingDelivered?: boolean } = {}
    ) {
      return db.transaction((tx) => updateStatusInTx(tx, id, status, lostBy, fromStatus, opts));
    },

    // Avbryt order inside the planning transaction (KO → TO → inköp etapp
    // 5: the kundorder cancelled with its follow-ups) — the same write.
    updateStatusInTx: (
      tx: Tx,
      id: string,
      status: SalesOrderStatus,
      lostBy: string | null = null,
      fromStatus?: SalesOrderStatus,
      opts: { nothingDelivered?: boolean } = {}
    ) => updateStatusInTx(tx, id, status, lostBy, fromStatus, opts),

    // The order confirmation mail confirms the quote only AFTER the send
    // succeeded, yet the attached confirmation must already carry the KO-
    // number. So the mail path reserves it first: a quote still numbered by
    // its OF- number gets the next sales_order number written to
    // order_number (status stays quote; updateStatus then draws none).
    // Returns the number the confirmation carries — reserved now, or earlier
    // by a send that failed or is still in flight (the reservation is kept so
    // a retry or a concurrent send prints the same number) — and null when
    // the order is no longer a quote.
    async reserveOrderNumber(id: string): Promise<string | null> {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select({ status: salesOrders.status, orderNumber: salesOrders.orderNumber, quoteNumber: salesOrders.quoteNumber })
          .from(salesOrders)
          .where(eq(salesOrders.id, id))
          .for("update");
        if (!current || current.status !== "quote") return null;
        if (current.quoteNumber === null || current.orderNumber !== current.quoteNumber) return current.orderNumber;
        const orderNumber = await getNextOrderNumber(tx, "sales_order");
        await tx.update(salesOrders).set({ orderNumber, updatedAt: new Date() }).where(eq(salesOrders.id, id));
        return orderNumber;
      });
    },

    // Förlorad: conditional on status quote so a concurrent confirm/cancel
    // cannot be overwritten — null = the order is no longer a quote (or gone).
    async markLost(id: string, input: { reasonId: string; note: string | null; userId: string | null }) {
      const [row] = await db
        .update(salesOrders)
        .set({
          status: "lost",
          orderNumber: sql`coalesce(${salesOrders.quoteNumber}, ${salesOrders.orderNumber})`,
          lostReasonId: input.reasonId,
          lostNote: input.note,
          lostAt: new Date(),
          lostBy: input.userId,
          updatedAt: new Date(),
        })
        .where(and(eq(salesOrders.id, id), eq(salesOrders.status, "quote")))
        .returning();
      return row ? withDocumentKind(row) : null;
    },

    // Öppna igen: back to quote with the lost_* columns cleared; the
    // validity date is left as it is (the user sees it on the card). null =
    // not lost any more (or gone).
    async reopenLost(id: string) {
      const [row] = await db
        .update(salesOrders)
        .set({ status: "quote", lostReasonId: null, lostNote: null, lostAt: null, lostBy: null, updatedAt: new Date() })
        .where(and(eq(salesOrders.id, id), eq(salesOrders.status, "lost")))
        .returning();
      return row ? withDocumentKind(row) : null;
    },

    // Skapa kundorder från offert: a NEW order as a copy of the quote, which
    // stays and becomes Order (ordered) — one transaction.
    //
    // Lock: the quote's header FOR UPDATE first and nothing else. Its rows
    // are read in ONE statement without locks — every row writer ends on the
    // header (rad → huvud: updateRow/deleteRow bump the revision, addRow
    // takes KEY SHARE on it first), so a row change in flight either
    // committed before the header lock was granted or is not in the copy at
    // all; and since no row lock is taken here the rad → huvud order of
    // those writers is never crossed. Two concurrent calls queue on the
    // header: the second sees `ordered` and makes a second order. A
    // concurrent Förlorad (markLost's UPDATE … WHERE status = 'quote') or
    // Bekräfta (updateStatus, same lock) waits too, and exactly one wins.
    //
    // Number: the next KO- of the sales_order series, drawn inside the
    // transaction like createQuote's — or the one a failed/in-flight order
    // confirmation mail reserved on the quote (reserveOrderNumber), which
    // the quote hands over as it goes back to its OF- number.
    //
    // Copied as they are: the header (references, terms, currency AND rate,
    // markups, dimensions, dates, note, the freight choice) and the rows in
    // the quote's order (quantity, unit, price, discount, price origin,
    // configuration and its cost, row date) — no price chain runs. An
    // engångsadress belongs to the quote, so the order gets its own copy; a
    // ställkostnadsrad is re-pointed at its article row's copy. Not copied:
    // quoted (false), quote_number (null), Giltig t.o.m., lost_*, the
    // revision (a new document starts at 1), deliveries and invoices.
    // The quote's revision is NOT bumped — a status change never does.
    async createOrderFromQuote(quoteId: string, createdBy: string | null) {
      return db.transaction(async (tx) => {
        const [quote] = await tx.select().from(salesOrders).where(eq(salesOrders.id, quoteId)).for("update");
        if (!quote) return { ok: false as const, reason: "not_found" as const };
        if (!isLiveQuoteStatus(quote.status)) {
          return { ok: false as const, reason: "status" as const, status: quote.status };
        }
        const quoteDisplayNumber = quote.quoteNumber ?? quote.orderNumber;
        const reserved = quote.quoteNumber !== null && quote.orderNumber !== quote.quoteNumber ? quote.orderNumber : null;
        // The quote first: it must have let go of a reserved KO- number
        // before the order takes it (order_number is unique).
        await tx
          .update(salesOrders)
          .set({ status: "ordered", orderNumber: quoteDisplayNumber, updatedAt: new Date() })
          .where(eq(salesOrders.id, quoteId));
        const orderNumber = reserved ?? (await getNextOrderNumber(tx, "sales_order"));

        let deliveryAddressId = quote.deliveryAddressId;
        if (deliveryAddressId) {
          const [address] = await tx
            .select()
            .from(customerDeliveryAddresses)
            .where(eq(customerDeliveryAddresses.id, deliveryAddressId));
          if (address?.oneOff) {
            const [copy] = await tx
              .insert(customerDeliveryAddresses)
              .values({
                customerId: address.customerId,
                label: address.label,
                address: address.address,
                postalCode: address.postalCode,
                city: address.city,
                country: address.country,
                isDefault: false,
                oneOff: true,
              })
              .returning({ id: customerDeliveryAddresses.id });
            deliveryAddressId = copy!.id;
          }
        }

        const [order] = await tx
          .insert(salesOrders)
          .values({
            orderNumber,
            quoteNumber: null,
            sourceQuoteId: quote.id,
            status: "confirmed",
            quoted: false,
            quoteValidUntil: null,
            customerId: quote.customerId,
            invoiceCustomerId: quote.invoiceCustomerId,
            customerOrderNumber: quote.customerOrderNumber,
            customerInquiryNumber: quote.customerInquiryNumber,
            customerReference: quote.customerReference,
            deliveryAddressId,
            deliveryTermId: quote.deliveryTermId,
            paymentTermId: quote.paymentTermId,
            carrierId: quote.carrierId,
            freightProductId: quote.freightProductId,
            freightCarrierPrice: quote.freightCarrierPrice,
            freightQuote: quote.freightQuote,
            costCenterId: quote.costCenterId,
            projectId: quote.projectId,
            expectedDeliveryDate: quote.expectedDeliveryDate,
            requestedDeliveryDate: quote.requestedDeliveryDate,
            note: quote.note,
            currency: quote.currency,
            exchangeRate: quote.exchangeRate,
            generalMarkupPercent: quote.generalMarkupPercent,
            materialMarkupPercent: quote.materialMarkupPercent,
            createdBy,
          })
          .returning();

        // The quote's rows in the card's order (listRowsByOrder's), copied
        // in one statement and stamped a millisecond apart like createQuote's
        // — the order's rows sort on created_at too. New ids up front, so a
        // ställkostnadsrad can point at its article row's copy.
        const quoteRows = await tx
          .select()
          .from(salesOrderRows)
          .where(eq(salesOrderRows.salesOrderId, quoteId))
          .orderBy(asc(salesOrderRows.createdAt), asc(salesOrderRows.id));
        const newIds = new Map(quoteRows.map((r) => [r.id, randomUUID()]));
        const now = Date.now();
        const rows =
          quoteRows.length === 0
            ? []
            : await tx
                .insert(salesOrderRows)
                .values(
                  quoteRows.map((r, i) => ({
                    id: newIds.get(r.id)!,
                    salesOrderId: order!.id,
                    articleId: r.articleId,
                    quantityOrdered: r.quantityOrdered,
                    unitPrice: r.unitPrice,
                    discountPercent: r.discountPercent,
                    unitId: r.unitId,
                    unitFactor: r.unitFactor,
                    expectedDeliveryDate: r.expectedDeliveryDate,
                    requestedDeliveryDate: r.requestedDeliveryDate,
                    configuration: r.configuration,
                    configurationCost: r.configurationCost,
                    setupForRowId: r.setupForRowId ? (newIds.get(r.setupForRowId) ?? null) : null,
                    priceOrigin: r.priceOrigin,
                    createdAt: new Date(now + i),
                  }))
                )
                .returning();

        // Tillägg: a new order exists — the same event Ny kundorder and
        // Bekräfta send (updateStatus).
        await pluginEvents.emit(tx, { type: "sales_order.confirmed", entityId: order!.id, entityNumber: order!.orderNumber });

        return {
          ok: true as const,
          order: withDocumentKind(order!),
          rows,
          quote: { id: quote.id, number: quoteDisplayNumber, statusBefore: quote.status },
        };
      });
    },

    // The orders Skapa kundorder made from this quote, oldest first.
    async listOrdersFromQuote(quoteId: string) {
      return db
        .select({ id: salesOrders.id, orderNumber: salesOrders.orderNumber, status: salesOrders.status, createdAt: salesOrders.createdAt })
        .from(salesOrders)
        .where(eq(salesOrders.sourceQuoteId, quoteId))
        .orderBy(asc(salesOrders.createdAt), asc(salesOrders.orderNumber));
    },

    // invoiceOrder was removed in C1 — the invoice module (invoice.repository.ts)
    // now assigns the FA number, on the invoices table rather than the order.

    // Valuta: `pricedIn` is the order currency the service priced the row
    // in (read before this transaction). The order is read FOR KEY SHARE
    // first — the header PATCH changes the currency under FOR UPDATE, which
    // this waits for (and vice versa: a PATCH waits for this row and then
    // sees it, sales-order-currency-locked) — so a row priced in the old
    // currency never lands on an order in a new one. KEY SHARE, not SHARE:
    // two concurrent addRows both bump the revision (an UPDATE of the order,
    // FOR NO KEY UPDATE), which a held FOR SHARE would deadlock. Only the
    // order is locked here (no row exists yet), so the rad → huvud order of
    // updateRow/replaceRowConfiguration is not crossed.
    //
    // Påslag (#16 etapp 3): `pricedWithMarkups` (a row priced by the chain)
    // is the order's markups the service priced with — compared under the
    // same KEY SHARE, so a header PATCH that changed them meanwhile (and
    // repriced only the rows it saw) refuses this row instead
    // (sales-order-markups-changed). undefined = an à-pris was sent.
    async addRow(salesOrderId: string, input: SalesRowWrite, pricedIn?: string, pricedWithMarkups?: PriceMarkups | null) {
      return db.transaction(async (tx) => {
        const [order] = await tx
          .select({
            orderNumber: salesOrders.orderNumber,
            status: salesOrders.status,
            currency: salesOrders.currency,
            generalMarkupPercent: salesOrders.generalMarkupPercent,
            materialMarkupPercent: salesOrders.materialMarkupPercent,
          })
          .from(salesOrders)
          .where(eq(salesOrders.id, salesOrderId))
          .for("key share");
        // The status again under the key lock — it waits for a delivery's
        // header lock, so a row never lands on an order that just became
        // Levererad (or was cancelled) after the service's unlocked check.
        if (order && !isSalesOrderEditableStatus(order.status)) {
          throw new SalesOrderRowsLockedError(order.status);
        }
        if (pricedIn !== undefined) {
          if (order && order.currency !== pricedIn) throw new SalesOrderCurrencyChangedError(order.orderNumber, pricedIn, order.currency);
          if (order && pricedWithMarkups !== undefined) {
            const current = orderMarkupsOf(order);
            if (
              current.generalMarkupPercent !== (pricedWithMarkups?.generalMarkupPercent ?? null) ||
              current.materialMarkupPercent !== (pricedWithMarkups?.materialMarkupPercent ?? null)
            ) {
              throw new SalesOrderMarkupsChangedError(order.orderNumber);
            }
          }
        }
        return insertRow(tx, salesOrderId, input);
      });
    },

    // Fraktraden (setFreightRow): the article's existing ORDINARY row — not
    // a configured row, not a ställkostnadsrad — or a new one, decided under
    // the order's exclusive row lock (FOR NO KEY UPDATE) so two concurrent
    // "Lägg till frakt" never leave two freight rows: the loser waits for
    // the winner's commit and then sees its row. The same article may
    // otherwise sit on several rows, so the database no longer guards this.
    // The lock conflicts with the header PATCH's FOR UPDATE (the currency
    // check below is therefore sound) but not with addRow's KEY SHARE; only
    // the order is locked, so the rad → huvud order of updateRow is not
    // crossed. The earliest row wins when several already exist.
    async findOrAddArticleRow(salesOrderId: string, input: SalesRowWrite, pricedIn?: string) {
      return db.transaction(async (tx) => {
        const [order] = await tx
          .select({ orderNumber: salesOrders.orderNumber, currency: salesOrders.currency })
          .from(salesOrders)
          .where(eq(salesOrders.id, salesOrderId))
          .for("no key update");
        if (pricedIn !== undefined && order && order.currency !== pricedIn) {
          throw new SalesOrderCurrencyChangedError(order.orderNumber, pricedIn, order.currency);
        }
        const [existing] = await tx
          .select()
          .from(salesOrderRows)
          .where(
            and(
              eq(salesOrderRows.salesOrderId, salesOrderId),
              eq(salesOrderRows.articleId, input.articleId),
              isNull(salesOrderRows.configuration),
              isNull(salesOrderRows.setupForRowId)
            )
          )
          .orderBy(asc(salesOrderRows.createdAt), asc(salesOrderRows.id))
          .limit(1);
        if (existing) return { row: existing, created: false as const };
        return { row: await insertRow(tx, salesOrderId, input), created: true as const };
      });
    },

    async findRowById(rowId: string) {
      const [row] = await db.select().from(salesOrderRows).where(eq(salesOrderRows.id, rowId));
      return row ?? null;
    },

    // E3 (KO→TO-koppling): the manufacturing service's pre-tx read — joins
    // in exactly what it needs to validate a TO-against-KO-row link
    // (order status, article type) and to show the customer on the TO card.
    async findRowForManufacturing(rowId: string): Promise<SalesOrderRowForManufacturing | null> {
      const [row] = await db
        .select({
          id: salesOrderRows.id,
          salesOrderId: salesOrderRows.salesOrderId,
          orderNumber: salesOrders.orderNumber,
          orderStatus: salesOrders.status,
          customerName: customers.name,
          customerLanguage: customers.language,
          customerOrderNumber: salesOrders.customerOrderNumber,
          articleId: salesOrderRows.articleId,
          articleType: articles.type,
          quantityOrdered: salesOrderRows.quantityOrdered,
          configuration: salesOrderRows.configuration,
          customerPalletCardCode: customers.palletCardCode,
          deliveryAddress: customerDeliveryAddresses.address,
          deliveryPostalCode: customerDeliveryAddresses.postalCode,
          deliveryCity: customerDeliveryAddresses.city,
          deliveryCountry: customerDeliveryAddresses.country,
        })
        .from(salesOrderRows)
        .innerJoin(salesOrders, eq(salesOrders.id, salesOrderRows.salesOrderId))
        .innerJoin(customers, eq(customers.id, salesOrders.customerId))
        .innerJoin(articles, eq(articles.id, salesOrderRows.articleId))
        .leftJoin(customerDeliveryAddresses, eq(customerDeliveryAddresses.id, salesOrders.deliveryAddressId))
        .where(eq(salesOrderRows.id, rowId));
      if (!row) return null;
      const { deliveryAddress, deliveryPostalCode, deliveryCity, deliveryCountry, ...rest } = row;
      return {
        ...rest,
        quantityOrdered: Number(row.quantityOrdered),
        configuration: (row.configuration as OrderRowConfiguration | null) ?? null,
        deliveryAddress: deliveryAddress
          ? { address: deliveryAddress, postalCode: deliveryPostalCode, city: deliveryCity, country: deliveryCountry }
          : null,
      };
    },

    // Konfigurator 4c: the row a configured TO is created from, locked FOR
    // UPDATE inside the TO's own transaction — the same row lock Ändra
    // konfiguration takes first (rowConfigurationGuards), so the two
    // serialise: either the TO sees the new key and refuses, or Ändra
    // konfiguration sees the TO and refuses. Row before order, as there.
    async lockRowForManufacturing(
      tx: Tx,
      rowId: string
    ): Promise<{ configurationKey: string | null; quantityOrdered: number; quantityDelivered: number } | null> {
      const [row] = await tx
        .select({
          configuration: salesOrderRows.configuration,
          quantityOrdered: salesOrderRows.quantityOrdered,
          quantityDelivered: salesOrderRows.quantityDelivered,
        })
        .from(salesOrderRows)
        .where(eq(salesOrderRows.id, rowId))
        .for("update");
      if (!row) return null;
      return {
        configurationKey: (row.configuration as OrderRowConfiguration | null)?.key ?? null,
        quantityOrdered: Number(row.quantityOrdered),
        quantityDelivered: Number(row.quantityDelivered),
      };
    },

    // Atomic like deliverGoods: locks the row so a concurrent delivery can't
    // slip past the quantity-vs-delivered guard, then recomputes the order
    // status — lowering a quantity to exactly what's delivered can complete
    // an in-production order.
    async updateRow(
      orderId: string,
      rowId: string,
      // Konfigurator 4b: the service hands a re-evaluated configuration along
      // when a quantity change repriced a configured row; undefined leaves
      // the stored one as it is. 4c: likewise the förkalkyl at the new
      // quantity (configurationCost; undefined = untouched, null = unknown).
      // Påslag (#16, 0197): `priceOrigin` is written as given — the service
      // sends it when it set the price itself (the chain at a new quantity:
      // its step, or manual with a rabatt sent along; a configured row:
      // manual). Without it, an à-pris or a rabatt in the patch that differs
      // from the stored one makes the row manual, compared under the row
      // lock at the columns' scales (4 and 2 decimals): the order card
      // always resends both, and resending them unchanged keeps the origin.
      // Påslag (#16 etapp 3): when the chain priced the row,
      // `pricedWithMarkups` is the order's markups it was priced with —
      // re-read FOR KEY SHARE after the row lock (row → order, as the
      // revision bump), "markups_changed" when a header PATCH changed them.
      patch: Omit<UpdateSalesOrderRowInput, "unitId" | "bumpRevision"> &
        Partial<UnitSnapshot> & {
          configuration?: OrderRowConfiguration;
          configurationCost?: OrderRowConfigurationCost | null;
          priceOrigin?: SalesRowPriceOrigin;
          pricedWithMarkups?: PriceMarkups | null;
        },
      bump = true
    ): Promise<SalesRowMutationResult> {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(salesOrderRows)
          .where(and(eq(salesOrderRows.id, rowId), eq(salesOrderRows.salesOrderId, orderId)))
          .for("update");
        if (!row) return { ok: false, reason: "row_not_found" };
        await lockOrderHeaderForRowWrite(tx, orderId);
        if (patch.pricedWithMarkups !== undefined && !(await orderMarkupsUnchanged(tx, orderId, patch.pricedWithMarkups))) {
          return { ok: false, reason: "markups_changed" };
        }
        // An over-delivered row (#24) holds more delivered than ordered: an
        // edit that resends the same quantity (the card always sends it) is
        // no reduction and must not be refused.
        if (
          patch.quantity !== undefined &&
          patch.quantity !== Number(row.quantityOrdered) &&
          patch.quantity < Number(row.quantityDelivered)
        ) {
          return { ok: false, reason: "quantity_below_delivered" };
        }

        const set: {
          quantityOrdered?: string;
          unitPrice?: string;
          discountPercent?: string;
          unitId?: string | null;
          unitFactor?: string | null;
          configuration?: OrderRowConfiguration;
          configurationCost?: OrderRowConfigurationCost | null;
          expectedDeliveryDate?: string | null;
          requestedDeliveryDate?: string | null;
          priceOrigin?: SalesRowPriceOrigin;
        } = {};
        if (patch.quantity !== undefined) set.quantityOrdered = String(patch.quantity);
        if (patch.unitPrice !== undefined) set.unitPrice = String(patch.unitPrice);
        if (patch.discountPercent !== undefined) set.discountPercent = String(patch.discountPercent);
        if (patch.unitId !== undefined) set.unitId = patch.unitId;
        if (patch.unitFactor !== undefined) set.unitFactor = patch.unitFactor !== null ? String(patch.unitFactor) : null;
        if (patch.configuration !== undefined) set.configuration = patch.configuration;
        if (patch.configurationCost !== undefined) set.configurationCost = patch.configurationCost;
        if (patch.expectedDeliveryDate !== undefined) set.expectedDeliveryDate = patch.expectedDeliveryDate;
        if (patch.requestedDeliveryDate !== undefined) set.requestedDeliveryDate = patch.requestedDeliveryDate;
        if (patch.priceOrigin !== undefined) set.priceOrigin = patch.priceOrigin;
        else if (
          (patch.unitPrice !== undefined && Math.round(patch.unitPrice * 10000) !== Math.round(Number(row.unitPrice) * 10000)) ||
          (patch.discountPercent !== undefined &&
            Math.round(patch.discountPercent * 100) !== Math.round(Number(row.discountPercent) * 100))
        ) {
          set.priceOrigin = "manual";
        }
        const [updated] = await tx.update(salesOrderRows).set(set).where(eq(salesOrderRows.id, rowId)).returning();

        if (bump) await bumpRevision(tx, orderId);
        const orderStatus = await recomputeDeliveredStatus(tx, orderId);
        return { ok: true, row: updated!, orderStatus };
      });
    },

    // Ändra konfiguration (4b), the variant branch's pre-read: the same four
    // guards as replaceRowConfiguration, WITHOUT a lock and outside any
    // transaction. The service runs it before resolveVariant so a refusal
    // (invoice row, delivery, live TO, order status) is raised before a stray
    // variant article gets created; it is advisory only — the locked
    // re-check inside replaceRowConfiguration stays the authority.
    async readRowConfigurationLock(orderId: string, rowId: string): Promise<RowConfigurationMutationResult> {
      const found = await rowConfigurationGuards(db, orderId, rowId, false);
      if (!found.ok) return found;
      return { ok: true, row: found.row, previous: found.row, orderStatus: found.orderStatus };
    },

    // Ändra konfiguration (4b): every guard is re-checked INSIDE the
    // transaction with the row locked (the service's pre-reads are advisory),
    // then article/configuration/price are replaced in one UPDATE. A variant
    // that already sits on the order as an ordinary row is fine — the order
    // then has two rows on it.
    async replaceRowConfiguration(
      orderId: string,
      rowId: string,
      patch: {
        articleId: string;
        configuration: OrderRowConfiguration | null;
        // 4c: the new configuration's förkalkyl; null on a variant row.
        configurationCost: OrderRowConfigurationCost | null;
        unitPrice: number;
        discountPercent: number;
        // Påslag (#16, 0197): the replaced price's origin — the variant
        // chain's step on a variant row, manual on a beställningsvara.
        priceOrigin: SalesRowPriceOrigin;
        // A variant row priced by the chain: the order's markups it was
        // priced with, re-read like updateRow's (#16 etapp 3).
        pricedWithMarkups?: PriceMarkups | null;
      },
      bump = true
    ): Promise<RowConfigurationMutationResult> {
      return db.transaction(async (tx) => {
        const found = await rowConfigurationGuards(tx, orderId, rowId, true);
        if (!found.ok) return found;
        await lockOrderHeaderForRowWrite(tx, orderId);
        if (patch.pricedWithMarkups !== undefined && !(await orderMarkupsUnchanged(tx, orderId, patch.pricedWithMarkups))) {
          return { ok: false, reason: "markups_changed" };
        }

        const [updated] = await tx
          .update(salesOrderRows)
          .set({
            articleId: patch.articleId,
            configuration: patch.configuration,
            configurationCost: patch.configurationCost,
            unitPrice: String(patch.unitPrice),
            discountPercent: String(patch.discountPercent),
            priceOrigin: patch.priceOrigin,
          })
          .where(eq(salesOrderRows.id, rowId))
          .returning();
        if (bump) await bumpRevision(tx, orderId);
        const orderStatus = await recomputeDeliveredStatus(tx, orderId);
        return { ok: true, row: updated!, previous: found.row, orderStatus };
      });
    },

    async deleteRow(orderId: string, rowId: string, bump = true): Promise<SalesRowMutationResult> {
      return db.transaction((tx) => deleteRowInTx(tx, orderId, rowId, bump));
    },

    // Kundorderns ändringar följer med (KO → TO → inköp etapp 5): the same
    // removal inside the planning transaction, after the linked TOs were
    // cancelled or unlinked under the same lock.
    deleteRowInTx: (tx: Tx, orderId: string, rowId: string, bump = true) => deleteRowInTx(tx, orderId, rowId, bump),

    // Frakt etapp 2: the shipment (if any) that already bills this order's
    // freight through an invoice row — reached over a LIVE följesedel link
    // (shipment_deliveries.active; an avbokad shipment's link is inactive and
    // does not count). Cancelled drafts release their shipment link, so a hit
    // is always a draft/issued/paid invoice. Cross-module read of the shipping
    // and invoice tables, like invoice.repository's shipment reads.
    async invoicedShipmentForOrder(salesOrderId: string) {
      const [row] = await db
        .select({ shipmentId: shipments.id, shipmentNumber: shipments.shipmentNumber })
        .from(invoiceRows)
        .innerJoin(shipments, eq(shipments.id, invoiceRows.shipmentId))
        .innerJoin(
          shipmentDeliveries,
          and(eq(shipmentDeliveries.shipmentId, shipments.id), eq(shipmentDeliveries.active, true))
        )
        .innerJoin(deliveries, eq(deliveries.id, shipmentDeliveries.deliveryId))
        .where(eq(deliveries.salesOrderId, salesOrderId))
        .orderBy(asc(shipments.shipmentNumber))
        .limit(1);
      return row ?? null;
    },

    async listRowsByOrder(salesOrderId: string) {
      const rowUnits = alias(units, "row_units");
      return db
        .select({
          ...getTableColumns(salesOrderRows),
          articleNumber: articles.articleNumber,
          articleName: articles.name,
          // E3: the row's "Skapa tillverkningsorder" action is only offered
          // for manufactured articles — the web card needs the type to
          // decide that without a second round-trip.
          articleType: articles.type,
          // Batch (#8): Utleverans offers a batch choice for a batchstyrd article.
          articleBatchTracked: batchTrackedSql(),
          // Spårning (etapp 2): the sort; batchTracked above is its alias.
          articleTracking: articles.tracking,
          // Lagerspårad: the pick list prints the article's cells.
          articleStockTracked: trackedSql(),
          // Printed as the articleInfo line on the quote/confirmation PDF
          // (renderSalesOrderPdf) via formatArticleAttributes — NOT on the
          // invoice PDF, which shares this same row query.
          articleSurfaceTreatment: articles.surfaceTreatment,
          articleColour: articles.colour,
          // Extra benämning — printed on the documents the setting lists.
          articleExtraDescription: articles.extraDescription,
          // Dokument på engelska (#7): the English texts for English documents.
          articleNameEn: articles.nameEn,
          articleExtraDescriptionEn: articles.extraDescriptionEn,
          // Privatperson documents gross the printed prices up by this rate.
          articleVatRate: articleVatRateSql,
          // The unit the row displays in: the entered unit, falling back to
          // the article's base unit.
          unitCode: sql<string>`coalesce(${rowUnits.code}, ${units.code})`,
          // Dokument på engelska (#7): the display unit's English code — the
          // row's own unit when it has one (NOT a coalesce across the two
          // units: a row unit without code_en must not borrow the base unit's).
          unitCodeEn: sql<string | null>`case when ${rowUnits.id} is null then ${units.codeEn} else ${rowUnits.codeEn} end`,

          // Konfigurator 4b (Avvikelse 7): the row's article is a stocked
          // variant of this template — the card offers Ändra konfiguration
          // on it without a second call. null = plain article (or a
          // beställningsvara row, whose template is in `configuration`).
          variantTemplateArticleId: configuratorVariants.templateArticleId,
        })
        .from(salesOrderRows)
        .innerJoin(articles, eq(articles.id, salesOrderRows.articleId))
        .innerJoin(units, eq(units.id, articles.unitId))
        .leftJoin(rowUnits, eq(rowUnits.id, salesOrderRows.unitId))
        .leftJoin(configuratorVariants, eq(configuratorVariants.articleId, salesOrderRows.articleId))
        .where(eq(salesOrderRows.salesOrderId, salesOrderId))
        // id as tiebreaker: rows written before the per-row createdAt stamp
        // in createQuote share a timestamp, and the card/PDF order must still
        // be stable between two reads.
        .orderBy(asc(salesOrderRows.createdAt), asc(salesOrderRows.id));
    },

    // Atomic across the whole batch: validates order status once, then runs
    // each row through the same lock/guard/booking sequence the old
    // single-row deliverGoods used (see the DeliverBatchResult comment
    // above), allocates ONE delivery number (document series — inside this
    // tx, like createQuote's order number: a failed insert must not burn a
    // number) and writes ONE deliveries row + one delivery_rows row per
    // delivered row, then recomputes the order status once at the end. Any
    // row failing aborts the whole transaction — no delivery, no
    // delivery_rows, no stock_transactions, no quantity_delivered changes.
    //
    // overDeliveryPercent: Tillåten överleverans for the order's customer
    // (effectiveOverDeliveryPercent, read by the service before the
    // transaction — a settings change racing a delivery may go either way,
    // as for purchase receipts). null = no limit; omitted = 0, never more
    // than ordered.
    //
    // Location: the row's own locationId wins over the batch's; neither =
    // Automatiskt — the goods are taken where the article's stock is
    // (allocateOutflowLocations), possibly from several locations, one
    // stock_transactions row and one delivery_row_locations part each.
    async deliverBatch(
      orderId: string,
      input: {
        locationId?: string;
        rows: {
          rowId: string;
          quantity: number;
          locationId?: string;
          batchId?: string | null;
          serialIds?: string[];
          serialNumbers?: string[];
        }[];
        createdBy: string | null;
        overDeliveryPercent?: number | null;
      }
    ): Promise<DeliverBatchResult> {
      const overDeliveryPercent = input.overDeliveryPercent === undefined ? 0 : input.overDeliveryPercent;
      try {
        return await db.transaction(async (tx) => {
          const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, orderId));
          if (!order) throw new BatchOrderNotFoundError();
          // Bekräftad or Under tillverkning (2026-11-29): a partial delivery
          // keeps the status, the last one makes the order Levererad.
          if (!isSalesOrderDeliverableStatus(order.status)) {
            throw new BatchInvalidStatusError();
          }

          // The automatic allocation locks each article before it reads the
          // balances; all of them sorted up front so two batches never wait
          // on each other crosswise.
          const rowIds = input.rows.map((r) => r.rowId);
          const articleIds = (
            await tx
              .select({ articleId: salesOrderRows.articleId })
              .from(salesOrderRows)
              .where(and(inArray(salesOrderRows.id, rowIds), eq(salesOrderRows.salesOrderId, orderId)))
          ).map((r) => r.articleId);
          // Serienummer skapas vid utleverans (beslut 16–18): the rows of such
          // articles give their styck a number each. The series rows are
          // locked FIRST — series → articles → rows → places, the series'
          // position relative to the articles in every writer (serial-
          // numbers.ts) — sorted on the key.
          const atDelivery = await deliverySerialArticles(tx, articleIds);
          await lockSerialSeries(tx, [...atDelivery.values()].map((article) => article.seriesKey));
          await lockArticlesForOutflow(tx, articleIds);
          // A service row (tjänst) is delivered without a stock movement and
          // without parts (stocked-article.ts).
          const stocked = await stockedArticleIds(tx, articleIds);
          // The order's rows in id order before the loop takes them one by
          // one in the request's order — the header PATCH that reprices
          // rows (#16 etapp 3) and the invoice's commit lock several rows
          // of an order in id order too, so two of them never wait on each
          // other crosswise.
          if (rowIds.length > 0) {
            await tx
              .select({ id: salesOrderRows.id })
              .from(salesOrderRows)
              .where(and(inArray(salesOrderRows.id, rowIds), eq(salesOrderRows.salesOrderId, orderId)))
              .orderBy(asc(salesOrderRows.id))
              .for("update");
          }
          // The header after the rows (rows → header, as the header PATCH and
          // Ångra utleverans take them): two batches delivering different rows
          // of one order queue here, so the status derived below reads every
          // row's final quantity — without it each saw the other's row still
          // undelivered and a fully delivered order stayed Under tillverkning.
          const [lockedOrder] = await tx
            .select({ status: salesOrders.status })
            .from(salesOrders)
            .where(eq(salesOrders.id, orderId))
            .for("update");
          // Read again under the lock: a Makulera or a manual status that
          // committed after the unlocked read above.
          if (!lockedOrder || !isSalesOrderDeliverableStatus(lockedOrder.status)) throw new BatchInvalidStatusError();

          const updatedRows: (typeof salesOrderRows.$inferSelect)[] = [];
          // Ångra utleverans: where each row's goods were taken from and the
          // movements that took them — one part per location, written to
          // delivery_row_locations below.
          const links: { locationId: string; quantity: number; stockTransactionId: string }[][] = [];
          // The serial numbers each row GAVE (created vid utleverans), linked
          // to its delivery row below.
          const assigned: { id: string; batchNumber: string }[][] = [];
          for (const r of input.rows) {
            const [row] = await tx
              .select()
              .from(salesOrderRows)
              .where(and(eq(salesOrderRows.id, r.rowId), eq(salesOrderRows.salesOrderId, orderId)))
              .for("update");
            if (!row) throw new BatchRowNotFoundError(r.rowId);

            const newDelivered = Number(row.quantityDelivered) + r.quantity;
            if (overDeliveryPercent !== null) {
              const maxQuantity = round4(Number(row.quantityOrdered) * (1 + overDeliveryPercent / 100));
              if (newDelivered > maxQuantity + 0.00005) throw new BatchOverDeliveryError(r.rowId, maxQuantity);
            }

            const [updatedRow] = await tx
              .update(salesOrderRows)
              .set({ quantityDelivered: String(newDelivered) })
              .where(eq(salesOrderRows.id, r.rowId))
              .returning();

            const parts = stocked.has(row.articleId)
              ? // Batch (#8): a batchstyrd article is split per (place, batch) —
                // one movement and one delivery_row_locations part each; the
                // part's batch is read through its stock row, never copied.
                // Serienummer in stock (created vid inleverans): the chosen
                // numbers or the oldest, one part per number.
                await allocateOutflowLocations(tx, row.articleId, r.quantity, r.locationId ?? input.locationId, {
                  batchId: r.batchId,
                  serialIds: r.serialIds,
                })
              : [];
            // Created vid utleverans: the sent numbers win, else the next of
            // the article's series — drawn HERE, in the delivery's
            // transaction (a failed delivery burns none). Any other article
            // takes no numbers this way.
            const numbered = atDelivery.get(row.articleId);
            if (r.serialNumbers !== undefined && !numbered) {
              const [article] = await tx.select({ articleNumber: articles.articleNumber }).from(articles).where(eq(articles.id, row.articleId));
              throw new ArticleNotSerialTrackedError(article?.articleNumber ?? row.articleId);
            }
            assigned.push(
              numbered
                ? await assignDeliverySerials(tx, {
                    articleId: row.articleId,
                    articleNumber: numbered.articleNumber,
                    count: r.quantity,
                    serialNumbers: r.serialNumbers,
                    createdBy: input.createdBy,
                  })
                : []
            );
            // Per PLACE, not per part (a serial number is a part each), and
            // the stock rows in one INSERT — matched back on (place, batch).
            const places = [...new Set(parts.map((part) => part.locationId))];
            for (const place of places) await assertLocationNotUnderCount(tx, place);
            const movements =
              parts.length === 0
                ? []
                : await tx
                    .insert(stockTransactions)
                    .values(
                      parts.map((part) => ({
                        articleId: row.articleId,
                        locationId: part.locationId,
                        quantityDelta: String(-part.quantity),
                        transactionType: "sales_delivery" as const,
                        referenceId: orderId,
                        createdBy: input.createdBy,
                        batchId: part.batchId ?? null,
                      }))
                    )
                    .returning({ id: stockTransactions.id, locationId: stockTransactions.locationId, batchId: stockTransactions.batchId });
            const movementOf = new Map(movements.map((m) => [`${m.locationId}|${m.batchId ?? ""}`, m.id]));
            const rowLinks = parts.map((part) => ({
              locationId: part.locationId,
              quantity: part.quantity,
              stockTransactionId: movementOf.get(`${part.locationId}|${part.batchId ?? ""}`)!,
            }));
            // The delivery may have emptied a temporary location.
            for (const place of places) await deactivateEmptyLocation(tx, place);
            links.push(rowLinks);

            updatedRows.push(updatedRow!);
          }

          // Document series — allocated inside the tx so a rollback (e.g. a
          // later row's over-delivery) also rolls back the number, same
          // convention as createQuote's order number.
          const deliveryNumber = await getNextOrderNumber(tx, "delivery");
          const [delivery] = await tx
            .insert(deliveries)
            .values({ salesOrderId: orderId, deliveryNumber, createdBy: input.createdBy })
            .returning();
          const insertedRows = await tx
            .insert(deliveryRows)
            .values(
              input.rows.map((r) => ({
                deliveryId: delivery!.id,
                salesOrderRowId: r.rowId,
                quantity: String(r.quantity),
              }))
            )
            .returning({ id: deliveryRows.id });
          const partRows = insertedRows.flatMap((inserted, i) =>
            links[i]!.map((part) => ({
              deliveryRowId: inserted.id,
              locationId: part.locationId,
              quantity: String(part.quantity),
              stockTransactionId: part.stockTransactionId,
            }))
          );
          // Only service rows ⇒ no parts at all.
          if (partRows.length > 0) await tx.insert(deliveryRowLocations).values(partRows);
          const serialLinks = insertedRows.flatMap((inserted, i) => assigned[i]!.map((serial) => ({ deliveryRowId: inserted.id, batchId: serial.id })));
          for (let i = 0; i < serialLinks.length; i += 1000) await tx.insert(deliveryRowSerials).values(serialLinks.slice(i, i + 1000));

          const allRows = await tx.select().from(salesOrderRows).where(eq(salesOrderRows.salesOrderId, orderId));
          const allDelivered = allRows.every((r) => Number(r.quantityDelivered) >= Number(r.quantityOrdered));
          const orderStatus: SalesOrderStatus = allDelivered ? "delivered" : order.status;

          if (allDelivered) {
            await tx
              .update(salesOrders)
              .set({ status: orderStatus, updatedAt: new Date() })
              .where(eq(salesOrders.id, orderId));
          }

          // Tillägg: one event per följesedel, on the order.
          await pluginEvents.emit(tx, {
            type: "sales_order.delivered",
            entityId: orderId,
            entityNumber: order.orderNumber,
            data: { deliveryId: delivery!.id, deliveryNumber },
          });

          return {
            ok: true,
            deliveryId: delivery!.id,
            deliveryNumber,
            orderStatus,
            rows: updatedRows,
            assignedSerials: input.rows.flatMap((r, i) => (assigned[i]!.length > 0 ? [{ rowId: r.rowId, serialNumbers: assigned[i]!.map((serial) => serial.batchNumber) }] : [])),
          };
        });
      } catch (err) {
        if (err instanceof BatchOrderNotFoundError) return { ok: false, reason: "order_not_found" };
        if (err instanceof BatchInvalidStatusError) return { ok: false, reason: "invalid_status" };
        if (err instanceof BatchRowNotFoundError) return { ok: false, reason: "row_not_found", rowId: err.rowId };
        if (err instanceof BatchOverDeliveryError) {
          return { ok: false, reason: "over_delivery", rowId: err.rowId, maxQuantity: err.maxQuantity };
        }
        throw err;
      }
    },

    // Ångra utleverans: reverses ONE delivery row in one transaction — the
    // goods back to the location they were taken from (a positive
    // sales_delivery movement without unit_cost, so the moving average only
    // sees the quantity), the order row's delivered quantity down, the order
    // status re-derived (Levererad → Under tillverkning) and the row stamped
    // undone. Refused while the följesedel is on a live shipment and when
    // the order row would end up delivered below what is invoiced — drafts
    // included (the user's decision: a draft must stay issuable). Lock order
    // följesedel → delivery row → order row → order: row → order is the
    // order deliverBatch, updateRow and invoice issue take; the följesedel
    // lock first serialises against a shipment being created for it (its
    // link insert takes FOR KEY SHARE, and insertShipment/addDeliveryLink
    // lock it FOR SHARE).
    async undoDeliveryRow(
      orderId: string,
      deliveryId: string,
      deliveryRowId: string,
      input: { undoneBy: string }
    ): Promise<UndoDeliveryRowResult> {
      return db.transaction(async (tx) => {
        const [delivery] = await tx
          .select()
          .from(deliveries)
          .where(and(eq(deliveries.id, deliveryId), eq(deliveries.salesOrderId, orderId)))
          .for("update");
        if (!delivery) return { ok: false, reason: "delivery_not_found" };

        const [deliveryRow] = await tx
          .select()
          .from(deliveryRows)
          .where(and(eq(deliveryRows.id, deliveryRowId), eq(deliveryRows.deliveryId, deliveryId)))
          .for("update");
        if (!deliveryRow) return { ok: false, reason: "row_not_found" };
        if (deliveryRow.undoneAt) return { ok: false, reason: "already_undone" };
        // The parts the delivery drew — none on a row the 0132 backfill
        // could not pair.
        // Batch (#8): each part's batch is its own stock row's — the goods go
        // back into the SAME batch, whatever the article's flag says now.
        const parts = await tx
          .select({
            locationId: deliveryRowLocations.locationId,
            quantity: deliveryRowLocations.quantity,
            batchId: stockTransactions.batchId,
            batchNumber: stockBatches.batchNumber,
            batchKind: stockBatches.kind,
          })
          .from(deliveryRowLocations)
          .innerJoin(stockTransactions, eq(stockTransactions.id, deliveryRowLocations.stockTransactionId))
          .leftJoin(stockBatches, eq(stockBatches.id, stockTransactions.batchId))
          .innerJoin(stockLocations, eq(stockLocations.id, deliveryRowLocations.locationId))
          .innerJoin(warehouses, eq(warehouses.id, stockLocations.warehouseId))
          .where(eq(deliveryRowLocations.deliveryRowId, deliveryRow.id))
          // Per place in the batches' own order (Okänd first, then the oldest).
          .orderBy(
            asc(warehouses.name),
            asc(stockLocations.name),
            sql`${stockBatches.createdAt} asc nulls first`,
            asc(stockBatches.batchNumber),
            asc(deliveryRowLocations.id)
          );
        // No parts: a service row (never stocked — undone without a stock
        // movement) or a row the 0132 backfill could not pair (not undoable).
        if (parts.length === 0) {
          const [line] = await tx
            .select({ articleId: salesOrderRows.articleId })
            .from(salesOrderRows)
            .where(eq(salesOrderRows.id, deliveryRow.salesOrderRowId));
          if (!line || (await isStockedArticle(tx, line.articleId))) return { ok: false, reason: "not_undoable" };
        }

        const [orderRow] = await tx
          .select()
          .from(salesOrderRows)
          .where(eq(salesOrderRows.id, deliveryRow.salesOrderRowId))
          .for("update");
        const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, orderId)).for("update");
        if (!orderRow || !order) return { ok: false, reason: "row_not_found" };
        if (!isSalesOrderDeliverableStatus(order.status) && order.status !== "delivered") {
          return { ok: false, reason: "invalid_status", status: order.status };
        }

        const [shipment] = await tx
          .select({ shipmentNumber: shipments.shipmentNumber })
          .from(shipmentDeliveries)
          .innerJoin(shipments, eq(shipments.id, shipmentDeliveries.shipmentId))
          .where(and(eq(shipmentDeliveries.deliveryId, deliveryId), eq(shipmentDeliveries.active, true)));
        if (shipment) return { ok: false, reason: "on_shipment", shipmentNumber: shipment.shipmentNumber };

        const quantity = Number(deliveryRow.quantity);
        const deliveredAfter = Math.max(round4(Number(orderRow.quantityDelivered) - quantity), 0);
        const invoiced = (await getInvoicedQuantitiesWith(tx, [orderRow.id], { includeDrafts: true })).get(orderRow.id) ?? 0;
        if (round4(invoiced) > deliveredAfter) return { ok: false, reason: "invoiced", invoiced, deliveredAfter };

        // Every part back where it was taken from; a temporary location the
        // delivery emptied is reactivated by the explicit resolve.
        //
        // Serienummer (steg 4): an Ångra is an INFLOW of the delivered
        // numbers — the first undo that has to prove something. A number
        // that has come back into stock some other way (received again,
        // counted in) cannot come back twice: 409 serial-already-in-stock,
        // naming it and where it stands. The places first (one check per
        // place), then the numbers' rows locked sorted — last in the lock
        // order. The numbers a delivery GAVE (created vid utleverans) need
        // nothing here: their link stays on the undone row and they are
        // burnt (beslut 18).
        const locations: { locationId: string; quantity: number; batchNumber: string | null }[] = [];
        const resolved: string[] = [];
        const checked = new Set<string>();
        for (const part of parts) {
          const locationId = await resolveStockLocation(tx, orderRow.articleId, part.locationId);
          if (!checked.has(locationId)) await assertLocationNotUnderCount(tx, locationId);
          checked.add(locationId);
          resolved.push(locationId);
        }
        const serialIds = parts.flatMap((part) => (part.batchKind === "serial" && part.batchId ? [part.batchId] : []));
        await lockSerials(tx, serialIds);
        await assertSerialsOutOfStock(tx, serialIds);
        for (const [index, part] of parts.entries()) {
          const locationId = resolved[index]!;
          await tx.insert(stockTransactions).values({
            articleId: orderRow.articleId,
            locationId,
            quantityDelta: part.quantity,
            transactionType: "sales_delivery",
            referenceId: orderId,
            createdBy: input.undoneBy,
            batchId: part.batchId,
          });
          locations.push({ locationId, quantity: Number(part.quantity), batchNumber: part.batchNumber });
        }

        await tx
          .update(salesOrderRows)
          .set({ quantityDelivered: String(deliveredAfter) })
          .where(eq(salesOrderRows.id, orderRow.id));
        const [undone] = await tx
          .update(deliveryRows)
          .set({ undoneAt: new Date(), undoneBy: input.undoneBy })
          .where(eq(deliveryRows.id, deliveryRow.id))
          .returning();

        let orderStatus: SalesOrderStatus = order.status;
        if (order.status === "delivered") {
          const allRows = await tx.select().from(salesOrderRows).where(eq(salesOrderRows.salesOrderId, orderId));
          if (!allRows.every((r) => Number(r.quantityDelivered) >= Number(r.quantityOrdered))) {
            // Back to Under tillverkning when the order has something to
            // manufacture, otherwise to Bekräftad — an order of purchased
            // articles never becomes Under tillverkning (2026-11-29).
            orderStatus = (await orderHasProduction(tx, orderId)) ? "in_production" : "confirmed";
            await tx.update(salesOrders).set({ status: orderStatus, updatedAt: new Date() }).where(eq(salesOrders.id, orderId));
          }
        }

        return {
          ok: true,
          deliveryRow: undone!,
          deliveryNumber: delivery.deliveryNumber,
          orderNumber: order.orderNumber,
          articleId: orderRow.articleId,
          locations,
          statusBefore: order.status,
          orderStatus,
        };
      });
    },

    // Newest first — the delivery history on the order card. rowCount comes
    // from a left join + count so a delivery is never silently dropped by an
    // inner join if a row is ever missing (defensive; delivery_rows are
    // always written together with their delivery).
    async listDeliveries(orderId: string) {
      return db
        .select({
          id: deliveries.id,
          deliveryNumber: deliveries.deliveryNumber,
          deliveredAt: deliveries.deliveredAt,
          rowCount: count(deliveryRows.id),
          // Ångra utleverans: count() skips nulls — the undone rows. All of
          // them undone = the följesedel is undone.
          undoneRowCount: count(deliveryRows.undoneAt),
        })
        .from(deliveries)
        .leftJoin(deliveryRows, eq(deliveryRows.deliveryId, deliveries.id))
        .where(eq(deliveries.salesOrderId, orderId))
        .groupBy(deliveries.id)
        .orderBy(desc(deliveries.deliveredAt));
    },

    // Följesedel (delivery note) PDF data — the delivery, its order/customer/
    // delivery-address blocks (same shape findSalesOrderById joins for the
    // other sales documents) and its rows joined to sales_order_rows/
    // articles/units (same join shape as listRowsByOrder). "Tidigare
    // levererat" per row is derived by SUBTRACTION rather than summed from
    // earlier delivery_rows, so it also covers delivery history predating
    // this table (C2): current salesOrderRows.quantityDelivered minus the
    // sum of THIS and every LATER occasion's delivery_rows quantity for that
    // row is exactly what was delivered before this occasion, regardless of
    // whether those earlier deliveries ever got a delivery_rows entry of
    // their own. Clamped at 0 — belt and braces against float drift.
    async getDeliveryForPdf(deliveryId: string) {
      const [delivery] = await db
        .select({
          id: deliveries.id,
          deliveryNumber: deliveries.deliveryNumber,
          deliveredAt: deliveries.deliveredAt,
          salesOrderId: deliveries.salesOrderId,
          orderNumber: salesOrders.orderNumber,
          customerId: salesOrders.customerId,
          customerName: customers.name,
          // Dokument på engelska (#7): the delivery note and the pallet card
          // follow the customer's language, live.
          customerLanguage: customers.language,
          customerOrderNumber: salesOrders.customerOrderNumber,
          customerReference: salesOrders.customerReference,
          // Pallkort: the customer's Kod på pallkort.
          customerPalletCardCode: customers.palletCardCode,
          deliveryAddressLabel: customerDeliveryAddresses.label,
          deliveryAddress: customerDeliveryAddresses.address,
          deliveryPostalCode: customerDeliveryAddresses.postalCode,
          deliveryCity: customerDeliveryAddresses.city,
          deliveryCountry: customerDeliveryAddresses.country,
        })
        .from(deliveries)
        .innerJoin(salesOrders, eq(salesOrders.id, deliveries.salesOrderId))
        .innerJoin(customers, eq(customers.id, salesOrders.customerId))
        .leftJoin(customerDeliveryAddresses, eq(customerDeliveryAddresses.id, salesOrders.deliveryAddressId))
        .where(eq(deliveries.id, deliveryId));
      if (!delivery) return null;

      const rowUnits = alias(units, "row_units");
      const undoneByUser = alias(users, "undone_by_user");
      const [rows, occasions] = await Promise.all([
        db
          .select({
            deliveryRowId: deliveryRows.id,
            salesOrderRowId: deliveryRows.salesOrderRowId,
            quantity: deliveryRows.quantity,
            // Ångra utleverans: the row's undo stamp (whether it can be
            // undone at all comes from its parts below — a row the 0132
            // backfill could not pair has none).
            undoneAt: deliveryRows.undoneAt,
            undoneByName: undoneByUser.name,
            articleNumber: articles.articleNumber,
            articleId: salesOrderRows.articleId,
            articleName: articles.name,
            articleExtraDescription: articles.extraDescription,
            articleNameEn: articles.nameEn,
            articleExtraDescriptionEn: articles.extraDescriptionEn,
            unitCode: sql<string>`coalesce(${rowUnits.code}, ${units.code})`,
            unitCodeEn: sql<string | null>`case when ${rowUnits.id} is null then ${units.codeEn} else ${rowUnits.codeEn} end`,
            unitFactor: salesOrderRows.unitFactor,
            // The parts below are in the article's base unit.
            baseUnitCode: units.code,
            // Batch (#8): the documents print the parts' batches only while
            // the article is batchstyrd (decision 10).
            batchTracked: trackedSql(),
            quantityDelivered: salesOrderRows.quantityDelivered,
            // Konfigurator 4b: the configured row's choices print on the note.
            configuration: salesOrderRows.configuration,
          })
          .from(deliveryRows)
          .innerJoin(salesOrderRows, eq(salesOrderRows.id, deliveryRows.salesOrderRowId))
          .innerJoin(articles, eq(articles.id, salesOrderRows.articleId))
          .innerJoin(units, eq(units.id, articles.unitId))
          .leftJoin(rowUnits, eq(rowUnits.id, salesOrderRows.unitId))
          .leftJoin(undoneByUser, eq(undoneByUser.id, deliveryRows.undoneBy))
          .where(eq(deliveryRows.deliveryId, deliveryId))
          .orderBy(asc(salesOrderRows.createdAt), asc(salesOrderRows.id)),
        // Every occasion on the order, oldest first — pins down "this and
        // every later occasion" for the subtraction below without relying on
        // a timestamp tie-break (two batches booked in the same millisecond
        // would make a pure deliveredAt sort ambiguous).
        db
          .select({ id: deliveries.id })
          .from(deliveries)
          .where(eq(deliveries.salesOrderId, delivery.salesOrderId))
          .orderBy(asc(deliveries.deliveredAt), asc(deliveries.id)),
      ]);

      // Where each row's goods were taken from — what Ångra puts back, and
      // what its dialog says. Base unit, like every balance.
      const partRows = await db
        .select({
          deliveryRowId: deliveryRowLocations.deliveryRowId,
          locationId: deliveryRowLocations.locationId,
          quantity: deliveryRowLocations.quantity,
          locationName: stockLocations.name,
          warehouseName: warehouses.name,
          // Batch (#8): read through the part's own stock row (null = Okänd).
          batchId: stockTransactions.batchId,
          batchNumber: stockBatches.batchNumber,
          batchCreatedAt: stockBatches.createdAt,
          // batch | serial (0215), null for Okänd.
          batchKind: stockBatches.kind,
          // Etapp 2: the batch's utgångsdatum (printed on the följesedel
          // and the pallet card) and its age day (the FEFO order).
          expiresOn: stockBatches.expiresOn,
          batchAgeDate: batchAgeDateSql,
        })
        .from(deliveryRowLocations)
        .innerJoin(stockTransactions, eq(stockTransactions.id, deliveryRowLocations.stockTransactionId))
        .leftJoin(stockBatches, eq(stockBatches.id, stockTransactions.batchId))
        .innerJoin(deliveryRows, eq(deliveryRows.id, deliveryRowLocations.deliveryRowId))
        .innerJoin(stockLocations, eq(stockLocations.id, deliveryRowLocations.locationId))
        .innerJoin(warehouses, eq(warehouses.id, stockLocations.warehouseId))
        .where(eq(deliveryRows.deliveryId, deliveryId))
        // Ids are random uuids, so the parts come in location order — and
        // within a place in the batches' own order (Okänd first, then oldest).
        .orderBy(asc(warehouses.name), asc(stockLocations.name));
      const partsByRow = new Map<
        string,
        {
          locationId: string;
          warehouseName: string;
          locationName: string;
          quantity: number;
          batchId: string | null;
          batchNumber: string | null;
          batchKind: "batch" | "serial" | null;
          expiresOn: string | null;
        }[]
      >();
      const placeOrder = new Map<string, number>();
      partRows.forEach((part, index) => {
        if (!placeOrder.has(part.locationId)) placeOrder.set(part.locationId, index);
      });
      const ordered = [...partRows].sort(
        (a, b) => placeOrder.get(a.locationId)! - placeOrder.get(b.locationId)! || compareBatches(a, b)
      );
      for (const p of ordered) {
        const list = partsByRow.get(p.deliveryRowId) ?? [];
        list.push({
          locationId: p.locationId,
          warehouseName: p.warehouseName,
          locationName: p.locationName,
          quantity: Number(p.quantity),
          batchId: p.batchId,
          batchNumber: p.batchNumber,
          batchKind: p.batchKind,
          expiresOn: p.expiresOn,
        });
        partsByRow.set(p.deliveryRowId, list);
      }
      // Serienummer per delivery row — ONE list whatever way the numbers
      // came: the row's parts that are serial numbers (created vid
      // inleverans, drawn from stock) and the numbers the row GAVE (created
      // vid utleverans, delivery_row_serials). For the följesedel, the
      // pallet card and the dialogs; the numbers of an undone row are burnt
      // (the row's undoneAt says so).
      const givenByRow = await deliveryRowSerialNumbers(db, { deliveryId });
      const serialsOf = (deliveryRowId: string) =>
        [
          ...(partsByRow.get(deliveryRowId) ?? []).flatMap((part) => (part.batchKind === "serial" && part.batchNumber ? [part.batchNumber] : [])),
          ...(givenByRow.get(deliveryRowId) ?? []),
        ].sort((a, b) => a.localeCompare(b, "sv", { numeric: true }));

      const currentIndex = occasions.findIndex((o) => o.id === deliveryId);
      const laterDeliveryIds = occasions.slice(currentIndex).map((o) => o.id);
      const laterSums = await db
        .select({ salesOrderRowId: deliveryRows.salesOrderRowId, total: sql<string>`sum(${deliveryRows.quantity})` })
        .from(deliveryRows)
        // Undone rows are already out of quantity_delivered — subtracting
        // them again would understate what went before.
        .where(and(inArray(deliveryRows.deliveryId, laterDeliveryIds), isNull(deliveryRows.undoneAt)))
        .groupBy(deliveryRows.salesOrderRowId);
      const laterMap = new Map(laterSums.map((s) => [s.salesOrderRowId, Number(s.total)]));

      // The följesedel counts as undone once every row is — stamped with the
      // last undo.
      const undoneStamps = rows.map((r) => r.undoneAt);
      const undoneAt =
        rows.length > 0 && undoneStamps.every((d) => d !== null)
          ? new Date(Math.max(...undoneStamps.map((d) => d!.getTime())))
          : null;

      return {
        ...delivery,
        undoneAt,
        rows: rows.map((r) => ({
          deliveryRowId: r.deliveryRowId,
          articleNumber: r.articleNumber,
          articleId: r.articleId,
          articleName: r.articleName,
          articleExtraDescription: r.articleExtraDescription,
          articleNameEn: r.articleNameEn,
          articleExtraDescriptionEn: r.articleExtraDescriptionEn,
          quantity: r.quantity,
          unitCode: r.unitCode,
          unitCodeEn: r.unitCodeEn,
          unitFactor: r.unitFactor,
          baseUnitCode: r.baseUnitCode,
          batchTracked: r.batchTracked,
          priorDelivered: Math.max(0, Number(r.quantityDelivered) - (laterMap.get(r.salesOrderRowId) ?? 0)),
          configuration: r.configuration,
          undoneAt: r.undoneAt,
          undoneByName: r.undoneByName,
          locations: partsByRow.get(r.deliveryRowId) ?? [],
          serialNumbers: serialsOf(r.deliveryRowId),
          undoable: r.undoneAt === null && partsByRow.has(r.deliveryRowId),
        })),
      };
    },

    // Serienummer skapas vid utleverans: a preview of the series (nothing drawn).
    async previewSerialNumbers(articleId: string, count: number) {
      return previewSerialNumbers(db, articleId, count);
    },

    // --- C3 Kundpriser: prislistor ---

    async createPriceList(input: CreatePriceListInput) {
      const [row] = await db
        .insert(priceLists)
        .values({ code: input.code, name: input.name, description: input.description ?? null, currency: input.currency ?? "SEK" })
        .returning();
      return row!;
    },

    // Valuta: requireNoRows makes the UPDATE conditional on a list without
    // rows (a currency change) — "has_rows" when a row is there.
    async updatePriceList(id: string, input: UpdatePriceListInput, opts: { requireNoRows?: boolean } = {}) {
      const where = opts.requireNoRows
        ? and(eq(priceLists.id, id), sql`not exists (select 1 from ${priceListRows} r where r.price_list_id = ${id})`)
        : eq(priceLists.id, id);
      const [row] = await db.update(priceLists).set(input).where(where).returning();
      if (!row && opts.requireNoRows) {
        const [exists] = await db.select({ id: priceLists.id }).from(priceLists).where(eq(priceLists.id, id));
        if (exists) return "has_rows" as const;
      }
      return row ?? null;
    },

    // Pre-checks customers.price_list_id for a friendly 409 in the common
    // case, but the pre-check alone is TOCTOU-racy — a customer can get
    // assigned to this list between the SELECT and the DELETE. The FK
    // (onDelete: "restrict") is the actual race-proof guarantee, so the
    // DELETE is also wrapped to catch its 23503 and map it to the same
    // friendly error (same pattern as deleteRow's RowHasManufacturingOrdersError).
    async deletePriceList(id: string) {
      const [list] = await db.select().from(priceLists).where(eq(priceLists.id, id));
      if (!list) return false;
      const [inUse] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.priceListId, id))
        .limit(1);
      if (inUse) throw new PriceListInUseError(list.code);
      try {
        await db.delete(priceLists).where(eq(priceLists.id, id));
      } catch (err) {
        if (isForeignKeyViolation(err, "customers_price_list_id_price_lists_id_fk")) {
          throw new PriceListInUseError(list.code);
        }
        throw err;
      }
      return true;
    },

    async listPriceLists(query: ListPriceListsQuery) {
      const rowCountSql = sql<number>`(select count(*)::int from ${priceListRows} r where r.price_list_id = ${priceLists}.id)`;
      const conditions = [];
      if (query.search) {
        const pattern = ilikePattern(query.search);
        conditions.push(or(ilike(priceLists.code, pattern), ilike(priceLists.name, pattern)));
      }
      const where = conditions.length > 0 ? and(...conditions) : undefined;

      const [rows, totalRows] = await Promise.all([
        db
          .select({
            ...getTableColumns(priceLists),
            // Same correlated-subquery shape as listProductionGroups'
            // workCenterCount — the table-qualified `.id` matters, an
            // unqualified one would resolve against the subquery's own table.
            rowCount: rowCountSql,
          })
          .from(priceLists)
          .where(where)
          .orderBy(
            ...listSortOrder(
              query.sort,
              {
                code: priceLists.code,
                name: priceLists.name,
                description: priceLists.description,
                currency: priceLists.currency,
                rowCount: rowCountSql,
              },
              [asc(priceLists.code)],
              priceLists.id
            )
          )
          .limit(query.limit)
          .offset(query.offset),
        db.select({ total: count() }).from(priceLists).where(where),
      ]);
      return { rows, total: totalRows[0]!.total };
    },

    async findPriceListById(id: string) {
      const [list] = await db.select().from(priceLists).where(eq(priceLists.id, id));
      if (!list) return null;
      const rows = await db
        .select({
          id: priceListRows.id,
          articleId: priceListRows.articleId,
          articleNumber: articles.articleNumber,
          articleName: articles.name,
          fromQuantity: priceListRows.fromQuantity,
          unitPrice: priceListRows.unitPrice,
        })
        .from(priceListRows)
        .innerJoin(articles, eq(articles.id, priceListRows.articleId))
        .where(eq(priceListRows.priceListId, id))
        .orderBy(asc(articles.articleNumber), asc(priceListRows.fromQuantity));
      return { ...list, rows };
    },

    async addPriceListRow(listId: string, input: PriceListRowInput) {
      const [row] = await db
        .insert(priceListRows)
        .values({
          priceListId: listId,
          articleId: input.articleId,
          fromQuantity: String(input.fromQuantity),
          unitPrice: String(input.unitPrice),
        })
        .returning();
      return row!;
    },

    async updatePriceListRow(listId: string, rowId: string, input: UpdatePriceListRowInput) {
      const values: { fromQuantity?: string; unitPrice?: string } = {};
      if (input.fromQuantity !== undefined) values.fromQuantity = String(input.fromQuantity);
      if (input.unitPrice !== undefined) values.unitPrice = String(input.unitPrice);
      const [row] = await db
        .update(priceListRows)
        .set(values)
        .where(and(eq(priceListRows.id, rowId), eq(priceListRows.priceListId, listId)))
        .returning();
      return row ?? null;
    },

    async deletePriceListRow(listId: string, rowId: string) {
      const result = await db
        .delete(priceListRows)
        .where(and(eq(priceListRows.id, rowId), eq(priceListRows.priceListId, listId)))
        .returning();
      return result.length > 0;
    },

    // --- C3 Kundpriser: kundpriser (per-customer article/group rules) ---

    // Article rules first, then group rules, then within each: article
    // number / group name, then fromQuantity — a plain ASC ordering on both
    // (nullable) join columns achieves this for free since Postgres sorts
    // NULLs last by default, and exactly one of the two is ever non-null per
    // row (the target CHECK).
    async listCustomerPrices(customerId: string) {
      return db
        .select({
          id: customerPrices.id,
          articleId: customerPrices.articleId,
          articleNumber: articles.articleNumber,
          articleName: articles.name,
          articleGroupId: customerPrices.articleGroupId,
          articleGroupName: articleGroups.name,
          fromQuantity: customerPrices.fromQuantity,
          unitPrice: customerPrices.unitPrice,
          discountPercent: customerPrices.discountPercent,
          setupPrice: customerPrices.setupPrice,
        })
        .from(customerPrices)
        .leftJoin(articles, eq(articles.id, customerPrices.articleId))
        .leftJoin(articleGroups, eq(articleGroups.id, customerPrices.articleGroupId))
        .where(eq(customerPrices.customerId, customerId))
        .orderBy(asc(articles.articleNumber), asc(articleGroups.name), asc(customerPrices.fromQuantity));
    },

    // --- Kundens artikelnummer ---
    async listCustomerArticleNumbers(customerId: string) {
      return db
        .select({
          id: customerArticleNumbers.id,
          articleId: customerArticleNumbers.articleId,
          articleNumber: articles.articleNumber,
          articleName: articles.name,
          customerArticleNumber: customerArticleNumbers.customerArticleNumber,
        })
        .from(customerArticleNumbers)
        .innerJoin(articles, eq(articles.id, customerArticleNumbers.articleId))
        .where(eq(customerArticleNumbers.customerId, customerId))
        .orderBy(asc(articles.articleNumber));
    },

    async addCustomerArticleNumber(customerId: string, articleId: string, customerArticleNumber: string) {
      const [row] = await db
        .insert(customerArticleNumbers)
        .values({ customerId, articleId, customerArticleNumber })
        .returning();
      return row!;
    },

    async updateCustomerArticleNumber(customerId: string, id: string, customerArticleNumber: string) {
      const [row] = await db
        .update(customerArticleNumbers)
        .set({ customerArticleNumber })
        .where(and(eq(customerArticleNumbers.id, id), eq(customerArticleNumbers.customerId, customerId)))
        .returning();
      return row ?? null;
    },

    async deleteCustomerArticleNumber(customerId: string, id: string) {
      const [row] = await db
        .delete(customerArticleNumbers)
        .where(and(eq(customerArticleNumbers.id, id), eq(customerArticleNumbers.customerId, customerId)))
        .returning();
      return row ?? null;
    },

    // articleId -> the customer's number for it, for the document rows.
    async customerArticleNumberMap(customerId: string, articleIds: (string | null)[]) {
      return customerArticleNumberMap(db, customerId, articleIds);
    },

    // Existence check for the customer-price rule's articleGroupId target —
    // article_groups lives in the article module's schema, but (like
    // articles/customers elsewhere in this repository) is queried straight
    // against the table rather than routed through a cross-module reader.
    async articleGroupExists(id: string) {
      const [row] = await db.select({ id: articleGroups.id }).from(articleGroups).where(eq(articleGroups.id, id));
      return row !== undefined;
    },

    async addCustomerPrice(customerId: string, input: CustomerPriceInput) {
      const [row] = await db
        .insert(customerPrices)
        .values({
          customerId,
          articleId: input.articleId ?? null,
          articleGroupId: input.articleGroupId ?? null,
          fromQuantity: String(input.fromQuantity),
          unitPrice: input.unitPrice != null ? String(input.unitPrice) : null,
          discountPercent: input.discountPercent != null ? String(input.discountPercent) : null,
          // 0 means none, like an empty field.
          setupPrice: input.setupPrice ? String(input.setupPrice) : null,
        })
        .returning();
      return row!;
    },

    async updateCustomerPrice(customerId: string, priceId: string, input: UpdateCustomerPriceInput) {
      const values: {
        fromQuantity?: string;
        unitPrice?: string | null;
        discountPercent?: string | null;
        setupPrice?: string | null;
      } = {};
      if (input.fromQuantity !== undefined) values.fromQuantity = String(input.fromQuantity);
      if (input.setupPrice !== undefined) values.setupPrice = input.setupPrice ? String(input.setupPrice) : null;
      // Whichever of unitPrice/discountPercent the caller sends replaces the
      // pair (the other is cleared) — the schema-level refine guarantees
      // they never arrive together, so this keeps the DB CHECK
      // ((unit_price IS NULL) <> (discount_percent IS NULL)) satisfied on
      // every update, not just at create.
      if (input.unitPrice !== undefined) {
        values.unitPrice = String(input.unitPrice);
        values.discountPercent = null;
      }
      if (input.discountPercent !== undefined) {
        values.discountPercent = String(input.discountPercent);
        values.unitPrice = null;
      }
      const [row] = await db
        .update(customerPrices)
        .set(values)
        .where(and(eq(customerPrices.id, priceId), eq(customerPrices.customerId, customerId)))
        .returning();
      return row ?? null;
    },

    async deleteCustomerPrice(customerId: string, priceId: string) {
      const result = await db
        .delete(customerPrices)
        .where(and(eq(customerPrices.id, priceId), eq(customerPrices.customerId, customerId)))
        .returning();
      return result.length > 0;
    },

    // --- Artikelkortets flik Försäljning (article-sales-prices.ts) ---
    async articleSalesPrices(articleId: string) {
      return readArticleSalesPrices(db, articleId);
    },

    async replaceArticleCustomerPrices(articleId: string, customerId: string, input: ArticleCustomerPricesInput) {
      return replaceArticleCustomerPrices(db, articleId, customerId, input);
    },

    async replaceArticlePriceListRows(articleId: string, priceListId: string, input: ArticlePriceListRowsInput) {
      return replaceArticlePriceListRows(db, articleId, priceListId, input);
    },
  };
}

export type SalesRepository = ReturnType<typeof createSalesRepository>;
