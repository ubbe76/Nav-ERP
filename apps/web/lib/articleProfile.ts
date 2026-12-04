import {
  ARTICLE_PROFILE_SHAPES,
  articleKgPerMeter,
  articleProfileWeights,
  checkArticleProfile,
  DEFAULT_TUBE_STANDARD,
  isTubeStandard,
  kgPerMeterApplies,
  rectTubeCornerRadii,
  resolveDensity,
  roundWeight,
  TUBE_STANDARD_LABELS,
  TUBE_STANDARD_NAMES,
  TUBE_STANDARDS,
  tubeCornerRadii,
  WeightInputError,
  weightPerUnit,
  type ArticleProfile,
  type ArticleProfileShape,
  type DensityKind,
  type DensityOrigin,
  type DensitySource,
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
  // Empty is allowed: the piece's length, the rect tube's corner radii and
  // standard.
  optional?: boolean;
  placeholder?: string;
  // A choice instead of a number (the rect tube's standard): "" is the
  // default and is left out of the saved form.
  options?: readonly { value: string; label: string }[];
  // A wider field (the plåtdetalj's area runs to millions of mm²).
  wide?: boolean;
}

// The rect tube's standard: empty = EN 10219-2 (what a tube saved without
// one is counted with).
export const TUBE_STANDARD_OPTIONS = TUBE_STANDARDS.map((standard) => ({
  value: standard === DEFAULT_TUBE_STANDARD ? "" : standard,
  label: TUBE_STANDARD_LABELS[standard],
}));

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
  // Plåtdetalj: the flat pattern's area, read from a DXF (Läs in DXF) or
  // typed — no length, the weight is per piece.
  sheet_part: {
    label: "Plåtdetalj",
    fields: [
      { key: "thickness", label: "Tjocklek (mm)" },
      { key: "area", label: "Area (mm²)", placeholder: "utan hål", wide: true },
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
      { key: "standard", label: "Standard", optional: true, options: TUBE_STANDARD_OPTIONS },
      { key: "outerRadius", label: "Ytterradie (mm)", optional: true },
      { key: "innerRadius", label: "Innerradie (mm)", optional: true },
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
  for (const [key, value] of Object.entries(profile)) {
    if (key !== "shape" && (typeof value === "number" || typeof value === "string")) values[key] = String(value);
  }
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
    if (field.options) {
      const choice = draft.values[field.key] ?? "";
      if (choice === "") continue;
      if (!field.options.some((option) => option.value === choice)) return { profile: null, error: `Välj ${field.label.toLowerCase()}.` };
      profile[field.key] = choice;
      continue;
    }
    const text = (draft.values[field.key] ?? "").trim().replace(",", ".");
    const name = field.label.replace(/ \(mm²?\)$/, "");
    if (text === "") {
      if (field.optional) continue;
      return { profile: null, error: `Fyll i ${name.toLowerCase()}.` };
    }
    const value = Number(text);
    const zeroAllowed = field.key === "innerRadius";
    if (!Number.isFinite(value) || value < 0 || (value === 0 && !zeroAllowed)) {
      return { profile: null, error: `${name} måste vara ett tal större än 0.` };
    }
    profile[field.key] = value;
  }
  const result = profile as unknown as ArticleProfile;
  try {
    checkArticleProfile(result);
  } catch (err) {
    if (err instanceof WeightInputError) return { profile: result, error: err.message };
    throw err;
  }
  return { profile: result, error: null };
}

const mm = (value: number) => value.toLocaleString("sv-SE", { maximumFractionDigits: 2 });

