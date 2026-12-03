import {
  articleTradeWeight,
  MATERIAL_EDITABLE_FIELDS,
  resolveDensity,
  type ArticleTradeWeight,
  type CreateMaterialInput,
  type ListMaterialsQuery,
  type MaterialDensityQuery,
  type MaterialDensityView,
  type MaterialDetailView,
  type MaterialEditableField,
  type MaterialLibraryImportResult,
  type MaterialLibraryValues,
  type MaterialView,
  type ResetMaterialLibraryInput,
  type UpdateMaterialInput,
} from "@navet/shared";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import { MATERIAL_LIBRARY, MATERIAL_LIBRARY_VERSION } from "../data/material-library.js";
import {
  libraryEntryValues,
  type LibraryEntryValues,
  type LibraryMaterialValues,
  type MaterialListRow,
  type MaterialRepository,
  type MaterialRow,
  type SupplierDensityRow,
} from "../repository/material.repository.js";
import type { MaterialLibraryEntry } from "./material-library.js";
import { libraryTradeDensity } from "./trade-density-rules.js";

// Material och densitet (2026-12-02): the register, the supplier's own
// handelsdensitet, the density lookup and Hämta Navs materiallista. Rules in
// .claude/rules/material.md.

export class MaterialNotFoundError extends Error {
  constructor(id: string) {
    super(`Material ${id} not found`);
    this.name = "MaterialNotFoundError";
  }
}

export class SupplierNotFoundError extends Error {
  constructor(id: string) {
    super(`Supplier ${id} not found`);
    this.name = "SupplierNotFoundError";
  }
}

// The supplier has no handelsdensitet of its own for the material.
export class MaterialSupplierDensityNotFoundError extends Error {
  constructor() {
    super("The supplier has no trade density for this material");
    this.name = "MaterialSupplierDensityNotFoundError";
  }
}

// Articles are made of the material: the delete needs a replacement to move
// them to (or deactivate the material instead).
export class MaterialInUseError extends Error {
  constructor(readonly articleCount: number) {
    super(`The material is used by ${articleCount} articles`);
    this.name = "MaterialInUseError";
  }
}

// The replacement is the material itself or does not exist.
export class MaterialReplacementInvalidError extends Error {
  constructor(readonly reason: "same" | "unknown") {
    super(reason === "same" ? "Välj ett annat material att flytta artiklarna till." : "Materialet att flytta artiklarna till finns inte längre.");
    this.name = "MaterialReplacementInvalidError";
  }
}

// Återställ on an own material.
export class MaterialNotInLibraryError extends Error {
  constructor() {
    super("Materialet är ett eget material och finns inte i Navs materiallista.");
    this.name = "MaterialNotInLibraryError";
  }
}

// The material's entry is not in Navs materiallista any more (the next
// import removes the material or makes it an own one).
export class MaterialLibraryEntryMissingError extends Error {
  constructor() {
    super("Materialet finns inte längre i Navs materiallista — ändra fältet för hand i stället.");
    this.name = "MaterialLibraryEntryMissingError";
  }
}

// As the detail view carries them: densities as the column writes them.
function libraryValuesView(values: LibraryEntryValues): MaterialLibraryValues {
  return Object.fromEntries(
    MATERIAL_EDITABLE_FIELDS.map((field) => {
      const value = values[field];
      if (value === null || Array.isArray(value)) return [field, value];
      return [field, typeof value === "number" ? value.toFixed(4) : value];
    })
  ) as MaterialLibraryValues;
}

export function materialView(row: MaterialListRow): MaterialView {
  return {
    id: row.id,
    name: row.name,
    materialNumber: row.materialNumber,
    standardCode: row.standardCode,
    designations: row.designations,
    kindOfMaterial: row.kindOfMaterial,
    category: row.category,
    physicalDensity: row.physicalDensity,
    tradeDensity: row.tradeDensity,
    source: row.libraryId ? "library" : "own",
    libraryId: row.libraryId,
    editedFields: row.editedFields as MaterialEditableField[],
    active: row.active,
    supplierCount: row.supplierCount,
    articleCount: row.articleCount,
  };
}

function auditFields(row: MaterialRow, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, row[field as keyof MaterialRow] ?? null]));
}

// The import's values for each list entry: the entry plus the
// handelsdensitet Nav's rules give it (null = left empty).
export function libraryImportValues(entries: readonly MaterialLibraryEntry[]): LibraryMaterialValues[] {
  return entries.map((entry) => ({ entry, tradeDensity: libraryTradeDensity(entry) }));
}

