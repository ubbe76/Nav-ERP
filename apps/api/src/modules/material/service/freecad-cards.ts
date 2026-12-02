import { round4 } from "@navet/shared";

// FreeCAD's material cards (src/Mod/Material/Resources/Materials/Standard,
// one .FCMat per material). The files are YAML despite the extension; the
// generator script (scripts/generate-freecad-materials.ts) parses them with
// the failsafe schema — every scalar a string, so an unquoted 1.1170 keeps
// its zeros — and hands each document to freecadCard here. Pure: no file or
// database access, so the rules are tested without a FreeCAD checkout.

export interface FreecadMaterialRecord {
  uuid: string;
  name: string;
  // The folder under Standard (Metal/Steel, Wood …).
  category: string;
  materialNumber: string | null;
  standardCode: string | null;
  kindOfMaterial: string | null;
  // kg/dm³ (four decimals, the column's scale).
  physicalDensity: number;
  // The card's own license and author — kept per entry in the data file.
  license: string | null;
  author: string | null;
  file: string;
}

interface ParsedCard {
  uuid: string;
  name: string;
  category: string;
  materialNumber: string | null;
  standardCode: string | null;
  kindOfMaterial: string | null;
  density: number | null;
  inherits: string[];
  license: string | null;
  author: string | null;
  file: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

// A density as FreeCAD writes it ("7800 kg/m^3", "1200,00 kg/m^3",
// "1750.000 kg/m^3") in kg/dm³. Unknown unit or no number ⇒ null.
const DENSITY_UNITS: Record<string, number> = {
  "kg/m^3": 1 / 1000,
  "kg/m3": 1 / 1000,
  "kg/dm^3": 1,
  "kg/dm3": 1,
  "g/cm^3": 1,
  "g/cm3": 1,
  "t/m^3": 1,
  "t/m3": 1,
};

export function parseDensity(value: string): number | null {
  const match = /^\s*([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z/^0-9]+)\s*$/.exec(value);
  if (!match) return null;
  const factor = DENSITY_UNITS[match[2]!];
  if (factor === undefined) return null;
  const number = Number(match[1]!.replace(",", "."));
  if (!Number.isFinite(number) || number <= 0) return null;
  const density = round4(number * factor);
  return density > 0 ? density : null;
}

// EN 10027-2 numbers are d.dddd; FreeCAD's conversion dropped trailing zeros
// on some cards ("1.117" is 28Mn6 = 1.1170), so a d.d–d.ddd number is padded.
// Anything else (3.3535.26, A96061) is kept as written.
export function normalizeMaterialNumber(value: string | null): string | null {
  if (value == null) return null;
  return /^[0-9]\.[0-9]{1,3}$/.test(value) ? value.padEnd(6, "0") : value;
}

// The folder of a card relative to Standard ("Metal/Steel/Steel-S235JR.FCMat"
// → "Metal/Steel"); a card directly in Standard (Default) has none.
export function categoryOf(relativePath: string): string | null {
  const parts = relativePath.split("/");
  return parts.length > 1 ? parts.slice(0, -1).join("/") : null;
}

// One card. Null when it is not a material we import: no UUID or name, or no
// category folder (Standard/Default.FCMat is FreeCAD's 1 kg/m³ placeholder).
// The density is searched under every model (LinearElastic, Density …).
export function freecadCard(document: unknown, relativePath: string): ParsedCard | null {
  const doc = record(document);
  const general = record(doc?.General);
  const uuid = text(general?.UUID);
  const name = text(general?.Name);
  const category = categoryOf(relativePath);
  if (!uuid || !name || !category) return null;
  const models = record(doc?.Models) ?? {};
  let density: number | null = null;
  for (const model of Object.values(models)) {
    const value = text(record(model)?.Density);
    if (value != null) {
      density = parseDensity(value);
      if (density != null) break;
    }
  }
  const standard = record(models.MaterialStandard);
  const inherits = Object.values(record(doc?.Inherits) ?? {})
    .map((parent) => text(record(parent)?.UUID))
    .filter((id): id is string => id != null);
  return {
    uuid,
    name,
    category,
    materialNumber: normalizeMaterialNumber(text(standard?.MaterialNumber)),
    standardCode: text(standard?.StandardCode),
    kindOfMaterial: text(standard?.KindOfMaterial),
    density,
    inherits,
    license: text(general?.License),
    author: text(general?.Author),
    file: relativePath,
  };
}

// A card without its own density takes its parent's (Inherits → UUID),
// up the chain; a card whose chain gives none is left out.
export function resolveFreecadCards(cards: ParsedCard[]): FreecadMaterialRecord[] {
  const byUuid = new Map(cards.map((card) => [card.uuid, card]));
  function density(card: ParsedCard, seen: Set<string>): number | null {
    if (card.density != null) return card.density;
    for (const parentId of card.inherits) {
      const parent = byUuid.get(parentId);
      if (!parent || seen.has(parentId)) continue;
      const found = density(parent, new Set([...seen, parentId]));
      if (found != null) return found;
    }
    return null;
  }
  const records: FreecadMaterialRecord[] = [];
  for (const card of cards) {
    const physicalDensity = density(card, new Set([card.uuid]));
    if (physicalDensity == null) continue;
    records.push({
      uuid: card.uuid,
      name: card.name,
      category: card.category,
      materialNumber: card.materialNumber,
      standardCode: card.standardCode,
      kindOfMaterial: card.kindOfMaterial,
      physicalDensity,
      license: card.license,
      author: card.author,
      file: card.file,
    });
  }
  return records.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}
