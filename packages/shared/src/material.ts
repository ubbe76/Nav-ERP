import { z } from "zod";
import { blankSafe, numericMax, numericStep, optionalText } from "./coerce.js";
import { listQuerySchema, sortParam } from "./list.js";
import {
  articleKgPerMeter,
  articleProfileWeights,
  crossSectionArea,
  DENSITY_KINDS,
  isMassUnit,
  resolveDensity,
  DEFAULT_TUBE_STANDARD,
  TUBE_STANDARDS,
  WeightInputError,
  weightPerUnit,
  type ArticleProfile,
  type DensityOrigin,
  type DensitySource,
  type Profile,
} from "./weight.js";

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

// Andra beteckningar (migration 0243): the material's names in other
// countries' standards — AISI 304, SS 2333 and UNS S30400 for X5CrNi18-10.
// Cross-references are often only comparable, not identical; the list is
// the user's (or Nav's starting set, data/material-designations.ts in the
// API, which Hämta från FreeCAD writes until a user changes the list). The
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

// The fields the FreeCAD import owns until a user changes them —
// designations is Nav's starting set, written by the same import.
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
  // Andra beteckningar, in the user's order.
  designations: MaterialDesignation[];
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

export type MaterialFreecadValues = Record<Exclude<MaterialEditableField, "designations">, string | null> & {
  designations: MaterialDesignation[];
};

export interface MaterialDetailView extends MaterialView {
  supplierDensities: MaterialSupplierDensityView[];
  // A FreeCAD material: the bundled card's value for each editable field
  // (densities as the column writes them, "7.8000"; the handelsdensitet the
  // import rules give; designations as Nav's starting set) — what Återställ
  // till FreeCAD writes. Null for an own material, or a FreeCAD material
  // whose card the data file no longer has.
  freecadValues: MaterialFreecadValues | null;
  // The card's credit (licenses/FreeCAD-materials.md): the file under
  // FreeCAD's Standard/, its author and its license (SPDX id); null like
  // freecadValues.
  freecadCard: { file: string; author: string | null; license: string | null } | null;
}

// POST /materials/:id/freecad-reset — Återställ till FreeCAD: the listed
// fields get the card's value back and leave edited_fields, so the next
// Hämta från FreeCAD keeps them in step with the card again.
export const resetMaterialFreecadSchema = z.object({
  fields: z
    .array(z.enum(MATERIAL_EDITABLE_FIELDS))
    .min(1)
    .max(MATERIAL_EDITABLE_FIELDS.length)
    .refine((fields) => new Set(fields).size === fields.length, { message: "Samma fält flera gånger" }),
});
export type ResetMaterialFreecadInput = z.infer<typeof resetMaterialFreecadSchema>;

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
    if (profile.shape === "standard_profile") return;
    try {
      crossSectionArea(profile as Profile);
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
// always, any other form when it has one — the supplier's table wins).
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
  const resolved = articleKgPerMeter(input.weightPerMeter) != null ? null : resolveDensity(input.source, "trade");
  return { kgPerBaseUnit, density: resolved?.density ?? null, origin: resolved?.origin ?? null };
}

// GET /articles/:id/trade-weight?supplierId= — the row dialog's Pris per kg.
export const articleTradeWeightQuerySchema = z.object({ supplierId: z.string().uuid().optional() }).strict();
