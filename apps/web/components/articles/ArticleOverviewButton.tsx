"use client";

import { OverviewButton } from "../overview/OverviewButton";

interface ArticleOverviewButtonProps {
  articleId: string;
  // For the accessible name only — the visible button is icon-only.
  articleNumber?: string;
  // "row" (26 px, inline after an article number in a table) or "toolbar"
  // (34 px, beside HelpLink in a card header).
  size?: "row" | "toolbar";
}

// Opens (or re-targets) the Artikelöversikt for one article — in the
// Översiktsfönster when it is open, else in the floating panel.
export function ArticleOverviewButton({ articleId, articleNumber, size = "row" }: ArticleOverviewButtonProps) {
  return (
    <OverviewButton
      target={{ kind: "article", id: articleId }}
      label={articleNumber ? `Artikelöversikt för ${articleNumber}` : "Artikelöversikt"}
      size={size}
    />
  );
}
