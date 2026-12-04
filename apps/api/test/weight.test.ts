import { describe, expect, it } from "vitest";
import {
  articleKgPerMeter,
  articleProfileSchema,
  articleProfileWeights,
  articleTradeWeight,
  checkArticleProfile,
  crossSectionArea,
  densityOf,
  kgPerMeterApplies,
  profileWeight,
  rectTubeCornerRadii,
  resolveDensity,
  roundWeight,
  tubeCornerRadii,
  WeightInputError,
  weightFromKgPerMeter,
  weightFromVolume,
  weightPerMeter,
  weightPerUnit,
  type DensitySource,
} from "@navet/shared";

// Viktberäkning (material och densitet, 2026-12-02): the pure weight
// functions in packages/shared/src/weight.ts — mm, kg/dm³, kg — and the
// density lookup leverantör + material → material → fysisk.

const STAINLESS: DensitySource = { physicalDensity: 7.9, tradeDensity: 8.0 };
const CARBON: DensitySource = { physicalDensity: 7.8, tradeDensity: 7.85 };

describe("the user's control cases", () => {
  it("rostfri plåt 1.4301, 0,5 × 2000 × 1000 mm, handelsdensitet 8,0 → 8,0 kg (the catalogue's theoretical weight)", () => {
    const sheet = { shape: "sheet" as const, thickness: 0.5, width: 1000 };
    expect(roundWeight(profileWeight(sheet, 2000, "mm", STAINLESS, "trade")!)).toBe(8);
    expect(roundWeight(profileWeight(sheet, 2, "m", STAINLESS, "trade")!)).toBe(8);
    // The same sheet's real weight with the physical density.
    expect(roundWeight(profileWeight(sheet, 2000, "mm", STAINLESS, "physical")!)).toBe(7.9);
  });

  it("kolstålsplåt 10 × 2000 × 1000 mm, 7,85 → 157 kg", () => {
    expect(roundWeight(profileWeight({ shape: "sheet", thickness: 10, width: 1000 }, 2000, "mm", CARBON, "trade")!)).toBe(157);
  });

  it("rundrör 60,3 × 3,2 mm, 7,85 → about 4,51 kg/m", () => {
    const tube = { shape: "round_tube" as const, outerDiameter: 60.3, wall: 3.2 };
    expect(weightPerMeter(tube, CARBON, "trade")).toBeCloseTo(4.506, 3);
    expect(roundWeight(profileWeight(tube, 6, "m", CARBON, "trade")!)).toBe(27.037);
  });
});

