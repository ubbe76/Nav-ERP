import { sql } from "drizzle-orm";
import { check, index, numeric, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { materials } from "./material";
import { suppliers } from "./purchase";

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
