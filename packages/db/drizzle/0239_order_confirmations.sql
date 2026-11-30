-- Ordererkännanden (2026-11-30, the user: "Kan man tolka ordererkännande från
-- leverantör på samma sätt som fakturor genom att ladda upp det som PDF?"):
-- the supplier's order confirmation, its interpretation and the purchase
-- order it is applied to; the OE- series. Spec
-- private/superpowers/specs/2026-11-30-ordererkannanden-design.md.
CREATE TYPE "public"."order_confirmation_source" AS ENUM('upload', 'card', 'email');--> statement-breakpoint
CREATE TYPE "public"."order_confirmation_status" AS ENUM('new', 'interpreted', 'applied', 'rejected');--> statement-breakpoint
CREATE TABLE "order_confirmation_mail_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"message_id" varchar(998),
	"email_from" varchar(320),
	"email_subject" varchar(998),
	"received_at" timestamp with time zone,
	"outcome" "invoice_scan_mail_outcome" NOT NULL,
	"detail" text,
	"confirmation_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_order_confirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"confirmation_number" varchar(20) NOT NULL,
	"source" "order_confirmation_source" NOT NULL,
	"status" "order_confirmation_status" DEFAULT 'new' NOT NULL,
	"filename" varchar(255) NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"data" "bytea" NOT NULL,
	"has_text_layer" boolean,
	"page_count" integer,
	"result" jsonb,
	"interpreted_by" "invoice_scan_engine",
	"interpreted_at" timestamp with time zone,
	"ai_started_at" timestamp with time zone,
	"ai_error" varchar(200),
	"purchase_order_id" uuid,
	"applied_at" timestamp with time zone,
	"applied_by" uuid,
	"email_message_id" varchar(998),
	"email_attachment_index" integer,
	"email_from" varchar(320),
	"email_subject" varchar(998),
	"email_received_at" timestamp with time zone,
	"rejected_reason" varchar(200),
	"rejected_at" timestamp with time zone,
	"rejected_by" uuid,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_order_confirmations_confirmation_number_unique" UNIQUE("confirmation_number"),
	CONSTRAINT "supplier_order_confirmations_applied" CHECK (("supplier_order_confirmations"."status" = 'applied') = ("supplier_order_confirmations"."applied_at" IS NOT NULL) AND ("supplier_order_confirmations"."status" <> 'applied' OR "supplier_order_confirmations"."purchase_order_id" IS NOT NULL)),
	CONSTRAINT "supplier_order_confirmations_rejected_at" CHECK ("supplier_order_confirmations"."status" <> 'rejected' OR "supplier_order_confirmations"."rejected_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "supplier_order_confirmations" ADD CONSTRAINT "supplier_order_confirmations_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_order_confirmations" ADD CONSTRAINT "supplier_order_confirmations_applied_by_users_id_fk" FOREIGN KEY ("applied_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_order_confirmations" ADD CONSTRAINT "supplier_order_confirmations_rejected_by_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_order_confirmations" ADD CONSTRAINT "supplier_order_confirmations_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_order_confirmation_mail_log_run_at" ON "order_confirmation_mail_log" USING btree ("run_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_order_confirmations_email_attachment" ON "supplier_order_confirmations" USING btree ("email_message_id","email_attachment_index") WHERE "supplier_order_confirmations"."email_message_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_order_confirmations_sha256_live" ON "supplier_order_confirmations" USING btree ("sha256") WHERE "supplier_order_confirmations"."status" <> 'rejected';--> statement-breakpoint
CREATE INDEX "idx_supplier_order_confirmations_status_created" ON "supplier_order_confirmations" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_supplier_order_confirmations_purchase_order" ON "supplier_order_confirmations" USING btree ("purchase_order_id");--> statement-breakpoint
INSERT INTO "number_series" ("key", "prefix", "next_number", "digits") VALUES ('order_confirmation', 'OE-', 1, 0)
  ON CONFLICT ("key") DO NOTHING;
