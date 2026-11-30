import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, like, lt, sql } from "drizzle-orm";
import {
  customerDeliveryAddresses,
  einvoiceReceptions,
  einvoiceTransmissions,
  invoiceRows,
  invoiceScans,
  invoices,
  salesOrderRows,
  salesOrders,
  systemSettings,
  users,
  type Db,
  type Tx,
} from "@navet/db";
import type { EinvoiceReceptionOutcome, EinvoiceStatus } from "@navet/shared";
import { openSettingRows, upsertSetting } from "../../system/repository/secret-settings.js";

// E-faktura (Peppol) — the module's own tables and the einvoice_* settings
// keys. Reads of invoices/customers/company_info go through the narrow
// readers the service is given (InvoiceReader/CompanyInfoReader); the
// cross-module reads here are the order link of the invoice rows (BT-10/BT-13
// and OrderLineReference, the delivery country of an intra-community supply),
// which no sales read model exposes, and the invoice
// number joined onto the document download (loading the whole invoice for a
// file name would be absurd).

// One status run at a time across API processes (see claimStatusLease);
// the stamp is what runStatusIfDue reads back through the settings.
const STATUS_LEASE_KEY = "einvoice_status_lease_until";
const STATUS_RUN_KEY = "einvoice_last_status_run_at";
// Mottagningsjobbet's own keys: written by the job, read back through the
// settings' read(); never through update().
const RECEIVE_LEASE_KEY = "einvoice_receive_lease_until";
const RECEIVE_RUN_KEY = "einvoice_last_receive_run_at";
const RECEIVE_SUCCESS_KEY = "einvoice_receive_last_success_at";
const RECEIVE_ERROR_KEY = "einvoice_receive_last_error";

export const LIVE_TRANSMISSION_CONSTRAINT = "einvoice_transmissions_live";

export interface TransmissionInsert {
  invoiceId: string;
  provider: string;
  environment: "sandbox" | "production";
  recipientId: string;
  document: Buffer;
  sha256: string;
  createdBy: string | null;
}

export interface TransmissionStatusPatch {
  status: EinvoiceStatus;
  providerInvoiceId?: string | null;
  providerState?: string | null;
  errorMessage?: string | null;
  sentAt?: Date | null;
  statusUpdatedAt?: Date | null;
  lastPolledAt?: Date | null;
}

// A row as the card lists it: never the document itself.
const transmissionColumns = {
  id: einvoiceTransmissions.id,
  invoiceId: einvoiceTransmissions.invoiceId,
  provider: einvoiceTransmissions.provider,
  environment: einvoiceTransmissions.environment,
  recipientId: einvoiceTransmissions.recipientId,
  status: einvoiceTransmissions.status,
  providerInvoiceId: einvoiceTransmissions.providerInvoiceId,
  providerState: einvoiceTransmissions.providerState,
  errorMessage: einvoiceTransmissions.errorMessage,
  sha256: einvoiceTransmissions.sha256,
  startedAt: einvoiceTransmissions.startedAt,
  sentAt: einvoiceTransmissions.sentAt,
  statusUpdatedAt: einvoiceTransmissions.statusUpdatedAt,
  lastPolledAt: einvoiceTransmissions.lastPolledAt,
  createdBy: einvoiceTransmissions.createdBy,
  createdByName: users.name,
};

