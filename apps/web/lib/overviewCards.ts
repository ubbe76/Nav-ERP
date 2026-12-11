import { canOpen } from "./pageAccess";
import type { Permission } from "./permissions";

// Mirror of OVERVIEW_CARDS/DEFAULT_OVERVIEW_CARDS in
// packages/shared/src/user-settings.ts (the web cannot import @navet/shared;
// overview-cards-mirror.test.ts keeps them equal). The setting
// `overviewCards` (GET/PATCH /me/settings): the cards Översikten shows, in
// order; null = the standard.
export const OVERVIEW_CARDS = [
  "flow",
  "attention",
  "orders",
  "stock",
  "favorites",
  "deliveries",
  "arrivals",
  "capacity",
  "receivables",
  "payables",
  "quotes",
  "deviations",
  "deliveryRisk",
] as const;
export type OverviewCard = (typeof OVERVIEW_CARDS)[number];
// The standard (overviewCards null): the four cards Översikten has always
// had — a card added later never appears for someone who did not pick it.
export const DEFAULT_OVERVIEW_CARDS: readonly OverviewCard[] = ["flow", "attention", "orders", "stock"];

export const OVERVIEW_CARD_LABELS: Record<OverviewCard, string> = {
  flow: "Materialflöde",
  attention: "Att bevaka",
  orders: "Pågående tillverkning",
  stock: "Senaste lagerhändelser",
  favorites: "Favoriter",
  deliveries: "Leveranser denna vecka",
  arrivals: "Inleveranser denna vecka",
  capacity: "Beläggning denna vecka",
  receivables: "Förfallna kundfakturor",
  payables: "Leverantörsfakturor att betala",
  quotes: "Offerter att följa upp",
  deviations: "Öppna avvikelser",
  deliveryRisk: "Leverans i fara",
};

// Flow and stock run the full width; the rest are half cards that pair up
// two and two.
export const OVERVIEW_CARD_HALF: Record<OverviewCard, boolean> = {
  flow: false,
  attention: true,
  orders: true,
  stock: false,
  favorites: false,
  deliveries: true,
  arrivals: true,
  capacity: true,
  receivables: true,
  payables: true,
  quotes: true,
  deviations: true,
  deliveryRisk: true,
};

// The page a newer card's Se alla opens — and its gate: the card is offered
// (and shown) only to a user who may open that page, the same rule as the
// GatedLink, so a card never shows data its list would refuse. The four
// original cards are not gated (they read office data and link with
// GatedLink row by row, as before).
export const OVERVIEW_CARD_HREF: Partial<Record<OverviewCard, string>> = {
  deliveries: "/forsaljning/ordrar",
  arrivals: "/inkop/ordrar",
  capacity: "/tillverkning/belaggning",
  receivables: "/forsaljning/reskontra",
  payables: "/inkop/reskontra",
  quotes: "/forsaljning/offerter",
  deviations: "/kvalitet/avvikelser",
  deliveryRisk: "/forsaljning/ordrar",
};

type CardUser = { role: "admin" | "supervisor" | "user"; permissions?: readonly Permission[] };

export function overviewCardAvailable(user: CardUser, card: OverviewCard): boolean {
  const href = OVERVIEW_CARD_HREF[card];
  return href === undefined || canOpen(user, href);
}

// The alert kind a single-kind card shows (GET /alerts?kinds=).
export const OVERVIEW_CARD_ALERT_KIND = {
  receivables: "customer_invoice_overdue",
  payables: "supplier_invoice_due",
  quotes: "quote_followup",
  deliveryRisk: "sales_order_delivery_risk",
} as const satisfies Partial<Record<OverviewCard, string>>;

// Unknown keys are dropped and repeats kept once, like the API's read does;
// anything else than a list (null) is the standard.
export function resolveOverviewCards(stored: unknown): OverviewCard[] {
  if (!Array.isArray(stored)) return [...DEFAULT_OVERVIEW_CARDS];
  const known: readonly string[] = OVERVIEW_CARDS;
  const out: OverviewCard[] = [];
  for (const key of stored) {
    if (typeof key === "string" && known.includes(key) && !out.includes(key as OverviewCard)) out.push(key as OverviewCard);
  }
  return out;
}