describe("the cross sections (mm²)", () => {
  it("plåt and plattstång are the rectangle, round and square bars the obvious ones", () => {
    expect(crossSectionArea({ shape: "sheet", thickness: 2, width: 1250 })).toBe(2500);
    expect(crossSectionArea({ shape: "flat_bar", width: 50, thickness: 10 })).toBe(500);
    expect(crossSectionArea({ shape: "round_bar", diameter: 20 })).toBeCloseTo(314.159, 3);
    expect(crossSectionArea({ shape: "square_bar", side: 20 })).toBe(400);
  });

  it("sexkantstång: A = (√3/2)·s² for the nyckelvidd s", () => {
    expect(crossSectionArea({ shape: "hex_bar", acrossFlats: 24 })).toBeCloseTo(498.831, 3);
    // 24 mm hex in carbon steel: 3,92 kg/m in the trade's tables.
    expect(weightPerMeter({ shape: "hex_bar", acrossFlats: 24 }, CARBON, "trade")).toBeCloseTo(3.916, 3);
  });

  it("rundrör A = π·t·(D − t); t = D/2 is the solid bar", () => {
    expect(crossSectionArea({ shape: "round_tube", outerDiameter: 60.3, wall: 3.2 })).toBeCloseTo(574.032, 3);
    expect(crossSectionArea({ shape: "round_tube", outerDiameter: 20, wall: 10 })).toBeCloseTo(crossSectionArea({ shape: "round_bar", diameter: 20 }), 9);
  });

  it("fyrkant-/rektangelrör (EN 10219-2): A = 2t(B + H − 2t) − (4 − π)(ro² − ri²), ro = 2t and ri = t by default", () => {
    const t = 4;
    const expected = 2 * t * (100 + 50 - 2 * t) - (4 - Math.PI) * ((2 * t) ** 2 - t ** 2);
    expect(crossSectionArea({ shape: "rect_tube", width: 100, height: 50, wall: t })).toBeCloseTo(expected, 9);
    expect(expected).toBeCloseTo(1094.8, 1);
    // 100 × 50 × 4 kallformat: 8,59 kg/m with 7,85.
    expect(weightPerMeter({ shape: "rect_tube", width: 100, height: 50, wall: t }, CARBON, "trade")).toBeCloseTo(8.594, 3);
    // Own radii (a hot-finished tube, or a supplier's figures).
    const custom = crossSectionArea({ shape: "rect_tube", width: 100, height: 100, wall: 5, outerRadius: 7.5, innerRadius: 5 });
    expect(custom).toBeCloseTo(2 * 5 * (200 - 10) - (4 - Math.PI) * (7.5 ** 2 - 5 ** 2), 9);
  });

  it("EN 10219-2's radii follow the wall: 2t/t up to 6 mm, 2,5t/1,5t up to 10 mm, 3t/2t over — the trade's tables", () => {
    expect(tubeCornerRadii(6, "en10219")).toEqual({ outer: 12, inner: 6, outerMin: 9.6, outerMax: 14.4 });
    expect(tubeCornerRadii(8, "en10219")).toEqual({ outer: 20, inner: 12, outerMin: 16, outerMax: 24 });
    expect(tubeCornerRadii(12.5, "en10219")).toEqual({ outer: 37.5, inner: 25, outerMin: 30, outerMax: 45 });
    // EN 10219-2 is the default, also for a tube stored without a standard.
    expect(tubeCornerRadii(8)).toEqual(tubeCornerRadii(8, "en10219"));
    expect(crossSectionArea({ shape: "rect_tube", width: 120, height: 80, wall: 8, standard: "en10219" })).toBe(
      crossSectionArea({ shape: "rect_tube", width: 120, height: 80, wall: 8 })
    );
    // 120 × 80 × 8 is 21,4 kg/m and 200 × 200 × 12,5 is 68,3 kg/m in the
    // tables (7,85); 2t/t for every wall gave 21,8 and 69,4.
    expect(weightPerMeter({ shape: "rect_tube", width: 120, height: 80, wall: 8 }, CARBON, "trade")).toBeCloseTo(21.385, 3);
    expect(weightPerMeter({ shape: "rect_tube", width: 200, height: 200, wall: 12.5 }, CARBON, "trade")).toBeCloseTo(68.33, 2);
    // Only the outer radius given: the inner follows it (ri = ro − t).
    expect(crossSectionArea({ shape: "rect_tube", width: 100, height: 100, wall: 5, outerRadius: 7.5 })).toBeCloseTo(
      crossSectionArea({ shape: "rect_tube", width: 100, height: 100, wall: 5, outerRadius: 7.5, innerRadius: 2.5 }),
      9
    );
    // The standard's outer radius never exceeds half the smallest side.
    expect(crossSectionArea({ shape: "rect_tube", width: 30, height: 30, wall: 12 })).toBeCloseTo(
      crossSectionArea({ shape: "rect_tube", width: 30, height: 30, wall: 12, outerRadius: 15, innerRadius: 3 }),
      9
    );
  });

  it("EN 10210-2 (varmformat): ro = 1,5t / ri = t whatever the wall, the outer corner at most 3t — the hot-finished tables", () => {
    expect(tubeCornerRadii(8, "en10210")).toEqual({ outer: 12, inner: 8, outerMin: null, outerMax: 24 });
    expect(tubeCornerRadii(12.5, "en10210")).toEqual({ outer: 18.75, inner: 12.5, outerMin: null, outerMax: 37.5 });
    // 120 × 80 × 8 is 22,6 kg/m and 100 × 100 × 10 is 27,4 kg/m in the
    // hot-finished tables (7,85) — the cold-formed 120 × 80 × 8 is 21,4.
    expect(weightPerMeter({ shape: "rect_tube", width: 120, height: 80, wall: 8, standard: "en10210" }, CARBON, "trade")).toBeCloseTo(22.571, 3);
    expect(weightPerMeter({ shape: "rect_tube", width: 100, height: 100, wall: 10, standard: "en10210" }, CARBON, "trade")).toBeCloseTo(27.418, 3);
    // Only the outer radius given: the inner keeps the standard's distance
    // (ro − 0,5t), not ro − t.
    expect(rectTubeCornerRadii({ width: 120, height: 80, wall: 8, standard: "en10210", outerRadius: 20 })).toEqual({ outer: 20, inner: 16 });
    expect(rectTubeCornerRadii({ width: 120, height: 80, wall: 8, outerRadius: 20 })).toEqual({ outer: 20, inner: 12 });
  });

  it("EN 10305-5 (precisionsrör): 0,5t with a sharp inside corner up to 2,5 mm, 1,75t / 0,75t over — Table 6's masses", () => {
    expect(tubeCornerRadii(2, "en10305")).toEqual({ outer: 1, inner: 0, outerMin: null, outerMax: 3 });
    expect(tubeCornerRadii(2.5, "en10305")).toEqual({ outer: 1.25, inner: 0, outerMin: null, outerMax: 3.75 });
    expect(tubeCornerRadii(3, "en10305")).toEqual({ outer: 5.25, inner: 2.25, outerMin: null, outerMax: 6.6 });
    // 8.5.4 bounds the corner up to 4 mm only.
    expect(tubeCornerRadii(5, "en10305")).toEqual({ outer: 8.75, inner: 3.75, outerMin: null, outerMax: null });
    const kgPerM = (width: number, height: number, wall: number) =>
      weightPerMeter({ shape: "rect_tube", width, height, wall, standard: "en10305" }, CARBON, "trade");
    // EN 10305-5:2016 Table 6 (7,85 kg/dm³).
    expect(kgPerM(20, 20, 1)).toBeCloseTo(0.595, 3);
    expect(kgPerM(40, 40, 2)).toBeCloseTo(2.38, 2);
    expect(kgPerM(100, 60, 2.5)).toBeCloseTo(6.07, 2);
    expect(kgPerM(50, 50, 3)).toBeCloseTo(4.28, 2);
    expect(kgPerM(100, 60, 4)).toBeCloseTo(9.28, 2);
  });

  it("the schema keeps the standard, stores EN 10219-2 as none and refuses an unknown one", () => {
    const tube = { shape: "rect_tube", width: 100, height: 50, wall: 4 };
    expect(articleProfileSchema.parse({ ...tube, standard: "en10210" })).toEqual({ ...tube, standard: "en10210" });
    expect(articleProfileSchema.parse({ ...tube, standard: "en10305" })).toEqual({ ...tube, standard: "en10305" });
    expect(articleProfileSchema.parse({ ...tube, standard: "en10219" })).toEqual(tube);
    expect(articleProfileSchema.parse({ ...tube, standard: null })).toEqual(tube);
    const unknown = articleProfileSchema.safeParse({ ...tube, standard: "en10255" });
    expect(unknown.success).toBe(false);
    expect(unknown.error?.issues[0]?.message).toMatch(/Standarden ska vara en10219, en10210 eller en10305/);
    // The standard belongs to the rect tube only (other shapes strip it).
    expect(articleProfileSchema.parse({ shape: "round_tube", outerDiameter: 60.3, wall: 3.2, standard: "en10210" })).toEqual({
      shape: "round_tube",
      outerDiameter: 60.3,
      wall: 3.2,
    });
  });

  it("refuses dimensions that are no shape (WeightInputError, Swedish text)", () => {
    expect(() => crossSectionArea({ shape: "sheet", thickness: 0, width: 1000 })).toThrow(WeightInputError);
    expect(() => crossSectionArea({ shape: "round_bar", diameter: Number.NaN })).toThrow(/Diameter måste vara ett tal större än 0/);
    expect(() => crossSectionArea({ shape: "round_tube", outerDiameter: 20, wall: 11 })).toThrow(/halva ytterdiametern/);
    expect(() => crossSectionArea({ shape: "rect_tube", width: 40, height: 20, wall: 11 })).toThrow(/halva den minsta sidan/);
    expect(() => crossSectionArea({ shape: "rect_tube", width: 40, height: 20, wall: 2, outerRadius: 1, innerRadius: 2 })).toThrow(/Hörnradierna/);
    expect(() => crossSectionArea({ shape: "rect_tube", width: 40, height: 20, wall: 2, outerRadius: 11 })).toThrow(/yttre hörnradien/);
    expect(() => profileWeight({ shape: "square_bar", side: 10 }, 0, "m", CARBON, "trade")).toThrow(/Längden/);
  });
});

