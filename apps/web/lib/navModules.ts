// The sidebar's modules in its order, each with its hub page and sections
// from lib/moduleNav.ts — read by the palette (lib/commandPalette.ts) and
// Översikten's Favoriter card (lib/favoriteGroups.ts), so neither keeps its
// own copy. Its own file: hub-icons.test.ts and module-nav-routes.test.ts
// read moduleNav.ts as text and take every `href` there for a hub row.
import {
  ARTIKLAR_SECTIONS,
  EKONOMI_SECTIONS,
  FORSALJNING_SECTIONS,
  INKOP_SECTIONS,
  KVALITET_SECTIONS,
  LAGER_SECTIONS,
  PERSONAL_SECTIONS,
  RAPPORTER_SECTIONS,
  SYSTEM_SECTIONS,
  TILLVERKNING_SECTIONS,
  type ModuleNavSection,
} from "./moduleNav";

// `key` names the module's colour, --module-<key> in tokens.css (the rail
// icon, the tab's top line, the panel's marker; 2026-12-03).
export type ModuleKey = "articles" | "purchase" | "sales" | "manufacturing" | "stock" | "staff" | "quality" | "finance" | "reports" | "system";

export const NAV_MODULES: readonly { key: ModuleKey; title: string; href: string; sections: ModuleNavSection[] }[] = [
  { key: "articles", title: "Artiklar", href: "/artiklar", sections: ARTIKLAR_SECTIONS },
  { key: "purchase", title: "Inköp", href: "/inkop", sections: INKOP_SECTIONS },
  { key: "sales", title: "Försäljning", href: "/forsaljning", sections: FORSALJNING_SECTIONS },
  { key: "manufacturing", title: "Tillverkning", href: "/tillverkning", sections: TILLVERKNING_SECTIONS },
  { key: "stock", title: "Lager", href: "/lager", sections: LAGER_SECTIONS },
  { key: "staff", title: "Personal & lön", href: "/personal", sections: PERSONAL_SECTIONS },
  { key: "quality", title: "Kvalitet", href: "/kvalitet", sections: KVALITET_SECTIONS },
  { key: "finance", title: "Ekonomi", href: "/ekonomi", sections: EKONOMI_SECTIONS },
  { key: "reports", title: "Rapporter", href: "/rapporter", sections: RAPPORTER_SECTIONS },
  { key: "system", title: "System", href: "/system", sections: SYSTEM_SECTIONS },
];
