// Översikterna (user's request 2026-12-06): what an overview shows — an
// article (Artikelöversikt) or one of the three orders — in the floating
// panel (ArticleOverviewProvider) or in the linked Översiktsfönster
// (/oversikt, lib/overviewWindow.ts). Pure: no React, no fetch.

export type OverviewKind = "article" | "purchase_order" | "sales_order" | "manufacturing_order";

export interface OverviewTarget {
  kind: OverviewKind;
  id: string;
}

export const OVERVIEW_KINDS: readonly OverviewKind[] = ["article", "purchase_order", "sales_order", "manufacturing_order"];

// The panel's and the window's heading per kind.
export const OVERVIEW_KIND_TITLES: Record<OverviewKind, string> = {
  article: "Artikelöversikt",
  purchase_order: "Inköpsorderöversikt",
  sales_order: "Kundorderöversikt",
  manufacturing_order: "Tillverkningsorderöversikt",
};

// The window's URL parameter `typ` per kind (?typ=to&id=…).
export const OVERVIEW_KIND_PARAMS: Record<OverviewKind, string> = {
  article: "artikel",
  purchase_order: "io",
  sales_order: "ko",
  manufacturing_order: "to",
};

// The card an overview's "Öppna kortet" goes to, and what a link inside an
// overview opens with a modifier key (⌘/Ctrl-click) or where no drill-down
// is offered (the /artiklar/oversikt page).
export function overviewCardHref(target: OverviewTarget): string {
  switch (target.kind) {
    case "article":
      return `/artiklar/${target.id}`;
    case "purchase_order":
      return `/inkop/ordrar/${target.id}`;
    case "sales_order":
      return `/forsaljning/ordrar/${target.id}`;
    case "manufacturing_order":
      return `/tillverkning/ordrar/${target.id}`;
  }
}

// The page an overview is gated by (pageAccess' canOpen): the Artikelöversikt
// page for an article — its own permission, the same as ArticleOverviewButton
// — and the card for an order, whose API read the overview uses.
export function overviewAccessPath(target: OverviewTarget): string {
  return target.kind === "article" ? "/artiklar/oversikt" : overviewCardHref(target);
}

// The Översiktsfönster's address, with the target to show first (null = an
// empty window that waits for a click). `planned`: an article from the
// Behovsberäkning — the Artikelöversikt starts with Visa förslag on.
export function overviewWindowHref(target: OverviewTarget | null, planned = false): string {
  if (!target) return "/oversikt";
  const base = `/oversikt?typ=${OVERVIEW_KIND_PARAMS[target.kind]}&id=${encodeURIComponent(target.id)}`;
  return planned && target.kind === "article" ? `${base}&forslag=1` : base;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function kindOfParam(typ: string): OverviewKind | null {
  for (const kind of OVERVIEW_KINDS) if (OVERVIEW_KIND_PARAMS[kind] === typ) return kind;
  return null;
}

// The window's ?typ=&id= back to a target; anything else (missing, an
// unknown typ, an id that is not a uuid — the API would answer 400) is null.
export function parseOverviewParams(typ: unknown, id: unknown): OverviewTarget | null {
  if (typeof typ !== "string" || typeof id !== "string" || !UUID.test(id)) return null;
  const kind = kindOfParam(typ);
  return kind ? { kind, id } : null;
}

// A target from an untrusted source (a channel message): the kind must be
// one of ours and the id a uuid.
export function parseOverviewTarget(value: unknown): OverviewTarget | null {
  if (typeof value !== "object" || value === null) return null;
  const { kind, id } = value as Record<string, unknown>;
  if (typeof kind !== "string" || !(OVERVIEW_KINDS as readonly string[]).includes(kind)) return null;
  if (typeof id !== "string" || !UUID.test(id)) return null;
  return { kind: kind as OverviewKind, id };
}

export function sameOverviewTarget(a: OverviewTarget | null, b: OverviewTarget | null): boolean {
  return a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);
}

// A click the browser should handle itself (new tab, new window, download):
// a modifier key or another button than the main one.
export function isModifiedClick(e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; button: number }): boolean {
  return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
}
