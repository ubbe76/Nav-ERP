import { roundToDecimals } from "./format";

// Webbspegel av packages/shared/src/weight.ts (Material och form på
// artikeln): the web cannot import @navet/shared, so Allmänt weighs the
// article's form with this copy while the user types. Keep it equal to the
// shared file — web-mirrors.shared.test.ts compares the behaviour.

// Viktberäkning för plåt, stång och rör (materialdensitet, 2026-12-02).
// Pure functions: dimensions in millimetres, lengths in mm or m, density in
// kg/dm³, weights in kg. Every weight function takes the density KIND, so
// the same code gives the real weight (fysisk densitet — freight, lifting,
// the article's weight from a CAD volume) and the theoretical weight the
// steel trade prices and invoices by (handelsdensitet, e.g. 7,85 for carbon
// steel and 8,00 for austenitic stainless whatever the real density is).
//
// The catalogue's kg/m is stored on the article (Vikt per meter) and
// weightFromKgPerMeter multiplies it by the length. It is the only weight a
// beam or standard profile (HEA, IPE, UPE, L …) has, and for any other form
// it wins over the trade density as the theoretical weight (2026-12-03): the
// supplier invoices by its own table.
//
// A plåtdetalj (2026-12-04) is a cut flat part: its area — the flat
// pattern's, read from a DXF on the article card — times the thickness.
// It has no length, so the catalogue's kg/m never applies to it.

export type DensityKind = "physical" | "trade";
export const DENSITY_KINDS = ["physical", "trade"] as const satisfies readonly DensityKind[];

// A material's densities in kg/dm³ (null = not set), and — for the trade
// weight — the supplier's own handelsdensitet when it has one.
export interface DensitySource {
  physicalDensity: number | null;
  tradeDensity: number | null;
  supplierTradeDensity?: number | null;
}

export type DensityOrigin = "supplier" | "material" | "physical";

function usable(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

// The article's Vikt per meter when it counts (a positive number), else null.
export function articleKgPerMeter(value: number | null | undefined): number | null {
  return usable(value);
}

// The lookup order (EN regel): fysisk = the material's physical density;
// handel = leverantör + material → materialets handelsdensitet → fysisk
// densitet. Null when nothing in the chain is set.
export function resolveDensity(source: DensitySource, kind: DensityKind): { density: number; origin: DensityOrigin } | null {
  const physical = usable(source.physicalDensity);
  if (kind === "physical") return physical == null ? null : { density: physical, origin: "physical" };
  const supplier = usable(source.supplierTradeDensity);
  if (supplier != null) return { density: supplier, origin: "supplier" };
  const trade = usable(source.tradeDensity);
  if (trade != null) return { density: trade, origin: "material" };
  return physical == null ? null : { density: physical, origin: "physical" };
}

export function densityOf(source: DensitySource, kind: DensityKind): number | null {
  return resolveDensity(source, kind)?.density ?? null;
}

// --- Cross sections (mm²) ---

// Plåt: thickness × width (× the length). Plattstång is the same rectangle,
// kept as its own shape so the names follow the trade's.
export type Profile =
  | { shape: "sheet"; thickness: number; width: number }
  | { shape: "flat_bar"; width: number; thickness: number }
  | { shape: "round_bar"; diameter: number }
  | { shape: "square_bar"; side: number }
  // Sexkantstång: nyckelvidd s (across flats).
  | { shape: "hex_bar"; acrossFlats: number }
  // Rundrör: outer diameter D × wall t.
  | { shape: "round_tube"; outerDiameter: number; wall: number }
  // Fyrkant-/rektangelrör B × H × t with rounded corners: the corner radii
  // default to the tube standard's for the wall (tubeCornerRadii); no
  // standard = EN 10219-2.
  | {
      shape: "rect_tube";
      width: number;
      height: number;
      wall: number;
      standard?: TubeStandard;
      outerRadius?: number;
      innerRadius?: number;
    };

export type ProfileShape = Profile["shape"];
export const PROFILE_SHAPES = [
  "sheet",
  "flat_bar",
  "round_bar",
  "square_bar",
  "hex_bar",
  "round_tube",
  "rect_tube",
] as const satisfies readonly ProfileShape[];

export class WeightInputError extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = "WeightInputError";
  }
}

