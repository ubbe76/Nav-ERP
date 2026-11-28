import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { PriceListsPageClient } from "../../../components/sales/PriceListsPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Paged, PriceList } from "../../../lib/types";

export default async function PriceListsPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/forsaljning/prislistor", "/api/v1/price-lists", searchParams);
  const priceLists = await apiGet<Paged<PriceList>>(source, cookieHeader);

  return (
    <AppShell>
      <PriceListsPageClient priceLists={priceLists} source={source} pageSize={pageSize} />
    </AppShell>
  );
}
