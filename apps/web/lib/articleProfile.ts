import {
  ARTICLE_PROFILE_SHAPES,
  articleProfileWeights,
  crossSectionArea,
  resolveDensity,
  WeightInputError,
  weightPerUnit,
  type ArticleProfile,
  type ArticleProfileShape,
  type DensityKind,
  type DensityOrigin,
  type Profile,
  type ProfileWeights,
} from "./weight";

// Material och form på artikeln (Allmänt): the form's fields as the user
// types them, and the weights they give. Pure — the API's
// articleProfileSchema (@navet/shared material.ts) is the rule the saved
// form must pass; this file only builds what is sent and says early what
// the server would refuse.

export interface ProfileField {
  key: string;
  label: string;
  // Empty is allowed: the piece's length, the rect tube's corner radii.
  optional?: boolean;
  placeholder?: string;
}

const LENGTH_PER_PIECE: ProfileField = { key: "length", label: "Längd per styck (mm)", optional: true, placeholder: "säljs per meter" };

export const PROFILE_SHAPE_FIELDS: Record<ArticleProfileShape, { label: string; fields: ProfileField[] }> = {
  sheet: {
    label: "Plåt",
    fields: [
      { key: "thickness", label: "Tjocklek (mm)" },
      { key: "width", label: "Bredd (mm)" },
      { key: "length", label: "Längd (mm)", optional: true, placeholder: "säljs per m² eller kg" },
    ],
  },
  flat_bar: {
    label: "Plattstång",
    fields: [{ key: "width", label: "Bredd (mm)" }, { key: "thickness", label: "Tjocklek (mm)" }, LENGTH_PER_PIECE],
  },
  round_bar: { label: "Rundstång", fields: [{ key: "diameter", label: "Diameter (mm)" }, LENGTH_PER_PIECE] },
  square_bar: { label: "Fyrkantstång", fields: [{ key: "side", label: "Sida (mm)" }, LENGTH_PER_PIECE] },
  hex_bar: { label: "Sexkantstång", fields: [{ key: "acrossFlats", label: "Nyckelvidd (mm)" }, LENGTH_PER_PIECE] },
  round_tube: {
    label: "Rundrör",
    fields: [{ key: "outerDiameter", label: "Ytterdiameter (mm)" }, { key: "wall", label: "Godstjocklek (mm)" }, LENGTH_PER_PIECE],
  },
  rect_tube: {
    label: "Fyrkant-/rektangelrör",
    fields: [
      { key: "width", label: "Bredd (mm)" },
      { key: "height", label: "Höjd (mm)" },
      { key: "wall", label: "Godstjocklek (mm)" },
      { key: "outerRadius", label: "Ytterradie (mm)", optional: true, placeholder: "2 × godstjockleken" },
      { key: "innerRadius", label: "Innerradie (mm)", optional: true, placeholder: "godstjockleken" },
      LENGTH_PER_PIECE,
    ],
  },
  standard_profile: { label: "Balk/standardprofil", fields: [LENGTH_PER_PIECE] },
};

export const PROFILE_SHAPE_OPTIONS = ARTICLE_PROFILE_SHAPES.map((shape) => ({ value: shape, label: PROFILE_SHAPE_FIELDS[shape].label }));

// What the fields hold while the user types: the shape ("" = ingen form)
// and every dimension as text, kept across a shape change so switching back
// does not lose what was typed.
export interface ProfileDraft {
  shape: ArticleProfileShape | "";
  values: Record<string, string>;
}

export function profileDraftOf(profile: ArticleProfile | null): ProfileDraft {
  if (!profile) return { shape: "", values: {} };
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(profile)) if (key !== "shape" && typeof value === "number") values[key] = String(value);
  return { shape: profile.shape, values };
}

export function isProfileShape(value: string): value is ArticleProfileShape {
  return (ARTICLE_PROFILE_SHAPES as readonly string[]).includes(value);
}

// The form as the API takes it (null = ingen form), or why it cannot be
// saved yet. Only the shape's own fields are sent, in its field order (the
// draft keeps the others), and an empty optional field is left out — the
// stored object holds what was given.
export function profileFromDraft(draft: ProfileDraft): { profile: ArticleProfile | null; error: string | null } {
  if (draft.shape === "") return { profile: null, error: null };
  const profile: Record<string, string | number> = { shape: draft.shape };
  for (const field of PROFILE_SHAPE_FIELDS[draft.shape].fields) {
    const text = (draft.values[field.key] ?? "").trim().replace(",", ".");
    if (text === "") {
      if (field.optional) continue;
      return { profile: null, error: `Fyll i ${field.label.replace(/ \(mm\)$/, "").toLowerCase()}.` };
    }
    const value = Number(text);
    const zeroAllowed = field.key === "innerRadius";
    if (!Number.isFinite(value) || value < 0 || (value === 0 && !zeroAllowed)) {
      return { profile: null, error: `${field.label.replace(/ \(mm\)$/, "")} måste vara ett tal större än 0.` };
    }
    profile[field.key] = value;
  }
  const result = profile as unknown as ArticleProfile;
  if (result.shape !== "standard_profile") {
    try {
      crossSectionArea(result as Profile);
    } catch (err) {
      if (err instanceof WeightInputError) return { profile: result, error: err.message };
      throw err;
    }
  }
  return { profile: result, error: null };
}

export interface MaterialDensities {
  physicalDensity: string | number | null;
  tradeDensity: string | number | null;
}

function densityNumber(value: string | number | null): number | null {
  if (value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export interface KindWeights {
  kind: DensityKind;
  // The density used and where it came from (trade without its own figure
  // falls back to the physical one); null for a standard profile.
  density: number | null;
  origin: DensityOrigin | null;
  weights: ProfileWeights;
}

// The theoretical (handelsdensitet) and the real (fysisk densitet) weights
// of a valid form. A standard profile weighs its Vikt per meter and gives
// one entry; a kind without a density in the chain is left out.
export function profileWeightsByKind(
  profile: ArticleProfile,
  material: MaterialDensities | null,
  kgPerMeter: number | null
): KindWeights[] {
  const source = {
    physicalDensity: densityNumber(material?.physicalDensity ?? null),
    tradeDensity: densityNumber(material?.tradeDensity ?? null),
  };
  if (profile.shape === "standard_profile") {
    const weights = articleProfileWeights(profile, source, "physical", kgPerMeter);
    return weights ? [{ kind: "physical", density: null, origin: null, weights }] : [];
  }
  const result: KindWeights[] = [];
  for (const kind of ["trade", "physical"] as const) {
    const resolved = resolveDensity(source, kind);
    const weights = articleProfileWeights(profile, source, kind, kgPerMeter);
    if (resolved && weights) result.push({ kind, density: resolved.density, origin: resolved.origin, weights });
  }
  return result;
}

// One base unit's real weight — what Använd som vikt writes to Vikt (kg).
export function realWeightPerUnit(byKind: KindWeights[], unitCode: string): number | null {
  const real = byKind.find((entry) => entry.kind === "physical");
  return real ? weightPerUnit(real.weights, unitCode) : null;
}
