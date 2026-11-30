import { sql } from "drizzle-orm";
import { boolean, check, customType, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { invoiceScanEngineEnum, invoiceScanMailOutcomeEnum } from "./invoice-scan";
import { purchaseOrders } from "./purchase";

// Same local bytea helper as the other schema files.
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

// Ordererkännanden (migration 0239) — spec
// private/superpowers/specs/2026-11-30-ordererkannanden-design.md.
//
// A supplier's order confirmation (a PDF or a photo) received through the
// inbox (upload), the purchase order card's button (card) or its own e-mail
// box (email), its latest interpretation, and — once applied — the purchase
// order it confirmed. The file is kept for good: an applied confirmation is
// the order's document (the card's Dokument tab), and only a rejected one
// can be deleted.
export const orderConfirmationSourceEnum = pgEnum("order_confirmation_source", ["upload", "card", "email"]);
export const orderConfirmationStatusEnum = pgEnum("order_confirmation_status", ["new", "interpreted", "applied", "rejected"]);

export const supplierOrderConfirmations = pgTable(
  "supplier_order_confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // OE-1, OE-2 … from number_series "order_confirmation" (seeded by 0239,
    // created on first use if missing).
    confirmationNumber: varchar("confirmation_number", { length: 20 }).notNull().unique(),
    source: orderConfirmationSourceEnum("source").notNull(),
    status: orderConfirmationStatusEnum("status").notNull().default("new"),
    filename: varchar("filename", { length: 255 }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    // Listings never select it.
    data: bytea("data").notNull(),
    // null for images; set by the text extraction.
    hasTextLayer: boolean("has_text_layer"),
    pageCount: integer("page_count"),
    // The latest interpretation (OrderConfirmationResult in @navet/shared) —
    // a proposal, never authoritative.
    result: jsonb("result"),
    interpretedBy: invoiceScanEngineEnum("interpreted_by"),
    interpretedAt: timestamp("interpreted_at", { withTimezone: true }),
    // The AI call's reservation and its latest failure as Swedish text (step
    // 3 of the spec; here so it needs no migration of its own).
    aiStartedAt: timestamp("ai_started_at", { withTimezone: true }),
    aiError: varchar("ai_error", { length: 200 }),
    // The card's button sets it at upload; the inbox when applied.
    purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrders.id, { onDelete: "restrict" }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    appliedBy: uuid("applied_by").references(() => users.id, { onDelete: "set null" }),
    emailMessageId: varchar("email_message_id", { length: 998 }),
    emailAttachmentIndex: integer("email_attachment_index"),
    emailFrom: varchar("email_from", { length: 320 }),
    emailSubject: varchar("email_subject", { length: 998 }),
    emailReceivedAt: timestamp("email_received_at", { withTimezone: true }),
    rejectedReason: varchar("rejected_reason", { length: 200 }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectedBy: uuid("rejected_by").references(() => users.id, { onDelete: "set null" }),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The e-mail job is idempotent: one confirmation per (message, attachment).
    uniqueIndex("supplier_order_confirmations_email_attachment")
      .on(table.emailMessageId, table.emailAttachmentIndex)
      .where(sql`${table.emailMessageId} IS NOT NULL`),
    // The same file twice is refused unless the earlier one was rejected.
    uniqueIndex("supplier_order_confirmations_sha256_live").on(table.sha256).where(sql`${table.status} <> 'rejected'`),
    index("idx_supplier_order_confirmations_status_created").on(table.status, table.createdAt),
    index("idx_supplier_order_confirmations_purchase_order").on(table.purchaseOrderId),
    check(
      "supplier_order_confirmations_applied",
      sql`(${table.status} = 'applied') = (${table.appliedAt} IS NOT NULL) AND (${table.status} <> 'applied' OR ${table.purchaseOrderId} IS NOT NULL)`
    ),
    check("supplier_order_confirmations_rejected_at", sql`${table.status} <> 'rejected' OR ${table.rejectedAt} IS NOT NULL`),
  ]
);

// The order confirmations' own e-mail box (step 4): one row per letter read,
// as invoice_scan_mail_log.
export const orderConfirmationMailLog = pgTable(
  "order_confirmation_mail_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    messageId: varchar("message_id", { length: 998 }),
    emailFrom: varchar("email_from", { length: 320 }),
    emailSubject: varchar("email_subject", { length: 998 }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    outcome: invoiceScanMailOutcomeEnum("outcome").notNull(),
    detail: text("detail"),
    confirmationIds: uuid("confirmation_ids").array().notNull().default(sql`'{}'::uuid[]`),
  },
  (table) => [index("idx_order_confirmation_mail_log_run_at").on(table.runAt.desc())]
);
