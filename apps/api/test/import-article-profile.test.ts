import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { articles, db, materials } from "@navet/db";
import { ARTICLE_PROFILE_SHAPES, type ArticleProfileShape } from "@navet/shared";
import { PROFILE_SHAPE_FIELDS, PROFILE_SHAPE_OPTIONS } from "../../web/lib/articleProfile.js";
import {
  materialCellTexts,
  materialsByKey,
  parseProfileShapeCell,
  parseTubeStandardCell,
  profileCells,
  profileFromCells,
  sameProfile,
  PROFILE_CELL_FIELDS,
  PROFILE_CELL_KEYS,
  PROFILE_DIMENSION_COLUMNS,
  PROFILE_DIMENSION_KEYS,
  PROFILE_SHAPE_CELLS,
  PROFILE_STANDARD_COLUMN,
  type ImportMaterial,
} from "../src/modules/import/service/article-profile-cells.js";
import {
  ARTICLE_IMPORT_FIELDS,
  planArticleImport,
  suggestArticleMapping,
  type ArticleImportDeps,
  type ExistingArticle,
} from "../src/modules/import/service/articles.js";
import { IMPORT_FIELD_HELP } from "../src/modules/import/service/field-help.js";
import {
  createImportService,
  ImportRegisterConflictError,
  ImportValidationError,
} from "../src/modules/import/service/import.service.js";
import { createImportRepository } from "../src/modules/import/repository/import.repository.js";

// Vikt per meter, Material and Form och mått in the article import (the
// card's fields from 0241/0242). The pure rules first — the cells file
// against the card's own words — then the planner and the commit.

