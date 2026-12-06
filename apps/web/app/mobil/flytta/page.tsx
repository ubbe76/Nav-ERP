import { headers } from "next/headers";
import { apiGet } from "../../../lib/api";
import type { Article, StockLocation } from "../../../lib/types";
import { MobileTransfer } from "../../../components/mobile/transfer/MobileTransfer";

export const dynamic = "force-dynamic";

// Flytta in the mobile part (lib/mobile.ts) — Lagerflytt one article at a
// time. ?artikel=<id> (Artikel och saldo's Flytta) starts with the article,
// ?fran=<locationId> (Lagerplats' Flytta härifrån) with the place.
export default async function MobileTransferPage(props: { searchParams: Promise<{ artikel?: string; fran?: string }> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const [locations, article] = await Promise.all([
    apiGet<StockLocation[]>("/api/v1/stock/locations", cookieHeader),
    searchParams.artikel
      ? apiGet<Article>(`/api/v1/articles/${encodeURIComponent(searchParams.artikel)}`, cookieHeader).catch(() => null)
      : Promise.resolve(null),
  ]);
  const fromId = searchParams.fran && locations.some((l) => l.id === searchParams.fran) ? searchParams.fran : null;

  return (
    <MobileTransfer
      locations={locations}
      initialArticle={article ? { id: article.id, articleNumber: article.articleNumber, name: article.name, unit: article.unit } : null}
      initialFromId={fromId}
    />
  );
}