// Fyrkant-/rektangelrörets standard — the corner radii the weight is
// counted with:
// - en10219 = EN 10219-2, kallformade konstruktionsrör (the default; a
//   stored tube without a standard is one): ro = 2t / ri = t for t ≤ 6 mm,
//   2,5t / 1,5t for 6 < t ≤ 10 mm, 3t / 2t over 10 mm; the outer radius
//   1,6t–2,4t, 2,0t–3,0t, 2,4t–3,6t.
// - en10210 = EN 10210-2, varmformade konstruktionsrör: ro = 1,5t / ri = t
//   (the sectional properties' radii, SCI Blue Book); the outer corner
//   profile at most 3t (EN 10210-2:2019 Table 2), no minimum.
// - en10305 = EN 10305-5, svetsade kalibrerade precisionsrör: ro = 0,5t /
//   ri = 0 (a sharp inside corner) for t ≤ 2,5 mm, 1,75t / 0,75t over
//   (EN 10305-5:2016 formulas (2) and (3), Table 6's masses); the corner
//   (C1, C2) at most 1,5t up to 2,5 mm and 2,2t up to 4 mm (8.5.4), no
//   minimum and no bound over 4 mm.
export type TubeStandard = "en10219" | "en10210" | "en10305";
export const TUBE_STANDARDS = ["en10219", "en10210", "en10305"] as const satisfies readonly TubeStandard[];
export const DEFAULT_TUBE_STANDARD: TubeStandard = "en10219";
export const TUBE_STANDARD_NAMES: Record<TubeStandard, string> = {
  en10219: "EN 10219-2",
  en10210: "EN 10210-2",
  en10305: "EN 10305-5",
};
// KKR = kallformade konstruktionsrör, VKR = varmformade — the trade's
// abbreviations beside the words, since not everyone knows which is which.
export const TUBE_STANDARD_LABELS: Record<TubeStandard, string> = {
  en10219: "Kallformat (KKR), EN 10219-2",
  en10210: "Varmformat (VKR), EN 10210-2",
  en10305: "Precisionsrör, EN 10305-5",
};

export function isTubeStandard(value: unknown): value is TubeStandard {
  return typeof value === "string" && (TUBE_STANDARDS as readonly string[]).includes(value);
}

// The standard's radii for the wall and the permitted range of the real
// outer radius (null = the standard sets no bound on that side).
export interface CornerRadii {
  outer: number;
  inner: number;
  outerMin: number | null;
  outerMax: number | null;
}

function radiusFactors(wall: number, standard: TubeStandard): [number, number, number | null, number | null] {
  switch (standard) {
    case "en10219":
      return wall <= 6 ? [2, 1, 1.6, 2.4] : wall <= 10 ? [2.5, 1.5, 2, 3] : [3, 2, 2.4, 3.6];
    case "en10210":
      return [1.5, 1, null, 3];
    case "en10305":
      return wall <= 2.5 ? [0.5, 0, null, 1.5] : [1.75, 0.75, null, wall <= 4 ? 2.2 : null];
  }
}

export function tubeCornerRadii(wall: number, standard: TubeStandard = DEFAULT_TUBE_STANDARD): CornerRadii {
  const [outer, inner, min, max] = radiusFactors(wall, standard);
  // Six decimals: 1,6 × 6 is 9,600000000000001 in binary, and a radius of
  // exactly 9,6 must be inside.
  const mm = (factor: number) => roundToDecimals(factor * wall, 6);
  return { outer: mm(outer), inner: mm(inner), outerMin: min === null ? null : mm(min), outerMax: max === null ? null : mm(max) };
}

