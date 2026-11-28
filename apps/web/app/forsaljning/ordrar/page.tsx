import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { SalesOrdersPageClient } from "../../../components/sales/SalesOrdersPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { withFinishedRule } from "../../../lib/listFilter";
import { SALES_ORDER_FILTER } from "../../../lib/statusFilters";
import { listRequest } from "../../../lib/listPageSize";
import type { Paged, SalesOrder } from "../../../lib/types";

export default async function SalesOrdersPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Quotes moved to Offerter — old links (digest mails, bookmarks) filtered
  // on a quote status land there instead of on an always-empty order list.
  if (searchParams.status === "quote" || searchParams.status === "lost") {
    const qs = new URLSearchParams(
      Object.entries(searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))
    ).toString();
    redirect(`/forsaljning/offerter?${qs}`);
  }
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/forsaljning/ordrar", searchParams)) === "list") return <SplitListPage list="/forsaljning/ordrar" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest(
    "/forsaljning/ordrar",
    "/api/v1/sales-orders",
    withFinishedRule(SALES_ORDER_FILTER, searchParams),
    ["status"],
    { kind: "order", withOutlook: "true" }
  );
  const orders = await apiGet<Paged<SalesOrder>>(source, cookieHeader);

  return (
    <AppShell>
      <TableView list="/forsaljning/ordrar">
        <SalesOrdersPageClient orders={orders} source={source} pageSize={pageSize} kind="order" />
      </TableView>
    </AppShell>
  );
}
