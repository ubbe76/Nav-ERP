import { headers } from "next/headers";
import { AppShell } from "../../../components/AppShell";
import { SplitListPage } from "../../../components/split/SplitListPage";
import { TableView } from "../../../components/split/ListViewToggle";
import { listPageView } from "../../../lib/listViewServer";
import { ManufacturingOrdersPageClient } from "../../../components/manufacturing/ManufacturingOrdersPageClient";
import { apiGet } from "../../../lib/api";
import type { PageSearchParams } from "../../../lib/listQuery";
import { withFinishedRule } from "../../../lib/listFilter";
import { MANUFACTURING_ORDER_FILTER } from "../../../lib/statusFilters";
import { listRequest } from "../../../lib/listPageSize";
import type { ManufacturingOrder, Paged } from "../../../lib/types";

export default async function ManufacturingOrdersPage(props: { searchParams: Promise<PageSearchParams> }) {
  const searchParams = await props.searchParams;
  // Lista och kort: without a filter or a shortcut in the address, the narrow
  // list beside an empty card (unless the user chose Visa som tabell).
  if ((await listPageView("/tillverkning/ordrar", searchParams)) === "list") return <SplitListPage list="/tillverkning/ordrar" />;
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const { source, pageSize } = await listRequest(
    "/tillverkning/ordrar",
    "/api/v1/manufacturing-orders",
    withFinishedRule(MANUFACTURING_ORDER_FILTER, searchParams),
    ["status"]
  );
  const orders = await apiGet<Paged<ManufacturingOrder>>(source, cookieHeader);

  return (
    <AppShell>
      <TableView list="/tillverkning/ordrar">
        <ManufacturingOrdersPageClient orders={orders} source={source} pageSize={pageSize} />
      </TableView>
    </AppShell>
  );
}