describe("article-profile-cells — in step with the article card", () => {
  it("has the card's label for every shape, and reads it back", () => {
    expect(Object.keys(PROFILE_SHAPE_CELLS).sort()).toEqual([...ARTICLE_PROFILE_SHAPES].sort());
    for (const option of PROFILE_SHAPE_OPTIONS) {
      expect(PROFILE_SHAPE_CELLS[option.value].label, option.value).toBe(option.label);
      expect(parseProfileShapeCell(option.label), option.label).toBe(option.value);
      expect(parseProfileShapeCell(option.label.toUpperCase()), option.label).toBe(option.value);
      expect(parseProfileShapeCell(option.value), option.value).toBe(option.value);
    }
  });

  it("has the card's fields for every shape — the same keys, order and optional ones", () => {
    for (const shape of ARTICLE_PROFILE_SHAPES) {
      expect(
        PROFILE_SHAPE_CELLS[shape].dimensions.map((d) => ({ key: d.key, optional: d.optional === true })),
        shape
      ).toEqual(PROFILE_SHAPE_FIELDS[shape].fields.map((f) => ({ key: f.key, optional: f.optional === true })));
    }
  });

  it("has one column per cell the card knows, in the planner's and the template's order", () => {
    const cardKeys = new Set(ARTICLE_PROFILE_SHAPES.flatMap((shape) => PROFILE_SHAPE_FIELDS[shape].fields.map((f) => f.key)));
    expect([...PROFILE_CELL_KEYS].sort()).toEqual([...cardKeys].sort());
    expect(PROFILE_CELL_KEYS.filter((k) => k !== "standard")).toEqual([...PROFILE_DIMENSION_KEYS]);
    const fields = PROFILE_CELL_FIELDS;
    const start = ARTICLE_IMPORT_FIELDS.indexOf("profileShape") + 1;
    expect(ARTICLE_IMPORT_FIELDS.slice(start, start + fields.length)).toEqual(fields);
    expect(ARTICLE_IMPORT_FIELDS.slice(start - 4, start)).toEqual(["weight", "weightPerMeter", "material", "profileShape"]);
    for (const key of PROFILE_DIMENSION_KEYS) {
      const help = IMPORT_FIELD_HELP.articles.find((h) => h.field === PROFILE_DIMENSION_COLUMNS[key].field);
      expect(help?.header, key).toBe(PROFILE_DIMENSION_COLUMNS[key].header);
    }
    const standardHelp = IMPORT_FIELD_HELP.articles.find((h) => h.field === PROFILE_STANDARD_COLUMN.field);
    expect(standardHelp?.header).toBe(PROFILE_STANDARD_COLUMN.header);
  });

  it("reads the tube standard by name, label or code and refuses anything else", () => {
    const cases: [string, string][] = [
      ["EN 10219-2", "en10219"],
      ["EN10210-2", "en10210"],
      ["en 10305-5", "en10305"],
      ["10305-5", "en10305"],
      ["10219", "en10219"],
      ["en-10210", "en10210"],
      ["Kallformat", "en10219"],
      ["VARMFORMAT", "en10210"],
      ["Precisionsrör", "en10305"],
      ["precisionsror", "en10305"],
      ["Kallformat, EN 10219-2", "en10219"],
      ["Kallformat (KKR), EN 10219-2", "en10219"],
      ["Varmformat (VKR), EN 10210-2", "en10210"],
      ["KKR", "en10219"],
      ["vkr", "en10210"],
      ["VKR EN 10210-2", "en10210"],
      ["10219-2 KKR", "en10219"],
      ["Varmformat konstruktionsrör", "en10210"],
      ["Precisionsrör, EN 10305-5", "en10305"],
      ["en10210", "en10210"],
    ];
    for (const [cell, standard] of cases) expect(parseTubeStandardCell(cell), cell).toBe(standard);
    expect(parseTubeStandardCell("EN 10025")).toBeNull();
    expect(parseTubeStandardCell("Rör")).toBeNull();
    // A word and another standard's name do not make a standard.
    expect(parseTubeStandardCell("KKR EN 10210-2")).toBeNull();
  });

  it("builds a rect tube's standard: empty is EN 10219-2, unknown is an error, other shapes ignore it", () => {
    const tube = { width: "40", height: "20", wall: "2" };
    expect(profileFromCells("rect_tube", tube).profile).toEqual({ shape: "rect_tube", width: 40, height: 20, wall: 2 });
    expect(profileFromCells("rect_tube", { ...tube, standard: "EN 10219-2" }).profile).toEqual({
      shape: "rect_tube",
      width: 40,
      height: 20,
      wall: 2,
    });
    expect(profileFromCells("rect_tube", { ...tube, standard: "Varmformat" }).profile).toEqual({
      shape: "rect_tube",
      width: 40,
      height: 20,
      wall: 2,
      standard: "en10210",
    });
    const bad = profileFromCells("rect_tube", { ...tube, standard: "EN 10025" });
    expect(bad.profile).toBeNull();
    expect(bad.errors).toEqual(['Okänd standard i Form: standard: "EN 10025" (EN 10219-2, EN 10210-2, EN 10305-5)']);
    expect(profileFromCells("round_tube", { outerDiameter: "60", wall: "3", standard: "EN 10210-2" })).toEqual({
      profile: { shape: "round_tube", outerDiameter: 60, wall: 3 },
      errors: [],
      warnings: ["Form: standard används inte av formen Rundrör och ignoreras"],
    });
  });

  it("writes the standard of a rect tube and treats an explicit EN 10219-2 as no standard", () => {
    const plain = { shape: "rect_tube", width: 40, height: 20, wall: 2 };
    expect(profileCells(plain).standard).toBe("EN 10219-2");
    expect(profileCells({ ...plain, standard: "en10210" }).standard).toBe("EN 10210-2");
    expect(profileCells({ ...plain, standard: "en10305" }).standard).toBe("EN 10305-5");
    expect(profileCells({ shape: "round_bar", diameter: 25 }).standard).toBeNull();
    for (const standard of ["en10219", "en10210", "en10305"]) {
      const stored = { ...plain, standard };
      const cells = profileCells(stored);
      const rebuilt = profileFromCells("rect_tube", {
        ...Object.fromEntries(Object.entries(cells.dimensions).map(([k, v]) => [k, String(v)])),
        standard: cells.standard!,
      });
      expect(sameProfile(stored, rebuilt.profile!), standard).toBe(true);
    }
    const explicit = profileFromCells("rect_tube", { width: "40", height: "20", wall: "2", standard: "EN 10219-2" });
    expect(sameProfile(plain, explicit.profile!)).toBe(true);
    const hot = profileFromCells("rect_tube", { width: "40", height: "20", wall: "2", standard: "EN 10210-2" });
    expect(sameProfile(plain, hot.profile!)).toBe(false);
  });

  it("reads the synonyms and refuses anything else", () => {
    const cases: [string, ArticleProfileShape][] = [
      ["Fyrkantrör", "rect_tube"],
      ["rektangelrör", "rect_tube"],
      ["Balk", "standard_profile"],
      ["Standardprofil", "standard_profile"],
      ["  plåt ", "sheet"],
      ["RECT_TUBE", "rect_tube"],
    ];
    for (const [cell, shape] of cases) expect(parseProfileShapeCell(cell), cell).toBe(shape);
    expect(parseProfileShapeCell("Rör")).toBeNull();
    expect(parseProfileShapeCell("Triangel")).toBeNull();
  });

  it("builds the form from the shape's own cells and says what is missing, wrong or ignored", () => {
    expect(profileFromCells("round_tube", { outerDiameter: "60,3", wall: "3.2" })).toEqual({
      profile: { shape: "round_tube", outerDiameter: 60.3, wall: 3.2 },
      errors: [],
      warnings: [],
    });
    expect(profileFromCells("round_bar", { diameter: "25", length: "3000", width: "40", height: "20" })).toEqual({
      profile: { shape: "round_bar", diameter: 25, length: 3000 },
      errors: [],
      warnings: ["Form: bredd (mm), Form: höjd (mm) används inte av formen Rundstång och ignoreras"],
    });
    expect(profileFromCells("rect_tube", { width: "40", wall: "x", innerRadius: "0", length: "0" }).errors).toEqual([
      "Formen Fyrkant-/rektangelrör kräver Form: höjd (mm)",
      'Ogiltigt mått i Form: godstjocklek (mm): "x"',
      "Form: längd (mm) måste vara större än 0",
    ]);
    expect(profileFromCells("sheet", { thickness: "-1", width: "99999999" }).errors).toEqual([
      "Form: tjocklek (mm) måste vara större än 0",
      "Form: bredd (mm) är för stort (max 999999.999)",
    ]);
    // The schema's own rule in its own (Swedish) words: no cross section.
    const noSection = profileFromCells("round_tube", { outerDiameter: "10", wall: "6" });
    expect(noSection.profile).toBeNull();
    expect(noSection.errors).toHaveLength(1);
    expect(noSection.errors[0]).toMatch(/^Formen Rundrör: /);
    expect(profileFromCells("standard_profile", {})).toEqual({ profile: { shape: "standard_profile" }, errors: [], warnings: [] });
  });

  it("compares forms as the schema normalizes them, and writes a stored form as the cells that build it", () => {
    const stored = { length: 6000, wall: 2, height: 20, width: 40, shape: "rect_tube", innerRadius: 0 };
    const cells = profileCells(stored);
    expect(cells).toEqual({
      shape: "Fyrkant-/rektangelrör",
      dimensions: { width: 40, height: 20, wall: 2, innerRadius: 0, length: 6000 },
      standard: "EN 10219-2",
    });
    const rebuilt = profileFromCells("rect_tube", Object.fromEntries(Object.entries(cells.dimensions).map(([k, v]) => [k, String(v)])));
    expect(sameProfile(stored, rebuilt.profile!)).toBe(true);
    expect(sameProfile(stored, { ...rebuilt.profile!, length: 3000 } as never)).toBe(false);
    expect(sameProfile(null, rebuilt.profile!)).toBe(false);
    expect(sameProfile({ shape: "nonsense" }, rebuilt.profile!)).toBe(false);
    expect(profileCells(null)).toEqual({ shape: null, dimensions: {}, standard: null });
  });

  it("reads and writes a plåtdetalj: thickness and area, the area past the dimensions' bound", () => {
    const built = profileFromCells("sheet_part", { thickness: "3", area: "2 345 678,9" });
    expect(built).toEqual({ profile: { shape: "sheet_part", thickness: 3, area: 2345678.9 }, errors: [], warnings: [] });
    expect(profileCells(built.profile)).toEqual({ shape: "Plåtdetalj", dimensions: { thickness: 3, area: 2345678.9 }, standard: null });
    expect(profileFromCells("sheet_part", { thickness: "3" }).errors).toEqual(["Formen Plåtdetalj kräver Form: area (mm²)"]);
    expect(profileFromCells("sheet_part", { thickness: "3", area: "1", length: "6000" }).warnings).toEqual([
      "Form: längd (mm) används inte av formen Plåtdetalj och ignoreras",
    ]);
    expect(profileFromCells("sheet_part", { thickness: "3", area: "99999999999" }).errors).toEqual([
      "Form: area (mm²) är för stort (max 9999999999.99)",
    ]);
    expect(parseProfileShapeCell("plåtdetalj")).toBe("sheet_part");
    expect(parseProfileShapeCell("Laserdetalj")).toBe("sheet_part");
  });

  it("names a material by its benämning, its number when the benämning is shared, and not at all when neither is its own", () => {
    const list: ImportMaterial[] = [
      { id: "a", name: "Stål", materialNumber: "1.0038", designations: [], active: true },
      { id: "b", name: "Rostfritt", materialNumber: "1.4301", designations: [{ standard: "AISI", designation: "304" }], active: true },
      { id: "c", name: "rostfritt ", materialNumber: "1.4404", designations: [], active: true },
      { id: "d", name: "Trä", materialNumber: null, designations: [], active: true },
      { id: "e", name: "Trä", materialNumber: null, designations: [], active: false },
      // Its own number as its name: one material, not two.
      { id: "f", name: "1.4571", materialNumber: "1.4571", designations: [], active: true },
      // Another material's designation as its name is not its own.
      { id: "g", name: "AISI 304", materialNumber: "9.0304", designations: [], active: true },
    ];
    expect([...materialCellTexts(list)]).toEqual([
      ["a", "Stål"],
      ["b", "1.4301"],
      ["c", "1.4404"],
      ["d", null],
      ["e", null],
      ["f", "1.4571"],
      ["g", "9.0304"],
    ]);
  });
});