describe("the density kind and the lookup", () => {
  it("handel: leverantörens → materialets handelsdensitet → fysisk densitet; fysisk: only the physical", () => {
    expect(resolveDensity({ physicalDensity: 7.9, tradeDensity: 8, supplierTradeDensity: 7.93 }, "trade")).toEqual({ density: 7.93, origin: "supplier" });
    expect(resolveDensity({ physicalDensity: 7.9, tradeDensity: 8, supplierTradeDensity: null }, "trade")).toEqual({ density: 8, origin: "material" });
    expect(resolveDensity({ physicalDensity: 7.9, tradeDensity: null }, "trade")).toEqual({ density: 7.9, origin: "physical" });
    expect(resolveDensity({ physicalDensity: 7.9, tradeDensity: 8, supplierTradeDensity: 7.93 }, "physical")).toEqual({ density: 7.9, origin: "physical" });
    expect(resolveDensity({ physicalDensity: null, tradeDensity: 8 }, "physical")).toBeNull();
    expect(resolveDensity({ physicalDensity: null, tradeDensity: null }, "trade")).toBeNull();
    // A zero or negative figure is not a density.
    expect(densityOf({ physicalDensity: 7.9, tradeDensity: 0, supplierTradeDensity: -1 }, "trade")).toBe(7.9);
  });

  it("the same function gives the real and the theoretical weight; no density ⇒ null", () => {
    const bar = { shape: "round_bar" as const, diameter: 50 };
    expect(weightPerMeter(bar, CARBON, "physical")).toBeCloseTo(15.315, 3);
    expect(weightPerMeter(bar, CARBON, "trade")).toBeCloseTo(15.413, 3);
    expect(weightPerMeter(bar, { physicalDensity: null, tradeDensity: null }, "trade")).toBeNull();
    expect(profileWeight(bar, 1, "m", { physicalDensity: null, tradeDensity: 7.85 }, "physical")).toBeNull();
  });
});