export function createMaterialService(repo: MaterialRepository, audit: AuditWriter, library: readonly MaterialLibraryEntry[] = MATERIAL_LIBRARY) {
  // The list's entries by id, with the handelsdensitet the rules give.
  const entryValues = libraryImportValues(library);
  const entriesById = new Map(entryValues.map((values) => [values.entry.id, values]));

  async function detail(id: string): Promise<MaterialDetailView> {
    const found = await repo.findById(id);
    if (!found) throw new MaterialNotFoundError(id);
    const entry = found.material.libraryId ? entriesById.get(found.material.libraryId) : undefined;
    return {
      ...materialView(found.material),
      supplierDensities: found.supplierDensities.map(supplierDensityView),
      libraryValues: entry ? libraryValuesView(libraryEntryValues(entry)) : null,
    };
  }

  function supplierDensityView(row: SupplierDensityRow) {
    return { supplierId: row.supplierId, supplierNumber: row.supplierNumber, supplierName: row.supplierName, tradeDensity: row.tradeDensity };
  }

  return {
    async list(query: ListMaterialsQuery) {
      const { rows, total } = await repo.list(query);
      return { rows: rows.map(materialView), total };
    },

    get: detail,

    async create(input: CreateMaterialInput, userId: string | null): Promise<MaterialDetailView> {
      const row = await repo.create(input);
      await audit.log({
        entityType: "material",
        entityId: row.name,
        action: "created",
        detail: auditFields(row, ["materialNumber", "designations", "category", "physicalDensity", "tradeDensity"]),
        userId,
      });
      return detail(row.id);
    },

    async update(id: string, input: UpdateMaterialInput, userId: string | null): Promise<MaterialDetailView> {
      const result = await repo.update(id, input);
      if (!result) throw new MaterialNotFoundError(id);
      if (result.changed.length > 0) {
        await audit.log({
          entityType: "material",
          entityId: result.after.name,
          action: "updated",
          detail: { before: auditFields(result.before, result.changed), after: auditFields(result.after, result.changed) },
          userId,
        });
      }
      return detail(id);
    },

    // Återställ: the fields get the list's value back and leave
    // edited_fields. Audited only when a value changed or a mark was lifted.
    async resetToLibrary(id: string, input: ResetMaterialLibraryInput, userId: string | null): Promise<MaterialDetailView> {
      const found = await repo.findById(id);
      if (!found) throw new MaterialNotFoundError(id);
      const libraryId = found.material.libraryId;
      if (!libraryId) throw new MaterialNotInLibraryError();
      const entry = entriesById.get(libraryId);
      if (!entry) throw new MaterialLibraryEntryMissingError();
      const result = await repo.resetToLibrary(id, libraryId, libraryEntryValues(entry), input.fields);
      if (result === null) throw new MaterialNotFoundError(id);
      if (result === "not-in-library") throw new MaterialNotInLibraryError();
      const unmarked = input.fields.filter((field) => result.before.editedFields.includes(field));
      if (result.changed.length > 0 || unmarked.length > 0) {
        await audit.log({
          entityType: "material",
          entityId: result.after.name,
          action: "library_reset",
          detail: {
            fields: input.fields,
            before: auditFields(result.before, result.changed),
            after: auditFields(result.after, result.changed),
          },
          userId,
        });
      }
      return detail(id);
    },

    // replacementId: required once articles are made of the material; they
    // are moved to it before the delete (same transaction).
    async remove(id: string, replacementId: string | null, userId: string | null): Promise<void> {
      const result = await repo.remove(id, replacementId);
      if (result.kind === "not-found") throw new MaterialNotFoundError(id);
      if (result.kind === "in-use") throw new MaterialInUseError(result.articleCount);
      if (result.kind === "replacement-invalid") throw new MaterialReplacementInvalidError(result.reason);
      await audit.log({
        entityType: "material",
        entityId: result.row.name,
        action: "deleted",
        detail: {
          materialNumber: result.row.materialNumber,
          ...(result.replacement ? { replacement: result.replacement.name, movedArticles: result.moved } : {}),
        },
        userId,
      });
    },

    async setSupplierDensity(materialId: string, supplierId: string, tradeDensity: number, userId: string | null): Promise<MaterialDetailView> {
      const result = await repo.setSupplierDensity(materialId, supplierId, tradeDensity);
      if (result === "material") throw new MaterialNotFoundError(materialId);
      if (result === "supplier") throw new SupplierNotFoundError(supplierId);
      if (result.before !== result.after) {
        await audit.log({
          entityType: "material",
          entityId: result.material.name,
          action: "supplier_density_set",
          detail: { supplier: `${result.supplier.supplierNumber} ${result.supplier.name}`, before: result.before, after: result.after },
          userId,
        });
      }
      return detail(materialId);
    },

    async removeSupplierDensity(materialId: string, supplierId: string, userId: string | null): Promise<MaterialDetailView> {
      const removed = await repo.removeSupplierDensity(materialId, supplierId);
      if (!removed) {
        await detail(materialId); // 404 for an unknown material
        throw new MaterialSupplierDensityNotFoundError();
      }
      await audit.log({
        entityType: "material",
        entityId: removed.material.name,
        action: "supplier_density_removed",
        detail: { supplier: `${removed.supplier.supplierNumber} ${removed.supplier.name}`, before: removed.before },
        userId,
      });
      return detail(materialId);
    },

    // Uppslagsordningen: leverantör + material → material → fysisk densitet.
    async density(materialId: string, query: MaterialDensityQuery): Promise<MaterialDensityView> {
      const source = await repo.densitySource(materialId, query.supplierId);
      if (!source) throw new MaterialNotFoundError(materialId);
      const resolved = resolveDensity(
        {
          physicalDensity: source.physicalDensity == null ? null : Number(source.physicalDensity),
          tradeDensity: source.tradeDensity == null ? null : Number(source.tradeDensity),
          supplierTradeDensity: source.supplierTradeDensity == null ? null : Number(source.supplierTradeDensity),
        },
        query.kind
      );
      if (!resolved) return { kind: query.kind, density: null, origin: null };
      const text =
        resolved.origin === "supplier" ? source.supplierTradeDensity : resolved.origin === "material" ? source.tradeDensity : source.physicalDensity;
      return { kind: query.kind, density: text, origin: resolved.origin };
    },

    // Inköpsraden i kg: each article's theoretical weight per base unit with
    // the supplier's handelsdensitet (articleTradeWeight, ONE rule). Articles
    // without one are absent from the map.
    async tradeWeights(articleIds: readonly string[], supplierId: string | null): Promise<Map<string, ArticleTradeWeight>> {
      const number = (value: string | null) => (value === null ? null : Number(value));
      const result = new Map<string, ArticleTradeWeight>();
      for (const row of await repo.tradeWeightSources([...new Set(articleIds)], supplierId)) {
        const weight = articleTradeWeight({
          profile: row.profile,
          weightPerMeter: number(row.weightPerMeter),
          baseUnitCode: row.baseUnitCode,
          source: {
            physicalDensity: number(row.physicalDensity),
            tradeDensity: number(row.tradeDensity),
            supplierTradeDensity: number(row.supplierTradeDensity),
          },
        });
        if (weight) result.set(row.articleId, weight);
      }
      return result;
    },

    // Hämta Navs materiallista — idempotent; a field a user has changed is
    // kept. Audited when anything was written, with the names of the rows
    // from an earlier list that were removed or made own materials.
    async importLibrary(userId: string | null): Promise<MaterialLibraryImportResult> {
      const outcome = await repo.importLibrary(entryValues);
      const removed = outcome.removed.length;
      const released = outcome.released.length;
      if (outcome.created + outcome.updated + removed + released > 0) {
        await audit.log({
          entityType: "material",
          entityId: "Navs materiallista",
          action: "library_imported",
          detail: {
            created: outcome.created,
            updated: outcome.updated,
            unchanged: outcome.unchanged,
            keptEdited: outcome.keptEdited,
            ...(removed > 0 ? { removed: outcome.removed } : {}),
            ...(released > 0 ? { released: outcome.released } : {}),
            version: MATERIAL_LIBRARY_VERSION,
          },
          userId,
        });
      }
      return {
        materials: library.length,
        created: outcome.created,
        updated: outcome.updated,
        unchanged: outcome.unchanged,
        keptEdited: outcome.keptEdited,
        removed,
        released,
        version: MATERIAL_LIBRARY_VERSION,
      };
    },
  };
}

export type MaterialService = ReturnType<typeof createMaterialService>;
