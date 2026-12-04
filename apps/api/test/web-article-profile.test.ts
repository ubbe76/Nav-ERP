import { describe, expect, it } from "vitest";
import { ARTICLE_PROFILE_SHAPES, articleProfileSchema } from "@navet/shared";
import {
  cornerRadiusPlaceholder,
  cornerRadiusWarning,
  PROFILE_SHAPE_FIELDS,
  profileDraftOf,
  profileFromDraft,
  profileWeightsByKind,
  realWeightPerUnit,
  weightPerMeterPlaceholder,
  weightPerMeterWarning,
  type ProfileDraft,
} from "../../web/lib/articleProfile.js";

// Material och form på artikeln (0242): Allmänt's fields per form
// (apps/web/lib/articleProfile.ts) against the API's articleProfileSchema —
// what the card sends must be what the schema keeps, and the fields the
// card asks for must be the ones the schema requires.

const SAMPLE: Record<string, string> = {
  thickness: "2",
  width: "50",
  area: "12345.67",
  height: "30",
  diameter: "20",
  side: "25",
  acrossFlats: "17",
  outerDiameter: "60.3",
  wall: "3.2",
  standard: "en10210",
  outerRadius: "6",
  innerRadius: "3",
  length: "6000",
};

describe("Allmänt → Material och form (web)", () => {
  it("has fields for every form, and sends exactly what the API's schema keeps and requires", () => {
    expect(Object.keys(PROFILE_SHAPE_FIELDS)).toEqual([...ARTICLE_PROFILE_SHAPES]);
    for (const shape of ARTICLE_PROFILE_SHAPES) {
      const fields = PROFILE_SHAPE_FIELDS[shape].fields;
      const full = profileFromDraft({ shape, values: SAMPLE });
      expect(full.error).toBeNull();
      expect(articleProfileSchema.parse(full.profile)).toEqual(full.profile);
      for (const field of fields) {
        const values = { ...SAMPLE, [field.key]: "" };
        const { profile, error } = profileFromDraft({ shape, values });
        if (field.optional) {
          expect(error).toBeNull();
          expect(profile).not.toHaveProperty(field.key);
          expect(articleProfileSchema.safeParse(profile).success).toBe(true);
        } else {
          expect(error).toMatch(/^Fyll i /);
          const { [field.key]: _dropped, ...without } = full.profile as unknown as Record<string, unknown>;
          void _dropped;
          expect(articleProfileSchema.safeParse(without).success).toBe(false);
        }
      }
    }
  });

  it("reads a saved form back into the fields unchanged, and no form is null", () => {
    const saved = articleProfileSchema.parse({ shape: "rect_tube", width: 50, height: 30, wall: 3, innerRadius: 0, length: 6000 });
    const again = profileFromDraft(profileDraftOf(saved));
    expect(again).toEqual({ profile: saved, error: null });
    const hot = articleProfileSchema.parse({ shape: "rect_tube", width: 120, height: 80, wall: 8, standard: "en10210" });
    expect(profileDraftOf(hot).values.standard).toBe("en10210");
    expect(profileFromDraft(profileDraftOf(hot))).toEqual({ profile: hot, error: null });
    // EN 10219-2 is the empty choice: nothing is sent.
    expect(profileDraftOf(saved).values.standard).toBeUndefined();
    expect(profileFromDraft({ shape: "", values: SAMPLE })).toEqual({ profile: null, error: null });
    expect(profileDraftOf(null)).toEqual({ shape: "", values: {} });
  });

  it("says what the server would refuse: zero, a wall too thick, radii the wrong way round", () => {
    const draft = (shape: ProfileDraft["shape"], values: Record<string, string>) => profileFromDraft({ shape, values }).error;
    expect(draft("sheet", { thickness: "0", width: "1000" })).toMatch(/Tjocklek måste vara ett tal större än 0/);
    expect(draft("round_tube", { outerDiameter: "20", wall: "11" })).toMatch(/Godstjockleken/);
    expect(draft("rect_tube", { width: "40", height: "40", wall: "2", outerRadius: "1", innerRadius: "2" })).toMatch(/Hörnradierna/);
    expect(draft("rect_tube", { width: "40", height: "40", wall: "2", standard: "en10255" })).toBe("Välj standard.");
    for (const [shape, values] of [
      ["sheet", { thickness: "0", width: "1000" }],
      ["round_tube", { outerDiameter: "20", wall: "11" }],
    ] as const) {
      const numbers = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)]));
      expect(articleProfileSchema.safeParse({ shape, ...numbers }).success).toBe(false);
    }
  });

  it("shows the EN 10219-2 radii an empty corner field counts, and says when an own outer radius is outside the tolerance", () => {
    const tube = (values: Record<string, string>): ProfileDraft => ({ shape: "rect_tube", values });
    expect(cornerRadiusPlaceholder(tube({ width: "120", height: "80", wall: "8" }), "outerRadius")).toBe("20");
    expect(cornerRadiusPlaceholder(tube({ width: "120", height: "80", wall: "8" }), "innerRadius")).toBe("12");
    expect(cornerRadiusPlaceholder(tube({ width: "100", height: "50", wall: "4" }), "outerRadius")).toBe("8");
    expect(cornerRadiusPlaceholder(tube({ width: "100", height: "100", wall: "5", outerRadius: "7,5" }), "innerRadius")).toBe("2,5");
    expect(cornerRadiusPlaceholder(tube({ width: "30", height: "30", wall: "12" }), "outerRadius")).toBe("15");
    expect(cornerRadiusPlaceholder(tube({ width: "30" }), "outerRadius")).toBeUndefined();
    expect(cornerRadiusPlaceholder({ shape: "round_tube", values: { wall: "3" } }, "outerRadius")).toBeUndefined();

    const profile = (values: Record<string, string>) => profileFromDraft(tube(values)).profile;
    expect(cornerRadiusWarning(profile({ width: "100", height: "50", wall: "4" }))).toBeNull();
    expect(cornerRadiusWarning(profile({ width: "100", height: "50", wall: "4", outerRadius: "8" }))).toBeNull();
    expect(cornerRadiusWarning(profile({ width: "100", height: "50", wall: "4", outerRadius: "4" }))).toMatch(
      /Ytterradien 4 mm ligger utanför EN 10219-2:s tolerans för godstjockleken 4 mm \(6,4–9,6 mm\)/
    );
    expect(cornerRadiusWarning(profile({ width: "200", height: "200", wall: "12,5", outerRadius: "40" }))).toBeNull();
    // The tolerance's ends are inside (1,6 × 6 is 9,600000000000001 in binary).
    expect(cornerRadiusWarning(profile({ width: "100", height: "100", wall: "6", outerRadius: "9,6" }))).toBeNull();
    expect(cornerRadiusWarning(profile({ width: "100", height: "100", wall: "6", outerRadius: "14,4" }))).toBeNull();
    expect(cornerRadiusWarning(profileFromDraft({ shape: "sheet", values: { thickness: "2", width: "1000" } }).profile)).toBeNull();
  });

  it("follows the chosen standard: EN 10210-2's 1,5t/t and at most 3t, EN 10305-5's 0,5t/0 or 1,75t/0,75t and at most 1,5t/2,2t", () => {
    const tube = (values: Record<string, string>): ProfileDraft => ({ shape: "rect_tube", values });
    const hot = { width: "120", height: "80", wall: "8", standard: "en10210" };
    expect(cornerRadiusPlaceholder(tube(hot), "outerRadius")).toBe("12");
    expect(cornerRadiusPlaceholder(tube(hot), "innerRadius")).toBe("8");
    // An own outer radius: the inner keeps EN 10210-2's distance (ro − 0,5t).
    expect(cornerRadiusPlaceholder(tube({ ...hot, outerRadius: "20" }), "innerRadius")).toBe("16");
    const precision = { width: "40", height: "40", wall: "2", standard: "en10305" };
    expect(cornerRadiusPlaceholder(tube(precision), "outerRadius")).toBe("1");
    expect(cornerRadiusPlaceholder(tube(precision), "innerRadius")).toBe("0");
    expect(cornerRadiusPlaceholder(tube({ ...precision, width: "50", height: "50", wall: "3" }), "outerRadius")).toBe("5,25");
    expect(cornerRadiusPlaceholder(tube({ ...precision, width: "50", height: "50", wall: "3" }), "innerRadius")).toBe("2,25");

    const profile = (values: Record<string, string>) => profileFromDraft(tube(values)).profile;
    expect(cornerRadiusWarning(profile({ ...hot, outerRadius: "30" }))).toMatch(
      /Ytterradien 30 mm ligger utanför EN 10210-2:s tolerans för godstjockleken 8 mm \(högst 24 mm\)/
    );
    // EN 10210-2 has no smallest radius.
    expect(cornerRadiusWarning(profile({ ...hot, outerRadius: "4" }))).toBeNull();
    expect(cornerRadiusWarning(profile({ ...precision, outerRadius: "4" }))).toMatch(/EN 10305-5:s tolerans för godstjockleken 2 mm \(högst 3 mm\)/);
    expect(cornerRadiusWarning(profile({ ...precision, outerRadius: "3" }))).toBeNull();
    // EN 10305-5 bounds the corner up to 4 mm only.
    expect(cornerRadiusWarning(profile({ width: "100", height: "100", wall: "5", standard: "en10305", outerRadius: "20" }))).toBeNull();
  });

  it("weighs theoretical and real, falls back to the physical density, and gives the base unit's weight", () => {
    const tube = profileFromDraft({ shape: "round_tube", values: { outerDiameter: "60.3", wall: "3.2", length: "6000" } }).profile!;
    const byKind = profileWeightsByKind(tube, { physicalDensity: "7.8000", tradeDensity: "7.8500" }, null);
    expect(byKind.map((k) => [k.kind, k.density, k.origin])).toEqual([
      ["trade", 7.85, "material"],
      ["physical", 7.8, "physical"],
    ]);
    expect(realWeightPerUnit(byKind, "st")).toBeCloseTo(26.865, 3);
    expect(realWeightPerUnit(byKind, "m")).toBeCloseTo(4.4774, 4);
    expect(realWeightPerUnit(byKind, "förp")).toBeNull();

    const noTrade = profileWeightsByKind(tube, { physicalDensity: "2.7", tradeDensity: null }, null);
    expect(noTrade[0]).toMatchObject({ kind: "trade", density: 2.7, origin: "physical" });
    expect(profileWeightsByKind(tube, null, null)).toEqual([]);

    const beam = profileFromDraft({ shape: "standard_profile", values: { length: "12000" } }).profile!;
    const beamWeights = profileWeightsByKind(beam, null, 42.3);
    expect(beamWeights).toHaveLength(1);
    expect(realWeightPerUnit(beamWeights, "st")).toBeCloseTo(507.6, 9);
    expect(profileWeightsByKind(beam, null, null)).toEqual([]);
  });

  it("Vikt per meter: the form's figure in the empty field, an own figure as the theoretical weight, a hint when they part", () => {
    const steel = { physicalDensity: "7.8000", tradeDensity: "7.8500" };
    const kkr = profileFromDraft({ shape: "rect_tube", values: { width: "120", height: "80", wall: "8", length: "6000" } }).profile!;
    // KKR 120 × 80 × 8 with 7,85: the table's 21,4 kg/m.
    expect(weightPerMeterPlaceholder(kkr, steel)).toBe("21,385");
    expect(weightPerMeterPlaceholder(kkr, { physicalDensity: "7.8", tradeDensity: null })).toBe("21,249");
    expect(weightPerMeterPlaceholder(kkr, null)).toBeUndefined();
    expect(weightPerMeterPlaceholder(null, steel)).toBeUndefined();
    expect(weightPerMeterPlaceholder({ shape: "standard_profile" }, steel)).toBeUndefined();

    // The supplier's 21,4 is the theoretical weight; the real one is still the form's.
    const own = profileWeightsByKind(kkr, steel, 21.4);
    expect(own.map((k) => [k.kind, k.density, k.origin, k.weights.perMeter])).toEqual([
      ["trade", null, null, 21.4],
      ["physical", 7.8, "physical", expect.closeTo(21.249, 3)],
    ]);
    expect(realWeightPerUnit(own, "m")).toBeCloseTo(21.249, 3);
    // Without a material only the theoretical weight; 0 is no figure.
    expect(profileWeightsByKind(kkr, null, 21.4).map((k) => [k.kind, k.density])).toEqual([["trade", null]]);
    expect(profileWeightsByKind(kkr, steel, 0)).toEqual(profileWeightsByKind(kkr, steel, null));

    // Within 5 % of the form: no hint; further: a hint, never for a standard profile.
    expect(weightPerMeterWarning(kkr, steel, 21.4)).toBeNull();
    expect(weightPerMeterWarning(kkr, steel, 22.4)).toBeNull();
    expect(weightPerMeterWarning(kkr, steel, 2.14)).toBe(
      "Vikt per meter 2,14 kg/m skiljer sig 90 % från formens 21,385 kg/m — stämmer den med leverantörens tabell?"
    );
    // A figure written for another tube (VKR 100 × 100 × 10 is 27,4 kg/m).
    expect(weightPerMeterWarning(kkr, steel, 27.4)).toMatch(/skiljer sig 28 % från formens 21,385 kg\/m/);
    expect(weightPerMeterWarning(kkr, steel, null)).toBeNull();
    expect(weightPerMeterWarning(kkr, null, 2.14)).toBeNull();
    expect(weightPerMeterWarning({ shape: "standard_profile" }, steel, 2.14)).toBeNull();
  });
});
