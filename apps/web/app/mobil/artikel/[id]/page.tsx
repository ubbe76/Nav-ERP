import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { apiGet } from "../../../../lib/api";
import type { Article, ArticleFile, ArticleOverview, Paged, StockBalance } from "../../../../lib/types";
import { MobileArticleCard } from "../../../../components/mobile/article/MobileArticleCard";

export const dynamic = "force-dynamic";

// One article in the mobile part: the same reads as the article register's
// summary (the balances per place and Artikelöversikten's demand and supply
// rows) plus the article's files for Ritning. A failed read leaves its part
// out.
export default async function MobileArticleCardPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const article = await apiGet<Article>(`/api/v1/articles/${id}`, cookieHeader).catch(() => null);
  if (!article) notFound();

  const [balancesPage, overview, files] = await Promise.all([
    apiGet<Paged<StockBalance>>(`/api/v1/stock/balances?articleId=${id}&limit=1000`, cookieHeader).catch(() => null),
    apiGet<ArticleOverview>(`/api/v1/articles/${id}/overview`, cookieHeader).catch(() => null),
    apiGet<ArticleFile[]>(`/api/v1/articles/${id}/files`, cookieHeader).catch(() => [] as ArticleFile[]),
  ]);

  // The files in force (Artikelöversikten's rule): loose files and the active
  // drawing revisions' — a superseded revision's file is left out. Drawing
  // revisions first: Ritning opens a drawing before any other file.
  const current = files
    .filter((f) => !f.drawingRevisionId || f.revisionActive)
    .sort((a, b) => Number(!a.drawingRevisionId) - Number(!b.drawingRevisionId));

  return <MobileArticleCard article={article} balances={balancesPage?.rows ?? null} overview={overview} files={current} />;
}
