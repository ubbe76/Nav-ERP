-- Påminnelse till leverantören (2026-12-08, the user: "Skapa en knapp för att
-- påminna leverantör på inköpsorder om ordererkännande eller leverans"): the
-- reminders are logged in email_log against the purchase order, one type per
-- kind, and the IO list's Påmind reads the latest per order — hence the index
-- (the log had none). The new values are not used here (55P04, see 0120).
ALTER TYPE "public"."email_document_type" ADD VALUE 'purchase_order_confirmation_reminder';--> statement-breakpoint
ALTER TYPE "public"."email_document_type" ADD VALUE 'purchase_order_delivery_reminder';--> statement-breakpoint
CREATE INDEX "email_log_document_idx" ON "email_log" USING btree ("document_id","created_at");
