"use client";

import { ArticleOverviewContent } from "../articles/ArticleOverviewContent";
import { PurchaseOrderOverviewContent } from "./PurchaseOrderOverviewContent";
import { SalesOrderOverviewContent } from "./SalesOrderOverviewContent";
import { ManufacturingOrderOverviewContent } from "./ManufacturingOrderOverviewContent";
import { useCanOpen } from "../PermissionsProvider";
import { overviewAccessPath, type OverviewTarget } from "../../lib/overview";
import styles from "../articles/ArticleOverview.module.css";

interface OverviewBodyProps {
  target: OverviewTarget;
  // A clicked article/order inside the overview (drill-down).
  onOpen: (target: OverviewTarget) => void;
  // The Artikelöversikt's search field picked another article.
  onReplace: (target: OverviewTarget) => void;
  onLabel?: (label: string) => void;
  // Unique per host — the page, the panel and the window.
  pickerId: string;
  // The window's Artikelöversikt opened from the Behovsberäkning.
  plannedDefault?: boolean;
}

// The content of the panel and the window: the overview of the target's
// kind, or a refusal when the user's group can't open it (the same rule as
// the card / the Artikelöversikt page — the API would answer 403).
export function OverviewBody({ target, onOpen, onReplace, onLabel, pickerId, plannedDefault }: OverviewBodyProps) {
  const canOpen = useCanOpen();
  if (!canOpen(overviewAccessPath(target))) {
    return <p className={styles.hint}>Din behörighetsgrupp ger inte tillgång till den här översikten.</p>;
  }
  switch (target.kind) {
    case "article":
      return (
        <ArticleOverviewContent
          articleId={target.id}
          onChangeArticle={(id) => onReplace({ kind: "article", id })}
          pickerId={pickerId}
          onOpen={onOpen}
          onLabel={onLabel}
          plannedDefault={plannedDefault}
        />
      );
    case "purchase_order":
      return <PurchaseOrderOverviewContent id={target.id} onOpen={onOpen} onLabel={onLabel} />;
    case "sales_order":
      return <SalesOrderOverviewContent id={target.id} onOpen={onOpen} onLabel={onLabel} />;
    case "manufacturing_order":
      return <ManufacturingOrderOverviewContent id={target.id} onOpen={onOpen} onLabel={onLabel} />;
  }
}
