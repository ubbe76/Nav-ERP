"use client";

import { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { Field, Input, Select } from "../ui/Field";
import { FormError, FormHint } from "../ui/Form";
import { SectionHeading } from "../ui/SectionHeading";
import { GatedLink } from "../ui/GatedLink";
import { SearchPicker } from "../ui/SearchPicker";
import { useCan } from "../PermissionsProvider";
import { DxfAreaDialog } from "./DxfAreaDialog";
import { apiFetch } from "../../lib/api";
import { formatDensity } from "../../lib/format";
import { materialDesignationsText } from "../../lib/materialDesignations";
import {
  cornerRadiusPlaceholder,
  cornerRadiusWarning,
  draftTubeStandard,
  isProfileShape,
  PROFILE_SHAPE_FIELDS,
  PROFILE_SHAPE_OPTIONS,
  profileWeightsByKind,
  realWeightPerUnit,
  weightPerMeterPlaceholder,
  weightPerMeterWarning,
  type ProfileDraft,
} from "../../lib/articleProfile";
import { roundWeight, TUBE_STANDARD_NAMES, type ArticleProfile, type ProfileWeights } from "../../lib/weight";
import type { Article, Material, Paged } from "../../lib/types";
import styles from "./ArticleForm.module.css";

// Allmänt → Material och form (0242): the material (Artiklar → Material),
// the form with its dimensions and the catalogue's Vikt per meter, and the
// weights they give — theoretical with the handelsdensitet (or the article's
// own Vikt per meter, which wins), real with the fysisk densitet — computed
// here while the user types (lib/weight.ts, the mirror of the API's rule).
// Nothing computed is stored: the empty Vikt per meter only shows the
// form's figure, and Använd som vikt writes the real weight per base unit to
// Vikt (kg), which Spara saves. A plåtdetalj's area can be read from the flat
// pattern's DXF (Läs in DXF, DxfAreaDialog); it has no Vikt per meter.

const kg = (value: number) => roundWeight(value).toLocaleString("sv-SE", { maximumFractionDigits: 3 });

function weightText(weights: ProfileWeights, sheet: boolean): string {
  const parts: string[] = [];
  if (sheet && weights.perSquareMeter !== null) parts.push(`${kg(weights.perSquareMeter)} kg/m²`);
  else if (weights.perMeter !== null) parts.push(`${kg(weights.perMeter)} kg/m`);
  if (weights.perPiece !== null) parts.push(`${kg(weights.perPiece)} kg/st`);
  return parts.join(" · ");
}

const materialLabel = (m: Material) => `${m.name}${m.materialNumber ? ` · ${m.materialNumber}` : ""}${m.active ? "" : " (inaktivt)"}`;

// The picker's row: the material, then its category and Andra beteckningar —
// the search finds it by any of them (SS 2333, AISI 304 …).
function MaterialOption({ material }: { material: Material }) {
  const details = [material.category, materialDesignationsText(material.designations)].filter(Boolean).join(" · ");
  return (
    <span style={{ display: "flex", flexDirection: "column" }}>
      <span>{materialLabel(material)}</span>
      {details && <span style={{ fontSize: 12, color: "var(--color-text-muted)" }}>{details}</span>}
    </span>
  );
}

export function MaterialFormSection({
  article,
  materialId,
  onMaterialChange,
  draft,
  onDraftChange,
  profile,
  profileError,
  weightPerMeter,
  onWeightPerMeterChange,
  baseUnitCode,
  onUseWeight,
}: {
  article: Article;
  materialId: string;
  onMaterialChange: (id: string) => void;
  draft: ProfileDraft;
  onDraftChange: (draft: ProfileDraft) => void;
  // profileFromDraft's result for the draft.
  profile: ArticleProfile | null;
  profileError: string | null;
  weightPerMeter: string;
  onWeightPerMeterChange: (value: string) => void;
  baseUnitCode: string;
  onUseWeight: (kg: string) => void;
}) {
  const [materials, setMaterials] = useState<Material[] | null>(null);
  const [dxfOpen, setDxfOpen] = useState(false);
  const canSaveFile = useCan()(["artiklar"]);

  useEffect(() => {
    apiFetch<Paged<Material>>("/api/v1/materials?limit=1000&includeInactive=true&sort=name")
      .then((page) => setMaterials(page.rows))
      .catch(() => setMaterials([]));
  }, []);

  // The register with the inactive ones (an inactive material may stay where
  // it was chosen) gives the chosen material's densities; the picker offers
  // only active ones.
  const material = materials?.find((m) => m.id === materialId) ?? null;
  const typedKgPerMeter = weightPerMeter.trim() === "" ? null : Number(weightPerMeter);
  const kgPerMeter = typedKgPerMeter !== null && Number.isFinite(typedKgPerMeter) ? typedKgPerMeter : null;
  // Only a positive figure counts (weight.ts, articleKgPerMeter).
  const hasKgPerMeter = kgPerMeter !== null && kgPerMeter > 0;
  const validProfile = profileError ? null : profile;

  const byKind = validProfile ? profileWeightsByKind(validProfile, material, kgPerMeter) : [];
  const sheetPart = draft.shape === "sheet_part";
  // Plåt and plåtdetalj show kg/m²; a plåtdetalj has no kg/m at all.
  const sheet = profile?.shape === "sheet" || profile?.shape === "sheet_part";
  const perUnit = realWeightPerUnit(byKind, baseUnitCode);

  function weightLabel(entry: (typeof byKind)[number]): string {
    if (entry.density === null) return entry.kind === "trade" ? "Teoretisk vikt (Vikt per meter)" : "Vikt (Vikt per meter)";
    const density = formatDensity(entry.density);
    if (entry.kind === "physical") return `Verklig vikt (fysisk densitet ${density})`;
    return entry.origin === "physical" ? `Teoretisk vikt (ingen handelsdensitet — fysisk ${density})` : `Teoretisk vikt (handelsdensitet ${density})`;
  }

  // Why no weight is shown, when the form is filled in but nothing comes out.
  function missingText(): string | null {
    if (!profile || profileError) return null;
    if (profile.shape === "standard_profile") return hasKgPerMeter ? null : "Fyll i Vikt per meter (kg/m) för att få vikten.";
    if (!materialId) {
      return hasKgPerMeter && profile.shape !== "sheet_part" ? "Välj material för att få den verkliga vikten." : "Välj material för att få vikten.";
    }
    if (material && byKind.every((entry) => entry.density === null)) return "Materialet har ingen densitet — fyll i den under Artiklar → Material.";
    return null;
  }

  const fields = draft.shape === "" ? [] : PROFILE_SHAPE_FIELDS[draft.shape].fields;
  const radiusWarning = cornerRadiusWarning(profile);
  const kgPerMeterWarning = weightPerMeterWarning(validProfile, material, kgPerMeter);
  const missing = missingText();

  return (
    <section className={styles.section}>
      <SectionHeading>Material och form</SectionHeading>
      <div className={styles.grid}>
        <Field label="Material" htmlFor="materialId">
          {materials === null ? (
            // Until the register is read: the saved material by name.
            <Input id="materialId" disabled value={article.materialName ?? ""} />
          ) : (
            <SearchPicker<Material>
              id="materialId"
              endpoint="/api/v1/materials"
              value={material}
              onChange={(picked) => {
                // A material added since the register was read joins it.
                if (picked && !materials.some((m) => m.id === picked.id)) setMaterials([...materials, picked]);
                onMaterialChange(picked?.id ?? "");
              }}
              formatLabel={materialLabel}
              renderOption={(m) => <MaterialOption material={m} />}
              placeholder="Sök benämning, nummer eller beteckning (SS 2333, AISI 304)…"
              emptyText="Inga material matchar sökningen"
            />
          )}
        </Field>
        <Field label="Form" htmlFor="profileShape">
          <Select
            id="profileShape"
            value={draft.shape}
            onChange={(e) => onDraftChange({ ...draft, shape: isProfileShape(e.target.value) ? e.target.value : "" })}
          >
            <option value="">— Ingen —</option>
            {PROFILE_SHAPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        {fields.map((field) => (
          <Field key={field.key} label={field.label} htmlFor={`profile-${field.key}`}>
            {field.options ? (
              <Select
                id={`profile-${field.key}`}
                value={draft.values[field.key] ?? ""}
                onChange={(e) => onDraftChange({ ...draft, values: { ...draft.values, [field.key]: e.target.value } })}
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id={`profile-${field.key}`}
                type="number"
                size={field.wide ? "sm" : "xs"}
                min="0"
                step="any"
                required={!field.optional}
                placeholder={cornerRadiusPlaceholder(draft, field.key) ?? field.placeholder}
                value={draft.values[field.key] ?? ""}
                onChange={(e) => onDraftChange({ ...draft, values: { ...draft.values, [field.key]: e.target.value } })}
              />
            )}
          </Field>
        ))}
        {sheetPart ? (
          <div className={styles.dxfButton}>
            <Button type="button" variant="secondary" onClick={() => setDxfOpen(true)}>
              Läs in DXF…
            </Button>
          </div>
        ) : (
          <Field label="Vikt per meter (kg/m)" htmlFor="weightPerMeter">
            <Input
              id="weightPerMeter"
              type="number"
              size="xs"
              min="0"
              step="any"
              placeholder={weightPerMeterPlaceholder(validProfile, material)}
              value={weightPerMeter}
              onChange={(e) => onWeightPerMeterChange(e.target.value)}
            />
          </Field>
        )}
      </div>
      {sheetPart ? (
        <FormHint>
          Plåtdetalj: arean är den utbredda plåtens yta utan hål, i mm² — <strong>Läs in DXF</strong> räknar ut den ur
          DXF-filen. Vikten per styck är arean × tjockleken × densiteten. Densiteterna står under{" "}
          <GatedLink href="/artiklar/material">Artiklar → Material</GatedLink>.
        </FormHint>
      ) : (
        <FormHint>
          Vikt per meter: tomt räknas den teoretiska vikten ur formen med materialets handelsdensitet — talet i fältet. Skriver
          du leverantörens kg/m gäller den i stället, även på inköpsraden. Balk/standardprofil (HEA, IPE, UPE, L-profil …) har
          bara den. Densiteterna står under <GatedLink href="/artiklar/material">Artiklar → Material</GatedLink>.
        </FormHint>
      )}
      {draft.shape === "rect_tube" && (
        <FormHint>
          Tomma hörnradier räknas med {TUBE_STANDARD_NAMES[draftTubeStandard(draft)]}:s radier för godstjockleken — talet i fältet.
        </FormHint>
      )}
      <FormError margin="above">{profileError}</FormError>
      {!profileError && radiusWarning && <FormHint>{radiusWarning}</FormHint>}
      {kgPerMeterWarning && <FormHint>{kgPerMeterWarning}</FormHint>}
      {missing && <FormHint>{missing}</FormHint>}
      {byKind.length > 0 && (
        <dl className={styles.weights}>
          {byKind.map((entry) => (
            <div key={entry.kind} className={styles.weightRow}>
              <dt>{weightLabel(entry)}</dt>
              <dd>{weightText(entry.weights, sheet) || "—"}</dd>
            </div>
          ))}
          {perUnit !== null && (
            <div className={styles.weightRow}>
              <dt>Verklig vikt per {baseUnitCode}</dt>
              <dd className={styles.weightUse}>
                {kg(perUnit)} kg
                <Button type="button" variant="secondary" size="small" onClick={() => onUseWeight(String(roundWeight(perUnit)))}>
                  Använd som vikt
                </Button>
              </dd>
            </div>
          )}
        </dl>
      )}
      {byKind.length > 0 && perUnit === null && !sheetPart && baseUnitCode.trim().toLowerCase() === "st" && profile?.length === undefined && (
        <FormHint>Fyll i längden för att få vikten per st.</FormHint>
      )}
      {byKind.length > 0 && perUnit === null && sheetPart && (
        <FormHint>En plåtdetalj vägs per st, m² eller kg — grundenheten {baseUnitCode} säger inget om vikten.</FormHint>
      )}
      <DxfAreaDialog
        articleId={article.id}
        open={dxfOpen}
        onClose={() => setDxfOpen(false)}
        canSaveFile={canSaveFile}
        onUse={(area) => onDraftChange({ ...draft, values: { ...draft.values, area: String(area) } })}
      />
    </section>
  );
}
