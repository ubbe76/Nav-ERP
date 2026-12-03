import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  categoryOf,
  freecadCard,
  normalizeMaterialNumber,
  parseDensity,
  resolveFreecadCards,
} from "../src/modules/material/service/freecad-cards.js";
import { AUSTENITIC_STAINLESS_NUMBERS, freecadTradeDensity } from "../src/modules/material/service/trade-density-rules.js";
import { FREECAD_MATERIALS, FREECAD_SOURCE } from "../src/modules/material/data/freecad-materials.js";
import { freecadImportValues } from "../src/modules/material/service/material.service.js";
import {
  FREECAD_ATTRIBUTION_PATH,
  FREECAD_CARD_LICENSES,
  freecadAttributionMarkdown,
} from "../src/modules/material/service/freecad-attribution.js";

// FreeCAD's material cards → the bundled data file → the import's values.
// The cards here are made up in FreeCAD's format (YAML despite .FCMat),
// parsed the way the generator parses them (failsafe: every value a string).

const card = (yaml: string, path: string) => freecadCard(parse(yaml, { schema: "failsafe" }), path);

const S235 = `
General:
  UUID: "4a96627d-0000-4000-8000-000000000001"
  Author: "Någon"
  License: "LGPL-2.0-or-later"
  Name: "S235JR"
Inherits:
  Steel:
    UUID: "4a96627d-0000-4000-8000-0000000000ff"
Models:
  MaterialStandard:
    UUID: '1e2c0088-904a-4537-925f-64064c07d700'
    KindOfMaterial: "Mild steel"
    MaterialNumber: "1.0037"
    StandardCode: "EN 10025"
  LinearElastic:
    UUID: '7b561d1d-fb9b-44f6-9da9-56a4f74d7536'
    Density: "7800 kg/m^3"
    YieldStrength: "235 MPa"
`;

describe("one card", () => {
  it("reads name, number, standard, kind, the folder as category and the density in kg/dm³", () => {
    expect(card(S235, "Metal/Steel/Steel-S235JR.FCMat")).toEqual({
      uuid: "4a96627d-0000-4000-8000-000000000001",
      name: "S235JR",
      category: "Metal/Steel",
      materialNumber: "1.0037",
      standardCode: "EN 10025",
      kindOfMaterial: "Mild steel",
      density: 7.8,
      inherits: ["4a96627d-0000-4000-8000-0000000000ff"],
      license: "LGPL-2.0-or-later",
      author: "Någon",
      file: "Metal/Steel/Steel-S235JR.FCMat",
    });
  });

  it("finds Density under any model and reads FreeCAD's number forms", () => {
    const wood = `
General:
  UUID: "b588224e-0000-4000-8000-000000000002"
  Name: "Wood"
Models:
  Density:
    UUID: '454661e5-265b-4320-8e6f-fcf6223ac3af'
    Density: "700 kg/m^3"
`;
    expect(card(wood, "Wood/Wood-Generic.FCMat")?.density).toBe(0.7);
    expect(parseDensity("1200,00 kg/m^3")).toBe(1.2);
    expect(parseDensity("1750.000 kg/m^3")).toBe(1.75);
    expect(parseDensity("7.85 g/cm^3")).toBe(7.85);
    expect(parseDensity("7.85 kg/dm^3")).toBe(7.85);
    expect(parseDensity("7874 kg/m3")).toBe(7.874);
    expect(parseDensity("7800 lb/ft^3")).toBeNull();
    expect(parseDensity("tung")).toBeNull();
    expect(parseDensity("0 kg/m^3")).toBeNull();
  });

  it("keeps an unquoted number's zeros and pads the ones FreeCAD lost (1.117 is 28Mn6 = 1.1170)", () => {
    const unquoted = S235.replace('MaterialNumber: "1.0037"', "MaterialNumber: 1.1170");
    expect(card(unquoted, "Metal/Steel/x.FCMat")?.materialNumber).toBe("1.1170");
    expect(normalizeMaterialNumber("1.117")).toBe("1.1170");
    expect(normalizeMaterialNumber("0.601")).toBe("0.6010");
    expect(normalizeMaterialNumber("1.89")).toBe("1.8900");
    expect(normalizeMaterialNumber("1.4301")).toBe("1.4301");
    expect(normalizeMaterialNumber("3.3535.26")).toBe("3.3535.26");
    expect(normalizeMaterialNumber("A96061")).toBe("A96061");
    expect(normalizeMaterialNumber(null)).toBeNull();
  });

  it("skips a card without UUID or name, and Standard/Default.FCMat (no category folder)", () => {
    expect(card(S235, "Default.FCMat")).toBeNull();
    expect(categoryOf("Default.FCMat")).toBeNull();
    expect(card(S235.replace('  Name: "S235JR"\n', ""), "Metal/Steel/x.FCMat")).toBeNull();
    expect(card("just text", "Metal/Steel/x.FCMat")).toBeNull();
  });
});

