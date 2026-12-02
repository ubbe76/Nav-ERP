import { z } from "zod";
import { blankSafe, numericMax, numericStep, optionalText } from "./coerce.js";
import { listQuerySchema, sortParam } from "./list.js";
import { crossSectionArea, DENSITY_KINDS, WeightInputError, type ArticleProfile, type Profile } from "./weight.js";

// Material och densitet (2026-12-02). Every material has two densities in
// kg/dm³ (numeric(8,4)):
// - Fysisk densitet — the real density: the article's weight from a CAD
//   volume, freight, lifting.
// - Handelsdensitet — the convention the steel trade prices and invoices
//   "teoretisk vikt" by (7,85 carbon steel, 8,00 austenitic stainless …),
//   which a supplier can override (its invoice weighs by its own figure).
// The lookup is supplier + material → material → physical (resolveDensity in
// weight.ts). Materials come from FreeCAD's material cards (the button Hämta
// från FreeCAD, upsert on the card's UUID) or are created by hand; a field a
// user has changed is listed in editedFields and the import never writes it
// again.

const densitySchema = blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(8, 4)));

// The fields the FreeCAD import owns until a user changes them.
export const MATERIAL_EDITABLE_FIELDS = ["name", "materialNumber", "standardCode", "category", "physicalDensity", "tradeDensity"] as const;
export type MaterialEditableField = (typeof MATERIAL_EDITABLE_FIELDS)[number];

const materialFields = {
  name: z.string().trim().min(1).max(100),
  // Werkstoffnummer / EN number (1.4301), as written — the key to match
  // against our own designations.
  materialNumber: optionalText(20).optional(),
  standardCode: optionalText(50).optional(),
  // FreeCAD's folder (Metal/Steel …) or the user's own grouping.
  category: optionalText(50).optional(),
  physicalDensity: densitySchema.nullable().optional(),
  tradeDensity: densitySchema.nullable().optional(),
  active: z.boolean().optional(),
};

export const createMaterialSchema = z.object(materialFields);
export type CreateMaterialInput = z.infer<typeof createMaterialSchema>;

export const updateMaterialSchema = z
  .object({ ...materialFields, name: materialFields.name.optional() })
  .refine((data) => Object.keys(data).length > 0, "At least one field must be provided");
export type UpdateMaterialInput = z.infer<typeof updateMaterialSchema>;

export const MATERIAL_SOURCES = ["freecad", "own"] as const;
export type MaterialSource = (typeof MATERIAL_SOURCES)[number];

export const MATERIAL_SORT_KEYS = ["name", "materialNumber", "category", "physicalDensity", "tradeDensity"] as const;

export const listMaterialsQuerySchema = listQuerySchema.extend({
  category: z.string().trim().max(50).optional(),
  source: z.enum(MATERIAL_SOURCES).optional(),
  // NOT z.coerce.boolean() — "false" would be true.
  includeInactive: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  sort: sortParam(MATERIAL_SORT_KEYS),
});
export type ListMaterialsQuery = z.infer<typeof listMaterialsQuerySchema>;

// Leverantörens handelsdensitet for one material.
export const supplierDensitySchema = z.object({ tradeDensity: densitySchema });
export type SupplierDensityInput = z.infer<typeof supplierDensitySchema>;

export const materialDensityQuerySchema = z.object({
  kind: z.enum(DENSITY_KINDS),
  supplierId: z.string().uuid().optional(),
});
export type MaterialDensityQuery = z.infer<typeof materialDensityQuerySchema>;

export interface MaterialView {
  id: string;
  name: string;
  materialNumber: string | null;
  standardCode: string | null;
  // FreeCAD's KindOfMaterial (Mild steel, Stainless steel …) — read only.
  kindOfMaterial: string | null;
  category: string | null;
  // kg/dm³ as the column returns it ("7.8500"), null = not set.
  physicalDensity: string | null;
  tradeDensity: string | null;
  source: MaterialSource;
  freecadUuid: string | null;
  editedFields: MaterialEditableField[];
  active: boolean;
  supplierCount: number;
  // Articles made of the material (articles.material_id) — a delete moves
  // them to a replacement first.
  articleCount: number;
}

export interface MaterialSupplierDensityView {
  supplierId: string;
  supplierNumber: string;
  supplierName: string;
  tradeDensity: string;
}

export interface MaterialDetailView extends MaterialView {
  supplierDensities: MaterialSupplierDensityView[];
}

// GET /materials/:id/density — which density the lookup gives and where it
// came from (null = the chain is empty).
export interface MaterialDensityView {
  kind: (typeof DENSITY_KINDS)[number];
  density: string | null;
  origin: "supplier" | "material" | "physical" | null;
}

// POST /materials/freecad-import.
export interface FreecadImportResult {
  // Cards in the bundled data file.
  cards: number;
  created: number;
  updated: number;
  unchanged: number;
  // Materials where at least one field differs from the card but was kept
  // because a user has changed it.
  keptEdited: number;
  source: { commit: string; date: string };
}

// DELETE /materials/:id — once articles are made of the material, a
// replacement is required and they are moved to it in the same transaction
// (409 material-in-use without one).
export const deleteMaterialSchema = z.object({ replacementId: z.string().uuid().optional() });
export type DeleteMaterialInput = z.infer<typeof deleteMaterialSchema>;

// --- Material och form på artikeln (migration 0242) ---

// Dimensions in mm, three decimals (0,125 mm folie); jsonb has no column
// bound, so the bound is ours.
const profileDimension = blankSafe(z.coerce.number().min(numericStep(3)).max(numericMax(9, 3)));
const pieceLength = { length: profileDimension.nullable().optional() };
// Fyrkantrörets hörnradier: empty = EN 10219-2's 2t outside and t inside.
const cornerRadius = blankSafe(z.coerce.number().nonnegative().max(numericMax(9, 3))).nullable().optional();

function withoutBlanks<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined)) as T;
}

// The article's form, stored as articles.profile: the shape and the
// dimensions it needs (weight.ts's Profile) plus the piece's length. The
// dimensions must make a cross section (crossSectionArea's WeightInputError
// becomes the issue's Swedish message); empty optional fields are dropped,
// so the stored object only holds what was given.
export const articleProfileSchema = z
  .discriminatedUnion("shape", [
    z.object({ shape: z.literal("sheet"), thickness: profileDimension, width: profileDimension, ...pieceLength }),
    z.object({ shape: z.literal("flat_bar"), width: profileDimension, thickness: profileDimension, ...pieceLength }),
    z.object({ shape: z.literal("round_bar"), diameter: profileDimension, ...pieceLength }),
    z.object({ shape: z.literal("square_bar"), side: profileDimension, ...pieceLength }),
    z.object({ shape: z.literal("hex_bar"), acrossFlats: profileDimension, ...pieceLength }),
    z.object({ shape: z.literal("round_tube"), outerDiameter: profileDimension, wall: profileDimension, ...pieceLength }),
    z.object({
      shape: z.literal("rect_tube"),
      width: profileDimension,
      height: profileDimension,
      wall: profileDimension,
      outerRadius: cornerRadius,
      innerRadius: cornerRadius,
      ...pieceLength,
    }),
    // Balk/standardprofil: the weight is the article's Vikt per meter.
    z.object({ shape: z.literal("standard_profile"), ...pieceLength }),
  ])
  .transform((profile) => withoutBlanks(profile) as ArticleProfile)
  .superRefine((profile, ctx) => {
    if (profile.shape === "standard_profile") return;
    try {
      crossSectionArea(profile as Profile);
    } catch (err) {
      if (!(err instanceof WeightInputError)) throw err;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err.message });
    }
  });
