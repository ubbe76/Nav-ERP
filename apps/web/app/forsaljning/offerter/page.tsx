import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { SalesOrdersPageClient } from "../../../components/sales/SalesOrdersPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { listRequest } from "../../../lib/listPageSize";
import type { Paged, SalesOrder } from "../../../lib/types";

export default async function QuotesPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/forsaljning/offerter", searchParams)) === "list") return <SplitListPage list="/forsaljning/offerter" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest("/forsaljning/offerter", "/api/v1/sales-orders", searchParams, ["status"], {
    kind: "quote",
  });
  const orders = await apiGet<Paged<SalesOrder>>(source, cookieHeader);

  return (
    <AppShell>
      <TableView list="/forsaljning/offerter">
        <SalesOrdersPageClient orders={orders} source={source} pageSize={pageSize} kind="quote" />
      </TableView>
    </AppShell>
  );
}
