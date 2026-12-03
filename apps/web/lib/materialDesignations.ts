import type { MaterialDesignation } from "./types";

// Andra beteckningar (migration 0243): the material's names in other
// countries' standards. The rules mirror @navet/shared material.ts
// (formatMaterialDesignation, materialDesignationKey, the schema's limits) —
// web-material-designations.test.ts compares them.

// The standards the dialog suggests, with the country they belong to — the
// field takes any standard.
export const MATERIAL_DESIGNATION_STANDARDS: readonly { code: string; country: string }[] = [
  { code: "EN", country: "Europa" },
  { code: "SS", country: "Sverige" },
  { code: "DIN", country: "Tyskland" },
  { code: "AISI", country: "USA" },
  { code: "UNS", country: "USA" },
  { code: "ASTM", country: "USA" },
  { code: "AA", country: "USA, aluminium" },
  { code: "BS", country: "Storbritannien" },
  { code: "NF", country: "Frankrike" },
  { code: "UNI", country: "Italien" },
  { code: "JIS", country: "Japan" },
  { code: "GB", country: "Kina" },
  { code: "GOST", country: "Ryssland" },
];

export const MATERIAL_DESIGNATIONS_MAX = 20;
export const DESIGNATION_STANDARD_MAX = 20;
export const DESIGNATION_TEXT_MAX = 50;

// "SS 2333".
export function formatMaterialDesignation(designation: MaterialDesignation): string {
  return `${designation.standard} ${designation.designation}`;
}

// The list on one line: "AISI 304 · SS 2333".
export function materialDesignationsText(designations: readonly MaterialDesignation[]): string {
  return designations.map(formatMaterialDesignation).join(" · ");
}

function designationKey(designation: MaterialDesignation): string {
  return formatMaterialDesignation(designation).toLowerCase().replace(/\s+/g, " ").trim();
}

// The dialog's rows as the list to save: blank rows are dropped and the rest
// trimmed; a half-filled row, too many rows or the same designation twice is
// the error the server would give, in its words.
export function designationsFromRows(rows: readonly MaterialDesignation[]): { designations: MaterialDesignation[] } | { error: string } {
  const designations: MaterialDesignation[] = [];
  for (const row of rows) {
    const standard = row.standard.trim();
    const designation = row.designation.trim();
    if (standard === "" && designation === "") continue;
    if (standard === "") return { error: `Fyll i standarden för ${designation}.` };
    if (designation === "") return { error: `Fyll i beteckningen för ${standard}.` };
    designations.push({ standard, designation });
  }
  if (designations.length > MATERIAL_DESIGNATIONS_MAX) return { error: `Högst ${MATERIAL_DESIGNATIONS_MAX} beteckningar per material.` };
  const seen = new Map<string, string>();
  for (const designation of designations) {
    const key = designationKey(designation);
    const first = seen.get(key);
    if (first !== undefined) return { error: `${first} står två gånger.` };
    seen.set(key, formatMaterialDesignation(designation));
  }
  return { designations };
}
