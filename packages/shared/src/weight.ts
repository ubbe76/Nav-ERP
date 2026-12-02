import { roundToDecimals } from "./money.js";

// Viktberäkning för plåt, stång och rör (materialdensitet, 2026-12-02).
// Pure functions: dimensions in millimetres, lengths in mm or m, density in
// kg/dm³, weights in kg. Every weight function takes the density KIND, so
// the same code gives the real weight (fysisk densitet — freight, lifting,
// the article's weight from a CAD volume) and the theoretical weight the
// steel trade prices and invoices by (handelsdensitet, e.g. 7,85 for carbon
// steel and 8,00 for austenitic stainless whatever the real density is).
//
// Beams and standard profiles (HEA, IPE, UPE, L …) are NOT computed from a
// density: the catalogue's kg/m is stored on the article (Vikt per meter)
// and weightFromKgPerMeter multiplies it by the length.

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
  // Fyrkant-/rektangelrör B × H × t with rounded corners (EN 10219-2): the
  // outer and inner corner radii default to 2t and t (cold formed).
  | { shape: "rect_tube"; width: number; height: number; wall: number; outerRadius?: number; innerRadius?: number };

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
      // EN 10219-2: A = 2t(B + H − 2t) − (4 − π)(ro² − ri²).
      const B = dimension(profile.width, "Bredd");
      const H = dimension(profile.height, "Höjd");
      const t = dimension(profile.wall, "Godstjocklek");
      if (t > Math.min(B, H) / 2) throw new WeightInputError("Godstjockleken kan inte vara större än halva den minsta sidan.");
      const ro = profile.outerRadius ?? 2 * t;
      const ri = profile.innerRadius ?? t;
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