// Var favoriterna visas (Favoriter in the user menu): the sidebar group
// (`favoritesInSidebar`) and/or Översikten's Favoriter card — one choice for
// both settings, so nobody has to find the card under Anpassa and the
// checkbox under Favoriter → Ändra.
export const FAVORITES_PLACEMENTS = ["sidebar", "overview", "both"] as const;
export type FavoritesPlacement = (typeof FAVORITES_PLACEMENTS)[number];
export const FAVORITES_PLACEMENT_LABELS: Record<FavoritesPlacement, string> = {
  sidebar: "Menyn",
  overview: "Översikten",
  both: "Båda",
};

// null: neither — the favourites show nowhere (the user's own choice, made
// with the checkbox and Anpassa); the menu then has no option marked.
export function favoritesPlacement(inSidebar: boolean, onOverview: boolean): FavoritesPlacement | null {
  if (inSidebar && onOverview) return "both";
  if (inSidebar) return "sidebar";
  if (onOverview) return "overview";
  return null;
}

export function hasFavoritesCard(stored: unknown): boolean {
  return resolveOverviewCards(stored).includes("favorites");
}

// The stored card list with the Favoriter card added — first, the shortcuts
// at the top — or taken away; undefined when it already is so (the standard,
// null, then stays the standard).
export function overviewCardsWithFavorites(stored: unknown, on: boolean): OverviewCard[] | undefined {
  const cards = resolveOverviewCards(stored);
  if (cards.includes("favorites") === on) return undefined;
  return on ? ["favorites", ...cards] : cards.filter((card) => card !== "favorites");
}

// What a half card holds, for its height: two-line rows (the list cards,
// Pågående tillverkning), one-line rows under area headings (Att bevaka) and
// Visa alla (N) under them. Nothing = the empty or error text.
export interface OverviewCardSize {
  rows?: number;
  lines?: number;
  headings?: number;
  more?: boolean;
}

// Rough heights in px at Kompakt (DashboardCard/ListCard/AttentionCard
// CSS). Only their relative sizes matter: they decide which column the next
// card goes under, never a card's own height.
const CARD_FRAME = 76;
const ROW = 55;
const LINE = 38;
const HEADING = 34;
const MORE = 28;
const EMPTY = 18;
const GAP = 16;

export function overviewCardHeight(size: OverviewCardSize): number {
  const rows = size.rows ?? 0;
  const lines = size.lines ?? 0;
  const headings = size.headings ?? 0;
  const body = rows + lines + headings === 0 ? EMPTY : rows * ROW + lines * LINE + headings * HEADING;
  return CARD_FRAME + body + (size.more ? MORE : 0);
}

export type OverviewBlock = { full: OverviewCard } | { columns: [OverviewCard[], OverviewCard[]] };

// Consecutive half cards share two columns like a masonry wall: each card
// goes under the shorter column, the left on a tie — so the first two sit
// side by side as before, and a short card no longer leaves a hole beside a
// long one (the user 2026-12-11: "så det inte blir massa tomrum"; the rows
// before were as tall as their taller card). A full card, or a lone half
// card, takes the whole width. The heights are estimates from the rows the
// server already has, so nothing moves after the page has loaded.
export function overviewLayout(cards: readonly OverviewCard[], heightOf: (card: OverviewCard) => number): OverviewBlock[] {
  const blocks: OverviewBlock[] = [];
  let run: OverviewCard[] = [];
  const flush = () => {
    if (run.length === 1) blocks.push({ full: run[0]! });
    if (run.length > 1) {
      const columns: [OverviewCard[], OverviewCard[]] = [[], []];
      const heights = [0, 0];
      for (const card of run) {
        const side = heights[1]! < heights[0]! ? 1 : 0;
        columns[side].push(card);
        heights[side]! += heightOf(card) + GAP;
      }
      blocks.push({ columns });
    }
    run = [];
  };
  for (const card of cards) {
    if (OVERVIEW_CARD_HALF[card]) {
      run.push(card);
    } else {
      flush();
      blocks.push({ full: card });
    }
  }
  flush();
  return blocks;
}
