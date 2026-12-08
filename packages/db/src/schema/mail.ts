import { boolean, index, pgEnum, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./auth";

// Which business document an email carried. "test" rows come from the
// "Skicka testmejl" button on /system/installningar and have no documentId.
// A "payment_reminder" (B3) carries the invoice's OWN id as documentId — the
// reminder is not a document of its own, it is an event on the invoice, so
// the invoice card's send history shows invoice and reminder emails together.
// "alert_digest" is the daily aviseringar sammanställning (migration 0134):
// no documentId, and never resent — the content would be stale.
// "deviation" is the reklamationsrapport of an avvikelse (migration 0153).
export const emailDocumentTypeEnum = pgEnum("email_document_type", [
  "inquiry",
  "purchase_order",
  "quote",
  "order_confirmation",
  "invoice",
  "payment_reminder",
  "test",
  "alert_digest",
  "deviation",
  // Påminnelse till leverantören (0247): against the purchase order's id.
  "purchase_order_confirmation_reminder",
  "purchase_order_delivery_reminder",
]);

export const emailStatusEnum = pgEnum("email_status", ["sent", "failed"]);

// Append-only outbound email log. Every SMTP attempt gets a row — successful
// or not — so users can audit what actually reached customers/suppliers and
// retry failures from /system/e-postlogg.
export const emailLog = pgTable("email_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  documentType: emailDocumentTypeEnum("document_type").notNull(),
  documentId: uuid("document_id"),
  recipient: varchar("recipient", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 255 }).notNull(),
  // Body text as sent — lets "Skicka om" resend a failed email faithfully.
  message: text("message").notNull().default(""),
  // Whether article drawings were attached — reused on resend.
  attachDrawings: boolean("attach_drawings").notNull().default(false),
  // Visa tilläggspriser as sent (quote/order confirmation only; null = not
  // applicable) — reused on resend (configurator 4b).
  showConfigurationPrices: boolean("show_configuration_prices"),
  // Avvikelser (migration 0153): the reklamationsrapport was sent with
  // Orsaksanalys/Åtgärd/Beslut — reused on resend. Null = not applicable.
  includeDetails: boolean("include_details"),
  // Kopia (migration 0217): the cc addresses as sent (inquiry / purchase
  // order) — reused on resend. Empty = no copy.
  cc: text("cc")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  // E-postsignatur (migration 0219): the user the mail was sent as — whose
  // signature it carried; Skicka om signs with the same user's. Null = no
  // user behind it (test mail, the digest) or sent before 0219.
  senderId: uuid("sender_id").references(() => users.id, { onDelete: "set null" }),
  status: emailStatusEnum("status").notNull(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  // A document's mails, newest first: the cards' history and the IO list's
  // Påmind (the latest reminder per order, read per row) — 0247.
  index("email_log_document_idx").on(table.documentId, table.createdAt),
]);
