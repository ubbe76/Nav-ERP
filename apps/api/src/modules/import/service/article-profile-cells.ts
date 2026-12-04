// Form och mått in the article import and export (#35): how the cells of
// the columns Form and "Form: … (mm)" (the plåtdetalj's area in mm²) become
// articles.profile and back.
// Pure — no database. The words are the article card's (apps/web/lib/
// articleProfile.ts, PROFILE_SHAPE_FIELDS); import-article-profile.test.ts
// keeps the two in step, since the web app cannot be imported from here.
import {
  ARTICLE_PROFILE_SHAPES,
  articleProfileSchema,
  formatMaterialDesignation,
  numericMax,
  PROFILE_AREA_MAX,
  TUBE_STANDARDS,
  TUBE_STANDARD_LABELS,
  TUBE_STANDARD_NAMES,
  type ArticleProfile,
  type ArticleProfileShape,
  type MaterialDesignation,
  type TubeStandard,
} from "@navet/shared";
import { normalizeDecimal } from "./csv.js";

// The dimension keys of articleProfileSchema, in the template's column order.
export const PROFILE_DIMENSION_KEYS = [
  "thickness",
  "width",
  "area",
  "height",
  "diameter",
  "side",
  "acrossFlats",
  "outerDiameter",
  "wall",
  "outerRadius",
  "innerRadius",
  "length",
] as const;
export type ProfileDimensionKey = (typeof PROFILE_DIMENSION_KEYS)[number];

// Dimension -> its import field and the template's heading. The prefix
// "Form: " keeps them apart from the transport dimensions.
export const PROFILE_DIMENSION_COLUMNS: Record<ProfileDimensionKey, { field: string; header: string }> = {
  thickness: { field: "profileThickness", header: "Form: tjocklek (mm)" },
  width: { field: "profileWidth", header: "Form: bredd (mm)" },
  area: { field: "profileArea", header: "Form: area (mm²)" },
  height: { field: "profileHeight", header: "Form: höjd (mm)" },
  diameter: { field: "profileDiameter", header: "Form: diameter (mm)" },
  side: { field: "profileSide", header: "Form: sida (mm)" },
  acrossFlats: { field: "profileAcrossFlats", header: "Form: nyckelvidd (mm)" },
  outerDiameter: { field: "profileOuterDiameter", header: "Form: ytterdiameter (mm)" },
  wall: { field: "profileWall", header: "Form: godstjocklek (mm)" },
  outerRadius: { field: "profileOuterRadius", header: "Form: ytterradie (mm)" },
  innerRadius: { field: "profileInnerRadius", header: "Form: innerradie (mm)" },
  length: { field: "profileLength", header: "Form: längd (mm)" },
};

// The one cell that is not a number in mm: the rect tube's standard (decides
// the default corner radii). Its column sits between Godstjocklek and
// Ytterradie, as on the card.
export const PROFILE_STANDARD_KEY = "standard";
export const PROFILE_STANDARD_COLUMN = { field: "profileStandard", header: "Form: standard" } as const;
export type ProfileCellKey = ProfileDimensionKey | typeof PROFILE_STANDARD_KEY;

// Every cell in the template's column order (the standard after the wall).
export const PROFILE_CELL_KEYS: readonly ProfileCellKey[] = PROFILE_DIMENSION_KEYS.flatMap((key) =>
  key === "wall" ? [key, PROFILE_STANDARD_KEY] : [key]
);
export const PROFILE_CELL_FIELDS = PROFILE_CELL_KEYS.map((key) =>
  key === PROFILE_STANDARD_KEY ? PROFILE_STANDARD_COLUMN.field : PROFILE_DIMENSION_COLUMNS[key].field
);

export const PROFILE_DIMENSION_FIELDS = PROFILE_DIMENSION_KEYS.map((key) => PROFILE_DIMENSION_COLUMNS[key].field);

// One cell of a shape: a dimension (a number in mm) or the standard.
interface ShapeDimension {
  key: ProfileCellKey;
  optional?: boolean;
}
const LENGTH: ShapeDimension = { key: "length", optional: true };

