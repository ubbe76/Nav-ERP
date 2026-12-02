-- Material och form på artikeln (2026-12-02): articles.material_id (restrict —
-- deleting a material moves its articles to a replacement first) and
-- articles.profile (the form and its dimensions in mm as jsonb, validated by
-- articleProfileSchema in @navet/shared). The weights are derived when read.
ALTER TABLE "articles" ADD COLUMN "material_id" uuid;--> statement-breakpoint
ALTER TABLE "articles" ADD COLUMN "profile" jsonb;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_articles_material" ON "articles" USING btree ("material_id");--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_profile_object" CHECK ("articles"."profile" IS NULL OR jsonb_typeof("articles"."profile") = 'object');