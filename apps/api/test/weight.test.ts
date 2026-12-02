import { describe, expect, it } from "vitest";
import {
  crossSectionArea,
  densityOf,
  profileWeight,
  resolveDensity,
  roundWeight,
  WeightInputError,
  weightFromKgPerMeter,
  weightFromVolume,
  weightPerMeter,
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