// The card's label of each shape and the dimensions it has (the card's
// fields, in its order).
export const PROFILE_SHAPE_CELLS: Record<ArticleProfileShape, { label: string; dimensions: ShapeDimension[] }> = {
  sheet: { label: "Plåt", dimensions: [{ key: "thickness" }, { key: "width" }, LENGTH] },
  sheet_part: { label: "Plåtdetalj", dimensions: [{ key: "thickness" }, { key: "area" }] },
  flat_bar: { label: "Plattstång", dimensions: [{ key: "width" }, { key: "thickness" }, LENGTH] },
  round_bar: { label: "Rundstång", dimensions: [{ key: "diameter" }, LENGTH] },
  square_bar: { label: "Fyrkantstång", dimensions: [{ key: "side" }, LENGTH] },
  hex_bar: { label: "Sexkantstång", dimensions: [{ key: "acrossFlats" }, LENGTH] },
  round_tube: { label: "Rundrör", dimensions: [{ key: "outerDiameter" }, { key: "wall" }, LENGTH] },
  rect_tube: {
    label: "Fyrkant-/rektangelrör",
    dimensions: [
      { key: "width" },
      { key: "height" },
      { key: "wall" },
      { key: PROFILE_STANDARD_KEY, optional: true },
      { key: "outerRadius", optional: true },
      { key: "innerRadius", optional: true },
      LENGTH,
    ],
  },
  standard_profile: { label: "Balk/standardprofil", dimensions: [LENGTH] },
};

// Synonyms beside the label and the API code (normalized as shapeKey).
const SHAPE_SYNONYMS: Record<ArticleProfileShape, string[]> = {
  sheet: [],
  sheet_part: ["platdel", "laserdetalj"],
  flat_bar: ["plattjarn"],
  round_bar: [],
  square_bar: [],
  hex_bar: [],
  round_tube: [],
  rect_tube: ["fyrkantror", "fyrkantsror", "rektangelror"],
  standard_profile: ["balk", "standardprofil"],
};

