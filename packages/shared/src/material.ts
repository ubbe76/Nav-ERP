import { z } from "zod";
import { blankSafe, numericMax, numericStep, optionalText } from "./coerce.js";
import { listQuerySchema, sortParam } from "./list.js";
import {
  articleKgPerMeter,
  articleProfileWeights,
  checkArticleProfile,
  DENSITY_KINDS,
  isMassUnit,
  kgPerMeterApplies,
  resolveDensity,
  DEFAULT_TUBE_STANDARD,
  TUBE_STANDARDS,
  WeightInputError,
  weightPerUnit,
  type ArticleProfile,
  type DensityOrigin,
  type DensitySource,
} from "./weight.js";

// Material och densitet (2026-12-02). Every material has two densities in
// kg/dm³ (numeric(8,4)):
// - Fysisk densitet — the real density: the article's weight from a CAD
//   volume, freight, lifting.
// - Handelsdensitet — the convention the steel trade prices and invoices
//   "teoretisk vikt" by (7,85 carbon steel, 8,00 austenitic stainless …),
//   which a supplier can override (its invoice weighs by its own figure).
// The lookup is supplier + material → material → physical (resolveDensity in
// weight.ts). Materials come from Navs materiallista (the button Hämta Navs
// materiallista, upsert on the entry's id — data/material-library.ts in the
// API) or are created by hand; a field a user has changed is listed in
// editedFields and the import never writes it again.

const densitySchema = blankSafe(z.coerce.number().min(numericStep(4)).max(numericMax(8, 4)));

// Andra beteckningar (migration 0243): the material's names in other
// countries' standards — AISI 304, SS 2333 and UNS S30400 for X5CrNi18-10.
// Cross-references are often only comparable, not identical; the list is
// the user's (or Navs materiallista's, which Hämta Navs materiallista writes
// until a user changes the list). The
// standard is free text (the web offers EN, SS, DIN, AISI, UNS …), written
// before the designation: "SS" + "2333" is shown as SS 2333.
export const MATERIAL_DESIGNATIONS_MAX = 20;

export const materialDesignationSchema = z.object({
  standard: z.string().trim().min(1, "Fyll i standarden.").max(20),
  designation: z.string().trim().min(1, "Fyll i beteckningen.").max(50),
});
export type MaterialDesignation = z.infer<typeof materialDesignationSchema>;

// "SS 2333" — how a designation is shown, searched and matched.
export function formatMaterialDesignation(designation: MaterialDesignation): string {
  return `${designation.standard} ${designation.designation}`;
}

// Two designations are the same when they read the same, case and spacing
// aside ("ss 2333" = "SS  2333").
export function materialDesignationKey(designation: MaterialDesignation): string {
  return formatMaterialDesignation(designation).toLowerCase().replace(/\s+/g, " ").trim();
}

export const materialDesignationsSchema = z
  .array(materialDesignationSchema)
  .max(MATERIAL_DESIGNATIONS_MAX, `Högst ${MATERIAL_DESIGNATIONS_MAX} beteckningar per material.`)
  .superRefine((designations, ctx) => {
    // The first one's spelling names the pair ("ss 2333" after SS 2333).
    const seen = new Map<string, string>();
    designations.forEach((designation, index) => {
      const key = materialDesignationKey(designation);
      const first = seen.get(key);
      if (first !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index], message: `${first} står två gånger.` });
      else seen.set(key, formatMaterialDesignation(designation));
    });
  });

// The fields Hämta Navs materiallista owns until a user changes them.
export const MATERIAL_EDITABLE_FIELDS = [
  "name",
  "materialNumber",
  "standardCode",
  "designations",
  "category",
  "physicalDensity",
  "tradeDensity",
] as const;
export type MaterialEditableField = (typeof MATERIAL_EDITABLE_FIELDS)[number];