describe("artikelvikt from a CAD volume, and the catalogue's kg/m", () => {
  it("volume × density in any volume unit", () => {
    // 1 dm³ of aluminium.
    const aluminium = { physicalDensity: 2.7, tradeDensity: 2.7 };
    expect(weightFromVolume(1_000_000, "mm3", aluminium, "physical")).toBeCloseTo(2.7, 9);
    expect(weightFromVolume(1000, "cm3", aluminium, "physical")).toBeCloseTo(2.7, 9);
    expect(weightFromVolume(1, "dm3", aluminium, "physical")).toBeCloseTo(2.7, 9);
    expect(weightFromVolume(0.001, "m3", aluminium, "physical")).toBeCloseTo(2.7, 9);
    expect(weightFromVolume(125_000, "mm3", STAINLESS, "trade")).toBeCloseTo(1, 9);
    expect(() => weightFromVolume(0, "mm3", aluminium, "physical")).toThrow(/Volymen/);
  });

  it("balk och standardprofiler: kg/m × the length, no density (HEA 200 at 42,3 kg/m)", () => {
    expect(weightFromKgPerMeter(42.3, 6, "m")).toBeCloseTo(253.8, 9);
    expect(weightFromKgPerMeter(42.3, 1500, "mm")).toBeCloseTo(63.45, 9);
    expect(() => weightFromKgPerMeter(0, 6, "m")).toThrow(/Vikten per meter/);
  });

  it("roundWeight keeps the article's three decimals, half away from zero", () => {
    expect(roundWeight(4.5065)).toBe(4.507);
    expect(roundWeight(156.99999999999997)).toBe(157);
  });
});