export function createEinvoiceRepository(db: Db) {
  return {
    // --- Inställningar (system_settings key–value, einvoice_* keys) ---

    async readSettings(): Promise<Map<string, string>> {
      const rows = await db.select().from(systemSettings).where(like(systemSettings.key, "einvoice_%"));
      // The API key and the webhook secret are sealed (secret-settings.ts).
      return openSettingRows(rows);
    },

    async setSetting(key: string, value: string) {
      await upsertSetting(db, key, value);
    },

    async deleteSetting(key: string) {
      await db.delete(systemSettings).where(eq(systemSettings.key, key));
    },

    // --- Sändningsloggen ---

    // The `sending` row written BEFORE the access point is called. The
    // partial unique index einvoice_transmissions_live refuses a second
    // live row per invoice and environment — the service maps that
    // violation.
    async insertTransmission(input: TransmissionInsert) {
      const [row] = await db
        .insert(einvoiceTransmissions)
        .values({ ...input, status: "sending" })
        .returning({ id: einvoiceTransmissions.id });
      return row!.id;
    },

    // `ifStatus` makes the write conditional on the status the caller read
    // (the status job and a card refresh may race on the same row): false =
    // someone else got there first, nothing written.
    async updateTransmission(id: string, patch: TransmissionStatusPatch, ifStatus?: EinvoiceStatus): Promise<boolean> {
      const rows = await db
        .update(einvoiceTransmissions)
        .set(patch)
        .where(ifStatus ? and(eq(einvoiceTransmissions.id, id), eq(einvoiceTransmissions.status, ifStatus)) : eq(einvoiceTransmissions.id, id))
        .returning({ id: einvoiceTransmissions.id });
      return rows.length > 0;
    },

    async findTransmission(id: string) {
      const [row] = await db
        .select(transmissionColumns)
        .from(einvoiceTransmissions)
        .leftJoin(users, eq(users.id, einvoiceTransmissions.createdBy))
        .where(eq(einvoiceTransmissions.id, id));
      return row ?? null;
    },

    async findTransmissionDocument(id: string) {
      const [row] = await db
        .select({ invoiceId: einvoiceTransmissions.invoiceId, invoiceNumber: invoices.invoiceNumber, document: einvoiceTransmissions.document })
        .from(einvoiceTransmissions)
        .innerJoin(invoices, eq(invoices.id, einvoiceTransmissions.invoiceId))
        .where(eq(einvoiceTransmissions.id, id));
      return row ?? null;
    },

    // Newest first, as the card shows them.
    async listTransmissions(invoiceId: string) {
      return db
        .select(transmissionColumns)
        .from(einvoiceTransmissions)
        .leftJoin(users, eq(users.id, einvoiceTransmissions.createdBy))
        .where(eq(einvoiceTransmissions.invoiceId, invoiceId))
        .orderBy(desc(einvoiceTransmissions.startedAt), desc(einvoiceTransmissions.id));
    },

    // The status job's work list: live rows the access point can still say
    // something about — `sending` with a provider id, and `sent` — started
    // after `since` (a transmission never registered is not polled forever),
    // in the environment whose key is saved (the other one's rows wait).
    async listPollable(since: Date, environment: "sandbox" | "production"): Promise<string[]> {
      const rows = await db
        .select({ id: einvoiceTransmissions.id })
        .from(einvoiceTransmissions)
        .where(
          and(
            eq(einvoiceTransmissions.environment, environment),
            gt(einvoiceTransmissions.startedAt, since),
            isNotNull(einvoiceTransmissions.providerInvoiceId),
            inArray(einvoiceTransmissions.status, ["sending", "sent"])
          )
        )
        .orderBy(asc(einvoiceTransmissions.startedAt));
      return rows.map((r) => r.id);
    },

    // The web hook names the access point's document id: the newest
    // transmission of that environment carrying it (an id is unique per
    // environment at B2Brouter; the newest wins should a test database
    // ever repeat one).
    async findTransmissionIdByProvider(environment: string, providerInvoiceId: string): Promise<string | null> {
      const [row] = await db
        .select({ id: einvoiceTransmissions.id })
        .from(einvoiceTransmissions)
        .where(and(eq(einvoiceTransmissions.environment, environment), eq(einvoiceTransmissions.providerInvoiceId, providerInvoiceId)))
        .orderBy(desc(einvoiceTransmissions.startedAt), desc(einvoiceTransmissions.id))
        .limit(1);
      return row?.id ?? null;
    },

    // A `sending` row without a provider id older than `olderThan` is a send
    // whose process died between the insert and the answer: marked failed so
    // the invoice can be sent again. Returns what it changed (for the log).
    async failStaleSending(olderThan: Date, message: string, at: Date) {
      return db
        .update(einvoiceTransmissions)
        .set({ status: "failed", errorMessage: message, statusUpdatedAt: at })
        .where(
          and(
            eq(einvoiceTransmissions.status, "sending"),
            isNull(einvoiceTransmissions.providerInvoiceId),
            lt(einvoiceTransmissions.startedAt, olderThan)
          )
        )
        .returning({ id: einvoiceTransmissions.id, invoiceId: einvoiceTransmissions.invoiceId });
    },

    // The order side of an invoice's rows: which order each row settles
    // (the OrderLineReference per line; BT-13/BT-10 are taken by the
    // service from the first linked line in the DOCUMENT's own row order,
    // so header and lines can never disagree). Free rows have no order.
    async invoiceRowOrders(invoiceId: string) {
      return db
        .select({
          rowId: invoiceRows.id,
          salesOrderRowId: invoiceRows.salesOrderRowId,
          orderNumber: salesOrders.orderNumber,
          customerOrderNumber: salesOrders.customerOrderNumber,
          customerReference: salesOrders.customerReference,
          // The country the order was delivered to (BT-80 for an intra-
          // community supply); null without a delivery address.
          deliveryCountry: customerDeliveryAddresses.country,
          // Position of the order row within its order (Nav has no stored
          // line numbers): 1-based by creation order.
          orderLineNo: sql<number | null>`(
            select count(*)::int from ${salesOrderRows} r2
            where r2.sales_order_id = ${salesOrderRows.salesOrderId}
              and (r2.created_at, r2.id) <= (${salesOrderRows.createdAt}, ${salesOrderRows.id}))`,
        })
        .from(invoiceRows)
        .leftJoin(salesOrderRows, eq(salesOrderRows.id, invoiceRows.salesOrderRowId))
        .leftJoin(salesOrders, eq(salesOrders.id, salesOrderRows.salesOrderId))
        .leftJoin(customerDeliveryAddresses, eq(customerDeliveryAddresses.id, salesOrders.deliveryAddressId))
        .where(eq(invoiceRows.invoiceId, invoiceId))
        .orderBy(asc(invoiceRows.createdAt), asc(invoiceRows.id));
    },

    // --- Statusjobbets lease (same atomic-upsert pattern as freight tracking) ---

    async claimStatusLease(now: Date, ttlMs: number): Promise<string | null> {
      const until = new Date(now.getTime() + ttlMs).toISOString();
      const rows = await db.execute(sql`
        INSERT INTO system_settings (key, value) VALUES (${STATUS_LEASE_KEY}, ${until})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
        WHERE system_settings.value = '' OR system_settings.value::timestamptz <= ${now.toISOString()}::timestamptz
        RETURNING key`);
      return rows.length > 0 ? until : null;
    },

    // Owner-checked: only the run that wrote `until` releases.
    async releaseStatusLease(until: string) {
      await db.delete(systemSettings).where(and(eq(systemSettings.key, STATUS_LEASE_KEY), eq(systemSettings.value, until)));
    },

    async stampStatusRun(at: Date) {
      await db
        .insert(systemSettings)
        .values({ key: STATUS_RUN_KEY, value: at.toISOString() })
        .onConflictDoUpdate({ target: systemSettings.key, set: { value: at.toISOString() } });
    },

    // --- Mottagningen (spec 2026-11-05-e-faktura-mottagning) ---

    async transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
      return db.transaction(fn);
    },

    // The log row + original, in the caller's transaction. ON CONFLICT on
    // (environment, provider_invoice_id) DO NOTHING: null = already read in
    // by an earlier run (its ack failed), nothing written.
    async insertReceptionInTx(tx: Tx, row: ReceptionInsert): Promise<string | null> {
      const [inserted] = await tx
        .insert(einvoiceReceptions)
        .values(row)
        .onConflictDoNothing({ target: [einvoiceReceptions.environment, einvoiceReceptions.providerInvoiceId] })
        .returning({ id: einvoiceReceptions.id });
      return inserted?.id ?? null;
    },

    // The outcome columns are the only ones the NV001 trigger lets through.
    async updateReceptionOutcome(
      id: string,
      patch: { outcome: EinvoiceReceptionOutcome; detail: string | null; invoiceScanId?: string | null },
      on: Db | Tx = db
    ) {
      await on.update(einvoiceReceptions).set(patch).where(eq(einvoiceReceptions.id, id));
    },

    async findReceptionByProvider(environment: string, providerInvoiceId: string) {
      const [row] = await db
        .select(receptionColumns)
        .from(einvoiceReceptions)
        .where(and(eq(einvoiceReceptions.environment, environment), eq(einvoiceReceptions.providerInvoiceId, providerInvoiceId)));
      return row ?? null;
    },

    async findReception(id: string) {
      const [row] = await db.select(receptionColumns).from(einvoiceReceptions).where(eq(einvoiceReceptions.id, id));
      return row ?? null;
    },

    // The reception behind an inbox post (the latest, should a test database
    // ever link two).
    async findReceptionByScan(scanId: string, dbc: Db | Tx = db) {
      const [row] = await dbc
        .select(receptionColumns)
        .from(einvoiceReceptions)
        .where(eq(einvoiceReceptions.invoiceScanId, scanId))
        .orderBy(desc(einvoiceReceptions.receivedAt), desc(einvoiceReceptions.id))
        .limit(1);
      return row ?? null;
    },

    // The identity/interpretation columns of a row logged `unreadable`
    // (all null) when the document could be read later — the trigger lets
    // them be filled once. In the caller's transaction.
    async fillReceptionInTx(tx: Tx, id: string, row: ReceptionInsert) {
      await tx
        .update(einvoiceReceptions)
        .set({
          documentType: row.documentType,
          documentNumber: row.documentNumber,
          issueDate: row.issueDate,
          senderEndpoint: row.senderEndpoint,
          senderName: row.senderName,
          currency: row.currency,
          payableAmount: row.payableAmount,
          interpretationXml: row.interpretationXml,
          attachments: row.attachments,
          outcome: row.outcome,
          detail: row.detail,
          invoiceScanId: row.invoiceScanId,
        })
        .where(eq(einvoiceReceptions.id, id));
    },

    // Unreadable documents of one environment (the alert, the scheduled
    // run's skip list).
    async countUnreadable(environment: string): Promise<number> {
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(einvoiceReceptions)
        .where(and(eq(einvoiceReceptions.environment, environment), eq(einvoiceReceptions.outcome, "unreadable")));
      return row?.n ?? 0;
    },

    // Dubblett: a reception of the same sender ENDPOINT, document type and
    // number whose inbox post is alive (not rejected). A document without
    // an endpoint is never matched this way (the name is no identity).
    async findLiveReceptionByDocument(key: {
      environment: string;
      senderEndpoint: string;
      documentType: "invoice" | "credit_note";
      documentNumber: string;
    }): Promise<{ receptionId: string; invoiceScanId: string; scanNumber: string } | null> {
      const [row] = await db
        .select({ receptionId: einvoiceReceptions.id, invoiceScanId: invoiceScans.id, scanNumber: invoiceScans.scanNumber })
        .from(einvoiceReceptions)
        .innerJoin(invoiceScans, eq(invoiceScans.id, einvoiceReceptions.invoiceScanId))
        .where(
          and(
            eq(einvoiceReceptions.environment, key.environment),
            eq(einvoiceReceptions.outcome, "imported"),
            eq(einvoiceReceptions.documentType, key.documentType),
            eq(einvoiceReceptions.documentNumber, key.documentNumber),
            eq(einvoiceReceptions.senderEndpoint, key.senderEndpoint),
            sql`${invoiceScans.status} <> 'rejected'`
          )
        )
        .orderBy(desc(einvoiceReceptions.receivedAt))
        .limit(1);
      return row ?? null;
    },

    // The XML itself — read on its own, never in a listing.
    async readReceptionOriginal(id: string) {
      const [row] = await db
        .select({
          originalXml: einvoiceReceptions.originalXml,
          originalContentType: einvoiceReceptions.originalContentType,
          interpretationXml: einvoiceReceptions.interpretationXml,
          documentNumber: einvoiceReceptions.documentNumber,
        })
        .from(einvoiceReceptions)
        .where(eq(einvoiceReceptions.id, id));
      return row ?? null;
    },

    // Mottagningsloggen, newest first, with the inbox post's FI- number.
    async listReceptions(limit: number) {
      return db
        .select({ ...receptionColumns, scanNumber: invoiceScans.scanNumber })
        .from(einvoiceReceptions)
        .leftJoin(invoiceScans, eq(invoiceScans.id, einvoiceReceptions.invoiceScanId))
        .orderBy(desc(einvoiceReceptions.receivedAt), desc(einvoiceReceptions.id))
        .limit(limit);
    },

    async claimReceiveLease(now: Date, ttlMs: number): Promise<string | null> {
      const until = new Date(now.getTime() + ttlMs).toISOString();
      const rows = await db.execute(sql`
        INSERT INTO system_settings (key, value) VALUES (${RECEIVE_LEASE_KEY}, ${until})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
        WHERE system_settings.value = '' OR system_settings.value::timestamptz <= ${now.toISOString()}::timestamptz
        RETURNING key`);
      return rows.length > 0 ? until : null;
    },

    // Extends the run's lease to `next`, only while it is still `until`
    // (ours): the new value, or null when another run has taken over.
    async renewReceiveLease(until: string, next: Date): Promise<string | null> {
      const value = next.toISOString();
      const rows = await db
        .update(systemSettings)
        .set({ value })
        .where(and(eq(systemSettings.key, RECEIVE_LEASE_KEY), eq(systemSettings.value, until)))
        .returning({ key: systemSettings.key });
      return rows.length > 0 ? value : null;
    },

    async releaseReceiveLease(until: string) {
      await db.delete(systemSettings).where(and(eq(systemSettings.key, RECEIVE_LEASE_KEY), eq(systemSettings.value, until)));
    },

    // After every run: when it ran and its error as Swedish text (null = it
    // went through, which clears the error and stamps the last success).
    async stampReceiveRun(at: Date, error: string | null) {
      const upsert = (key: string, value: string) =>
        db.insert(systemSettings).values({ key, value }).onConflictDoUpdate({ target: systemSettings.key, set: { value } });
      await upsert(RECEIVE_RUN_KEY, at.toISOString());
      if (error === null) {
        await db.delete(systemSettings).where(eq(systemSettings.key, RECEIVE_ERROR_KEY));
        await upsert(RECEIVE_SUCCESS_KEY, at.toISOString());
      } else {
        await upsert(RECEIVE_ERROR_KEY, error.slice(0, 500));
      }
    },
  };
}

