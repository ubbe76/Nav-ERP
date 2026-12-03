import { sql } from "drizzle-orm";
import { boolean, check, index, jsonb, numeric, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// No imports from the other schema modules: articles.material_id references
// this table, so material.ts must not reach article.ts back (the supplier
// densities, which need suppliers, live in material-supplier-density.ts).

// Material och densitet (2026-12-02): the materials register with two
// densities in kg/dm³ — physical_density (fysisk densitet, the real one) and
// trade_density (handelsdensitet, the steel trade's convention for the
// theoretical weight it prices by). Rows come from Navs materiallista
// (library_id = the list entry's id, the import's upsert key; null = a
// material created by hand) or are created in Nav. edited_fields lists the
// fields a user has changed: the import never writes them again.
// Navs materiallista (migration 0244) replaced FreeCAD's material library;
// library_id was freecad_uuid, and the list reuses a card's UUID for each
// material it took over, so those rows follow the list.

// Andra beteckningar (2026-12-03): one of the material's names in another
// country's standard — { standard: "AISI", designation: "304" } for
// X5CrNi18-10. Validated by materialDesignationsSchema in @navet/shared.
export type MaterialDesignationColumn = { standard: string; designation: string };

export const materials = pgTable(
  "materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 100 }).notNull(),
    // Werkstoffnummer / EN number (1.4301), as written.
    materialNumber: varchar("material_number", { length: 20 }),
    standardCode: varchar("standard_code", { length: 50 }),
    // The list's kind (Konstruktionsstål, Austenitiskt rostfritt …) — the
    // import's alone; null on an own material.
    kindOfMaterial: varchar("kind_of_material", { length: 100 }),
    // The list's category (Stål, Aluminium …) or the user's own grouping.
    category: varchar("category", { length: 50 }),
    physicalDensity: numeric("physical_density", { precision: 8, scale: 4 }),
    tradeDensity: numeric("trade_density", { precision: 8, scale: 4 }),
    // Andra beteckningar (migration 0243), in the user's order: AISI 304,
    // SS 2333 … The list's come with Hämta Navs materiallista
    // (data/material-library.ts) until a user changes them.
    designations: jsonb("designations").$type<MaterialDesignationColumn[]>().notNull().default(sql`'[]'::jsonb`),
    libraryId: uuid("library_id").unique(),
    editedFields: text("edited_fields").array().notNull().default(sql`'{}'::text[]`),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("materials_physical_density_positive", sql`${table.physicalDensity} IS NULL OR ${table.physicalDensity} > 0`),
    check("materials_trade_density_positive", sql`${table.tradeDensity} IS NULL OR ${table.tradeDensity} > 0`),
    check("materials_designations_array", sql`jsonb_typeof(${table.designations}) = 'array'`),
    index("idx_materials_name").on(table.name),
  ]
);