const materialFields = {
  name: z.string().trim().min(1).max(100),
  // Werkstoffnummer / EN number (1.4301), as written — the key to match
  // against our own designations.
  materialNumber: optionalText(20).optional(),
  standardCode: optionalText(50).optional(),
  designations: materialDesignationsSchema.optional(),
  // The list's category (Stål, Aluminium …) or the user's own grouping.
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

export const MATERIAL_SOURCES = ["library", "own"] as const;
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
  // Andra beteckningar, in the user's order.
  designations: MaterialDesignation[];
  // The list's kind (Konstruktionsstål, Austenitiskt rostfritt …) — read
  // only, null on an own material.
  kindOfMaterial: string | null;
  category: string | null;
  // kg/dm³ as the column returns it ("7.8500"), null = not set.
  physicalDensity: string | null;
  tradeDensity: string | null;
  source: MaterialSource;
  // The list entry's id (materials.library_id); null = an own material.
  libraryId: string | null;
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

export type MaterialLibraryValues = Record<Exclude<MaterialEditableField, "designations">, string | null> & {
  designations: MaterialDesignation[];
};

export interface MaterialDetailView extends MaterialView {
  supplierDensities: MaterialSupplierDensityView[];
  // A material from Navs materiallista: the list entry's value for each
  // editable field (densities as the column writes them, "7.8500") — what
  // Återställ writes. Null for an own material, or one whose entry the list
  // no longer has (the next import removes it or makes it an own material).
  libraryValues: MaterialLibraryValues | null;
}

// POST /materials/:id/library-reset — Återställ: the listed fields get the
// list's value back and leave edited_fields, so the next Hämta Navs
// materiallista keeps them in step with the list again.
export const resetMaterialLibrarySchema = z.object({
  fields: z
    .array(z.enum(MATERIAL_EDITABLE_FIELDS))
    .min(1)
    .max(MATERIAL_EDITABLE_FIELDS.length)
    .refine((fields) => new Set(fields).size === fields.length, { message: "Samma fält flera gånger" }),
});
export type ResetMaterialLibraryInput = z.infer<typeof resetMaterialLibrarySchema>;

// GET /materials/:id/density — which density the lookup gives and where it
// came from (null = the chain is empty).
export interface MaterialDensityView {
  kind: (typeof DENSITY_KINDS)[number];
  density: string | null;
  origin: "supplier" | "material" | "physical" | null;
}

// POST /materials/library-import — Hämta Navs materiallista.
export interface MaterialLibraryImportResult {
  // Materials in the list.
  materials: number;
  created: number;
  updated: number;
  unchanged: number;
  // Materials where at least one field differs from the list but was kept
  // because a user has changed it.
  keptEdited: number;
  // Rows from an earlier list (FreeCAD's library before 0244) the list no
  // longer has: removed when nothing uses them and no one has changed them,
  // otherwise made own materials (released).
  removed: number;
  released: number;
  // The list's date (MATERIAL_LIBRARY_VERSION).
  version: string;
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
// Plåtdetaljens area in mm², two decimals: a 2 × 1 m sheet is 2 000 000 mm²,
// past the dimensions' bound, so the area has its own (10 000 m²).
export const PROFILE_AREA_MAX = numericMax(12, 2);
const partArea = blankSafe(z.coerce.number().min(numericStep(2)).max(PROFILE_AREA_MAX));
// Fyrkantrörets hörnradier: empty = the tube standard's for the wall
// (rectTubeCornerRadii in weight.ts).
const cornerRadius = blankSafe(z.coerce.number().nonnegative().max(numericMax(9, 3))).nullable().optional();
// Fyrkantrörets standard: empty or EN 10219-2 (the default) is stored as
// no standard, so a tube has one form whichever way it came in.
const tubeStandard = z
  .enum(TUBE_STANDARDS, { errorMap: () => ({ message: "Standarden ska vara en10219, en10210 eller en10305." }) })
  .nullable()
  .optional();

function withoutBlanks<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined)) as T;
}

// The article's form, stored as articles.profile: the shape and the
// dimensions it needs (weight.ts's Profile, or a plåtdetalj's thickness and
// area) plus the piece's length. The dimensions must make a weight
// (checkArticleProfile's WeightInputError becomes the issue's Swedish
// message); empty optional fields are dropped, so the stored object only
// holds what was given.
export const articleProfileSchema = z
  .discriminatedUnion("shape", [
    z.object({ shape: z.literal("sheet"), thickness: profileDimension, width: profileDimension, ...pieceLength }),
    // Plåtdetalj: the flat pattern's area (Läs in DXF on the card) — no length.
    z.object({ shape: z.literal("sheet_part"), thickness: profileDimension, area: partArea }),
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
      standard: tubeStandard,
      outerRadius: cornerRadius,
      innerRadius: cornerRadius,
      ...pieceLength,
    }),
    // Balk/standardprofil: the weight is the article's Vikt per meter.
    z.object({ shape: z.literal("standard_profile"), ...pieceLength }),
  ])
  .transform((profile) => {
    const kept = withoutBlanks(profile);
    if (kept.shape === "rect_tube" && kept.standard === DEFAULT_TUBE_STANDARD) delete kept.standard;
    return kept as ArticleProfile;
  })
  .superRefine((profile, ctx) => {
    try {
      checkArticleProfile(profile);
    } catch (err) {
      if (!(err instanceof WeightInputError)) throw err;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err.message });
    }
  });

// --- Inköpsraden i kg (material etapp 3) ---

// An article's theoretical weight per base unit with the supplier's
// handelsdensitet — what the supplier invoices by the kg. density/origin say
// which figure the lookup gave (supplier → material → physical); both null
// when the weight is the article's Vikt per meter (a standard profile
// always, any other form but a plåtdetalj when it has one — the supplier's
// table wins).
export interface ArticleTradeWeight {
  kgPerBaseUnit: number;
  density: number | null;
  origin: DensityOrigin | null;
}

// ONE rule for the IO row and the row dialog: the stored form weighed with
// the trade density in the base unit's terms (weightPerUnit). Null when the
// article has no (valid) form, the chain has no density, the base unit has
// no weight (förp, l …) or is a mass unit itself (the quantity is the weight).
export function articleTradeWeight(input: {
  profile: unknown;
  weightPerMeter: number | null;
  baseUnitCode: string;
  source: DensitySource;
}): ArticleTradeWeight | null {
  if (input.profile == null || isMassUnit(input.baseUnitCode)) return null;
  const parsed = articleProfileSchema.safeParse(input.profile);
  if (!parsed.success) return null;
  const weights = articleProfileWeights(parsed.data, input.source, "trade", input.weightPerMeter);
  if (!weights) return null;
  const kgPerBaseUnit = weightPerUnit(weights, input.baseUnitCode);
  if (kgPerBaseUnit === null || !(kgPerBaseUnit > 0)) return null;
  const ownKgPerMeter = kgPerMeterApplies(parsed.data.shape) ? articleKgPerMeter(input.weightPerMeter) : null;
  const resolved = ownKgPerMeter != null ? null : resolveDensity(input.source, "trade");
  return { kgPerBaseUnit, density: resolved?.density ?? null, origin: resolved?.origin ?? null };
}

// GET /articles/:id/trade-weight?supplierId= — the row dialog's Pris per kg.
export const articleTradeWeightQuerySchema = z.object({ supplierId: z.string().uuid().optional() }).strict();