describe("inheritance", () => {
  it("a card without a density takes its parent's, up the chain; a chain without one is left out", () => {
    const base = (uuid: string, name: string, density: string | null, parent: string | null) =>
      card(
        `
General:
  UUID: "${uuid}"
  Name: "${name}"
${parent ? `Inherits:\n  P:\n    UUID: "${parent}"\n` : ""}Models:
  LinearElastic:
    UUID: 'x'
${density ? `    Density: "${density}"` : '    PoissonRatio: "0.3"'}
`,
        `Metal/Steel/${name}.FCMat`
      )!;
    const records = resolveFreecadCards([
      base("c", "Grandchild", null, "b"),
      base("b", "Child", null, "a"),
      base("a", "Parent", "7850 kg/m^3", null),
      base("x", "Orphan", null, "missing"),
      base("loop1", "Loop1", null, "loop2"),
      base("loop2", "Loop2", null, "loop1"),
    ]);
    expect(records.map((r) => [r.name, r.physicalDensity])).toEqual([
      ["Child", 7.85],
      ["Grandchild", 7.85],
      ["Parent", 7.85],
    ]);
  });
});

describe("handelsdensitet by category (the user's rules 2026-12-02)", () => {
  const steel = (kind: string | null, number: string | null) =>
    freecadTradeDensity({ category: "Metal/Steel", kindOfMaterial: kind, materialNumber: number, physicalDensity: 7.8 });

  it("S-stål (mild, finkorn, kallformning) and unalloyed seghärdnings-/sätthärdningsstål: 7,85", () => {
    expect(steel("Mild steel", "1.0037")).toBe(7.85);
    expect(steel("Fine grain steel", "1.8902")).toBe(7.85);
    expect(steel("Cold forming steel", "1.0978")).toBe(7.85);
    expect(steel("Heat-treatable steel", "1.1191")).toBe(7.85);
    expect(steel("Case-hardened steel", "1.0401")).toBe(7.85);
  });

  it("alloyed, cast and generic steel stay empty", () => {
    expect(steel("Heat-treatable steel", "1.6582")).toBeNull();
    expect(steel("Case-hardened steel", "1.5919")).toBeNull();
    expect(steel("Heat-treatable steel", null)).toBeNull();
    expect(steel("Cast steel", "1.0420")).toBeNull();
    expect(steel("Cast iron", "0.6020")).toBeNull();
    expect(steel(null, null)).toBeNull();
  });

  it("austenitic stainless by number: 8,00 — martensitic and duplex stay empty", () => {
    expect(steel("Stainless steel", "1.4301")).toBe(8);
    expect(steel("Stainless steel", "1.4404")).toBe(8);
    expect(steel("Stainless steel", "1.4541")).toBe(8);
    expect(steel("Stainless steel", "1.4122")).toBeNull();
    expect(steel("Stainless steel", "1.4313")).toBeNull();
    expect(steel("Stainless steel", "1.4362")).toBeNull();
    expect(AUSTENITIC_STAINLESS_NUMBERS.has("1.4301")).toBe(true);
  });

  it("aluminium 2,70 for the 2,70 alloys; 7075 at 2,81 and other categories stay empty", () => {
    const aluminium = (density: number) => freecadTradeDensity({ category: "Metal/Aluminum", kindOfMaterial: "Aluminium", materialNumber: null, physicalDensity: density });
    expect(aluminium(2.7)).toBe(2.7);
    expect(aluminium(2.81)).toBeNull();
    expect(freecadTradeDensity({ category: "Metal/Copper", kindOfMaterial: "Copper", materialNumber: null, physicalDensity: 8.96 })).toBeNull();
    expect(freecadTradeDensity({ category: "Wood", kindOfMaterial: null, materialNumber: null, physicalDensity: 0.7 })).toBeNull();
  });
});

