import { z } from "zod";
import { listQuerySchema, sortParam, statusListParam } from "./list.js";

// Outbound email — documents are always sent as PDF attachments; the body is
// a short plain-text message the user can edit in the send dialog.
// payment_reminder (B3) logs against the INVOICE's id — the reminder is an
// event on the invoice, not a document of its own. alert_digest is the daily
// aviseringar sammanställning — no documentId, and never resent. deviation
// is an avvikelse's reklamationsrapport (Kvalitet).
export const emailDocumentTypes = [
  "inquiry",
  "purchase_order",
  "quote",
  "order_confirmation",
  "invoice",
  "payment_reminder",
  "test",
  "alert_digest",
  "deviation",
  // Påminnelse till leverantören (2026-12-08): logged against the purchase
  // order's id, one type per kind so Påmind can be read from the log.
  "purchase_order_confirmation_reminder",
  "purchase_order_delivery_reminder",
] as const;
export type EmailDocumentType = (typeof emailDocumentTypes)[number];

// The list query derives this from documentId rather than storing it: old
// "invoice" rows (pre-C1, stamped before real invoices existed) point at a
// sales order id, so the Dokument column can't just trust documentType —
// it needs to know which card the id actually belongs to. Every other
// documentType passes straight through since its id never had this
// ambiguity.
export const emailLinkKinds = [...emailDocumentTypes, "sales_order"] as const;
export type EmailLinkKind = (typeof emailLinkKinds)[number];

export const emailStatuses = ["sent", "failed"] as const;
export type EmailStatus = (typeof emailStatuses)[number];

export const sendDocumentEmailSchema = z.object({
  to: z.string().trim().email().max(255),
  subject: z.string().trim().min(1).max(255),
  message: z.string().trim().max(5000).default(""),
  // Attach the drawings (article files) of every article on the order.
  attachDrawings: z.boolean().default(false),
});
export type SendDocumentEmailInput = z.infer<typeof sendDocumentEmailSchema>;

// Kopia (inquiry / purchase order): extra recipients on the supplier's
// documents — the supplier's contacts or typed addresses. Sent as Cc and
// logged so Skicka om sends the same copy.
export const MAX_EMAIL_CC = 10;
export const emailCcSchema = z.array(z.string().trim().email().max(255)).max(MAX_EMAIL_CC).default([]);
export const sendSupplierDocumentEmailSchema = sendDocumentEmailSchema.extend({ cc: emailCcSchema });
export type SendSupplierDocumentEmailInput = z.infer<typeof sendSupplierDocumentEmailSchema>;

// The purchase order's send: Mottagare omitted = the supplier's E-post för
// inköpsorder, else its huvudkontakt's address, else the supplier's E-post
// (400 purchase-order-recipient-missing when there is none).
export const sendPurchaseOrderEmailSchema = sendSupplierDocumentEmailSchema.extend({
  to: z.string().trim().email().max(255).optional(),
});
export type SendPurchaseOrderEmailInput = z.infer<typeof sendPurchaseOrderEmailSchema>;

// Påminnelse till leverantören (2026-12-08): om ordererkännande (a Skickad
// order) or leverans (an open order with rows left to receive). Mottagare
// omitted = the purchase order's recipient; Ämne and Meddelande omitted (both)
// = the sender's own template for the kind, filled in by the server — the
// list's Påminn om … sends that way. {rader} in the message becomes the rows
// left to deliver.
export const PURCHASE_REMINDER_KINDS = ["confirmation", "delivery"] as const;
export type PurchaseReminderKind = (typeof PURCHASE_REMINDER_KINDS)[number];
export const sendPurchaseReminderSchema = z
  .object({
    kind: z.enum(PURCHASE_REMINDER_KINDS),
    to: z.string().trim().email().max(255).optional(),
    cc: emailCcSchema,
    subject: z.string().trim().min(1).max(255).optional(),
    message: z.string().trim().max(5000).optional(),
  })
  // Not strict, like the other sends: the shared send form also posts
  // attachDrawings (a reminder never attaches drawings).
  .refine((v) => (v.subject === undefined) === (v.message === undefined), {
    message: "Ämne och meddelande skickas tillsammans",
    path: ["message"],
  });
export type SendPurchaseReminderInput = z.infer<typeof sendPurchaseReminderSchema>;
// The e-mail log's type per kind.
export const PURCHASE_REMINDER_DOCUMENT_TYPES = {
  confirmation: "purchase_order_confirmation_reminder",
  delivery: "purchase_order_delivery_reminder",
} as const satisfies Record<PurchaseReminderKind, EmailDocumentType>;

// Sales orders carry two printable documents: the quote and the order
// confirmation. Sending the confirmation is what confirms the quote.
export const salesEmailVariants = ["quote", "confirmation"] as const;
export const sendSalesOrderEmailSchema = sendDocumentEmailSchema.extend({
  variant: z.enum(salesEmailVariants),
  // Visa tilläggspriser on the attached PDF; omitted ⇒ the customer's setting.
  showConfigurationPrices: z.boolean().optional(),
});
export type SendSalesOrderEmailInput = z.infer<typeof sendSalesOrderEmailSchema>;

export const sendTestEmailSchema = z.object({
  to: z.string().trim().email().max(255),
});
export type SendTestEmailInput = z.infer<typeof sendTestEmailSchema>;

// documentType/documentId let the document cards show their own send history.
export const listEmailLogQuerySchema = listQuerySchema.extend({
  status: statusListParam(emailStatuses),
  documentType: z.enum(emailDocumentTypes).optional(),
  documentId: z.string().uuid().optional(),
  // Sortering (sortParam): the E-postlogg columns.
  sort: sortParam(["createdAt", "documentType", "recipient", "subject", "status"]),
});
export type ListEmailLogQuery = z.infer<typeof listEmailLogQuerySchema>;
