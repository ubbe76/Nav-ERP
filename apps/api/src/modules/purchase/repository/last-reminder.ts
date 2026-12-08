import { sql } from "drizzle-orm";
import type { PurchaseReminderKind } from "@navet/shared";

// Påmind (Påminnelse till leverantören, 2026-12-08, the user's choice): the
// latest reminder SENT to the order's supplier — read from email_log (the
// kind's own type, against the order's id), never stored on the order. THE
// rule for the list's column, its sort and the card. email_log_document_idx
// (0247) serves the per-row lookup. The correlation is spelled out
// ("purchase_orders"."id", as in open-amounts.ts): Drizzle qualifies an
// interpolated column only in a query with joins, and a bare "id" would bind
// to email_log's own. Select FROM purchase_orders unaliased.
export interface LastPurchaseReminder {
  at: string;
  kind: PurchaseReminderKind;
}

const REMINDER_TYPES = sql`('purchase_order_confirmation_reminder', 'purchase_order_delivery_reminder')`;

export const lastReminderSql = sql<LastPurchaseReminder | null>`(
  select json_build_object(
    'at', el.created_at,
    'kind', case el.document_type when 'purchase_order_confirmation_reminder' then 'confirmation' else 'delivery' end
  )
  from email_log el
  where el.document_id = "purchase_orders"."id" and el.document_type in ${REMINDER_TYPES} and el.status = 'sent'
  order by el.created_at desc
  limit 1
)`;

// The same reminder's time, for sorting.
export const lastReminderAtSql = sql`(
  select max(el.created_at) from email_log el
  where el.document_id = "purchase_orders"."id" and el.document_type in ${REMINDER_TYPES} and el.status = 'sent'
)`;
