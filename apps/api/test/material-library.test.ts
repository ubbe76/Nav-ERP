import { describe, expect, it } from "vitest";
import { createMaterialSchema, formatMaterialDesignation, materialDesignationKey, materialDesignationsSchema } from "@navet/shared";
import { MATERIAL_LIBRARY, MATERIAL_LIBRARY_VERSION } from "../src/modules/material/data/material-library.js";
import {
  MATERIAL_LIBRARY_CATEGORIES,
  MATERIAL_LIBRARY_KINDS,
  type MaterialLibraryCategory,
  type MaterialLibraryEntry,
} from "../src/modules/material/service/material-library.js";
import { libraryTradeDensity, type TradeDensityFacts } from "../src/modules/material/service/trade-density-rules.js";

// Navs materiallista (2026-12-03): the bundled list holds to its own rules —
// one id and one name per material, Swedish categories and kinds, densities
// a material of its kind can have, designations the schema takes that do
// not repeat the name — and Nav's handelsdensitet rules on top of it. The
// import itself: materials.test.ts.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// What a material of each category can weigh (kg/dm³) — a typo in the list
// (78.5, 0.785) falls outside.
const DENSITY_RANGE: Record<MaterialLibraryCategory, [number, number]> = {
  Stål: [7.6, 8.2],
  "Rostfritt stål": [7.6, 8.1],
  Gjutjärn: [6.8, 7.5],
  Aluminium: [2.55, 2.95],
  "Koppar och kopparlegeringar": [7.4, 9.0],
  Plast: [0.85, 2.3],
  Gummi: [0.85, 2.1],
};

const byNumber = (materialNumber: string) => MATERIAL_LIBRARY.find((e) => e.materialNumber === materialNumber);
const byName = (name: string) => MATERIAL_LIBRARY.find((e) => e.name === name);