describe("Material och form på artikeln (articleProfileWeights, weightPerUnit)", () => {
  it("plåt: kg/m² = t × ρ, the sheet per piece, and a meter of it at its width", () => {
    const sheet = { shape: "sheet" as const, thickness: 0.5, width: 2000, length: 1000 };
    const trade = articleProfileWeights(sheet, STAINLESS, "trade")!;
    expect(trade.perSquareMeter).toBeCloseTo(4, 9);
    expect(roundWeight(trade.perPiece!)).toBe(8);
    expect(trade.perMeter).toBeCloseTo(8, 9);
    const carbon = articleProfileWeights({ shape: "sheet", thickness: 10, width: 2000, length: 1000 }, CARBON, "trade")!;
    expect(roundWeight(carbon.perPiece!)).toBe(157);
    expect(carbon.perSquareMeter).toBeCloseTo(78.5, 9);
  });

  it("rör per meter and per styck; the real weight with the physical density", () => {
    const tube = { shape: "round_tube" as const, outerDiameter: 60.3, wall: 3.2, length: 6000 };
    const trade = articleProfileWeights(tube, CARBON, "trade")!;
    expect(roundWeight(trade.perMeter!)).toBe(4.506);
    expect(roundWeight(trade.perPiece!)).toBe(27.037);
    expect(trade.perSquareMeter).toBeNull();
    const real = articleProfileWeights(tube, CARBON, "physical")!;
    expect(roundWeight(real.perMeter!)).toBe(4.477);
    // Without a length there is no piece.
    expect(articleProfileWeights({ ...tube, length: undefined }, CARBON, "trade")!.perPiece).toBeNull();
  });

  it("balk/standardprofil: the article's Vikt per meter, whatever the density", () => {
    const beam = { shape: "standard_profile" as const, length: 12000 };
    const weights = articleProfileWeights(beam, { physicalDensity: null, tradeDensity: null }, "trade", 42.3)!;
    expect(weights).toMatchObject({ perMeter: 42.3, perSquareMeter: null });
    expect(roundWeight(weights.perPiece!)).toBe(507.6);
    expect(articleProfileWeights(beam, CARBON, "physical", null)).toBeNull();
    expect(articleProfileWeights(beam, CARBON, "physical", 0)).toBeNull();
  });

  it("an own Vikt per meter is the theoretical weight of any form; the real one stays the form's (2026-12-03)", () => {
    const tube = { shape: "rect_tube" as const, width: 120, height: 80, wall: 8, length: 6000 };
    const trade = articleProfileWeights(tube, CARBON, "trade", 21.4)!;
    expect(trade).toMatchObject({ perMeter: 21.4, perSquareMeter: null });
    expect(trade.perPiece).toBeCloseTo(128.4, 9);
    expect(articleProfileWeights(tube, CARBON, "physical", 21.4)).toEqual(articleProfileWeights(tube, CARBON, "physical"));
    // Over the supplier's own handelsdensitet too, and without any density.
    expect(articleProfileWeights(tube, { ...CARBON, supplierTradeDensity: 7.93 }, "trade", 21.4)!.perMeter).toBe(21.4);
    const none = { physicalDensity: null, tradeDensity: null };
    expect(articleProfileWeights(tube, none, "trade", 21.4)!.perMeter).toBe(21.4);
    expect(articleProfileWeights(tube, none, "physical", 21.4)).toBeNull();
    // A sheet's kg/m is over its width: kg/m² = kg/m × 1 000 / b.
    const strip = articleProfileWeights({ shape: "sheet", thickness: 2, width: 1250, length: 2500 }, CARBON, "trade", 20)!;
    expect(strip).toEqual({ perMeter: 20, perSquareMeter: 16, perPiece: 50 });
    // 0, negative and NaN are no figure.
    for (const figure of [0, -1, Number.NaN]) {
      expect(articleKgPerMeter(figure)).toBeNull();
      expect(articleProfileWeights(tube, CARBON, "trade", figure)).toEqual(articleProfileWeights(tube, CARBON, "trade"));
    }
    expect(articleKgPerMeter(21.4)).toBe(21.4);
    expect(articleKgPerMeter(null)).toBeNull();
    // The dimensions must still be a cross section.
    expect(() => articleProfileWeights({ shape: "round_tube", outerDiameter: 20, wall: 11 }, CARBON, "trade", 5)).toThrow(WeightInputError);
  });

  it("null without a density; WeightInputError for dimensions that are no cross section", () => {
    expect(articleProfileWeights({ shape: "round_bar", diameter: 20 }, { physicalDensity: null, tradeDensity: null }, "trade")).toBeNull();
    expect(() => articleProfileWeights({ shape: "round_tube", outerDiameter: 20, wall: 11 }, CARBON, "trade")).toThrow(WeightInputError);
  });

  it("one base unit's weight follows the unit's code", () => {
    const weights = { perMeter: 4.5, perSquareMeter: null, perPiece: 27 };
    expect(weightPerUnit(weights, "m")).toBe(4.5);
    expect(weightPerUnit(weights, "mm")).toBeCloseTo(0.0045, 12);
    expect(weightPerUnit(weights, "st")).toBe(27);
    expect(weightPerUnit(weights, " ST ")).toBe(27);
    expect(weightPerUnit(weights, "kg")).toBe(1);
    expect(weightPerUnit(weights, "g")).toBe(0.001);
    // m² only for plåt, and units that say nothing about the weight.
    expect(weightPerUnit(weights, "m2")).toBeNull();
    expect(weightPerUnit({ perMeter: 8, perSquareMeter: 4, perPiece: null }, "m2")).toBe(4);
    expect(weightPerUnit({ perMeter: 8, perSquareMeter: 4, perPiece: null }, "st")).toBeNull();
    for (const code of ["förp", "l", "tim", "KOLLI", ""]) expect(weightPerUnit(weights, code)).toBeNull();
  });

  it("the stored form: the shape's own dimensions, blanks dropped, a cross section required", () => {
    expect(articleProfileSchema.parse({ shape: "round_tube", outerDiameter: "60.3", wall: 3.2, length: null, diameter: 5 })).toEqual({
      shape: "round_tube",
      outerDiameter: 60.3,
      wall: 3.2,
    });
    expect(articleProfileSchema.parse({ shape: "rect_tube", width: 50, height: 30, wall: 3, outerRadius: null, innerRadius: 0 })).toEqual({
      shape: "rect_tube",
      width: 50,
      height: 30,
      wall: 3,
      innerRadius: 0,
    });
    expect(articleProfileSchema.parse({ shape: "standard_profile", length: 6000 })).toEqual({ shape: "standard_profile", length: 6000 });
    const tooThick = articleProfileSchema.safeParse({ shape: "round_tube", outerDiameter: 20, wall: 11 });
    expect(tooThick.success).toBe(false);
    expect(tooThick.error!.issues[0]!.message).toMatch(/Godstjockleken/);
    expect(articleProfileSchema.safeParse({ shape: "sheet", thickness: 0, width: 1000 }).success).toBe(false);
    expect(articleProfileSchema.safeParse({ shape: "sheet", thickness: "", width: 1000 }).success).toBe(false);
    expect(articleProfileSchema.safeParse({ shape: "cone", diameter: 10 }).success).toBe(false);
    expect(articleProfileSchema.safeParse({ shape: "round_bar", diameter: 1_000_000 }).success).toBe(false);
  });
});

