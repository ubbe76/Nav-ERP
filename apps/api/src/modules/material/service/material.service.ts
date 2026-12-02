import {
  resolveDensity,
  type CreateMaterialInput,
  type FreecadImportResult,
  type ListMaterialsQuery,
  type MaterialDensityQuery,
  type MaterialDensityView,
  type MaterialDetailView,
  type MaterialEditableField,
  type MaterialView,
  type UpdateMaterialInput,
} from "@navet/shared";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import { FREECAD_MATERIALS, FREECAD_SOURCE } from "../data/freecad-materials.js";
import type { MaterialListRow, MaterialRepository, MaterialRow, SupplierDensityRow } from "../repository/material.repository.js";
import type { FreecadMaterialRecord } from "./freecad-cards.js";
import { freecadTradeDensity } from "./trade-density-rules.js";

// Material och densitet (2026-12-02): the register, the supplier's own
// handelsdensitet, the density lookup and the FreeCAD import. Rules in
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

export function materialView(row: MaterialListRow): MaterialView {
  return {
    id: row.id,
    name: row.name,
    materialNumber: row.materialNumber,
    standardCode: row.standardCode,
    kindOfMaterial: row.kindOfMaterial,
    category: row.category,
    physicalDensity: row.physicalDensity,
    tradeDensity: row.tradeDensity,
    source: row.freecadUuid ? "freecad" : "own",
    freecadUuid: row.freecadUuid,
    editedFields: row.editedFields as MaterialEditableField[],
    active: row.active,
    supplierCount: row.supplierCount,
  };
}

function auditFields(row: MaterialRow, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, row[field as keyof MaterialRow] ?? null]));
}

// The import's values for each bundled card: the card itself plus the
// handelsdensitet the rules give it (null = left empty).
export function freecadImportValues(records: readonly FreecadMaterialRecord[]) {
  return records.map((record) => ({
    record,
    tradeDensity: freecadTradeDensity({
      category: record.category,
      kindOfMaterial: record.kindOfMaterial,
      materialNumber: record.materialNumber,
      physicalDensity: record.physicalDensity,
    }),
  }));
}

export function createMaterialService(repo: MaterialRepository, audit: AuditWriter, cards: readonly FreecadMaterialRecord[] = FREECAD_MATERIALS) {
  async function detail(id: string): Promise<MaterialDetailView> {
    const found = await repo.findById(id);
    if (!found) throw new MaterialNotFoundError(id);
    return { ...materialView(found.material), supplierDensities: found.supplierDensities.map(supplierDensityView) };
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
        detail: auditFields(row, ["materialNumber", "category", "physicalDensity", "tradeDensity"]),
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

    async remove(id: string, userId: string | null): Promise<void> {
      const row = await repo.remove(id);
      if (!row) throw new MaterialNotFoundError(id);
      await audit.log({ entityType: "material", entityId: row.name, action: "deleted", detail: { materialNumber: row.materialNumber }, userId });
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

    // Hämta från FreeCAD — idempotent; a field a user has changed is kept.
    async importFreecad(userId: string | null): Promise<FreecadImportResult> {
      const counts = await repo.importFreecad(freecadImportValues(cards));
      if (counts.created + counts.updated > 0) {
        await audit.log({
          entityType: "material",
          entityId: "FreeCAD",
          action: "freecad_imported",
          detail: { ...counts, commit: FREECAD_SOURCE.commit },
          userId,
        });
      }
      return { cards: cards.length, ...counts, source: { commit: FREECAD_SOURCE.commit, date: FREECAD_SOURCE.date } };
    },
  };
}

export type MaterialService = ReturnType<typeof createMaterialService>;