describe("Navs materiallista (the bundled data)", () => {
  it("has a date and one id, one name and one material number per material", () => {
    expect(MATERIAL_LIBRARY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(MATERIAL_LIBRARY.length).toBeGreaterThan(100);
    const ids = MATERIAL_LIBRARY.map((e) => e.id);
    for (const id of ids) expect(id, id).toMatch(UUID);
    expect(new Set(ids).size).toBe(ids.length);
    const names = MATERIAL_LIBRARY.map((e) => e.name.toLowerCase());
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    const numbers = MATERIAL_LIBRARY.flatMap((e) => (e.materialNumber ? [e.materialNumber] : []));
    expect(numbers.filter((n, i) => numbers.indexOf(n) !== i)).toEqual([]);
  });

  it("every material is in a Swedish category with one of its kinds, and covers the user's groups", () => {
    for (const entry of MATERIAL_LIBRARY) {
      expect(MATERIAL_LIBRARY_CATEGORIES, entry.name).toContain(entry.category);
      expect(MATERIAL_LIBRARY_KINDS[entry.category] as readonly string[], `${entry.name}: ${entry.kind}`).toContain(entry.kind);
    }
    // The user's choice 2026-12-03: steel, stainless and cast iron; aluminium, copper and brass; plastics and rubber
    // (cast steel waits for sources — no density for it had two).
    for (const category of MATERIAL_LIBRARY_CATEGORIES) {
      expect(MATERIAL_LIBRARY.some((e) => e.category === category), category).toBe(true);
    }
  });

  it("each density is one a material of its category can have, in at most four decimals", () => {
    for (const entry of MATERIAL_LIBRARY) {
      const [min, max] = DENSITY_RANGE[entry.category];
      expect(entry.physicalDensity, entry.name).toBeGreaterThanOrEqual(min);
      expect(entry.physicalDensity, entry.name).toBeLessThanOrEqual(max);
      expect(Number(entry.physicalDensity.toFixed(4)), entry.name).toBe(entry.physicalDensity);
    }
  });

  it("every material is one the register takes as it is (the schema's limits, trimmed designations)", () => {
    for (const entry of MATERIAL_LIBRARY) {
      const input = {
        name: entry.name,
        materialNumber: entry.materialNumber,
        standardCode: entry.standardCode,
        designations: entry.designations,
        category: entry.category,
        physicalDensity: entry.physicalDensity,
      };
      const parsed = createMaterialSchema.safeParse(input);
      expect(parsed.success, `${entry.name}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      expect(parsed.data).toMatchObject({ ...input, designations: [...entry.designations] });
      expect(materialDesignationsSchema.parse(entry.designations), entry.name).toEqual(entry.designations);
    }
  });

  it("no designation repeats the material's own name or number (they are searched already)", () => {
    for (const entry of MATERIAL_LIBRARY) {
      const own = new Set(
        [entry.name, entry.materialNumber, `EN ${entry.name}`, entry.materialNumber && `EN ${entry.materialNumber}`]
          .filter((text): text is string => !!text)
          .map((text) => text.toLowerCase().replace(/\s+/g, " "))
      );
      for (const designation of entry.designations) {
        expect(own.has(materialDesignationKey(designation)), `${entry.name}: ${formatMaterialDesignation(designation)}`).toBe(false);
      }
    }
  });

  it("has the materials the user missed from FreeCAD (common in Sweden)", () => {
    for (const name of ["S355J2", "DC01", "S355MC", "42CrMo4", "11SMnPb30", "X2CrNiMo17-12-2", "X2CrNiMoN22-5-3", "EN AW-6060", "EN AW-6082", "EN AW-5754", "CuZn39Pb3", "Cu-ETP"]) {
      expect(byName(name), name).toBeDefined();
    }
    expect(MATERIAL_LIBRARY.some((e) => e.name.startsWith("PE-HD"))).toBe(true);
    expect(MATERIAL_LIBRARY.some((e) => e.name.startsWith("EPDM"))).toBe(true);
  });
});

describe("the handelsdensitet rules (trade-density-rules.ts)", () => {
  const facts = (patch: Partial<TradeDensityFacts>): TradeDensityFacts => ({
    category: "Stål",
    kind: "Konstruktionsstål",
    materialNumber: "1.0577",
    physicalDensity: 7.85,
    ...patch,
  });

  it("7,85 for structural steel, sheet and tube; for engineering steel only unalloyed (1.0xxx/1.1xxx)", () => {
    for (const kind of ["Konstruktionsstål", "Kallformningsstål", "Varmförzinkad tunnplåt", "Konstruktionsrör", "Tryckkärlsstål", "Olegerat stål"]) {
      expect(libraryTradeDensity(facts({ kind, materialNumber: "1.8974" })), kind).toBe(7.85);
    }
    expect(libraryTradeDensity(facts({ kind: "Seghärdningsstål", materialNumber: "1.1191" }))).toBe(7.85);
    expect(libraryTradeDensity(facts({ kind: "Automatstål", materialNumber: "1.0718" }))).toBe(7.85);
    expect(libraryTradeDensity(facts({ kind: "Seghärdningsstål", materialNumber: "1.7225" }))).toBeNull();
    expect(libraryTradeDensity(facts({ kind: "Sätthärdningsstål", materialNumber: null }))).toBeNull();
    expect(libraryTradeDensity(facts({ kind: "Kallarbetsstål", materialNumber: "1.2379" }))).toBeNull();
    expect(libraryTradeDensity(facts({ category: "Gjutjärn", kind: "Gråjärn", materialNumber: "EN-JL1040", physicalDensity: 7.2 }))).toBeNull();
  });

  it("8,00 for austenitic stainless only; aluminium 2,70 within 0,05; nothing for the rest", () => {
    const stainless = (kind: string) => libraryTradeDensity(facts({ category: "Rostfritt stål", kind, materialNumber: "1.4301", physicalDensity: 7.9 }));
    expect(stainless("Austenitiskt")).toBe(8);
    expect(stainless("Värmebeständigt austenitiskt")).toBe(8);
    for (const kind of ["Ferritiskt", "Martensitiskt", "Duplex", "Utskiljningshärdande"]) expect(stainless(kind), kind).toBeNull();
    const aluminium = (physicalDensity: number) =>
      libraryTradeDensity(facts({ category: "Aluminium", kind: "Al-Mg-legering", materialNumber: null, physicalDensity }));
    expect(aluminium(2.7)).toBe(2.7);
    expect(aluminium(2.65)).toBe(2.7);
    expect(aluminium(2.75)).toBe(2.7);
    expect(aluminium(2.66)).toBe(2.7);
    expect(aluminium(2.78)).toBeNull();
    expect(aluminium(2.81)).toBeNull();
    expect(libraryTradeDensity(facts({ category: "Koppar och kopparlegeringar", kind: "Mässing", materialNumber: "CW614N", physicalDensity: 8.47 }))).toBeNull();
    expect(libraryTradeDensity(facts({ category: "Plast", kind: "Standardplast", materialNumber: null, physicalDensity: 0.95 }))).toBeNull();
  });

  it("on the bundled list: the steel trade's figures where the user's rules say so", () => {
    const trade = (entry: MaterialLibraryEntry | undefined) => {
      expect(entry).toBeDefined();
      return libraryTradeDensity(entry!);
    };
    expect(trade(byName("S355J2"))).toBe(7.85);
    expect(trade(byName("DC01"))).toBe(7.85);
    expect(trade(byName("S355MC"))).toBe(7.85);
    expect(trade(byName("C45E"))).toBe(7.85);
    expect(trade(byName("42CrMo4"))).toBeNull();
    expect(trade(byNumber("1.4301"))).toBe(8);
    expect(trade(byNumber("1.4404"))).toBe(8);
    expect(trade(byNumber("1.4462"))).toBeNull();
    expect(trade(byNumber("1.4016"))).toBeNull();
    expect(trade(byName("EN AW-6082"))).toBe(2.7);
    expect(trade(byName("EN AW-7075"))).toBeNull();
    expect(trade(byName("CuZn39Pb3"))).toBeNull();
  });
});
