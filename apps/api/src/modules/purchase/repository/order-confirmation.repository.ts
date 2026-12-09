import { alias } from "drizzle-orm/pg-core";
import { loadPriceBreaks } from "./price-breaks.js";
import { and, asc, count, desc, eq, getTableColumns, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import {
  articles,
  articleSuppliers,
  numberSeries,
  orderConfirmationMailLog,
  purchaseOrderRows,
  purchaseOrders,
  supplierOrderConfirmations,
  suppliers,
  units,
  users,
  type Db,
  type Tx,
} from "@navet/db";
import {
  ilikePattern,
  PURCHASE_ORDER_OPEN_STATUSES,
  type ListOrderConfirmationsQuery,
  type OrderConfirmationSource,
  type OrderConfirmationStatus,
} from "@navet/shared";
import { listSortOrder } from "../../system/repository/list-sort.js";
import { getNextOrderNumber, NumberSeriesNotConfiguredError } from "../../system/service/number-series.js";
import { isUniqueViolation } from "../../system/service/db-errors.js";
import { AI_RESERVATION_STALE_MINUTES } from "./invoice-scan.repository.js";
import { mailJobState } from "./mail-job-state.js";
import type { InvoiceScanMailOutcome } from "@navet/shared";

// Ordererkännanden — the repository (spec 2026-11-30-ordererkannanden).
// Listings never select `data`; the file is read on its own (readFile).

export const ORDER_CONFIRMATION_SERIES = { key: "order_confirmation", prefix: "OE-" } as const;
const SHA256_INDEX = "supplier_order_confirmations_sha256_live";

const PENDING: OrderConfirmationStatus[] = ["new", "interpreted"];
const LIST_STATUSES: Record<ListOrderConfirmationsQuery["status"], OrderConfirmationStatus[] | null> = {
  pending: PENDING,
  applied: ["applied"],
  rejected: ["rejected"],
  all: null,
};

// Every column except the file itself.
const { data: _data, ...confirmationColumns } = getTableColumns(supplierOrderConfirmations);
export type OrderConfirmationRow = Omit<typeof supplierOrderConfirmations.$inferSelect, "data">;

export interface ExistingConfirmation {
  id: string;
  confirmationNumber: string;
  status: OrderConfirmationStatus;
}

// The order the confirmation is about: the one it was uploaded for or
// applied to, else the interpretation's proposal. The supplier: that order's,
// else the matched one.
const proposedOrderIdSql = sql`NULLIF(${supplierOrderConfirmations.result} #>> '{purchaseOrderId,value}', '')::uuid`;
const matchedSupplierIdSql = sql`NULLIF(${supplierOrderConfirmations.result} #>> '{supplier,matchedSupplierId}', '')::uuid`;
const confirmationOrders = alias(purchaseOrders, "confirmation_orders");
const orderSuppliers = alias(suppliers, "order_suppliers");
const matchedSuppliers = alias(suppliers, "matched_suppliers");

async function nextConfirmationNumber(tx: Tx): Promise<string> {
  try {
    return await getNextOrderNumber(tx, ORDER_CONFIRMATION_SERIES.key);
  } catch (err) {
    if (!(err instanceof NumberSeriesNotConfiguredError)) throw err;
    await tx
      .insert(numberSeries)
      .values({ key: ORDER_CONFIRMATION_SERIES.key, prefix: ORDER_CONFIRMATION_SERIES.prefix, nextNumber: 1, digits: 0 })
      .onConflictDoNothing();
    return getNextOrderNumber(tx, ORDER_CONFIRMATION_SERIES.key);
  }
}

async function findLiveBySha(db: Db | Tx, sha256: string): Promise<ExistingConfirmation | null> {
  const [row] = await db
    .select({
      id: supplierOrderConfirmations.id,
      confirmationNumber: supplierOrderConfirmations.confirmationNumber,
      status: supplierOrderConfirmations.status,
    })
    .from(supplierOrderConfirmations)
    .where(and(eq(supplierOrderConfirmations.sha256, sha256), sql`${supplierOrderConfirmations.status} <> 'rejected'`));
  return row ?? null;
}

export interface NewConfirmationInput {
  source: OrderConfirmationSource;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  data: Buffer;
  purchaseOrderId: string | null;
  uploadedBy: string | null;
  // E-post (step 4): the idempotency key (Message-ID, attachment index) and
  // the letter's headers.
  email?: { messageId: string; attachmentIndex: number; from: string | null; subject: string | null; receivedAt: Date | null };
}

type InsertOutcome =
  | { ok: true; confirmation: OrderConfirmationRow }
  | { ok: false; reason: "already_imported" | "duplicate"; existing: ExistingConfirmation };

class AlreadyImported extends Error {}

async function findByEmailKey(db: Db | Tx, messageId: string, attachmentIndex: number): Promise<ExistingConfirmation | null> {
  const [row] = await db
    .select({
      id: supplierOrderConfirmations.id,
      confirmationNumber: supplierOrderConfirmations.confirmationNumber,
      status: supplierOrderConfirmations.status,
    })
    .from(supplierOrderConfirmations)
    .where(and(eq(supplierOrderConfirmations.emailMessageId, messageId), eq(supplierOrderConfirmations.emailAttachmentIndex, attachmentIndex)));
  return row ?? null;
}

// The confirmation in the caller's transaction, in a SAVEPOINT: a live
// duplicate (sha256) or an already imported (message, attachment) rolls back
// only this insert, and the OE number is not burnt. One letter's
// attachments and its log row share the e-mail job's transaction.
async function insertConfirmationInTx(tx: Tx, input: NewConfirmationInput): Promise<InsertOutcome> {
  const { email, ...file } = input;
  try {
    const confirmation = await tx.transaction(async (sp) => {
      const confirmationNumber = await nextConfirmationNumber(sp);
      const values = {
        ...file,
        confirmationNumber,
        status: "new" as const,
        ...(email
          ? {
              emailMessageId: email.messageId,
              emailAttachmentIndex: email.attachmentIndex,
              emailFrom: email.from,
              emailSubject: email.subject,
              emailReceivedAt: email.receivedAt,
            }
          : {}),
      };
      const insert = sp.insert(supplierOrderConfirmations).values(values);
      const rows = email
        ? await insert
            .onConflictDoNothing({
              target: [supplierOrderConfirmations.emailMessageId, supplierOrderConfirmations.emailAttachmentIndex],
              where: sql`email_message_id IS NOT NULL`,
            })
            .returning(confirmationColumns)
        : await insert.returning(confirmationColumns);
      if (rows.length === 0) throw new AlreadyImported();
      return rows[0]!;
    });
    return { ok: true, confirmation };
  } catch (err) {
    if (err instanceof AlreadyImported && email) {
      const existing = await findByEmailKey(tx, email.messageId, email.attachmentIndex);
      if (existing) return { ok: false, reason: "already_imported", existing };
      throw err;
    }
    if (!isUniqueViolation(err, SHA256_INDEX)) throw err;
    const existing = await findLiveBySha(tx, input.sha256);
    if (!existing) throw err;
    return { ok: false, reason: "duplicate", existing };
  }
}

export function createOrderConfirmationRepository(db: Db) {
  function listSelect() {
    return db
      .select({
        id: supplierOrderConfirmations.id,
        confirmationNumber: supplierOrderConfirmations.confirmationNumber,
        source: supplierOrderConfirmations.source,
        status: supplierOrderConfirmations.status,
        filename: supplierOrderConfirmations.filename,
        contentType: supplierOrderConfirmations.contentType,
        emailFrom: supplierOrderConfirmations.emailFrom,
        emailReceivedAt: supplierOrderConfirmations.emailReceivedAt,
        createdAt: supplierOrderConfirmations.createdAt,
        appliedAt: supplierOrderConfirmations.appliedAt,
        result: supplierOrderConfirmations.result,
        aiError: supplierOrderConfirmations.aiError,
        purchaseOrderId: confirmationOrders.id,
        orderNumber: confirmationOrders.orderNumber,
        supplierName: sql<string | null>`COALESCE(${orderSuppliers.name}, ${matchedSuppliers.name})`,
      })
      .from(supplierOrderConfirmations)
      .leftJoin(confirmationOrders, sql`${confirmationOrders.id} = COALESCE(${supplierOrderConfirmations.purchaseOrderId}, ${proposedOrderIdSql})`)
      .leftJoin(orderSuppliers, eq(orderSuppliers.id, confirmationOrders.supplierId))
      .leftJoin(matchedSuppliers, sql`${matchedSuppliers.id} = ${matchedSupplierIdSql}`);
  }

  return {
    async insert(input: Omit<NewConfirmationInput, "email">): Promise<{ ok: true; confirmation: OrderConfirmationRow } | { ok: false; existing: ExistingConfirmation }> {
      const outcome = await db.transaction((tx) => insertConfirmationInTx(tx, input));
      return outcome.ok ? outcome : { ok: false, existing: outcome.existing };
    },

    // --- The confirmations' e-mail box (step 4) ---

    transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
      return db.transaction(fn);
    },

    insertInTx: insertConfirmationInTx,

    async insertMailLogInTx(
      tx: Tx,
      row: {
        messageId: string | null;
        emailFrom: string | null;
        emailSubject: string | null;
        receivedAt: Date | null;
        outcome: InvoiceScanMailOutcome;
        detail: string | null;
        confirmationIds: string[];
      }
    ) {
      await tx.insert(orderConfirmationMailLog).values(row);
    },

    // Senast lästa brev, the newest first (as the invoice inbox's rows).
    async listMailLog(limit: number) {
      const rows = await db
        .select()
        .from(orderConfirmationMailLog)
        .orderBy(desc(orderConfirmationMailLog.runAt), desc(orderConfirmationMailLog.id))
        .limit(limit);
      return rows.map((r) => ({
        id: r.id,
        runAt: r.runAt.toISOString(),
        messageId: r.messageId,
        emailFrom: r.emailFrom,
        emailSubject: r.emailSubject,
        receivedAt: r.receivedAt ? r.receivedAt.toISOString() : null,
        outcome: r.outcome,
        detail: r.detail,
        scanIds: r.confirmationIds,
      }));
    },

    // The job's lease and run stamps.
    mailJob: mailJobState(db, {
      lease: "invoice_scan_oc_mail_lease_until",
      lastRun: "invoice_scan_oc_mail_last_run_at",
      lastError: "invoice_scan_oc_mail_last_error",
      lastSuccess: "invoice_scan_oc_mail_last_success_at",
    }),

    async list(query: ListOrderConfirmationsQuery) {
      const conditions = [];
      const statuses = LIST_STATUSES[query.status];
      if (statuses) conditions.push(inArray(supplierOrderConfirmations.status, statuses));
      if (query.source) conditions.push(eq(supplierOrderConfirmations.source, query.source));
      if (query.search) {
        const pattern = ilikePattern(query.search);
        conditions.push(
          or(
            ilike(supplierOrderConfirmations.filename, pattern),
            ilike(supplierOrderConfirmations.confirmationNumber, pattern),
            ilike(supplierOrderConfirmations.emailFrom, pattern),
            ilike(supplierOrderConfirmations.emailSubject, pattern),
            ilike(orderSuppliers.name, pattern),
            ilike(matchedSuppliers.name, pattern),
            ilike(confirmationOrders.orderNumber, pattern),
            sql`${supplierOrderConfirmations.result} #>> '{supplierOrderNumber,value}' ILIKE ${pattern}`
          )
        );
      }
      const where = conditions.length > 0 ? and(...conditions) : undefined;
      const [rows, totals] = await Promise.all([
        listSelect()
          .where(where)
          .orderBy(
            ...listSortOrder(
              query.sort,
              {
                confirmationNumber: supplierOrderConfirmations.createdAt,
                received: sql`COALESCE(${supplierOrderConfirmations.emailReceivedAt}, ${supplierOrderConfirmations.createdAt})`,
                source: supplierOrderConfirmations.source,
                filename: supplierOrderConfirmations.filename,
                supplierName: sql`COALESCE(${orderSuppliers.name}, ${matchedSuppliers.name})`,
                orderNumber: confirmationOrders.orderNumber,
              },
              [desc(supplierOrderConfirmations.createdAt), desc(supplierOrderConfirmations.confirmationNumber)],
              supplierOrderConfirmations.id
            )
          )
          .limit(query.limit)
          .offset(query.offset),
        db
          .select({ total: count() })
          .from(supplierOrderConfirmations)
          .leftJoin(confirmationOrders, sql`${confirmationOrders.id} = COALESCE(${supplierOrderConfirmations.purchaseOrderId}, ${proposedOrderIdSql})`)
          .leftJoin(orderSuppliers, eq(orderSuppliers.id, confirmationOrders.supplierId))
          .leftJoin(matchedSuppliers, sql`${matchedSuppliers.id} = ${matchedSupplierIdSql}`)
          .where(where),
      ]);
      return { rows, total: totals[0]!.total };
    },

    async listRow(id: string) {
      const [row] = await listSelect().where(eq(supplierOrderConfirmations.id, id));
      return row ?? null;
    },

    async findById(id: string) {
      const appliedByUsers = alias(users, "applied_by_users");
      const rejectedByUsers = alias(users, "rejected_by_users");
      const [row] = await db
        .select({ ...confirmationColumns, appliedByName: appliedByUsers.name, rejectedByName: rejectedByUsers.name })
        .from(supplierOrderConfirmations)
        .leftJoin(appliedByUsers, eq(appliedByUsers.id, supplierOrderConfirmations.appliedBy))
        .leftJoin(rejectedByUsers, eq(rejectedByUsers.id, supplierOrderConfirmations.rejectedBy))
        .where(eq(supplierOrderConfirmations.id, id));
      return row ?? null;
    },

    async findWithData(id: string) {
      const [row] = await db.select().from(supplierOrderConfirmations).where(eq(supplierOrderConfirmations.id, id));
      return row ?? null;
    },

    async readFile(id: string): Promise<{ filename: string; contentType: string; data: Buffer } | null> {
      const [row] = await db
        .select({ filename: supplierOrderConfirmations.filename, contentType: supplierOrderConfirmations.contentType, data: supplierOrderConfirmations.data })
        .from(supplierOrderConfirmations)
        .where(eq(supplierOrderConfirmations.id, id));
      return row ?? null;
    },

    // A new result, only while the confirmation is pending (a concurrent
    // Avvisa or Bekräfta ordern wins).
    async writeResult(
      id: string,
      write: { result: unknown; interpretedBy: "rules" | "ai" | null; hasTextLayer: boolean | null; pageCount: number | null; interpreted: boolean }
    ): Promise<OrderConfirmationRow | null> {
      const [row] = await db
        .update(supplierOrderConfirmations)
        .set({
          result: write.result,
          hasTextLayer: write.hasTextLayer,
          pageCount: write.pageCount,
          ...(write.interpreted ? { status: "interpreted" as const, interpretedBy: write.interpretedBy, interpretedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(supplierOrderConfirmations.id, id), inArray(supplierOrderConfirmations.status, PENDING)))
        .returning(confirmationColumns);
      return row ?? null;
    },

    // Tolka med AI (step 3) — the invoice inbox's reservation: ai_started_at
    // set only on a pending confirmation without a live reservation (one
    // older than AI_RESERVATION_STALE_MINUTES is taken over). null = busy.
    async reserveAi(id: string, at: Date): Promise<Date | null> {
      const [row] = await db
        .update(supplierOrderConfirmations)
        .set({ aiStartedAt: at })
        .where(
          and(
            eq(supplierOrderConfirmations.id, id),
            inArray(supplierOrderConfirmations.status, PENDING),
            or(
              isNull(supplierOrderConfirmations.aiStartedAt),
              sql`${supplierOrderConfirmations.aiStartedAt} < now() - make_interval(mins => ${AI_RESERVATION_STALE_MINUTES})`
            )
          )
        )
        .returning({ aiStartedAt: supplierOrderConfirmations.aiStartedAt });
      return row?.aiStartedAt ?? null;
    },

    // The AI's result, only while the reservation is ours and the
    // confirmation pending (Avvisa/Bekräfta ordern clear ai_started_at and
    // win); the reservation is released in the same UPDATE.
    async writeAiResult(
      id: string,
      reservedAt: Date,
      write: { result: unknown; aiError: string | null; hasTextLayer: boolean | null; pageCount: number | null }
    ): Promise<OrderConfirmationRow | null> {
      const now = new Date();
      const [row] = await db
        .update(supplierOrderConfirmations)
        .set({
          result: write.result,
          hasTextLayer: write.hasTextLayer,
          pageCount: write.pageCount,
          status: "interpreted",
          interpretedBy: "ai",
          interpretedAt: now,
          aiError: write.aiError,
          aiStartedAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(supplierOrderConfirmations.id, id),
            eq(supplierOrderConfirmations.aiStartedAt, reservedAt),
            inArray(supplierOrderConfirmations.status, PENDING)
          )
        )
        .returning(confirmationColumns);
      return row ?? null;
    },

    // A failed AI call: the Swedish text, on the same condition; the
    // previous result stays.
    async writeAiError(id: string, reservedAt: Date, aiError: string): Promise<OrderConfirmationRow | null> {
      const [row] = await db
        .update(supplierOrderConfirmations)
        .set({ aiError: aiError.slice(0, 200), aiStartedAt: null, updatedAt: new Date() })
        .where(
          and(
            eq(supplierOrderConfirmations.id, id),
            eq(supplierOrderConfirmations.aiStartedAt, reservedAt),
            inArray(supplierOrderConfirmations.status, PENDING)
          )
        )
        .returning(confirmationColumns);
      return row ?? null;
    },

    // Bekräfta ordern's last write, in applyOrderConfirmation's transaction:
    // applied and linked to the order, only from new/interpreted.
    async markAppliedInTx(tx: Tx, id: string, purchaseOrderId: string, userId: string | null): Promise<boolean> {
      const rows = await tx
        .update(supplierOrderConfirmations)
        .set({ status: "applied", purchaseOrderId, appliedAt: new Date(), appliedBy: userId, aiStartedAt: null, updatedAt: new Date() })
        .where(and(eq(supplierOrderConfirmations.id, id), inArray(supplierOrderConfirmations.status, PENDING)))
        .returning({ id: supplierOrderConfirmations.id });
      return rows.length === 1;
    },

    async reject(id: string, reason: string, userId: string | null): Promise<OrderConfirmationRow | null> {
      const [row] = await db
        .update(supplierOrderConfirmations)
        .set({ status: "rejected", rejectedReason: reason, rejectedAt: new Date(), rejectedBy: userId, aiStartedAt: null, updatedAt: new Date() })
        .where(and(eq(supplierOrderConfirmations.id, id), inArray(supplierOrderConfirmations.status, PENDING)))
        .returning(confirmationColumns);
      return row ?? null;
    },

    // Återställ: back to new, or interpreted when an interpretation succeeded
    // on it. The same file uploaded after the rejection makes it a duplicate.
    async restore(
      id: string
    ): Promise<{ ok: true; confirmation: OrderConfirmationRow } | { ok: false; reason: "status" } | { ok: false; reason: "duplicate"; existing: ExistingConfirmation }> {
      const [current] = await db.select({ sha256: supplierOrderConfirmations.sha256 }).from(supplierOrderConfirmations).where(eq(supplierOrderConfirmations.id, id));
      try {
        const [row] = await db
          .update(supplierOrderConfirmations)
          .set({
            status: sql`CASE WHEN ${supplierOrderConfirmations.interpretedBy} IS NULL THEN 'new' ELSE 'interpreted' END::order_confirmation_status`,
            rejectedReason: null,
            rejectedAt: null,
            rejectedBy: null,
            updatedAt: new Date(),
          })
          .where(and(eq(supplierOrderConfirmations.id, id), eq(supplierOrderConfirmations.status, "rejected")))
          .returning(confirmationColumns);
        return row ? { ok: true, confirmation: row } : { ok: false, reason: "status" };
      } catch (err) {
        if (!isUniqueViolation(err, SHA256_INDEX) || !current) throw err;
        const existing = await findLiveBySha(db, current.sha256);
        if (!existing) throw err;
        return { ok: false, reason: "duplicate", existing };
      }
    },

    // Only a rejected confirmation is deleted; the conditional DELETE closes
    // the race with Återställ.
    async deleteRejected(id: string) {
      const [row] = await db
        .delete(supplierOrderConfirmations)
        .where(and(eq(supplierOrderConfirmations.id, id), eq(supplierOrderConfirmations.status, "rejected")))
        .returning({
          confirmationNumber: supplierOrderConfirmations.confirmationNumber,
          filename: supplierOrderConfirmations.filename,
          sha256: supplierOrderConfirmations.sha256,
          rejectedReason: supplierOrderConfirmations.rejectedReason,
        });
      return row ?? null;
    },

    // --- The purchase order side ---

    async purchaseOrderBrief(id: string) {
      const [row] = await db
        .select({
          id: purchaseOrders.id,
          orderNumber: purchaseOrders.orderNumber,
          supplierId: purchaseOrders.supplierId,
          supplierName: suppliers.name,
          status: purchaseOrders.status,
          currency: purchaseOrders.currency,
          exchangeRate: purchaseOrders.exchangeRate,
          expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
          confirmedDeliveryDate: purchaseOrders.confirmedDeliveryDate,
          supplierOrderNumber: purchaseOrders.supplierOrderNumber,
        })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
        .where(eq(purchaseOrders.id, id));
      return row ?? null;
    },

    // The supplier's open orders — the candidates the confirmation may be
    // about. An order still waiting for its confirmation (Utkast, Skickad)
    // may be proposed when the paper names none.
    async openPurchaseOrders(supplierId: string) {
      const rows = await db
        .select({
          id: purchaseOrders.id,
          orderNumber: purchaseOrders.orderNumber,
          supplierOrderNumber: purchaseOrders.supplierOrderNumber,
          status: purchaseOrders.status,
          createdAt: purchaseOrders.createdAt,
        })
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.supplierId, supplierId), inArray(purchaseOrders.status, [...PURCHASE_ORDER_OPEN_STATUSES])))
        .orderBy(desc(purchaseOrders.createdAt));
      return rows.map((r) => ({
        id: r.id,
        orderNumber: r.orderNumber,
        supplierOrderNumber: r.supplierOrderNumber,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        fallbackEligible: r.status === "draft" || r.status === "sent",
      }));
    },

    // The order's rows for the review page: our and the supplier's article
    // number, the row's unit, ordered/received, price and dates.
    // The order's rows with what Bekräfta ordern can also write: the order
    // supplier's catalog row (price, currency, staffel) and the article's
    // type and standard price (price-updates.ts).
    async purchaseOrderRows(purchaseOrderId: string, supplierId: string) {
      const rowUnits = alias(units, "row_units");
      const rows = await db
        .select({
          id: purchaseOrderRows.id,
          articleId: purchaseOrderRows.articleId,
          articleNumber: articles.articleNumber,
          articleName: articles.name,
          supplierArticleNumber: articleSuppliers.supplierArticleNumber,
          quantityOrdered: purchaseOrderRows.quantityOrdered,
          quantityReceived: purchaseOrderRows.quantityReceived,
          unitPrice: purchaseOrderRows.unitPrice,
          unitFactor: purchaseOrderRows.unitFactor,
          unitCode: sql<string>`COALESCE(${rowUnits.code}, ${units.code})`,
          expectedDeliveryDate: purchaseOrderRows.expectedDeliveryDate,
          confirmedDeliveryDate: purchaseOrderRows.confirmedDeliveryDate,
          moOperationId: purchaseOrderRows.moOperationId,
          articleType: articles.type,
          standardCost: articles.standardCost,
          baseUnitCode: units.code,
          catalogId: articleSuppliers.id,
          catalogPrice: articleSuppliers.price,
          catalogCurrency: articleSuppliers.currency,
        })
        .from(purchaseOrderRows)
        .innerJoin(articles, eq(articles.id, purchaseOrderRows.articleId))
        .innerJoin(units, eq(units.id, articles.unitId))
        .leftJoin(rowUnits, eq(rowUnits.id, purchaseOrderRows.unitId))
        .leftJoin(articleSuppliers, and(eq(articleSuppliers.articleId, purchaseOrderRows.articleId), eq(articleSuppliers.supplierId, supplierId)))
        .where(eq(purchaseOrderRows.purchaseOrderId, purchaseOrderId))
        .orderBy(asc(purchaseOrderRows.createdAt), asc(purchaseOrderRows.id));
      const breaks = await loadPriceBreaks(db, rows.flatMap((r) => (r.catalogId ? [r.catalogId] : [])));
      return rows.map((r) => ({ ...r, catalogBreaks: r.catalogId ? (breaks.get(r.catalogId) ?? []) : [] }));
    },
  };
}

export type OrderConfirmationRepository = ReturnType<typeof createOrderConfirmationRepository>;
