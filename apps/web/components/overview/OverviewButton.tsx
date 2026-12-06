"use client";

import { useOverview } from "./OverviewProvider";
import { useCanOpen } from "../PermissionsProvider";
import { OVERVIEW_KIND_TITLES, overviewAccessPath, type OverviewTarget } from "../../lib/overview";
import styles from "../articles/ArticleOverview.module.css";

interface OverviewButtonProps {
  target: OverviewTarget;
  // The accessible name ("Översikt för IO-1024") — the button is icon-only.
  label?: string;
  // "row" (26 px, inline after a number in a table) or "toolbar" (34 px,
  // beside HelpLink in a card header).
  size?: "row" | "toolbar";
}

// Opens the overview of an article or an order: in the Översiktsfönster
// when it is open, else in the floating panel (opened or re-targeted).
// preventDefault/stopPropagation so it can sit inside a row link or a
// clickable row without navigating. Hidden when the user can't open it.
export function OverviewButton({ target, label, size = "row" }: OverviewButtonProps) {
  const { show } = useOverview();
  const canOpen = useCanOpen();
  if (!canOpen(overviewAccessPath(target))) return null;
  const title = OVERVIEW_KIND_TITLES[target.kind];
  return (
    <button
      type="button"
      className={size === "toolbar" ? styles.toolbarButton : styles.rowButton}
      title={title}
      aria-label={label ?? title}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        show(target);
      }}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <path d="M3 3.5h10M3 8h10M3 12.5h10" />
        <circle cx="1.8" cy="3.5" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="1.8" cy="8" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="1.8" cy="12.5" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    </button>
  );
}