export interface ReceptionInsert {
  environment: "sandbox" | "production";
  providerInvoiceId: string;
  receivedAt: Date;
  documentType: "invoice" | "credit_note" | null;
  documentNumber: string | null;
  issueDate: string | null;
  senderEndpoint: string | null;
  senderName: string | null;
  currency: string | null;
  payableAmount: string | null;
  originalXml: Buffer;
  originalSha256: string;
  originalContentType: string;
  interpretationXml: Buffer | null;
  // [{ index, filename, contentType, sizeBytes }] — EInvoiceAttachmentMeta.
  attachments: unknown;
  outcome: EinvoiceReceptionOutcome;
  detail: string | null;
  invoiceScanId: string | null;
}

// A reception as the log lists it: never the XML.
const receptionColumns = {
  id: einvoiceReceptions.id,
  environment: einvoiceReceptions.environment,
  providerInvoiceId: einvoiceReceptions.providerInvoiceId,
  receivedAt: einvoiceReceptions.receivedAt,
  documentType: einvoiceReceptions.documentType,
  documentNumber: einvoiceReceptions.documentNumber,
  issueDate: einvoiceReceptions.issueDate,
  senderEndpoint: einvoiceReceptions.senderEndpoint,
  senderName: einvoiceReceptions.senderName,
  currency: einvoiceReceptions.currency,
  payableAmount: einvoiceReceptions.payableAmount,
  attachments: einvoiceReceptions.attachments,
  outcome: einvoiceReceptions.outcome,
  detail: einvoiceReceptions.detail,
  invoiceScanId: einvoiceReceptions.invoiceScanId,
  createdAt: einvoiceReceptions.createdAt,
};

export type EinvoiceRepository = ReturnType<typeof createEinvoiceRepository>;
export type ReceptionRow = NonNullable<Awaited<ReturnType<EinvoiceRepository["findReception"]>>>;
export type TransmissionRow = NonNullable<Awaited<ReturnType<EinvoiceRepository["findTransmission"]>>>;