// --- the planner ---------------------------------------------------------------

const fakeMaterials: ImportMaterial[] = [
  { id: "mat-steel", name: "Konstruktionsstål", materialNumber: "1.0038", designations: [{ standard: "SS", designation: "1312" }], active: true },
  {
    id: "mat-a",
    name: "Rostfritt",
    materialNumber: "1.4301",
    designations: [
      { standard: "AISI", designation: "304" },
      { standard: "SS", designation: "2333" },
    ],
    active: true,
  },
  // Comparable to both: a cell naming it is ambiguous.
  { id: "mat-b", name: "ROSTFRITT", materialNumber: "1.4404", designations: [{ standard: "AISI", designation: "304" }], active: true },
  { id: "mat-old", name: "Utgånget", materialNumber: null, designations: [], active: false },
];
let materialLookups = 0;

function fakeDeps(existing: ExistingArticle[] = []): ArticleImportDeps {
  const unused = async (): Promise<never> => {
    throw new Error("not used in this test");
  };
  return {
    async articlesByNumber(numbers) {
      return new Map(existing.filter((a) => numbers.includes(a.articleNumber)).map((a) => [a.articleNumber, a]));
    },
    articlesByBarcode: unused,
    suppliersByNumber: unused,
    batchTrackingEnabled: unused,
    async unitsByCode() {
      return new Map([["st", { id: "unit-st", code: "st" }]]);
    },
    async groupsByCode() {
      return new Map();
    },
    async articleCodesByCode() {
      return new Map();
    },
    async resolveDefaults() {
      return { unitId: "unit-st", locationId: "loc-fallback" };
    },
    async materialsByKey() {
      materialLookups++;
      return materialsByKey(fakeMaterials);
    },
  };
}