describe("plåtdetalj (sheet_part, Läs in DXF 2026-12-04)", () => {
  // 120 × 80 mm with a Ø 20 hole, 3 mm carbon steel.
  const area = 120 * 80 - Math.PI * 100;
  const part = { shape: "sheet_part" as const, thickness: 3, area };

  it("area × thickness × density per piece, t × ρ per m², never per metre", () => {
    const trade = articleProfileWeights(part, CARBON, "trade")!;
    expect(trade.perMeter).toBeNull();
    expect(trade.perSquareMeter).toBeCloseTo(3 * 7.85, 12);
    expect(trade.perPiece).toBeCloseTo((area * 3 * 7.85) / 1e6, 12);
    expect(roundWeight(trade.perPiece!)).toBe(0.219);
    expect(articleProfileWeights(part, CARBON, "physical")!.perPiece).toBeCloseTo((area * 3 * 7.8) / 1e6, 12);
    expect(weightPerUnit(trade, "st")).toBe(trade.perPiece);
    expect(weightPerUnit(trade, "m2")).toBe(trade.perSquareMeter);
    expect(weightPerUnit(trade, "kg")).toBe(1);
    expect(weightPerUnit(trade, "m")).toBeNull();
    expect(articleProfileWeights(part, { physicalDensity: null, tradeDensity: null }, "trade")).toBeNull();
  });

  it("the article's Vikt per meter never applies to it — on the card or on the purchase row", () => {
    expect(kgPerMeterApplies("sheet_part")).toBe(false);
    expect(kgPerMeterApplies("sheet")).toBe(true);
    const withOwn = articleProfileWeights(part, CARBON, "trade", 30.4)!;
    expect(withOwn.perPiece).toBeCloseTo((area * 3 * 7.85) / 1e6, 12);
    const row = articleTradeWeight({ profile: part, weightPerMeter: 30.4, baseUnitCode: "st", source: CARBON })!;
    expect(row.kgPerBaseUnit).toBeCloseTo((area * 3 * 7.85) / 1e6, 12);
    expect(row).toMatchObject({ density: 7.85, origin: "material" });
  });

  it("the schema: thickness and area required, the area to 0,01 mm² and at most 10 000 m², no length", () => {
    expect(articleProfileSchema.parse({ shape: "sheet_part", thickness: "3", area: "12345.67", length: 6000 })).toEqual({
      shape: "sheet_part",
      thickness: 3,
      area: 12345.67,
    });
    expect(articleProfileSchema.safeParse({ shape: "sheet_part", thickness: 3 }).success).toBe(false);
    expect(articleProfileSchema.safeParse({ shape: "sheet_part", thickness: 3, area: 0 }).success).toBe(false);
    expect(articleProfileSchema.safeParse({ shape: "sheet_part", thickness: 3, area: 2_000_000 }).success).toBe(true);
    expect(articleProfileSchema.safeParse({ shape: "sheet_part", thickness: 3, area: 1e10 }).success).toBe(false);
    expect(() => checkArticleProfile({ shape: "sheet_part", thickness: 3, area: -1 })).toThrow(WeightInputError);
    expect(() => checkArticleProfile({ shape: "sheet_part", thickness: 0, area: 100 })).toThrow(/Tjocklek/);
  });
});
