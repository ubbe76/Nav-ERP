// Handelsdensitet pre-filled by the FreeCAD import (the user's rules
// 2026-12-02). The trade does not weigh by the real density: carbon and
// structural steel by 7,85 (the EN convention, also hot-dip galvanized),
// austenitic stainless by 8,00 (real ≈ 7,9 for 1.4301), aluminium by 2,70
// (preliminary — verify against the supplier). Every other card is left
// empty, and the lookup then falls back to the physical density. Pure — the
// import calls it for each card whose Handelsdensitet no user has changed.

export const CARBON_STEEL_TRADE_DENSITY = 7.85;
export const AUSTENITIC_STAINLESS_TRADE_DENSITY = 8.0;
export const ALUMINIUM_TRADE_DENSITY = 2.7;

// FreeCAD's KindOfMaterial for the structural (S-) steels.
const STRUCTURAL_STEEL_KINDS = new Set(["Mild steel", "Fine grain steel", "Cold forming steel"]);
// Seghärdnings- och sätthärdningsstål: 7,85 only when unalloyed — EN 10027-2
// numbers 1.0xxx/1.1xxx (C45E, 28Mn6); the alloyed (34CrNiMo6 = 1.6582) and
// cast steel/iron stay empty (the user's choice 2026-12-02).
const ENGINEERING_STEEL_KINDS = new Set(["Heat-treatable steel", "Case-hardened steel"]);
const UNALLOYED_STEEL_NUMBER = /^1\.[01][0-9]{3}$/;

// Austenitic stainless grades by EN number. FreeCAD's KindOfMaterial says
// "Stainless steel" for martensitic (1.4122, 1.4313) and duplex (1.4362) as
// well, so the number decides.
export const AUSTENITIC_STAINLESS_NUMBERS: ReadonlySet<string> = new Set([
  "1.4301", // X5CrNi18-10 (304)
  "1.4303", // X4CrNi18-12 (305)
  "1.4305", // X8CrNiS18-9 (303)
  "1.4306", // X2CrNi19-11 (304L)
  "1.4307", // X2CrNi18-9 (304L)
  "1.4310", // X10CrNi18-8 (301)
  "1.4311", // X2CrNiN18-10 (304LN)
  "1.4318", // X2CrNiN18-7 (301LN)
  "1.4401", // X5CrNiMo17-12-2 (316)
  "1.4404", // X2CrNiMo17-12-2 (316L)
  "1.4406", // X2CrNiMoN17-11-2 (316LN)
  "1.4429", // X2CrNiMoN17-13-3 (316LN)
  "1.4432", // X2CrNiMo17-12-3 (316L)
  "1.4435", // X2CrNiMo18-14-3 (316L)
  "1.4436", // X3CrNiMo17-13-3 (316)
  "1.4438", // X2CrNiMo18-15-4 (317L)
  "1.4439", // X2CrNiMoN17-13-5 (317LMN)
  "1.4539", // X1NiCrMoCu25-20-5 (904L)
  "1.4541", // X6CrNiTi18-10 (321)
  "1.4550", // X6CrNiNb18-10 (347)
  "1.4567", // X3CrNiCu18-9-4
  "1.4571", // X6CrNiMoTi17-12-2 (316Ti)
  "1.4828", // X15CrNiSi20-12
  "1.4841", // X15CrNiSi25-21 (314)
  "1.4845", // X8CrNi25-21 (310S)
]);

export interface TradeDensityFacts {
  category: string | null;
  kindOfMaterial: string | null;
  materialNumber: string | null;
  physicalDensity: number | null;
}

export function freecadTradeDensity(card: TradeDensityFacts): number | null {
  const number = card.materialNumber;
  if (number != null && AUSTENITIC_STAINLESS_NUMBERS.has(number)) return AUSTENITIC_STAINLESS_TRADE_DENSITY;
  if (card.category === "Metal/Steel") {
    const kind = card.kindOfMaterial ?? "";
    if (STRUCTURAL_STEEL_KINDS.has(kind)) return CARBON_STEEL_TRADE_DENSITY;
    if (ENGINEERING_STEEL_KINDS.has(kind) && number != null && UNALLOYED_STEEL_NUMBER.test(number)) return CARBON_STEEL_TRADE_DENSITY;
    return null;
  }
  // Aluminium: 2,70 for the alloys that are 2,70; a heavier one (7075 at
  // 2,81) is left empty rather than given a figure the trade does not use.
  if (card.category === "Metal/Aluminum" && card.physicalDensity != null && Math.abs(card.physicalDensity - ALUMINIUM_TRADE_DENSITY) <= 0.02) {
    return ALUMINIUM_TRADE_DENSITY;
  }
  return null;
}