function draftNumber(draft: ProfileDraft, key: string): number | null {
  const text = (draft.values[key] ?? "").trim().replace(",", ".");
  const value = text === "" ? Number.NaN : Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

// The rect tube's standard as the draft holds it ("" = EN 10219-2).
export function draftTubeStandard(draft: ProfileDraft) {
  const value = draft.values.standard ?? "";
  return isTubeStandard(value) ? value : DEFAULT_TUBE_STANDARD;
}

// The rect tube's empty corner radius shows what is counted instead (the
// field holds 11 characters, so the number alone): the chosen standard's
// radius for the wall typed so far, weight.ts's rectTubeCornerRadii — the
// outer one at most half the smallest side, the inner keeping the
// standard's distance from the outer.
export function cornerRadiusPlaceholder(draft: ProfileDraft, key: string): string | undefined {
  if (draft.shape !== "rect_tube" || (key !== "outerRadius" && key !== "innerRadius")) return undefined;
  const wall = draftNumber(draft, "wall");
  if (wall === null) return undefined;
  const radii = rectTubeCornerRadii({
    width: draftNumber(draft, "width") ?? Number.POSITIVE_INFINITY,
    height: draftNumber(draft, "height") ?? Number.POSITIVE_INFINITY,
    wall,
    standard: draftTubeStandard(draft),
    outerRadius: draftNumber(draft, "outerRadius") ?? undefined,
  });
  return mm(key === "outerRadius" ? radii.outer : radii.inner);
}

// Kontroll mot standarden: an own outer radius outside the chosen standard's
// tolerance for the wall (EN 10219-2 1,6t–2,4t up to 6 mm, EN 10210-2 at
// most 3t, EN 10305-5 at most 1,5t/2,2t …). A hint, never a refusal — a
// supplier's own section may differ.
export function cornerRadiusWarning(profile: ArticleProfile | null): string | null {
  if (!profile || profile.shape !== "rect_tube" || profile.outerRadius === undefined) return null;
  const standard = profile.standard ?? DEFAULT_TUBE_STANDARD;
  const { outerMin, outerMax } = tubeCornerRadii(profile.wall, standard);
  const r = profile.outerRadius;
  if ((outerMin === null || r >= outerMin) && (outerMax === null || r <= outerMax)) return null;
  const range = outerMin === null ? `högst ${mm(outerMax!)} mm` : outerMax === null ? `minst ${mm(outerMin)} mm` : `${mm(outerMin)}–${mm(outerMax)} mm`;
  return `Ytterradien ${mm(r)} mm ligger utanför ${TUBE_STANDARD_NAMES[standard]}:s tolerans för godstjockleken ${mm(profile.wall)} mm (${range}) — stämmer den med leverantörens tabell?`;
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

function densitySource(material: MaterialDensities | null): DensitySource {
  return {
    physicalDensity: densityNumber(material?.physicalDensity ?? null),
    tradeDensity: densityNumber(material?.tradeDensity ?? null),
  };
}

const kgText = (value: number) => roundWeight(value).toLocaleString("sv-SE", { maximumFractionDigits: 3 });

export interface KindWeights {
  kind: DensityKind;
  // The density used and where it came from (trade without its own figure
  // falls back to the physical one); null when the weight is the article's
  // Vikt per meter (a standard profile, or an own figure on another form).
  density: number | null;
  origin: DensityOrigin | null;
  weights: ProfileWeights;
}

// The theoretical and the real (fysisk densitet) weights of a valid form.
// The theoretical one is the article's own Vikt per meter when it has one,
// otherwise the form with the handelsdensitet (weight.ts,
// articleProfileWeights). A standard profile weighs its Vikt per meter and
// gives one entry; a kind without a figure is left out.
export function profileWeightsByKind(
  profile: ArticleProfile,
  material: MaterialDensities | null,
  kgPerMeter: number | null
): KindWeights[] {
  const source = densitySource(material);
  if (profile.shape === "standard_profile") {
    const weights = articleProfileWeights(profile, source, "physical", kgPerMeter);
    return weights ? [{ kind: "physical", density: null, origin: null, weights }] : [];
  }
  const own = kgPerMeterApplies(profile.shape) ? articleKgPerMeter(kgPerMeter) : null;
  const result: KindWeights[] = [];
  for (const kind of ["trade", "physical"] as const) {
    const weights = articleProfileWeights(profile, source, kind, kgPerMeter);
    if (!weights) continue;
    if (kind === "trade" && own !== null) {
      result.push({ kind, density: null, origin: null, weights });
      continue;
    }
    const resolved = resolveDensity(source, kind);
    if (resolved) result.push({ kind, density: resolved.density, origin: resolved.origin, weights });
  }
  return result;
}

// The empty Vikt per meter shows what the theoretical weight is counted
// with instead: the form with the material's handelsdensitet, the number
// alone like the corner radii. None for a standard profile (the field is
// its only weight) or without a density.
export function weightPerMeterPlaceholder(profile: ArticleProfile | null, material: MaterialDensities | null): string | undefined {
  if (!profile || profile.shape === "standard_profile") return undefined;
  const perMeter = articleProfileWeights(profile, densitySource(material), "trade")?.perMeter ?? null;
  return perMeter !== null && perMeter > 0 ? kgText(perMeter) : undefined;
}

// How far an own Vikt per meter may lie from the form's before the card
// asks: the steel tables and the form agree within a percent or two.
export const WEIGHT_PER_METER_TOLERANCE = 0.05;

// Kontroll mot formen: an own Vikt per meter that lies more than 5 % from
// what the form gives with the material's handelsdensitet — a typo, or
// dimensions changed after the figure was written. A hint, never a refusal.
export function weightPerMeterWarning(
  profile: ArticleProfile | null,
  material: MaterialDensities | null,
  kgPerMeter: number | null
): string | null {
  const own = articleKgPerMeter(kgPerMeter);
  if (!profile || own === null || profile.shape === "standard_profile") return null;
  const computed = articleProfileWeights(profile, densitySource(material), "trade")?.perMeter ?? null;
  if (computed === null || !(computed > 0)) return null;
  const deviation = Math.abs(own - computed) / computed;
  if (deviation <= WEIGHT_PER_METER_TOLERANCE) return null;
  return `Vikt per meter ${kgText(own)} kg/m skiljer sig ${Math.round(deviation * 100)} % från formens ${kgText(computed)} kg/m — stämmer den med leverantörens tabell?`;
}

// One base unit's real weight — what Använd som vikt writes to Vikt (kg).
export function realWeightPerUnit(byKind: KindWeights[], unitCode: string): number | null {
  const real = byKind.find((entry) => entry.kind === "physical");
  return real ? weightPerUnit(real.weights, unitCode) : null;
}
