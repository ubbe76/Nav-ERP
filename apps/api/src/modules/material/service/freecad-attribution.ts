import type { FreecadMaterialRecord } from "./freecad-cards.js";

// licenses/FreeCAD-materials.md — the credit the FreeCAD material cards ask
// for: the source and commit, each card's author and license with a link to
// the license, and what Nav changes. Built from the checked-in data file, so
// it cannot drift from the data: scripts/generate-freecad-materials.ts writes
// it with the data file (or alone with --attribution), and
// freecad-materials.test.ts compares the checked-in file byte for byte.
// Pure: no file access.

export const FREECAD_ATTRIBUTION_PATH = "licenses/FreeCAD-materials.md";

// Every license a card in the data file has needs a name and a link here —
// the test fails for one that is missing (a new license in FreeCAD).
export const FREECAD_CARD_LICENSES: Record<string, { name: string; url: string }> = {
  "CC-BY-3.0": { name: "CC BY 3.0", url: "https://creativecommons.org/licenses/by/3.0/" },
  "CC-BY-4.0": { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
  "CC-BY-SA-4.0": { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
  "LGPL-2.0-or-later": { name: "LGPL 2.0 eller senare", url: "https://www.gnu.org/licenses/old-licenses/lgpl-2.0.html" },
  "LGPL-2.1-or-later": { name: "LGPL 2.1 eller senare", url: "https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html" },
};

const STANDARD_DIR = "src/Mod/Material/Resources/Materials/Standard";

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function cardUrl(commit: string, file: string): string {
  return `https://github.com/FreeCAD/FreeCAD/blob/${commit}/${STANDARD_DIR}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

export function freecadLicenseName(license: string | null): string {
  if (license === null) return "ej angiven";
  return FREECAD_CARD_LICENSES[license]?.name ?? license;
}

export function freecadAttributionMarkdown(records: readonly FreecadMaterialRecord[], source: { commit: string; date: string }): string {
  const counts = new Map<string, number>();
  for (const record of records) counts.set(record.license ?? "", (counts.get(record.license ?? "") ?? 0) + 1);
  const licenseRows = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([license, count]) => {
      const known = FREECAD_CARD_LICENSES[license];
      const name = known ? `[${known.name}](${known.url})` : cell(license || "ej angiven");
      return `| ${name} | ${count} |`;
    });
  const cardRows = [...records]
    .sort((a, b) => a.file.localeCompare(b.file))
    .map(
      (record) =>
        `| ${cell(record.name)} | [${cell(record.file)}](${cardUrl(source.commit, record.file)}) | ${cell(record.author ?? "ej angiven")} | ${cell(freecadLicenseName(record.license))} |`
    );
  return [
    "# Materialdata från FreeCAD",
    "",
    "<!-- GENERERAD av apps/api/scripts/generate-freecad-materials.ts ur",
    "     apps/api/src/modules/material/data/freecad-materials.ts — redigera inte för hand. -->",
    "",
    "Knappen **Hämta från FreeCAD** under Artiklar → Material lägger in material ur",
    "materialbiblioteket i det fria CAD-programmet [FreeCAD](https://www.freecad.org):",
    `materialkorten i [\`${STANDARD_DIR}\`](https://github.com/FreeCAD/FreeCAD/tree/${source.commit}/${STANDARD_DIR})`,
    `vid commit \`${source.commit}\` (${source.date}). Datan ligger i`,
    "`apps/api/src/modules/material/data/freecad-materials.ts`.",
    "",
    "Varje materialkort har sin egen upphovsperson och licens, och datan används under",
    "kortets licens — den följer inte Nav|ERP:s egen licens (GPL-3.0-or-later).",
    "",
    "| Licens | Kort |",
    "|---|---|",
    ...licenseRows,
    "",
    "## Vad Nav ändrar",
    "",
    "- Nav tar bara benämning, materialnummer, standard, kategori (kortets mapp), materialtyp och densitet ur korten.",
    "- Densiteten räknas om från kg/m³ till kg/dm³ med fyra decimaler. Ett kort utan egen densitet får förälderkortets (`Inherits`).",
    "- Ett materialnummer som har tappat sina nollor fylls ut till fyra decimaler (1.117 blir 1.1170).",
    "- Kort utan densitet och platshållaren `Standard/Default.FCMat` tas inte med.",
    "- Handelsdensiteten kommer inte från FreeCAD utan från Nav|ERP:s egna regler, och den fysiska densiteten är bara ett startvärde som användaren kan ändra.",
    "- Andra beteckningar (AISI, SS, UNS …) kommer inte från FreeCAD utan från Nav|ERP:s egen lista (`apps/api/src/modules/material/data/material-designations.ts`).",
    "",
    "## Korten",
    "",
    "| Material | Kort | Upphovsperson | Licens |",
    "|---|---|---|---|",
    ...cardRows,
    "",
  ].join("\n");
}