// "Fyrkant-/rektangelrör" -> "fyrkantrektangelror", "flat_bar" -> "flatbar".
function shapeKey(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

const SHAPE_BY_WORD = new Map<string, ArticleProfileShape>(
  ARTICLE_PROFILE_SHAPES.flatMap((shape) =>
    [PROFILE_SHAPE_CELLS[shape].label, shape, ...SHAPE_SYNONYMS[shape]].map((word) => [shapeKey(word), shape] as const)
  )
);

// The cell of the column Form: the card's label, a synonym or the API code.
// null = not a shape (an empty cell is the caller's to skip).
export function parseProfileShapeCell(cell: string): ArticleProfileShape | null {
  return SHAPE_BY_WORD.get(shapeKey(cell)) ?? null;
}

export const PROFILE_SHAPE_WORDS = ARTICLE_PROFILE_SHAPES.map((shape) => PROFILE_SHAPE_CELLS[shape].label).join(", ");

// --- The tube standard cell ----------------------------------------------------

// "EN 10219-2" / "en10219" -> "10219-2" / "10219": the numbers alone also work.
const withoutEn = (text: string): string => text.replace(/^\s*EN\s*/i, "");

// The trade's words for each standard: KKR = kallformat konstruktionsrör,
// VKR = varmformat konstruktionsrör.
const STANDARD_WORDS: Record<TubeStandard, string[]> = {
  en10219: ["Kallformat", "KKR", "Kallformat KKR", "Kallformat konstruktionsrör"],
  en10210: ["Varmformat", "VKR", "Varmformat VKR", "Varmformat konstruktionsrör"],
  en10305: ["Precisionsrör", "Precisionsstålrör", "Precision"],
};

// Every way a cell may name the standard: the code or name alone, a word
// alone, or a word and the name together in either order ("KKR EN 10219-2",
// "Kallformat (KKR), EN 10219-2" — the card's label — "10210-2 VKR").
const STANDARD_BY_WORD = new Map<string, TubeStandard>(
  TUBE_STANDARDS.flatMap((standard) => {
    const names = [standard, withoutEn(standard), TUBE_STANDARD_NAMES[standard], withoutEn(TUBE_STANDARD_NAMES[standard])];
    const words = STANDARD_WORDS[standard];
    return [...names, ...words, ...words.flatMap((word) => names.flatMap((name) => [`${word} ${name}`, `${name} ${word}`])), TUBE_STANDARD_LABELS[standard]].map(
      (text) => [shapeKey(text), standard] as const
    );
  })
);

// The cell of Form: standard: the name with or without EN, space or dash
// ("EN 10219-2", "10210"), Kallformat/KKR, Varmformat/VKR, Precisionsrör,
// the card's label or the code. null = not a standard (an empty cell is the
// caller's to skip).
export function parseTubeStandardCell(cell: string): TubeStandard | null {
  const key = shapeKey(cell);
  return STANDARD_BY_WORD.get(key) ?? (key.startsWith("en") ? STANDARD_BY_WORD.get(key.slice(2)) : undefined) ?? null;
}

export const TUBE_STANDARD_WORDS = TUBE_STANDARDS.map((s) => TUBE_STANDARD_NAMES[s]).join(", ");

// The schema's own bounds (jsonb has no column bound): numeric(9,3), the
// plåtdetalj's area numeric(12,2).
const DIMENSION_MAX = numericMax(9, 3);
const dimensionMax = (key: ProfileDimensionKey): number => (key === "area" ? PROFILE_AREA_MAX : DIMENSION_MAX);

const headerOf = (key: ProfileCellKey): string =>
  key === PROFILE_STANDARD_KEY ? PROFILE_STANDARD_COLUMN.header : PROFILE_DIMENSION_COLUMNS[key].header;
const isRadius = (key: ProfileDimensionKey): boolean => key === "outerRadius" || key === "innerRadius";

export interface ProfileCellsResult {
  // The form as articleProfileSchema normalizes it; null when there are errors.
  profile: ArticleProfile | null;
  errors: string[];
  warnings: string[];
}

// The form of one row: the shape plus the row's cells (dimension key ->
// trimmed cell, "" = empty; the standard under "standard") of that shape. The
// whole form is built from the row — an empty optional cell is not part of
// it (an empty standard is EN 10219-2). Filled cells the shape has no use
// for are ignored with a warning.
export function profileFromCells(
  shape: ArticleProfileShape,
  cells: Partial<Record<ProfileCellKey, string>>
): ProfileCellsResult {
  const { label, dimensions } = PROFILE_SHAPE_CELLS[shape];
  const errors: string[] = [];
  const warnings: string[] = [];
  const draft: Record<string, string | number> = { shape };
  for (const { key, optional } of dimensions) {
    const cell = cells[key] ?? "";
    if (key === PROFILE_STANDARD_KEY) {
      if (cell === "") continue;
      const standard = parseTubeStandardCell(cell);
      if (standard === null) errors.push(`Okänd standard i ${headerOf(key)}: "${cell}" (${TUBE_STANDARD_WORDS})`);
      else draft[key] = standard;
      continue;
    }
    if (cell === "") {
      if (!optional) errors.push(`Formen ${label} kräver ${headerOf(key)}`);
      continue;
    }
    const value = normalizeDecimal(cell);
    if (value === null) errors.push(`Ogiltigt mått i ${headerOf(key)}: "${cell}"`);
    else if (value < 0 || (value === 0 && !isRadius(key))) errors.push(`${headerOf(key)} måste vara större än 0`);
    else if (value > dimensionMax(key)) errors.push(`${headerOf(key)} är för stort (max ${dimensionMax(key)})`);
    else draft[key] = value;
  }
  const own = new Set(dimensions.map((d) => d.key));
  const ignored = PROFILE_CELL_KEYS.filter((key) => !own.has(key) && (cells[key] ?? "") !== "");
  if (ignored.length > 0) {
    warnings.push(`${ignored.map(headerOf).join(", ")} används inte av formen ${label} och ignoreras`);
  }
  if (errors.length > 0) return { profile: null, errors, warnings };
  // The one rule (also: the dimensions must make a cross section).
  const parsed = articleProfileSchema.safeParse(draft);
  if (!parsed.success) {
    return { profile: null, errors: [...new Set(parsed.error.issues.map((issue) => `Formen ${label}: ${issue.message}`))], warnings };
  }
  return { profile: parsed.data, errors, warnings };
}

// Whether two forms are the same once the schema has normalized them (key
// order and dropped blanks do not count). A stored form the schema refuses
// is never "the same".
export function sameProfile(stored: unknown, next: ArticleProfile): boolean {
  if (stored === null || stored === undefined) return false;
  const parsed = articleProfileSchema.safeParse(stored);
  if (!parsed.success) return false;
  const canonical = (profile: ArticleProfile) =>
    JSON.stringify(Object.entries(profile).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return canonical(parsed.data) === canonical(next);
}

// The export: a stored form as the cells the importer builds it from (the
// shape's own dimensions only — exactly what profileFromCells reads).
export function profileCells(stored: unknown): {
  shape: string | null;
  dimensions: Partial<Record<ProfileDimensionKey, number>>;
  standard: string | null;
} {
  const parsed = stored === null || stored === undefined ? null : articleProfileSchema.safeParse(stored);
  if (!parsed || !parsed.success) return { shape: null, dimensions: {}, standard: null };
  const profile = parsed.data as ArticleProfile & Partial<Record<ProfileDimensionKey, number>>;
  const dimensions: Partial<Record<ProfileDimensionKey, number>> = {};
  for (const { key } of PROFILE_SHAPE_CELLS[profile.shape].dimensions) {
    if (key === PROFILE_STANDARD_KEY) continue;
    const value = profile[key];
    if (typeof value === "number") dimensions[key] = value;
  }
  // A rect tube without a stored standard is EN 10219-2.
  const standard = profile.shape === "rect_tube" ? TUBE_STANDARD_NAMES[profile.standard ?? "en10219"] : null;
  return { shape: PROFILE_SHAPE_CELLS[profile.shape].label, dimensions, standard };
}

// --- Material ------------------------------------------------------------------

export interface ImportMaterial {
  id: string;
  name: string;
  materialNumber: string | null;
  // Andra beteckningar (0243): the cell may name the material by one.
  designations: readonly MaterialDesignation[];
  active: boolean;
}

const materialKey = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, " ");

// A designation as a cell may write it: "SS 2333", "SS2333" or "2333".
function designationTexts(designation: MaterialDesignation): string[] {
  return [formatMaterialDesignation(designation), `${designation.standard}${designation.designation}`, designation.designation];
}

// Lowercased benämning, materialnummer AND andra beteckningar -> the
// materials that carry it: the cell must name exactly one.
export function materialsByKey(materials: ImportMaterial[]): Map<string, ImportMaterial[]> {
  const map = new Map<string, ImportMaterial[]>();
  for (const material of materials) {
    for (const text of [material.name, material.materialNumber ?? "", ...material.designations.flatMap(designationTexts)]) {
      const key = materialKey(text);
      if (key === "") continue;
      const list = map.get(key) ?? [];
      if (!list.includes(material)) list.push(material);
      map.set(key, list);
    }
  }
  return map;
}

export function findMaterials(byKey: Map<string, ImportMaterial[]>, cell: string): ImportMaterial[] {
  return byKey.get(materialKey(cell)) ?? [];
}

// The export's cell for each material: the benämning, the materialnummer
// when the benämning is not one material's alone among all names, numbers
// and designations — and nothing (the importer leaves an empty cell alone) when
// neither names it.
export function materialCellTexts(materials: ImportMaterial[]): Map<string, string | null> {
  const byKey = materialsByKey(materials);
  const unique = (text: string | null) => text !== null && findMaterials(byKey, text).length === 1;
  return new Map(
    materials.map((m) => [m.id, unique(m.name) ? m.name.trim() : unique(m.materialNumber) ? m.materialNumber!.trim() : null])
  );
}
