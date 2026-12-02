import { describe, expect, it } from "vitest";
import { ARTICLE_PROFILE_SHAPES, articleProfileSchema } from "@navet/shared";
import {
  PROFILE_SHAPE_FIELDS,
  profileDraftOf,
  profileFromDraft,
  profileWeightsByKind,
  realWeightPerUnit,
  type ProfileDraft,
} from "../../web/lib/articleProfile.js";

// Material och form på artikeln (0242): Allmänt's fields per form
// (apps/web/lib/articleProfile.ts) against the API's articleProfileSchema —
// what the card sends must be what the schema keeps, and the fields the
// card asks for must be the ones the schema requires.

const SAMPLE: Record<string, string> = {
  thickness: "2",
  width: "50",
  height: "30",
  diameter: "20",
  side: "25",
  acrossFlats: "17",
  outerDiameter: "60.3",
  wall: "3.2",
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
    expect(profileFromDraft({ shape: "", values: SAMPLE })).toEqual({ profile: null, error: null });
    expect(profileDraftOf(null)).toEqual({ shape: "", values: {} });
  });

  it("says what the server would refuse: zero, a wall too thick, radii the wrong way round", () => {
    const draft = (shape: ProfileDraft["shape"], values: Record<string, string>) => profileFromDraft({ shape, values }).error;
    expect(draft("sheet", { thickness: "0", width: "1000" })).toMatch(/Tjocklek måste vara ett tal större än 0/);
    expect(draft("round_tube", { outerDiameter: "20", wall: "11" })).toMatch(/Godstjockleken/);
    expect(draft("rect_tube", { width: "40", height: "40", wall: "2", outerRadius: "1", innerRadius: "2" })).toMatch(/Hörnradierna/);
    for (const [shape, values] of [
      ["sheet", { thickness: "0", width: "1000" }],
      ["round_tube", { outerDiameter: "20", wall: "11" }],
    ] as const) {
      const numbers = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)]));
      expect(articleProfileSchema.safeParse({ shape, ...numbers }).success).toBe(false);
    }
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
});