// The radii a rect tube is counted with: own radii win; without an outer
// one the standard's for the wall, at most half the smallest side; an inner
// one not given keeps the standard's distance from the outer (ri = ro −
// (the standard's ro − ri): ro − t for EN 10219-2, ro − 0,5t for
// EN 10210-2), never below 0. Width/height may be Infinity while unknown.
export function rectTubeCornerRadii(tube: {
  width: number;
  height: number;
  wall: number;
  standard?: TubeStandard;
  outerRadius?: number;
  innerRadius?: number;
}): { outer: number; inner: number } {
  const radii = tubeCornerRadii(tube.wall, tube.standard ?? DEFAULT_TUBE_STANDARD);
  const outer = tube.outerRadius ?? Math.min(radii.outer, Math.min(tube.width, tube.height) / 2);
  const inner = tube.innerRadius ?? Math.max(0, roundToDecimals(outer - (radii.outer - radii.inner), 6));
  return { outer, inner };
}

function dimension(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new WeightInputError(`${label} måste vara ett tal större än 0 (mm).`);
  return value;
}

export function crossSectionArea(profile: Profile): number {
  switch (profile.shape) {
    case "sheet":
      return dimension(profile.thickness, "Tjocklek") * dimension(profile.width, "Bredd");
    case "flat_bar":
      return dimension(profile.width, "Bredd") * dimension(profile.thickness, "Tjocklek");
    case "round_bar": {
      const d = dimension(profile.diameter, "Diameter");
      return (Math.PI * d * d) / 4;
    }
    case "square_bar": {
      const a = dimension(profile.side, "Sida");
      return a * a;
    }
    case "hex_bar": {
      // A = (√3/2)·s²
      const s = dimension(profile.acrossFlats, "Nyckelvidd");
      return (Math.sqrt(3) / 2) * s * s;
    }
    case "round_tube": {
      // A = π·t·(D − t); t = D/2 is the solid bar.
      const D = dimension(profile.outerDiameter, "Ytterdiameter");
      const t = dimension(profile.wall, "Godstjocklek");
      if (t > D / 2) throw new WeightInputError("Godstjockleken kan inte vara större än halva ytterdiametern.");
      return Math.PI * t * (D - t);
    }
    case "rect_tube": {
      // A = 2t(B + H − 2t) − (4 − π)(ro² − ri²) (EN 10219-2, EN 10210-2 and
      // EN 10305-5 alike; only the radii differ).
      const B = dimension(profile.width, "Bredd");
      const H = dimension(profile.height, "Höjd");
      const t = dimension(profile.wall, "Godstjocklek");
      if (t > Math.min(B, H) / 2) throw new WeightInputError("Godstjockleken kan inte vara större än halva den minsta sidan.");
      if (profile.standard !== undefined && !isTubeStandard(profile.standard)) throw new WeightInputError("Okänd standard för röret.");
      const { outer: ro, inner: ri } = rectTubeCornerRadii(profile);
      if (!Number.isFinite(ro) || !Number.isFinite(ri) || ri < 0 || ro < ri) {
        throw new WeightInputError("Hörnradierna måste vara tal där den yttre är minst lika stor som den inre.");
      }
      if (ro > Math.min(B, H) / 2) throw new WeightInputError("Den yttre hörnradien kan inte vara större än halva den minsta sidan.");
      const area = 2 * t * (B + H - 2 * t) - (4 - Math.PI) * (ro * ro - ri * ri);
      if (area <= 0) throw new WeightInputError("Måtten ger ingen tvärsnittsarea.");
      return area;
    }
  }
}

// --- Weights ---

export type LengthUnit = "mm" | "m";
export type VolumeUnit = "mm3" | "cm3" | "dm3" | "m3";

const MM3_PER: Record<VolumeUnit, number> = { mm3: 1, cm3: 1e3, dm3: 1e6, m3: 1e9 };

export function lengthInMm(length: number, unit: LengthUnit): number {
  if (!Number.isFinite(length) || length <= 0) throw new WeightInputError("Längden måste vara ett tal större än 0.");
  return unit === "m" ? length * 1000 : length;
}