function existingArticle(overrides: Partial<ExistingArticle> = {}): ExistingArticle {
  return {
    id: "id-1",
    articleNumber: "A-1",
    name: "Rör",
    type: "purchased",
    unitCode: "st",
    unitId: "unit-st",
    isPhantom: false,
    groupCode: null,
    standardCost: null,
    weight: null,
    surfaceTreatment: null,
    colour: null,
    active: true,
    weightPerMeter: null,
    materialId: null,
    profile: null,
    ...overrides,
  };
}

const HEADERS = [
  "Artikelnummer",
  "Benämning",
  "Vikt per meter (kg/m)",
  "Material",
  "Form",
  ...PROFILE_DIMENSION_KEYS.map((key) => PROFILE_DIMENSION_COLUMNS[key].header),
];
const MAPPING = suggestArticleMapping(HEADERS);

// A row from named cells; the rest are empty.
function row(cells: Record<string, string>): string[] {
  return HEADERS.map((header) => cells[header] ?? "");
}

describe("planArticleImport — Vikt per meter, Material and Form", () => {
  beforeEach(() => {
    materialLookups = 0;
  });

  it("maps the template's headings to the fields", () => {
    expect(MAPPING).toMatchObject({
      "Vikt per meter (kg/m)": "weightPerMeter",
      Material: "material",
      Form: "profileShape",
      "Form: bredd (mm)": "profileWidth",
      "Form: längd (mm)": "profileLength",
    });
    // A bare Bredd/Höjd/Längd is not the form's.
    expect(suggestArticleMapping(["Artikelnummer", "Bredd", "Höjd", "Längd", "Diameter"])).toMatchObject({
      Bredd: null,
      Höjd: null,
      Längd: null,
      Diameter: null,
    });
  });

  it("Vikt per meter: decimal, never negative, 0 clears, four decimals, the column's max", async () => {
    const plan = await planArticleImport(
      {
        mapping: MAPPING,
        rows: [
          row({ Artikelnummer: "N-1", Benämning: "Ett", "Vikt per meter (kg/m)": "42,3" }),
          row({ Artikelnummer: "N-2", Benämning: "Två", "Vikt per meter (kg/m)": "0" }),
          row({ Artikelnummer: "N-3", Benämning: "Tre", "Vikt per meter (kg/m)": "1,234567" }),
          row({ Artikelnummer: "N-4", Benämning: "Fyra", "Vikt per meter (kg/m)": "-1" }),
          row({ Artikelnummer: "N-5", Benämning: "Fem", "Vikt per meter (kg/m)": "tung" }),
          row({ Artikelnummer: "N-6", Benämning: "Sex", "Vikt per meter (kg/m)": "100000000" }),
          row({ Artikelnummer: "N-7", Benämning: "Sju" }),
        ],
      },
      fakeDeps()
    );
    expect(plan.creates.map((c) => [c.articleNumber, c.weightPerMeter])).toEqual([
      ["N-1", 42.3],
      ["N-2", undefined],
      ["N-3", 1.2346],
      ["N-7", undefined],
    ]);
    expect(plan.rows[2]!.warnings).toEqual(["Vikt per meter 1,234567 avrundas till 1.2346 (högst 4 decimaler)"]);
    expect(plan.rows[3]!.errors).toEqual(["Vikt per meter kan inte vara negativ"]);
    expect(plan.rows[4]!.errors).toEqual(['Ogiltig vikt per meter: "tung"']);
    expect(plan.rows[5]!.errors).toEqual(["Vikt per meter är för stor (max 99999999.9999)"]);
    // No Material cell in the file: the register is never read.
    expect(materialLookups).toBe(0);
  });

  it("Vikt per meter on update: only a change is staged, 0 clears, an empty cell leaves it", async () => {
    const plan = async (cell: string) =>
      (
        await planArticleImport(
          { mapping: MAPPING, rows: [row({ Artikelnummer: "A-1", "Vikt per meter (kg/m)": cell })] },
          fakeDeps([existingArticle({ weightPerMeter: "42.3000" })])
        )
      ).updates[0]!.patch;
    expect(await plan("42,3")).toEqual({});
    expect(await plan("")).toEqual({});
    expect(await plan("0")).toEqual({ weightPerMeter: null });
    expect(await plan("7,85")).toEqual({ weightPerMeter: 7.85 });
  });

  it("Material: benämning, materialnummer or a designation, case-insensitive — unknown, ambiguous and inactive are row errors", async () => {
    const plan = await planArticleImport(
      {
        mapping: MAPPING,
        rows: [
          row({ Artikelnummer: "M-1", Benämning: "Ett", Material: "konstruktionsSTÅL" }),
          row({ Artikelnummer: "M-2", Benämning: "Två", Material: "1.4404" }),
          row({ Artikelnummer: "M-3", Benämning: "Tre", Material: "Rostfritt" }),
          row({ Artikelnummer: "M-4", Benämning: "Fyra", Material: "Titan" }),
          row({ Artikelnummer: "M-5", Benämning: "Fem", Material: "Utgånget" }),
          row({ Artikelnummer: "M-6", Benämning: "Sex" }),
          // Andra beteckningar: with the standard, without the space, alone.
          row({ Artikelnummer: "M-7", Benämning: "Sju", Material: "ss  2333" }),
          row({ Artikelnummer: "M-8", Benämning: "Åtta", Material: "SS2333" }),
          row({ Artikelnummer: "M-9", Benämning: "Nio", Material: "1312" }),
          row({ Artikelnummer: "M-10", Benämning: "Tio", Material: "AISI 304" }),
        ],
      },
      fakeDeps()
    );
    expect(plan.creates.map((c) => [c.articleNumber, c.materialId])).toEqual([
      ["M-1", "mat-steel"],
      ["M-2", "mat-b"],
      ["M-6", undefined],
      ["M-7", "mat-a"],
      ["M-8", "mat-a"],
      ["M-9", "mat-steel"],
    ]);
    expect(plan.rows[9]!.errors).toEqual([
      "Materialet 'AISI 304' är inte entydigt (2 material har den benämningen, det numret eller den beteckningen) — ange materialnumret",
    ]);
    expect(plan.rows[2]!.errors).toEqual([
      "Materialet 'Rostfritt' är inte entydigt (2 material har den benämningen, det numret eller den beteckningen) — ange materialnumret",
    ]);
    expect(plan.rows[3]!.errors).toEqual(["Okänt material 'Titan' — lägg till det under Artiklar → Material"]);
    expect(plan.rows[4]!.errors).toEqual([
      "Materialet Utgånget är inaktivt — aktivera det under Artiklar → Material eller välj ett annat",
    ]);
    expect(materialLookups).toBe(1);
  });

  it("Material on update: an inactive material may stay where it is, an unchanged one is not staged, an empty cell leaves it", async () => {
    const plan = (materialId: string | null, cell: string) =>
      planArticleImport(
        { mapping: MAPPING, rows: [row({ Artikelnummer: "A-1", Material: cell })] },
        fakeDeps([existingArticle({ materialId })])
      );
    expect((await plan("mat-old", "Utgånget")).updates[0]!.patch).toEqual({});
    expect((await plan("mat-steel", "Utgånget")).rows[0]!.errors).toHaveLength(1);
    expect((await plan("mat-steel", "1.0038")).updates[0]!.patch).toEqual({});
    expect((await plan("mat-steel", "")).updates[0]!.patch).toEqual({});
    expect((await plan("mat-steel", "1.4301")).updates[0]!.patch).toEqual({ materialId: "mat-a" });
  });

  it("Form: written as a whole from the row, replaces the stored form, and is not staged when it is the same", async () => {
    const stored = { shape: "rect_tube", width: 40, height: 20, wall: 2, outerRadius: 4, length: 6000 };
    const plan = (cells: Record<string, string>, profile: unknown = stored) =>
      planArticleImport({ mapping: MAPPING, rows: [row({ Artikelnummer: "A-1", ...cells })] }, fakeDeps([existingArticle({ profile })]));

    const same = await plan({
      Form: "fyrkantrör",
      "Form: bredd (mm)": "40",
      "Form: höjd (mm)": "20,0",
      "Form: godstjocklek (mm)": "2",
      "Form: ytterradie (mm)": "4",
      "Form: längd (mm)": "6000",
    });
    expect(same.updates[0]!.patch).toEqual({});
    expect(same.rows[0]!.values).toMatchObject({ profileShape: "Fyrkant-/rektangelrör", profileWidth: 40, profileLength: 6000 });

    // The empty optional cells (radius, length) are not in the new form.
    const replaced = await plan({ Form: "Fyrkant-/rektangelrör", "Form: bredd (mm)": "40", "Form: höjd (mm)": "20", "Form: godstjocklek (mm)": "2" });
    expect(replaced.updates[0]!.patch).toEqual({ profile: { shape: "rect_tube", width: 40, height: 20, wall: 2 } });

    // Another shape: the tube's cells left on the row are ignored with a warning.
    const other = await plan({ Form: "Rundstång", "Form: diameter (mm)": "25", "Form: godstjocklek (mm)": "2" });
    expect(other.updates[0]!.patch).toEqual({ profile: { shape: "round_bar", diameter: 25 } });
    expect(other.rows[0]!.warnings).toEqual(["Form: godstjocklek (mm) används inte av formen Rundstång och ignoreras"]);

    // No Form: nothing is touched, and dimensions alone only warn.
    expect((await plan({})).updates[0]!.patch).toEqual({});
    const loose = await plan({ "Form: bredd (mm)": "50" });
    expect(loose.updates[0]!.patch).toEqual({});
    expect(loose.rows[0]!.warnings).toEqual(["Måtten läses bara tillsammans med Form — de ignoreras"]);
  });

  it("Form: an unknown word and a form the schema refuses are row errors", async () => {
    const plan = await planArticleImport(
      {
        mapping: MAPPING,
        rows: [
          row({ Artikelnummer: "F-1", Benämning: "Ett", Form: "Triangel" }),
          row({ Artikelnummer: "F-2", Benämning: "Två", Form: "Rundrör", "Form: ytterdiameter (mm)": "60,3" }),
          row({ Artikelnummer: "F-3", Benämning: "Tre", Form: "Rundrör", "Form: ytterdiameter (mm)": "10", "Form: godstjocklek (mm)": "6" }),
          row({ Artikelnummer: "F-4", Benämning: "Fyra", Form: "Balk", "Form: längd (mm)": "12000" }),
        ],
      },
      fakeDeps()
    );
    expect(plan.rows[0]!.errors).toEqual([
      'Okänd form: "Triangel" (Plåt, Plåtdetalj, Plattstång, Rundstång, Fyrkantstång, Sexkantstång, Rundrör, Fyrkant-/rektangelrör, Balk/standardprofil)',
    ]);
    expect(plan.rows[1]!.errors).toEqual(["Formen Rundrör kräver Form: godstjocklek (mm)"]);
    expect(plan.rows[2]!.errors).toHaveLength(1);
    expect(plan.rows[2]!.errors[0]).toMatch(/^Formen Rundrör: /);
    expect(plan.creates).toEqual([expect.objectContaining({ articleNumber: "F-4", profile: { shape: "standard_profile", length: 12000 } })]);
  });
});

