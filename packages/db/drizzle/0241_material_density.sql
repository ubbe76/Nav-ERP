-- Material och densitet (2026-12-02): the materials register with fysisk
-- densitet and handelsdensitet (kg/dm³), the supplier's own handelsdensitet
-- per material, and Vikt per meter (kg/m) on the article for beams and
-- standard profiles. No backfill — the register starts empty (Hämta från
-- FreeCAD fills it).
CREATE TABLE "material_supplier_densities" (
	"material_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"trade_density" numeric(8, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "material_supplier_densities_material_id_supplier_id_pk" PRIMARY KEY("material_id","supplier_id"),
	CONSTRAINT "material_supplier_densities_positive" CHECK ("material_supplier_densities"."trade_density" > 0)
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"material_number" varchar(20),
	"standard_code" varchar(50),
	"kind_of_material" varchar(100),
	"category" varchar(50),
	"physical_density" numeric(8, 4),
	"trade_density" numeric(8, 4),
	"freecad_uuid" uuid,
	"edited_fields" text[] DEFAULT '{}'::text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "materials_freecad_uuid_unique" UNIQUE("freecad_uuid"),
	CONSTRAINT "materials_physical_density_positive" CHECK ("materials"."physical_density" IS NULL OR "materials"."physical_density" > 0),
	CONSTRAINT "materials_trade_density_positive" CHECK ("materials"."trade_density" IS NULL OR "materials"."trade_density" > 0)
);
--> statement-breakpoint
ALTER TABLE "articles" ADD COLUMN "weight_per_meter" numeric(12, 4);--> statement-breakpoint
ALTER TABLE "material_supplier_densities" ADD CONSTRAINT "material_supplier_densities_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_supplier_densities" ADD CONSTRAINT "material_supplier_densities_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_material_supplier_densities_supplier" ON "material_supplier_densities" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "idx_materials_name" ON "materials" USING btree ("name");