// kg per metre: area (mm²) × 1 000 mm × 10⁻⁶ dm³/mm³ × kg/dm³.
export function weightPerMeter(profile: Profile, source: DensitySource, kind: DensityKind): number | null {
  const density = densityOf(source, kind);
  if (density == null) return null;
  return (crossSectionArea(profile) * density) / 1000;
}

// The piece's weight: plåt t × b × l, a bar or tube of the given length.
export function profileWeight(profile: Profile, length: number, unit: LengthUnit, source: DensitySource, kind: DensityKind): number | null {
  const density = densityOf(source, kind);
  if (density == null) return null;
  return (crossSectionArea(profile) * lengthInMm(length, unit) * density) / 1e6;
}

// Artikelvikt from a CAD volume (normally with the physical density).
export function weightFromVolume(volume: number, unit: VolumeUnit, source: DensitySource, kind: DensityKind): number | null {
  if (!Number.isFinite(volume) || volume <= 0) throw new WeightInputError("Volymen måste vara ett tal större än 0.");
  const density = densityOf(source, kind);
  if (density == null) return null;
  return ((volume * MM3_PER[unit]) / 1e6) * density;
}

// Balk och standardprofiler: the catalogue's kg/m × the length.
export function weightFromKgPerMeter(kgPerMeter: number, length: number, unit: LengthUnit): number {
  if (!Number.isFinite(kgPerMeter) || kgPerMeter <= 0) throw new WeightInputError("Vikten per meter måste vara ett tal större än 0.");
  return (kgPerMeter * lengthInMm(length, unit)) / 1000;
}

// A weight as the article stores it (numeric(12,3), kg).
export function roundWeight(kg: number): number {
  return roundToDecimals(kg, 3);
}

// --- Material och form på artikeln (etapp 2, migration 0242) ---

// Plåtdetalj: a part cut from sheet, the flat pattern's area in mm² (holes
// left out) × the thickness. No cross section and no length. A type, not
// an interface: articles.profile's jsonb type needs the implicit index
// signature.
export type SheetPart = {
  shape: "sheet_part";
  thickness: number;
  area: number;
};

// The article's form: one of the shapes above, a plåtdetalj, or a
// beam/standard profile (HEA, IPE, UPE, L …) that has no dimensions here —
// its weight is the article's Vikt per meter (the catalogue's kg/m).
// `length` (mm) is the piece: plåtens längd, a bar's or tube's length per
// styck; absent = the article is sold by length, area or weight.
export type ArticleProfile = (Profile | SheetPart | { shape: "standard_profile" }) & { length?: number };
export type ArticleProfileShape = ArticleProfile["shape"];
// The card's order: Plåtdetalj right after Plåt.
export const ARTICLE_PROFILE_SHAPES = [
  "sheet",
  "sheet_part",
  "flat_bar",
  "round_bar",
  "square_bar",
  "hex_bar",
  "round_tube",
  "rect_tube",
  "standard_profile",
] as const satisfies readonly ArticleProfileShape[];

// Whether the article's Vikt per meter counts for the form: not for a
// plåtdetalj, which has no length to weigh by the metre.
export function kgPerMeterApplies(shape: ArticleProfileShape): boolean {
  return shape !== "sheet_part";
}

// The plåtdetalj's area in mm² (holes left out).
function partArea(value: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new WeightInputError("Arean måste vara ett tal större än 0 (mm²).");
  return value;
}

// The form's dimensions make a weight: a cross section, or a plåtdetalj's
// thickness and area (a standard profile has none). Throws WeightInputError
// with the Swedish text — the schema's and the card's check.
export function checkArticleProfile(profile: ArticleProfile): void {
  if (profile.shape === "standard_profile") return;
  if (profile.shape === "sheet_part") {
    dimension(profile.thickness, "Tjocklek");
    partArea(profile.area);
    return;
  }
  crossSectionArea(profile);
}

// The weights the form gives, in kg (null = that measure does not apply or
// a figure is missing): per metre of length (plåt: of the sheet's length at
// its width; never a plåtdetalj), per m² (plåt and plåtdetalj) and per piece
// (with a length; a plåtdetalj always).
export interface ProfileWeights {
  perMeter: number | null;
  perSquareMeter: number | null;
  perPiece: number | null;
}

