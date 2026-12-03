import { round4 } from "@navet/shared";
import type { MaterialLibraryEntry } from "./material-library.js";

// Handelsdensitet pre-filled by Hämta Navs materiallista (the user's rules
// 2026-12-02). The trade does not weigh by the real density: carbon and
// structural steel by 7,85 (the EN convention, also hot-dip galvanized),
// austenitic stainless by 8,00 (real ≈ 7,9 for 1.4301), aluminium by 2,70
// (preliminary — verify against the supplier). Every other material is left
// empty, and the lookup then falls back to the physical density. Pure — the
// import calls it for each entry whose Handelsdensitet no user has changed.
// The list holds facts; this is Nav's rule on top of them.

export const CARBON_STEEL_TRADE_DENSITY = 7.85;
export const AUSTENITIC_STAINLESS_TRADE_DENSITY = 8.0;
export const ALUMINIUM_TRADE_DENSITY = 2.7;
// Within this of 2,70, inclusive (compared in four decimals, as stored).
const ALUMINIUM_TOLERANCE = 0.05;

// Structural steel, sheet and tube: always 7,85.
const STRUCTURAL_STEEL_KINDS: ReadonlySet<string> = new Set([
  "Olegerat stål",
  "Konstruktionsstål",
  "Maskinstål",
  "Normaliserat finkornsstål",
  "Höghållfast seghärdat stål",
  "Konstruktionsrör",
  "Kallformningsstål",
  "Kallvalsad tunnplåt",
  "Varmvalsad tunnplåt",
  "Varmförzinkad tunnplåt",
  "Precisionsrör",
  "Tryckkärlsstål",
]);
// Seghärdnings-, sätthärdnings- och automatstål: 7,85 only when unalloyed —
// EN 10027-2 numbers 1.0xxx/1.1xxx (C45E, 28Mn6, 11SMnPb30); the alloyed
// (34CrNiMo6 = 1.6582), tool steel and cast steel/iron stay empty (the
// user's choice 2026-12-02).
const ENGINEERING_STEEL_KINDS: ReadonlySet<string> = new Set(["Seghärdningsstål", "Sätthärdningsstål", "Automatstål"]);
const UNALLOYED_STEEL_NUMBER = /^1\.[01][0-9]{3}$/;

const AUSTENITIC_KINDS: ReadonlySet<string> = new Set(["Austenitiskt", "Värmebeständigt austenitiskt"]);

export type TradeDensityFacts = Pick<MaterialLibraryEntry, "category" | "kind" | "materialNumber" | "physicalDensity">;

export function libraryTradeDensity(entry: TradeDensityFacts): number | null {
  if (entry.category === "Stål") {
    if (STRUCTURAL_STEEL_KINDS.has(entry.kind)) return CARBON_STEEL_TRADE_DENSITY;
    if (ENGINEERING_STEEL_KINDS.has(entry.kind) && entry.materialNumber != null && UNALLOYED_STEEL_NUMBER.test(entry.materialNumber)) {
      return CARBON_STEEL_TRADE_DENSITY;
    }
    return null;
  }
  if (entry.category === "Rostfritt stål") return AUSTENITIC_KINDS.has(entry.kind) ? AUSTENITIC_STAINLESS_TRADE_DENSITY : null;
  // Aluminium: 2,70 for the alloys within 0,05 of it (5754 at 2,67 and 6082
  // at 2,70 alike — FreeCAD rounded them all to 2,70 and the trade weighs
  // aluminium sheet by 2,70); a clearly heavier one (2024 at 2,78, 7075 at
  // 2,81) is left empty rather than given a figure the trade does not use.
  if (entry.category === "Aluminium" && round4(Math.abs(entry.physicalDensity - ALUMINIUM_TRADE_DENSITY)) <= ALUMINIUM_TOLERANCE) return ALUMINIUM_TRADE_DENSITY;
  return null;
}
