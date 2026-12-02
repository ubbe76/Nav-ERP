import { sql } from "drizzle-orm";
import { boolean, check, index, numeric, pgTable, primaryKey, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { suppliers } from "./purchase";

// Material och densitet (2026-12-02): the materials register with two
// densities in kg/dm³ — physical_density (fysisk densitet, the real one) and
// trade_density (handelsdensitet, the steel trade's convention for the
// theoretical weight it prices by). Rows come from FreeCAD's material cards
// (freecad_uuid = the card's UUID, the import's upsert key; null = a material
// created by hand) or are created in Nav. edited_fields lists the fields a
// user has changed: the FreeCAD import never writes them again.
export const materials = pgTable(
  "materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 100 }).notNull(),
    // Werkstoffnummer / EN number (1.4301), as written.
    materialNumber: varchar("material_number", { length: 20 }),
    standardCode: varchar("standard_code", { length: 50 }),
    // FreeCAD's KindOfMaterial (Mild steel, Stainless steel …) — the import's.
    kindOfMaterial: varchar("kind_of_material", { length: 100 }),
    // FreeCAD's folder (Metal/Steel, Wood …) or the user's own grouping.
    category: varchar("category", { length: 50 }),
    physicalDensity: numeric("physical_density", { precision: 8, scale: 4 }),
    tradeDensity: numeric("trade_density", { precision: 8, scale: 4 }),
    freecadUuid: uuid("freecad_uuid").unique(),
    editedFields: text("edited_fields").array().notNull().default(sql`'{}'::text[]`),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("materials_physical_density_positive", sql`${table.physicalDensity} IS NULL OR ${table.physicalDensity} > 0`),
    check("materials_trade_density_positive", sql`${table.tradeDensity} IS NULL OR ${table.tradeDensity} > 0`),
    index("idx_materials_name").on(table.name),
  ]
);

// Leverantörens handelsdensitet: the supplier's invoice weighs by its own
// figure, which wins over the material's trade_density for that supplier.
export const materialSupplierDensities = pgTable(
  "material_supplier_densities",
  {
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    tradeDensity: numeric("trade_density", { precision: 8, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.materialId, table.supplierId] }),
    index("idx_material_supplier_densities_supplier").on(table.supplierId),
    check("material_supplier_densities_positive", sql`${table.tradeDensity} > 0`),
  ]
);