// kgPerMeter is the article's Vikt per meter: a standard profile's weight of
// either kind, and for any other form but a plåtdetalj the theoretical
// (trade) weight when it is given — the supplier's table wins over form ×
// handelsdensitet; the real weight is always the form with the physical
// density. Null when the weight
// cannot be had: no density in the chain for the kind (standard_profile: no
// Vikt per meter). Throws WeightInputError for dimensions that are not a
// cross section.
export function articleProfileWeights(
  profile: ArticleProfile,
  source: DensitySource,
  kind: DensityKind,
  kgPerMeter: number | null = null
): ProfileWeights | null {
  const length = profile.length ?? null;
  const own = kgPerMeterApplies(profile.shape) ? articleKgPerMeter(kgPerMeter) : null;
  if (profile.shape === "sheet_part") {
    // area mm² × t mm = mm³; × 10⁻⁶ dm³/mm³ × kg/dm³. Per m²: t dm³.
    const t = dimension(profile.thickness, "Tjocklek");
    const area = partArea(profile.area);
    const density = densityOf(source, kind);
    if (density == null) return null;
    return { perMeter: null, perSquareMeter: t * density, perPiece: (area * t * density) / 1e6 };
  }
  if (profile.shape === "standard_profile") {
    if (own == null) return null;
    return { perMeter: own, perSquareMeter: null, perPiece: length == null ? null : weightFromKgPerMeter(own, length, "mm") };
  }
  if (kind === "trade" && own != null) {
    // The dimensions must still be a cross section.
    crossSectionArea(profile);
    return {
      perMeter: own,
      // A sheet's kg/m is over its width b mm: kg/m² = kg/m × 1 000 / b.
      perSquareMeter: profile.shape === "sheet" ? (own * 1000) / profile.width : null,
      perPiece: length == null ? null : weightFromKgPerMeter(own, length, "mm"),
    };
  }
  const density = densityOf(source, kind);
  if (density == null) return null;
  const area = crossSectionArea(profile);
  return {
    perMeter: (area * density) / 1000,
    // t mm × 1 m² = t dm³.
    perSquareMeter: profile.shape === "sheet" ? profile.thickness * density : null,
    perPiece: length == null ? null : (area * lengthInMm(length, "mm") * density) / 1e6,
  };
}

// What ONE base unit of the article weighs (Vikt (kg) is per base unit), by
// the unit's code: a length unit scales the weight per metre, m2 is plåtens
// kg/m², a mass unit is its own mass and st is one piece. Null when the unit
// says nothing about the weight (förp, tim, l, a code of the user's own …)
// or the measure it needs is missing.
const LENGTH_UNIT_METRES = new Map<string, number>([
  ["mm", 0.001],
  ["cm", 0.01],
  ["dm", 0.1],
  ["m", 1],
]);
const AREA_UNITS = new Set(["m2", "m²"]);
const MASS_UNIT_KG = new Map<string, number>([
  ["g", 0.001],
  ["kg", 1],
  ["t", 1000],
  ["ton", 1000],
]);
const PIECE_UNITS = new Set(["st", "styck", "pcs"]);

// A mass unit (g, kg, t): the quantity already is the weight — a row in kg
// needs no theoretical weight to be priced per kg.
export function isMassUnit(unitCode: string): boolean {
  return MASS_UNIT_KG.has(unitCode.trim().toLowerCase());
}

export function weightPerUnit(weights: ProfileWeights, unitCode: string): number | null {
  const code = unitCode.trim().toLowerCase();
  const metres = LENGTH_UNIT_METRES.get(code);
  if (metres !== undefined) return weights.perMeter == null ? null : weights.perMeter * metres;
  if (AREA_UNITS.has(code)) return weights.perSquareMeter;
  const kg = MASS_UNIT_KG.get(code);
  if (kg !== undefined) return kg;
  if (PIECE_UNITS.has(code)) return weights.perPiece;
  return null;
}
