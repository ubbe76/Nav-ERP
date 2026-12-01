import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { ArticlesPageClient } from "../../../components/articles/ArticlesPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Article, ArticleGroup, Paged, RegisterEntry } from "../../../lib/types";

export default async function ArticlesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/artiklar/register", searchParams)) === "list") return <SplitListPage list="/artiklar/register" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  // withAbc: the register's ABC column (not asked for by the ArticlePicker).
  const { source, pageSize } = await listRequest("/artiklar/register", "/api/v1/articles", searchParams, ["type", "groupId", "articleCodeId", "abcClass", "copied", "stockControl"], { withAbc: "true" });
  const [articles, groups, articleCodes] = await Promise.all([
    apiGet<Paged<Article>>(source, cookieHeader),
    apiGet<ArticleGroup[]>("/api/v1/article-groups", cookieHeader),
    apiGet<RegisterEntry[]>("/api/v1/article-codes", cookieHeader),
  ]);

  return (
    <AppShell>
      <TableView list="/artiklar/register">
        <ArticlesPageClient articles={articles} groups={groups} articleCodes={articleCodes} source={source} pageSize={pageSize} />
      </TableView>
    </AppShell>
  );
}
