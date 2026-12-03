import type { MaterialDesignation } from "@navet/shared";

// Navs materiallista (2026-12-03): Nav's own Swedish material list, which
// replaced FreeCAD's material library (the user: "Det saknas en hel del
// material som är vanliga i Sverige. Och jag vill ha det på svenska"). The
// data is data/material-library.ts; this file is its shape and the
// categories and kinds it may use — material-library.test.ts holds every
// entry to them, and trade-density-rules.ts reads them.

export const MATERIAL_LIBRARY_CATEGORIES = [
  "Stål",
  "Rostfritt stål",
  "Gjutjärn",
  "Aluminium",
  "Koppar och kopparlegeringar",
  "Plast",
  "Gummi",
] as const;
export type MaterialLibraryCategory = (typeof MATERIAL_LIBRARY_CATEGORIES)[number];

// The kind (materialtyp, materials.kind_of_material) per category — the
// steel trade's and the standards' Swedish names for the groups.
export const MATERIAL_LIBRARY_KINDS = {
  Stål: [
    "Olegerat stål",
    "Konstruktionsstål",
    "Maskinstål",
    "Normaliserat finkornsstål",
    "Höghållfast seghärdat stål",
    "Konstruktionsrör",
    "Kallformningsstål",
    "Kallvalsad tunnplåt",
    "Varmvalsad tunnplåt",
    "Varmförzinkad tunnplåt",
    "Precisionsrör",
    "Tryckkärlsstål",
    "Seghärdningsstål",
    "Fjäderstål",
    "Sätthärdningsstål",
    "Automatstål",
    "Kullagerstål",
    "Kallarbetsstål",
    "Varmarbetsstål",
    "Plastformsstål",
    "Snabbstål",
  ],
  "Rostfritt stål": ["Austenitiskt", "Värmebeständigt austenitiskt", "Ferritiskt", "Martensitiskt", "Utskiljningshärdande", "Duplex"],
  Gjutjärn: ["Gråjärn", "Segjärn", "Aducergjutjärn, svart", "Aducergjutjärn, vitt"],
  Aluminium: [
    "Ospecificerad legering",
    "Rent aluminium",
    "Automatlegering",
    "Al-Cu-legering",
    "Al-Mn-legering",
    "Al-Mg-legering",
    "Al-Mg-Si-legering",
    "Al-Zn-legering",
    "Gjutlegering",
  ],
  "Koppar och kopparlegeringar": [
    "Koppar",
    "Mässing",
    "Automatmässing",
    "Blyfri mässing",
    "Tennbrons",
    "Gjuten tennbrons",
    "Aluminiumbrons",
    "Kopparnickel",
    "Nysilver",
    "Berylliumkoppar",
    "Kromzirkoniumkoppar",
  ],
  Plast: ["Standardplast", "Konstruktionsplast", "Fluorplast", "Högpresterande plast", "Bioplast"],
  Gummi: ["Elastomer"],
} as const satisfies Record<MaterialLibraryCategory, readonly string[]>;

export interface MaterialLibraryEntry {
  // The upsert key (materials.library_id). An entry that took over a
  // FreeCAD card Nav used to import keeps the card's UUID, so the rows the
  // earlier import made follow the list; a new entry has a UUID v5 of its
  // key. Never change an id — the rows would be orphaned.
  id: string;
  // The standard's name (S355J2, X5CrNi18-10, EN AW-6082, CuZn39Pb3) or, for
  // plastics and rubber, the abbreviation with the Swedish name.
  name: string;
  category: MaterialLibraryCategory;
  kind: string;
  // EN 10027-2 number (1.4301), EN copper number (CW614N), EN 1560 number
  // (EN-JL1040); null for aluminium (the name is the number) and plastics.
  materialNumber: string | null;
  standardCode: string | null;
  // kg/dm³, confirmed by two independent sources (kept outside the repo).
  physicalDensity: number;
  // Andra beteckningar, each confirmed by two independent sources.
  designations: readonly MaterialDesignation[];
}