describe("the bundled data file", () => {
  it("has FreeCAD's Standard cards with a density, unique UUIDs, the source commit and each card's license", () => {
    expect(FREECAD_MATERIALS.length).toBeGreaterThanOrEqual(130);
    expect(new Set(FREECAD_MATERIALS.map((m) => m.uuid)).size).toBe(FREECAD_MATERIALS.length);
    expect(FREECAD_SOURCE.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const material of FREECAD_MATERIALS) {
      expect(material.physicalDensity).toBeGreaterThan(0);
      expect(material.physicalDensity).toBeLessThan(25);
      expect(material.license).toBeTruthy();
      expect(material.category).not.toMatch(/^(Test|Appearance)/);
    }
    expect(FREECAD_MATERIALS.some((m) => m.name === "Default")).toBe(false);
  });

  it("gives the import the rules' trade densities: S235JR 7,85, 1.4301 and 1.4401 8,00, 7075 empty — physical stays FreeCAD's", () => {
    const values = new Map(freecadImportValues(FREECAD_MATERIALS).map((v) => [v.record.materialNumber ?? v.record.name, v]));
    expect(values.get("1.0037")).toMatchObject({ record: { name: "S235JR", physicalDensity: 7.8 }, tradeDensity: 7.85 });
    expect(values.get("1.4301")).toMatchObject({ record: { name: "X5CrNi18-10", physicalDensity: 7.8 }, tradeDensity: 8 });
    expect(values.get("1.4401")?.tradeDensity).toBe(8);
    expect(values.get("1.1170")).toMatchObject({ record: { name: "28Mn6" }, tradeDensity: 7.85 });
    expect(values.get("1.6582")?.tradeDensity).toBeNull();
    expect(values.get("A97075")).toMatchObject({ record: { physicalDensity: 2.81 }, tradeDensity: null });
    expect(values.get("A96061")?.tradeDensity).toBe(2.7);
  });

  it("is credited in licenses/FreeCAD-materials.md as the generator writes it: every card, author and license with its link", () => {
    const onDisk = readFileSync(new URL(`../../../${FREECAD_ATTRIBUTION_PATH}`, import.meta.url), "utf8");
    // Regenerate with `npm run generate:freecad-materials -w apps/api -- --attribution`.
    expect(onDisk).toBe(freecadAttributionMarkdown(FREECAD_MATERIALS, FREECAD_SOURCE));
    for (const material of FREECAD_MATERIALS) {
      // A license FreeCAD starts using needs a name and a link in FREECAD_CARD_LICENSES.
      expect(Object.keys(FREECAD_CARD_LICENSES)).toContain(material.license);
      expect(onDisk).toContain(`[${material.file}](https://github.com/FreeCAD/FreeCAD/blob/${FREECAD_SOURCE.commit}/`);
    }
    for (const { url } of Object.values(FREECAD_CARD_LICENSES)) expect(onDisk).toContain(url);
    expect(onDisk).toContain("| X5CrNi18-10 |");
    expect(onDisk).toContain("| M. Münch | LGPL 2.0 eller senare |");
  });
});

describe("the credit (freecad-attribution.ts)", () => {
  it("counts the cards per license, escapes the table and says when a card has no author or license", () => {
    const text = freecadAttributionMarkdown(
      [
        { ...FREECAD_MATERIALS[0]!, name: "A | B", file: "Metal/Steel/Ett kort.FCMat", author: null, license: "CC-BY-3.0" },
        { ...FREECAD_MATERIALS[0]!, name: "C", file: "Metal/Steel/C.FCMat", author: "N. N.", license: null },
      ],
      { commit: "abc", date: "2026-12-01" }
    );
    expect(text).toContain("| [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 1 |");
    expect(text).toContain("| ej angiven | 1 |");
    expect(text).toContain(
      "| A \\| B | [Metal/Steel/Ett kort.FCMat](https://github.com/FreeCAD/FreeCAD/blob/abc/src/Mod/Material/Resources/Materials/Standard/Metal/Steel/Ett%20kort.FCMat) | ej angiven | CC BY 3.0 |"
    );
    expect(text).toContain("| C | [Metal/Steel/C.FCMat]");
    expect(text).toContain("| N. N. | ej angiven |");
  });
});