// --- the commit ----------------------------------------------------------------

const importRepo = createImportRepository(db);
const importService = createImportService(importRepo);
const TRUNCATE = sql`TRUNCATE material_supplier_densities, materials, bom_components, stock_transactions, articles CASCADE`;

describe("article import — Vikt per meter, Material and Form in the database", () => {
  beforeEach(async () => {
    await db.execute(TRUNCATE);
  });
  afterAll(async () => {
    await db.execute(TRUNCATE);
  });

  const stored = async (articleNumber: string) =>
    (
      await db
        .select({ weightPerMeter: articles.weightPerMeter, materialId: articles.materialId, profile: articles.profile })
        .from(articles)
        .where(eq(articles.articleNumber, articleNumber))
    )[0];
  const commit = (cells: Record<string, string>) =>
    importService.commit("articles", { mapping: MAPPING, rows: [row(cells)], defaults: { articleType: "purchased" } });

  it("stores the three on create, changes them on update, and never clears material or form", async () => {
    const [steel, stainless] = await db
      .insert(materials)
      .values([
        { name: "Provstål", materialNumber: "9.0001" },
        { name: "Provrostfritt", materialNumber: "9.0002" },
      ])
      .returning();

    await commit({
      Artikelnummer: "DB-1",
      Benämning: "Provrör 40×20×2",
      "Vikt per meter (kg/m)": "1,68",
      Material: "provstål",
      Form: "Fyrkant-/rektangelrör",
      "Form: bredd (mm)": "40",
      "Form: höjd (mm)": "20",
      "Form: godstjocklek (mm)": "2",
      "Form: längd (mm)": "6000",
    });
    expect(await stored("DB-1")).toEqual({
      weightPerMeter: "1.6800",
      materialId: steel!.id,
      profile: { shape: "rect_tube", width: 40, height: 20, wall: 2, length: 6000 },
    });

    // Empty cells: all three stay.
    await commit({ Artikelnummer: "DB-1" });
    expect(await stored("DB-1")).toMatchObject({ weightPerMeter: "1.6800", materialId: steel!.id });
    expect((await stored("DB-1"))!.profile).toMatchObject({ shape: "rect_tube" });

    // 0 clears Vikt per meter; the material by its number; the form replaced as a whole.
    await commit({ Artikelnummer: "DB-1", "Vikt per meter (kg/m)": "0", Material: "9.0002", Form: "Rundstång", "Form: diameter (mm)": "25" });
    expect(await stored("DB-1")).toEqual({
      weightPerMeter: null,
      materialId: stainless!.id,
      profile: { shape: "round_bar", diameter: 25 },
    });
  });

  it("the repository's lookups carry the stored values and the register", async () => {
    const [steel] = await db.insert(materials).values({ name: "Provstål", materialNumber: "9.0001", active: false }).returning();
    await commit({ Artikelnummer: "DB-2", Benämning: "Balk", "Vikt per meter (kg/m)": "42,3", Form: "Balk" });
    expect((await importRepo.articlesByNumber(["DB-2"])).get("DB-2")).toMatchObject({
      weightPerMeter: "42.3000",
      materialId: null,
      profile: { shape: "standard_profile" },
    });
    const byKey = await importRepo.materialsByKey();
    expect(byKey.get("provstål")).toEqual([{ id: steel!.id, name: "Provstål", materialNumber: "9.0001", designations: [], active: false }]);
    expect(byKey.get("9.0001")).toHaveLength(1);
    // Andra beteckningar from the column.
    await db.update(materials).set({ designations: [{ standard: "SS", designation: "9001" }] }).where(eq(materials.id, steel!.id));
    expect((await importRepo.materialsByKey()).get("ss 9001")).toEqual([expect.objectContaining({ id: steel!.id })]);

    // An inactive material cannot be newly chosen — the commit refuses the file.
    await expect(commit({ Artikelnummer: "DB-2", Material: "Provstål" })).rejects.toBeInstanceOf(ImportValidationError);
    // …but stays on the article that already has it.
    await db.update(articles).set({ materialId: steel!.id }).where(eq(articles.articleNumber, "DB-2"));
    await commit({ Artikelnummer: "DB-2", Material: "Provstål" });
    expect((await stored("DB-2"))!.materialId).toBe(steel!.id);
  });

  it("a material deleted between the plan and the write is a conflict, not a crash — and nothing is written", async () => {
    const [steel] = await db.insert(materials).values({ name: "Provstål" }).returning();
    const plan = await planArticleImport(
      {
        mapping: MAPPING,
        rows: [row({ Artikelnummer: "DB-3", Benämning: "Ny", Material: "Provstål" })],
        defaults: { articleType: "purchased" },
      },
      importRepo
    );
    expect(plan.creates[0]).toMatchObject({ materialId: steel!.id });
    await db.delete(materials).where(eq(materials.id, steel!.id));
    await expect(importRepo.executeArticlePlan(plan)).rejects.toBeInstanceOf(ImportRegisterConflictError);
    expect(await stored("DB-3")).toBeUndefined();
  });
});
