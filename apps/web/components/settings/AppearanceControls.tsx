"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ThemeToggle } from "../ThemeToggle";
import { useUserPrefs } from "../UserPrefsProvider";
import { useFavorites } from "../FavoritesProvider";
import { useThemeBoot } from "../ThemeBootProvider";
import { DENSITY_LABELS, TABLE_DENSITIES } from "../../lib/listColumns";
import { NAV_LABEL_LABELS, NAV_LABEL_SIZES } from "../../lib/navLabels";
import { FAVORITES_PLACEMENTS, FAVORITES_PLACEMENT_LABELS, favoritesPlacement, type FavoritesPlacement } from "../../lib/overviewCards";
import segmentedStyles from "../ThemeToggle.module.css";
import own from "./AppearanceControls.module.css";

// Tema, Täthet, Flikar, Namn under ikonerna and Favoriter — the user menu's settings,
// also shown on Mina inställningar (the user's choice 2026-11-13: copied to
// the page, nothing moved out of the menu yet). One component, so the two
// places can never disagree; each passes its own section/label classes.
export function AppearanceControls({ classes }: { classes: { section?: string; label?: string } }) {
  const router = useRouter();
  const pathname = usePathname();
  const { boot } = useThemeBoot();
  const { density, setDensity, documentTabs, setDocumentTabs, navLabels, setNavLabels } = useUserPrefs();
  const { favorites, inSidebar, onOverview, setPlacement } = useFavorites();
  const [placementSaving, setPlacementSaving] = useState(false);
  const placement = favoritesPlacement(inSidebar, onOverview);

  async function choosePlacement(next: FavoritesPlacement) {
    if (next === placement || placementSaving) return;
    setPlacementSaving(true);
    const saved = await setPlacement(next);
    setPlacementSaving(false);
    // Översikten draws its cards on the server.
    if (saved && pathname === "/") router.refresh();
  }

  return (
    <>
      {/* An administrator may lock the theme (System → Teman). */}
      {!boot.locked && (
        <div className={classes.section}>
          <span className={classes.label}>Tema</span>
          <ThemeToggle />
        </div>
      )}
      {/* Täthet (Nav som program, punkt 6; hela Nav sedan 2026-11-28): Kompakt
          or Bekväm — type, air and table rows on a computer. Hidden at phone
          width, where it changes nothing (the user, 2026-12-09). */}
      <div className={[classes.section, own.wideOnly].filter(Boolean).join(" ")}>
        <span className={classes.label}>Täthet</span>
        <div className={segmentedStyles.segmented} role="radiogroup" aria-label="Täthet">
          {TABLE_DENSITIES.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={density === d}
              data-active={density === d}
              onClick={() => setDensity(d)}
            >
              {DENSITY_LABELS[d]}
            </button>
          ))}
        </div>
      </div>
      {/* Flikar (Programramen): a tab per function on a wide screen. Hidden
          below the tabs' width, where it changes nothing (the user, 2026-12-09). */}
      <div className={[classes.section, own.tabsOnly].filter(Boolean).join(" ")}>
        <span className={classes.label}>Flikar</span>
        <div className={segmentedStyles.segmented} role="radiogroup" aria-label="Flikar">
          {[true, false].map((on) => (
            <button
              key={String(on)}
              type="button"
              role="radio"
              aria-checked={documentTabs === on}
              data-active={documentTabs === on}
              onClick={() => setDocumentTabs(on)}
            >
              {on ? "På" : "Av"}
            </button>
          ))}
        </div>
      </div>
      {/* Namn under ikonerna (2026-11-25): the main menu's names, and their size. */}
      <div className={classes.section}>
        <span className={classes.label}>Namn under ikonerna</span>
        <div className={segmentedStyles.segmented} role="radiogroup" aria-label="Namn under ikonerna">
          {NAV_LABEL_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={navLabels === size}
              data-active={navLabels === size}
              onClick={() => setNavLabels(size)}
            >
              {NAV_LABEL_LABELS[size]}
            </button>
          ))}
        </div>
      </div>
      {/* Var favoriterna visas: the sidebar group and/or Översikten's card. */}
      {favorites !== null && (
        <div className={classes.section}>
          <span className={classes.label}>Favoriter</span>
          <div className={segmentedStyles.segmented} role="radiogroup" aria-label="Favoriter" aria-busy={placementSaving}>
            {FAVORITES_PLACEMENTS.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={placement === p}
                data-active={placement === p}
                disabled={placementSaving}
                onClick={() => void choosePlacement(p)}
              >
                {FAVORITES_PLACEMENT_LABELS[p]}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
