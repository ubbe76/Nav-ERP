import { and, asc, count, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { articles, materials, materialSupplierDensities, suppliers, units, type Db, type Tx } from "@navet/db";
import {
  ilikePattern,
  MATERIAL_EDITABLE_FIELDS,
  round4,
  type ListMaterialsQuery,
  type MaterialDesignation,
  type MaterialEditableField,
} from "@navet/shared";
import { listSortOrder } from "../../system/repository/list-sort.js";
import type { MaterialLibraryEntry } from "../service/material-library.js";

// Material och densitet (2026-12-02). Two writers touch a material from Navs
// materiallista: the user (PATCH) and the import (Hämta Navs materiallista).
// Both lock the row FOR UPDATE, so a PATCH that marks a field as edited and
// an import that would write it are ordered — the import reads
// edited_fields under the lock and never writes a field listed there.

export type MaterialRow = typeof materials.$inferSelect;
export type MaterialListRow = MaterialRow & { supplierCount: number; articleCount: number };

// The delete's outcome (removeMaterial).
export type MaterialRemoval =
  | { kind: "not-found" }
  | { kind: "in-use"; articleCount: number }
  | { kind: "replacement-invalid"; reason: "same" | "unknown" }
  | { kind: "deleted"; row: MaterialRow; replacement: MaterialRow | null; moved: number };

export interface SupplierDensityRow {
  supplierId: string;
  supplierNumber: string;
  supplierName: string;
  tradeDensity: string;
}

// The import's values for one list entry (the handelsdensitet from Nav's
// rules, trade-density-rules.ts).
export interface LibraryMaterialValues {
  entry: MaterialLibraryEntry;
  tradeDensity: number | null;
}

// What Hämta Navs materiallista did. removed/released name the rows from an
// earlier list (FreeCAD's library before 0244) that this one does not have.
export interface LibraryImportOutcome {
  created: number;
  updated: number;
  unchanged: number;
  keptEdited: number;
  removed: string[];
  released: string[];
}

type FieldValue = string | number | null | undefined | readonly MaterialDesignation[];

export type LibraryEntryValues = {
  [F in MaterialEditableField]: F extends "designations" ? MaterialDesignation[] : string | number | null;
};

// The list entry's value per editable field — what Hämta Navs materiallista
// writes and Återställ writes back (one rule for both).
export function libraryEntryValues({ entry, tradeDensity }: LibraryMaterialValues): LibraryEntryValues {
  return {
    name: entry.name,
    materialNumber: entry.materialNumber,
    standardCode: entry.standardCode,
    designations: entry.designations.map((d) => ({ standard: d.standard, designation: d.designation })),
    category: entry.category,
    physicalDensity: entry.physicalDensity,
    tradeDensity,
  };
}

const DENSITY_FIELDS = new Set<string>(["physicalDensity", "tradeDensity"]);

// The list as the column stores it: { standard, designation } in order.
function designationsColumn(value: FieldValue): MaterialDesignation[] {
  return Array.isArray(value) ? value.map((d: MaterialDesignation) => ({ standard: d.standard, designation: d.designation })) : [];
}

// Equality as the column stores it: densities in four decimals, the
// designations in order and as written, text as is.
function sameValue(field: string, a: FieldValue, b: FieldValue): boolean {
  if (field === "designations") return JSON.stringify(designationsColumn(a)) === JSON.stringify(designationsColumn(b));
  const left = a ?? null;
  const right = b ?? null;
  if (left === null || right === null) return left === right;
  if (DENSITY_FIELDS.has(field)) return round4(Number(left)) === round4(Number(right));
  return String(left) === String(right);
}

function densityColumn(value: number | null | undefined): string | null | undefined {
  return value === undefined ? undefined : value === null ? null : String(round4(value));
}

// One editable field's value into the row's columns (PATCH, the import and
// Återställ write the same way).
function setField(set: Partial<typeof materials.$inferInsert>, field: MaterialEditableField, value: FieldValue): void {
  if (field === "designations") set.designations = designationsColumn(value);
  else if (field === "physicalDensity" || field === "tradeDensity") set[field] = densityColumn(value == null ? null : Number(value));
  else if (field === "name") set.name = String(value);
  else set[field] = value == null ? null : String(value);
}

// Andra beteckningar in the search: "SS 2333", "2333" and "SS2333" all find
// the material (qualified — the list selects without a join).
function designationSearchSql(pattern: string): SQL {
  return sql`exists (select 1 from jsonb_array_elements("materials"."designations") d
    where ((d->>'standard') || ' ' || (d->>'designation')) ilike ${pattern}
       or ((d->>'standard') || (d->>'designation')) ilike ${pattern})`;
}

// The supplier densities and the articles (0242) per material. Written out
// qualified — drizzle does not qualify the columns of a select without a
// join, so `id` would have been the article's own.
const supplierCountSql = sql<number>`(select count(*)::int from material_supplier_densities d where d.material_id = "materials"."id")`;
const articleCountSql = sql<number>`(select count(*)::int from articles a where a.material_id = "materials"."id")`;

export function createMaterialRepository(db: Db) {
  function listWhere(query: ListMaterialsQuery): SQL | undefined {
    const conditions: (SQL | undefined)[] = [];
    if (query.search) {
      const pattern = ilikePattern(query.search);
      conditions.push(
        or(
          ilike(materials.name, pattern),
          ilike(materials.materialNumber, pattern),
          ilike(materials.standardCode, pattern),
          ilike(materials.category, pattern),
          ilike(materials.kindOfMaterial, pattern),
          designationSearchSql(pattern)
        )
      );
    }
    if (query.category) conditions.push(eq(materials.category, query.category));
    if (query.source === "library") conditions.push(isNotNull(materials.libraryId));
    if (query.source === "own") conditions.push(isNull(materials.libraryId));
    if (!query.includeInactive) conditions.push(eq(materials.active, true));
    return and(...conditions);
  }

  async function supplierDensities(dbc: Db | Tx, materialId: string): Promise<SupplierDensityRow[]> {
    return dbc
      .select({
        supplierId: materialSupplierDensities.supplierId,
        supplierNumber: suppliers.supplierNumber,
        supplierName: suppliers.name,
        tradeDensity: materialSupplierDensities.tradeDensity,
      })
      .from(materialSupplierDensities)
      .innerJoin(suppliers, eq(suppliers.id, materialSupplierDensities.supplierId))
      .where(eq(materialSupplierDensities.materialId, materialId))
      .orderBy(asc(suppliers.name), asc(suppliers.supplierNumber));
  }

  return {
    async list(query: ListMaterialsQuery): Promise<{ rows: MaterialListRow[]; total: number }> {
      const where = listWhere(query);
      const order = listSortOrder(
        query.sort,
        {
          name: materials.name,
          materialNumber: materials.materialNumber,
          category: materials.category,
          physicalDensity: materials.physicalDensity,
          tradeDensity: materials.tradeDensity,
        },
        [sql`${materials.category} asc nulls last`, asc(materials.name)],
        materials.id
      );
      const [rows, [totalRow]] = await Promise.all([
        db
          .select({ material: materials, supplierCount: supplierCountSql, articleCount: articleCountSql })
          .from(materials)
          .where(where)
          .orderBy(...order)
          .limit(query.limit)
          .offset(query.offset),
        db.select({ total: count() }).from(materials).where(where),
      ]);
      return {
        rows: rows.map((r) => ({ ...r.material, supplierCount: Number(r.supplierCount), articleCount: Number(r.articleCount) })),
        total: totalRow?.total ?? 0,
      };
    },

    async findById(id: string): Promise<{ material: MaterialListRow; supplierDensities: SupplierDensityRow[] } | null> {
      const [row] = await db
        .select({ material: materials, supplierCount: supplierCountSql, articleCount: articleCountSql })
        .from(materials)
        .where(eq(materials.id, id));
      if (!row) return null;
      return {
        material: { ...row.material, supplierCount: Number(row.supplierCount), articleCount: Number(row.articleCount) },
        supplierDensities: await supplierDensities(db, id),
      };
    },

    async create(values: {
      name: string;
      materialNumber?: string | null;
      standardCode?: string | null;
      designations?: MaterialDesignation[];
      category?: string | null;
      physicalDensity?: number | null;
      tradeDensity?: number | null;
      active?: boolean;
    }): Promise<MaterialRow> {
      const [row] = await db
        .insert(materials)
        .values({
          name: values.name,
          materialNumber: values.materialNumber ?? null,
          standardCode: values.standardCode ?? null,
          designations: designationsColumn(values.designations),
          category: values.category ?? null,
          physicalDensity: densityColumn(values.physicalDensity ?? null),
          tradeDensity: densityColumn(values.tradeDensity ?? null),
          active: values.active ?? true,
        })
        .returning();
      return row!;
    },

    // The patch's fields that differ from the row are written; on a material
    // from the list each such editable field joins edited_fields (the import
    // keeps its hands off it from then on). Null when the material does not
    // exist.
    async update(
      id: string,
      patch: Partial<Record<MaterialEditableField, FieldValue>> & { active?: boolean }
    ): Promise<{ before: MaterialRow; after: MaterialRow; changed: string[] } | null> {
      return db.transaction(async (tx) => {
        const [existing] = await tx.select().from(materials).where(eq(materials.id, id)).for("update");
        if (!existing) return null;
        const changedFields = MATERIAL_EDITABLE_FIELDS.filter(
          (field) => patch[field] !== undefined && !sameValue(field, existing[field], patch[field])
        );
        const activeChanged = patch.active !== undefined && patch.active !== existing.active;
        if (changedFields.length === 0 && !activeChanged) return { before: existing, after: existing, changed: [] };
        const set: Partial<typeof materials.$inferInsert> = { updatedAt: new Date() };
        for (const field of changedFields) setField(set, field, patch[field]);
        if (activeChanged) set.active = patch.active;
        if (existing.libraryId && changedFields.length > 0) {
          set.editedFields = [...new Set([...existing.editedFields, ...changedFields])].sort();
        }
        const [after] = await tx.update(materials).set(set).where(eq(materials.id, id)).returning();
        return { before: existing, after: after!, changed: [...changedFields, ...(activeChanged ? ["active"] : [])] };
      });
    },

    // Återställ: each listed field gets the list's value (written only where
    // it differs) and leaves edited_fields — the next import keeps it in step
    // with the list again. The row is locked FOR UPDATE like PATCH and the
    // import, so a PATCH that marks the field again is ordered with it.
    // "not-in-library" = an own material (or a different entry under the
    // lock); null = no such material.
    async resetToLibrary(
      id: string,
      libraryId: string,
      values: Record<MaterialEditableField, FieldValue>,
      fields: readonly MaterialEditableField[]
    ): Promise<{ before: MaterialRow; after: MaterialRow; changed: string[] } | "not-in-library" | null> {
      return db.transaction(async (tx) => {
        const [existing] = await tx.select().from(materials).where(eq(materials.id, id)).for("update");
        if (!existing) return null;
        if (existing.libraryId !== libraryId) return "not-in-library";
        const set: Partial<typeof materials.$inferInsert> = {};
        const changed: string[] = [];
        for (const field of fields) {
          if (sameValue(field, existing[field], values[field])) continue;
          setField(set, field, values[field]);
          changed.push(field);
        }
        const editedFields = existing.editedFields.filter((field) => !fields.includes(field as MaterialEditableField));
        if (editedFields.length !== existing.editedFields.length) set.editedFields = editedFields;
        if (Object.keys(set).length === 0) return { before: existing, after: existing, changed };
        const [after] = await tx
          .update(materials)
          .set({ ...set, updatedAt: new Date() })
          .where(eq(materials.id, id))
          .returning();
        return { before: existing, after: after!, changed };
      });
    },

    // Delete, moving the articles made of the material to `replacementId`
    // first — one transaction. Both materials are locked FOR UPDATE in id
    // order (two crossing deletes A → B and B → A wait for each other instead
    // of deadlocking; the second finds its replacement gone). An article
    // being given the material holds it FOR KEY SHARE (the FK check) until it
    // commits, so the lock waits for it and the count/move below sees it; one
    // that comes after the lock waits and then fails on the FK (the article
    // service makes that the unknown-material 400).
    async remove(id: string, replacementId: string | null): Promise<MaterialRemoval> {
      if (replacementId === id) return { kind: "replacement-invalid", reason: "same" };
      return db.transaction(async (tx) => {
        const ids = replacementId ? [id, replacementId] : [id];
        const locked = await tx.select().from(materials).where(inArray(materials.id, ids)).orderBy(asc(materials.id)).for("update");
        const row = locked.find((m) => m.id === id);
        if (!row) return { kind: "not-found" };
        const replacement = replacementId ? (locked.find((m) => m.id === replacementId) ?? null) : null;
        if (replacementId && !replacement) return { kind: "replacement-invalid", reason: "unknown" };
        let moved = 0;
        if (replacement) {
          const movedRows = await tx
            .update(articles)
            .set({ materialId: replacement.id })
            .where(eq(articles.materialId, id))
            .returning({ id: articles.id });
          moved = movedRows.length;
        } else {
          const [used] = await tx.select({ n: count() }).from(articles).where(eq(articles.materialId, id));
          if ((used?.n ?? 0) > 0) return { kind: "in-use", articleCount: used!.n };
        }
        await tx.delete(materials).where(eq(materials.id, id));
        return { kind: "deleted", row, replacement, moved };
      });
    },

    // Leverantörens handelsdensitet: upsert for one (material, supplier).
    // "material" / "supplier" = that one does not exist.
    async setSupplierDensity(
      materialId: string,
      supplierId: string,
      tradeDensity: number
    ): Promise<{ material: MaterialRow; supplier: { supplierNumber: string; name: string }; before: string | null; after: string } | "material" | "supplier"> {
      return db.transaction(async (tx) => {
        const [material] = await tx.select().from(materials).where(eq(materials.id, materialId)).for("key share");
        if (!material) return "material";
        const [supplier] = await tx
          .select({ supplierNumber: suppliers.supplierNumber, name: suppliers.name })
          .from(suppliers)
          .where(eq(suppliers.id, supplierId))
          .for("key share");
        if (!supplier) return "supplier";
        const [current] = await tx
          .select({ tradeDensity: materialSupplierDensities.tradeDensity })
          .from(materialSupplierDensities)
          .where(and(eq(materialSupplierDensities.materialId, materialId), eq(materialSupplierDensities.supplierId, supplierId)))
          .for("update");
        const value = densityColumn(tradeDensity)!;
        if (current && sameValue("tradeDensity", current.tradeDensity, value)) {
          return { material, supplier, before: current.tradeDensity, after: current.tradeDensity };
        }
        const [row] = await tx
          .insert(materialSupplierDensities)
          .values({ materialId, supplierId, tradeDensity: value })
          .onConflictDoUpdate({
            target: [materialSupplierDensities.materialId, materialSupplierDensities.supplierId],
            set: { tradeDensity: value, updatedAt: sql`now()` },
          })
          .returning({ tradeDensity: materialSupplierDensities.tradeDensity });
        return { material, supplier, before: current?.tradeDensity ?? null, after: row!.tradeDensity };
      });
    },

    async removeSupplierDensity(
      materialId: string,
      supplierId: string
    ): Promise<{ material: MaterialRow; supplier: { supplierNumber: string; name: string }; before: string } | null> {
      return db.transaction(async (tx) => {
        const [removed] = await tx
          .delete(materialSupplierDensities)
          .where(and(eq(materialSupplierDensities.materialId, materialId), eq(materialSupplierDensities.supplierId, supplierId)))
          .returning({ tradeDensity: materialSupplierDensities.tradeDensity });
        if (!removed) return null;
        const [material] = await tx.select().from(materials).where(eq(materials.id, materialId));
        const [supplier] = await tx
          .select({ supplierNumber: suppliers.supplierNumber, name: suppliers.name })
          .from(suppliers)
          .where(eq(suppliers.id, supplierId));
        return { material: material!, supplier: supplier!, before: removed.tradeDensity };
      });
    },

    // The densities the lookup needs; null = no such material.
    async densitySource(
      materialId: string,
      supplierId: string | undefined
    ): Promise<{ physicalDensity: string | null; tradeDensity: string | null; supplierTradeDensity: string | null } | null> {
      const [material] = await db
        .select({ physicalDensity: materials.physicalDensity, tradeDensity: materials.tradeDensity })
        .from(materials)
        .where(eq(materials.id, materialId));
      if (!material) return null;
      let supplierTradeDensity: string | null = null;
      if (supplierId) {
        const [row] = await db
          .select({ tradeDensity: materialSupplierDensities.tradeDensity })
          .from(materialSupplierDensities)
          .where(and(eq(materialSupplierDensities.materialId, materialId), eq(materialSupplierDensities.supplierId, supplierId)));
        supplierTradeDensity = row?.tradeDensity ?? null;
      }
      return { ...material, supplierTradeDensity };
    },

    // Inköpsraden i kg: what articleTradeWeight needs per article — the form,
    // Vikt per meter, the base unit and the densities in the lookup's order
    // (the supplier's own handelsdensitet for this supplier, the material's,
    // the physical). Articles without a form are left out.
    async tradeWeightSources(
      articleIds: readonly string[],
      supplierId: string | null
    ): Promise<
      {
        articleId: string;
        profile: unknown;
        weightPerMeter: string | null;
        baseUnitCode: string;
        physicalDensity: string | null;
        tradeDensity: string | null;
        supplierTradeDensity: string | null;
      }[]
    > {
      if (articleIds.length === 0) return [];
      return db
        .select({
          articleId: articles.id,
          profile: articles.profile,
          weightPerMeter: articles.weightPerMeter,
          baseUnitCode: units.code,
          physicalDensity: materials.physicalDensity,
          tradeDensity: materials.tradeDensity,
          supplierTradeDensity: materialSupplierDensities.tradeDensity,
        })
        .from(articles)
        .innerJoin(units, eq(units.id, articles.unitId))
        .leftJoin(materials, eq(materials.id, articles.materialId))
        .leftJoin(
          materialSupplierDensities,
          and(
            eq(materialSupplierDensities.materialId, articles.materialId),
            supplierId ? eq(materialSupplierDensities.supplierId, supplierId) : sql`false`
          )
        )
        .where(and(inArray(articles.id, [...articleIds]), isNotNull(articles.profile)));
    },

    // Hämta Navs materiallista: upsert on the entry's id in ONE transaction
    // under an advisory lock (two clicks run one after the other). A new
    // entry is inserted; an existing row gets the list's value for every
    // field no user has changed, and only fields that differ are written — a
    // second run on the same list writes nothing. kind_of_material is the
    // import's alone. A material from the list a user deleted comes back on
    // the next run (deactivate it to hide it).
    //
    // A row whose entry the list does not have (FreeCAD's cards before 0244,
    // or an entry dropped later) is removed when nothing uses it — no
    // article, no supplier density — and no one has changed it; otherwise it
    // becomes an own material (library_id, edited_fields and the kind
    // cleared). Every row with a library_id is locked FOR UPDATE (id order)
    // before the uses are counted in a later statement: an article or a
    // supplier density being given the material holds it FOR KEY SHARE until
    // it commits, so the count sees it, and one that comes later waits.
    async importLibrary(entries: readonly LibraryMaterialValues[]): Promise<LibraryImportOutcome> {
      return db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('materials_library_import'))`);
        const existing = await tx.select().from(materials).where(isNotNull(materials.libraryId)).orderBy(asc(materials.id)).for("update");
        const byLibraryId = new Map(existing.map((row) => [row.libraryId!, row]));
        const entryIds = new Set(entries.map((values) => values.entry.id));
        const outcome: LibraryImportOutcome = { created: 0, updated: 0, unchanged: 0, keptEdited: 0, removed: [], released: [] };
        const inserts: (typeof materials.$inferInsert)[] = [];
        for (const values of entries) {
          const { entry } = values;
          const desired: Record<MaterialEditableField, FieldValue> = libraryEntryValues(values);
          const row = byLibraryId.get(entry.id);
          if (!row) {
            inserts.push({
              name: entry.name,
              materialNumber: entry.materialNumber,
              standardCode: entry.standardCode,
              designations: designationsColumn(desired.designations),
              kindOfMaterial: entry.kind,
              category: entry.category,
              physicalDensity: densityColumn(entry.physicalDensity),
              tradeDensity: densityColumn(values.tradeDensity),
              libraryId: entry.id,
            });
            continue;
          }
          const edited = new Set(row.editedFields);
          const set: Partial<typeof materials.$inferInsert> = {};
          let keptEdited = false;
          for (const field of MATERIAL_EDITABLE_FIELDS) {
            if (sameValue(field, row[field], desired[field])) continue;
            if (edited.has(field)) {
              keptEdited = true;
              continue;
            }
            setField(set, field, desired[field]);
          }
          if (!sameValue("kindOfMaterial", row.kindOfMaterial, entry.kind)) set.kindOfMaterial = entry.kind;
          if (keptEdited) outcome.keptEdited += 1;
          if (Object.keys(set).length === 0) {
            outcome.unchanged += 1;
            continue;
          }
          await tx
            .update(materials)
            .set({ ...set, updatedAt: new Date() })
            .where(eq(materials.id, row.id));
          outcome.updated += 1;
        }

        const leftovers = existing.filter((row) => !entryIds.has(row.libraryId!));
        if (leftovers.length > 0) {
          const ids = leftovers.map((row) => row.id);
          const used = new Set<string>();
          const articleUses = await tx.selectDistinct({ id: articles.materialId }).from(articles).where(inArray(articles.materialId, ids));
          const supplierUses = await tx
            .selectDistinct({ id: materialSupplierDensities.materialId })
            .from(materialSupplierDensities)
            .where(inArray(materialSupplierDensities.materialId, ids));
          for (const use of [...articleUses, ...supplierUses]) if (use.id) used.add(use.id);
          const removable = leftovers.filter((row) => row.editedFields.length === 0 && !used.has(row.id));
          const kept = leftovers.filter((row) => !removable.includes(row));
          if (removable.length > 0) {
            await tx.delete(materials).where(inArray(materials.id, removable.map((row) => row.id)));
          }
          if (kept.length > 0) {
            await tx
              .update(materials)
              .set({ libraryId: null, editedFields: [], kindOfMaterial: null, updatedAt: new Date() })
              .where(inArray(materials.id, kept.map((row) => row.id)));
          }
          outcome.removed = removable.map((row) => row.name).sort((a, b) => a.localeCompare(b, "sv"));
          outcome.released = kept.map((row) => row.name).sort((a, b) => a.localeCompare(b, "sv"));
        }

        if (inserts.length > 0) {
          await tx.insert(materials).values(inserts);
          outcome.created = inserts.length;
        }
        return outcome;
      });
    },
  };
}

export type MaterialRepository = ReturnType<typeof createMaterialRepository>;
