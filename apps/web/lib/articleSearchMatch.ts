// Artikelsökningen (2026-11-30): a hit on a supplier's or customer's article
// number rather than ours or the benämning comes back from GET /articles
// with `searchMatch` (the API's article-search.ts) — said beside the hit so
// "4711" listing article 1002 makes sense.
export interface ArticleSearchMatch {
  kind: "supplier" | "customer";
  number: string;
  partner: string;
}

export function articleSearchMatchText(match: ArticleSearchMatch): string {
  return `${match.kind === "supplier" ? "Leverantörens art.nr" : "Kundens art.nr"} ${match.number} · ${match.partner}`;
}
